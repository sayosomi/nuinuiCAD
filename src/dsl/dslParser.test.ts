import { describe, expect, it } from "vitest";
import { parseDsl } from "@nuinuicad/nui-language";
import type { DslStatement } from "@nuinuicad/nui-language";

const errors = (source: string) =>
  parseDsl(source).diagnostics.filter((item) => item.severity === "error");

describe("#2370 statement-for display option retirement", () => {
  it.each(["true", "false", "flag"])("rejects old showGenerated: %s by argument name", value => {
    const source = ["nui 1", "const flag: boolean = true",
      `for i in range(min: 0, max: 2, step: 1, showGenerated: ${value}) {`,
      "  point P = coordinate(x: i, y: 0)", "}"].join("\n");
    expect(errors(source)).toContainEqual(expect.objectContaining({
      code: "unknown-construction-argument",
      presentation: expect.objectContaining({ parameters: expect.objectContaining({ argument: "showGenerated" }) })
    }));
  });
});

describe("example blocks", () => {
  it("gives an anonymous example its own scope and preserves the following root statement", () => {
    const parsed = parseDsl([
      "nui 1",
      "point Origin = coordinate(x: 100, y: 0)",
      "example { // }",
      '  const note: string = "}"',
      "  point Origin = coordinate(x: 0, y: 0)",
      "}",
      "point Other = coordinate(x: 200, y: 0)",
    ].join("\n"));
    expect(parsed.diagnostics).toEqual([]);
    expect(parsed.statements[2]).toMatchObject({ kind: "example", name: "", enclosing: null });
    expect(parsed.statements[4]).toMatchObject({ enclosing: { statementIndex: 2, branch: "then" } });
    expect(parsed.statements[6]).toMatchObject({ enclosing: null });
  });

  it.each([
    "example [Guide, Other] {",
    "example [Guide, Other]\n{",
    "example [\n  Guide, // selector note\n  Other\n] {",
  ])("example Style selector physical ranges survive %s", header => {
    const source = `nui 1\n${header}\n  point P = coordinate(x: 0, y: 0)\n}`;
    const parsed = parseDsl(source);
    expect(parsed.diagnostics).toEqual([]);
    const example = parsed.statements[1];
    expect(example).toMatchObject({ kind: "example", name: "", modifierNames: ["Guide", "Other"] });
    expect(example?.modifierNamePhysicalSpans?.map(span =>
      span?.segments.map(({ from, to }) => source.slice(from, to)).join("")
    )).toEqual(["Guide", "Other"]);
  });

  it.each([
    ["example named {\n}", "invalid-example-header"],
    ["example {\n}\nexample {\n}", "duplicate-example"],
    ["example {\n  example {\n  }\n}", "example-top-level-only"],
    ["example {\n  nui 1\n}", "example-invalid-statement"],
    ["example {\n  export point A = coordinate(x: 0, y: 0)\n}", "example-invalid-statement"],
  ])("rejects invalid example syntax %s", (source, code) => {
    expect(errors(`nui 1\n${source}`)).toContainEqual(expect.objectContaining({ code }));
  });
});

const single = (source: string): DslStatement => {
  const parsed = parseDsl(source);
  expect(parsed.diagnostics).toEqual([]);
  expect(parsed.statements).toHaveLength(1);
  return parsed.statements[0];
};

describe("DSL parser spans", () => {
  it("parses a continued element as one statement while preserving its physical line range", () => {
    const parsed = parseDsl("point A = coordinate(x: 10\n, y: 20)");
    expect(parsed.diagnostics).toEqual([]);
    expect(parsed.statements).toHaveLength(1);
    expect(parsed.statements[0]).toMatchObject({ line: 1, endLine: 2, kind: "element", type: "freePoint" });
  });

  it("records keyword, name, and attribute spans", () => {
    const source = "point A = coordinate(x: 10, y: 20, visible: false)";
    const statement = single(source);
    expect(statement.kind).toBe("element");
    expect(statement.keywordSpan).toEqual({ start: 0, end: 5 });
    expect(statement.nameSpan).toEqual({ start: 6, end: 7 });
    const visibleAttr = statement.attrs.find((attr) => attr.key === "visible");
    const keyStart = source.indexOf("visible:");
    const valueStart = source.indexOf("false");
    expect(visibleAttr).toMatchObject({ keyStart, valueStart, valueEnd: valueStart + "false".length });
    expect(source.slice(visibleAttr!.valueStart, visibleAttr!.valueEnd)).toBe("false");
  });

  it("records coordinate payload spans", () => {
    const source = "point A = coordinate(x: 10, y: -20.5)";
    const statement = single(source);
    const xStart = source.indexOf("10");
    expect(statement.payloadSpans.x).toEqual({ start: xStart, end: xStart + 2 });
    const yStart = source.indexOf("-20.5");
    expect(statement.payloadSpans.y).toEqual({ start: yStart, end: yStart + 5 });
    expect(source.slice(statement.payloadSpans.y.start, statement.payloadSpans.y.end)).toBe("-20.5");
  });

  it("records line payload spans", () => {
    const source = "line AB = segment(start: A, end: B)";
    const statement = single(source);
    expect(statement.kind).toBe("element");
    if (statement.kind === "element") expect(statement.type).toBe("line");
    expect(source.slice(statement.payloadSpans.start.start, statement.payloadSpans.start.end)).toBe("A");
    expect(source.slice(statement.payloadSpans.end.start, statement.payloadSpans.end.end)).toBe("B");
  });

  it("rejects a quoted identifier at the exact span including its quotes", () => {
    const source = "point \"前 上\" = coordinate(x: 0, y: 0)";
    expect(errors(source)).toEqual([expect.objectContaining({
      code: "quoted-identifier-not-allowed",
      physicalSpan: { segments: [{ from: 6, to: 11 }], sourceRevision: 0 }
    })]);
    expect(source.slice(6, 11)).toBe("\"前 上\"");
  });
});

