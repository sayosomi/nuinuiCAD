import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import type { CompiledNumericBinding } from "@nuinuicad/nui-language";
import loweringSeal from "../../test/fixtures/issue-1474/continuation-2/R4-seal.json";
import { compileCanonicalText, regenerateCanonicalFromModel, type LastGoodDslDocument } from "@nuinuicad/nui-language/document";
import {
  emptyDocument,
  compileDslDocument,
  parseDslSnapshot,
  propertyBindingOccurrenceKey,
  recordFieldCollectionValueIdFor,
  recordValueCollectionIdFor
} from "@nuinuicad/nui-language";
import { buildNumericBindingRuntimeEntries } from "./numericBindingRuntime";
import { evaluateElements, type EvaluateElementsOptions } from "./evaluate";
import { buildEvaluationOptions } from "./productionEvaluationContext";

const compile = (source: string, authored?: true): LastGoodDslDocument => {
  const result = compileCanonicalText(regenerateCanonicalFromModel(emptyDocument(), 1, authored), source);
  if (result.status === "fatal") throw new Error(JSON.stringify(result.diagnostics));
  return result.doc;
};

const optionsFor = (compiled: LastGoodDslDocument): EvaluateElementsOptions => ({
  scalarProgram: compiled.scalarProgram,
  bindingVersions: compiled.bindingVersions,
  statementInfoByElementId: compiled.statementMap.byElementId,
  statementIdByStatementIndex: compiled.statementMap.statementIdByStatementIndex,
  numericBindingEntries: buildNumericBindingRuntimeEntries({
    numericBindings: compiled.numericBindings ?? new Map(),
    elementIdByStatementIndex: compiled.statementMap.elementIdByStatementIndex,
    materializedNumericBindings: compiled.materializedNumericBindings
  }, compiled.document.elements)
});

const point = (compiled: LastGoodDslDocument, name: string) => {
  const element = compiled.document.elements.find((candidate) => candidate.name === name);
  if (!element) throw new Error(`missing ${name}`);
  return element;
};

const compileWithStatementIds = (source: string, prefix: string, authored?: true): LastGoodDslDocument => {
  const parsed = parseDslSnapshot({ normalizedSource: source, sourceRevision: 0 }, authored);
  return compileDslDocument(source, {
    preparsed: parsed,
    stagedRootScalarReferenceRoles: authored,
    assignedStatementIds: new Map(parsed.statements.map((_, index) => [index, `${prefix}:${index}`] as const))
  }) as LastGoodDslDocument;
};

