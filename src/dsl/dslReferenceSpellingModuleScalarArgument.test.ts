import { expect, it } from "vitest";
import { compileDslDocument, parseDslSnapshot, queryDslReferenceSpellingEdits } from "@nuinuicad/nui-language";

const text = (form: string) => [
  "nui 1", "module M(p: number, q: number = 0) {",
  "  point P = coordinate(x:p,y:q)", "  export { P }", "}", "const Width: number = 90",
  "namespace Band {", "  const Width: number = 7",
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

it.each([
  { kind: "boolean", value: "true", name: "Enabled" },
  { kind: "string", value: '"Canvas"', name: "Label" }
].flatMap(item => [false, true].map(group => ({ ...item, group }))))(
  "keeps a differently named primitive $kind argument (named Group=$group)", ({ kind, value, name, group }) => {
    const fixture = (path: string) => [
      "nui 1", `module M(p: ${kind}) {`, `  const Read: ${kind} = p`, "  export { Read }", "}",
      ...(group ? ["namespace Band {"] : []),
      `const ${name}: ${kind} = ${value}`, `instance Cut = M(p: ${path}) // keep`, ...(group ? ["}"] : [])
    ].join("\n");
    const absolute = group ? `::Band::${name}` : `::${name}`;
    for (const [path, direction, replacement] of [
      [name, "expand", absolute], [absolute, "shorten", name]
    ] as const) {
      const source = fixture(path);
      const from = source.lastIndexOf(path);
      const { compiled, query } = compile(source);
      for (const candidate of [compiled, compile(fixture(replacement)).compiled]) {
        expect(candidate.diagnostics).toEqual([]);
        const id = `m2-num:${group ? 6 : 5}`;
        expect(candidate.moduleSemanticAnalysis?.instances[0]?.parameterBindings[0]).toMatchObject({
          parameterIndex: 0, argumentLabel: "p", state: "supplied",
          value: { kind: "scalar", expression: { type: { kind },
            references: [{ target: { kind: "documentBinding", statementId: id, bindingId: `binding:${id}` } }]
          } }
        });
      }
      const edit = query(from + 1)[direction];
      expect(edit).toEqual({ from, to: from + path.length, expectedText: path, newText: replacement });
      expect(source.slice(0, edit!.from) + edit!.newText + source.slice(edit!.to)).toBe(fixture(replacement));
    }
  }
);

it.each([["Width", "expand", "::Width"], ["::Width", "shorten", "Width"]] as const)(
  "proves only the selected numeric arithmetic reference and keeps later .p: %s", (form, direction, replacement) => {
    const fixture = (operand: string) => [
      "nui 1", "module M(p: number, q: number) {", "  point P = coordinate(x: p, y: q)", "  export { P }", "}",
      "const Width: number = 7", "const Extra: number = 7",
      `instance Cut = M(p: (${operand} + Extra) * 2, q: .p * 2) // keep`
    ].join("\n");
    const source = fixture(form);
    const from = source.indexOf("M(p: (", source.indexOf("instance Cut")) + "M(p: (".length;
    const { compiled, query } = compile(source);
    for (const candidate of [compiled, compile(fixture(replacement)).compiled]) {
      expect(candidate.diagnostics).toEqual([]);
      const [p, q] = candidate.moduleSemanticAnalysis!.instances[0]!.parameterBindings;
      if (p?.value?.kind !== "scalar" || q?.value?.kind !== "scalar") throw new Error("missing scalar call operands");
      expect(p.value.expression.references.map(item => item.target)).toMatchObject([
        { kind: "documentBinding", statementId: "m2-num:5", bindingId: "binding:m2-num:5" },
        { kind: "documentBinding", statementId: "m2-num:6", bindingId: "binding:m2-num:6" }
      ]);
      expect([...q.value.expression.localArgumentOccurrences!.values()]).toContain(p.value.expression);
    }
    const edit = query(from + 1)[direction];
    expect(edit).toEqual({ from, to: from + form.length, expectedText: form, newText: replacement });
    expect(source.slice(0, edit!.from) + edit!.newText + source.slice(edit!.to)).toBe(fixture(replacement));
  }
);

it.each([["Band::Width", "expand", "::Band::Width"], ["::Band::Width", "shorten", "Band::Width"]] as const)(
  "resolves a named Group supplier from an ordinary root call: %s", (form, direction, replacement) => {
    const fixture = (value: string) => [
      "nui 1", "module M(p: number) {", "  point P = coordinate(x: p, y: 0)", "}",
      "const Width: number = 7", "namespace Band {", "  const Width: number = 7", "}",
      `instance Cut = M(p: ${value}) // keep`
    ].join("\n");
    const input = fixture(form);
    const from = input.lastIndexOf(form);
    const { compiled, query } = compile(input);
    const edit = query(from + 2)[direction];
    expect(edit).toEqual({ from, to: from + form.length, expectedText: form, newText: replacement });
    const changed = input.slice(0, edit!.from) + edit!.newText + input.slice(edit!.to);
    expect(changed).toBe(fixture(replacement));
    for (const c of [compiled, compile(changed).compiled]) {
      expect(c.diagnostics).toEqual([]);
      expect(c.moduleSemanticAnalysis?.instances[0]?.parameterBindings[0]).toMatchObject({
        argumentLabel: "p",
        value: { expression: { references: [{ target: { kind: "documentBinding", statementId: "m2-num:6" } }] } }
      });
    }
  }
);

it.each([["Width", "expand", "::Width"], ["::Width", "shorten", "Width"]] as const)(
  "keeps the checked instance argument inside a conditional body: %s", (form, direction, replacement) => {
    const fixture = (path: string) => [
      "nui 1", "const Width: number = 7", "module Shape(p: number) {",
      "  point P = coordinate(x: p, y: 0)", "  export { P }", "}",
      "if (true) {", `  instance Cut = Shape(p: ${path}) // keep`, "}"
    ].join("\n");
    const input = fixture(form);
    const from = input.lastIndexOf(form);
    const { compiled, query } = compile(input);
    for (const candidate of [compiled, compile(fixture(replacement)).compiled]) {
      expect(candidate.diagnostics).toEqual([]);
      const instance = candidate.moduleSemanticAnalysis?.instancesByStatementId.get("m2-num:7");
      expect(instance).toMatchObject({ callee: { definitionStatementId: "m2-num:2" }, parameterBindings: [
        { argumentIndex: 0, parameterIndex: 0, argumentLabel: "p", value: {
          expression: { references: [{ target: { kind: "documentBinding", statementId: "m2-num:1" } }] }
        } }
      ] });
    }
    const edit = query(from + 1)[direction];
    expect(edit).toEqual({ from, to: from + form.length, expectedText: form, newText: replacement });
    expect(input.slice(0, edit!.from) + edit!.newText + input.slice(edit!.to)).toBe(fixture(replacement));
  }
);

it.each([
  ["for i in range(min: 0, max: 2, step: 1) {", "Width", "expand", "::Width"],
  ["for i in range(min: 0, max: 2, step: 1) {", "::Width", "shorten", "Width"],
  ["example {", "Width", "expand", "::Width"],
  ["example {", "::Width", "shorten", "Width"]
] as const)("keeps the canonical caller and root binder inside %s (%s)", (block, form, direction, replacement) => {
  const fixture = (path: string) => [
    "nui 1", "const Width: number = 7", "module Shape(p: number) {",
    "  point P = coordinate(x: p, y: 0)", "  export { P }", "}",
    block, `  instance Cut = Shape(p: ${path}) // keep`, "}"
  ].join("\n");
  const input = fixture(form);
  const from = input.lastIndexOf(form);
  const { compiled, query } = compile(input);
  for (const candidate of [compiled, compile(fixture(replacement)).compiled]) {
    expect(candidate.diagnostics).toEqual([]);
    expect(candidate.moduleSemanticAnalysis?.instancesByStatementId.get("m2-num:7")).toMatchObject({
      callee: { definitionStatementId: "m2-num:2" },
      parameterBindings: [{ argumentIndex: 0, parameterIndex: 0, argumentLabel: "p", value: {
        expression: { references: [{ target: { kind: "documentBinding", statementId: "m2-num:1" } }] }
      } }]
    });
  }
  const edit = query(from + 1)[direction];
  expect(edit).toEqual({ from, to: from + form.length, expectedText: form, newText: replacement });
  expect(input.slice(0, edit!.from) + edit!.newText + input.slice(edit!.to)).toBe(fixture(replacement));
});
