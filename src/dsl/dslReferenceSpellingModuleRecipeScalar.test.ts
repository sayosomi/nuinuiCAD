import { expect, it } from "vitest";
import { compileDslDocument, parseDslSnapshot, queryDslReferenceSpellingEdits } from "@nuinuicad/nui-language";

const text = (form: string, instantiate: boolean) => [
  "nui 1", "const angle: number = 90", "module M() {", "  namespace Band {",
  "    const angle: number = 30", "    line Edge = segment(start:(0,0),end:(12,0))",
  `    move Edge(from:(0,0),to:(4,0),angleDeg:${form}) // keep`,
  "  }", "  export { Edge: Band::Edge }", "}", ...(instantiate ? ["instance One = M()"] : [])
].join("\n");
const compile = (normalizedSource: string) => {
  const source = { normalizedSource, sourceRevision: 1 };
  const preparsed = parseDslSnapshot(source, true);
  const compiled = compileDslDocument(normalizedSource, {
    preparsed, assignedStatementIds: new Map(preparsed.statements.map((_, i) => [i, `r-mod-n:${i}`]))
  });
  return { compiled, query: (position: number) => queryDslReferenceSpellingEdits(source, compiled, position) };
};

it.each([false, true])("spells the selected Module move angle with instance=%s", instantiate => {
  for (const direction of ["expand", "shorten"] as const) {
    const original = direction === "expand" ? "angle" : "Band::angle";
    const next = direction === "expand" ? "Band::angle" : "angle";
    const input = text(original, instantiate);
    const from = input.lastIndexOf(original);
    const { compiled, query } = compile(input);
    const edit = query(from + 1)[direction];
    expect(edit).toEqual({ from, to: from + original.length, expectedText: original, newText: next });
    const after = input.slice(0, edit!.from) + edit!.newText + input.slice(edit!.to);
    expect(after).toBe(text(next, instantiate));
    for (const candidate of [compiled, compile(after).compiled]) {
      expect(candidate.diagnostics).toEqual([]);
      expect(candidate.moduleSemanticAnalysis?.instances).toHaveLength(instantiate ? 1 : 0);
      const rec = candidate.moduleSemanticAnalysis?.definitions[0]?.bodyStatements.find(x => x.statementId === "r-mod-n:6");
      const slot = rec?.scalarExpressions.find(x => x.parameterKey === "angleDeg");
      expect(slot?.expression.references).toMatchObject([
        { resolution: "resolved", target: { kind: "moduleLocal", statementId: "r-mod-n:4" } }
      ]);
      const recipe = candidate.sourceTransformationSpelling?.recipesByStatementIndex.get(6);
      expect(recipe).toMatchObject({ id: "r-mod-n:6", operation: { kind: "move" } });
    }
  }
});

it("does not manufacture a root reference for a closed angle slot", () => {
  const input = text("::angle", false);
  const { compiled, query } = compile(input);
  expect(compiled.diagnostics.some(d => d.severity === "error")).toBe(true);
  expect(query(input.indexOf("::angle") + 2)).toEqual({});
});

it.each([
  ["extend Edge#end(to:(VALUE,0))", "point.x"],
  ["extend Edge#end(to:(0,VALUE))", "point.y"],
  ["move Edge(from:(VALUE,0),to:(20,0))", "startPoint.x"],
  ["move Edge(from:(0,VALUE),to:(0,10))", "startPoint.y"],
  ["move Edge(from:(0,0),to:(VALUE,0))", "endPoint.x"],
  ["move Edge(from:(0,0),to:(0,VALUE))", "endPoint.y"],
  ["move Edge(from:(0,0),to:(0,0),scale:VALUE)", "scale"],
  ["mirrorMove Edge(axis1:(VALUE,0),axis2:(3,10))", "axisPoint1.x"],
  ["mirrorMove Edge(axis1:(3,VALUE),axis2:(3,10))", "axisPoint1.y"],
  ["mirrorMove Edge(axis1:(3,0),axis2:(VALUE,10))", "axisPoint2.x"],
  ["mirrorMove Edge(axis1:(3,0),axis2:(3,VALUE))", "axisPoint2.y"]
] as const)("edits only the direct Module scalar %s (%s)", (operation, key) => {
  const fixture = (path: string) => [
    "nui 1", "const dx: number = 3", "module Piece() {", "  namespace Band {",
    "    const dx: number = 3",
    key === "point.y" ? "    line Edge = segment(start:(0,0),end:(0,12))" : "    line Edge = segment(start:(0,0),end:(12,0))",
    `    ${operation.replace("VALUE", path)} // keep`, "  }", "}"
  ].join("\n");
  for (const [path, direction, replacement] of [
    ["dx", "expand", "Band::dx"], ["Band::dx", "shorten", "dx"]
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
      const entry = candidate.moduleSemanticAnalysis?.definitionsByStatementId.get("r-mod-n:2")?.bodyStatements
        .find(statement => statement.statementIndex === 6);
      expect(entry?.scalarExpressions.find(slot => slot.parameterKey === key)?.expression.references).toMatchObject([
        { resolution: "resolved", target: { kind: "moduleLocal", statementId: "r-mod-n:4" } }
      ]);
      expect(candidate.sourceTransformationSpelling?.recipesByStatementIndex.get(6)).toMatchObject({
        sourceStatementId: "r-mod-n:6", stageName: "$prefix:6",
        targets: [{ ownerId: "r-mod-n:5" }]
      });
    }
  }
});

