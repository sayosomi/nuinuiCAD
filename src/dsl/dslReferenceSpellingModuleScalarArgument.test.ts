import { expect, it } from "vitest";
import { compileDslDocument, parseDslSnapshot, queryDslReferenceSpellingEdits } from "@nuinuicad/nui-language";

const text = (form: string) => [
  "nui 1", "module M(p: number, q: number = 0) {",
  "  point P = coordinate(x:p,y:q)", "  export { P }", "}", "const Width: number = 90",
  "group Band {", "  const Width: number = 7",
  `  instance Cut = M(p: ${form}, q: .p * 2) // keep`,
  "  point Probe = offset(from:Cut.P,dx:0,dy:0)", "}"
].join("\n");
const compile = (normalizedSource: string) => {
  const source = { normalizedSource, sourceRevision: 1 };
  const preparsed = parseDslSnapshot(source, true);
  const compiled = compileDslDocument(normalizedSource, {
    preparsed, assignedStatementIds: new Map(preparsed.statements.map((_, i) => [i, `m2-num:${i}`]))
  });
  return { compiled, query: (position: number) => queryDslReferenceSpellingEdits(source, compiled, position) };
};

it.each([
  ["Width", "expand", "::Band::Width"],
  ["::Band::Width", "shorten", "Width"]
] as const)("preserves the direct named slot and later .p read: %s", (form, direction, newText) => {
  const input = text(form);
  const from = input.lastIndexOf(form);
  const { compiled, query } = compile(input);
  const edit = query(from + 1)[direction];
  expect(edit).toEqual({ from, to: from + form.length, expectedText: form, newText });
  expect(query(input.indexOf(".p") + 1)).toEqual({});
  const after = input.slice(0, edit!.from) + edit!.newText + input.slice(edit!.to);
  expect(after).toBe(text(newText));
  for (const checked of [compiled, compile(after).compiled]) {
    expect(checked.diagnostics).toEqual([]);
    const [p, q] = checked.moduleSemanticAnalysis!.instances[0]!.parameterBindings;
    expect(p).toMatchObject({ argumentIndex: 0, parameterIndex: 0, argumentLabel: "p", state: "supplied",
      value: { kind: "scalar", expression: { references: [{ resolution: "resolved",
        target: { kind: "documentBinding", statementId: "m2-num:7", bindingId: "binding:m2-num:7" } }] } }
    });
    if (p?.value?.kind !== "scalar" || q?.value?.kind !== "scalar") throw new Error("missing scalar call operands");
    expect([...q.value.expression.localArgumentOccurrences!.values()]).toContain(p.value.expression);
  }
});

it.each([["Width", "expand", "::Width"], ["::Width", "shorten", "Width"]] as const)(
  "preserves the ordinary root named slot and later .p read: %s", (form, direction, replacement) => {
    const fixture = (value: string) => [
      "nui 1", "module M(p: number, q: number = 0) {", "  point P = coordinate(x: p, y: q)",
      "  export { P }", "}", "const Width: number = 7",
      `instance Cut = M(p: ${value}, q: .p * 2) // keep`
    ].join("\n");
    const before = fixture(form);
    const from = before.indexOf("M(p: ", before.indexOf("instance Cut")) + "M(p: ".length;
    const { compiled, query } = compile(before);
    const edit = query(from + 1)[direction];
    expect(edit).toEqual({ from, to: from + form.length, expectedText: form, newText: replacement });
    const after = before.slice(0, edit!.from) + edit!.newText + before.slice(edit!.to);
    expect(after).toBe(fixture(replacement));
    for (const candidate of [compiled, compile(after).compiled]) {
      expect(candidate.diagnostics).toEqual([]);
      const [p, q] = candidate.moduleSemanticAnalysis!.instances[0]!.parameterBindings;
      expect(p).toMatchObject({ argumentIndex: 0, parameterIndex: 0, argumentLabel: "p", state: "supplied",
        value: { kind: "scalar", expression: { references: [{ resolution: "resolved",
          target: { kind: "documentBinding", statementId: "m2-num:5", bindingId: "binding:m2-num:5" } }] } }
      });
      if (p?.value?.kind !== "scalar" || q?.value?.kind !== "scalar") throw new Error("missing scalar call operands");
      expect([...q.value.expression.localArgumentOccurrences!.values()]).toContain(p.value.expression);
    }
  }
);
