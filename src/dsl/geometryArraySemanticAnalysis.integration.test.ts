import { describe, expect, it } from "vitest";
import { parseDsl, parseDslSnapshot } from "@nuinuicad/nui-language";
import { buildSourceLexicalNamespaceIndex } from "@nuinuicad/nui-language";
import { compileDslDocument } from "@nuinuicad/nui-language";
import { collectionLengthForValueId } from "@nuinuicad/nui-language";
import { analyzeGeometryArraySemantics, physicalSpanForLogicalRange } from "@nuinuicad/nui-language";

const analyze = (source: string) => {
  const parsed = parseDsl(source);
  const ids = new Map(parsed.statements.map((_, index) => [index, `statement:${index}`]));
  const namespace = buildSourceLexicalNamespaceIndex(parsed.statements, ids);
  return { parsed, namespace, analysis: namespace.geometryArraySemanticAnalysis! };
};

const compile = (source: string, authored?: true) => {
  const parsed = parseDslSnapshot({ normalizedSource: source, sourceRevision: 0 }, authored);
  return compileDslDocument(source, {
    preparsed: parsed,
    stagedRootScalarReferenceRoles: authored,
    assignedStatementIds: new Map(parsed.statements.map((_, index) => [index, `statement:${index}`]))
  });
};

const analyzeWithControlledLookup = (source: string, forwardNames: readonly string[]) => {
  const parsed = parseDsl(source);
  const ids = new Map(parsed.statements.map((_, index) => [index, `statement:${index}`]));
  const forward = new Set(forwardNames);
  return analyzeGeometryArraySemantics({
    statements: parsed.statements,
    stableStatementIdByIndex: ids,
    resolvePath: (_statementIndex, path) => path.segments.length === 1 && forward.has(path.segments[0]!)
      ? { kind: "forward", scopeId: "controlled-test", declarations: [] }
      : { kind: "undefined" }
  });
};