it.each([0, 1] as const)("edits only repeated eager Module recipe operand %s", selected => {
  const fixture = (path: string) => [
    "nui 1", "const dx: number = 3", "module Piece() {", "  namespace Band {",
    "    const dx: number = 3", "    point P = coordinate(x:2,y:0)", "    line Edge = segment(start:(0,0),end:(12,0))",
    `    move Edge(from:(0,0),to:(${selected === 0 ? path : "dx"}+P#x+${selected === 1 ? path : "dx"},dx)) // keep`, "  }", "}"
  ].join("\n");
  for (const [path, direction, replacement] of [
    ["dx", "expand", "Band::dx"], ["Band::dx", "shorten", "dx"]
  ] as const) {
    const input = fixture(path);
    const { compiled, query } = compile(input);
    const start = input.indexOf("to:(");
    const from = selected === 0 ? start + 4 : input.indexOf("+P#x+", start) + 5;
    const edit = query(from + 1)[direction];
    expect(edit).toEqual({ from, to: from + path.length, expectedText: path, newText: replacement });
    const changed = input.slice(0, edit!.from) + edit!.newText + input.slice(edit!.to);
    expect(changed).toBe(fixture(replacement));
    for (const candidate of [compiled, compile(changed).compiled]) {
      expect(candidate.diagnostics).toEqual([]);
      const body = candidate.moduleSemanticAnalysis?.definitionsByStatementId.get("r-mod-n:2")?.bodyStatements
        .find(statement => statement.statementIndex === 7);
      const x = body?.scalarExpressions.find(slot => slot.parameterKey === "endPoint.x");
      expect(x?.expression.references).toMatchObject([
        { target: { kind: "moduleLocal", statementId: "r-mod-n:4" } },
        { target: { kind: "moduleLocal", statementId: "r-mod-n:4" } }
      ]);
      expect(x?.expression.geometryProperties).toMatchObject([
        { target: { kind: "sourceGeometryProperty", statementId: "r-mod-n:5", property: "x" } }
      ]);
    }
  }
});

it("spells the source Module edge index without touching its target list", () => {
  const input = [
    "nui 1", "module Piece() {", "  namespace Band {", "    const pick: number = 0",
    "    line Edge = segment(start:(0,0),end:(12,0))", "    line Other = segment(start:(3,-10),end:(3,10))",
    "    edge [Edge#end, Other#start](index:pick)", "  }", "}"
  ].join("\n");
  const from = input.lastIndexOf("pick");
  const { query } = compile(input);
  expect(query(from + 1).expand).toEqual({ from, to: from + 4, expectedText: "pick", newText: "Band::pick" });
});

