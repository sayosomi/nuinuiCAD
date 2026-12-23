import { expect, it } from "vitest";
import { compileDslDocument, parseDslSnapshot, queryDslReferenceSpellingEdits } from "@nuinuicad/nui-language";

const fixture = (path: string, suffix: string) => [
  "nui 1", "for i in range(min:0,max:2,step:1) {", "  namespace Band {",
  "    line Mark = segment(start:(0,i),end:(7,i))", `    reverse ${path}${suffix}() // keep`, "  }", "}"
].join("\n");
const compile = (normalizedSource: string) => {
  const source = { normalizedSource, sourceRevision: 1 };
  const preparsed = parseDslSnapshot(source, true);
  const compiled = compileDslDocument(normalizedSource, {
    preparsed, assignedStatementIds: new Map(preparsed.statements.map((_, i) => [i, `generated-recipe:${i}`]))
  });
  return { compiled, query: (caret: number) => queryDslReferenceSpellingEdits(source, compiled, caret) };
};

it.each(["", "[1]"] as const)("retains the bulk or exact indexed role %s of the generated reverse", suffix => {
  for (const [path, direction, replacement] of [
    ["Mark", "expand", "Band::Mark"], ["Band::Mark", "shorten", "Mark"]
  ] as const) {
    const input = fixture(path, suffix);
    const { compiled, query } = compile(input);
    const from = input.lastIndexOf(path);
    const edit = query(from + 1)[direction];
    expect(edit).toEqual({ from, to: from + path.length, expectedText: path, newText: replacement });
    if (suffix) expect(query(from + path.length + 1)).toEqual({});
    const changed = input.slice(0, edit!.from) + edit!.newText + input.slice(edit!.to);
    expect(changed).toBe(fixture(replacement, suffix));
    for (const candidate of [compiled, compile(changed).compiled]) {
      expect(candidate.diagnostics).toEqual([]);
      expect(candidate.sourceTransformationSpelling?.recipesByStatementIndex.get(4)).toMatchObject({
        sourceStatementId: "generated-recipe:4", construction: "reverse", stageName: "$prefix:4",
        targets: [{ ownerId: "generated-recipe:3", stagePath: [], ...(suffix ? { occurrenceIndex: "1" } : {}) }]
      });
    }
  }
});

it("does not offer a rewrite for an index outside the exact simple range", () => {
  const input = fixture("Band::Mark", "[9]");
  expect(compile(input).query(input.lastIndexOf("Band::Mark") + 2)).toEqual({});
});

it.each([
  ["move", "", "from:(0,0),to:(10,0)"],
  ["mirrorMove", "", "axis1:(0,0),axis2:(0,10)"],
  ["extend", "#end", "to:(14,1)"]
] as const)("keeps the indexed generated target, operation and endpoint of %s", (operation, endpoint, args) => {
  const text = (path: string) => fixture(path, "[1]").replace(
    `reverse ${path}[1]()`, `${operation} ${path}[1]${endpoint}(${args})`
  );
  for (const [path, direction, replacement] of [
    ["Mark", "expand", "Band::Mark"], ["Band::Mark", "shorten", "Mark"]
  ] as const) {
    const input = text(path);
    const { compiled, query } = compile(input);
    const from = input.lastIndexOf(path);
    const edit = query(from + 1)[direction];
    expect(edit).toEqual({ from, to: from + path.length, expectedText: path, newText: replacement });
    const changed = input.slice(0, edit!.from) + edit!.newText + input.slice(edit!.to);
    expect(changed).toBe(text(replacement));
    const after = compile(changed).compiled;
    for (const candidate of [compiled, after]) {
      expect(candidate.diagnostics).toEqual([]);
      expect(candidate.sourceTransformationSpelling?.recipesByStatementIndex.get(4)).toMatchObject({
        construction: operation, sourceStatementId: "generated-recipe:4", stageName: "$prefix:4",
        targets: [{ ownerId: "generated-recipe:3", occurrenceIndex: "1", stagePath: [], ...(endpoint ? { endpointKey: "end" } : {}) }]
      });
    }
    expect(after.sourceTransformationSpelling?.recipesByStatementIndex.get(4)?.operation)
      .toEqual(compiled.sourceTransformationSpelling?.recipesByStatementIndex.get(4)?.operation);
  }
});

