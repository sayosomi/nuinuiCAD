import { describe, expect, it } from "vitest";
import { compileDslDocument } from "@nuinuicad/nui-language";
import { parseDsl, parseDslSnapshot } from "@nuinuicad/nui-language";
import type { DslStatement } from "@nuinuicad/nui-language";

const errors = (source: string) => parseDsl(source).diagnostics.filter((item) => item.severity === "error");

const moduleDefinition = (statements: readonly DslStatement[]) =>
  statements.find((statement): statement is Extract<DslStatement, { kind: "moduleDefinition" }> => statement.kind === "moduleDefinition");

describe("DSL module source AST", () => {
  it("retains named instance Style token ranges alongside gates, Layer and callee", () => {
    const source = "nui 1\ninstance Use[Edge, Accent](enabled: true, visible: false) in Finished = Shapes::Face()";
    const parsed = parseDsl(source);
    expect(parsed.diagnostics).toEqual([]);
    const instance = parsed.statements.find(statement => statement.kind === "moduleInstance");
    expect(instance).toMatchObject({
      name: "Use", modifierNames: ["Edge", "Accent"], layerReference: "Finished", moduleName: "Shapes::Face",
      options: [{ name: "enabled" }, { name: "visible" }]
    });
    expect(instance?.modifierNamePhysicalSpans?.map(span => span?.segments)).toEqual(
      ["Edge", "Accent"].map(token => [{ from: source.indexOf(token), to: source.indexOf(token) + token.length }])
    );
  });

  it.each([
    ["[Draft]", "style-reference-name-required"],
    ["Use[lib::Draft]", "style-reference-invalid-name"],
    ['Use["Draft in Hat"]', "quoted-identifier-not-allowed"]
  ])("rejects an invalid instance Style selector %s", (header, code) => {
    expect(errors(`nui 1\ninstance ${header} = Shape()`).map(item => item.code)).toContain(code);
  });

  it.each([
    ['"Pocket"', '"Pocket"'],
    ["'Pocket'", "'Pocket'"],
    ['図面::"ポケット"', '"ポケット"'],
    ["図面::'ポケット'", "'ポケット'"],
    ['"図面"::ポケット', '"図面"'],
    ["'図面'::ポケット", "'図面'"]
  ])("rejects quoted Module callee %s at the quoted segment", (callee, quotedSegment) => {
    const source = [
      "nui 1",
      "// 🧵",
      "module Pocket(width: number) {",
      "  const inside: number = width",
      "}",
      `instance pocket = ${callee}(width: 10)`
    ].join("\n");
    const from = source.indexOf(quotedSegment);
    expect(errors(source)).toEqual([expect.objectContaining({
      code: "quoted-identifier-not-allowed",
      physicalSpan: { segments: [{ from, to: from + quotedSegment.length }], sourceRevision: 0 }
    })]);
    const parsed = parseDsl(source);
    const compiled = compileDslDocument(source, {
      preparsed: parsed,
      assignedStatementIds: new Map(parsed.statements.map((_, index) => [index, `statement:test:${index}`]))
    });
    expect(compiled.document).toBeNull();
    expect(compiled.moduleSemanticAnalysis?.instances.some(({ callee }) => callee !== null) ?? false).toBe(false);
  });

  it("reports quoted instance and callee names at their distinct spans", () => {
    const source = 'nui 1\ninstance "pocket" = "Pocket"()';
    const quotedNames = ['"pocket"', '"Pocket"'];
    expect(errors(source).map(item => [item.code, item.physicalSpan?.segments])).toEqual(quotedNames.map(name => {
      const from = source.indexOf(name);
      return ["quoted-identifier-not-allowed", [{ from, to: from + name.length }]];
    }));
  });

  it("parses a definition with scalar, geometry, choice, and raw defaults", () => {
    const source = [
      "nui 1",
      "module 凸ノッチ(凸ノッチ高さ: number, 縫い線: line, 縫い代線: path, ノッチ位置: point, 反転: boolean = false, 種別: choice(通常, 反転) = 通常) {",
      "  point P = coordinate(x: 0, y: 0)",
      "}"
    ].join("\n");
    const parsed = parseDsl(source);
    expect(parsed.diagnostics).toEqual([]);

    const definition = moduleDefinition(parsed.statements)!;
    expect(definition).toMatchObject({ kind: "moduleDefinition", name: "凸ノッチ", opensBlock: true });
    expect(definition.parameters).toMatchObject([
      { kind: "moduleParameter", name: "凸ノッチ高さ", type: { kind: "number" }, defaultValue: null },
      { kind: "moduleParameter", name: "縫い線", type: { kind: "line" }, defaultValue: null },
      { kind: "moduleParameter", name: "縫い代線", type: { kind: "path" }, defaultValue: null },
      { kind: "moduleParameter", name: "ノッチ位置", type: { kind: "point" }, defaultValue: null },
      { kind: "moduleParameter", name: "反転", type: { kind: "boolean" }, defaultValue: "false" },
      { kind: "moduleParameter", name: "種別", type: { kind: "choice", options: ["通常", "反転"] }, defaultValue: "通常" }
    ]);
    const logicalDefinition = source.slice(source.indexOf("module"));
    const defaultStart = logicalDefinition.indexOf("false");
    expect(definition.parameters[4].defaultSpan).toEqual({ start: defaultStart, end: defaultStart + "false".length });
    expect(parsed.statements[2].enclosing).toEqual({ statementIndex: 1, branch: "then" });
  });

  it("parses multiline definitions and nested module blocks", () => {
    const parsed = parseDsl([
      "nui 1",
      "module Outer(",
      "  A: number,",
      "  B: boolean = false,",
      "  C: line",
      ") {",
      "  module Inner() {",
      "    point P = coordinate(x: 0, y: 0)",
      "  }",
      "}"
    ].join("\n"));
    expect(parsed.diagnostics).toEqual([]);
    expect(parsed.statements.map((statement) => statement.kind)).toEqual([
      "version",
      "moduleDefinition",
      "moduleDefinition",
      "element",
      "blockEnd",
      "blockEnd"
    ]);
    expect(parsed.statements[2].enclosing).toEqual({ statementIndex: 1, branch: "then" });
    expect(parsed.statements[3].enclosing).toEqual({ statementIndex: 2, branch: "then" });
  });

  it("parses optional module parameter types and keeps `?` in the type span", () => {
    const source = [
      "nui 1",
      "module M(value: number?, anchor: point?) {",
      "}"
    ].join("\n");
    const parsed = parseDslSnapshot({ normalizedSource: source, sourceRevision: 9 });
    expect(parsed.diagnostics).toEqual([]);
    const definition = moduleDefinition(parsed.statements)!;
    expect(definition.parameters).toMatchObject([
      { name: "value", valueType: { kind: "optional", valueType: { kind: "number" } }, type: { kind: "number" } },
      { name: "anchor", valueType: { kind: "optional", valueType: { kind: "point" } }, type: { kind: "point" } }
    ]);
    const value = definition.parameters[0];
    expect(source.slice(value.namePhysicalSpan!.segments[0].from, value.namePhysicalSpan!.segments[0].to)).toBe("value");
    expect(source.slice(value.typePhysicalSpan!.segments[0].from, value.typePhysicalSpan!.segments[0].to)).toBe("number?");
  });

  it("accepts defaults independently of optionality", () => {
    const parsed = parseDsl("nui 1\nmodule M(value: number? = 1) {\n}");
    expect(parsed.diagnostics).toEqual([]);
    expect(moduleDefinition(parsed.statements)?.parameters[0]).toMatchObject({
      valueType: { kind: "optional", valueType: { kind: "number" } },
      defaultValue: "1"
    });
  });

  it("rejects the retired name?: type module syntax", () => {
    const parsed = parseDsl("nui 1\nmodule M(value?: number) {\n}");
    expect(parsed.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "unknown-type" }),
      expect.objectContaining({ message: expect.stringContaining("名前: 型") })
    ]));
  });

  it("parses path as a real geometry interface and keeps geometry defaults invalid", () => {
    const parsed = parseDsl([
      "nui 1",
      "module M(straight: line, broad: path = @Line) {",
      "}"
    ].join("\n"));
    expect(parsed.statements[1]).toMatchObject({
      kind: "moduleDefinition",
      parameters: [
        { name: "straight", type: { kind: "line" } },
        { name: "broad", type: { kind: "path" }, defaultValue: "@Line" }
      ]
    });
    expect(parsed.diagnostics).toEqual([]);
    const compiled = compileDslDocument([
      "nui 1",
      "module M(straight: line, broad: path = @Line) {",
      "}"
    ].join("\n"), {
      preparsed: parsed,
      assignedStatementIds: new Map(parsed.statements.map((_, index) => [index, `statement:path:${index}`]))
    });
    expect(compiled.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "module-geometry-default" })
    ]));
  });

  it("keeps module parameter and argument physical spans on multiline source", () => {
    const source = [
      "nui 1",
      "module M(",
      "  A: number = @幅 * 2,",
      "  B: line",
      ") {",
      "}",
      "instance X = M(",
      "  A: 10,",
      "  B: 線A",
      ")"
    ].join("\n");
    const parsed = parseDslSnapshot({ normalizedSource: source, sourceRevision: 27 });
    expect(parsed.diagnostics).toEqual([]);
    const definition = moduleDefinition(parsed.statements)!;
    const parameter = definition.parameters[0];
    const instance = parsed.statements.find((statement) => statement.kind === "moduleInstance");
    expect(instance).toMatchObject({ kind: "moduleInstance", name: "X", moduleName: "M" });

    const parameterNameSegment = parameter.namePhysicalSpan!.segments[0];
    const parameterDefaultSegment = parameter.defaultPhysicalSpan!.segments[0];
    expect(source.slice(parameterNameSegment.from, parameterNameSegment.to)).toBe("A");
    expect(source.slice(parameterDefaultSegment.from, parameterDefaultSegment.to)).toBe("@幅 * 2");
    const argument = (instance as Extract<DslStatement, { kind: "moduleInstance" }>).arguments[1];
    const labelSegment = argument.labelPhysicalSpan!.segments[0];
    const valueSegment = argument.valuePhysicalSpan!.segments[0];
    expect(source.slice(labelSegment.from, labelSegment.to)).toBe("B");
    expect(source.slice(valueSegment.from, valueSegment.to)).toBe("線A");
    expect(parameter.namePhysicalSpan?.sourceRevision).toBe(27);
  });

  it("parses named-only module instances and preserves raw argument values", () => {
    const source = "nui 1\ninstance ノッチ = 凸ノッチ(凸ノッチ高さ: @高さ, 縫い線: 縫い線, 縫い代線: 縫い代線, ノッチ位置: ノッチ位置, 反転: false)";
    const parsed = parseDsl(source);
    expect(parsed.diagnostics).toEqual([]);
    const instance = parsed.statements[1];
    expect(instance).toMatchObject({ kind: "moduleInstance", name: "ノッチ", moduleName: "凸ノッチ" });
    if (instance.kind !== "moduleInstance") return;
    expect(instance.options).toEqual([]);
    expect(instance.arguments.map((argument) => [argument.label, argument.value])).toEqual([
      ["凸ノッチ高さ", "@高さ"],
      ["縫い線", "縫い線"],
      ["縫い代線", "縫い代線"],
      ["ノッチ位置", "ノッチ位置"],
      ["反転", "false"]
    ]);
  });

  it("parses the nui1 instance keyword into the existing module instance AST", () => {
    const parsed = parseDsl([
      "nui 1",
      "module M(base: point, seam: number) {",
      "}",
      "instance foo = M(base: @A, seam: @seam,)",
    ].join("\n"));
    expect(parsed.diagnostics).toEqual([]);
    expect(parsed.statements[3]).toMatchObject({
      kind: "moduleInstance",
      name: "foo",
      moduleName: "M",
      keywordSpan: { start: 0, end: "instance".length }
    });
    if (parsed.statements[3].kind !== "moduleInstance") return;
    expect(parsed.statements[3].arguments.map((argument) => [argument.label, argument.value])).toEqual([
      ["base", "@A"],
      ["seam", "@seam"]
    ]);
  });

  it.each([["visible", "false"], ["visible", "true"], ["enabled", "false"], ["enabled", "true"]] as const)("parses nui1 instance gate option: %s=%s", (name, value) => {
    const parsed = parseDsl(`nui 1\ninstance foo(${name}: ${value}) = M(value: 1)`);
    expect(parsed.diagnostics).toEqual([]);
    expect(parsed.statements[1]).toMatchObject({
      kind: "moduleInstance",
      options: [{ name, value }],
      arguments: [{ label: "value", value: "1" }]
    });
  });

  it.each([["visible", "false"], ["enabled", "false"]] as const)("parses module instance gate option: %s=%s", (name, value) => {
    const parsed = parseDsl(`nui 1\ninstance X(${name}: ${value}) = M(state: true)`);
    expect(parsed.diagnostics).toEqual([]);
    const instance = parsed.statements[1];
    expect(instance).toMatchObject({ kind: "moduleInstance", name: "X", moduleName: "M" });
    if (instance.kind !== "moduleInstance") return;
    const logicalText = `instance X(${name}: ${value}) = M(state: true)`;
    expect(instance.options).toMatchObject([
      { kind: "moduleInstanceOption", name, value }
    ]);
    expect(instance.arguments).toMatchObject([
      { kind: "moduleArgument", label: "state", value: "true" }
    ]);
    expect(instance.payloadSpans.options).toBeDefined();
    expect(instance.payloadSpans.arguments).toBeDefined();
    expect(logicalText.slice(instance.payloadSpans.options!.start, instance.payloadSpans.options!.end)).toBe(`${name}: ${value}`);
    expect(logicalText.slice(instance.payloadSpans.arguments!.start, instance.payloadSpans.arguments!.end)).toBe("state: true");
  });

  it("mentions path in invalid Module parameter type guidance", () => {
    const diagnostic = errors("nui 1\nmodule M(input: unknown) {\n}").find((item) => item.message.includes("unknown"));
    expect(diagnostic?.message).toContain("point/line/path");
  });

  it("keeps a module parameter named state separate from the instance option", () => {
    const parsed = parseDsl([
      "nui 1",
      "module M(state: boolean) {",
      "}",
      "instance X(visible: false) = M(state: true)"
    ].join("\n"));
    expect(parsed.diagnostics).toEqual([]);
    expect(parsed.statements[1]).toMatchObject({
      kind: "moduleDefinition",
      parameters: [{ name: "state", type: { kind: "boolean" } }]
    });
    expect(parsed.statements[3]).toMatchObject({
      kind: "moduleInstance",
      options: [{ name: "visible", value: "false" }],
      arguments: [{ label: "state", value: "true" }]
    });
  });

  it("parses multiline instance options and projects logical and physical spans", () => {
    const source = [
      "nui 1",
      "instance X(",
      "  visible: false",
      ") = M(",
      "  state: true",
      ")"
    ].join("\n");
    const parsed = parseDslSnapshot({ normalizedSource: source, sourceRevision: 31 });
    expect(parsed.diagnostics).toEqual([]);
    const instance = parsed.statements[1];
    expect(instance.kind).toBe("moduleInstance");
    if (instance.kind !== "moduleInstance") return;
    const option = instance.options[0];
    expect(option.nameSpan).not.toBeNull();
    expect(option.valueSpan.start).toBeLessThan(option.valueSpan.end);
    expect(source.slice(
      option.namePhysicalSpan!.segments[0].from,
      option.namePhysicalSpan!.segments[0].to
    )).toBe("visible");
    expect(source.slice(
      option.valuePhysicalSpan!.segments[0].from,
      option.valuePhysicalSpan!.segments[0].to
    )).toBe("false");
    expect(instance.payloadSpans.options).toBeDefined();
    expect(instance.payloadPhysicalSpans?.options?.segments.map((segment) => source.slice(segment.from, segment.to)).join(""))
      .toContain("visible: false");
    expect(instance.payloadPhysicalSpans?.arguments?.segments.map((segment) => source.slice(segment.from, segment.to)).join(""))
      .toContain("state: true");
    expect(option.namePhysicalSpan?.sourceRevision).toBe(31);
  });

  it("marks exported geometry without changing its geometry AST", () => {
    const source = "nui 1\nexport path 先に縫う = from(source: Copies::part)";
    const parsed = parseDsl(source);
    expect(parsed.diagnostics).toEqual([]);
    const statement = parsed.statements[1];
    expect(statement).toMatchObject({
      kind: "element",
      category: "path",
      construction: "from",
      name: "先に縫う",
      exported: true,
      exportSpan: { start: 0, end: 6 }
    });
    if (statement.kind === "element") {
      const logicalLine = source.slice(source.indexOf("export"));
      const nameStart = logicalLine.indexOf("先に縫う");
      expect(statement.nameSpan).toEqual({ start: nameStart, end: nameStart + "先に縫う".length });
      expect(statement.exportPhysicalSpan?.sourceRevision).toBe(0);
    }
  });
});