describe("DSL parser unnamed statements", () => {
  it("parses unnamed statements when the keyword is followed by =", () => {
    const statement = single("point = coordinate(x: 1, y: 2)");
    expect(statement.name).toBe("");
    expect(statement.nameSpan).toBeNull();
    expect(statement.kind).toBe("element");
    if (statement.kind === "element") expect(statement.type).toBe("freePoint");
  });

  it("parses unnamed group blocks", () => {
    const parsed = parseDsl(["group {", "}"].join("\n"));
    expect(parsed.diagnostics).toEqual([]);
    expect(parsed.statements[0]).toMatchObject({ kind: "group", name: "", opensBlock: true });
    expect(parsed.statements[1].kind).toBe("blockEnd");
  });

  // v1 allowed a bare `group expanded=true` header with no block; v2 containers
  // always require a block, so the closest equivalent is an unnamed group
  // header carrying an argument before its (mandatory) block.
  it("parses unnamed statements when the keyword is followed by attributes", () => {
    const parsed = parseDsl(["group (visible: true) {", "}"].join("\n"));
    expect(parsed.diagnostics).toEqual([]);
    expect(parsed.statements[0]).toMatchObject({ kind: "group", name: "" });
  });

  it("keeps named statements named", () => {
    const parsed = parseDsl(["group 前身頃 (visible: true) {", "}"].join("\n"));
    expect(parsed.diagnostics).toEqual([]);
    expect(parsed.statements[0]).toMatchObject({ kind: "group", name: "前身頃" });
  });
});

