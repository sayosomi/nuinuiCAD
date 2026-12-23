import { describe, expect, it } from "vitest";
import { compileFreshCanonicalText } from "@nuinuicad/nui-language/document";
import type { ReferencePickPointHit } from "../model/referencePickHitTest";
import { rankReferencePickPointHits } from "./referencePickPointRanking";

const source = `nui 1
export module M() {
  point Exported = coordinate(x: 0, y: 0)
  export { Exported: Exported }
}
point Root = coordinate(x: 0, y: 0)
namespace G {
  point Ab = coordinate(x: 0, y: 0)
  point Cd = coordinate(x: 0, y: 0)
  point LongName = coordinate(x: 0, y: 0)
  line Seg = segment(start: (0, 0), end: (30, 0))
  instance Local = M()
  point Target = from(source: Ab)
  point Different = coordinate(x: 0.01, y: 0)
}
namespace H {
  instance Remote = M()
}`;
const compiled = compileFreshCanonicalText(source).currentCompiled;
const namespace = compiled.sourceLexicalNamespace!;
const statementIndex = compiled.statements.findIndex(s => s.kind === "element" && s.name === "Target");
const context = { namespace, statementIndex };
const hit = (base: string, x = 0, pointKey?: string, occurrenceIndex?: number): ReferencePickPointHit => ({
  candidateElementId: base, screen: { x: 0, y: 0 },
  option: {
    kind: "point",
    label: "Presentation label, not a Source key",
    anchor: pointKey ? { mode: "derived", elementId: base, pointKey } : { mode: "reference", pointId: base },
    point: { kind: "point", elementId: base, name: base, x, y: 0 },
    reference: { base, ...(pointKey ? { pointKey } : {}), ...(occurrenceIndex === undefined ? {} : { occurrenceIndex }) }
  }
});

describe("rankReferencePickPointHits", () => {
  it("keeps other-coordinate slots, exact references and stable ties, including Module instance scope", () => {
    expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
    const choices = [
      hit("H::Remote::Exported"), hit("Different", 0.01), hit("Root"), hit("Seg", 0, "start"),
      hit("Local::Exported"), hit("LongName"), hit("Cd"), hit("Ab")
    ];
    const sorted = rankReferencePickPointHits(choices, context);
    expect(sorted).toEqual([choices[6], choices[1], choices[7], choices[5], choices[4], choices[3], choices[2], choices[0]]);
    expect(sorted.every(item => choices.includes(item))).toBe(true);
    expect(choices[0]?.option.reference.base).toBe("H::Remote::Exported");
  });

  it.each([hit("Unproved"), hit("Ab", 0, undefined, 0)])("keeps the whole unproved bucket in original order", unproved => {
    const choices = [hit("Root"), hit("Root", 1), unproved, hit("Ab", 1), hit("Ab")];
    expect(rankReferencePickPointHits(choices, context)).toEqual([choices[0], choices[3], choices[2], choices[1], choices[4]]);
  });

  it("does not rank without an existing statement scope", () => {
    const choices = [hit("Root"), hit("Ab")];
    expect(rankReferencePickPointHits(choices, null)).toBe(choices);
    expect(rankReferencePickPointHits(choices, { namespace, statementIndex: -1 })).toBe(choices);
  });
});