it.each([true, false])("uses the exact Module operand even when literal activation is %s", active => {
  const fixture = (path: string) => [
    "nui 1", "module Piece() {", "  namespace Band {",
    "    const dx: number = 3", "    point P = coordinate(x:2,y:0)",
    "    line Edge = segment(start:(0,0),end:(12,0))",
    `    move Edge(from:(0,0),to:(if (${active}) { ${path}+P#x } else { 40 },0)) // keep`, "  }", "}"
  ].join("\n");
  for (const [path, direction, replacement] of [
    ["dx", "expand", "Band::dx"], ["Band::dx", "shorten", "dx"]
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
      const entry = candidate.moduleSemanticAnalysis?.definitionsByStatementId.get("r-mod-n:1")?.bodyStatements
        .find(statement => statement.statementIndex === 6);
      const slot = entry?.scalarExpressions.find(expression => expression.parameterKey === "endPoint.x");
      expect(slot?.expression.ast).toMatchObject({ kind: "valueIf", condition: { kind: "booleanLiteral", value: active } });
      expect(slot?.expression.references).toMatchObject([{ target: { kind: "moduleLocal", statementId: "r-mod-n:3" } }]);
    }
  }
});

it.each([false, true])("spells only the selected branch operand under an exact caller guard (instances=%s)", instantiate => {
  const fixture = (operand: string) => [
    "nui 1", "module Piece(gate: boolean) {", "  namespace Band {",
    "    const dx: number = 3", "    line Edge = segment(start:(0,0),end:(12,0))",
    `    move Edge(from:(0,0),to:(if (gate) { ${operand} } else { 40 },0)) // keep`, "  }", "}",
    ...(instantiate ? ["instance Left = Piece(gate:true)", "instance Right = Piece(gate:false)"] : [])
  ].join("\n");
  for (const [name, direction, replacement] of [
    ["dx", "expand", "Band::dx"], ["Band::dx", "shorten", "dx"]
  ] as const) {
    const input = fixture(name);
    const start = input.lastIndexOf(name);
    const { compiled, query } = compile(input);
    for (const candidate of [compiled, compile(fixture(replacement)).compiled]) {
      expect(candidate.diagnostics).toEqual([]);
      expect(candidate.moduleSemanticAnalysis?.instances).toHaveLength(instantiate ? 2 : 0);
      const entry = candidate.moduleSemanticAnalysis?.definitionsByStatementId.get("r-mod-n:1")?.bodyStatements
        .find(statement => statement.statementIndex === 5);
      const slot = entry?.scalarExpressions.find(expression => expression.parameterKey === "endPoint.x");
      expect(slot?.expression.references).toMatchObject([
        { target: { kind: "parameter", definitionStatementId: "r-mod-n:1", parameterIndex: 0 } },
        { target: { kind: "moduleLocal", statementId: "r-mod-n:3" } }
      ]);
      expect(slot?.expression.ast).toMatchObject({
        kind: "valueIf", condition: { kind: "reference", name: "gate" },
        thenBranch: { kind: "reference" }, elseBranch: { kind: "numberLiteral", value: 40 }
      });
      expect(candidate.sourceTransformationSpelling?.recipesByStatementIndex.get(5))
        .toMatchObject({ sourceStatementId: "r-mod-n:5", stageName: "$prefix:5", targets: [{ ownerId: "r-mod-n:4" }] });
    }
    const edit = query(start + 1)[direction];
    expect(edit).toEqual({ from: start, to: start + name.length, expectedText: name, newText: replacement });
    expect(input.slice(0, edit!.from) + edit!.newText + input.slice(edit!.to)).toBe(fixture(replacement));
    expect(query(input.lastIndexOf("gate)"))).toEqual({});
    expect(query(input.indexOf("{ 40 }") + 2)).toEqual({});
  }
});

