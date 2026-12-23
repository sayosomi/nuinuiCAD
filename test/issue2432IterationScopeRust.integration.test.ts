import { compileFreshCanonicalText } from "@nuinuicad/nui-language/document";
import { isAbsolute } from "node:path";
import { describe, expect, inject, it } from "vitest";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { evaluationPayloadToResult } from "../src/geometry/evaluationPayload";
import { buildRustEvaluationInput } from "../src/geometry/rustEvaluationInput";
import { createRustStdioParityClient, fixtureFromSource, isRustEligibleFixture, optionsFor } from "./evaluationParitySupport";

const orderControl = ["for j in range(min: 0, max: 1, step: 1) carry ignored: number = 0 {",
  "  next ignored = ignored + 1", "}"];
const immutableRust = () => {
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable canonical Rust stdio");
  return createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
};

it.each([
  { condition: true, ordered: false }, { condition: false, ordered: false },
  { condition: true, ordered: true }, { condition: false, ordered: true }
])("#2432 standalone if($condition) preserves real conditional state (ordered=$ordered)", async ({ condition, ordered }) => {
  const fixture = fixtureFromSource(["nui 1", ...(ordered ? orderControl : []), `if (${condition}) {`,
    "  const value: number = 12", "  point P = coordinate(x: value, y: 0)", "}"].join("\r\n"), true);
  expect(fixture.compiled?.diagnostics).toEqual([]);
  expect(isRustEligibleFixture(fixture)).toBe(true);
  const options = optionsFor(fixture);
  const input = buildRustEvaluationInput(fixture.elements, options);
  expect(Boolean(options.bindingVersions?.requiresExecutionOrdering)).toBe(ordered);
  expect(Boolean(input.bindingVersions)).toBe(ordered);
  expect(Boolean(input.scalarProgram)).toBe(!ordered);
  const owner = fixture.elements.find(element => element.type === "conditionalGroup");
  const point = fixture.elements.find(element => element.name === "P");
  if (!owner || !point) throw new Error("missing actual branch or point");
  const rust = immutableRust();
  try {
    for (const payload of [evaluateElementsReferencePayload(fixture.elements, options), await rust.evaluateInput(input)]) {
      const evaluated = evaluationPayloadToResult(payload);
      expect(evaluated.errors).toEqual([]);
      expect(evaluated.conditionEvaluationTraces?.get(owner.id)?.finalEvaluation).toMatchObject({
        status: "ok", value: { kind: "boolean", value: condition }
      });
      if (condition) {
        expect(evaluated.computedGeometry.get(point.id)).toMatchObject({ kind: "point", x: 12, y: 0 });
      } else {
        expect(evaluated.computedGeometry.has(point.id)).toBe(false);
      }
      expect(evaluated.conditionInactiveElementIds?.has(point.id)).toBe(!condition);
      expect(evaluated.effectiveEnabledElementIds?.has(point.id)).toBe(condition);
    }
  } finally { await rust.dispose(); }
});

describe("#2483 exact geometry member reads from authored iteration scope", () => {
  const lanes = [
    { kind: "point", property: "x", declaration: "const entries: point[] = [(1, 2), (2, 4)]",
      decoy: "point item = coordinate(x: 99, y: 0)", setup: [] },
    { kind: "line", property: "length", declaration: "const entries: line[] = [A, B]",
      decoy: "line item = segment(start: (0, 0), end: (99, 0))",
      setup: ["line A = segment(start: (0, 0), end: (1, 0))", "line B = segment(start: (0, 0), end: (2, 0))"] },
    { kind: "path", property: "length", declaration: "const entries: path[] = [A, B]",
      decoy: "line item = segment(start: (0, 0), end: (99, 0))",
      setup: ["line A = segment(start: (0, 0), end: (1, 0))", "line B = segment(start: (0, 0), end: (2, 0))"] },
  ] as const;

  it.each(lanes.flatMap(lane => [false, true].flatMap(ordered => [false, true].map(local => ({ ...lane, ordered, local })))))(
    "$kind $property uses the actual element (ordered=$ordered, local=$local)", async ({ kind, property, declaration, decoy, setup, ordered, local }) => {
      const lines = [
        "nui 1", ...(ordered ? orderControl : []), ...setup, decoy, declaration,
        "for item in entries {",
        ...(local ? [`  const selected: number = item#${property} + 10`] : []),
        `  point Result = coordinate(x: ${local ? "selected" : `item#${property} + 10`}, y: 0)`, "}"
      ];
      const fixture = fixtureFromSource(lines.join("\n"), true);
      const opts = optionsFor(fixture);
      expect(fixture.compiled?.diagnostics).toEqual([]);
      expect(isRustEligibleFixture(fixture)).toBe(true);
      expect(Boolean(opts.bindingVersions?.requiresExecutionOrdering)).toBe(ordered);
      const loop = fixture.elements.find(x => x.type === "forGroup" && x.variableName === "item");
      const result = fixture.elements.find(x => x.name === "Result");
      if (loop?.type !== "forGroup" || !result) throw new Error("missing canonical iteration fixture");
      expect(loop.iterationElementValueType?.kind).toBe(kind);
      expect(opts.geometryCollectionNodesByValueId?.get(loop.iterationSourceValueId!)).toMatchObject({ kind: "leaf" });
      if (local) {
        const doc = fixture.compiled!.doc;
        const idx = lines.findIndex(line => line.includes("const selected"));
        const id = doc.statementMap!.statementIdByStatementIndex!.get(idx)!;
        expect(opts.bindingVersions?.versionsById.get(id)?.initializer).toMatchObject({
          kind: "binary", left: { kind: "geometryProperty", geometryValueBinderId: `binding:iteration:${loop.id}`,
            property, type: { kind: "number" } }
        });
      }
      const rust = immutableRust();
      try {
        const input = buildRustEvaluationInput(fixture.elements, opts);
        for (const payload of [evaluateElementsReferencePayload(fixture.elements, opts), await rust.evaluateInput(input)]) {
          const evaluated = evaluationPayloadToResult(payload);
          expect(evaluated.errors).toEqual([]);
          const rows = evaluated.forGroupGeneratedRows?.filter(row => row.templateElementId === result.id) ?? [];
          expect(rows.map(row => [row.iterationIndex, evaluated.computedGeometry.get(row.generatedElementId)])).toEqual([
            [0, expect.objectContaining({ kind: "point", x: 11, y: 0 })],
            [1, expect.objectContaining({ kind: "point", x: 12, y: 0 })]
          ]);
        }
      } finally { await rust.dispose(); }
    }
  );

  it.each([false, true])("preserves invalid Point length rejection (local=%s)", local => {
    const compiled = compileFreshCanonicalText([
      "nui 1", lanes[0].declaration, "for item in entries {",
      ...(local ? ["  const selected: number = item#length + 10"] : []),
      `  point Result = coordinate(x: ${local ? "selected" : "item#length + 10"}, y: 0)`, "}"
    ].join("\n"));
    expect(compiled.status).toBe("fatal");
    expect(compiled.diagnostics).toContainEqual(expect.objectContaining({ severity: "error",
      code: local ? "geometry-property-invalid" : "numeric-binding-unresolved" }));
  });
});

