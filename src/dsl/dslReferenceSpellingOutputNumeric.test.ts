import { expect, it } from "vitest";
import { compileDslDocument, parseDslSnapshot, queryDslReferenceSpellingEdits } from "@nuinuicad/nui-language";
import { isLastGoodDslDocument } from "@nuinuicad/nui-language/document";

import { buildOutputPlan } from "../output/outputCore";
import { evaluateElementsReference } from "../geometry/evaluationEngine";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";

const sourceFor = () => [
  "nui 1",
  "const N: number = 2",
  "namespace G {",
  "  line Edge = segment(start: (0, 0), end: (12, 0))",
  "}",
  "group Placed=G::*",
  "layout Sheet(scale: N) {",
  "  place Placed(at: (100, 0))",
  "  place Placed(at: (N,N), scale: N, angle: N) // preserve",
  "}",
  "print Paper(layout: Sheet, layers: [default], paper: a4, overlap: N)"
].join("\n");
const compile = (normalizedSource: string) => {
  const source = { normalizedSource, sourceRevision: 1 };
  const preparsed = parseDslSnapshot(source, true);
  const compiled = compileDslDocument(normalizedSource, {
    preparsed,
    assignedStatementIds: new Map(preparsed.statements.map((_, index) => [index, `output:${index}`]))
  });
  return { source, compiled };
};

it.each([
  ["scale: N) {", 7, "6:scale"], ["at: (N,N)", 5, "8:at:x"], ["at: (N,N)", 7, "8:at:y"],
  ["scale: N, angle", 7, "8:scale"], ["angle: N) //", 7, "8:angle"], ["overlap: N)", 9, "10:overlap"],
] as const)("spells only the selected formal output numeric slot %s (%s)", (marker, offset, slot) => {
  const original = sourceFor();
  const from = original.indexOf(marker) + offset;
  expect(original[from]).toBe("N");
  const expanded = original.slice(0, from) + "::N" + original.slice(from + 1);
  for (const [text, name, direction, newText] of [
    [original, "N", "expand", "::N"], [expanded, "::N", "shorten", "N"]
  ] as const) {
    const { source, compiled } = compile(text);
    expect(compiled.diagnostics).toEqual([]);
    expect(compiled.numericBindings?.get(slot)?.typedExpression).toMatchObject({
      kind: "reference", bindingId: "binding:output:1"
    });
    expect(queryDslReferenceSpellingEdits(source, compiled, from + name.length)[direction]).toEqual({
      from, to: from + name.length, expectedText: name, newText
    });
    expect(compiled.document?.layouts[0]).toMatchObject({
      id: "output:6", placements: [{ id: "output:7" }, { id: "output:8" }]
    });
    if (!isLastGoodDslDocument(compiled)) throw new Error("missing current compiled document");
    const output = compiled.document.printOutputs[0]!;
    const evaluation = evaluateElementsReference(compiled.document.elements, buildEvaluationOptions({
      compiledDocument: compiled, evaluationLimitIndex: compiled.document.evaluationLimitIndex
    }));
    const plan = buildOutputPlan({ compiledDocument: compiled, output, evaluation });
    expect(plan.placements[1]).toMatchObject({ id: "output:8", at: { x: 2, y: 2 }, scale: 2, angleDeg: 2 });
    expect(plan.print?.overlapMm).toBe(2);
  }
});

it("does not insert a third colon into a compact named slot or rewrite an operator expression", () => {
  const text = sourceFor().replace("scale: N, angle: N", "scale:N, angle: N + 0");
  const { source, compiled } = compile(text);
  expect(compiled.diagnostics).toEqual([]);
  for (const marker of ["scale:N", "angle: N"]) {
    const caret = text.indexOf(marker) + marker.length;
    expect(queryDslReferenceSpellingEdits(source, compiled, caret).expand).toBeUndefined();
  }
});

it("fails closed when the compiled placement for the selected authored site is missing", () => {
  const text = sourceFor();
  const { source, compiled } = compile(text);
  const doc = compiled.document;
  if (!doc) throw new Error("missing document");
  const unmatched = {
    ...compiled,
    document: { ...doc, layouts: doc.layouts.map(layout => ({ ...layout, placements: layout.placements.slice(0, 1) })) }
  };
  const selected = text.indexOf("angle: N") + "angle: N".length;
  expect(queryDslReferenceSpellingEdits(source, unmatched, selected)).toEqual({});
  expect(queryDslReferenceSpellingEdits(source, compiled, selected).expand?.newText).toBe("::N");
});