describe("DSL parser blocks", () => {
  it("accepts a multi-line block header followed by its own opening-brace line", () => {
    const parsed = parseDsl([
      "group A (visible: true",
      ")",
      "{",
      "  point P = coordinate(x: 0, y: 0)",
      "}"
    ].join("\n"));
    expect(parsed.diagnostics).toEqual([]);
    expect(parsed.statements[0]).toMatchObject({ kind: "group", line: 1, endLine: 2, opensBlock: true });
    expect(parsed.statements[1]).toMatchObject({ kind: "element" });
  });

  it("assigns enclosing block info to nested statements", () => {
    const parsed = parseDsl([
      "group 前身頃 {",
      "  point A = coordinate(x: 0, y: 0)",
      "  group 襟 {",
      "    point B = coordinate(x: 1, y: 1)",
      "  }",
      "  point C = coordinate(x: 2, y: 2)",
      "}"
    ].join("\n"));
    expect(parsed.diagnostics).toEqual([]);
    const [outer, pointA, inner, pointB, , pointC] = parsed.statements;
    expect(outer.enclosing).toBeNull();
    expect(pointA.enclosing).toEqual({ statementIndex: 0, branch: "then" });
    expect(inner.enclosing).toEqual({ statementIndex: 0, branch: "then" });
    expect(pointB.enclosing).toEqual({ statementIndex: 2, branch: "then" });
    expect(pointC.enclosing).toEqual({ statementIndex: 0, branch: "then" });
  });

  it("parses if/else blocks with branch tracking", () => {
    const parsed = parseDsl([
      "if (@condition) {",
      "  point A = coordinate(x: 0, y: 0)",
      "} else {",
      "  point B = coordinate(x: 1, y: 1)",
      "}"
    ].join("\n"));
    expect(parsed.diagnostics).toEqual([]);
    const [ifStatement, pointA, blockElse, pointB] = parsed.statements;
    expect(ifStatement).toMatchObject({ kind: "element", type: "conditionalGroup", name: "", opensBlock: true });
    expect(pointA.enclosing).toEqual({ statementIndex: 0, branch: "then" });
    expect(blockElse.kind).toBe("blockElse");
    expect(pointB.enclosing).toEqual({ statementIndex: 0, branch: "else" });
  });

  it("desugars for blocks to forGroup statements", () => {
    const parsed = parseDsl([
      "for i in range(min: 0, max: 4, step: 1) {",
      "  point P = coordinate(x: i, y: 0)",
      "}"
    ].join("\n"));
    expect(parsed.diagnostics).toEqual([]);
    const statement = parsed.statements[0];
    expect(statement).toMatchObject({ kind: "element", type: "forGroup", name: "" });
    // The synthetic positional attr is keyed by the DSL spelling ("variable"),
    // not the CadElement parameter key ("variableName"); applyArgs resolves
    // the parameter key from the construction registry separately.
    expect(statement.attrs.find((attr) => attr.key === "variable")?.value).toBe("i");
  });

  it("parses unnamed for blocks", () => {
    const parsed = parseDsl(["for i in range(min: 0, max: 2, step: 1) {", "}"].join("\n"));
    expect(parsed.diagnostics).toEqual([]);
    expect(parsed.statements[0]).toMatchObject({ kind: "element", type: "forGroup", name: "" });
    expect(parsed.statements[0].attrs.find((attr) => attr.key === "variable")?.value).toBe("i");
  });

  it("allows comments and blank lines inside blocks", () => {
    const parsed = parseDsl([
      "group A {",
      "",
      "  // コメント",
      "  point P = coordinate(x: 0, y: 0) // 行末コメント",
      "}"
    ].join("\n"));
    expect(parsed.diagnostics).toEqual([]);
    expect(parsed.statements).toHaveLength(3);
  });

  it("reports unclosed blocks", () => {
    expect(errors("group A {")).toHaveLength(1);
    expect(errors("group A {")[0].code).toBe("unclosed-block");
    expect(errors("group A {")[0].message).toContain("閉じられていません");
  });

  it("reports stray closing braces", () => {
    expect(errors("}")[0]).toMatchObject({
      code: "unmatched-block-end",
      message: expect.stringContaining("対応するブロックの開きがない")
    });
  });

  it("reports else outside if blocks", () => {
    expect(errors(["group A {", "} else {", "}"].join("\n"))[0]).toMatchObject({
      code: "invalid-else-placement",
      message: expect.stringContaining("} else {")
    });
  });

  it("reports statements that cannot open blocks", () => {
    expect(errors("point A = coordinate(x: 0, y: 0) {")[0]).toMatchObject({
      code: "call-block-not-allowed",
      message: expect.stringContaining("ブロックを開けません")
    });
  });

  it("reports if without a block", () => {
    expect(errors("if (@condition)")[0].message).toContain("ブロックが必要");
  });

  it("reports mid-line braces", () => {
    expect(errors("group A { point B = coordinate(x: 0, y: 0)").length).toBeGreaterThan(0);
  });
});

describe("DSL parser new document statements", () => {
  it("parses the nui version statement without diagnostics", () => {
    const statement = single("nui 1");
    expect(statement).toMatchObject({ kind: "version", value: "1" });
  });

  it("parses malformed nui values without diagnostics (validated by dslDocument)", () => {
    const parsed = parseDsl("nui abc");
    expect(parsed.diagnostics).toEqual([]);
    expect(parsed.statements[0]).toMatchObject({ kind: "version", value: "abc" });
  });



  it("rejects stop instead of producing a source terminator statement", () => {
    const parsed = parseDsl(["point A = coordinate(x: 0, y: 0)", "stop", "point B = coordinate(x: 1, y: 1)"].join("\n"));
    expect(parsed.statements.some((statement) => (statement as { kind: string }).kind === "atStop")).toBe(false);
    expect(errors("stop")).toEqual([expect.objectContaining({ message: expect.stringContaining("有効な構文ではありません") })]);
  });

  it("parses layout blocks with place members", () => {
    const parsed = parseDsl([
      "layout 型紙A(scale: 1) {",
      "  place @前身頃(at: (0, 20), angle: 0, mirror: false)",
      "}"
    ].join("\n"));
    expect(parsed.diagnostics).toEqual([]);
    const [layout, place] = parsed.statements;
    expect(layout).toMatchObject({ kind: "layout", name: "型紙A", opensBlock: true });
    expect(place).toMatchObject({ kind: "place", group: "@前身頃" });
    expect(place.enclosing).toEqual({ statementIndex: 0, branch: "then" });
  });

  it("rejects place outside layout blocks", () => {
    expect(errors("place @前身頃(at: (0,0))")[0]).toMatchObject({
      code: "place-outside-layout",
      message: expect.stringContaining("layout")
    });
  });

  it("rejects element statements inside layout blocks", () => {
    const parsed = errors([
      "layout 型紙A {",
      "  point A = coordinate(x: 0, y: 0)",
      "}"
    ].join("\n"));
    expect(parsed[0]).toMatchObject({
      code: "layout-block-invalid-statement",
      message: expect.stringContaining("place のみ")
    });
  });
});