describe("#2494 preserves the exact Path binder through root scalar re-lowering", () => {
  const paths = [
    "line A = segment(start: (0, 0), end: (1, 0))",
    "line B = segment(start: (0, 0), end: (2, 0))",
    "path First = from(source: A)", "path Second = from(source: B)",
    "const entries: path[] = [First, Second]"
  ];
  it.each([
    { lane: "direct consumer", binder: "item", local: false },
    { lane: "local const", binder: "item", local: true },
    { lane: "renamed local const binder", binder: "piece", local: true },
  ])("$lane reads actual concrete lengths instead of the same-name outer drawable", async ({ binder, local }) => {
    const expression = binder + "#length + 10";
    const lines = ["nui 1", ...paths,
      "line " + binder + " = segment(start: (0, 0), end: (99, 0))",
      "for " + binder + " in entries {",
      ...(local ? ["  const selected: number = " + expression] : []),
      "  point Result = coordinate(x: " + (local ? "selected" : expression) + ", y: 0)", "}"
    ];
    const fixture = fixtureFromSource(lines.join("\n"), true);
    const options = optionsFor(fixture);
    const input = buildRustEvaluationInput(fixture.elements, options);
    const owner = fixture.elements.find(element => element.type === "forGroup" && element.variableName === binder);
    const point = fixture.elements.find(element => element.name === "Result");
    expect(fixture.compiled?.diagnostics).toEqual([]);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    expect(options.bindingVersions?.requiresExecutionOrdering).toBe(true);
    expect(input.bindingVersions).toBeDefined();
    if (owner?.type !== "forGroup" || !point) throw new Error("missing canonical Path loop and result");
    expect(owner.iterationElementValueType?.kind).toBe("path");
    if (local) {
      const declarationLine = lines.findIndex(line => line.includes("const selected"));
      const declarationId = fixture.compiled?.doc.statementMap?.statementIdByStatementIndex?.get(declarationLine);
      if (!declarationId) throw new Error("missing exact local const declaration");
      expect(options.bindingVersions?.versionsById.get(declarationId)?.initializer).toMatchObject({
        kind: "binary", type: { kind: "number" },
        left: { kind: "geometryProperty", geometryValueBinderId: "binding:iteration:" + owner.id,
          property: "length", type: { kind: "number" } }
      });
    }
    const rust = immutableRust();
    try {
      for (const payload of [evaluateElementsReferencePayload(fixture.elements, options), await rust.evaluateInput(input)]) {
        const evaluated = evaluationPayloadToResult(payload);
        expect(evaluated.errors).toEqual([]);
        const rows = evaluated.forGroupGeneratedRows?.filter(row => row.templateElementId === point.id) ?? [];
        expect(rows.map(row => [row.occurrencePath.map(step => step.iterationIndex),
          evaluated.computedGeometry.get(row.generatedElementId)])).toEqual([
          [[0], expect.objectContaining({ kind: "point", x: 11, y: 0 })],
          [[1], expect.objectContaining({ kind: "point", x: 12, y: 0 })]
        ]);
      }
    } finally { await rust.dispose(); }
  });

  it("keeps an invalid property on the Path binder invalid", () => {
    const fixture = compileFreshCanonicalText(["nui 1", ...paths, "for item in entries {",
      "  const selected: number = item#width + 10", "  point Result = coordinate(x: selected, y: 0)", "}"
    ].join("\n"));
    expect(fixture.status).toBe("fatal");
    expect(fixture.diagnostics).toContainEqual(expect.objectContaining({
      severity: "error", code: "geometry-property-invalid"
    }));
  });

  it("keeps the existing per-instance Path binder in a local Module", async () => {
    const fixture = fixtureFromSource(["nui 1", "module Sketch() {",
      ...paths.map(line => "  " + line), "  for item in entries {",
      "    const selected: number = item#length + 10", "    point Result = coordinate(x: selected, y: 0)",
      "  }", "}", "instance One = Sketch()"
    ].join("\n"), true);
    const options = optionsFor(fixture);
    expect(fixture.compiled?.diagnostics).toEqual([]);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const rust = immutableRust();
    try {
      for (const payload of [evaluateElementsReferencePayload(fixture.elements, options),
        await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, options))]) {
        const evaluated = evaluationPayloadToResult(payload);
        expect(evaluated.errors).toEqual([]);
        const rows = evaluated.forGroupGeneratedRows?.filter(row => row.elementName.endsWith(" Result")) ?? [];
        expect(rows.map(row => [row.occurrencePath.map(step => step.iterationIndex),
          evaluated.computedGeometry.get(row.generatedElementId)])).toEqual([
          [[0], expect.objectContaining({ kind: "point", x: 11, y: 0 })],
          [[1], expect.objectContaining({ kind: "point", x: 12, y: 0 })]
        ]);
      }
    } finally { await rust.dispose(); }
  });
});