it.each([0, 1] as const)("preserves both ordered generated edge targets when changing member %s", ordinal => {
  const names = ["First", "Second"];
  const name = names[ordinal]!;
  const text = (path: string) => [
    "nui 1", "for i in range(min:0,max:2,step:1) {", "  namespace Band {",
    "    line First = segment(start:(0,i),end:(7,i))", "    line Second = segment(start:(3,i-10),end:(3,i+10))",
    `    edge [${ordinal === 0 ? path : "First"}[1]#end, ${ordinal === 1 ? path : "Second"}[1]#start](index:0) // keep`,
    "  }", "}"
  ].join("\n");
  for (const [path, direction, replacement] of [
    [name, "expand", `Band::${name}`], [`Band::${name}`, "shorten", name]
  ] as const) {
    const input = text(path);
    const { compiled, query } = compile(input);
    const from = input.lastIndexOf(path);
    const edit = query(from + 2)[direction];
    expect(edit).toEqual({ from, to: from + path.length, expectedText: path, newText: replacement });
    const after = input.slice(0, edit!.from) + edit!.newText + input.slice(edit!.to);
    expect(after).toBe(text(replacement));
    for (const candidate of [compiled, compile(after).compiled]) {
      expect(candidate.diagnostics).toEqual([]);
      expect(candidate.sourceTransformationSpelling?.recipesByStatementIndex.get(5)).toMatchObject({
        construction: "edge", stageName: "$prefix:5", operation: { kind: "edge", intersectionIndex: 0 },
        targets: [
          { ownerId: "generated-recipe:3", occurrenceIndex: "1", endpointKey: "end" },
          { ownerId: "generated-recipe:4", occurrenceIndex: "1", endpointKey: "start" }
        ]
      });
    }
  }
});

it.each([false, true])("retains the source-owned reverse target inside a closed Module, instantiated=%s", instantiated => {
  const text = (path: string) => [
    "nui 1", "line Edge = segment(start:(0,0),end:(90,0))", "module Piece() {", "  namespace Band {",
    "    line Edge = segment(start:(0,0),end:(7,0))", `    reverse ${path}() // keep`, "  }", "}",
    ...(instantiated ? ["instance P = Piece()"] : [])
  ].join("\n");
  for (const [path, direction, replacement] of [
    ["Edge", "expand", "Band::Edge"], ["Band::Edge", "shorten", "Edge"]
  ] as const) {
    const input = text(path);
    const { compiled, query } = compile(input);
    const from = input.lastIndexOf(path);
    const edit = query(from + 1)[direction];
    expect(edit).toEqual({ from, to: from + path.length, expectedText: path, newText: replacement });
    const after = input.slice(0, edit!.from) + edit!.newText + input.slice(edit!.to);
    expect(after).toBe(text(replacement));
    for (const candidate of [compiled, compile(after).compiled]) {
      expect(candidate.diagnostics).toEqual([]);
      expect(candidate.sourceTransformationSpelling?.recipesByStatementIndex.get(5)).toMatchObject({
        sourceStatementId: "generated-recipe:5", construction: "reverse", stageName: "$prefix:5",
        targets: [{ ownerId: "generated-recipe:4", stagePath: [] }]
      });
    }
  }
});