describe("DSL typed declarations", () => {
  it("parses a const number declaration with exact name/type/initializer spans", () => {
    const source = "const ゆとり: number = 12";
    const statement = single(source);
    expect(statement).toMatchObject({
      kind: "typedDeclaration",
      bindingKind: "const",
      name: "ゆとり",
      valueType: { kind: "number" },
      initializer: "12"
    });
    if (statement.kind !== "typedDeclaration") return;
    expect(source.slice(statement.nameSpan!.start, statement.nameSpan!.end)).toBe("ゆとり");
    expect(source.slice(statement.payloadSpans.type.start, statement.payloadSpans.type.end)).toBe("number");
    expect(source.slice(statement.payloadSpans.initializer.start, statement.payloadSpans.initializer.end)).toBe("12");
  });

  it("rejects the removed let declaration through the unknown-keyword path", () => {
    const result = errors('let ラベル: string = "前身頃"');
    expect(result.some((item) => item.code === "unknown-dsl-keyword")).toBe(true);
  });

  it("keeps const as the only canonical declaration keyword", () => {
    const statement = single("const 表示する: boolean = true");
    expect(statement).toMatchObject({ kind: "typedDeclaration", bindingKind: "const", valueType: { kind: "boolean" }, initializer: "true" });
  });

  it("parses a choice declaration with ordered options and per-option spans", () => {
    const source = "const 方向: choice(right, left) = right";
    const statement = single(source);
    expect(statement).toMatchObject({
      kind: "typedDeclaration",
      valueType: { kind: "choice", options: ["right", "left"] },
      initializer: "right"
    });
    if (statement.kind !== "typedDeclaration") return;
    expect(statement.choiceOptionSpans).toHaveLength(2);
    expect(source.slice(statement.choiceOptionSpans[0].start, statement.choiceOptionSpans[0].end)).toBe("right");
    expect(source.slice(statement.choiceOptionSpans[1].start, statement.choiceOptionSpans[1].end)).toBe("left");
  });

  it("keeps a complex numeric expression initializer completely unparsed", () => {
    const statement = single("const x: number = distance(A, B) + 1");
    expect(statement).toMatchObject({ kind: "typedDeclaration", initializer: "distance(A, B) + 1" });
  });

  it("reports a missing type annotation", () => {
    const result = errors("const x = 5");
    expect(result).toHaveLength(1);
    expect(result[0].message).toContain("型注釈");
  });

  it("reports a missing initializer", () => {
    const result = errors("const x: number");
    expect(result.some((item) => item.message.includes("初期化式"))).toBe(true);
  });

  it("reports an empty initializer after =", () => {
    const result = errors("const x: number =");
    expect(result.some((item) => item.message.includes("初期化式"))).toBe(true);
  });

  it("reports a missing name", () => {
    const result = errors("const : number = 5");
    expect(result.some((item) => item.message.includes("名前"))).toBe(true);
  });

  it("reports an unrecognized type annotation", () => {
    const result = errors("const x: Vector3 = 5");
    expect(result).toHaveLength(1);
    expect(result[0].message).toContain("不明な型注釈");
    const statement = parseDsl("const x: Vector3 = 5").statements[0];
    expect(statement).toMatchObject({ kind: "typedDeclaration", valueType: { kind: "record", name: "Vector3" } });
  });

  it("rejects an empty choice option list", () => {
    const result = errors("const c: choice() = a");
    expect(result.some((item) => item.code === "invalid-choice-type" && item.message.includes("少なくとも1つ"))).toBe(true);
  });

  it("rejects a duplicate choice option", () => {
    const result = errors("const c: choice(right, right) = right");
    expect(result.some((item) => item.code === "invalid-choice-type" && item.message.includes("重複"))).toBe(true);
  });

  it("rejects true/false as a choice option", () => {
    const result = errors("const c: choice(true, left) = left");
    expect(result.some((item) => item.code === "invalid-choice-type" && item.message.includes("true/false"))).toBe(true);
  });

  it("rejects a quoted string as a choice option", () => {
    const result = errors('const c: choice("right", left) = left');
    expect(result.some((item) => item.code === "invalid-choice-type" && item.message.includes("裸の識別子"))).toBe(true);
  });

  it("rejects a number literal as a choice option", () => {
    const result = errors("const c: choice(1, left) = left");
    expect(result.some((item) => item.code === "invalid-choice-type" && item.message.includes("裸の識別子"))).toBe(true);
  });

  it("rejects the builtin pi number constant as a choice option", () => {
    const result = errors("const c: choice(pi, left) = left");
    expect(result.some((item) => item.code === "invalid-choice-type" && item.message.includes("裸の識別子"))).toBe(true);
  });

  it("rejects an empty option in the middle of a choice list", () => {
    const result = errors("const c: choice(a,,b) = a");
    expect(result.some((item) => item.code === "invalid-choice-type" && item.message.includes("空"))).toBe(true);
  });

  it("rejects an unterminated choice paren", () => {
    const result = errors("const c: choice(a, b = a");
    expect(result.length).toBeGreaterThan(0);
  });

  it("rejects trailing tokens after a closed choice paren", () => {
    const result = errors("const c: choice(a, b) extra = a");
    expect(result.some((item) => item.message.includes("余分"))).toBe(true);
  });

  it("does not enforce name uniqueness (deferred to later binding-resolution tasks)", () => {
    const parsed = parseDsl(["const x: number = 1", "const x: number = 2"].join("\n"));
    expect(parsed.diagnostics).toEqual([]);
  });

  it("does not open a block and produces no CadElement dependency effects", () => {
    const statement = single("const x: number = 1");
    expect(statement.opensBlock).toBe(false);
  });

  it("is legal inside group and if/else blocks and records enclosing scope", () => {
    const parsed = parseDsl([
      "group 前身頃 {",
      "  const 幅: number = 10",
      "}",
      "if (@condition) {",
      "  const x: boolean = true",
      "} else {",
      "  const x: boolean = false",
      "}"
    ].join("\n"));
    expect(parsed.diagnostics).toEqual([]);
    const decls = parsed.statements.filter((item) => item.kind === "typedDeclaration");
    expect(decls).toHaveLength(3);
    expect(decls[0].enclosing).toEqual({ statementIndex: 0, branch: "then" });
    expect(decls[1].enclosing).toMatchObject({ branch: "then" });
    expect(decls[2].enclosing).toMatchObject({ branch: "else" });
  });

  it("parses correctly when sandwiched between multi-line vertical element statements", () => {
    const parsed = parseDsl([
      "point A = coordinate(",
      "  x: 0,",
      "  y: 0",
      ")",
      "const ラベル: string = \"A\"",
      "point B = coordinate(",
      "  x: 1,",
      "  y: 1",
      ")"
    ].join("\n"));
    expect(parsed.diagnostics).toEqual([]);
    expect(parsed.statements).toHaveLength(3);
    expect(parsed.statements[0]).toMatchObject({ kind: "element", line: 1, endLine: 4 });
    expect(parsed.statements[1]).toMatchObject({ kind: "typedDeclaration", line: 5, endLine: 5 });
    expect(parsed.statements[2]).toMatchObject({ kind: "element", line: 6, endLine: 9 });
  });

  it("tolerates a trailing comment on the same line", () => {
    const statement = single("const x: number = 1 // ゆとり分");
    expect(statement).toMatchObject({ kind: "typedDeclaration", initializer: "1" });
  });

  it("supports line and block comments without allowing comment delimiters to alter blocks", () => {
    const parsed = parseDsl([
      "nui 1 // header",
      "group A {",
      "  /* } { ( [ ] ) // ignored */",
      "  point P = coordinate(x: 0, y: 0) /* inline ) ] */ // trailing",
      "}"
    ].join("\n"));
    expect(parsed.diagnostics).toEqual([]);
    expect(parsed.statements.map((statement) => statement.kind)).toEqual(["version", "group", "element", "blockEnd"]);
  });

  it("fails closed for an unterminated block comment and does not treat old hash comments as comments", () => {
    const unterminated = parseDsl("nui 1\n/* not closed");
    expect(unterminated.diagnostics.find((item) => item.message.includes("ブロックコメントが閉じられていません"))?.code).toBe("unterminated-block-comment");
    expect(unterminated.diagnostics.some((item) => item.message.includes("ブロックコメントが閉じられていません"))).toBe(true);
    const oldComment = parseDsl("# old comment\nnui 1");
    expect(oldComment.diagnostics.length).toBeGreaterThan(0);
    expect(oldComment.statements.some((statement) => statement.kind === "version")).toBe(true);
  });

});