describe("#2432 exact ordinary iteration bindings through Group and if", () => {
  const loop = "for i in range(min: 0, max: 1, step: 1) {";
  const body = ["const local: number = i + 12", "point P = coordinate(x: local, y: 0)"];
  const indent = (lines: string[]) => lines.map(line => "  " + line);
  const group = (lines: string[]) => ["namespace Shape {", ...indent(lines), "}"];
  const branch = (condition: string, lines: string[]) => [`if (${condition}) {`, ...indent(lines), "}"];
  const withinLoop = (lines: string[]) => [loop, ...indent(lines), "}"];
  const cases = [
    { label: "direct body", source: withinLoop(body), xs: [12, 13], paths: [[0], [1]] },
    { label: "Group", source: withinLoop(group(body)), xs: [12, 13], paths: [[0], [1]] },
    { label: "if", source: withinLoop(branch("i == 0", body)), xs: [12], paths: [[0]], traces: [true, false] },
    { label: "Group then if", source: withinLoop(group(branch("i == 0", body))), xs: [12], paths: [[0]], traces: [true, false] },
    { label: "if then Group", source: withinLoop(branch("i == 0", group(body))), xs: [12], paths: [[0]], traces: [true, false] },
    { label: "inactive only", source: withinLoop(branch("false", body)), xs: [], paths: [], traces: [false, false] },
    { label: "equal locals stay per occurrence", source: withinLoop(group([
      "const local: number = 12", "point P = coordinate(x: local, y: 0)"
    ])), xs: [12, 12], paths: [[0], [1]] },
    { label: "local-to-local plus second drawable", source: withinLoop(group([
      "const helper: number = i + 10", "const local: number = helper + 2", "point P = coordinate(x: local, y: 0)",
      "point Q = coordinate(x: local + 5, y: 1)"
    ])), xs: [12, 13], paths: [[0], [1]], qs: [17, 18] },
    { label: "outer and inner independently", source: withinLoop([
      "for k in range(min: 0, max: 1, step: 1) {",
      ...indent(group(["const local: number = i * 10 + k", "point P = coordinate(x: local, y: 0)"])), "}"
    ]), xs: [0, 1, 10, 11], paths: [[0, 0], [0, 1], [1, 0], [1, 1]], binders: { local: "k" } },
    { label: "nested reads the exact outer local", source: withinLoop(group([
      "const helper: number = i * 10", "for k in range(min: 0, max: 1, step: 1) {",
      ...indent(group(["const local: number = helper + k", "point P = coordinate(x: local, y: 0)"])), "}"
    ])), xs: [0, 1, 10, 11], paths: [[0, 0], [0, 1], [1, 0], [1, 1]], binders: { local: "k", helper: "i" } },
    { label: "same-name root and local retain distinct bindings", source: [
      "const local: number = 99", ...withinLoop(group(body))
    ], xs: [12, 13], paths: [[0], [1]], rootShadow: 99 },
    { label: "empty collection", source: ["const empty: number[] = []", "for i in empty {", ...indent(group(body)), "}"],
      xs: [], paths: [] },
    { label: "number collection values differ from ordinals", source: [
      "const values: number[] = [7, 19]", "for n in values {",
      ...indent(group(["const local: number = n", "point P = coordinate(x: local, y: 0)"])), "}"
    ], xs: [7, 19], paths: [[0], [1]], binders: { local: "n" } },
    { label: "Boolean local in a coordinate value-if", source: [
      "const values: boolean[] = [false, true]", "for flag in values {",
      ...indent(group(["const local: boolean = flag", "point P = coordinate(x: if (local) { 8 } else { 3 }, y: 0)"])), "}"
    ], xs: [3, 8], paths: [[0], [1]], binders: { local: "flag" } },
    { label: "String local selects a branch without interpolation", source: [
      'const values: string[] = ["left", "right"]', "for label in values {",
      ...indent(group(["const local: string = label", ...branch('local == "right"', ["point P = coordinate(x: 9, y: 0)"])])), "}"
    ], xs: [9], paths: [[1]], traces: [false, true], binders: { local: "label" } }
  ];
  it.each(cases)("$label", async ({ source, xs, paths, traces, qs, binders, rootShadow }) => {
    const fixture = fixtureFromSource(["nui 1", ...source].join("\n"), true);
    const options = optionsFor(fixture);
    const input = buildRustEvaluationInput(fixture.elements, options);
    expect(fixture.compiled?.diagnostics).toEqual([]);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    expect(options.bindingVersions?.requiresExecutionOrdering).not.toBe(true);
    expect(input.bindingVersions).toBeUndefined();
    const template = fixture.elements.find(element => element.name === "P");
    const q = fixture.elements.find(element => element.name === "Q");
    if (!template) throw new Error("missing actual point template");
    const catalog = fixture.compiled!.doc.bindingAnalysis!.catalog;
    const actualLocals = catalog.bindings.filter(binding =>
      (binding.name === "local" || binding.name === "helper") && binding.effectiveScopeId !== catalog.scopeIndex.rootScopeId);
    const root = catalog.bindings.find(binding => binding.name === "local" &&
      binding.effectiveScopeId === catalog.scopeIndex.rootScopeId);
    expect(actualLocals.length).toBeGreaterThan(0);
    for (const local of actualLocals) {
      const ir = input.scalarProgram?.statements.find(statement => statement.bindingId === local.id);
      const binderName = binders?.[local.name as "local" | "helper"] ?? "i";
      const owner = fixture.elements.find(element => element.type === "forGroup" && element.variableName === binderName);
      if (!owner) throw new Error(`missing authored owner for ${local.name}`);
      expect(ir).toMatchObject({ scopeId: local.effectiveScopeId, iterationOwnerBindingId: `binding:iteration:${owner.id}` });
    }
    if (rootShadow !== undefined) {
      expect(root?.id).toBeTruthy();
      expect(actualLocals.every(local => local.id !== root?.id)).toBe(true);
      const ir = input.scalarProgram?.statements.find(statement => statement.bindingId === root?.id);
      expect(ir?.iterationOwnerBindingId).toBeUndefined();
    }
    const rust = immutableRust();
    try {
      for (const payload of [evaluateElementsReferencePayload(fixture.elements, options), await rust.evaluateInput(input)]) {
        const evaluated = evaluationPayloadToResult(payload);
        expect(evaluated.errors).toEqual([]);
        for (const local of actualLocals) expect(evaluated.computedScalarBindings?.has(local.id) ?? false).toBe(false);
        if (rootShadow !== undefined) expect(evaluated.computedScalarBindings?.get(root!.id)).toMatchObject({
          status: "ok", value: { kind: "number", value: rootShadow }
        });
        const materialized = (id: string) => (evaluated.forGroupGeneratedRows ?? []).filter(row => row.templateElementId === id)
          .flatMap(row => {
            const geometry = evaluated.computedGeometry.get(row.generatedElementId);
            return geometry?.kind === "point" ? [{ row, x: geometry.x, y: geometry.y }] : [];
          });
        const real = materialized(template.id);
        expect(real.map(x => [x.x, x.y])).toEqual(xs.map(x => [x, 0]));
        expect(real.map(({ row }) => row.occurrencePath.map(step => step.iterationIndex))).toEqual(paths);
        expect(new Set(real.map(({ row }) => row.generatedElementId)).size).toBe(xs.length);
        if (qs && q) expect(materialized(q.id).map(x => [x.x, x.y])).toEqual(qs.map(x => [x, 1]));
        if (traces) {
          const values = (payload.conditionEvaluationTraces ?? []).map(item => item.trace.finalEvaluation);
          expect(values).toEqual(traces.map(value => ({ status: "ok", type: { kind: "boolean" }, value: { kind: "boolean", value } })));
        }
      }
    } finally { await rust.dispose(); }
  });
});