it.each([
  ["move", "", "from:(0,0),to:(10,0)"],
  ["mirrorMove", "", "axis1:(0,0),axis2:(0,10)"],
  ["extend", "#end", "to:(14,0)"],
  ["extend", "#start", "to:(-4,0)"]
] as const)("retains Module recipe %s and its endpoint or role", (operation, endpoint, args) => {
  const text = (path: string) => [
    "nui 1", "module Piece() {", "  namespace Band {",
    "    line Edge = segment(start:(0,0),end:(7,0))",
    `    ${operation} ${path}${endpoint}(${args}) // keep`, "  }", "}"
  ].join("\n");
  for (const [path, direction, replacement] of [
    ["Edge", "expand", "Band::Edge"], ["Band::Edge", "shorten", "Edge"]
  ] as const) {
    const input = text(path);
    const { compiled, query } = compile(input);
    const from = input.lastIndexOf(path);
    const edit = query(from + 1)[direction];
    expect(edit).toEqual({ from, to: from + path.length, expectedText: path, newText: replacement });
    const changed = input.slice(0, edit!.from) + edit!.newText + input.slice(edit!.to);
    expect(changed).toBe(text(replacement));
    const after = compile(changed).compiled;
    for (const candidate of [compiled, after]) {
      expect(candidate.diagnostics).toEqual([]);
      expect(candidate.sourceTransformationSpelling?.recipesByStatementIndex.get(4)).toMatchObject({
        construction: operation, sourceStatementId: "generated-recipe:4", stageName: "$prefix:4",
        targets: [{ ownerId: "generated-recipe:3", stagePath: [], ...(endpoint ? { endpointKey: endpoint.slice(1) } : {}) }]
      });
    }
    expect(after.sourceTransformationSpelling?.recipesByStatementIndex.get(4)?.operation)
      .toEqual(compiled.sourceTransformationSpelling?.recipesByStatementIndex.get(4)?.operation);
  }
});

it.each([0, 1] as const)("preserves both ordered closed Module edge targets when editing member %s", ordinal => {
  const name = ordinal === 0 ? "First" : "Second";
  const text = (path: string) => [
    "nui 1", "module Piece() {", "  namespace Band {",
    "    line First = segment(start:(0,0),end:(7,0))", "    line Second = segment(start:(3,-10),end:(3,10))",
    `    edge [${ordinal === 0 ? path : "First"}#end, ${ordinal === 1 ? path : "Second"}#start](index:0) // keep`,
    "  }", "}"
  ].join("\n");
  for (const [path, direction, replacement] of [
    [name, "expand", `Band::${name}`], [`Band::${name}`, "shorten", name]
  ] as const) {
    const input = text(path);
    const { compiled, query } = compile(input);
    const from = input.lastIndexOf(path);
    const edit = query(from + 1)[direction];
    expect(edit).toEqual({ from, to: from + path.length, expectedText: path, newText: replacement });
    const changed = input.slice(0, edit!.from) + edit!.newText + input.slice(edit!.to);
    expect(changed).toBe(text(replacement));
    expect(query(from + path.length + 2)).toEqual({});
    for (const candidate of [compiled, compile(changed).compiled]) {
      expect(candidate.diagnostics).toEqual([]);
      expect(candidate.sourceTransformationSpelling?.recipesByStatementIndex.get(5)).toMatchObject({
        construction: "edge", sourceStatementId: "generated-recipe:5", stageName: "$prefix:5",
        operation: { kind: "edge", intersectionIndex: 0 },
        targets: [
          { ownerId: "generated-recipe:3", endpointKey: "end", stagePath: [] },
          { ownerId: "generated-recipe:4", endpointKey: "start", stagePath: [] }
        ]
      });
    }
  }
});