it.each([
  ["Anchor", false], ["Delta", false], ["Anchor", true], ["Delta", true]
] as const)("preserves the exact %s operand and instance ownership (materialized=%s)", (name, instantiate) => {
  const fixture = (path: string) => [
    "nui 1", "const Delta: number = 77", "module Piece(width: number) {", "  namespace Band {",
    "    const Delta: number = 2", "    point Anchor = coordinate(x:width,y:0)", "    line Edge = segment(start:(0,0),end:(12,0))",
    `    move Edge(from:(0,0),to:(${name === "Anchor" ? path : "Anchor"}#x+${name === "Delta" ? path : "Delta"},0))`,
    "  }", "}", ...(instantiate ? ["instance A = Piece(width:3)", "instance B = Piece(width:7)"] : [])
  ].join("\n");
  for (const [path, direction, replacement] of [
    [name, "expand", `Band::${name}`], [`Band::${name}`, "shorten", name]
  ] as const) {
    const input = fixture(path);
    const from = input.lastIndexOf(path);
    const { compiled, query } = compile(input);
    const edit = query(from + 1)[direction];
    expect(edit).toEqual({ from, to: from + path.length, expectedText: path, newText: replacement });
    const changed = input.slice(0, edit!.from) + edit!.newText + input.slice(edit!.to);
    expect(changed).toBe(fixture(replacement));
    for (const candidate of [compiled, compile(changed).compiled]) {
      expect(candidate.diagnostics).toEqual([]);
      const body = candidate.moduleSemanticAnalysis?.definitionsByStatementId.get("r-mod-n:2")?.bodyStatements
        .find(statement => statement.statementIndex === 7);
      const x = body?.scalarExpressions.find(slot => slot.parameterKey === "endPoint.x")?.expression;
      expect(x?.references).toMatchObject([{ target: { kind: "moduleLocal", statementId: "r-mod-n:4" } }]);
      expect(x?.geometryProperties).toMatchObject([{ target: { kind: "sourceGeometryProperty", statementId: "r-mod-n:5", property: "x" } }]);
      expect(candidate.sourceTransformationSpelling?.recipesByStatementIndex.get(7)).toMatchObject({
        sourceStatementId: "r-mod-n:7", stageName: "$prefix:7", targets: [{ ownerId: "r-mod-n:6" }]
      });
      const recipes = (candidate.runtimeTransformationRecipes ?? []).filter(recipe => recipe.sourceStatementId === "r-mod-n:7");
      expect(recipes).toHaveLength(instantiate ? 2 : 0);
      expect(recipes.map(recipe => recipe.runtimeInstancePath)).toEqual(instantiate ? [["r-mod-n:10"], ["r-mod-n:11"]] : []);
      expect(new Set(recipes.map(recipe => recipe.id)).size).toBe(recipes.length);
      expect(new Set(recipes.map(recipe => recipe.targets[0]?.ownerId)).size).toBe(recipes.length);
      for (const recipe of recipes) {
        const target = recipe.targets[0]?.ownerId;
        expect(target && candidate.moduleMaterialization?.originByRuntimeElementId.get(target)).toMatchObject({
          sourceStatementId: "r-mod-n:6", instancePath: recipe.runtimeInstancePath
        });
      }
    }
  }
});

const keys = ["path", "point1", "point2"] as const;
const names = ["Guide", "P", "Q"] as const;
const measure = (role: number, spelling: string, instantiate: boolean, guarded = false) => {
  const args = keys.map((key, i) => `${key}: ${i === role ? spelling : names[i]}`).join(", ");
  const call = `pathDistance(${args})`;
  return [
    "nui 1", "point P = coordinate(x: 88, y: 0)", "module Piece() {", "  namespace Band {",
    "    point P = coordinate(x: 2, y: 0)", "    point Q = coordinate(x: 12, y: 0)",
    "    line Guide = segment(start: P, end: Q)", "    line Edge = segment(start: (0, 0), end: (12, 0))",
    `    move Edge(from: (0, 0), to: (${guarded ? `if (true) { ${call} } else { 0 }` : call}, 0)) // keep`,
    "  }", "}", ...(instantiate ? ["instance M = Piece()"] : [])
  ].join("\n");
};

it.each(names.flatMap((name, role) => [false, true].flatMap(instantiate => [
  { name, role, instantiate, direction: "expand" as const, spelling: name, replacement: `Band::${name}` },
  { name, role, instantiate, direction: "shorten" as const, spelling: `Band::${name}`, replacement: name }
])))("edits only Module measurement operand $role ($direction, materialized=$instantiate)", ({ role, instantiate, direction, spelling, replacement }) => {
  const original = measure(role, spelling, instantiate);
  const from = original.indexOf(`${keys[role]}: ${spelling}`) + keys[role]!.length + 2;
  expect(original.slice(from, from + spelling.length)).toBe(spelling);
  const { compiled, query } = compile(original);
  expect(compiled.diagnostics).toEqual([]);
  const action = query(from)[direction];
  expect(action).toEqual({ from, to: from + spelling.length, expectedText: spelling, newText: replacement });
  const edited = original.slice(0, action!.from) + action!.newText + original.slice(action!.to);
  expect(edited).toBe(measure(role, replacement, instantiate));
  for (const c of [compiled, compile(edited).compiled]) {
    expect(c.diagnostics).toEqual([]);
    const definition = c.moduleSemanticAnalysis?.definitionsByStatementId.get("r-mod-n:2");
    const recipe = c.sourceTransformationSpelling?.recipesByStatementIndex.get(8);
    expect(recipe).toMatchObject({ sourceStatementId: "r-mod-n:8", stageName: "$prefix:8" });
    const slot = definition?.bodyStatements.find(x => x.statementIndex === 8)?.scalarExpressions
      .find(x => x.parameterKey === "endPoint.x");
    expect(slot?.expression.type).toEqual({ kind: "number" });
    expect(slot?.expression.geometryBuiltinArguments.map(({ argumentIndex, reference }) =>
      [argumentIndex, reference.resolution, reference.target?.kind === "sourceGeometry" ? reference.target.statementId : null])).toEqual([
      [0, "resolved", "r-mod-n:6"], [1, "resolved", "r-mod-n:4"], [2, "resolved", "r-mod-n:5"]
    ]);
    expect(c.runtimeTransformationRecipes?.filter(r => r.sourceStatementId === "r-mod-n:8").length ?? 0)
      .toBe(instantiate ? 1 : 0);
  }
});