it.each([false, true])("#2432 reports a selected failure only on its active occurrence (ordered=%s)", async ordered => {
  const fixture = fixtureFromSource(["nui 1", ...(ordered ? orderControl : []),
    "for i in range(min: 0, max: 2, step: 1) {", "  if (i != 1) {",
    "    const v: number = 1 / (i * (i - 1))", "    point P = coordinate(x: v, y: 0)", "  }", "}"
  ].join("\n"), true);
  expect(fixture.compiled?.diagnostics).toEqual([]);
  expect(isRustEligibleFixture(fixture)).toBe(true);
  const options = optionsFor(fixture);
  const input = buildRustEvaluationInput(fixture.elements, options);
  expect(Boolean(input.bindingVersions)).toBe(ordered);
  expect(Boolean(input.scalarProgram)).toBe(!ordered);
  const template = fixture.elements.find(element => element.name === "P");
  if (!template) throw new Error("missing actual point template");
  const rust = immutableRust();
  try {
    for (const payload of [evaluateElementsReferencePayload(fixture.elements, options), await rust.evaluateInput(input)]) {
      const result = evaluationPayloadToResult(payload);
      const rows = result.forGroupGeneratedRows?.filter(row => row.templateElementId === template.id) ?? [];
      expect(rows.map(row => row.occurrencePath.map(step => step.iterationIndex))).toEqual([[0], [1], [2]]);
      const [failed, inactive, successful] = rows.map(row => row.generatedElementId);
      if (!failed || !inactive || !successful) throw new Error("missing generated occurrence");
      expect(new Set([failed, inactive, successful]).size).toBe(3);
      expect(result.errors).toEqual([expect.objectContaining({
        elementId: failed, missingDependencyId: "v", message: expect.stringContaining("0での除算")
      })]);
      // Branch activity is independent of geometry success and of the enabled flag.
      expect([failed, inactive, successful].map(id => result.conditionInactiveElementIds?.has(id))).toEqual([false, true, false]);
      expect(result.effectiveEnabledElementIds?.has(failed)).toBe(true);
      expect(result.effectiveEnabledElementIds?.has(successful)).toBe(true);
      expect(result.computedGeometry.has(failed)).toBe(false);
      expect(result.computedGeometry.has(inactive)).toBe(false);
      expect(result.computedGeometry.get(successful)).toMatchObject({ kind: "point", x: 0.5, y: 0 });
      expect([...(result.conditionEvaluationTraces?.values() ?? [])].map(trace => trace.finalEvaluation)).toEqual(
        [true, false, true].map(value => ({ status: "ok", type: { kind: "boolean" }, value: { kind: "boolean", value } }))
      );
    }
  } finally { await rust.dispose(); }
});