describe("DSL immutable statement-for carry/next", () => {
  it("parses a range carry that starts on the following physical line", () => {
    const parsed = parseDsl([
      "for i in range(min: 0, max: 1, step: 1)",
      "carry total: number = 0 {",
      "  next total = @total + @i",
      "}"
    ].join("\n"));
    expect(parsed.diagnostics).toEqual([]);
    expect(parsed.statements[0]).toMatchObject({ kind: "element", type: "forGroup", forCarries: [{ name: "total" }] });
  });

  it("parses a collection carry that starts on the following physical line", () => {
    const parsed = parseDsl([
      "for item in @values",
      "carry total: number = 0 {",
      "  next total = @total + @item",
      "}"
    ].join("\n"));
    expect(parsed.diagnostics).toEqual([]);
    expect(parsed.statements[0]).toMatchObject({ kind: "element", type: "forGroup", forCarries: [{ name: "total" }] });
  });

  it("keeps multiple carry clauses on separate continuation lines in one header", () => {
    const source = [
      "for item in @values",
      "carry total: number = 0",
      "carry label: string = \"\" {",
      "  next total = @total + @item",
      "  next label = @label + string(@item)",
      "}"
    ].join("\n");
    const parsed = parseDsl(source);
    expect(parsed.diagnostics).toEqual([]);
    expect(parsed.statements[0]).toMatchObject({
      kind: "element",
      type: "forGroup",
      line: 1,
      endLine: 3,
      forCarries: [{ name: "total" }, { name: "label" }]
    });
    const header = parsed.statements[0]!;
    expect(header.physicalSpan.segments.map((segment) => source.slice(segment.from, segment.to))).toEqual([
      "for item in @values",
      "carry total: number = 0",
      "carry label: string = \"\" {"
    ]);
  });

  it("does not swallow an unrelated statement after a for header", () => {
    const parsed = parseDsl([
      "for i in range(min: 0, max: 1, step: 1)",
      "point P = coordinate(x: 0, y: 0)"
    ].join("\n"));
    expect(parsed.statements).toHaveLength(2);
    expect(parsed.statements[1]).toMatchObject({ kind: "element", type: "freePoint", line: 2, endLine: 2 });
    expect(parsed.diagnostics.some((diagnostic) => diagnostic.severity === "error")).toBe(true);
  });

  it("parses repeated carries and next with exact source spans", () => {
    const source = [
      "for i in range(min: 0, max: 1, step: 1) carry a: number = 0 carry b: number = 1 {",
      "  next a = @b",
      "  next b = @a",
      "}"
    ].join("\n");
    const parsed = parseDsl(source);
    expect(parsed.diagnostics).toEqual([]);
    expect(parsed.statements.map((statement) => statement.kind)).toEqual(["element", "next", "next", "blockEnd"]);
    const header = parsed.statements[0];
    expect(header).toMatchObject({ kind: "element", type: "forGroup", forCarries: [{ name: "a" }, { name: "b" }] });
    if (header?.kind !== "element" || !header.forCarries) return;
    expect(source.slice(header.forCarries[0]!.nameSpan.start, header.forCarries[0]!.nameSpan.end)).toBe("a");
    expect(source.slice(header.forCarries[1]!.initializerSpan.start, header.forCarries[1]!.initializerSpan.end)).toBe("1");
    expect(parsed.statements[1]).toMatchObject({ kind: "next", name: "a", expression: "@b" });
    expect(parsed.statements[1]!.payloadSpans.expression).toEqual(expect.any(Object));
  });

  it("rejects let and set as unsupported nui1 syntax", () => {
    const parsed = parseDsl("let x: number = 0\nset x = 1");
    expect(parsed.diagnostics.filter((diagnostic) => diagnostic.code === "unknown-dsl-keyword")).toHaveLength(2);
  });

  it("diagnoses next outside a statement-for", () => {
    expect(errors("next a = 1").some((diagnostic) => diagnostic.code === "next-outside-for")).toBe(true);
  });

  it("preserves parsed statements, fallback text, and ranges when adding duplicate-name metadata", () => {
    const source = [
      "point A = coordinate(x: 0, y: 0)",
      "point A = coordinate(x: 1, y: 1)"
    ].join("\n");
    const parsed = parseDsl(source);
    const duplicate = parsed.diagnostics.find((item) => item.code === "duplicate-element-name");
    expect(parsed.statements.map((statement) => statement.kind)).toEqual(["element", "element"]);
    expect(duplicate).toMatchObject({
      code: "duplicate-element-name",
      message: "同名の要素が同じスコープにあります: A(行 1 と重複)",
      line: 2,
      physicalSpan: { segments: [{ from: source.indexOf("point A", source.indexOf("point A") + 1), to: source.length }] }
    });
  });
});