describe("general numeric typed binding runtime", () => {
  it.each([
    ["same name", "5", "2", "0", "value", "value", "", 7],
    ["renamed inner", "5", "2", "0", "innerValue", "innerValue", "", 7],
    ["inner none", "5", "none", "0", "value", "value", "", 5],
    ["outer none and lazy arm", "none", "2", "0", "value", "value / 0", "", 0],
    ["inner none reads outer", "5", "none", "value", "value", "value / 0", "", 10],
    ["root after match", "5", "2", "0", "value", "value", " + value", 106]
  ] as const)("#2237 evaluates %s on the ordinary compiler and TypeScript path", (
    _name, outer, inner, innerNone, innerBinder, innerArm, tail, y
  ) => {
    const expression = `match outer { none => 0 some value => (match inner { none => ${innerNone} some ${innerBinder} => ${innerArm} }) + value }`;
    const declaration = `const result: number = ${tail ? `(${expression})${tail}` : expression}`;
    const compiled = compile([
      "nui 1",
      "const value: number = 99",
      `const outer: number? = ${outer}`,
      `const inner: number? = ${inner}`,
      declaration,
      "point Probe = coordinate(x: ::value, y: result)"
    ].join("\n"));
    expect(compiled.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
    if (tail) {
      const catalog = compiled.bindingAnalysis!.catalog;
      const root = catalog.bindings.find(({ name }) => name === "value")!;
      expect(root).toBeDefined();
      const programEntry = compiled.scalarProgram?.statements.find(
        ({ bindingId }) => catalog.bindingsById.get(bindingId)?.name === "result"
      );
      const binderId = (match: string) => {
        const start = declaration.indexOf(`match ${match}`);
        const some = declaration.indexOf("some value =>", start);
        return `optional-match-binder:${start}:${some}:${some + 5}`;
      };
      const outerId = binderId("outer");
      const innerId = binderId("inner");
      expect(new Set([root.id, outerId, innerId]).size).toBe(3);
      const reference = (bindingId: string, start: number) => ({
        kind: "reference", bindingId, span: { start, end: start + "value".length }
      });
      expect(programEntry?.declaration.initializer).toMatchObject({
        kind: "binary", right: reference(root.id, declaration.lastIndexOf("value")),
        left: { kind: "group", expression: { kind: "valueMatch", arms: [
          { label: "none" },
          { label: "some", binderId: outerId, expression: {
            right: reference(outerId, declaration.indexOf(") + value") + 4),
            left: { kind: "group", expression: { kind: "valueMatch", arms: [
              { label: "none" },
              { label: "some", binderId: innerId, expression: reference(innerId, declaration.indexOf("=> value })") + 3) }
            ] } }
          } }
        ] } }
      });
    }
    const result = evaluateElements(compiled.document.elements, optionsFor(compiled));
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.get(point(compiled, "Probe").id)).toMatchObject({ kind: "point", x: 99, y });
  });

  it("enumerates compiler numeric bindings once instead of once per geometry element", () => {
    const source = readFileSync("test/fixtures/issue-1474/continuation-2/R4-canonical.nui", "utf8");
    expect(createHash("sha256").update(source).digest("hex")).toBe(loweringSeal.canonicalSourceSha256);
    // Project only the known endpoint roles in the verified sealed source.
    const authored = source.replace(/\b(Left|Right)(\d+)\.(start|end)Point\.([xy])\b/g, "$1$2#$3#$4");
    const compiled = compile(authored, true);
    class ObservedBindings extends Map<string, CompiledNumericBinding> {
      visits = 0;
      override *[Symbol.iterator](): MapIterator<[string, CompiledNumericBinding]> {
        for (const entry of super[Symbol.iterator]()) { this.visits++; yield entry; }
      }
    }
    const bindings = new ObservedBindings(compiled.numericBindings);
    const entries = buildNumericBindingRuntimeEntries({ numericBindings: bindings,
      elementIdByStatementIndex: compiled.statementMap.elementIdByStatementIndex }, compiled.document.elements);
    expect(entries).toHaveLength(loweringSeal.numericBindings);
    console.log(`#1474 R4 binding visits=${bindings.visits} for ${bindings.size} bindings / ${compiled.document.elements.length} elements`);
    expect(bindings.visits).toBeLessThanOrEqual(loweringSeal.expectedMaximumBindingVisits);
  });

  it("keeps statement-map order, per-statement binding order, materialized tails and strict key integrity", () => {
    const compiled = compile("nui 1\nconst n: number = 7\npoint A = coordinate(x: n, y: n + 1)\npoint B = coordinate(x: n + 2, y: 0)");
    const occurrences = [...compiled.numericBindings!];
    const shuffled = new Map([...occurrences].reverse());
    const [validKey, binding] = occurrences[0];
    shuffled.set(validKey.replace(":", ":wrong-"), binding);
    shuffled.set(`0${validKey}`, binding);
    const statements = new Map([...compiled.statementMap.elementIdByStatementIndex].reverse());
    const a = point(compiled, "A"), b = point(compiled, "B");
    const entries = buildNumericBindingRuntimeEntries({ numericBindings: shuffled, elementIdByStatementIndex: statements,
      materializedNumericBindings: [{ elementId: a.id, binding }] }, compiled.document.elements);
    expect(entries.map(e => [e.elementId, e.parameterKey])).toEqual([[b.id, "x"], [a.id, "y"], [a.id, "x"], [a.id, binding.parameterKey]]);
  });

  it.each([
    ["R(x: 7)", 7],
    ["none", 11]
  ] as const)("materializes a root optional record member initialized with %s in numeric geometry input", (initializer, expected) => {
    const compiled = compile([
      "nui 1",
      "record R(x: number)",
      `const value: R? = ${initializer}`,
      "point P = coordinate(x: value?.x ?? 11, y: 0)"
    ].join("\n"));
    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);

    const pointElement = point(compiled, "P");
    const numeric = (compiled.materializedNumericBindings ?? []).find((entry) =>
      entry.elementId === pointElement.id && entry.binding.parameterKey === "x"
    )?.binding;
    expect(numeric?.typedExpression).toMatchObject({
      kind: "binary",
      left: { kind: "optionalMember", target: { kind: "recordField" } }
    });
    if (numeric?.typedExpression?.kind !== "binary" || numeric.typedExpression.left.kind !== "optionalMember") {
      throw new Error("expected a materialized typed optional-member expression");
    }
    const target = numeric.typedExpression.left.target;
    expect(target?.kind).toBe("recordField");
    if (initializer !== "none") {
      const recordValue = compiled.moduleSemanticAnalysis!.rootRecordValuesByStatementId.values().next().value;
      if (!recordValue || target?.kind !== "recordField") throw new Error("expected a compiler-resolved root record-field target");
      expect(target.collectionValueId).toBe(recordFieldCollectionValueIdFor(
        recordValueCollectionIdFor([], recordValue.value.statementId),
        target.field
      ));
      const fieldDefinition = compiled.sourceLexicalNamespace!.recordSemanticAnalysis!.definitionsByStatementId
        .get(target.field.recordStatementId)?.fields.find((field) => field.fieldIndex === target.field.fieldIndex);
      expect(fieldDefinition?.identity).toMatchObject({
        recordStatementId: target.field.recordStatementId,
        fieldIndex: target.field.fieldIndex
      });
      expect(target.targetSourceOrder).toBeGreaterThanOrEqual(0);
    }

    const result = evaluateElements(compiled.document.elements, optionsFor(compiled));
    expect(result.errors).toEqual([]);
    expect((result.computedGeometry.get(pointElement.id) as { x: number }).x).toBe(expected);
  });

  it.each([
    ["2 ^ 3", 8],
    ["5 % 3", 2],
    ["2 ^ 3 ^ 2", 512],
    ["-2 ^ 2", -4],
    ["2 ^ -2", 0.25]
  ])("keeps ref-free typed arithmetic in the runtime for %s", (expression, expected) => {
    const compiled = compile(["nui 1", `point P = coordinate(x: ${expression}, y: 0)`].join("\n"));
    const binding = [...(compiled.numericBindings?.values() ?? [])].find((candidate) => candidate.parameterKey === "x");
    expect(binding?.typedExpression).toBeDefined();
    const result = evaluateElements(compiled.document.elements, optionsFor(compiled));
    expect(result.errors).toEqual([]);
    expect((result.computedGeometry.get(point(compiled, "P").id) as { x: number }).x).toBe(expected);
  });

  it("retains ordered direct failures from independent typed numeric inputs", () => {
    const compiled = compile([
      "nui 1",
      "const Pad: number = 9",
      "point A = coordinate(x: 1 / 0, y: sqrt(-1))"
    ].join("\n"));
    const pointElement = point(compiled, "A");
    const pointBindings = [...(compiled.numericBindings?.values() ?? [])]
      .filter((binding) => binding.parameterKey === "x" || binding.parameterKey === "y");
    expect(pointBindings.map((binding) => binding.parameterKey)).toEqual(["x", "y"]);
    expect(pointBindings.every((binding) => binding.typedExpression !== undefined)).toBe(true);

    const result = evaluateElements(compiled.document.elements, optionsFor(compiled));
    expect(result.computedGeometry.has(pointElement.id)).toBe(false);
    expect(result.errors.map(({ elementName, missingDependencyId }) => ({ elementName, missingDependencyId })))
      .toEqual([
        { elementName: "A", missingDependencyId: "1 / 0" },
        { elementName: "A", missingDependencyId: "sqrt(-1)" }
      ]);
  });

  it("keeps remainder by zero on the typed runtime failure path", () => {
    const compiled = compile(["nui 1", "point P = coordinate(x: 5 % 0, y: 0)"].join("\n"));
    const binding = [...(compiled.numericBindings?.values() ?? [])].find((candidate) => candidate.parameterKey === "x");
    expect(binding?.typedExpression).toBeDefined();
    const result = evaluateElements(compiled.document.elements, optionsFor(compiled));
    expect(result.errors).toEqual([expect.objectContaining({ elementId: point(compiled, "P").id })]);
  });

  it("evaluates a BindingId-compiled typed number in coordinate x", () => {
    const compiled = compile(["nui 1", "const length: number = 12.3456", "point B = coordinate(x: length, y: 0)"].join("\n"));
    const result = evaluateElements(compiled.document.elements, optionsFor(compiled));
    const geometry = result.computedGeometry.get(point(compiled, "B").id) as { x: number };
    expect(result.errors).toEqual([]);
    expect(geometry.x).toBe(12.3456);
  });

  it("uses canonical iteration bindings for numeric collection members while keeping generated ordinals", () => {
    const compiled = compile([
      "nui 1",
      "const negative: number = -3",
      "const xs: number[] = [2, 7, negative]",
      "for x in xs {",
      "  point Mark = coordinate(x: x, y: 0)",
      "}"
    ].join("\n"));
    const iterationBinding = compiled.bindingAnalysis?.catalog.bindings.find((binding) =>
      binding.kind === "iteration" && binding.name === "x"
    );
    const numericBinding = [...(compiled.numericBindings?.values() ?? [])].find((binding) =>
      binding.parameterKey === "x"
    );
    expect(iterationBinding?.declaredType).toEqual({ kind: "number" });
    expect(numericBinding?.typedExpression).toBeDefined();
    expect(numericBinding?.references.map((reference) => reference.bindingId)).toEqual([iterationBinding?.id]);

    const pointTemplate = point(compiled, "Mark");
    const runtimeEntries = buildNumericBindingRuntimeEntries({
      numericBindings: compiled.numericBindings ?? new Map(),
      elementIdByStatementIndex: compiled.statementMap.elementIdByStatementIndex
    }, compiled.document.elements);
    expect(runtimeEntries.find((entry) => entry.elementId === pointTemplate.id && entry.parameterKey === "x")?.references[0]?.bindingId)
      .toBe(iterationBinding?.id);

    const result = evaluateElements(compiled.document.elements, optionsFor(compiled));
    const rows = (result.forGroupGeneratedRows ?? []).filter((row) => row.elementName.includes("Mark"));
    expect(result.errors).toEqual([]);
    expect(rows.map((row) => row.iterationIndex)).toEqual([0, 1, 2]);
    expect(rows.map((row) => row.variableValue)).toEqual([0, 1, 2]);
    expect(rows.map((row) => row.occurrencePath.map((step) => step.iterationIndex))).toEqual([[0], [1], [2]]);
    expect(rows.map((row) => {
      const geometry = result.computedGeometry.get(row.generatedElementId);
      if (geometry?.kind !== "point") throw new Error("expected generated point geometry");
      return geometry.x;
    })).toEqual([2, 7, -3]);
    expect(rows.map((row) => row.generatedElementId.endsWith(`:${row.iterationIndex}`))).toEqual([true, true, true]);
  });

  it("rejects non-number iteration references and obsolete iteration sigils", () => {
    const compileAttempt = (source: string) => compileCanonicalText(
      regenerateCanonicalFromModel(emptyDocument(), 1),
      source
    );
    const nonNumber = compileAttempt([
      "nui 1",
      'const xs: string[] = ["two"]',
      "for x in xs {",
      "  point Mark = coordinate(x: x, y: 0)",
      "}"
    ].join("\n"));
    expect(nonNumber.status).toBe("fatal");
    expect(nonNumber.diagnostics.some((diagnostic) => diagnostic.code === "numeric-binding-type-mismatch")).toBe(true);

    const legacy = compileAttempt([
      "nui 1",
      "const xs: number[] = [2]",
      "for x in xs {",
      "  point Mark = coordinate(x: @x, y: 0)",
      "}"
    ].join("\n"));
    expect(legacy.status).toBe("fatal");
    expect(legacy.diagnostics.some((diagnostic) => diagnostic.code === "invalid-choice-literal")).toBe(true);
  });

  it("keeps arithmetic typed-number construction arguments numeric", () => {
    const compiled = compile([
      "nui 1",
      "const offset: number = 3",
      "point B = coordinate(x: offset + 2, y: 0)"
    ].join("\n"));
    const result = evaluateElements(compiled.document.elements, optionsFor(compiled));
    const geometry = result.computedGeometry.get(point(compiled, "B").id) as { x: number };
    expect(result.errors).toEqual([]);
    expect(geometry.x).toBe(5);
  });

  it("keeps numeric collection indexing and length available through the typed materialization boundary", () => {
    const compiled = compile([
      "nui 1",
      "const values: number[] = [3, 8]",
      "const item: number = values[1]",
      "const count: number = values.length",
      "point Combined = coordinate(x: item + count, y: 0)"
    ].join("\n"));
    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    const result = evaluateElements(compiled.document.elements, optionsFor(compiled));
    expect(result.errors).toEqual([]);
    expect((result.computedGeometry.get(point(compiled, "Combined").id) as { x: number }).x).toBe(10);
  });

  it("preserves optional scalar collection-index types, values, aliases, widening, and length", () => {
    const compiled = compile([
      "nui 1",
      "const values: number?[] = [7]",
      "const selected: number? = values[0]",
      "const noneValues: number?[] = [none]",
      "const selectedNone: number? = noneValues[0]",
      "const mixed: number?[] = [2, none, 5]",
      "const first: number? = mixed[0]",
      "const middle: number? = mixed[1]",
      "const last: number? = mixed[2]",
      "const alias: number?[] = mixed",
      "const aliasFirst: number? = alias[0]",
      "const aliasNone: number? = alias[1]",
      "const requiredValues: number[] = [3, 8]",
      "const required: number = requiredValues[1]",
      "const widened: number? = requiredValues[0]",
      "const count: number = values.length"
    ].join("\n"));
    const errors = compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error");
    expect(errors).toEqual([]);

    const initializerFor = (name: string) => {
      const statement = compiled.scalarProgram?.statements.find((candidate) =>
        compiled.bindingAnalysis?.catalog.bindingsById.get(candidate.bindingId)?.name === name
      );
      return statement?.declaration.initializer;
    };
    const optionalNumber = { kind: "optional", valueType: { kind: "number" } } as const;
    expect(initializerFor("selected")).toMatchObject({ kind: "collectionIndex", type: optionalNumber });
    expect(initializerFor("required")).toMatchObject({ kind: "collectionIndex", type: { kind: "number" } });
    expect(initializerFor("widened")).toMatchObject({ kind: "collectionIndex", type: { kind: "number" } });

    const result = evaluateElements(compiled.document.elements, optionsFor(compiled));
    expect(result.errors).toEqual([]);
    const evaluationFor = (name: string) => {
      const binding = compiled.bindingAnalysis?.catalog.bindings.find((candidate) => candidate.name === name);
      return binding ? result.computedScalarBindings?.get(binding.id) : undefined;
    };
    expect(evaluationFor("selected")).toEqual({
      status: "ok", type: optionalNumber, value: { kind: "number", value: 7 }
    });
    expect(evaluationFor("selectedNone")).toEqual({
      status: "ok", type: optionalNumber, value: { kind: "none" }
    });
    expect(evaluationFor("first")).toEqual({ status: "ok", type: optionalNumber, value: { kind: "number", value: 2 } });
    expect(evaluationFor("middle")).toEqual({ status: "ok", type: optionalNumber, value: { kind: "none" } });
    expect(evaluationFor("last")).toEqual({ status: "ok", type: optionalNumber, value: { kind: "number", value: 5 } });
    expect(evaluationFor("aliasFirst")).toEqual({ status: "ok", type: optionalNumber, value: { kind: "number", value: 2 } });
    expect(evaluationFor("aliasNone")).toEqual({ status: "ok", type: optionalNumber, value: { kind: "none" } });
    expect(evaluationFor("required")).toEqual({ status: "ok", type: { kind: "number" }, value: { kind: "number", value: 8 } });
    expect(evaluationFor("widened")).toEqual({ status: "ok", type: optionalNumber, value: { kind: "number", value: 3 } });
    expect(evaluationFor("count")).toEqual({ status: "ok", type: { kind: "number" }, value: { kind: "number", value: 1 } });
  });

  it.each([
    ["required number", "const invalid: number = values[0]"],
    ["incompatible optional string", "const invalid: string? = values[0]"]
  ])("keeps optional collection indexing invalid for a %s target", (_label, declaration) => {
    const result = compileCanonicalText(
      regenerateCanonicalFromModel(emptyDocument(), 1),
      ["nui 1", "const values: number?[] = [7]", declaration].join("\n")
    );
    expect(result.status).toBe("fatal");
    const codes = result.diagnostics.filter((diagnostic) => diagnostic.severity === "error").map((diagnostic) => diagnostic.code);
    expect(codes).toContain("scalar-type-mismatch");
    expect(codes).not.toContain("scalar-namespace-type-mismatch");
  });

  it("uses an immutable binding at each geometry statement", () => {
    const compiled = compile([
      "nui 1",
      "const length: number = 2",
      "point Before = coordinate(x: length, y: 0)",
      "const afterLength: number = 9",
      "point After = coordinate(x: afterLength, y: 0)"
    ].join("\n"));
    const result = evaluateElements(compiled.document.elements, optionsFor(compiled));
    expect((result.computedGeometry.get(point(compiled, "Before").id) as { x: number }).x).toBe(2);
    expect((result.computedGeometry.get(point(compiled, "After").id) as { x: number }).x).toBe(9);
  });

  it("materializes direct immutable point properties through the typed numeric path", () => {
    const compiled = compile([
      "nui 1",
      "const P: point = coordinate(x: 11, y: 23)",
      "point Direct = coordinate(x: P#x, y: P#y)",
      "const X: number = P#x",
      "const Y: number = P#y",
      "point Lifted = coordinate(x: X, y: Y)"
    ].join("\n"), true);
    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);

    const direct = point(compiled, "Direct");
    const directIndex = compiled.statements.findIndex((statement) => statement.kind === "element" && statement.name === "Direct");
    for (const property of ["x", "y"] as const) {
      const binding = compiled.numericBindings?.get(propertyBindingOccurrenceKey(directIndex, property));
      expect(binding?.references).toEqual([]);
      expect(binding?.typedExpression).toMatchObject({ kind: "geometryProperty", property });
      const runtimeEntry = buildNumericBindingRuntimeEntries({
        numericBindings: compiled.numericBindings ?? new Map(),
        elementIdByStatementIndex: compiled.statementMap.elementIdByStatementIndex,
        materializedNumericBindings: compiled.materializedNumericBindings
      }, compiled.document.elements).find((entry) => entry.elementId === direct.id && entry.parameterKey === property);
      expect(runtimeEntry?.typedExpression).toEqual(binding?.typedExpression);
    }

    const result = evaluateElements(compiled.document.elements, {
      ...optionsFor(compiled),
      typedDependencyGraph: compiled.typedDependencyGraph,
      evaluationOrder: compiled.typedDependencyGraph?.evaluationOrder,
      geometryValueProgram: compiled.geometryValueProgram
    });
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.get(direct.id)).toMatchObject({ kind: "point", x: 11, y: 23 });
    expect(result.computedGeometry.get(point(compiled, "Lifted").id)).toMatchObject({ kind: "point", x: 11, y: 23 });
  });

  it("resolves a caller-qualified exported line length in a direct numeric construction field", () => {
    const compiled = compileWithStatementIds([
      "nui 1",
      "module M() {",
      "  export line B = segment(start: (0, 0), end: (9, 12))",
      "}",
      "instance I = M()",
      "point P = coordinate(x: I.B#length, y: 0)"
    ].join("\n"), "say451-direct", true);
    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);

    const target = point(compiled, "P");
    const statementIndex = [...compiled.statementMap.elementIdByStatementIndex]
      .find(([, elementId]) => elementId === target.id)?.[0];
    if (statementIndex === undefined) throw new Error("missing caller point statement index");
    const binding = compiled.numericBindings?.get(propertyBindingOccurrenceKey(statementIndex, "x")) ??
      compiled.materializedNumericBindings?.find(entry => entry.elementId === target.id && entry.binding.parameterKey === "x")?.binding;
    const semantic = compiled.moduleSemanticAnalysis;
    const callerStatementId = compiled.statementMap.statementIdByStatementIndex?.get(statementIndex);
    const propertyTarget = callerStatementId
      ? semantic?.rootElementScalarExpressionsByStatementId.get(callerStatementId)
          ?.flatMap((site) => site.expression.geometryProperties)
          .find((property) => property.property === "length")?.target
      : undefined;
    if (propertyTarget?.kind !== "deferredModuleExportProperty") {
      throw new Error("expected the source semantic deferred Module export property");
    }
    const resolvedTarget = compiled.moduleGeometryRuntime?.resolvePropertyTarget(
      propertyTarget,
      [],
      new Map(compiled.document.elements.map((element) => [element.id, element] as const))
    );
    expect(resolvedTarget).toMatchObject({ kind: "runtime", property: "length", elementId: expect.any(String) });
    if (resolvedTarget?.kind !== "runtime") throw new Error("expected a canonical Module runtime element target");
    expect(binding?.typedExpression).toMatchObject({
      kind: "geometryProperty",
      property: "length",
      elementId: resolvedTarget.elementId
    });
    expect(compiled.document.elements.some((element) => element.id === resolvedTarget?.elementId)).toBe(true);
    expect(resolvedTarget?.elementId).not.toBe(compiled.moduleSemanticAnalysis?.instances.find((instance) => instance.name === "I")?.statementId);

    const result = evaluateElements(compiled.document.elements, buildEvaluationOptions({
      compiledDocument: compiled,
      evaluationLimitIndex: compiled.document.evaluationLimitIndex
    }));
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.get(target.id)).toMatchObject({ kind: "point", x: 15, y: 0 });

    const viaScalar = compileWithStatementIds([
      "nui 1",
      "module M() {",
      "  export line B = segment(start: (0, 0), end: (9, 12))",
      "}",
      "instance I = M()",
      "const n: number = I.B#length",
      "point P = coordinate(x: n, y: 0)"
    ].join("\n"), "say451-scalar", true);
    const scalarResult = evaluateElements(viaScalar.document.elements, buildEvaluationOptions({
      compiledDocument: viaScalar,
      evaluationLimitIndex: viaScalar.document.evaluationLimitIndex
    }));
    expect(scalarResult.errors).toEqual([]);
    expect(scalarResult.computedGeometry.get(point(viaScalar, "P").id)).toMatchObject({ kind: "point", x: 15, y: 0 });
  });

  it("keeps authored geometry measurements in the existing numeric evaluator (Task 51)", () => {
    const compiled = compile([
      "nui 1",
      "const offset: number = 2",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 3, y: 4)",
      "line AB = segment(start: A, end: B)",
      "point C = coordinate(x: offset + AB#length, y: 0)"
    ].join("\n"), true);
    const result = evaluateElements(compiled.document.elements, optionsFor(compiled));
    expect(result.errors).toEqual([]);
    expect((result.computedGeometry.get(point(compiled, "C").id) as { x: number }).x).toBe(7);
    const binding = [...(compiled.numericBindings?.values() ?? [])].find((candidate) => candidate.parameterKey === "x");
    expect(binding?.typedExpression).toBeDefined();
  });

  it.each([
    ["values#length", "const values: number[] = [2, 4]"],
    ["values?.length", "const values: number[] = [2, 4]"],
    ["values.length", "line values = segment(start: (0, 0), end: (3, 4))"]
  ])("does not admit %s as a collection length in a numeric range", (read, owner) => {
    const source = [
      "nui 1",
      owner,
      "group Piece {",
      `  for i in range(min: 0, max: ${read} - 1, step: 1, showGenerated: true) {`,
      "    point Mark = coordinate(x: i, y: 0)",
      "  }",
      "}"
    ].join("\n");
    const result = compileCanonicalText(regenerateCanonicalFromModel(emptyDocument(), 1, true), source);
    expect(result.status).toBe("fatal");
    const diagnostics = result.diagnostics.filter(diagnostic => diagnostic.severity === "error");
    expect(diagnostics).not.toHaveLength(0);
    expect(diagnostics.every(diagnostic => diagnostic.line === 4)).toBe(true);
  });

  describe("Rule R self-reference fall-through (review fix: no more `continue` on self-name)", () => {
    it("compiles A.length (no typed binding) to sigil-free self-referencing IR and fails at evaluation, not normalize", () => {
      const compiled = compile(["nui 1", "point A = coordinate(x: 0, y: A.length)"].join("\n"));
      const a = point(compiled, "A");
      const yValue = a.type === "freePoint" ? a.y : undefined;
      expect(yValue).toEqual({ kind: "expression", expression: `${a.id}.length` });

      const result = evaluateElements(compiled.document.elements, optionsFor(compiled));
      expect(result.errors).toEqual([
        expect.objectContaining({
          elementId: a.id,
          message: "A の数値式を評価できません。A.length はこのgeometry targetでは公開されていません。"
        })
      ]);
    });

  });
});