it("keeps guarded measurement outside this exact direct admission", () => {
  const source = measure(0, "Guide", true, true);
  const { query } = compile(source);
  expect(query(source.indexOf("path: Guide") + 6)).toEqual({});
});

it("keeps a reordered measurement endpoint role and its preceding recipe prefix", () => {
  const fixture = (receiver: string) => [
    "nui 1", "module Piece() {", "  namespace Band {",
    "    line Guide = segment(start: (0, 0), end: (10, 0))",
    "    line Edge = segment(start: (0, 0), end: (12, 0))",
    "    move Guide(from: (0, 0), to: (0, 0), scale: 2)",
    `    move Edge(from: (0, 0), to: (pathDistance(point2: ${receiver}#end, path: Guide, point1: Guide#start), 0))`,
    "    move Guide(from: (0, 0), to: (0, 0), scale: 3)", "  }", "}", "instance M = Piece()"
  ].join("\n");
  const source = fixture("Guide");
  const from = source.indexOf("point2: Guide") + "point2: ".length;
  const { compiled, query } = compile(source);
  const edit = query(from + 1).expand;
  expect(edit).toEqual({ from, to: from + 5, expectedText: "Guide", newText: "Band::Guide" });
  expect(query(from + "Guide#".length)).toEqual({});
  const edited = source.slice(0, edit!.from) + edit!.newText + source.slice(edit!.to);
  expect(edited).toBe(fixture("Band::Guide"));
  for (const c of [compiled, compile(edited).compiled]) {
    expect(c.diagnostics).toEqual([]);
    const definition = c.moduleSemanticAnalysis?.definitionsByStatementId.get("r-mod-n:1");
    const slot = definition?.bodyStatements.find(x => x.statementIndex === 6)?.scalarExpressions
      .find(x => x.parameterKey === "endPoint.x");
    expect(slot?.expression.geometryBuiltinArguments).toMatchObject([
      { argumentIndex: 2, reference: { target: { statementId: "r-mod-n:3", pointKey: "end", stagePath: ["$prefix:5"] } } },
      { argumentIndex: 0, reference: { target: { statementId: "r-mod-n:3", stagePath: ["$prefix:5"] } } },
      { argumentIndex: 1, reference: { target: { statementId: "r-mod-n:3", pointKey: "start", stagePath: ["$prefix:5"] } } }
    ]);
  }
});

it("does not look up the lexical names of unselected measurement roles", () => {
  const normalizedSource = measure(0, "Guide", true);
  const { compiled } = compile(normalizedSource);
  const namespace = compiled.sourceLexicalNamespace!;
  const lookups: string[] = [];
  const declarationsByScopeAndName = new Map([...namespace.declarationsByScopeAndName].map(([scope, names]) => {
    const observed = new Map(names);
    observed.get = name => {
      lookups.push(name);
      return names.get(name);
    };
    return [scope, observed] as const;
  }));
  const found = queryDslReferenceSpellingEdits({ normalizedSource, sourceRevision: 1 },
    { ...compiled, sourceLexicalNamespace: { ...namespace, declarationsByScopeAndName } },
    normalizedSource.indexOf("path: Guide") + "path: G".length);
  expect(found.expand?.newText).toBe("Band::Guide");
  expect(lookups).toContain("Guide");
  expect(lookups).not.toContain("P");
  expect(lookups).not.toContain("Q");
});