describe("#2486 resolves an explicit generated index through its current loop frame", () => {
  const cases = [
    { index: "I", localValue: 0, expected: [10, 10], binding: "local" },
    { index: "G::I", localValue: 0, expected: [10, 10], binding: "local" },
    { index: "0", localValue: 0, expected: [10, 10], binding: "literal" },
    { index: "::RootZero", localValue: 0, expected: [10, 10], binding: "root" },
    { index: "I", localValue: -1, expected: [], binding: "local" },
    { index: "I", localValue: 0.5, expected: [], binding: "local" },
    { index: "I", localValue: 2, expected: [], binding: "local" }
  ] as const;

  it.each(cases)("uses $index with local I=$localValue", async ({ index, localValue, expected, binding }) => {
    const fixture = fixtureFromSource([
      "nui 1",
      "const I: number = 1",
      "const RootZero: number = 0",
      "for iteration in range(min: 0, max: 1, step: 1) {",
      "  namespace G {",
      "    line Mark = segment(start: (0, iteration), end: (10 + 10 * iteration, iteration))",
      `    const I: number = ${localValue}`,
      "    point FrameValue = coordinate(x: I, y: 1)",
      `    const Read: number = Mark[${index}]#length`,
      "    point Consumer = coordinate(x: Read, y: 0)",
      "  }",
      "}"
    ].join("\n"), true);
    expect(fixture.compiled?.diagnostics).toEqual([]);
    expect(isRustEligibleFixture(fixture)).toBe(true);

    const options = optionsFor(fixture);
    const input = buildRustEvaluationInput(fixture.elements, options);
    const catalog = fixture.compiled!.doc.bindingAnalysis!.catalog;
    const local = catalog.bindings.find(entry => entry.name === "I" && entry.effectiveScopeId !== catalog.scopeIndex.rootScopeId);
    const decoy = catalog.bindings.find(entry => entry.name === "I" && entry.effectiveScopeId === catalog.scopeIndex.rootScopeId);
    const root = catalog.bindings.find(entry => entry.name === "RootZero");
    const read = catalog.bindings.find(entry => entry.name === "Read");
    const loop = fixture.elements.find(element => element.type === "forGroup" && element.variableName === "iteration");
    const mark = fixture.elements.find(element => element.name === "Mark");
    const probe = fixture.elements.find(element => element.name === "FrameValue");
    const consumer = fixture.elements.find(element => element.name === "Consumer");
    if (!local || !decoy || !root || !read || !loop || !mark || !probe || !consumer) throw new Error("missing #2486 owner");
    expect(local.id).not.toBe(decoy.id);
    const wire = input.bindingVersions;
    expect(wire?.forGroupOwners).toContainEqual(expect.objectContaining({
      ownerStatementId: loop.id, iterationBindingId: `binding:iteration:${loop.id}`
    }));
    const frame = { scopeId: local.effectiveScopeId, control: {
      kind: "forGroup", ownerChain: [expect.objectContaining({ kind: "forGroup", ownerStatementId: loop.id })]
    } };
    expect(wire?.versions.find(entry => entry.bindingId === local.id)).toMatchObject({
      ...frame, initializer: localValue >= 0 ? { kind: "numberLiteral", value: localValue } : expect.any(Object)
    });
    const indexNode = binding === "literal" ? { kind: "numberLiteral", value: 0 }
      : { kind: "reference", bindingId: binding === "local" ? local.id : root.id };
    expect(wire?.versions.find(entry => entry.bindingId === read.id)).toMatchObject({
      ...frame, initializer: { kind: "geometryProperty", forGroupOccurrenceTemplateElementId: mark.id,
        forGroupOccurrenceIndex: indexNode, property: "length" }
    });

    const rust = immutableRust();
    try {
      const results = [
        ["TypeScript", evaluateElementsReferencePayload(fixture.elements, options)],
        ["Rust", await rust.evaluateInput(input)]
      ] as const;
      for (const [engine, payload] of results) {
        const result = evaluationPayloadToResult(payload);
        const rows = (id: string) => result.forGroupGeneratedRows?.filter(row => row.templateElementId === id) ?? [];
        const geometry = (id: string) => rows(id).map(row => result.computedGeometry.get(row.generatedElementId));
        expect(rows(mark.id).map(row => row.occurrencePath.map(step => step.iterationIndex)), engine).toEqual([[0], [1]]);
        expect(geometry(mark.id), engine).toMatchObject([
          { kind: "line", start: { x: 0, y: 0 }, end: { x: 10, y: 0 } },
          { kind: "line", start: { x: 0, y: 1 }, end: { x: 20, y: 1 } }
        ]);
        expect(geometry(probe.id), engine).toMatchObject([
          { kind: "point", x: localValue, y: 1 }, { kind: "point", x: localValue, y: 1 }
        ]);
        const consumerRows = rows(consumer.id);
        const outcomes = geometry(consumer.id);
        if (expected.length) {
          expect(result.errors, engine).toEqual([]);
          expect(consumerRows.map(row => row.occurrencePath.map(step => step.iterationIndex)), engine)
            .toEqual([[0], [1]]);
          expect(new Set(consumerRows.map(row => row.generatedElementId)).size, engine).toBe(2);
          expect(outcomes, engine).toMatchObject(expected.map(x => ({ kind: "point", x, y: 0 })));
        } else {
          expect(result.errors, engine).not.toEqual([]);
          expect(result.errors.every(error => error.elementName.endsWith("Consumer")), engine).toBe(true);
          expect(outcomes.every(outcome => outcome === undefined), engine).toBe(true);
        }
      }
    } finally { await rust.dispose(); }
  });
});