it.each([
  ["move", "from:(0,0),to:(10,0)", 0],
  ["move", "from:(0,0),to:(10,0)", 1],
  ["mirrorMove", "axis1:(0,0),axis2:(0,10)", 0],
  ["mirrorMove", "axis1:(0,0),axis2:(0,10)", 1]
] as const)("preserves both closed Module %s targets when editing selected member (args: %s, member: %s)",
  (operation, args, ordinal) => {
    const name = ordinal === 0 ? "First" : "Second";
    const text = (path: string) => [
      "nui 1", "module Piece() {", "  namespace Band {",
      "    line First = segment(start:(0,0),end:(7,0))", "    line Second = segment(start:(3,-10),end:(3,10))",
      `    ${operation} [${ordinal === 0 ? path : "First"}, ${ordinal === 1 ? path : "Second"}](${args}) // keep`,
      "  }", "}"
    ].join("\n");
    for (const [path, direction, replacement] of [
      [name, "expand", `Band::${name}`], [`Band::${name}`, "shorten", name]
    ] as const) {
      const input = text(path);
      const { compiled, query } = compile(input);
      const from = input.lastIndexOf(path);
      const edit = query(from + 1)[direction];
      expect(edit).toEqual({ from, to: from + path.length, expectedText: path, newText: replacement });
      const changed = input.slice(0, edit!.from) + edit!.newText + input.slice(edit!.to);
      expect(changed).toBe(text(replacement));
      const after = compile(changed).compiled;
      for (const candidate of [compiled, after]) {
        expect(candidate.diagnostics).toEqual([]);
        expect(candidate.sourceTransformationSpelling?.recipesByStatementIndex.get(5)).toMatchObject({
          construction: operation, stageName: "$prefix:5",
          targets: [
            { ownerId: "generated-recipe:3", stagePath: [] },
            { ownerId: "generated-recipe:4", stagePath: [] }
          ]
        });
      }
      expect(after.sourceTransformationSpelling?.recipesByStatementIndex.get(5)?.operation)
        .toEqual(compiled.sourceTransformationSpelling?.recipesByStatementIndex.get(5)?.operation);
    }
  });

it.each([
  ["move", "[1]", "", "from:(0,0),to:(10,0)", 0],
  ["move", "[1]", "", "from:(0,0),to:(10,0)", 1],
  ["mirrorMove", "[1]", "", "axis1:(0,0),axis2:(0,10)", 0],
  ["mirrorMove", "[1]", "", "axis1:(0,0),axis2:(0,10)", 1],
  ["extend", "[1]", "#start", "to:(-4,1)", null],
  ["move", "", "", "from:(0,0),to:(10,0)", null],
  ["mirrorMove", "", "", "axis1:(0,0),axis2:(0,10)", null]
] as const)("keeps the generated %s role (%s%s, args %s, member %s)", (op, selector, suffix, args, ordinal) => {
  const name = ordinal === 1 ? "Second" : "First";
  const fixture = (path: string) => [
    "nui 1", "for i in range(min:0,max:2,step:1) {", "  namespace Band {",
    "    line First = segment(start:(0,i),end:(7,i))", "    line Second = segment(start:(2,i),end:(9,i))",
    `    ${op} ${ordinal === null ? path + selector + suffix :
      `[${ordinal === 0 ? path : "First"}${selector}, ${ordinal === 1 ? path : "Second"}${selector}]`}(${args}) // keep`,
    "  }", "}"
  ].join("\n");
  for (const [path, direction, replacement] of [
    [name, "expand", `Band::${name}`], [`Band::${name}`, "shorten", name]
  ] as const) {
    const input = fixture(path);
    const { compiled, query } = compile(input);
    const from = input.lastIndexOf(path);
    const edit = query(from + 1)[direction];
    expect(edit).toEqual({ from, to: from + path.length, expectedText: path, newText: replacement });
    const changed = input.slice(0, edit!.from) + edit!.newText + input.slice(edit!.to);
    expect(changed).toBe(fixture(replacement));
    for (const candidate of [compiled, compile(changed).compiled]) {
      expect(candidate.diagnostics).toEqual([]);
      const recipe = candidate.sourceTransformationSpelling?.recipesByStatementIndex.get(5);
      expect(recipe).toMatchObject({ construction: op, stageName: "$prefix:5" });
      expect(recipe?.targets.map(({ ownerId, occurrenceIndex, endpointKey }) => [ownerId, occurrenceIndex, endpointKey]))
        .toEqual(ordinal === null
          ? [["generated-recipe:3", selector ? "1" : undefined, suffix ? "start" : undefined]]
          : [["generated-recipe:3", "1", undefined], ["generated-recipe:4", "1", undefined]]);
    }
  }
});
