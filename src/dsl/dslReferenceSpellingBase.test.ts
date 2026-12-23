import { afterAll, describe, expect, it } from "vitest";
import { compileDslDocument, createNuiLanguageSession, parseDslSnapshot } from "@nuinuicad/nui-language";
import { isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { createRustStdioParityClient } from "../../test/evaluationParitySupport";
import { buildRustEvaluationInput } from "../geometry/rustEvaluationInput";
import { evaluationPayloadToResult } from "../geometry/evaluationPayload";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";
import { evaluateElements } from "../geometry/evaluate";

const compile = (body: string) => {
  const source = "nui 1\n" + body;
  const preparsed = parseDslSnapshot({normalizedSource: source, sourceRevision: 1}, true);
  const compiled = compileDslDocument(source, {
    preparsed,
    assignedStatementIds: new Map(preparsed.statements.map((_, index) => [index, `statement:${index}`]))
  });
  return compiled;
};

const evaluate = (c: ReturnType<typeof compile>) => {
  expect(c.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
  if (!isLastGoodDslDocument(c)) throw new Error("missing canonical document");
  const elements = c.document.elements;
  const options = buildEvaluationOptions({
    compiledDocument: c,
    evaluationLimitIndex: undefined
  });
  const result = evaluateElements(elements, options);
  expect(result.errors).toEqual([]);
  const value = (name: string) => result.computedGeometry.get(elements.find((element) => element.name === name)!.id);
  return { value };
};

describe("#2120 exact Base: independent compiler source-identity controls", () => {
  it.each([["inner", 7], ["value", 7]])("restores outer optional binder after inner %s scope", (name, y) => {
    const c = compile([
      "const value: number = 99",
      "const outer: number? = 5",
      "const inner: number? = 2",
      `const result: number = match outer { none => 0 some value => (match inner { none => 0 some ${name} => ${name} }) + value }`,
      "point Probe = coordinate(x: ::value, y: result)"
    ].join("\n"));
    expect(evaluate(c).value("Probe")).toMatchObject({ kind: "point", x: 99, y });
  });

  it.each([[true, "item", 2], [false, "item", 3], [true, "other", 2], [false, "other", 3]])(
    "separates the two map bodies (flag=%s, second binder=%s)",
    (flag, binder, x) => {
      const c = compile([
        "const src: number[] = [1, 2]",
        "const item: number = 99",
        `const flag: boolean = ${flag}`,
        `const mapped: number[] = if (flag) { for item in src { item + 1 } } else { for ${binder} in src { ${binder} + 2 } }`,
        "const single: number[] = for item in src { item + 1 }",
        "const result: number = mapped[0]",
        "const control: number = single[0]",
        "point Probe = coordinate(x: result, y: control)"
      ].join("\n"));
      expect(evaluate(c).value("Probe")).toMatchObject({ kind: "point", x, y: 2 });
      const maps = c.scalarProgram?.collectionValues?.filter((v) => v.kind === "map") ?? [];
      expect(maps).toHaveLength(3);
      expect(new Set(maps.map((m) => m.binderId)).size).toBe(3);
    }
  );

  it.each([["none", 2], ["[8]", 8]])("compiles a lazy map in the coalesce fallback (%s)", (maybe, x) => {
    const c = compile([
      "const src: number[] = [1, 2]",
      `const maybe: number[]? = ${maybe}`,
      "const mapped: number[] = maybe ?? for item in src { item + 1 }",
      "const result: number = mapped[0]",
      "point Probe = coordinate(x: result, y: 0)"
    ].join("\n"));
    expect(evaluate(c).value("Probe")).toMatchObject({ kind: "point", x, y: 0 });
    expect(c.scalarProgram?.collectionValues?.map((v) => v.kind)).toEqual(expect.arrayContaining(["coalesce", "map"]));
  });

  it("passes independent array and ordinary numeric-hole controls", () => {
    const c = compile([
      "const numbers: number[] = [10, 20, 30]",
      "const i: number = 0",
      "const selected: number = numbers[i + 1]",
      "const count: number = numbers.length",
      "point Probe = coordinate(x: selected, y: count)",
      'text Control = label(text: "${selected} ${count}", anchor: none, size: 3)'
    ].join("\n"));
    const result = evaluate(c);
    expect(result.value("Probe")).toMatchObject({ kind: "point", x: 20, y: 3 });
    expect(result.value("Control")).toMatchObject({ kind: "text", text: "20 3" });
  });

  it.each([["inner", "7"], ["none", "0"]] as const)("uses the optional record receiver in a text hole (%s)", (inner, expected) => {
    const c = compile([
      "record Inner(x: number)",
      "record Box(inner: Inner?)",
      "const inner: Inner = Inner(x: 7)",
      `const aliased: Box = Box(inner: ${inner})`,
      "const control: number = aliased.inner?.x ?? 0",
      'text Control = label(text: "${control}", anchor: none, size: 3)',
      'text T = label(text: "${::aliased.inner?.x ?? 0}", anchor: none, size: 3)'
    ].join("\n"));
    const result = evaluate(c);
    expect(result.value("Control")).toMatchObject({ kind: "text", text: expected });
    expect(result.value("T")).toMatchObject({ kind: "text", text: expected });
  });

  it("uses immutable point value rather than drawable identity in a text hole", () => {
    const c = compile([
      "point A = coordinate(x: 12, y: 4)",
      "const p: point = A",
      "const control: number = p#x",
      'text Control = label(text: "${control}", anchor: none, size: 3)',
      'text T = label(text: "${::p#x}", anchor: none, size: 3)'
    ].join("\n"));
    const result = evaluate(c);
    expect(result.value("Control")).toMatchObject({ kind: "text", text: "12" });
    expect(result.value("T")).toMatchObject({ kind: "text", text: "12" });
  });

  it.each(["", "::"])("uses independent typed-declaration and template paths (%s prefix)", (p) => {
    const c = compile([
      "const numbers: number[] = [10, 20, 30]",
      "const i: number = 0",
      "const selected: number = numbers[i + 1]",
      "const count: number = numbers.length",
      "point Probe = coordinate(x: selected, y: count)",
      'text Control = label(text: "${selected} ${count}", anchor: none, size: 3)',
      'text T = label(text: "${' + p + 'numbers[' + p + 'i + 1]} ${' + p + 'numbers.length}", anchor: none, size: 3)'
    ].join("\n"));
    const result = evaluate(c);
    expect(result.value("Probe")).toMatchObject({ kind: "point", x: 20, y: 3 });
    expect(result.value("Control")).toMatchObject({ kind: "text", text: "20 3" });
    expect(result.value("T")).toMatchObject({ kind: "text", text: "20 3" });
  });
});

describe("#2120 closed Slice 0 baseline for exact source identities", () => {
  it.each(["width", "::width"])("S1 resolves both occurrences to the actual root binding (%s)", prefix => {
    const c = compile([
      "const width: number = 50",
      "const other: number = 50",
      `const result: number = ${prefix} + width`
    ].join("\n"));
    const selected = c.scalarProgram?.statements.find(statement => statement.bindingId === "binding:statement:3");
    expect(c.diagnostics).toEqual([]);
    expect(selected?.declaration.initializer).toMatchObject({
      kind: "binary", left: {kind: "reference", bindingId: "binding:statement:1"},
      right: {kind: "reference", bindingId: "binding:statement:1"}
    });
  });

  it("S2 distinguishes an absolute outer reference from a same-valued shadow", () => {
    const source = [
      "nui 1",
      "const width: number = 50",
      "namespace Copy {",
      "  const width: number = ::width",
      "  const result: number = width",
      "}"
    ].join("\n");
    const session = createNuiLanguageSession(source);
    const outer = source.indexOf("width");
    const inner = source.indexOf("width", outer + 1);
    const qualified = source.indexOf("::width");
    const local = source.lastIndexOf("width");
    expect(session.definition(qualified + 3)?.declarationRange).toEqual({from: outer, to: outer + 5});
    expect(session.definition(local + 1)?.declarationRange).toEqual({from: inner, to: inner + 5});
  });

  const rust = createRustStdioParityClient(process.cwd(), {targetDirectory: process.env.CARGO_TARGET_DIR ?? "/tmp/nui2120-s0-rust"});
  afterAll(async () => { await rust.dispose(); });

  it.each([
    [true, "none", 2, 2],
    [false, "none", 3, 2],
    [true, "[8]", 2, 8]
  ] as const)("C2 actual Rust and TS preserve branch identity (flag=%s, maybe=%s)", async (flag, maybe, x, y) => {
    const c = compile([
      "const src: number[] = [1, 2]",
      `const flag: boolean = ${flag}`,
      "const selected: number[] = if (flag) { for item in src { item + 1 } } else { for item in src { item + 2 } }",
      `const maybe: number[]? = ${maybe}`,
      "const folded: number[] = maybe ?? for item in src { item + 1 }",
      "point Probe = coordinate(x: selected[0], y: folded[0])"
    ].join("\n"));
    expect(c.diagnostics.filter(d => d.severity === "error")).toEqual([]);
    if (!isLastGoodDslDocument(c)) throw new Error("missing canonical document");
    const maps = c.scalarProgram?.collectionValues?.filter(map => map.kind === "map") ?? [];
    expect(maps).toHaveLength(3);
    expect(new Set(maps.map(map => map.binderId)).size).toBe(3);
    const opts = buildEvaluationOptions({compiledDocument: c, evaluationLimitIndex: undefined});
    const elements = c.document.elements;
    const id = elements.find(el => el.name === "Probe")?.id;
    if (!id) throw new Error("missing Probe");
    expect(evaluate(c).value("Probe")).toMatchObject({kind: "point", x, y});
    const result = evaluationPayloadToResult(await rust.evaluateInput(buildRustEvaluationInput(elements, opts)));
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.get(id)).toMatchObject({kind: "point", x, y});
  }, 60_000);

  it.each([false, true])("keeps grouped record and collection owners separate from an instance in TS and Rust (%s)", async shadow => {
    const c = compile([
      "record Pair(x: number)", "const idx: number = 0", "namespace Section {",
      "  const nums: number[] = [7, 8]",
      "  const row: Pair = Pair(x: 7)", "  const rows: Pair[] = [Pair(x: 7), Pair(x: 8)]",
      "  point A = coordinate(x: 7, y: 7)", "  point B = coordinate(x: 8, y: 8)",
      "  const pts: point[] = [A, B]", "}",
      "module Maker() {", "  const nums: number[] = [7, 8]",
      "  const row: Pair = Pair(x: 7)", "  const rows: Pair[] = [Pair(x: 7), Pair(x: 8)]",
      "  point A = coordinate(x: 7, y: 7)", "  point B = coordinate(x: 8, y: 8)",
      "  const pts: point[] = [A, B]", "  export { nums, row, rows, pts }", "}",
      "namespace Inner {", ...(shadow ? ["  instance Section = Maker()"] : []),
      "  const scalar: number = ::Section::nums[idx]",
      "  const alias: Pair = ::Section::row",
      "  const field: number = ::Section::rows[idx].x",
      "  const chosen: point = ::Section::pts[idx] + (1, 2)",
      "  point P = from(source: chosen)",
      "  point Q = coordinate(x: scalar + alias.x, y: field)",
      "}"
    ].join("\n"));
    expect(c.diagnostics.filter(d => d.severity === "error")).toEqual([]);
    if (!isLastGoodDslDocument(c)) throw new Error("missing canonical document");
    const sem = c.moduleSemanticAnalysis ?? c.sourceSemanticAnalysis;
    const indexOf = (name: string) => c.statements.findIndex(statement => statement.kind === "typedDeclaration" && statement.name === name);
    expect(sem?.rootScalarExpressionsByStatementId.get(`statement:${indexOf("scalar")}`)?.expression.references)
      .toContainEqual(expect.objectContaining({ target: expect.objectContaining({kind: "collectionValue", statementId: "statement:4"}) }));
    expect(sem?.rootRecordValuesByStatementId.get(`statement:${indexOf("alias")}`)?.valueExpression)
      .toMatchObject({kind: "reference", reference: { target: {kind: "recordValue", statementId: "statement:5"} }});
    expect(sem?.rootScalarExpressionsByStatementId.get(`statement:${indexOf("field")}`)?.expression.geometryProperties)
      .toMatchObject([{target: {kind: "recordField", field: {recordStatementId: "statement:1", fieldIndex: 0},
        record: {kind: "recordCollectionIndex", collectionValueId: "statement:6"} }}]);
    expect(c.geometryValueProgram?.find(entry => entry.sourceStatementIndex === indexOf("chosen"))?.construction)
      .toMatchObject({kind: "offsetPoint", from: { target: { kind: "geometryInputTarget",
        target: {collectionValueId: "statement:9", index: {bindingId: "binding:statement:2"}} } }});
    const opts = buildEvaluationOptions({compiledDocument: c, evaluationLimitIndex: undefined});
    const elements = c.document.elements;
    const result = evaluationPayloadToResult(await rust.evaluateInput(buildRustEvaluationInput(elements, opts)));
    expect(result.errors).toEqual([]);
    const ts = evaluate(c);
    for (const [name, x, y] of [["P", 8, 9], ["Q", 14, 7]] as const) {
      const id = elements.find(el => el.name === name)?.id;
      if (!id) throw new Error(`missing ${name}`);
      expect(ts.value(name)).toMatchObject({kind: "point", x, y});
      expect(result.computedGeometry.get(id)).toMatchObject({kind: "point", x, y});
    }
  }, 60_000);
});

describe("#2120 production Base: scalar, geometry, record and collection controls", () => {
  it.each(["", "::"])("S3 retains authored numeric/template slots and the exact geometry owner (%s)", prefix => {
    const c = compile([
      "const width: number = 50",
      `point P = coordinate(x: ${prefix}width, y: width)`,
      "point Other = coordinate(x: 50, y: 50)",
      `const read: number = ${prefix}P#x`,
      'text Tag = label(text: "${' + prefix + 'width} ${read}", anchor: none, size: 3)'
    ].join("\n"));
    const result = evaluate(c);
    expect(result.value("Tag")).toMatchObject({kind: "text", text: "50 50"});
    const p = c.document?.elements.find(element => element.name === "P");
    const read = c.scalarProgram?.statements.find(statement => statement.bindingId === "binding:statement:4");
    expect(read?.declaration.initializer).toMatchObject({kind: "geometryProperty", elementId: p?.id, property: "x"});
    expect(p?.id).not.toBe(c.document?.elements.find(element => element.name === "Other")?.id);
    const x = c.numericBindings?.get("2:x");
    expect(x?.typedExpression).toMatchObject({kind: "reference", bindingId: "binding:statement:1"});
  });

  it.each(["", "::"])("S4 point-offset receiver and scalar preserve separate source identities (%s)", prefix => {
    const body = [
      "point Origin = coordinate(x: 100, y: 50)",
      "const Shift: number = 5",
      `const P: point = ${prefix}Origin + (${prefix}Shift, -10)`,
      'text Tag = label(text: "close", anchor: Origin - (Shift, -10), size: 3)'
    ];
    const c = compile(body.join("\n"));
    expect(evaluate(c).value("Tag")).toMatchObject({kind: "text", anchor: {x: 95, y: 60}});
    const source = ["nui 1", ...body].join("\n");
    const session = createNuiLanguageSession(source);
    for (const name of ["Origin", "Shift"]) {
      const declaration = source.indexOf(name);
      const use = source.indexOf(name, declaration + name.length);
      expect(session.definition(use + 1)?.declarationRange).toEqual({from: declaration, to: declaration + name.length});
    }
  });

  it.each(["", "::"])("S5 ordinary Bezier scalar proof is independent of local argument references (%s)", prefix => {
    const body = [
      "const len: number = 6",
      `curve Probe = bezier(start: (0, 0), end: (100, 0), startLength: ${prefix}len, endLength: .startLength * 0.8 + len)`
    ];
    const c = compile(body.join("\n"));
    expect(evaluate(c).value("Probe")).toMatchObject({kind: "bezierCurve"});
    const source = ["nui 1", ...body].join("\n");
    const session = createNuiLanguageSession(source);
    const declared = source.indexOf("len");
    const mentions = [...source.matchAll(/\blen\b/g)].map(m => m.index);
    expect(mentions).toHaveLength(3);
    for (const site of mentions.slice(1)) {
      expect(session.definition(site + 1)?.declarationRange).toEqual({from: declared, to: declared + 3});
    }
  });

  it.each(["", "::"])("R1/R2 keep the record receiver and field distinct (%s)", prefix => {
    const body = [
      "record Inner(x: number)",
      "record Box(inner: Inner?)",
      "const inner: Inner = Inner(x: 7)",
      "const aliased: Box = Box(inner: inner)",
      "const other: Box = Box(inner: inner)",
      `const count: number = ${prefix}aliased.inner?.x ?? 0`,
      "point Probe = coordinate(x: count, y: 0)"
    ];
    const c = compile(body.join("\n"));
    expect(evaluate(c).value("Probe")).toMatchObject({kind: "point", x: 7, y: 0});
    const source = ["nui 1", ...body].join("\n");
    const session = createNuiLanguageSession(source);
    const receiver = source.indexOf("aliased");
    const use = source.lastIndexOf("aliased");
    expect(session.definition(use + 1)?.declarationRange).toEqual({from: receiver, to: receiver + 7});
    const field = source.indexOf("x: number");
    expect(session.definition(source.lastIndexOf("?.x") + 2)?.declarationRange).toEqual({from: field, to: field + 1});
  });

  it.each(["", "::"])("C1 separates the exact collection and index bindings (%s)", prefix => {
    const body = [
      "const items: number[] = [7, 7]",
      "const otherItems: number[] = [7, 7]",
      "const i: number = 0",
      "const otherIndex: number = 0",
      `const count: number = ${prefix}items[${prefix}i]`,
      "point Probe = coordinate(x: count, y: 0)"
    ];
    const c = compile(body.join("\n"));
    expect(evaluate(c).value("Probe")).toMatchObject({kind: "point", x: 7, y: 0});
    expect(c.scalarProgram?.statements.find(st => st.bindingId === "binding:statement:5")?.declaration.initializer)
      .toMatchObject({kind: "collectionIndex", index: {kind: "reference", bindingId: "binding:statement:3"}});
    const source = ["nui 1", ...body].join("\n");
    const session = createNuiLanguageSession(source);
    const declared = source.indexOf("items");
    expect(session.definition(source.lastIndexOf("items") + 1)?.declarationRange)
      .toEqual({from: declared, to: declared + 5});
  });

  it.each(["", "::"])("G1 keeps an immutable geometry source distinct from its backing drawable (%s)", prefix => {
    const body = [
      "point A = coordinate(x: 0, y: 0)",
      "const p: point = A",
      `const q: point = ${prefix}p`,
      "point Probe = from(source: q)"
    ];
    const c = compile(body.join("\n"));
    expect(evaluate(c).value("Probe")).toMatchObject({kind: "point", x: 0, y: 0});
    const source = ["nui 1", ...body].join("\n");
    const session = createNuiLanguageSession(source);
    const declared = source.indexOf("p: point");
    const aliasUse = source.indexOf("p\n", declared);
    expect(session.definition(aliasUse)?.declarationRange).toEqual({from: declared, to: declared + 1});
  });
});

describe("#2120 Slice 0 definition sites, carry and negative controls", () => {
  it.each(["", "::"])("R3 defaults and computed fields read the definition's binding (%s)", prefix => {
    const body = [
      "const allowance: number = 5",
      `record Seam(wide: number = ${prefix}allowance) {`,
      `  const notch: number = self.wide + ${prefix}allowance`,
      "}",
      "const seam: Seam = Seam()",
      "const result: number = seam.notch",
      "point Probe = coordinate(x: result, y: 0)"
    ];
    const c = compile(body.join("\n"));
    expect(evaluate(c).value("Probe")).toMatchObject({kind: "point", x: 10, y: 0});
    const initializers = c.scalarProgram?.statements.filter(row =>
      row.bindingId.startsWith("record-field-binding:")).map(row => row.declaration.initializer);
    expect(initializers).toEqual([
      expect.objectContaining({kind: "reference", name: `${prefix}allowance`, bindingId: "binding:statement:1"}),
      expect.objectContaining({kind: "binary", right: expect.objectContaining({
        kind: "reference", name: `${prefix}allowance`, bindingId: "binding:statement:1"
      })})
    ]);
    // The compiler-owned initializer spans retain the complete authored operand.
    expect(initializers?.[0]?.span).toEqual({start: 27, end: 36 + prefix.length});
    if (initializers?.[1]?.kind === "binary") {
      expect(initializers[1].right.span).toEqual({start: 34, end: 43 + prefix.length});
    }
  });

  it.each(["", "::"])("C3 preserves receiver, independent index, and nominal field (%s)", prefix => {
    const body = [
      "record Pair(x: number)",
      "const rows: Pair[] = [Pair(x: 7)]",
      "const i: number = 0",
      `const result: number = ${prefix}rows[${prefix}i].x`,
      "point Probe = coordinate(x: result, y: 0)"
    ];
    const c = compile(body.join("\n"));
    expect(evaluate(c).value("Probe")).toMatchObject({kind: "point", x: 7, y: 0});
    const initializer = c.scalarProgram?.statements.find(st => st.bindingId === "binding:statement:4")
      ?.declaration.initializer;
    expect(initializer).toMatchObject({
      kind: "collectionIndex", collectionValueId: 'record-field-collection:["statement:2","statement:1",0]',
      index: {kind: "reference", bindingId: "binding:statement:3"}
    });
    const property = c.moduleSemanticAnalysis?.rootScalarExpressionsByStatementId.get("statement:4")
      ?.expression.geometryProperties[0];
    expect(property).toMatchObject({
      resolution: "resolved", geometryName: `${prefix}rows`, property: "x",
      propertySpan: {start: body[3]!.lastIndexOf(".x") + 1, end: body[3]!.lastIndexOf(".x") + 2},
      target: {kind: "recordField", fieldName: "x"}
    });
  });

  it("K1 keeps the post-loop carry value distinct from the initial value and binder", () => {
    const body = [
      "for i in range(min: 0, max: 2, step: 1) carry total: number = 0 {",
      "  next total = total + i + 1",
      "}",
      "const result: number = total",
      "point Probe = coordinate(x: result, y: 0)"
    ];
    const c = compile(body.join("\n"));
    expect(evaluate(c).value("Probe")).toMatchObject({kind: "point", x: 6, y: 0});
    const source = ["nui 1", ...body].join("\n");
    const session = createNuiLanguageSession(source);
    const carry = source.indexOf("total");
    expect(session.definition(source.lastIndexOf("total") + 1)?.declarationRange)
      .toEqual({from: carry, to: carry + 5});
  });

  it("N1 excludes comments and literal lookalikes, with physical CRLF offsets", () => {
    const source = [
      "nui 1", "const value: number = 7", "// value", 'const caption: string = "value"',
      "const result: number = ::value + value"
    ].join("\r\n");
    // Session positions and ranges are in the canonical LF source buffer.
    const normalized = source.replace(/\r\n/g, "\n");
    const declaration = normalized.indexOf("value");
    const session = createNuiLanguageSession(source);
    expect(session.definition(normalized.indexOf("// value") + 4)).toBeNull();
    expect(session.definition(normalized.indexOf('"value"') + 2)).toBeNull();
    const offset = normalized.indexOf("::value");
    expect(session.definition(offset + 3)?.declarationRange).toEqual({from: declaration, to: declaration + 5});
    expect(session.definition(normalized.lastIndexOf("value") + 1)?.declarationRange).toEqual({from: declaration, to: declaration + 5});
  });

  it.each([false, true])("S1 lexical contrast: a rooted Group path is not captured by a nearer Module instance (shadow=%s)", shadow => {
    const body = [
      "namespace Section {", "  const metric: number = 7", "}",
      "module Maker() {", "  const metric: number = 99", "  export { metric }", "}",
      "namespace Inner {",
      ...(shadow ? ["  instance Section = Maker()"] : []),
      "  const actual: number = ::Section::metric",
      "  point Probe = coordinate(x: actual, y: 0)",
      "}"
    ];
    const c = compile(body.join("\n"));
    expect(evaluate(c).value("Probe")).toMatchObject({kind: "point", x: 7, y: 0});
    const source = ["nui 1", ...body].join("\n");
    const root = source.indexOf("metric");
    const use = source.indexOf("::Section::metric") + "::Section::".length;
    expect(createNuiLanguageSession(source).definition(use)?.declarationRange).toEqual({from: root, to: root + 6});
  });
});

it.each(["", "::"])("#2120 S5 pure Bezier keeps external scalar and call-local argument separate (%s)", prefix => {
  const body = [
    "const len: number = 6",
    `const Probe: path = bezier(start: (0, 0), end: (100, 0), startLength: ${prefix}len, endLength: .startLength * 0.8 + len)`,
    "const length: number = Probe#length",
    "point Witness = coordinate(x: length, y: 0)"
  ];
  const c = compile(body.join("\n"));
  expect(evaluate(c).value("Witness")).toMatchObject({kind: "point", x: 100, y: 0});
  const source = ["nui 1", ...body].join("\n");
  const declared = source.indexOf("len");
  const uses = [...source.matchAll(/\blen\b/g)].slice(1).map(x => x.index);
  const session = createNuiLanguageSession(source);
  expect(uses).toHaveLength(2);
  for (const use of uses) {
    expect(session.definition(use + 1)?.declarationRange).toEqual({from: declared, to: declared + 3});
  }
});