it("#2486 does not make a later occurrence available to an earlier loop-frame read", async () => {
  const fixture = fixtureFromSource([
    "nui 1",
    "for iteration in range(min: 0, max: 1, step: 1) {",
    "  namespace G {",
    "    line Mark = segment(start: (0, iteration), end: (10 + 10 * iteration, iteration))",
    "    const second: number = 1",
    "    if (iteration == 0) {",
    "      const Read: number = Mark[second]#length",
    "      point Early = coordinate(x: Read, y: 0)",
    "    }",
    "  }",
    "}"
  ].join("\n"), true);
  expect(fixture.compiled?.diagnostics).toEqual([]);
  expect(isRustEligibleFixture(fixture)).toBe(true);
  const options = optionsFor(fixture);
  const input = buildRustEvaluationInput(fixture.elements, options);
  const early = fixture.elements.find(element => element.name === "Early");
  if (!early) throw new Error("missing early consumer");
  const rust = immutableRust();
  try {
    for (const payload of [evaluateElementsReferencePayload(fixture.elements, options), await rust.evaluateInput(input)]) {
      const result = evaluationPayloadToResult(payload);
      const rows = result.forGroupGeneratedRows?.filter(row => row.templateElementId === early.id) ?? [];
      expect(rows.every(row => !result.computedGeometry.has(row.generatedElementId))).toBe(true);
      expect(result.errors).toHaveLength(1);
      expect(result.errors[0]?.elementName).toMatch(/Early$/u);
      expect(result.errors[0]?.message).not.toContain("binding");
    }
  } finally { await rust.dispose(); }
});