describe("DSL parser duplicate names", () => {
  it("reports duplicate names in the same scope", () => {
    const result = errors(["point A = coordinate(x: 0, y: 0)", "point A = coordinate(x: 1, y: 1)"].join("\n"));
    expect(result).toHaveLength(1);
    expect(result[0].message).toContain("同名の要素");
  });

  it("allows the same name in different blocks", () => {
    const parsed = parseDsl([
      "group 前身頃 {",
      "  point A = coordinate(x: 0, y: 0)",
      "}",
      "group 後身頃 {",
      "  point A = coordinate(x: 1, y: 1)",
      "}"
    ].join("\n"));
    expect(parsed.diagnostics).toEqual([]);
  });

  it("allows the same name under different, parent: attributes (legacy flat export)", () => {
    const parsed = parseDsl([
      "group 前身頃 (id: g1) {",
      "}",
      "group 後身頃 (id: g2) {",
      "}",
      "point A = coordinate(x: 0, y: 0, id: p1, parent: g1)",
      "point A = coordinate(x: 1, y: 1, id: p2, parent: g2)"
    ].join("\n"));
    expect(parsed.diagnostics).toEqual([]);
  });

  it("allows duplicate names when both statements carry distinct ids", () => {
    const parsed = parseDsl([
      "point A = coordinate(x: 0, y: 0, id: p1)",
      "point A = coordinate(x: 1, y: 1, id: p2)"
    ].join("\n"));
    expect(parsed.diagnostics).toEqual([]);
  });

  it("ignores unnamed statements for duplicate detection", () => {
    const parsed = parseDsl(["point = coordinate(x: 0, y: 0)", "point = coordinate(x: 1, y: 1)"].join("\n"));
    expect(parsed.diagnostics).toEqual([]);
  });

  // 重複名検出のscope/name結合キーはスペースではなくNUL(\0)で連結する
  // (W5の凍結パーサ src/document/legacyDsl/dslParser.ts と同型の回帰)。
  // `parent:` の値は末尾位置では quote なしで複数語(例: `Base X`)をそのまま
  // 属性値として読み取れる。このため
  //   scope="parent:Base"   + name=`X Y`
  //   scope="parent:Base X" + name=`Y`
  // の2つは、scope と name をスペースで連結すると両方とも
  // `"parent:Base X Y"` に潰れてしまい、無関係な要素同士が偽の重複と
  // 判定される。NUL区切りならこの2つは `"parent:Base\0X Y"` /
  // `"parent:Base X\0Y"` として区別され、衝突しない。
  it("does not report a false collision when an unquoted multi-word parent value and a quoted name land on the same space-joined key", () => {
    const parsed = parseDsl([
      "group Base {",
      "}",
      'group "Base X" {',
      "}",
      'point "X Y" = coordinate(x: 0, y: 0, parent: Base)',
      'point Y = coordinate(x: 1, y: 1, parent: Base X)'
    ].join("\n"));
    const duplicateNameDiagnostics = parsed.diagnostics.filter((item) => item.message.includes("同名の要素"));
    expect(duplicateNameDiagnostics).toEqual([]);
  });
});