describe("DSL module syntax diagnostics", () => {
  type DiagnosticCase = {
    source: string;
    label: string;
    message: string;
    code?: string;
    spanText: string;
  };
  const diagnosticCases: DiagnosticCase[] = [
    { source: "module (A: number) {\n}", label: "definition name", message: "module definition には名前が必要です。", spanText: "module" },
    { source: "instance = M(A: 1)", label: "instance name", message: "module instance にはインスタンス名が必要です。", spanText: "instance" },
    { source: "module M(A: number\n}", label: "unclosed parameter list", message: "module parameter list の「(」が閉じられていません。", spanText: "(" },
    { source: "module M(: number) {\n}", label: "parameter name", message: "module parameter は `名前: 型` の形式で指定してください。", spanText: ": number" },
    { source: "module M(A number) {\n}", label: "missing parameter colon", message: "module parameter は `名前: 型` の形式で指定してください。", spanText: "A number" },
    { source: "module M(A:) {\n}", label: "missing parameter type", message: "module parameter には型注釈が必要です。", spanText: "" },
    { source: "module M(A: unknown) {\n}", label: "unknown parameter type", message: "不明な型注釈です: unknown", spanText: "unknown" },
    { source: "module M(A: choice()) {\n}", label: "malformed choice", message: "choice 型には少なくとも1つの option が必要です。", spanText: "()" },
    { source: "module M(A: number =) {\n}", label: "empty default", message: "module parameter の default には `=` の後に値が必要です。", spanText: "" },
    { source: "module M(A: number B: boolean) {\n}", label: "missing parameter comma", message: "引数「B」の前に「,」が必要です。", code: "missing-argument-comma", spanText: "B" },
    { source: "instance X M(A: number)", label: "missing instance equals", message: "module instance には「=」が必要です。", code: "missing-module-instance-equals", spanText: "instance" },
    { source: "instance X = (A: number)", label: "missing module name", message: "module instance には呼び出すmodule名が必要です。", spanText: "" },
    { source: "instance X = M(A: 1", label: "unclosed argument list", message: "module argument list の「(」が閉じられていません。", spanText: "(" },
    { source: "instance X = M(10)", label: "argument label", message: "module argument は名前付き引数で指定してください。", spanText: "10" },
    { source: "instance X = M(A:)", label: "argument value", message: "引数「A」の値がありません。", code: "missing-attribute-value", spanText: "" },
    { source: "instance X(enabled: nope) = M()", label: "nui1 invalid instance gate", message: "enabled は true/false または共有 boolean 参照で指定してください。", spanText: "nope" },
    { source: "instance X(foo: hidden) = M()", label: "nui1 invalid instance option", message: "module instance option「foo」", spanText: "foo" },
  ] as const;

  for (const testCase of diagnosticCases) {
    it(`reports ${testCase.label} with its own span`, () => {
      const fullSource = `nui 1\n${testCase.source}`;
      const diagnostic = errors(fullSource).find((item) =>
        item.message.includes(testCase.message) && (!testCase.code || item.code === testCase.code)
      );
      expect(diagnostic, testCase.source).toBeDefined();
      if (!diagnostic) return;
      if ("spanText" in testCase) {
        const segments = diagnostic.physicalSpan?.segments ?? [];
        if (testCase.spanText === "") {
          expect(diagnostic.physicalSpan).toBeDefined();
          expect(segments).toEqual([]);
        } else {
          expect(segments).toHaveLength(1);
          expect(fullSource.slice(segments[0].from, segments[0].to)).toBe(testCase.spanText);
        }
      }
    });
  }

  it("requires commas for module parameters and arguments in nui 1", () => {
    const parsed = parseDsl([
      "nui 1",
      "module M(A: number B: boolean) {",
      "}",
      "instance X = M(A: 1 B: false)"
    ].join("\n"));
    expect(parsed.diagnostics.filter((diagnostic) => diagnostic.code === "missing-argument-comma")).toHaveLength(2);
  });

  it("applies named-only, duplicate, unknown, and gate-literal validation to instance options", () => {
    const cases = [
      {
        source: "instance X(hidden) = M()",
        message: "module instance option は名前付き引数で指定してください。"
      },
      {
        source: "instance X(foo: hidden) = M()",
        message: "module instance option「foo」"
      },
      {
        source: "instance X(enabled: nope) = M()",
        message: "enabled は true/false または共有 boolean 参照で指定してください。"
      },
      {
        source: "instance X(enabled:) = M()",
        message: "引数「enabled」の値がありません。"
      },
      {
        source: "instance X(enabled: false, enabled: true) = M()",
        message: "引数「enabled」が重複しています。"
      }
    ] as const;

    for (const testCase of cases) {
      const diagnostic = errors(`nui 1\n${testCase.source}`).find((item) => item.message.includes(testCase.message));
      expect(diagnostic, testCase.source).toBeDefined();
    }
  });

  it("requires commas between instance options", () => {
    const parsed = parseDsl("nui 1\ninstance X(visible: false foo: visible) = M()");
    expect(parsed.diagnostics.filter((diagnostic) => diagnostic.code === "missing-argument-comma")).toHaveLength(1);
  });

  it("accepts export as a style on a typed scalar declaration", () => {
    const source = "nui 1\nexport const length: number = 1";
    const parsed = parseDslSnapshot({ normalizedSource: source, sourceRevision: 9 });
    expect(parsed.diagnostics).toEqual([]);
    const statement = parsed.statements[1];
    expect(statement).toMatchObject({
      kind: "typedDeclaration",
      name: "length",
      valueType: { kind: "number" },
      initializer: "1",
      exported: true,
      exportSpan: { start: 0, end: 6 }
    });
    if (statement.kind !== "typedDeclaration") return;
    expect(source.slice(statement.exportPhysicalSpan!.segments[0].from, statement.exportPhysicalSpan!.segments[0].to)).toBe("export");
  });

  it("projects a multiline malformed diagnostic to the exact physical token", () => {
    const source = [
      "nui 1",
      "module M(",
      "  A: number",
      "  B: boolean",
      ") {",
      "}"
    ].join("\n");
    const diagnostic = errors(source).find((item) => item.code === "missing-argument-comma");
    expect(diagnostic).toBeDefined();
    const segments = diagnostic?.physicalSpan?.segments ?? [];
    expect(segments).toHaveLength(1);
    expect(source.slice(segments[0].from, segments[0].to)).toBe("B");
  });

  it("keeps existing supported-version validation unchanged", () => {
    const compiled = compileDslDocument("nui 2\npoint A = coordinate(x: 0, y: 0)");
    expect(compiled.majorVersion).toBeNull();
    expect(compiled.diagnostics.some((diagnostic) => diagnostic.message.includes("未対応のDSLバージョン"))).toBe(true);
  });
});