describe("#2482 numeric field projection of the exact literal root record binder", () => {
  const head = ["nui 1", "record Pair(x: number, label: string)",
    'const entries: Pair[] = [Pair(x: 1, label: "one"), Pair(x: 2, label: "two")]'];
  it.each([
    { lane: "direct", local: false, shadow: false },
    { lane: "local const", local: true, shadow: false },
    { lane: "local const shadowing root record", local: true, shadow: true }
  ])("$lane reads 11 and 12 in actual TypeScript and Rust", async ({ local, shadow }) => {
    const lines = [...head, ...(shadow ? ['const item: Pair = Pair(x: 99, label: "unrelated")'] : []),
      "for item in entries {",
      ...(local ? ["  const selected: number = item.x + 10"] : []),
      `  point P = coordinate(x: ${local ? "selected" : "item.x + 10"}, y: 0)`, "}"
    ];
    const fixture = fixtureFromSource(lines.join("\n"), true);
    expect(fixture.compiled?.diagnostics).toEqual([]);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const doc = fixture.compiled!.doc;
    const options = optionsFor(fixture);
    const loop = fixture.elements.find(element => element.type === "forGroup");
    const point = fixture.elements.find(element => element.name === "P");
    const record = [...doc.sourceLexicalNamespace!.recordSemanticAnalysis!.definitionsByStatementId.values()]
      .find(definition => definition.name === "Pair");
    if (loop?.type !== "forGroup" || !point || !record) throw new Error("missing admitted record owner");
    const [field] = loop.iterationRecordProjection?.fields ?? [];
    expect(loop.iterationRecordProjection?.typeIdentity).toBe(record.statementId);
    expect(field).toMatchObject({ recordStatementId: record.statementId, fieldIndex: 0, type: { kind: "number" } });
    if (local) {
      const declaration = lines.indexOf("  const selected: number = item.x + 10");
      const statementId = doc.statementMap!.statementIdByStatementIndex!.get(declaration)!;
      const version = options.bindingVersions?.versionsById.get(statementId);
      expect(version?.initializer).toMatchObject({
        kind: "binary", left: { kind: "reference", bindingId: field!.bindingId, type: { kind: "number" } }
      });
    }
    const input = buildRustEvaluationInput(fixture.elements, options);
    const rust = immutableRust();
    try {
      for (const payload of [evaluateElementsReferencePayload(fixture.elements, options), await rust.evaluateInput(input)]) {
        const evaluated = evaluationPayloadToResult(payload);
        expect(evaluated.errors).toEqual([]);
        const rows = (evaluated.forGroupGeneratedRows ?? []).filter(row => row.templateElementId === point.id);
        expect(rows.map(row => [row.iterationIndex, evaluated.computedGeometry.get(row.generatedElementId)])).toEqual([
          [0, expect.objectContaining({ kind: "point", x: 11, y: 0 })],
          [1, expect.objectContaining({ kind: "point", x: 12, y: 0 })]
        ]);
      }
    } finally { await rust.dispose(); }
  });

  it.each([
    { field: "z", code: "module-record-field-unknown" },
    { field: "label", code: "scalar-type-mismatch" }
  ])("reports the authored invalid $field read without a program invariant exception", ({ field, code }) => {
    const result = compileFreshCanonicalText([...head, "for item in entries {",
      `  const selected: number = item.${field} + 10`, "  point P = coordinate(x: selected, y: 0)", "}"
    ].join("\n"));
    expect(result.status).toBe("fatal");
    expect(result.diagnostics).toContainEqual(expect.objectContaining({ severity: "error", code }));
  });
});