describe("DSL parser compatibility", () => {
  it("requires top-level commas for nui 1 calls while preserving nui 2 input", () => {
    const strict = parseDsl(["nui 1", "point C = between(start: @A end: @B ratio: 0.5)"].join("\n"));
    expect(strict.diagnostics.filter((item) => item.code === "missing-argument-comma")).toHaveLength(2);
    const end = strict.diagnostics.find((item) => item.message.includes("end"));
    expect(end?.physicalSpan?.segments).toEqual([{ from: 34, to: 37 }]);

    const commaDelimited = parseDsl("nui 1\nfor i in range(min: 0, max: 2, step: 1) {\n}");
    expect(commaDelimited.diagnostics).toEqual([]);
    const legacy = parseDsl("nui 1\nfor Loop (i, from: 0, count: 3) {\n}");
    expect(legacy.diagnostics.some((item) => item.severity === "error")).toBe(true);
  });

  it("rejects removed from/count arguments in statement-for ranges", () => {
    const parsed = parseDsl("nui 1\nfor i in range(from: 0, count: 3, step: 1) {\n}");
    const diagnostics = parsed.diagnostics.filter((item) => item.severity === "error").map((item) => item.message).join("\n");
    expect(diagnostics).toContain("引数「from」");
    expect(diagnostics).toContain("引数「count」");
  });

  it("still parses the vertical call drafting syntax", () => {
    const parsed = parseDsl([
      "point A = coordinate(x: 0, y: 0)",
      "point B = offset(from: A, dx: 0, dy: -(210 / 4))",
      "line AB = segment(start: A, end: B)",
      "arc armhole = arc(center: A, radius: 120, start: 0, end: -90)",
      "text label = label(text: \"前中心\", anchor: A, size: 4)"
    ].join("\n"));
    expect(parsed.diagnostics).toEqual([]);
    expect(parsed.statements.map((statement) => statement.kind)).toEqual([
      "element",
      "element",
      "element",
      "element",
      "element"
    ]);
    expect(parsed.statements.map((statement) => (statement.kind === "element" ? statement.type : null))).toEqual([
      "freePoint",
      "offsetPoint",
      "line",
      "arcLine",
      "text"
    ]);
  });

  it("parses CRLF sources", () => {
    const parsed = parseDsl("group A {\r\n  point P = coordinate(x: 0, y: 0)\r\n}\r\n");
    expect(parsed.diagnostics).toEqual([]);
    expect(parsed.statements).toHaveLength(3);
  });

  it("accepts, parent: and, branch: attributes", () => {
    const parsed = parseDsl("point A = coordinate(x: 0, y: 0, parent: g1, branch: else)");
    expect(parsed.diagnostics).toEqual([]);
    expect(parsed.statements[0].attrs.map((attr) => attr.key)).toEqual(
      expect.arrayContaining(["parent", "branch"])
    );
  });

});