describe("geometry array source semantic integration", () => {
  it("uses the shared collection owner for scalar and nominal-record arrays", () => {
    const { namespace, analysis } = analyze([
      "nui 1",
      "record Pair(x: number)",
      "const numbers: number[] = [1, 2, 3]",
      "const labels: string[] = [\"a\", \"b\"]",
      "const flags: boolean[] = [true, false]",
      "const modes: choice(left, right)[] = [@left, @right]",
      "const pair: Pair = Pair(x: 1)",
      "const pairs: Pair[] = [pair]",
      "const numberAlias: number[] = numbers"
    ].join("\n"));

    expect(namespace.diagnostics).toEqual([]);
    expect(analysis.genericValues.map((value) => value.name)).toEqual(["numbers", "labels", "flags", "modes", "pairs", "numberAlias"]);
    expect(analysis.genericValues.find((value) => value.name === "pairs")?.value).toMatchObject({
      kind: "literal",
      valueType: { kind: "array", elementType: { kind: "record", name: "Pair" } }
    });
    expect(analysis.genericValues.find((value) => value.name === "numberAlias")?.value).toMatchObject({
      kind: "alias",
      targetValueId: "statement:2"
    });
  });

  it("accepts canonical optional values as generic collection literal members", () => {
    const { namespace, analysis } = analyze([
      "nui 1",
      "record Pair(x: number)",
      "const pair: Pair = Pair(x: 1)",
      "point Anchor = coordinate(x: 1, y: 2)",
      "const presentNumber: number? = 2",
      "const absentNumber: number? = none",
      "const noneNumbers: number?[] = [none]",
      "const presentNumbers: number?[] = [2]",
      "const mixedNumbers: number?[] = [2, none, 3]",
      "const numberAliases: number?[] = [presentNumber, absentNumber]",
      "const emptyNumbers: number?[] = []",
      "const booleans: boolean?[] = [true, none, false]",
      "const choices: choice(left, right)?[] = [@left, none, @right]",
      "const points: point?[] = [Anchor, none]",
      "const pairs: Pair?[] = [pair, none]"
    ].join("\n"));

    expect(namespace.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);

    const value = (name: string) => analysis.genericValues.find((candidate) => candidate.name === name)?.value;
    expect(value("noneNumbers")).toMatchObject({
      kind: "literal",
      valueType: { kind: "array", elementType: { kind: "optional", valueType: { kind: "number" } } },
      members: [{ elementType: { kind: "optional", valueType: { kind: "number" } } }]
    });
    expect(value("presentNumbers")).toMatchObject({
      kind: "literal",
      members: [{ elementType: { kind: "number" } }]
    });
    expect(value("mixedNumbers")).toMatchObject({
      kind: "literal",
      members: [
        { elementType: { kind: "number" } },
        { elementType: { kind: "optional", valueType: { kind: "number" } } },
        { elementType: { kind: "number" } }
      ]
    });
    expect(value("numberAliases")).toMatchObject({
      kind: "literal",
      members: [
        { elementType: { kind: "optional", valueType: { kind: "number" } } },
        { elementType: { kind: "optional", valueType: { kind: "number" } } }
      ]
    });
    expect(value("emptyNumbers")).toMatchObject({ kind: "literal", members: [] });
    expect(value("booleans")).toMatchObject({
      kind: "literal",
      members: [
        { elementType: { kind: "boolean" } },
        { elementType: { kind: "optional", valueType: { kind: "boolean" } } },
        { elementType: { kind: "boolean" } }
      ]
    });
    expect(value("choices")).toMatchObject({
      kind: "literal",
      members: [
        { elementType: { kind: "choice", options: ["left", "right"] } },
        { elementType: { kind: "optional", valueType: { kind: "choice", options: ["left", "right"] } } },
        { elementType: { kind: "choice", options: ["left", "right"] } }
      ]
    });
    expect(value("points")).toMatchObject({ kind: "literal", members: [{ elementType: { kind: "point" } }, { elementType: { kind: "optional", valueType: { kind: "point" } } }] });
    expect(value("pairs")).toMatchObject({ kind: "literal", members: [{ elementType: { kind: "record", name: "Pair" } }, { elementType: { kind: "optional", valueType: { kind: "record", name: "Pair" } } }] });
  });

  it("keeps invalid optional collection literals and choice options diagnosed", () => {
    const { namespace } = analyze([
      "nui 1",
      "const wrongNumber: number?[] = [\"wrong\"]",
      "const wrongChoice: choice(left, right)?[] = [@up]",
      "const noneRequired: number[] = [none]"
    ].join("\n"));
    const memberDiagnostics = namespace.diagnostics.filter((diagnostic) => diagnostic.code === "array-member-type-mismatch");

    expect(memberDiagnostics).toHaveLength(3);
    expect(memberDiagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "array-member-type-mismatch", exactSpanOnly: true })
    ]));
  });

  it("uses nominal record identity for collection members and declarations", () => {
    const result = analyze([
      "nui 1",
      "record Pair(x: number)",
      "record Other(x: number)",
      "const pair: Pair = Pair(x: 1)",
      "const pairs: Other[] = [pair]",
      "const missing: Missing[] = []"
    ].join("\n"));
    expect(result.namespace.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "array-member-type-mismatch" }),
      expect.objectContaining({ code: "record-type-undefined" })
    ]));
  });

  it("resolves recursive collection value-if and choice match branches", () => {
    const result = analyze([
      "nui 1",
      "const flag: boolean = true",
      "const side: choice(left, right) = @left",
      "const leftValues: number[] = [1]",
      "const rightValues: number[] = [2, 3]",
      "const selected: number[] = if (flag) { leftValues } else { rightValues }",
      "const matched: number[] = match side { @left => selected @right => rightValues }"
    ].join("\n"));
    expect(result.namespace.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(result.analysis.genericValues.find((value) => value.name === "selected")?.value).toMatchObject({ kind: "if" });
    expect(result.analysis.genericValues.find((value) => value.name === "matched")?.value).toMatchObject({ kind: "match" });
    const compiled = compile([
      "nui 1",
      "const flag: boolean = true",
      "const side: choice(left, right) = @left",
      "const leftValues: number[] = [1]",
      "const rightValues: number[] = [2, 3]",
      "const selected: number[] = if (flag) { leftValues } else { rightValues }",
      "const count: number = selected.length",
      "const item: number = selected[0]"
    ].join("\n"));
    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(compiled.scalarProgram?.collectionValues).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: "if", valueId: "statement:5" })
    ]));
  });

  it("lowers a root collection-if condition with its canonical statement-for binding", () => {
    const compiled = compile([
      "nui 1",
      "for i in range(min: 0, max: 0, step: 1) carry a: number[] = [1] {",
      "  const selected: number[] = if (i == 0) { [2] } else { [3] }",
      "  next a = selected",
      "}",
      "const result: number = a[0]"
    ].join("\n"));
    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);

    const iterationBinding = compiled.bindingAnalysis?.catalog.bindings.find(
      (binding) => binding.kind === "iteration" && binding.name === "i"
    );
    const collectionIf = compiled.scalarProgram?.collectionValues?.find((value) => value.kind === "if");
    if (!iterationBinding || !collectionIf || collectionIf.kind !== "if") {
      throw new Error("expected canonical iteration binding and lowered collection-if");
    }

    expect(iterationBinding.declaredType).toEqual({ kind: "number" });
    expect(collectionIf.condition).toMatchObject({
      kind: "binary",
      operator: "==",
      type: { kind: "boolean" },
      left: {
        kind: "reference",
        bindingId: iterationBinding.id,
        type: iterationBinding.declaredType
      },
      right: { kind: "numberLiteral", value: 0, type: { kind: "number" } }
    });
  });

  it("compiles multiline optional match arms in an immutable carry next assignment", () => {
    const compiled = compile([
      "nui 1",
      "const p: number? = 1",
      "for i in range(min: 0, max: 0, step: 1) carry selected: number[] = [] {",
      "  next selected = match p {",
      "    none => [2]",
      "    some x => [x]",
      "  }",
      "}",
      "const result: number = selected[0]"
    ].join("\n"));

    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(compiled.bindingAnalysis?.catalog.bindings).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: "typed", name: "result" })
    ]));
  });

  it("supports optional collection results for omitted-else if and optional match", () => {
    const compiled = compile([
      "nui 1",
      "const note: number? = 7",
      "const maybe: number[]? = if (false) { [1, 2] }",
      "const selected: number[]? = match note { none => none some value => [value] }",
      "const count: number = selected.length"
    ].join("\n"));

    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(compiled.sourceLexicalNamespace?.geometryArraySemanticAnalysis?.genericValues.find((value) => value.name === "maybe")?.value).toMatchObject({ kind: "if" });
    expect(compiled.sourceLexicalNamespace?.geometryArraySemanticAnalysis?.genericValues.find((value) => value.name === "selected")?.value).toMatchObject({ kind: "match" });
    const selected = compiled.scalarProgram?.collectionValues?.find((value) => value.valueId === "statement:3");
    expect(selected).toMatchObject({
      kind: "match",
      arms: [
        { label: "none" },
        { label: "some", binderId: expect.stringContaining("optional-match-binder:"), binderType: { kind: "number" } }
      ]
    });
    const binderId = selected?.kind === "match" ? selected.arms.find((arm) => arm.label === "some")?.binderId : undefined;
    expect(compiled.scalarProgram?.collectionValues?.find((value) => value.valueId === "statement:3:arm:some")).toMatchObject({
      kind: "literal",
      members: [{ kind: "binding", bindingId: binderId, type: { kind: "number" } }]
    });
  });

  it("resolves a whole optional collection binder as a required collection alias", () => {
    const compiled = compile([
      "nui 1",
      "const present: number[]? = [7]",
      "const alias: number[]? = present",
      "const selected: number[] = match alias { none => [0] some items => items }",
      "const selectedLength: number = selected.length"
    ].join("\n"));

    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    const match = compiled.sourceLexicalNamespace?.geometryArraySemanticAnalysis?.genericValues.find((value) => value.name === "selected")?.value;
    expect(match).toMatchObject({ kind: "match", arms: [{ label: "none" }, { label: "some", binderId: expect.stringContaining("optional-match-binder:") }] });
    if (match?.kind !== "match") throw new Error("expected optional collection match semantics");
    const binderId = match.arms.find((arm) => arm.label === "some")?.binderId;
    if (!binderId) throw new Error("expected stable collection binder id");
    expect(compiled.scalarProgram?.collectionValues).toContainEqual({
      valueId: binderId,
      kind: "alias",
      targetValueId: "statement:2"
    });
  });

  it("keeps collection member and whole-value assignment fail-closed", () => {
    const { namespace } = analyze([
      "nui 1",
      "const numbers: number[] = [1, \"wrong\"]",
      "const labels: string[] = numbers",
      "const forward: boolean[] = later",
      "const later: boolean[] = []"
    ].join("\n"));

    expect(namespace.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "array-member-type-mismatch", exactSpanOnly: true }),
      expect.objectContaining({ code: "array-assignability-mismatch", exactSpanOnly: true })
    ]));
  });

  it("does not implicitly unwrap optional collections in required whole-value assignments", () => {
    const { namespace } = analyze([
      "nui 1",
      "const optional: number[]? = [1]",
      "const required: number[] = optional"
    ].join("\n"));

    expect(namespace.diagnostics).toContainEqual(expect.objectContaining({
      code: "array-assignability-mismatch",
      exactSpanOnly: true
    }));
  });

  it("does not resolve a shadowed required collection binder as an optional source", () => {
    const compiled = compile([
      "nui 1",
      "const optional: number[]? = [7]",
      "const selected: number[] = match optional { none => [0] some optional => match optional { none => [1] some nested => nested } }"
    ].join("\n"));

    expect(compiled.diagnostics.some((diagnostic) => diagnostic.severity === "error")).toBe(true);
  });

  it("preserves generic array member and reference facts in diagnostic presentation", () => {
    const { namespace } = analyze([
      "nui 1",
      "const mismatch: number[] = [\"wrong\"]",
      "const memberUndefined: number[] = [missingValue]",
      "const aliasUndefined: number[] = missingArray",
      "const scalar: number = 1",
      "const notArray: number[] = scalar"
    ].join("\n"));

    expect(namespace.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({
        code: "array-member-type-mismatch",
        presentation: { key: "diagnostic.array-member-type-mismatch", parameters: { member: "\"wrong\"" } }
      }),
      expect.objectContaining({
        code: "array-member-undefined",
        presentation: { key: "diagnostic.array-member-undefined", parameters: { member: "missingValue" } }
      }),
      expect.objectContaining({
        code: "array-reference-undefined",
        presentation: { key: "diagnostic.array-reference-undefined", parameters: { reference: "missingArray" } }
      }),
      expect.objectContaining({
        code: "array-reference-not-array",
        presentation: { key: "diagnostic.array-reference-not-array", parameters: { reference: "scalar" } }
      })
    ]));
  });

  it("preserves stable forward lookup facts through the collection owner", () => {
    const result = analyzeWithControlledLookup([
      "nui 1",
      "const member: number[] = [laterMember]",
      "const alias: number[] = laterArray",
      "const laterMember: number = 1",
      "const laterArray: number[] = []"
    ].join("\n"), ["laterMember", "laterArray"]);
    expect(result.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({
        code: "array-member-forward",
        presentation: { key: "diagnostic.array-member-forward", parameters: { member: "laterMember" } }
      }),
      expect.objectContaining({
        code: "array-reference-forward",
        presentation: { key: "diagnostic.array-reference-forward", parameters: { reference: "laterArray" } }
      })
    ]));
  });

  it("shares collection parameter semantics and general optional resolution", () => {
    const required = compile([
      "nui 1",
      "const values: number[] = [1, 2]",
      "module M(items: number[]) {",
      "  const local: number[] = items",
      "}",
      "instance Use = M(items: values)"
    ].join("\n"));
    expect(required.diagnostics).toEqual([]);

    const unguardedAlias = compile([
      "nui 1",
      "module M(labels: string[]?) {",
      "  const out: string[] = labels",
      "  export { out: out }",
      "}",
      "instance Use = M()"
    ].join("\n"));
    expect(unguardedAlias.diagnostics).toContainEqual(expect.objectContaining({
      code: "array-assignability-mismatch",
      presentation: { key: "diagnostic.array-assignability-mismatch", parameters: { actual: "string[]", expected: "string[]" } }
    }));

    const coalescedAlias = compile([
      "nui 1",
      "module M(labels: string[]?) {",
      "  const out: string[] = labels ?? []",
      "}",
      "instance Use = M()"
    ].join("\n"));
    expect(coalescedAlias.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);

    const unguardedMember = compile([
      "nui 1",
      "module M(label: string?) {",
      "  const out: string[] = [label]",
      "}",
      "instance Use = M()"
    ].join("\n"));
    expect(unguardedMember.diagnostics).toContainEqual(expect.objectContaining({ code: "array-member-type-mismatch" }));

    const coalescedMember = compile([
      "nui 1",
      "module M(label: string?) {",
      "  const resolved: string = label ?? \"\"",
      "  const out: string[] = [resolved]",
      "}",
      "instance Use = M()"
    ].join("\n"));
    expect(coalescedMember.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);

    const unguardedArgument = compile([
      "nui 1",
      "module Inner(items: string[]) {",
      "}",
      "module Outer(labels: string[]?) {",
      "  instance child = Inner(items: labels)",
      "}",
      "instance Use = Outer()"
    ].join("\n"));
    expect(unguardedArgument.diagnostics).toContainEqual(expect.objectContaining({ code: "module-optional-value-required" }));

    const coalescedArgument = compile([
      "nui 1",
      "module Inner(items: string[]) {",
      "}",
      "module Outer(labels: string[]?) {",
      "  const resolved: string[] = labels ?? []",
      "  instance child = Inner(items: resolved)",
      "}",
      "instance Use = Outer()"
    ].join("\n"));
    expect(coalescedArgument.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);

    const projectedSource = [
      "nui 1",
      "module M(values: number[], labels: string[]?) {",
      "  const local: number[] = values",
      "  const resolved: string[] = labels ?? []",
      "  const out: string[] = resolved",
      "  export { out: out }",
      "}"
    ].join("\n");
    const { namespace, analysis } = analyze(projectedSource);

    expect(namespace.diagnostics).toEqual([]);
    expect(analysis.genericModuleParameters.map((parameter) => [parameter.name, parameter.valueType.elementType.kind, parameter.optional])).toEqual([
      ["values", "number", false],
      ["labels", "string", true]
    ]);
    expect(analysis.genericValues.find((value) => value.name === "local")?.value).toMatchObject({ kind: "alias" });
    const out = analysis.genericValues.find((value) => value.name === "out");
    expect(out?.statementId).toBe("statement:4");
    expect(compile(projectedSource, true).moduleSemanticAnalysis?.definitions[0]?.exports).toEqual([
      expect.objectContaining({ name: "out", kind: "collection", exportedStatementId: out?.statementId,
        sourceSlot: expect.objectContaining({ entryIndex: 0 }) })
    ]);
  });

  it("keeps root collection declarations on the document compilation path", () => {
    const source = [
      "nui 1",
      "const numbers: number[] = [1, 2]",
      "const labels: string[] = [\"a\"]"
    ].join("\n");
    const parsed = parseDsl(source);
    const compiled = compileDslDocument(source, {
      preparsed: parsed,
      assignedStatementIds: new Map(parsed.statements.map((_, index) => [index, `stable-${index}`]))
    });
    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
  });

  it("resolves collection length for scalar, geometry, and record values", () => {
    const { namespace, analysis } = analyze([
      "nui 1",
      "record Pair(x: number)",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 10, y: 0)",
      "line AB = segment(start: A, end: B)",
      "const numbers: number[] = [1, 1, 2]",
      "const empty: string[] = []",
      "const copied: number[] = numbers",
      "const points: point[] = [A, B]",
      "const lines: line[] = [AB]",
      "const widened: path[] = lines",
      "const paths: path[] = [AB, AB]",
      "const pair: Pair = Pair(x: 1)",
      "const pairs: Pair[] = [pair, pair]"
    ].join("\n"));
    expect(namespace.diagnostics).toEqual([]);
    for (const [name, expected] of [["numbers", 3], ["empty", 0], ["copied", 3], ["points", 2], ["lines", 1], ["widened", 1], ["paths", 2], ["pairs", 2]] as const) {
      const value = [...analysis.genericValues, ...analysis.values].find((candidate) => candidate.name === name)!;
      expect(collectionLengthForValueId(analysis, value.statementId)).toBe(expected);
    }
    const compiled = compile([
      "nui 1",
      "const numbers: number[] = [1, 1, 2]",
      "const count: number = numbers.length"
    ].join("\n"));
    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    const initializer = compiled.scalarProgram?.statements.at(-1)?.declaration.initializer;
    expect(initializer).toMatchObject({
      kind: "geometryProperty",
      property: "length",
      collectionValueId: "statement:1",
      collectionLength: 3,
      type: { kind: "number" }
    });
  });

  it("typechecks and evaluates a root scalar collection index", () => {
    const compiled = compile([
      "nui 1",
      "const index: number = 0",
      "const numbers: number[] = [10, 20, 30]",
      "const selected: number = numbers[index + 1]"
    ].join("\n"));
    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(compiled.scalarProgram?.statements.at(-1)?.declaration.initializer).toMatchObject({
      kind: "collectionIndex",
      collectionValueId: "statement:2",
      collectionLength: 3,
      type: { kind: "number" },
      index: { kind: "binary", operator: "+" }
    });
  });

  it("lowers and evaluates lazy scalar value-for mappings", () => {
    const compiled = compile([
      "nui 1",
      "const values: number[] = [1, 2, 2]",
      "const doubled: number[] = for x in values { x * 2 }",
      "const flags: boolean[] = for x in values { x > 1 }",
      "const selected: number = doubled[1]",
      "const count: number = doubled.length",
      "const selectedFlag: boolean = flags[0]"
    ].join("\n"));
    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(compiled.scalarProgram?.collectionValues).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: "map", sourceValueId: "statement:1", sourceElementType: { kind: "number" }, resultElementType: { kind: "number" } }),
      expect.objectContaining({ kind: "map", sourceValueId: "statement:1", resultElementType: { kind: "boolean" } })
    ]));
    const selected = compiled.scalarProgram?.statements.find((statement) => statement.bindingId === "binding:statement:4");
    expect(selected?.declaration.initializer).toMatchObject({ kind: "collectionIndex", collectionValueId: "statement:2", collectionLength: 3 });
  });

  it("resolves a whole generic collection carry to its canonical collection identity", () => {
    const compiled = compile([
      "nui 1",
      "for i in range(min: 0, max: 0, step: 1) carry a: number[] = [1] {",
      "  const mapped: number[] = for x in a { x }",
      "  next a = mapped",
      "}",
      "const result: number = a[0]"
    ].join("\n"));

    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(compiled.scalarProgram?.collectionValues).toEqual(expect.arrayContaining([
      expect.objectContaining({
        kind: "map",
        sourceValueId: "carry-collection:binding:statement:1:carry:0:a",
        sourceElementType: { kind: "number" },
        resultElementType: { kind: "number" }
      })
    ]));
  });

  it("accepts a geometry value-for source from its owning collection carry", () => {
    const compiled = compile([
      "nui 1",
      "const initial: point[] = [(1, 2)]",
      "for i in range(min: 0, max: 0, step: 1) carry points: point[] = initial {",
      "  const mapped: point[] = for item in points { item }",
      "  next points = mapped",
      "}",
      "line Selected = segment(start: points[0], end: (4, 5))"
    ].join("\n"));

    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    const mapped = compiled.sourceLexicalNamespace?.geometryArraySemanticAnalysis?.values.find((value) => value.name === "mapped")?.value;
    expect(mapped).toMatchObject({
      kind: "map",
      sourceValueId: "carry-collection:binding:statement:2:carry:0:points",
      sourceIsImmutableCarry: true,
      sourceElementType: "point",
      resultElementType: "point"
    });

    const invalidType = analyze([
      "nui 1",
      "for i in range(min: 0, max: 0, step: 1) carry points: number[] = [1] {",
      "  const mapped: point[] = for item in points { item }",
      "  next points = [1]",
      "}"
    ].join("\n"));
    expect(invalidType.namespace.diagnostics).toContainEqual(expect.objectContaining({
      code: "geometry-array-value-for-source-invalid"
    }));
  });

  it("keeps scalar value-for binding versions ordered under unrelated declarations", () => {
    const cases = [
      { name: "without records", beforeMap: [], betweenMapAndConsumer: [], afterConsumer: [], compareToBaseline: true },
      { name: "one record before the map", beforeMap: ["record Before(x: number)"], betweenMapAndConsumer: [], afterConsumer: [], compareToBaseline: true },
      { name: "one record between the map and consumer", beforeMap: [], betweenMapAndConsumer: ["record Between(x: number)"], afterConsumer: [], compareToBaseline: true },
      { name: "one record after the declarations", beforeMap: [], betweenMapAndConsumer: [], afterConsumer: ["record After(x: number)"], compareToBaseline: true },
      { name: "two records before the map", beforeMap: ["record BeforeA(x: number)", "record BeforeB(x: number)"], betweenMapAndConsumer: [], afterConsumer: [], compareToBaseline: true },
      { name: "an unrelated scalar before the map", beforeMap: ["const unrelated: number = 9"], betweenMapAndConsumer: [], afterConsumer: [], compareToBaseline: false },
      { name: "an unrelated empty Module", beforeMap: ["module Empty() {", "}"], betweenMapAndConsumer: [], afterConsumer: [], compareToBaseline: true }
    ];
    let baselineResultSourceOrder: number | undefined;

    for (const variant of cases) {
      const compiled = compile([
        "nui 1",
        "const values: number[] = [2]",
        ...variant.beforeMap,
        "const mapped: number[] = for item in values { item * 3 }",
        ...variant.betweenMapAndConsumer,
        "const result: number = mapped[0]",
        ...variant.afterConsumer
      ].join("\n"));
      expect([...compiled.diagnostics, ...(compiled.bindingIssueDiagnostics ?? [])].filter((diagnostic) => diagnostic.severity === "error"), variant.name).toEqual([]);

      const map = compiled.scalarProgram?.collectionValues?.find((value) => value.kind === "map");
      const catalog = compiled.bindingAnalysis?.catalog;
      const graph = compiled.bindingVersions;
      if (!map || map.kind !== "map" || !catalog || !graph) throw new Error(`${variant.name}: expected compiled value-for binding metadata`);

      const binder = catalog.bindingsById.get(map.binderId);
      const resultBinding = catalog.bindings.find((binding) => binding.kind === "typed" && binding.name === "result");
      if (!binder || !resultBinding) throw new Error(`${variant.name}: expected binder and result bindings`);
      expect(binder).toMatchObject({ resolutionMode: "preResolvedOnly", catalogOrder: "source" });

      const binderVersion = graph.versions.find((version) => version.bindingId === binder.id);
      const resultVersion = graph.versions.find((version) => version.bindingId === resultBinding.id);
      const resultStatement = compiled.scalarProgram?.statements.find((statement) => statement.bindingId === resultBinding.id);
      if (!resultVersion || !resultStatement) throw new Error(`${variant.name}: expected result version`);
      expect(binderVersion, variant.name).toBeUndefined();

      const sourceOrders = graph.versions.map((version) => version.sourceOrder);
      expect(new Set(sourceOrders).size, variant.name).toBe(sourceOrders.length);
      for (let index = 1; index < sourceOrders.length; index += 1) {
        expect(sourceOrders[index], variant.name).toBeGreaterThan(sourceOrders[index - 1]!);
      }
      expect(resultVersion.sourceOrder, variant.name).toBe(resultStatement.sourceOrder);

      if (variant.compareToBaseline) {
        if (baselineResultSourceOrder !== undefined) {
          expect(resultVersion.sourceOrder, variant.name).toBe(baselineResultSourceOrder);
        } else baselineResultSourceOrder = resultVersion.sourceOrder;
      } else {
        expect(baselineResultSourceOrder).toBeDefined();
        expect(resultVersion.sourceOrder, variant.name).not.toBe(baselineResultSourceOrder);
      }
    }

    const invalid = compile(["nui 1", "const broken: number = missing"].join("\n"));
    const invalidBinding = invalid.bindingAnalysis?.catalog.bindings.find((binding) => binding.name === "broken");
    const invalidVersion = invalid.bindingVersions?.versions.find((version) => version.bindingId === invalidBinding?.id);
    expect(invalidVersion?.initialState).toMatchObject({ kind: "poisoned" });
  });

  it("supports exact choice source/result identities, multiline framing, aliases, and empty sources", () => {
    const source = [
      "nui 1",
      "const choices: choice(for, match)[] = [@for, @match]",
      "const mapped: choice(left, right)[] =",
      "for item in choices {",
      "  @left",
      "}",
      "const mappedKeyword: choice(for, match)[] = for item in choices { @for }",
      "const mappedAlias: choice(left, right)[] = mapped",
      "const selected: choice(left, right) = mappedAlias[1]",
      "const count: number = mappedAlias.length",
      "const empty: number[] = []",
      "const emptyMapped: number[] = for item in empty { item / 0 }"
    ].join("\n");
    const compiled = compile(source);
    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    const mapped = compiled.sourceLexicalNamespace?.geometryArraySemanticAnalysis?.genericValues.find((value) => value.name === "mapped");
    expect(mapped?.value).toMatchObject({
      kind: "map",
      sourceElementType: { kind: "choice", options: ["for", "match"] },
      resultElementType: { kind: "choice", options: ["left", "right"] },
      body: { type: { kind: "choice", options: ["left", "right"] } }
    });
    expect(mapped?.value?.kind === "map" ? mapped.value.body : null).toMatchObject({
      kind: "choiceLiteral",
      value: "left"
    });
    const mappedKeyword = compiled.sourceLexicalNamespace?.geometryArraySemanticAnalysis?.genericValues.find((value) => value.name === "mappedKeyword");
    expect(mappedKeyword?.value?.kind === "map" ? mappedKeyword.value.body : null).toMatchObject({ kind: "choiceLiteral", value: "for" });
    const selectedInitializer = compiled.scalarProgram?.statements.find((statement) => statement.declaration.initializer.kind === "collectionIndex")?.declaration.initializer;
    expect(selectedInitializer).toMatchObject({
      kind: "collectionIndex",
      collectionValueId: "statement:4",
      collectionLength: 2
    });
  });

  it("rejects non-collection and unsupported geometry/record sources, and result mismatches", () => {
    const source = [
      "nui 1",
      "const scalar: number = 1",
      "const values: number[] = [1]",
      "point A = coordinate(x: 0, y: 0)",
      "const points: point[] = [A]",
      "record Pair(x: number)",
      "const pair: Pair = Pair(x: 1)",
      "const pairs: Pair[] = [pair]",
      "const badScalar: number[] = for x in scalar { x }",
      "const badGeometry: number[] = for x in points { 1 }",
      "const badRecord: number[] = for x in pairs { 1 }",
      "const badResult: boolean[] = for x in values { x * 2 }"
    ].join("\n");
    const { namespace } = analyze(source);
    expect(namespace.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "array-value-for-source-invalid", exactSpanOnly: true }),
      expect.objectContaining({ code: "array-value-for-source-unsupported", exactSpanOnly: true })
    ]));
    const compiled = compile([
      "nui 1",
      "const values: number[] = [1]",
      "const badResult: boolean[] = for x in values { x * 2 }"
    ].join("\n"));
    expect(compiled.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "scalar-type-mismatch", exactSpanOnly: true })
    ]));
  });

  it.each(["none", "[8]"])("lowers the typed scalar map at the right edge of coalesce (%s)", (optional) => {
    const compiled = compile([
      "nui 1",
      "const src: number[] = [1, 2]",
      "const item: number = 99",
      `const maybe: number[]? = ${optional}`,
      "const mapped: number[] = maybe ?? for item in src { item + 1 }",
      "const result: number = mapped[0]",
      "const outer: number = item",
      "const absolute: number = ::item"
    ].join("\n"));
    expect([...compiled.diagnostics, ...(compiled.bindingIssueDiagnostics ?? [])]
      .filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);

    const program = compiled.scalarProgram;
    const values = program?.collectionValues ?? [];
    const coalesce = values.find((value) => value.kind === "coalesce");
    if (!coalesce || coalesce.kind !== "coalesce") throw new Error("expected coalesce collection");
    const rightValues = values.filter((value) => value.valueId === coalesce.rightValueId);
    expect(rightValues).toHaveLength(1);
    const map = rightValues[0];
    if (!map || map.kind !== "map") throw new Error("expected coalesce right edge to name a map");
    const catalog = compiled.bindingAnalysis?.catalog;
    expect(values.find((value) => value.valueId === map.sourceValueId)).toMatchObject({
      kind: "literal",
      members: [
        { kind: "literal", value: { kind: "number", value: 1 } },
        { kind: "literal", value: { kind: "number", value: 2 } }
      ]
    });
    expect(map).toMatchObject({
      sourceElementType: { kind: "number" },
      resultElementType: { kind: "number" },
      body: {
        kind: "binary", operator: "+",
        left: { kind: "reference", bindingId: map.binderId },
        right: { kind: "numberLiteral", value: 1 }
      }
    });
    expect(catalog?.bindingsById.get(map.binderId)).toMatchObject({
      name: "item", mutability: "readonly", resolutionMode: "preResolvedOnly"
    });
    expect(program?.statements.some((statement) => statement.bindingId === map.binderId)).toBe(false);
    expect(compiled.bindingVersions?.versions.some((version) => version.bindingId === map.binderId)).toBe(false);
  });

  it("does not admit the coalesce value-for binder outside the map body", () => {
    const compiled = compile([
      "nui 1",
      "const src: number[] = [1, 2]",
      "const maybe: number[]? = none",
      "const mapped: number[] = maybe ?? for item in src { item + 1 }",
      "const leaked: number = item"
    ].join("\n"));
    expect([...compiled.diagnostics, ...(compiled.bindingIssueDiagnostics ?? [])]
      .filter((diagnostic) => diagnostic.severity === "error")).toEqual([
      expect.objectContaining({ code: "undefined-binding" })
    ]);
  });

  it("#2238 preserves both map occurrences and their physical spans across multiline layout", () => {
    const header = ["nui 1", "const src: number[] = [1, 2]", "const flag: boolean = true"];
    const variants = [
      "if (flag) { for item in src { item + 1 } } else { for item in src { item + 2 } }",
      ["if (flag) {", "  for item in src {", "    item + 1", "  }", "} else {", "  for item in src {", "    item + 2", "  }", "}"].join("\n")
    ];
    const identities = variants.map(initializer => {
      const source = [...header, "const mapped: number[] = " + initializer].join("\n");
      const parsed = parseDsl(source);
      const compiled = compile(source);
      expect(compiled.diagnostics).toEqual([]);
      expect(compiled.bindingIssueDiagnostics ?? []).toEqual([]);
      const statement = parsed.statements.find(candidate =>
        candidate.kind === "typedDeclaration" && candidate.name === "mapped");
      const logical = parsed.sourceMap.statements.find(candidate =>
        candidate.range.from === statement?.documentRange.from && candidate.range.to === statement.documentRange.to);
      if (!logical) throw new Error("missing mapped statement source map");

      const clause = "for item in src";
      const expected = (branchStart: number, increment: number) => {
        const binderStart = branchStart + "for ".length;
        const sourceStart = branchStart + "for item in ".length;
        const body = `item + ${increment}`;
        const bodyStart = source.indexOf(body, branchStart + clause.length);
        return [
          [{ from: binderStart, to: binderStart + "item".length }],
          [{ from: sourceStart, to: sourceStart + "src".length }],
          [{ from: bodyStart, to: bodyStart + body.length }]
        ];
      };
      const value = compiled.sourceLexicalNamespace?.geometryArraySemanticAnalysis?.genericValues.find(candidate => candidate.name === "mapped")?.value;
      if (value?.kind !== "if" || value.thenValue.kind !== "map" || value.elseValue.kind !== "map") throw new Error("missing both semantic branch maps");
      const { thenValue, elseValue } = value;
      const segments = (map: typeof thenValue) => [map.binderSpan, map.sourceSpan, map.bodySpan].map(span =>
        physicalSpanForLogicalRange(parsed.sourceMap, logical, span)?.segments);
      expect(thenValue.binderId).not.toBe(elseValue.binderId);
      expect(segments(thenValue)).toEqual(expected(source.indexOf(clause), 1));
      expect(segments(elseValue)).toEqual(expected(source.lastIndexOf(clause), 2));
      return [thenValue.binderId, elseValue.binderId];
    });
    expect(identities[0]).toEqual(identities[1]);
  });

  it.each([
    { where: "then reads the else binder", bodies: ["rightOnly + 1", "rightOnly + 2"], line: 4, token: "rightOnly", code: "undefined-binding" },
    { where: "else reads the then binder", bodies: ["item + 1", "item + 2"], line: 6, token: "item", code: "undefined-binding" },
    { where: "outside the map", bodies: ["item + 1", "rightOnly + 2"], line: 8, token: "rightOnly", code: "undefined-binding" },
    { where: "the unselected else body has a type error", bodies: ["item + 1", "false"], line: 6, token: "false", code: "scalar-type-mismatch" }
  ])("#2238 attributes the error to the physical occurrence: $where", ({ bodies, line, token, code }) => {
    const lines = [
      "nui 1", "const src: number[] = [1, 2]", "const flag: boolean = true",
      "const mapped: number[] = if (flag) {",
      "  for item in src { " + bodies[0] + " }",
      "} else {",
      "  for rightOnly in src { " + bodies[1] + " }",
      "}",
      ...(line === 8 ? ["const leaked: number = rightOnly"] : [])
    ];
    const source = lines.join("\n");
    const from = lines.slice(0, line).reduce((offset, row) => offset + row.length + 1, 0) +
      lines[line]!.lastIndexOf(token);
    const result = compile(source);
    const errors = [...result.diagnostics, ...(result.bindingIssueDiagnostics ?? [])].filter(d => d.severity === "error");
    // The complete range list must contain only this occurrence, never a legal declaration or use.
    expect(errors.map(diagnostic => ({
      code: diagnostic.code,
      segments: diagnostic.physicalSpan?.segments
    }))).toEqual([{ code, segments: [{ from, to: from + token.length }] }]);
  });

  it("keeps the value-for binder immutable and body-local", () => {
    const compiled = compile([
      "nui 1",
      "const values: number[] = [1]",
      "const mapped: number[] = for item in values { item + 1 }",
      "const leaked: number = item"
    ].join("\n"));
    expect([...compiled.diagnostics, ...(compiled.bindingIssueDiagnostics ?? [])].filter((diagnostic) => diagnostic.severity === "error")).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "undefined-binding" })
    ]));
    expect(compiled.scalarProgram?.collectionValues?.find((value) => value.kind === "map")).toMatchObject({
      kind: "map",
      binderId: expect.stringContaining("value-for-binder")
    });
  });

  it("projects multiline value-for body diagnostics back to their exact physical span", () => {
    const source = [
      "nui 1",
      "const values: number[] = [1]",
      "const bad: boolean[] =",
      "for item in values {",
      "  item * 2",
      "}"
    ].join("\n");
    const compiled = compile(source);
    const diagnostic = compiled.diagnostics.find((candidate) => candidate.code === "scalar-type-mismatch");
    expect(diagnostic?.exactSpanOnly).toBe(true);
    const physical = diagnostic?.physicalSpan?.segments[0];
    expect(physical).toBeDefined();
    expect(source.slice(physical!.from, physical!.to)).toContain("item * 2");
  });

  it("preserves nominal record identity for an indexed collection at a Module boundary", () => {
    const compiled = compile([
      "nui 1",
      "record Pair(x: number)",
      "const pair: Pair = Pair(x: 7)",
      "const pairs: Pair[] = [pair]",
      "module M(item: Pair) {",
      "  const selected: number = item.x",
      "}",
      "instance Use = M(item: pairs[0])"
    ].join("\n"));
    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(compiled.moduleSemanticAnalysis?.instances.at(-1)?.parameterBindings.at(0)?.value).toMatchObject({
      kind: "record",
      reference: { resolution: "resolved", typeIdentity: "statement:1", target: { kind: "recordCollectionIndex" } }
    });
  });

  it("supports Module collection length, aliases, exports, and optional resolution", () => {
    const resolved = compile([
      "nui 1",
      "const values: number[] = [1, 2, 2]",
      "module M(items: number[], labels: string[]?) {",
      "  const local: number[] = items",
      "  const required: number = local.length",
      "  const resolvedLabels: string[] = labels ?? []",
      "  const optional: number = resolvedLabels.length",
      "  const out: number = items.length",
      "  export { out: out }",
      "}",
      "instance Use = M(items: values)"
    ].join("\n"), true);
    expect(resolved.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);

    const exported = compile([
      "nui 1",
      "module M() {",
      "  const values: number[] = [1, 2]",
      "  export { values: values }",
      "}",
      "instance Use = M()",
      "const count: number = Use.values.length"
    ].join("\n"), true);
    expect(exported.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
  });

  it("checks compatible whole-value collection arguments at Module boundaries", () => {
    const compatible = analyze([
      "nui 1",
      "const numbers: number[] = [1]",
      "module M(values: number[]) {",
      "  const local: number[] = values",
      "}",
      "instance use = M(values: numbers)"
    ].join("\n"));
    expect(compatible.namespace.diagnostics).toEqual([]);
    const compatibleSource = [
      "nui 1",
      "const numbers: number[] = [1]",
      "module M(values: number[]) {",
      "  const local: number[] = values",
      "}",
      "instance use = M(values: numbers)"
    ].join("\n");
    const compatibleParsed = parseDsl(compatibleSource);
    const compatibleCompiled = compileDslDocument(compatibleSource, {
      preparsed: compatibleParsed,
      assignedStatementIds: new Map(compatibleParsed.statements.map((_, index) => [index, `stable-boundary-${index}`]))
    });
    expect(compatibleCompiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);

    const incompatible = analyze([
      "nui 1",
      "const labels: string[] = [\"a\"]",
      "module M(values: number[]) {",
      "}",
      "instance use = M(values: labels)"
    ].join("\n"));
    expect(incompatible.namespace.diagnostics).toContainEqual(expect.objectContaining({
      code: "array-argument-type-mismatch",
      exactSpanOnly: true,
      presentation: {
        key: "diagnostic.array-argument-type-mismatch",
        parameters: { argument: "labels", parameter: "values" }
      }
    }));

    const invalid = analyze([
      "nui 1",
      "module M(values: number[]) {",
      "}",
      "instance use = M(values: 1)"
    ].join("\n"));
    expect(invalid.namespace.diagnostics).toContainEqual(expect.objectContaining({
      code: "array-argument-invalid",
      exactSpanOnly: true,
      presentation: {
        key: "diagnostic.array-argument-invalid",
        parameters: { parameter: "values" }
      }
    }));
  });

  it("accepts inline collection arguments and preserves optional Module argument semantics", () => {
    const compiled = compile([
      "nui 1",
      "const numbers: number[] = [4]",
      "module M(required: number[], optional: number[]?) {",
      "  const selected: number = required[0]",
      "  const resolved: number[] = optional ?? []",
      "  const count: number = resolved.length",
      "}",
      "instance Literal = M(required: [7], optional: [8])",
      "instance ExplicitNone = M(required: [9], optional: none)",
      "instance Omitted = M(required: [10])",
      "instance Alias = M(required: numbers)"
    ].join("\n"));
    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);

    const instances = compiled.moduleSemanticAnalysis!.instances;
    const binding = (instanceName: string, parameterName: string) =>
      instances.find((instance) => instance.name === instanceName)!.parameterBindings.find((candidate) => candidate.parameterName === parameterName)!;
    expect(binding("Literal", "required").value).toMatchObject({
      kind: "collectionLiteral",
      value: { kind: "literal", valueType: { elementType: { kind: "number" } }, members: [{ sourceText: "7" }] }
    });
    expect(binding("Literal", "optional").value).toMatchObject({
      kind: "collectionLiteral",
      value: { kind: "literal", valueType: { elementType: { kind: "number" } }, members: [{ sourceText: "8" }] }
    });
    expect(binding("ExplicitNone", "optional").value).toMatchObject({ kind: "none" });
    expect(binding("Omitted", "optional")).toMatchObject({ state: "omitted", value: { kind: "none" } });
    expect(binding("Alias", "required").value).toMatchObject({
      kind: "collection",
      targetValueId: "statement:1"
    });
  });

  it("rejects incompatible inline collection members and non-collection Module arguments", () => {
    const { namespace } = analyze([
      "nui 1",
      "module M(values: number[]) {",
      "}",
      "instance WrongMember = M(values: [\"a\"])",
      "instance WrongValue = M(values: 1)"
    ].join("\n"));
    expect(namespace.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "array-member-type-mismatch", exactSpanOnly: true }),
      expect.objectContaining({ code: "array-argument-invalid", exactSpanOnly: true })
    ]));
  });

  it("checks qualified whole-value collection exports without flattening identity", () => {
    const compiled = compile([
      "nui 1",
      "module M() {",
      "  const labels: string[] = [\"a\"]",
      "  export { labels: labels }",
      "}",
      "instance use = M()",
      "const bad: number[] = use.labels"
    ].join("\n"), true);
    expect(compiled.diagnostics).toContainEqual(expect.objectContaining({
      code: "array-assignability-mismatch",
      exactSpanOnly: true
    }));
  });
  it("preserves order/duplicates and lifts line[] to path[] aliases", () => {
    const { parsed, namespace, analysis } = analyze([
      "nui 1",
      "line L = segment(start: A, end: B)",
      "curve C = bezier(start: A, end: B, startAngle: 0, startLength: 30, endAngle: 0, endLength: 30)",
      "const straight: line[] = [L, L]",
      "const paths: path[] = [L, C, L]",
      "const alias: path[] = straight"
    ].join("\n"));

    expect(parsed.diagnostics).toEqual([]);
    expect(namespace.diagnostics).toEqual([]);
    const straight = analysis.values.find((value) => value.name === "straight")!;
    expect(straight.value?.kind).toBe("literal");
    if (straight.value?.kind === "literal") {
      expect(straight.value.members.map((member) => member.target.kind === "geometry" ? member.target.statementId : member.target.kind))
        .toEqual(["statement:1", "statement:1"]);
    }
    expect(analysis.values.find((value) => value.name === "alias")?.value).toMatchObject({
      kind: "alias",
      targetValueId: "statement:3",
      type: { kind: "geometryArray", elementType: "path" }
    });
  });

  it("resolves module array parameters as read-only local aliases and coalescing", () => {
    const { namespace, analysis } = analyze([
      "nui 1",
      "module M(edges: line[], anchors: point[]?) {",
      "  const paths: path[] = edges",
      "  const points: point[] = anchors ?? []",
      "}"
    ].join("\n"));

    expect(namespace.diagnostics).toEqual([]);
    expect(analysis.moduleParameters.map((parameter) => [parameter.name, parameter.type.elementType, parameter.optional])).toEqual([
      ["edges", "line", false],
      ["anchors", "point", true]
    ]);
    expect(analysis.values.find((value) => value.name === "paths")?.value).toMatchObject({
      kind: "alias",
      targetValueId: "statement:1:parameter:0",
      type: { elementType: "path" }
    });
    expect(analysis.values.find((value) => value.name === "points")?.value).toMatchObject({
      kind: "coalesce",
      type: { elementType: "point" }
    });
  });

  it("reports strict member mismatches, forward array aliases, and Module defaults", () => {
    const { namespace } = analyze([
      "nui 1",
      "curve C = bezier(start: A, end: B, startAngle: 0, startLength: 30, endAngle: 0, endLength: 30)",
      "const badLine: line[] = [C]",
      "const forward: path[] = later",
      "const later: path[] = []",
      "module M(paths: path[] = []) {",
      "}"
    ].join("\n"));

    expect(namespace.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "geometry-array-member-type-mismatch", exactSpanOnly: true }),
      expect.objectContaining({ code: "geometry-array-reference-not-array", exactSpanOnly: true }),
      expect.objectContaining({ code: "geometry-array-parameter-default", exactSpanOnly: true })
    ]));
  });

  it("uses the existing coordinate-point and derived-point reference forms in point[] literals", () => {
    const ok = analyze([
      "nui 1",
      "line L = segment(start: (0, 0), end: (10, 0))",
      "const points: point[] = [(1, 2), L.start, L.end]"
    ].join("\n"));
    expect(ok.namespace.diagnostics).toEqual([]);
    const value = ok.analysis.values.find((candidate) => candidate.name === "points")?.value;
    expect(value?.kind).toBe("literal");
    if (value?.kind === "literal") {
      expect(value.members.map((member) => member.target.kind === "geometry" ? member.target.pointKey ?? member.target.kind : member.target.kind))
        .toEqual(["coordinate", "start", "end"]);
    }

    const badCoordinate = analyze("nui 1\nconst paths: path[] = [(1, 2)]");
    expect(badCoordinate.namespace.diagnostics).toContainEqual(expect.objectContaining({ code: "geometry-array-member-type-mismatch" }));

    const badDerived = analyze([
      "nui 1",
      "line L = segment(start: (0, 0), end: (10, 0))",
      "const paths: path[] = [L.start]"
    ].join("\n"));
    expect(badDerived.namespace.diagnostics).toContainEqual(expect.objectContaining({ code: "geometry-array-member-type-mismatch" }));
  });

  it("preserves geometry collection value-for source facts in diagnostic presentation", () => {
    const invalid = analyze([
      "nui 1",
      "const scalar: number = 1",
      "const bad: point[] = for item in scalar { item }"
    ].join("\n"));
    expect(invalid.namespace.diagnostics).toContainEqual(expect.objectContaining({
      code: "geometry-array-value-for-source-invalid",
      presentation: {
        key: "diagnostic.geometry-array-value-for-source-invalid",
        parameters: { source: "scalar" }
      }
    }));

    const forward = analyze([
      "nui 1",
      "const bad: point[] = for item in later { item }"
    ].join("\n"));
    expect(forward.namespace.diagnostics).toContainEqual(expect.objectContaining({
      code: "geometry-array-value-for-source-invalid"
    }));

    const controlledForward = analyzeWithControlledLookup([
      "nui 1",
      "const bad: point[] = for item in later { item }",
      "const later: point[] = []"
    ].join("\n"), ["later"]);
    expect(controlledForward.diagnostics).toContainEqual(expect.objectContaining({
      code: "geometry-array-value-for-source-forward",
      presentation: {
        key: "diagnostic.geometry-array-value-for-source-forward",
        parameters: { source: "later" }
      }
    }));
  });

  it("keeps pure geometry collection members as value occurrences", () => {
    const result = analyze([
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "const origin: point = A",
      "const points: point[] = [origin]"
    ].join("\n"));
    expect(result.namespace.diagnostics).toEqual([]);
    const value = result.analysis.values.find((candidate) => candidate.name === "points")?.value;
    expect(value?.kind).toBe("literal");
    if (value?.kind === "literal") expect(value.members[0]?.target.kind).toBe("geometryValue");
  });

  it("resolves geometry and nominal-record collection indexes as typed references", () => {
    const compiled = compile([
      "nui 1",
      "record Pair(x: number)",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 10, y: 0)",
      "line AB = segment(start: A, end: B)",
      "const points: point[] = [A, B]",
      "const lines: line[] = [AB, AB]",
      "const pair: Pair = Pair(x: 1)",
      "const pairs: Pair[] = [pair, pair]",
      "line Selected = segment(start: points[0], end: points[1])",
      "const selectedPair: Pair = pairs[0]"
    ].join("\n"));
    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
  });
});