describe("#2489 resolves a builtin's generated ordinal in the active ordered frame", () => {
  const producers = [
    "nui 1", "point Anchor = coordinate(x: 0, y: 0)",
    "for i in range(min: 2, max: 4, step: 2) {",
    "  point G = coordinate(x: i * 10, y: 0)", "}",
    "for k in range(min: 3, max: 5, step: 2) {",
    "  line H = segment(start: (0, 0), end: (k * 10, 0))", "}"
  ];
  it.each([
    { label: "plain range", expression: "distance(G[j], Anchor)", expected: [20, 40], carry: false, binder: true },
    { label: "carry and root name decoy", expression: "distance(G[j], Anchor)", expected: [20, 40], carry: true, binder: true },
    { label: "local const ordinal", expression: "distance(G[localOrdinal], Anchor)", expected: [20, 40], carry: true, local: true },
    { label: "literal ordinal", expression: "distance(G[1], Anchor)", expected: [40, 40], carry: true, literal: true },
    { label: "existing root literal", expression: "rootAnswer", expected: [40, 40], carry: true },
    { label: "existing property", expression: "H[j]#length", expected: [30, 50], carry: true },
    { label: "negative and valid ordinal", expression: "distance(G[j - 1], Anchor)", expected: [null, 20], carry: true },
    { label: "fractional ordinal", expression: "distance(G[j + 0.5], Anchor)", expected: [null, null], carry: true },
    { label: "out-of-range ordinal", expression: "distance(G[j + 2], Anchor)", expected: [null, null], carry: true }
  ])("$label", async ({ expression, expected, carry, binder, local, literal }) => {
    const f = fixtureFromSource([...producers,
      "const j: number = 1",
      ...(expression === "rootAnswer" ? ["const rootAnswer: number = distance(G[1], Anchor)"] : []),
      `for j in range(min: 0, max: 1, step: 1)${carry ? " carry count: number = 0" : ""} {`,
      ...(local ? ["  const localOrdinal: number = j"] : []),
      "  point FrameValue = coordinate(x: j, y: 99)",
      `  const selected: number = ${expression}`,
      "  point Mark = coordinate(x: selected, y: j)",
      ...(carry ? ["  next count = count + 1"] : []), "}"
    ].join("\n"), true);
    expect(f.compiled?.diagnostics).toEqual([]);
    expect(isRustEligibleFixture(f)).toBe(true);
    const producer = f.elements.find(e => e.name === "G");
    const anchor = f.elements.find(e => e.name === "Anchor");
    const consumer = f.elements.find(e => e.name === "Mark");
    const frameValue = f.elements.find(e => e.name === "FrameValue");
    const loop = f.elements.find(e => e.type === "forGroup" && e.variableName === "j");
    const catalog = f.compiled!.doc.bindingAnalysis!.catalog;
    const decoy = catalog.bindings.find(e => e.name === "j" && e.effectiveScopeId === catalog.scopeIndex.rootScopeId);
    const selected = catalog.bindings.find(e => e.name === "selected");
    const localOrdinal = catalog.bindings.find(e => e.name === "localOrdinal");
    if (!producer || !anchor || !consumer || !frameValue || !loop || !decoy || !selected) throw new Error("missing exact builtin owners");
    const options = optionsFor(f);
    const input = buildRustEvaluationInput(f.elements, options);
    const iterationBindingId = `binding:iteration:${loop.id}`;
    expect(iterationBindingId).not.toBe(decoy.id);
    const scopeId = `for:${loop.id}`;
    const wire = input.bindingVersions;
    expect(wire?.forGroupOwners).toContainEqual(expect.objectContaining({ ownerStatementId: loop.id, iterationBindingId, scopeId }));
    const selectedVersion = wire?.versions.find(entry => entry.bindingId === selected.id);
    expect(selectedVersion).toMatchObject({ scopeId, control: {
      kind: "forGroup", ownerChain: [expect.objectContaining({ kind: "forGroup", ownerStatementId: loop.id })]
    } });
    if (binder || local || literal) {
      if (local) expect(localOrdinal?.effectiveScopeId).toBe(scopeId);
      expect(selectedVersion?.initializer).toMatchObject({ kind: "call", name: "distance", args: [
        { kind: "geometryReference", target: {
          kind: "forGroupOccurrence", templateElementId: producer.id,
          index: literal ? { kind: "numberLiteral", value: 1 }
            : { kind: "reference", bindingId: local ? localOrdinal!.id : iterationBindingId }
        } },
        { kind: "geometryReference", target: { statementId: anchor.id } }
      ] });
    }

    const rust = immutableRust();
    try {
      for (const [engine, payload] of [
        ["TypeScript", evaluateElementsReferencePayload(f.elements, options)], ["Rust", await rust.evaluateInput(input)]
      ] as const) {
        const result = evaluationPayloadToResult(payload);
        const rows = (id: string) => result.forGroupGeneratedRows?.filter(row => row.templateElementId === id) ?? [];
        const geometry = (id: string) => rows(id).map(row => result.computedGeometry.get(row.generatedElementId));
        expect(geometry(producer.id), engine).toMatchObject([
          { kind: "point", x: 20, y: 0 }, { kind: "point", x: 40, y: 0 }
        ]);
        expect(geometry(frameValue.id), engine).toMatchObject([
          { kind: "point", x: 0, y: 99 }, { kind: "point", x: 1, y: 99 }
        ]);
        expect(rows(consumer.id).map(row => row.occurrencePath.map(step => step.iterationIndex)), engine)
          .toEqual([[0], [1]]);
        expect(new Set(rows(consumer.id).map(row => row.generatedElementId)).size, engine).toBe(2);
        for (const [ordinal, outcome] of geometry(consumer.id).entries()) {
          const x = expected[ordinal];
          if (x === null) expect(outcome, engine).toBeUndefined();
          else expect(outcome, engine).toMatchObject({ kind: "point", x, y: ordinal });
        }
        expect(result.errors, engine).toHaveLength(expected.filter(x => x === null).length);
        for (const error of result.errors) {
          expect(error.elementName, engine).toMatch(/Mark$/u);
          expect(error.message, engine).not.toMatch(/binding|束縛/u);
        }
      }
    } finally {
      await rust.dispose();
    }
  });

  it("does not let a builtin see a not-yet-generated point in the same loop", async () => {
    const f = fixtureFromSource([
      "nui 1", "point Anchor = coordinate(x: 0, y: 0)",
      "for j in range(min: 0, max: 1, step: 1) carry count: number = 0 {",
      "  point G = coordinate(x: 20 + 20 * j, y: 0)",
      "  if (j == 0) {", "    const selected: number = distance(G[j + 1], Anchor)",
      "    point Mark = coordinate(x: selected, y: j)", "  }", "  next count = count + 1", "}"
    ].join("\n"), true);
    expect(f.compiled?.diagnostics).toEqual([]);
    expect(isRustEligibleFixture(f)).toBe(true);
    const mark = f.elements.find(e => e.name === "Mark")!;
    const options = optionsFor(f);
    const rust = immutableRust();
    try {
      for (const [engine, payload] of [
        ["TypeScript", evaluateElementsReferencePayload(f.elements, options)],
        ["Rust", await rust.evaluateInput(buildRustEvaluationInput(f.elements, options))]
      ] as const) {
        const result = evaluationPayloadToResult(payload);
        const rows = result.forGroupGeneratedRows?.filter(row => row.templateElementId === mark.id) ?? [];
        expect(rows.every(row => !result.computedGeometry.has(row.generatedElementId)), engine).toBe(true);
        expect(result.errors, engine).toHaveLength(1);
        expect(result.errors[0]?.elementName, engine).toMatch(/Mark$/u);
        expect(result.errors[0]?.message, engine).not.toMatch(/binding|束縛/u);
      }
    } finally {
      await rust.dispose();
    }
  });
});