describe("#2178 authored names and operators", () => {
  it.each(["+", "-", "*", "/", "%", "^", "<", ">", "=", "!", "&", "|", "?"])(
    "does not admit an operator-bearing declaration: %s", operator => {
      const name = "n" + operator + "3";
      const source = "nui 1\nconst " + name + ": number = 99\n";
      const issues = errors(source);
      expect(issues.length).toBeGreaterThan(0);
      expect(issues.some(issue => issue.physicalSpan?.segments.some(
        span => span.from >= source.indexOf(name) && span.to <= source.indexOf(name) + name.length
      ))).toBe(true);
    }
  );
  it.each([
    ["point A-B = coordinate(x: 0, y: 0)", "A-B"],
    ["group G+2 {\n}", "G+2"],
    ["module Demo(p-1: number) {\n}", "p-1"],
    ["record Details(field-1: number)", "field-1"]
  ])("preserves the invalid name span in %s", (line, name) => {
    const source = "nui 1\n" + line;
    expect(errors(source).some(issue => issue.physicalSpan?.segments.some(span =>
      source.slice(span.from, span.to) === name
    ))).toBe(true);
  });
  it("refuses an authored n+3 collision rather than shadowing the existing n expression", () => {
    const source = ["nui 1", "const n: number = 2", "const n+3: number = 99",
      'text T = label(text: "${n+3}", anchor: none, size: 3)'].join("\n");
    const atName = source.indexOf("n+3");
    expect(errors(source)).toContainEqual(expect.objectContaining({
      code: "operator-in-identifier",
      physicalSpan: expect.objectContaining({ segments: [{ from: atName, to: atName + 3 }] })
    }));
  });

  it("retains otherwise legal authored spellings and opaque strings", () => {
    expect(errors('nui 1\nconst 手芸_1: string = "A-B + C"\nconst ordinary: number = 3\n')).toEqual([]);
  });
});

describe("#2351 import placement", () => {
  it("preserves exact alias and path spans for root and anonymous example imports", () => {
    const source = ['nui 1', 'import "./formal.nui" as same', "example {", '  import "./demo.nui" as same', "}"].join("\n");
    const parsed = parseDsl(source);
    expect(parsed.diagnostics).toEqual([]);
    const statements = parsed.statements.filter(statement => statement.kind === "import");
    expect(statements.map(statement => [statement.importPath, statement.enclosing])).toEqual([
      ["./formal.nui", null], ["./demo.nui", { statementIndex: 2, branch: "then" }]
    ]);
    for (const statement of statements) {
      const [alias] = statement.namePhysicalSpan!.segments;
      expect(source.slice(alias!.from, alias!.to)).toBe("same");
    }
  });

  it.each([
    'group G {\n  import "./x.nui" as local\n}',
    'if (true) {\n  import "./x.nui" as local\n}',
    'for i in range(min: 0, max: 1, step: 1) {\n  import "./x.nui" as local\n}',
    'module M() {\n  import "./x.nui" as local\n}',
    'example {\n  group G {\n    import "./x.nui" as local\n  }\n}'
  ])("rejects imports inside another lexical scope at the keyword", block => {
    const source = "nui 1\n" + block;
    const from = source.indexOf("import");
    expect(errors(source)).toContainEqual(expect.objectContaining({
      code: "import-top-level-only", physicalSpan: expect.objectContaining({ segments: [{ from, to: from + 6 }] })
    }));
  });
});
