import { issue1705AuthoredHandleOracle } from "./fixtures/evaluation/issue1705HandleOracle";
import { readFileSync } from "node:fs";
import { dirname, isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { compileCanonicalText, compileFreshCanonicalText, regenerateCanonicalFromModel } from "@nuinuicad/nui-language/document";
import {
  analyzeTextTemplate,
  compileDslDocument,
  createNuiLanguageSession,
  emptyDocument,
  geometryValueOccurrenceKey,
  moduleCarryBindingIdFor,
  moduleScalarBindingIdFor,
  planDslLayerVisibilityOperation,
  propertyBindingOccurrenceKey,
  resolveTypedDependencyGraphRuntime,
  typedDependencyBindingHasActiveGeometryPrerequisite
} from "@nuinuicad/nui-language";
import { projectCanvasLayerPresentation, canvasLayerVisibleElementIds } from "../src/model/canvasLayerPresentation";
import { buildOutputPlan } from "../src/output/outputCore";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { evaluationPayloadToResult } from "../src/geometry/evaluationPayload";
import { runtimeGeometryDiagnostics } from "../src/geometry/runtimeGeometryDiagnostics";
import { runtimeScalarDiagnostics } from "../src/scalars/runtimeScalarDiagnostics";
import { effectiveDrawingModifierResolutionsFromResult } from "../src/model/drawingModifierInspection";
import { buildRustEvaluationInput } from "../src/geometry/rustEvaluationInput";
import type { ComputedJoinedPath, GeometryInputTarget } from "../src/types/geometry";
import {
  evaluateWithRustFixture,
  isCurrentReleaseFixture,
  isRustEligibleFixture,
  normalizeParityPayload,
  optionsFor,
  parityFixtureNames,
  readParityFixture,
  runtimeDiagnosticsFor,
  evaluateWithRustOptions,
  createRustStdioParityClient,
  fixtureFromSource,
  capturedReferenceTarget
} from "./evaluationParitySupport";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const runRustParity = import.meta.env.VITE_RUN_RUST_PARITY === "1";
const fixtureNames = runRustParity ? parityFixtureNames(repoRoot) : [];
const parityExecutionOptions = (key: "rustStdioParityBinaryPath" | "rustFixtureParityBinaryPath") => {
  const prebuiltBinaryPath = inject(key);
  if (typeof prebuiltBinaryPath !== "string" || !isAbsolute(prebuiltBinaryPath)) {
    throw new Error(`evaluationParity requires the provided absolute ${key}`);
  }
  return { prebuiltBinaryPath };
};


const scalarBindingFor = (
  fixture: ReturnType<typeof readParityFixture>,
  payload: ReturnType<typeof evaluateWithRustFixture>,
  name: string
) => {
  const binding = fixture.compiled?.doc?.bindingAnalysis?.catalog.bindings.find(
    (candidate) => candidate.kind === "typed" && candidate.name === name
  );
  if (!binding) throw new Error(`typed binding "${name}" not found`);
  return evaluationPayloadToResult(payload).computedScalarBindings?.get(binding.id);
};

const expectScalarNumberClose = (
  value: ReturnType<typeof scalarBindingFor>,
  expected: number
): void => {
  expect(value?.status).toBe("ok");
  if (value?.status !== "ok" || value.value.kind !== "number") throw new Error("expected a numeric scalar success");
  expect(value.value.value).toBeCloseTo(expected, 10);
};

const compilerMappedGeometryValueOccurrence = (
  fixture: ReturnType<typeof fixtureFromSource>,
  bindingName: string,
  mappedMemberIndex: number,
  runtimeGeneration?: number
) => {
  const compiled = fixture.compiled?.doc;
  const binding = compiled?.bindingAnalysis?.catalog.bindings.find(
    (candidate) => candidate.kind === "typed" && candidate.name === bindingName
  );
  if (!compiled || !binding) throw new Error(`typed binding "${bindingName}" not found`);
  const sourceStatementId = compiled.statementMap?.statementIdByStatementIndex?.get(binding.statementIndex);
  if (!sourceStatementId) throw new Error(`compiler statement identity for "${bindingName}" not found`);
  return {
    sourceStatementId,
    instancePath: [],
    mappedMemberIndex,
    ...(runtimeGeneration === undefined ? {} : { runtimeGeneration })
  };
};

const isGeometryInputTargetList = (
  target: GeometryInputTarget | readonly GeometryInputTarget[]
): target is readonly GeometryInputTarget[] => Array.isArray(target);

const say433Expected = {
  DirectBaseLength: 10,
  DirectNamedLength: 20,
  DirectFinalLength: 40,
  BaseOneLength: 10,
  BaseTwoLength: 10,
  NamedOneLength: 20,
  NamedTwoLength: 20,
  FinalAliasLength: 40
} as const;

type Say433EvaluationCase = {
  fixture: ReturnType<typeof fixtureFromSource>;
  options: ReturnType<typeof optionsFor>;
  tsPayload: ReturnType<typeof evaluateElementsReferencePayload>;
};

const buildSay433TypeScriptCases = () => {
  const cases: Say433EvaluationCase[] = [];
  for (const reverseAliases of [false, true]) for (const insertUnrelated of [false, true]) for (const padded of [false, true]) {
    const aliases = ["const BaseTwo: line = BaseOne", "const NamedTwo: line = NamedOne"];
    const lines = [
      "nui 1",
      "line A = segment(start: (0, 0), end: (10, 0))",
      "const BaseOne: line = A",
      "const DirectBaseLength: number = A#length",
      "move A(from: (0, 0), to: (10, 0), scale: 2)",
      "const NamedOne: line = A",
      "const DirectNamedLength: number = A#length",
      "move A(from: (10, 0), to: (20, 0), scale: 2)",
      "const FinalAlias: line = A",
      "const DirectFinalLength: number = A#length",
      ...(reverseAliases ? [...aliases].reverse() : aliases),
      ...(insertUnrelated ? ["const Independent: number = 17"] : []),
      ...["BaseOne", "BaseTwo", "NamedOne", "NamedTwo", "FinalAlias"].map(name => `const ${name}Length: number = ${name}#length`)
    ];
    const source = lines.join(padded ? "\n// preserved padding\n\n" : "\n");
    const fixture = fixtureFromSource(source, true), options = optionsFor(fixture);
    const owner = fixture.elements.find(element => element.name === "A")!;
    const entries = options.geometryValueProgram!;
    const graph = fixture.compiled!.doc.typedDependencyGraph!;
    const bindingFor = (name: string) => fixture.compiled!.doc.bindingAnalysis!.catalog.bindings.find(binding => binding.name === name)!;
    const entryFor = (name: string) => entries.find(entry => entry.sourceStatementIndex === bindingFor(name).statementIndex)!;
    const prefixes = ["base", options.transformationRecipes![0]!.stageName!, options.transformationRecipes![1]!.stageName!];
    for (const [index, name] of ["BaseOne", "NamedOne", "FinalAlias"].entries()) {
      const entry = entryFor(name);
      expect(entry.construction).toMatchObject({ kind: "reference", target: { statementId: owner.id, stagePath: [prefixes[index]] } });
      expect(graph.edges).toContainEqual(expect.objectContaining({
        from: expect.objectContaining({ kind: "geometry-value", id: geometryValueOccurrenceKey(entry.occurrence) }),
        to: expect.objectContaining({ kind: "geometry-stage", ownerId: owner.id, stagePath: [prefixes[index]] })
      }));
    }
    for (const [alias, original] of [["BaseTwo", "BaseOne"], ["NamedTwo", "NamedOne"]]) {
      expect(entryFor(alias).construction).toEqual(entryFor(original).construction);
    }
    const wire = buildRustEvaluationInput(fixture.elements, options);
    expect(wire.geometryValueProgram).toEqual(entries);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    expect(evaluationPayloadToResult(tsPayload).errors).toEqual([]);
    for (const name of Object.keys(say433Expected) as (keyof typeof say433Expected)[]) {
      expectScalarNumberClose(scalarBindingFor(fixture, tsPayload, name), say433Expected[name]);
    }
    cases.push({ fixture, options, tsPayload });
  }
  return cases;
};

let rustStdio: ReturnType<typeof createRustStdioParityClient> | undefined;
beforeAll(() => {
  if (runRustParity) rustStdio = createRustStdioParityClient(repoRoot, parityExecutionOptions("rustStdioParityBinaryPath"));
});
afterAll(() => rustStdio?.dispose());

describe("#2834 Module optional paint", () => {
  const paintSource = (stroke: "none" | "inherited" | "fixed" | "donor", width: 0 | 2,
    direct: boolean, invalid: boolean) => [
    "nui 1",
    'const Computed: string? = if (true) { "#04b506" } else { none }',
    'const Ink: string = "#eeddcc"',
    "style Outer {",
    ...(stroke === "none" ? [] : ["  color: #909090,"]),
    "  fill: #654321,",
    "}",
    ...(stroke === "donor" ? [
      "style DonorInk {", "  color: Ink,", "}",
      "line Donor[DonorInk] = segment(start: (30, 0), end: (40, 0))"
    ] : []),
    "module P(color: string?, light: string?) {",
    ...(stroke === "fixed" ? ["  style Earlier {", "    color: #123456,", "  }"] : []),
    ...(direct ? ["  style EarlierOptional {", "    color: light,", "  }"] : []),
    "  style Paint {",
    `    width: ${width}px,`,
    "    lineType: dashed,",
    "    fillOpacity: 0.5,",
    `    color: ${direct ? "color" : "color ?? light"},`,
    "    fill: color ?? light,",
    "  }",
    `  line Patch[${stroke === "fixed" ? "Earlier, " : ""}${direct ? "EarlierOptional, " : ""}Paint] = polyline(points: [(0,0),(8,0),(8,8)], closed: true)`,
    "  const Chosen: string? = color ?? light",
    "  export { patch: Patch }",
    "}",
    ...(stroke === "donor" ? ["style RuntimeDonor {", "  color: Donor#style#color,", "}"] : []),
    "namespace Placed {",
    ...(invalid
      ? [direct ? '  instance I0 = P(color: "not a color")' : '  instance I0 = P(light: "not a color")']
      : [
          "  instance I0 = P()",
          '  instance I1 = P(color: "#a10203")',
          "  instance I2 = P(light: Computed)",
          '  instance I3 = P(color: "#a10203", light: "#04b506")',
          '  instance I4 = P(color: "#a10203", light: "not a color")',
          ...(direct ? ["  instance I5 = P(color: Computed)"] : [])
        ]),
    "}",
    ...(!invalid ? [
      "const StrokeBefore: string = Placed::I0.patch#style#color",
      ...(stroke === "donor" ? ["const StrokeSupplier: string? = sourceName(Placed::I0.patch#style#color)"] : [])
    ] : []),
    "group PlacedSet = Placed::*",
    "layout L {",
    "  place PlacedSet(at: (0, 0))",
    "}",
    "svg Vector(layout: L, layers: [default], margin: 1)"
  ].map(line=>line.replace(/^(\s*instance I\d+)( = P\()/, `$1[${stroke==="donor"?"Outer, RuntimeDonor":"Outer"}]$2`)).join("\n");

  it.each([
    ["none", 2, false, "foreground", null],
    ["inherited", 0, false, "#909090", "Outer"],
    ["fixed", 2, false, "#123456", "Earlier"],
    ["donor", 2, false, "#eeddcc", "RuntimeDonor"],
    ["donor", 2, true, "#eeddcc", "RuntimeDonor"]
  ] as const)("keeps %s stroke when absent (width %s, bare %s)", async (prior, width, direct, preceding, winner) => {
    const fixture = fixtureFromSource(paintSource(prior, width, direct, false), true);
    const options = optionsFor(fixture);
    const payloads = [evaluateElementsReferencePayload(fixture.elements, options)];
    if (runRustParity) {
      expect(isRustEligibleFixture(fixture)).toBe(true);
      payloads.push(await rustStdio!.evaluate(fixture.elements, options));
    }
    const compiled = fixture.compiled!.doc;
    const patches = fixture.elements.filter(element => element.name === "Patch");
    const expected = [null, "#a10203", "#04b506", "#a10203", "#a10203", ...(direct ? ["#04b506"] : [])];
    expect(patches).toHaveLength(expected.length);
    for (const payload of payloads) {
      const result = evaluationPayloadToResult(payload);
      expect(result.errors).toEqual([]);
      const choices = compiled.bindingAnalysis!.catalog.bindings.filter(binding => binding.name === "Chosen");
      expect(choices.map(binding => result.computedScalarBindings?.get(binding.id))).toEqual(expected.map(hex => ({
        status: "ok", type: { kind: "optional", valueType: { kind: "string" } },
        value: hex === null ? { kind: "none" } : { kind: "string", value: hex }
      })));
      const plan = buildOutputPlan({ compiledDocument: compiled, evaluation: result, output: compiled.document.svgOutputs![0]! });
      const drawables = plan.drawables.filter(drawable => drawable.name === "Patch");
      expect(drawables).toHaveLength(expected.length);
      for (const [index, patch] of patches.entries()) {
        const hex = expected[index];
        const resolution = result.effectiveDrawingModifierResolutions!.get(patch.id)!;
        expect(result.computedGeometry.get(patch.id)).toMatchObject({ kind: "polyline", closed: true });
        expect(resolution.color).toMatchObject({
          value: hex === null && preceding === "foreground" ? { kind: "themeRole", role: preceding }
            : { kind: "fixed", hex: hex ?? preceding },
          winner: hex === null && winner === null ? null : { modifierName: hex === null ? winner : direct && index === 2 ? "EarlierOptional" : "Paint" }
        });
        expect(resolution.widthPx.value).toBe(width);
        expect(resolution.lineType.value).toBe("dashed");
        expect(resolution.fillOpacity.value).toBe(0.5);
        expect(resolution.fill.value).toEqual(hex ? { kind: "fixed", hex } : { kind: "none" });
        expect(drawables[index]?.fill?.colorHex ?? null).toBe(hex);
        expect(Boolean(drawables[index]?.stroke?.widthMm)).toBe(width > 0);
        if (width > 0 && (hex !== null || preceding !== "foreground")) {
          expect(drawables[index]?.stroke?.colorHex).toBe(hex ?? preceding);
        }
      }
      expect(scalarBindingFor(fixture, payload, "StrokeBefore")).toMatchObject({
        status: "ok", value: { kind: "string", value: preceding }
      });
      if (prior === "donor") expect(scalarBindingFor(fixture, payload, "StrokeSupplier")).toMatchObject({
        status: "ok", value: { kind: "string", value: "Ink" }
      });
    }
  }, 30000);

  it.each([
    ["true", "none", "a ?? false", true, [["left"]]],
    ["none", "none", "a ?? false", false, [["left", "right"]]],
    ["false", "true", "(a ?? b) ?? false", false, [["left"], ["left"]]],
    ["none", "true", "(a ?? b) ?? false", true, [["left", "right"], ["left"]]],
    ["none", "none", "(a ?? b) ?? false", false, [["left", "right"], ["left", "right"]]]
  ] as const)("decodes the reached branches for a=%s, b=%s, %s", async (a, b, condition, enabled, branchRoles) => {
    const compiled = compileFreshCanonicalText([
      "nui 1",
      `const a: boolean? = ${a}`,
      `const b: boolean? = ${b}`,
      `if (${condition}) {`,
      "  namespace On {",
      "    point G = coordinate(x: 1, y: 0)",
      "  }",
      "}",
      "point Always = coordinate(x: 0, y: 0)"
    ].join("\n"));
    expect(compiled.diagnostics).toEqual([]);
    expect(compiled.status).toBe("valid");
    const fixture = { compiled, elements: compiled.doc.document!.elements };
    const { elements } = fixture;
    const conditional = elements.find(element => element.type === "conditionalGroup")!;
    const options = optionsFor(fixture);
    const payloads = [evaluateElementsReferencePayload(elements, options)];
    if (runRustParity) {
      expect(isRustEligibleFixture(fixture)).toBe(true);
      payloads.push(await rustStdio!.evaluate(elements, options));
    }
    const traces = payloads.map(payload => {
      const result = evaluationPayloadToResult(payload);
      expect(result.errors).toEqual([]);
      expect([...result.computedGeometry.values()].map(geometry => geometry.name).sort()).toEqual(enabled ? ["Always", "G"] : ["Always"]);
      const trace = result.conditionEvaluationTraces?.get(conditional.id);
      expect(trace?.finalEvaluation).toMatchObject({ status: "ok", value: { kind: "boolean", value: enabled } });
      expect(trace?.nodes.filter(node => node.operator === "??")
        .map(node => node.children.map(child => child.role))).toEqual(branchRoles);
      return trace;
    });
    if (runRustParity) expect(traces[1]).toEqual(traces[0]);
  }, 30000);

  it.each([false, true])("diagnoses a selected invalid string instead of treating it as none (bare %s)", async direct => {
    const fixture = fixtureFromSource(paintSource("fixed", 2, direct, true), true);
    const options = optionsFor(fixture);
    const payloads = [evaluateElementsReferencePayload(fixture.elements, options)];
    if (runRustParity) payloads.push(await rustStdio!.evaluate(fixture.elements, options));
    for (const payload of payloads) {
      const result = evaluationPayloadToResult(payload);
      const id = fixture.elements.find(element => element.name === "Patch")!.id;
      expect(result.errors).toHaveLength(2);
      expect(result.errors.every(error => error.elementId === id)).toBe(true);
      expect(result.computedGeometry.get(id)).toMatchObject({ kind: "polyline", closed: true });
    }
  }, 30000);
});

it.each([["Outline", "Outline"], ["Ink", "Seam"]])(
  "#2040 uses the authored geometry, Style and Layer identities (%s, %s)",
  async (ink, layer) => {
    const source = [
      "nui 1", `style ${ink} {`, "  width: 4px,", "}", `layer ${layer}`,
      `line Outline[${ink}] in ${layer} = segment(start: (2, 3), end: (14, 8))`,
      "point Probe = coordinate(x: Outline#end#x, y: Outline#start#y)"
    ].join("\n");
    const fixture = fixtureFromSource(source);
    const compiled = fixture.compiled!.doc;
    const outline = fixture.elements.find(element => element.name === "Outline")!;
    const probe = fixture.elements.find(element => element.name === "Probe")!;
    const index = compiled.sourceLexicalNamespace!;
    const styleDeclaration = index.styleDeclarations.find(declaration => declaration.statement.line === 2)!;
    const layerDeclaration = index.layerDeclarations.find(declaration => declaration.statement.line === 5)!;
    const outlineIndex = compiled.statements.findIndex(statement => statement.line === 6);
    const membership = index.layerMembershipsByStatementIndex.get(outlineIndex)!;
    const probeIndex = compiled.statements.findIndex(statement => statement.line === 7);
    expect(compiled.statements[outlineIndex]).toMatchObject({ kind: "element", name: "Outline" });
    expect(compiled.statements[probeIndex]).toMatchObject({ kind: "element", name: "Probe" });
    expect(compiled.statementMap!.elementIdByStatementIndex.get(outlineIndex)).toBe(outline.id);
    expect(compiled.statementMap!.elementIdByStatementIndex.get(probeIndex)).toBe(probe.id);
    const propertyEdges = compiled.typedDependencyGraph!.edges.filter(edge =>
      edge.kind === "geometry-property" && edge.from.kind === "element" && edge.from.id === probe.id
    );
    // The two endpoint-axis reads share one required dependency on Outline.final.
    expect(propertyEdges).toEqual([expect.objectContaining({
      from: expect.objectContaining({ kind: "element", id: probe.id, statementIndex: probeIndex }),
      to: expect.objectContaining({
        kind: "geometry-stage", ownerId: outline.id, statementIndex: outlineIndex, stagePath: ["final"]
      }),
      requiredness: "required"
    })]);
    expect(new Set([membership.sourceStatementId, styleDeclaration.statementId, layerDeclaration.statementId]).size).toBe(3);
    expect(compiled.document.sourceLayerMembershipsBySourceStatementId?.get(membership.sourceStatementId))
      .toMatchObject({ layerIdentity: layerDeclaration.statementId, layerName: layer, explicit: true });
    const identity = `source-style:0:${styleDeclaration.statementId.length}:${styleDeclaration.statementId}`;
    expect(outline.modifierSourceIdentities).toEqual([identity]);

    const options = optionsFor(fixture);
    const payloads = [evaluateElementsReferencePayload(fixture.elements, options)];
    if (runRustParity) {
      expect(isRustEligibleFixture(fixture)).toBe(true);
      payloads.push(await rustStdio!.evaluate(fixture.elements, options));
    }
    for (const payload of payloads) {
      const result = evaluationPayloadToResult(payload);
      expect(result.errors).toEqual([]);
      expect(result.computedGeometry.get(outline.id)).toMatchObject({
        kind: "line", start: { x: 2, y: 3 }, end: { x: 14, y: 8 }
      });
      expect(result.computedGeometry.get(probe.id)).toMatchObject({ kind: "point", x: 14, y: 3 });
      expect(effectiveDrawingModifierResolutionsFromResult(result).get(outline.id)?.widthPx).toEqual({
        value: 4, winner: { ownerElementId: outline.id, modifierName: ink, modifierSourceIdentity: identity }
      });
    }
  }, runRustParity ? 30000 : undefined
);

it("preserves selected stages through immutable geometry aliases", async () => {
  const cases = buildSay433TypeScriptCases();
  expect(cases).toHaveLength(8);
  if (!runRustParity) return;
  for (const { fixture, options, tsPayload } of cases) {
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const rustPayload = await rustStdio!.evaluate(fixture.elements, options);
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
    expect(evaluationPayloadToResult(rustPayload).errors).toEqual([]);
    for (const name of Object.keys(say433Expected) as (keyof typeof say433Expected)[]) {
      expectScalarNumberClose(scalarBindingFor(fixture, rustPayload, name), say433Expected[name]);
    }
  }
}, runRustParity ? 30000 : undefined);

describe.skipIf(!runRustParity)("TypeScript/Rust evaluation parity fixtures", () => {
  it("#2241 passes a shadowing collection binder directly to typed label text", async () => {
    const fixture = fixtureFromSource([
      "nui 1", 'const item: string = "outside"', 'const Words: string[] = ["alpha", "omega"]',
      "for item in Words {", "  text Label = label(text: item, anchor: none, size: 3)", "}",
      "text Outer = label(text: item, anchor: none, size: 3)"
    ].join("\n"), true);
    expect(fixture.compiled!.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
    const options = optionsFor(fixture);
    const input = buildRustEvaluationInput(fixture.elements, options);
    expect(input.bindingVersions).toBeUndefined();
    const loop = fixture.elements.find(element => element.type === "forGroup")!;
    const label = fixture.elements.find(element => element.name === "Label")!;
    const outer = fixture.elements.find(element => element.name === "Outer")!;
    const binder = fixture.compiled!.doc.bindingAnalysis!.catalog.bindings.find(binding => binding.kind === "iteration")!;
    expect(binder.id).toBe(`binding:iteration:${loop.id}`);
    for (const entries of [input.propertyBindings, input.textPropertyBindings]) {
      expect(entries).toEqual(expect.arrayContaining([expect.objectContaining({
        elementId: label.id, parameterKey: "text", bindingId: binder.id, expectedType: { kind: "string" }
      })]));
    }
    for (const payload of [evaluateElementsReferencePayload(fixture.elements, options), await rustStdio!.evaluateInput(input)]) {
      const result = evaluationPayloadToResult(payload);
      const generated = result.forGroupGeneratedRows.filter(row => row.templateElementId === label.id);
      expect(generated.map(row => row.iterationIndex)).toEqual([0, 1]);
      expect(generated.map(row => result.computedGeometry.get(row.generatedElementId))).toEqual([
        expect.objectContaining({ text: "alpha" }), expect.objectContaining({ text: "omega" })
      ]);
      expect(result.computedGeometry.get(outer.id)).toMatchObject({ text: "outside" });
      expect(result.computedScalarBindings?.has(binder.id) ?? false).toBe(false);
      expect(result.errors).toEqual([]);
      expect(runtimeDiagnosticsFor(fixture, payload)).toEqual([]);
    }
  });

  describe("#2242 ordinary string collection interpolation", () => {
    const labels = (names: readonly string[], inputs: readonly string[]) =>
      names.map((name, index) => `text ${name} = label(text: ${inputs[index]}, anchor: none, size: 3)`);
    const loop = (name: string, body: readonly string[]) =>
      [`for item in ${name} {`, ...body.map(statement => `  ${statement}`), "}"];
    const cases = [
      { values: ["alpha", "omega"], direct: ["alpha", "omega"], framed: ["xalphay", "xomegay"] },
      { values: ["", "0", "false", "omega"], direct: ["", "0", "false", "omega"],
        framed: ["xy", "x0y", "xfalsey", "xomegay"] },
      { values: [], direct: [], framed: [] }
    ];
    it.each(cases)("uses the occurrence value, not its ordinal: $values", async ({ values, direct, framed }) => {
      const fixture = fixtureFromSource([
        "nui 1", 'const item: string = "outer"', `const Words: string[] = ${JSON.stringify(values)}`,
        ...loop("Words", [
          "const copied: string = item",
          ...labels(["Direct", "Framed", "Alias", "Fixed"], ['"${item}"', '"x${item}y"', '"${copied}"', '"control"'])
        ]),
        'const Others: string[] = ["separate"]',
        ...loop("Others", labels(["Sibling"], ['"${item}"'])),
        ...labels(["Outer"], ['"${item}"'])
      ].join("\n"), true);
      const compiled = fixture.compiled!.doc;
      expect(fixture.compiled!.diagnostics.filter(d => d.severity === "error")).toEqual([]);
      expect(isRustEligibleFixture(fixture)).toBe(true);
      const options = optionsFor(fixture);
      const input = buildRustEvaluationInput(fixture.elements, options);
      expect(input.bindingVersions).toBeUndefined();
      const elementId = (name: string) => fixture.elements.find(element => element.name === name)!.id;
      const [primary, sibling] = fixture.elements.filter(element => element.type === "forGroup");
      const owners = [primary, sibling].map(group => `binding:iteration:${group.id}`);
      expect(owners[0]).not.toBe(owners[1]);
      const outside = compiled.bindingAnalysis!.catalog.bindings.find(binding => binding.kind === "typed" && binding.name === "item")!.id;
      expect(owners).not.toContain(outside);
      for (const [name, bindingId] of [
        ["Direct", owners[0]], ["Framed", owners[0]], ["Sibling", owners[1]], ["Outer", outside]
      ] as const) {
        const id = elementId(name);
        const wire = input.textTemplates?.find(template => template.elementId === id);
        const signature = { kind: "hole", holeKind: "string", expression: {
          kind: "reference", bindingId, type: { kind: "string" }
        } };
        const holes = wire?.segments.filter(segment => segment.kind === "hole");
        expect.soft(holes).toMatchObject([signature]);
        expect.soft(holes?.[0]).not.toHaveProperty("raw");
        const source = [...compiled.textTemplates!.values()].find(template =>
          template.dependencies.some(dependency => dependency.elementId === id));
        expect.soft(source?.segments.filter(segment => segment.kind === "hole")).toMatchObject([signature]);
        const edges = input.scalarExpressionPayload?.conditionalDependencyGraph?.edges.filter(edge =>
          edge.from.id === id && edge.kind === "template-hole");
        expect.soft(edges).toMatchObject([{ to: { id: bindingId } }]);
      }
      const expected = [
        ["Direct", direct], ["Framed", framed], ["Alias", direct], ["Fixed", values.map(() => "control")],
        ["Sibling", ["separate"]]
      ] as const;
      const payloads = [
        ["TypeScript", evaluateElementsReferencePayload(fixture.elements, options)],
        ["Rust", await rustStdio!.evaluateInput(input)]
      ] as const;
      for (const [engine, payload] of payloads) {
        const result = evaluationPayloadToResult(payload);
        for (const [name, texts] of expected) {
          const rows = result.forGroupGeneratedRows.filter(row => row.templateElementId === elementId(name));
          expect.soft(rows.map(row => row.iterationIndex), `${engine}: ${name} occurrence order`).toEqual(texts.map((_, i) => i));
          expect.soft(rows.map(row => {
            const geometry = result.computedGeometry.get(row.generatedElementId);
            return geometry?.kind === "text" ? geometry.text : null;
          }), `${engine}: ${name} value`).toEqual(texts);
        }
        expect.soft(result.computedGeometry.get(elementId("Outer")), engine).toMatchObject({ text: "outer" });
        expect.soft(owners.some(id => result.computedScalarBindings?.has(id)), engine).toBe(false);
        expect.soft(result.errors, engine).toEqual([]);
        expect.soft(runtimeDiagnosticsFor(fixture, payload), engine).toEqual([]);
      }
    });

    it("keeps numeric ranges and ordinary typed/literal templates unchanged", async () => {
      const fixture = fixtureFromSource([
        "nui 1", 'const word: string = "seam"', "const width: number = 12", "const shown: boolean = false",
        ...loop("range(min: 5, max: 7, step: 2)", labels(["Range"], ['"${item}"'])),
        ...labels(["Typed", "Literal"], ['"${word}:${width}:${shown}"', '"plain"'])
      ].join("\n"), true);
      expect(fixture.compiled!.diagnostics.filter(d => d.severity === "error")).toEqual([]);
      const options = optionsFor(fixture);
      const input = buildRustEvaluationInput(fixture.elements, options);
      expect(input.bindingVersions).toBeUndefined();
      const elementId = (name: string) => fixture.elements.find(element => element.name === name)!.id;
      const segments = (name: string) => input.textTemplates?.find(template => template.elementId === elementId(name))?.segments;
      expect(segments("Range")).toEqual([{ kind: "hole", holeKind: "numeric", raw: "item" }]);
      expect(segments("Typed")?.flatMap(segment => segment.kind === "hole" ? [segment.holeKind] : []))
        .toEqual(["string", "number", "boolean"]);
      for (const payload of [evaluateElementsReferencePayload(fixture.elements, options), await rustStdio!.evaluateInput(input)]) {
        const result = evaluationPayloadToResult(payload);
        expect(result.forGroupGeneratedRows.filter(row => row.templateElementId === elementId("Range")).map(row => {
          const geometry = result.computedGeometry.get(row.generatedElementId);
          return geometry?.kind === "text" ? geometry.text : null;
        })).toEqual(["5", "7"]);
        expect(result.computedGeometry.get(elementId("Typed"))).toMatchObject({ text: "seam:12:false" });
        expect(result.computedGeometry.get(elementId("Literal"))).toMatchObject({ text: "plain" });
        expect(result.errors).toEqual([]);
        expect(runtimeDiagnosticsFor(fixture, payload)).toEqual([]);
      }
    });
  });

  describe("#2109 ordinary for local scalar declarations", () => {
    const loop = (body: string, max = 1) => [
      `for i in range(min: 0, max: ${max}, step: 1) {`,
      ...body.split("\n").map(line => `  ${line}`),
      "}"
    ].join("\n");
    const used = "const v: number = i + 12\npoint P = coordinate(x: v, y: 0)";
    const orderedControl = [
      "for j in range(min: 0, max: 0, step: 1) carry total: number = 0 {",
      "  next total = total + 1",
      "}"
    ].join("\n");
    const failing = "const bad: number = 1 / (i - i)\npoint P = coordinate(x: bad, y: 0)";
    const cases = [
      { name: "one iteration", body: loop(used, 0), points: [[12, 0]], frames: [[[12, 0]]] },
      { name: "two iterations", body: loop(used), points: [[12, 0], [13, 0]], frames: [[[12, 0], [13, 0]]] },
      { name: "two dependent declarations", body: loop("const v: number = i + 12\nconst w: number = v * 2\npoint P = coordinate(x: w, y: 0)"), points: [[24, 0], [26, 0]], frames: [[[24, 0], [26, 0]]] },
      { name: "two loops with the same authored names", body: loop(used) + "\n" + loop("const v: number = 100 - i\npoint P = coordinate(x: v, y: 1)"), points: [[12, 0], [13, 0], [99, 1], [100, 1]], frames: [[[12, 0], [13, 0]], [[100, 1], [99, 1]]] },
      { name: "direct binder control", body: loop("point P = coordinate(x: i + 12, y: 0)"), points: [[12, 0], [13, 0]], frames: [[[12, 0], [13, 0]]] },
      { name: "ordered route control", body: orderedControl + "\n" + loop(used), points: [[12, 0], [13, 0]], ordered: true, frames: [[[12, 0], [13, 0]]] },
      { name: "unreferenced failing declaration", body: loop("const bad: number = 1 / (i - i)\n" + used), points: [[12, 0], [13, 0]], frames: [[[12, 0], [13, 0]]] },
      { name: "direct arithmetic failure control", body: loop("point P = coordinate(x: 1 / (i - i), y: 0)"), points: [], dividesByZero: true, frames: [[null, null]] },
      { name: "ordered route failure control", body: orderedControl + "\n" + loop(failing), points: [], ordered: true, dividesByZero: true, frames: [[null, null]] },
      { name: "reached failing declaration", body: loop(failing), points: [], dividesByZero: true, frames: [[null, null]] },
      { name: "local declaration falls back to the authored document binding", body: "const offset: number = 3\n" + loop("const v: number = offset + i\npoint P = coordinate(x: v, y: 0)"), points: [[3, 0], [4, 0]], frames: [[[3, 0], [4, 0]]] },
      { name: "local declaration keeps document geometry lookup", body: "point Seed = coordinate(x: 4, y: 5)\n" + loop("const v: number = Seed#x + i\npoint P = coordinate(x: v, y: 0)"), points: [[4, 0], [4, 5], [5, 0]], frames: [[[4, 0], [5, 0]]] },
      { name: "failure in first iteration does not poison the second", body: loop("const v: number = 12 / i\npoint P = coordinate(x: v, y: 0)"), points: [[12, 0]], dividesByZero: true, errorCount: 1, frames: [[null, [12, 0]]] },
      { name: "existing binding-unavailable fixture", body: readFileSync(join(repoRoot, "test/fixtures/evaluation/nui1-binding-unavailable-parity.nui"), "utf8"), points: [[0, 0], [2, 0], [4, 0]], frames: [[[0, 0], [2, 0], [4, 0]]] }
    ];
    const publishFor = (fixture: ReturnType<typeof fixtureFromSource>, payload: ReturnType<typeof evaluateElementsReferencePayload>) => {
      const doc = fixture.compiled!.doc;
      const result = evaluationPayloadToResult(payload);
      return {
        scalar: runtimeScalarDiagnostics({
          computedScalarBindings: result.computedScalarBindings,
          bindingAnalysis: doc.bindingAnalysis!,
          bindingIssueDiagnostics: doc.bindingIssueDiagnostics,
          statements: doc.statements, spans: doc.spans,
          elementIdByStatementIndex: doc.statementMap.elementIdByStatementIndex,
          propertySourcesByOccurrenceKey: doc.propertyBindings ?? new Map(),
          occurrenceKeysByBindingId: doc.occurrenceKeysByBindingId ?? new Map(),
          numericConsumerReferencesByBindingId: doc.numericConsumerReferencesByBindingId ?? new Map(),
          elements: fixture.elements, freshness: { isSourceDirty: false, isEvaluationStale: false }
        }),
        geometry: runtimeGeometryDiagnostics({
          errors: result.errors, geometryValueErrors: result.geometryValueErrors,
          compiledDocument: doc, forGroupGeneratedRows: result.forGroupGeneratedRows
        })
      };
    };
    it.each([
      { name: "visible two", expression: "i + 12", visible: true, max: 1, xs: [12, 13], failed: [] },
      { name: "hidden two", expression: "i + 12", visible: false, max: 1, xs: [12, 13], failed: [] },
      { name: "visible one", expression: "i + 12", visible: true, max: 0, xs: [12], failed: [] },
      { name: "visible partial failure", expression: "1 / i", visible: true, max: 1, xs: [1], failed: [0] },
      { name: "hidden total failure", expression: "1 / (i - i)", visible: false, max: 1, xs: [], failed: [0, 1] }
    ])("publishes exact authored diagnostics: $name", async ({ expression, visible, max, xs, failed }) => {
      const point = `point P in Guide = coordinate(x: v, y: 0)`;
      const source = ["nui 1", "layer Guide", `for i in range(min: 0, max: ${max}, step: 1) {`,
        "  const v: number = " + expression, "  " + point, "}"].join("\n");
      const fixture = fixtureFromSource(source);
      const doc = fixture.compiled!.doc;
      expect(fixture.compiled!.diagnostics.filter(d => d.severity === "error")).toEqual([]);
      const options = optionsFor(fixture);
      const input = buildRustEvaluationInput(fixture.elements, options);
      expect(input.bindingVersions).toBeUndefined();
      const local = doc.bindingAnalysis!.catalog.bindings.find(b => b.name === "v")!;
      expect(input.scalarProgram?.statements.find(entry => entry.bindingId === local.id)?.scopeId).toMatch(/^for:/);
      const templateId = doc.statementMap.elementIdByStatementIndex.get(4)!;
      const groupId = doc.statementMap.elementIdByStatementIndex.get(2)!;
      const from = source.indexOf(point);
      for (const payload of [evaluateElementsReferencePayload(fixture.elements, options), await rustStdio!.evaluateInput(input)]) {
        const rows = payload.forGroupGeneratedRows ?? [];
        expect(rows.map(row => [row.templateElementId, row.occurrencePath])).toEqual(Array.from({ length: max + 1 }, (_, iterationIndex) =>
          [templateId, [{ templateForGroupId: groupId, iterationIndex }]]));
        const points = payload.computedGeometry.filter(geo => geo.kind === "point");
        expect(points.map(geo => [geo.x, geo.y])).toEqual(xs.map(x => [x, 0]));
        const result=evaluationPayloadToResult(payload);
        const presentation=projectCanvasLayerPresentation({compiledDocument:doc,elements:fixture.elements,evaluation:result});
        const view=projectCanvasLayerPresentation({compiledDocument:doc,elements:fixture.elements,evaluation:result,hiddenLayerIds:new Set(visible?[]:[presentation.layers.find(l=>l.name==="Guide")!.id])});
        const ids=canvasLayerVisibleElementIds(result.effectiveVisibleElementIds!,view);
        expect(points.map(geo=>ids.has(geo.elementId))).toEqual(xs.map(()=>visible));
        const failedIds = failed.map(iteration => rows[iteration]!.generatedElementId);
        expect(payload.errors?.map(error => error.elementId) ?? []).toEqual(failedIds);
        const diagnostics = publishFor(fixture, payload);
        expect.soft(payload.computedScalarBindings?.some(entry => entry.bindingId === local.id) ?? false).toBe(false);
        expect.soft(diagnostics.scalar).toEqual([]);
        expect.soft(diagnostics.geometry).toEqual(failedIds.map(elementId => expect.objectContaining({
          elementId, statementIndex: 4, origin: "runtime", sourceRevision: doc.statements[4]!.sourceRevision,
          message: expect.stringContaining("0での除算"),
          navigationTarget: { kind: "element", elementId: templateId },
          physicalSpan: { sourceRevision: doc.statements[4]!.sourceRevision, segments: [{ from, to: from + point.length }] }
        })));
      }
    });
    it("keeps a binder-independent literal local to each ordinary for frame", async () => {
      const fixture = fixtureFromSource([
        "nui 1", "for i in range(min: 0, max: 1, step: 1) {",
        "  const Width: number = 7", "  point P = coordinate(x: Width, y: i)", "}"
      ].join("\n"));
      const doc = fixture.compiled!.doc;
      expect(fixture.compiled!.diagnostics.filter(d => d.severity === "error")).toEqual([]);
      const options = optionsFor(fixture);
      const input = buildRustEvaluationInput(fixture.elements, options);
      expect(input.bindingVersions).toBeUndefined();
      const local = doc.bindingAnalysis!.catalog.bindings.find(binding => binding.name === "Width")!;
      const declaration = input.scalarProgram?.statements.find(statement => statement.bindingId === local.id);
      expect(declaration?.scopeId).toMatch(/^for:/);
      expect(declaration?.declaration.initializer).toMatchObject({ kind: "numberLiteral", value: 7 });
      const templateId = doc.statementMap.elementIdByStatementIndex.get(3)!;
      const groupId = doc.statementMap.elementIdByStatementIndex.get(1)!;
      for (const [engine, payload] of [
        ["TS", evaluateElementsReferencePayload(fixture.elements, options)],
        ["Rust stdio", await rustStdio!.evaluateInput(input)]
      ] as const) {
        const rows = payload.forGroupGeneratedRows ?? [];
        expect(rows.map(row => [row.templateElementId, row.occurrencePath]), engine).toEqual([0, 1].map(iterationIndex =>
          [templateId, [{ templateForGroupId: groupId, iterationIndex }]]));
        const result = evaluationPayloadToResult(payload);
        expect(rows.map(row => result.computedGeometry.get(row.generatedElementId)), engine).toEqual([
          expect.objectContaining({ kind: "point", x: 7, y: 0 }),
          expect.objectContaining({ kind: "point", x: 7, y: 1 })
        ]);
        expect(rows.every(row => result.effectiveVisibleElementIds?.has(row.generatedElementId)), engine).toBe(true);
        expect(result.errors, engine).toEqual([]);
        expect(publishFor(fixture, payload), engine).toEqual({ scalar: [], geometry: [] });
        expect.soft(result.computedScalarBindings?.get(local.id), engine + ": literal local must not be published").toBeUndefined();
      }
    });
    it("retains true non-local failures and successful document bindings", async () => {
      const fixture = fixtureFromSource([
        "nui 1", "const Good: number = 21", "const Bad: number = 1 / (Good - Good)",
        "point Failed = coordinate(x: Bad, y: 0)", "point Healthy = coordinate(x: Good, y: 0)"
      ].join("\n"));
      const doc = fixture.compiled!.doc;
      expect(fixture.compiled!.diagnostics.filter(d => d.severity === "error")).toEqual([]);
      const options = optionsFor(fixture);
      const input = buildRustEvaluationInput(fixture.elements, options);
      const good = doc.bindingAnalysis!.catalog.bindings.find(binding => binding.name === "Good")!.id;
      const bad = doc.bindingAnalysis!.catalog.bindings.find(binding => binding.name === "Bad")!.id;
      for (const payload of [evaluateElementsReferencePayload(fixture.elements, options), await rustStdio!.evaluateInput(input)]) {
        const result = evaluationPayloadToResult(payload);
        expect(result.computedScalarBindings?.get(good)).toMatchObject({ status: "ok", value: { value: 21 } });
        expect(result.computedScalarBindings?.get(bad)).toMatchObject({ status: "error", issueCode: "evaluation-divide-by-zero" });
        expect(publishFor(fixture, payload).scalar).toEqual(expect.arrayContaining([
          expect.objectContaining({ bindingId: bad, code: "evaluation-divide-by-zero" })
        ]));
      }
    });
    it.each(["value", '"${value}"'])("keeps the ordinary string alias in the frame: %s", async (text) => {
      const fixture = fixtureFromSource([
        "nui 1", 'const item: string = "outer"', 'const Items: string[] = ["alpha", "omega"]',
        'for item in Items {', '  const value: string = item',
        `  text ItemLabel = label(text: ${text}, anchor: none, size: 3)`, '}',
        'text OuterLabel = label(text: item, anchor: none, size: 3)'
      ].join("\n"), true);
      expect(fixture.compiled!.diagnostics.filter(d => d.severity === "error")).toEqual([]);
      const options = optionsFor(fixture);
      const input = buildRustEvaluationInput(fixture.elements, options);
      expect(input.bindingVersions).toBeUndefined();
      const bindings = fixture.compiled!.doc.bindingAnalysis!.catalog.bindings;
      const alias = bindings.find(b => b.name === "value")!;
      const binder = bindings.find(b => b.name === "item" && b.kind === "iteration")!;
      const statement = input.scalarProgram?.statements.find(entry => entry.bindingId === alias.id);
      expect(statement?.scopeId).toMatch(/^for:/);
      expect(statement?.declaration.initializer).toMatchObject({ kind: "reference", bindingId: binder.id });
      for (const payload of [evaluateElementsReferencePayload(fixture.elements, options), await rustStdio!.evaluateInput(input)]) {
        const output = evaluationPayloadToResult(payload);
        const rows = output.forGroupGeneratedRows ?? [];
        expect(rows.map(row => row.iterationIndex)).toEqual([0, 1]);
        expect(rows.map(row => output.computedGeometry.get(row.generatedElementId))).toEqual([
          expect.objectContaining({ text: "alpha" }), expect.objectContaining({ text: "omega" })
        ]);
        const outer = fixture.elements.find(element => element.name === "OuterLabel")!;
        expect(output.computedGeometry.get(outer.id)).toMatchObject({ text: "outer" });
        expect(output.computedScalarBindings?.has(alias.id) ?? false).toBe(false);
        expect(output.errors).toEqual([]);
        expect(publishFor(fixture, payload)).toEqual({ scalar: [], geometry: [] });
      }
    });
    it.each(cases)("$name", async ({ name, body, points, frames, ordered = false, dividesByZero = false, errorCount = 2 }) => {
      const fixture = fixtureFromSource(body.startsWith("nui 1") ? body : "nui 1\n" + body,
        name === "local declaration keeps document geometry lookup" ? true : undefined);
      expect(fixture.compiled!.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
      const options = optionsFor(fixture);
      const input = buildRustEvaluationInput(fixture.elements, options);
      expect(Boolean(input.bindingVersions)).toBe(ordered);
      expect(Boolean(input.scalarProgram)).toBe(!ordered);
      expect(input.inspectionSelector).toBeUndefined();

      const resolvedLocalIds = input.scalarProgram?.statements
        .filter(statement => statement.scopeId.startsWith("for:"))
        .map(statement => statement.bindingId) ?? [];
      // Derive only the authored IDs from the compiler. Each fixture
      // independently states which point or failure belongs to every frame.
      // Geometry/error order and symmetric multisets cannot prove ownership.
      const pointLoops = fixture.elements.flatMap(loop => {
        if (loop.type !== "forGroup") return [];
        const templates = fixture.elements.filter(element => element.type === "freePoint" && element.parentGroupId === loop.id);
        if (templates.length === 0) return [];
        expect(templates).toHaveLength(1);
        return [{ loop, template: templates[0]! }];
      });
      expect(pointLoops).toHaveLength(frames.length);
      const expectedByFrame = pointLoops.flatMap(({ loop, template }, loopIndex) =>
        frames[loopIndex]!.map((point, iterationIndex) => ({
          point,
          row: {
            forGroupId: loop.id,
            templateElementId: template.id,
            generatedElementId: `${template.id}@${loop.id}:${iterationIndex}`,
            iterationIndex,
            occurrencePath: [{ templateForGroupId: loop.id, iterationIndex }],
            variableName: "i",
            variableValue: iterationIndex
          }
        }))
      );
      const results = [
        ["TypeScript", evaluateElementsReferencePayload(fixture.elements, options)],
        ["Rust stdio", await rustStdio!.evaluateInput(input)]
      ] as const;
      for (const [engine, result] of results) {
        const generatedPoints = result.computedGeometry
          .filter(point => point.kind === "point")
          .map(point => [point.x, point.y] as const)
          .sort((left, right) => left[0] - right[0] || left[1] - right[1]);
        expect(generatedPoints, engine).toEqual(points);
        if (dividesByZero) {
          expect(result.errors, engine).toHaveLength(errorCount);
          expect(result.errors?.every(error => error.message.includes("0での除算")), engine).toBe(true);
        } else {
          expect(result.errors ?? [], engine).toEqual([]);
        }
        const pointRows = (result.forGroupGeneratedRows ?? []).filter(row => row.elementType === "freePoint");
        expect(pointRows, engine).toHaveLength(expectedByFrame.length);
        for (const { row, point } of expectedByFrame) {
          const matchingRows = pointRows.filter(candidate => candidate.forGroupId === row.forGroupId &&
            candidate.templateElementId === row.templateElementId && candidate.iterationIndex === row.iterationIndex);
          expect(matchingRows, engine).toHaveLength(1);
          expect(matchingRows[0], engine).toMatchObject(row);
          const geometry = result.computedGeometry.filter(candidate => candidate.elementId === row.generatedElementId);
          const errors = result.errors?.filter(error => error.elementId === row.generatedElementId) ?? [];
          if (point === null) {
            expect(geometry, engine).toEqual([]);
            expect(errors, engine).toHaveLength(1);
            expect(errors[0]!.message, engine).toContain("0での除算");
          } else {
            expect(errors, engine).toEqual([]);
            expect(geometry, engine).toHaveLength(1);
            expect(geometry[0], engine).toMatchObject({ kind: "point", x: point[0], y: point[1] });
          }
        }
        for (const id of resolvedLocalIds) {
          expect(result.computedScalarBindings?.some(binding => binding.bindingId === id) ?? false, engine)
            .toBe(false);
        }
        if (name === "direct binder control" || name === "ordered route control" ||
            name === "unreferenced failing declaration") {
          expect(publishFor(fixture, result), engine).toEqual({ scalar: [], geometry: [] });
        }
        if (name === "direct arithmetic failure control") {
          expect(publishFor(fixture, result).geometry.map(diagnostic => diagnostic.elementId), engine)
            .toEqual(expectedByFrame.map(entry => entry.row.generatedElementId));
        }
        if (name === "ordered route failure control") {
          expect(publishFor(fixture, result).geometry, engine).toEqual([]);
        }
      }
    });
  });

  it("#2320 uses only the authored grammar through the ordinary compiler and actual Rust", async () => {
    const source = [
      "nui 1",
      "namespace Pattern {",
      "  line Edge = segment(start: (0, 0), end: (7, 0))",
      "}",
      "module Maker(offset: number) {",
      "  line Edge = segment(start: (offset, 1), end: (offset + 30, 1))",
      "  export { Edge: Edge }",
      "}",
      "instance Right = Maker(offset: 20)",
      "const localLength: number = Pattern::Edge#length",
      "const publicLength: number = Right.Edge#length",
      "point Use = coordinate(x: Right.Edge#end#x, y: localLength)"
    ].join("\n");
    const editor = createNuiLanguageSession(source);
    const importedMember = source.indexOf("Right.Edge#length") + "Right.".length;
    const declaredEdge = source.indexOf("export { Edge: Edge }") + "export { ".length;
    expect(editor.definition(importedMember + 1)).toEqual({
      referenceRange: { from: importedMember, to: importedMember + 4 },
      declarationRange: { from: declaredEdge, to: declaredEdge + 4 }
    });
    const incomplete = source.replace("Right.Edge#length", "Right.Edge#le");
    const completionOffset = incomplete.indexOf("Right.Edge#le") + "Right.Edge#le".length;
    editor.replaceSource(incomplete);
    expect(editor.completion(completionOffset)?.candidates.map(candidate => candidate.label)).toContain("length");
    const fixture = fixtureFromSource(source);
    const use = fixture.elements.find(element => element.name === "Use")!;
    const options = optionsFor(fixture);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const ts = evaluateElementsReferencePayload(fixture.elements, options);
    const rust = await rustStdio!.evaluate(fixture.elements, options);
    for (const payload of [ts, rust]) {
      const result = evaluationPayloadToResult(payload);
      expect(result.errors).toEqual([]);
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "localLength"), 7);
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "publicLength"), 30);
      expect(result.computedGeometry.get(use.id)).toMatchObject({ kind: "point", x: 50, y: 7 });
    }
    for (const [from, old] of [
      ["Pattern::Edge#length", "Pattern.Edge#length"],
      ["Right.Edge#length", "Right::Edge#length"],
      ["Right.Edge#length", "Right.Edge.length"],
      ["Right.Edge#end#x", "Right.Edge#endPoint#x"]
    ]) {
      const text = source.replace(from, old);
      const invalid = compileCanonicalText(regenerateCanonicalFromModel(emptyDocument(), 1), text);
      expect(invalid.status, old).toBe("fatal");
      expect(invalid.diagnostics, old).toContainEqual(expect.objectContaining({ severity: "error" }));
    }
  }, 30000);

  it.each([
    ["original", "", 0, 180, [[0, 0], [3, 0], [7, 0], [10, 0]]],
    ["reversed", "reverse C ()", 180, 0, [[10, 0], [7, 0], [3, 0], [0, 0]]],
    ["translated", "move C (from: (0, 0), to: (2, 5))", 0, 180, [[2, 5], [5, 5], [9, 5], [12, 5]]],
    ["rotated", "move C (from: (0, 0), to: (0, 0), angleDeg: 90)", 90, 270, [[0, 0], [0, 3], [0, 7], [0, 10]]]
  ] as const)("#2365 preserves Bezier geometry and common endpoint values when %s", async (_case, mutation, startAngle, endAngle, controls) => {
    const fixture = fixtureFromSource([
      "nui 1",
      "curve C = bezier(start: (0, 0), end: (10, 0), startAngle: 0, startLength: 3, endAngle: 0, endLength: 3)",
      mutation,
      "const Start: number = C#startAngleDeg",
      "const End: number = C#endAngleDeg",
      "const StartHandle: number = C#startHandleLength",
      "const EndHandle: number = C#endHandleLength",
      "const Length: number = C#length"
    ].join("\n"), true);
    expect(fixture.compiled?.diagnostics).toEqual([]);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const options = optionsFor(fixture);
    const curve = fixture.elements.find(element => element.name === "C")!;
    for (const payload of [evaluateElementsReferencePayload(fixture.elements, options),
      await rustStdio!.evaluate(fixture.elements, options)]) {
      const result = evaluationPayloadToResult(payload);
      expect(result.errors).toEqual([]);
      const geometry = result.computedGeometry.get(curve.id);
      expect(geometry?.kind).toBe("bezierCurve");
      if (geometry?.kind !== "bezierCurve") throw new Error("Expected an evaluated Bézier");
      const { start, control1, control2, end } = geometry.segments[0]!;
      expect(geometry.segments).toHaveLength(1);
      for (const [index, point] of [start, control1, control2, end].entries()) {
        expect(point.x).toBeCloseTo(controls[index]![0]);
        expect(point.y).toBeCloseTo(controls[index]![1]);
      }
      for (const [key, value] of [["Start", startAngle], ["End", endAngle], ["StartHandle", 3], ["EndHandle", 3], ["Length", 10]] as const) {
        expectScalarNumberClose(scalarBindingFor(fixture, payload, key), value);
      }
    }
  }, 30000);

  it("#1661 preserves prior numeric Bezier dependencies in actual Rust and TS", async () => {
    const cases = [
      ["zero drawable", "curve Probe = bezier(start: (0, 0), end: (100, 0), startLength: 0, endLength: .startLength)", 0, 100],
      ["root drawable", "const L: number = 6\ncurve Probe = bezier(start: (0, 0), end: (100, 0), startLength: L, endLength: .startLength * 0.8)", 6, 95.2],
      ["edited root drawable", "const L: number = 10\ncurve Probe = bezier(start: (0, 0), end: (100, 0), startLength: L, endLength: .startLength * 0.8)", 10, 92],
      ["inherited root geometry property", "line startLength = segment(start: (0, 0), end: (12, 0))\ncurve Probe = bezier(start: (0, 0), end: (100, 0), startLength: (startLength#length), endLength: .startLength)", 12, 88],
      ["reversed root value", "const Probe: path = bezier(start: (0, 0), end: (100, 0), endLength: 10, startLength: (.endLength * 0.6))", 6, 90],
      ["Module drawable", "module Build(L: number) {\n  curve Probe = bezier(start: (0, 0), end: (100, 0), startLength: L, endLength: .startLength * 0.8)\n  export { Probe: Probe }\n}\ninstance Use = Build(L: 6)", 6, 95.2],
      ["Module value", "module Build(L: number) {\n  const Probe: path = bezier(start: (0, 0), end: (100, 0), startLength: L, endLength: .startLength * 0.8)\n  export { Probe: Probe }\n}\ninstance Use = Build(L: 6)", 6, 95.2],
      ["Module value branch", "module Build(L: number) {\n  const Probe: path = if (L > 0) { bezier(start: (0, 0), end: (100, 0), startLength: L, endLength: .startLength * 0.8) } else { bezier(start: (0, 0), end: (100, 0)) }\n  export { Probe: Probe }\n}\ninstance Use = Build(L: 6)", 6, 95.2]
    ] as const;
    for (const [name, source, x1, x2] of cases) {
      const fixture = fixtureFromSource(`nui 1\n${source}`, true);
      expect(fixture.compiled?.diagnostics, name).toEqual([]);
      expect(isRustEligibleFixture(fixture), name).toBe(true);
      const options = optionsFor(fixture);
      const input = buildRustEvaluationInput(fixture.elements, options);
      const rust = evaluationPayloadToResult(await rustStdio!.evaluateInput(input));
      const ts = evaluationPayloadToResult(evaluateElementsReferencePayload(fixture.elements, options));
      for (const result of [rust, ts]) {
        expect(result.errors, name).toEqual([]);
        expect(result.geometryValueErrors ?? [], name).toEqual([]);
        const geometries = [...result.computedGeometry.values(), ...[...result.computedGeometryValues?.values() ?? []].map(entry => entry.value)];
        const bezier = geometries.find(value => value.kind === "bezierCurve");
        expect(bezier, name).toBeDefined();
        if (bezier?.kind !== "bezierCurve") continue;
        expect(bezier.segments[0]?.control1.x, name).toBeCloseTo(x1, 9);
        expect(bezier.segments[0]?.control2.x, name).toBeCloseTo(x2, 9);
      }
    }
  }, 30000);


  it("#2268 preserves parent Bezier dependencies and exact cubic controls in persistent Rust and TS", async () => {
    const call = (length: string, knotLength: string) => `bezier(start: (0, 0), end: (0, 0), ` +
      `endAngle: 90, startAngle: .endAngle, startLength: ${length}, endLength: .startLength, ` +
      `intermediates: [knot(point: (10, 0), angle: .endAngle + 180, incoming: ${knotLength}, outgoing: .incoming)])`;
    for (const length of [2.7, 3.5]) {
      const expected = [
        { start: { x: 0, y: 0 }, control1: { x: 0, y: length }, control2: { x: 10, y: length }, end: { x: 10, y: 0 } },
        { start: { x: 10, y: 0 }, control1: { x: 10, y: -length }, control2: { x: 0, y: -length }, end: { x: 0, y: 0 } }
      ];
      const rootControl = `const N: number = ${length}\ncurve Probe = ${call("N", "N")}`;
      const line = `line G = segment(start: (0, 0), end: (${2 * length}, 0))`;
      const mixedKnot = ".startLength / 2 + G#length / 4";
      const rootDependency = `${line}\ncurve Probe = ${call("G#length / 2", mixedKnot)}`;
      const moduleCurve = `module M(L: number) {\n  ${line}\n  curve Probe = ${call("L", mixedKnot)}\n  export { Probe: Probe }\n}\ninstance I = M(L: ${length})`;
      const branch = `module M(L: number) {\n  ${line}\n  const Probe: path = if (L > 0) { ${call("L", mixedKnot)} } else { ` +
        `bezier(start: (0, 0), end: (1, 0)) }\n  export { Probe: Probe }\n}\ninstance I = M(L: ${length})`;
      for (const source of [rootControl, rootDependency, moduleCurve, branch]) {
        const fixture = fixtureFromSource("nui 1\n" + source, true);
        expect(fixture.compiled?.diagnostics, source).toEqual([]);
        expect(isRustEligibleFixture(fixture), source).toBe(true);
        const options = optionsFor(fixture);
        const rust = evaluationPayloadToResult(await rustStdio!.evaluateInput(buildRustEvaluationInput(fixture.elements, options)));
        const ts = evaluationPayloadToResult(evaluateElementsReferencePayload(fixture.elements, options));
        for (const result of [rust, ts]) {
          expect(result.errors, source).toEqual([]);
          expect(result.geometryValueErrors ?? [], source).toEqual([]);
          const curve = [...result.computedGeometry.values(), ...[...result.computedGeometryValues?.values() ?? []]
            .map(entry => entry.value)].find(value => value.kind === "bezierCurve");
          expect(curve?.segments, source).toHaveLength(2);
          curve?.segments.forEach((segment, index) => {
            for (const key of ["start", "control1", "control2", "end"] as const) {
              expect(segment[key].x, source).toBeCloseTo(expected[index]![key].x, 9);
              expect(segment[key].y, source).toBeCloseTo(expected[index]![key].y, 9);
            }
          });
        }
      }
    }
  }, 30000);


  it("#2268 keeps sibling knots independent and propagates an invalid parent expression", async () => {
    const controls = [
      [0, 2, 2, 4], [4, 6, 5, 8], [8, 12, 10, 12]
    ];
    const knots = "intermediates: [knot(point: (4, 0), angle: 0, incoming: .startLength, outgoing: .incoming), " +
      "knot(point: (8, 0), angle: 0, incoming: .startLength + 1, outgoing: .incoming + 1)]";
    for (const divisor of [1, 0]) {
      const fixture = fixtureFromSource(`nui 1\nconst Denominator: number = ${divisor}\n` +
        `curve Probe = bezier(start: (0, 0), end: (12, 0), startLength: 2 / Denominator, ${knots}, endLength: .startLength)`);
      expect(fixture.compiled?.diagnostics).toEqual([]);
      const options = optionsFor(fixture);
      const rust = evaluationPayloadToResult(await rustStdio!.evaluateInput(buildRustEvaluationInput(fixture.elements, options)));
      const ts = evaluationPayloadToResult(evaluateElementsReferencePayload(fixture.elements, options));
      for (const result of [rust, ts]) {
        const curve = [...result.computedGeometry.values()].find(value => value.kind === "bezierCurve");
        if (!divisor) {
          expect(curve).toBeUndefined();
          expect(result.errors).not.toEqual([]);
          expect(result.errors.some(error => error.message.includes("0での除算"))).toBe(true);
        } else {
          expect(result.errors).toEqual([]);
          expect(curve?.segments.map(segment =>
            [segment.start.x, segment.control1.x, segment.control2.x, segment.end.x])).toEqual(controls);
        }
      }
    }
  }, 30000);

  it("#1677 evaluates construction-local numeric inputs through actual Rust and TS", async () => {
    const knotCurve = "bezier(start: (0, 0), end: (100, 0), intermediates: " +
      "[knot(point: (25, 10), angle: 0, incoming: 4, outgoing: .incoming), " +
      "knot(point: (75, 10), outgoing: 8, angle: 0, incoming: .outgoing)])";
    const cases = [
      ["point Probe = coordinate(x: 30, y: .x * 2)", "point", { x: 30, y: 60 }],
      ["const N: number = 7\npoint Base = coordinate(x: 5, y: 7)\npoint Probe = offset(from: Base, dx: N, dy: .dx * 2)", "point", { x: 12, y: 21 }],
      ["const N: number = 9\npoint Base = coordinate(x: 5, y: 7)\npoint Probe = offset(from: Base, dx: N, dy: .dx * 2)", "point", { x: 14, y: 25 }],
      ["const Probe: point = coordinate(x: 10, y: .x * 2)", "point", { x: 10, y: 20 }],
      ["module M() {\n  point Probe = coordinate(x: 30, y: .x * 2)\n  export { Probe: Probe }\n}\ninstance I = M()", "point", { x: 30, y: 60 }],
      ["module M() {\n  const Probe: point = coordinate(x: 30, y: .x * 2)\n  export { Probe: Probe }\n}\ninstance I = M()", "point", { x: 30, y: 60 }],
      ["curve Probe = " + knotCurve, "bezierCurve", { segments: [
        { control2: { x: 21, y: expect.closeTo(10, 9) } }, { control1: { x: 29, y: expect.closeTo(10, 9) }, control2: { x: 67, y: expect.closeTo(10, 9) } }, { control1: { x: 83, y: expect.closeTo(10, 9) } }
      ] }],
      ["module M() {\n  curve Probe = " + knotCurve + "\n  export { Probe: Probe }\n}\ninstance I = M()", "bezierCurve", { segments: [
        { control2: { x: 21, y: expect.closeTo(10, 9) } }, { control1: { x: 29, y: expect.closeTo(10, 9) }, control2: { x: 67, y: expect.closeTo(10, 9) } }, { control1: { x: 83, y: expect.closeTo(10, 9) } }
      ] }],
      ["const Probe: path = " + knotCurve, "bezierCurve", { segments: [
        { control2: { x: 21, y: expect.closeTo(10, 9) } }, { control1: { x: 29, y: expect.closeTo(10, 9) }, control2: { x: 67, y: expect.closeTo(10, 9) } }, { control1: { x: 83, y: expect.closeTo(10, 9) } }
      ] }]
    ] as const;
    for (const [source, kind, expected] of cases) {
      const fixture = fixtureFromSource("nui 1\n" + source);
      expect(fixture.compiled?.diagnostics, source).toEqual([]);
      expect(isRustEligibleFixture(fixture), source).toBe(true);
      const options = optionsFor(fixture);
      const input = buildRustEvaluationInput(fixture.elements, options);
      const rust = evaluationPayloadToResult(await rustStdio!.evaluateInput(input));
      const ts = evaluationPayloadToResult(evaluateElementsReferencePayload(fixture.elements, options));
      for (const result of [rust, ts]) {
        expect(result.errors, source).toEqual([]);
        expect(result.geometryValueErrors ?? [], source).toEqual([]);
        const geometries = [...result.computedGeometry.values(),
          ...[...(result.computedGeometryValues?.values() ?? [])].map(entry => entry.value)];
        expect(geometries.filter(value => value.kind === kind).at(-1), source).toMatchObject(expected);
      }
    }
  }, 30000);

  it("evaluates supplied Module argument references in TS and persistent Rust (#1678)", async () => {
    for (const [width, args, expected] of [
      [100, "width: Input, height: .width * 0.5", { x: 100, y: 50 }],
      [120, "width: Input, height: .width * 0.5", { x: 120, y: 60 }],
      [100, "height: 50, width: .height * 2", { x: 100, y: 50 }]
    ] as const) {
      const fixture = fixtureFromSource(`nui 1
const Input: number = ${width}
module Sample(width: number, height: number) {
  point Probe = coordinate(x: width, y: height)
  export { Probe: Probe }
}
instance sample = Sample(${args})
`);
      expect(fixture.compiled?.diagnostics).toEqual([]);
      expect(isRustEligibleFixture(fixture)).toBe(true);
      const options = optionsFor(fixture);
      const rust = evaluationPayloadToResult(await rustStdio!.evaluateInput(buildRustEvaluationInput(fixture.elements, options)));
      const ts = evaluationPayloadToResult(evaluateElementsReferencePayload(fixture.elements, options));
      for (const result of [rust, ts]) {
        expect(result.errors).toEqual([]);
        expect([...result.computedGeometry.values()].filter(value => value.kind === "point").at(-1)).toMatchObject(expected);
      }
    }
  }, 30000);

  it("evaluates record-local arguments within their own constructor branch (#1678)", async () => {
    const first = "Dimensions(width: Input, height: .width * 0.5)";
    const second = "Dimensions(width: 40, height: .width * 0.5)";
    const cases = [
      [`const Size: Dimensions = if (true) { ${first} } else { ${second} }`, 120, 60],
      [`const Size: Dimensions = if (false) { ${first} } else { ${second} }`, 40, 20],
      [`const Side: choice(left, right) = @left\nconst Size: Dimensions = match Side { @left => ${first} @right => ${second} }`, 120, 60],
      [`const Side: choice(left, right) = @right\nconst Size: Dimensions = match Side { @left => ${first} @right => ${second} }`, 40, 20],
      [`record Container(value: Dimensions)\nconst Holder: Container = Container(value: ${first})`, 120, 60, "Holder.value"]
    ] as const;
    for (const [source, x, y, field = "Size"] of cases) {
      const fixture = fixtureFromSource(`nui 1
record Dimensions(width: number, height: number)
const Input: number = 120
${source}
point Probe = coordinate(x: ${field}.width, y: ${field}.height)
`);
      expect(fixture.compiled?.diagnostics).toEqual([]);
      expect(isRustEligibleFixture(fixture)).toBe(true);
      const options = optionsFor(fixture);
      const rust = evaluationPayloadToResult(await rustStdio!.evaluateInput(buildRustEvaluationInput(fixture.elements, options)));
      const ts = evaluationPayloadToResult(evaluateElementsReferencePayload(fixture.elements, options));
      for (const result of [rust, ts]) {
        expect(result.errors).toEqual([]);
        expect([...result.computedGeometry.values()].filter(value => value.kind === "point").at(-1)).toMatchObject({ x, y });
      }
    }
  }, 30000);

  it("#1678 preserves the original record argument dependency under a later match binder", async () => {
    for (const [outer, shadow] of [[100, 20], [100, 45], [140, 20]] as const) {
      const fixture = fixtureFromSource(`nui 1
record Dimensions(width: number, height: number)
const Input: number = ${outer}
const Optional: number? = ${shadow}
const Size: Dimensions = Dimensions(width: Input, height: match Optional { none => 0 some Input => .width })
point Probe = coordinate(x: Size.width, y: Size.height)
point Literal = coordinate(x: ${outer}, y: ${outer})
`);
      const doc = fixture.compiled!.doc;
      const bindings = doc.bindingAnalysis!.catalog.bindings;
      const height = bindings.find(binding => binding.name === "Size.height")!;
      const input = bindings.find(binding => binding.name === "Input")!;
      expect(doc.typedDependencyGraph?.edges).toContainEqual(expect.objectContaining({
        from: expect.objectContaining({ kind: "binding", id: height.id }),
        to: expect.objectContaining({ kind: "binding", id: input.id }),
        requiredness: "conditional"
      }));
      const options = optionsFor(fixture);
      expect(isRustEligibleFixture(fixture)).toBe(true);
      const rust = evaluationPayloadToResult(await rustStdio!.evaluateInput(buildRustEvaluationInput(fixture.elements, options)));
      const ts = evaluationPayloadToResult(evaluateElementsReferencePayload(fixture.elements, options));
      for (const result of [rust, ts]) {
        expect(result.errors).toEqual([]);
        for (const name of ["Probe", "Literal"]) {
          const point = fixture.elements.find(element => element.name === name)!;
          expect(result.computedGeometry.get(point.id)).toMatchObject({ x: outer, y: outer });
        }
      }
    }
  }, 30000);

  it("#1678 retains an enclosing match binder across local argument lowering", async () => {
    for (const [optional, x, y, field] of [
      ["20", 20, 20, ".width"],
      ["45", 45, 45, ".width"],
      ["none", 0, 0, ".width"],
      ["20", 20, 65, "match Inner { none => .width some Input => .width + Input }"]
    ] as const) {
      const fixture = fixtureFromSource(`nui 1
record Dimensions(width: number, height: number)
const Optional: number? = ${optional}
const Inner: number? = 45
const Size: Dimensions = match Optional { none => Dimensions(width: 0, height: 0) some Input => Dimensions(width: Input, height: ${field}) }
const ControlHeight: number = match Optional { none => 0 some Value => Value${y !== x ? " + 45" : ""} }
point Probe = coordinate(x: Size.width, y: Size.height)
point Control = coordinate(x: ${x}, y: ControlHeight)
`);
      expect(isRustEligibleFixture(fixture)).toBe(true);
      const options = optionsFor(fixture);
      const rust = evaluationPayloadToResult(await rustStdio!.evaluateInput(buildRustEvaluationInput(fixture.elements, options)));
      const ts = evaluationPayloadToResult(evaluateElementsReferencePayload(fixture.elements, options));
      for (const result of [rust, ts]) {
        expect(result.errors).toEqual([]);
        for (const name of ["Probe", "Control"]) {
          const point = fixture.elements.find(element => element.name === name)!;
          expect(result.computedGeometry.get(point.id)).toMatchObject({ x, y });
        }
      }
    }
  }, 30000);

  it("#1705 gives the formal Rust oracle for three Bezier handle positions", async () => {
    const samples = [
      [25, 0, "100"], [35, 10, "100.569"], [45, 20, "102.067"], [55, 30, "104.383"]
    ] as const;
    for (const [x, y, display] of samples) {
      const fixture = fixtureFromSource([
        "nui 1",
        "point A = coordinate(x: 0, y: 0)",
        "point B = coordinate(x: 100, y: 0)",
        `curve Bend = bezier(start: A, startAngle: ${Math.atan2(y, x) * 180 / Math.PI}, startLength: ${Math.hypot(x, y)}, end: B, endAngle: 0, endLength: 20)`,
        "const Current: number = Bend#length",
        "const Target: number = 120",
        'text Readout = label(text: "direct=${Bend#length} current=${Current} target=${Target}", anchor: (0, -20), size: 3)'
      ].join("\n"), true);
      expect(fixture.compiled?.diagnostics).toEqual([]);
      expect(isRustEligibleFixture(fixture)).toBe(true);
      const input = buildRustEvaluationInput(fixture.elements, optionsFor(fixture));
      const rust = evaluationPayloadToResult(await rustStdio!.evaluateInput(input));
      const label = fixture.elements.find(element => element.name === "Readout")!;
      expect(rust.errors).toEqual([]);
      expect(rust.computedGeometry.get(label.id)).toMatchObject({
        kind: "text", text: `direct=${display} current=${display} target=120`
      });
    }
  }, 30000);

  it("#1705 checks the zero, signed negative and intermediate Canvas oracles with actual Rust", async () => {
    for (const [name, control] of Object.entries(issue1705AuthoredHandleOracle)) {
      const fixture = fixtureFromSource(control.source, true);
      expect(fixture.compiled?.diagnostics, name).toEqual([]);
      expect(isRustEligibleFixture(fixture), name).toBe(true);
      const input = buildRustEvaluationInput(fixture.elements, optionsFor(fixture));
      const rust = evaluationPayloadToResult(await rustStdio!.evaluateInput(input));
      expect(rust.errors, name).toEqual([]);
      const label = fixture.elements.find(element => element.name === "Readout")!;
      expect.soft(rust.computedGeometry.get(label.id), name).toMatchObject({ kind: "text", text: control.expected });
    }
  }, 30000);

  it("#1704 preserves the nearest geometry identity in a label with or without const dependencies", async () => {
    for (const [front, back, includeConst, backFirst] of [
      [10, 20, true, false],
      [10, 20, false, false],
      [10, 40, true, false],
      [30, 20, false, false],
      [10, 20, true, true]
    ] as const) {
      const frontGroup = ["namespace Front {", `  line Edge = segment(start: (0, 0), end: (${front}, 0))`, "}"];
      const backGroup = [
        "namespace Back {",
        `  line Edge = segment(start: (0, 0), end: (${back}, 0))`,
        ...(includeConst ? ["  const via_const: number = Edge#length"] : []),
        includeConst
          ? '  text Probe = label(text: "direct=${Edge#length} const=${via_const}", anchor: (0, 10), size: 3)'
          : '  text Probe = label(text: "direct=${Edge#length}", anchor: (0, 10), size: 3)',
        "}"
      ];
      const fixture = fixtureFromSource(["nui 1", ...(backFirst ? [...backGroup, ...frontGroup] : [...frontGroup, ...backGroup])].join("\n"), true);
      expect(fixture.compiled?.diagnostics).toEqual([]);
      expect(isRustEligibleFixture(fixture)).toBe(true);
      const compiled = fixture.compiled!.doc;
      const backNamespace = compiled.sourceLexicalNamespace!.allDeclarations.find(d=>d.kind==="namespace"&&d.name==="Back")!;
      const edgeDecl = compiled.sourceLexicalNamespace!.allDeclarations.find(d=>d.name==="Edge"&&d.scopeId===`namespace:${backNamespace.statementId}`)!;
      const edge = fixture.elements.find(e=>e.id===compiled.statementMap.elementIdByStatementIndex.get(edgeDecl.statementIndex))!;
      const probe = fixture.elements.find(element => element.name === "Probe")!;
      const options = optionsFor(fixture);
      const input = buildRustEvaluationInput(fixture.elements, options);
      const expected = includeConst ? `direct=${back} const=${back}` : `direct=${back}`;
      const ts = evaluationPayloadToResult(evaluateElementsReferencePayload(fixture.elements, options));
      const rust = evaluationPayloadToResult(await rustStdio!.evaluateInput(input));
      for (const [engine, result] of [["TypeScript", ts], ["Rust stdio", rust]] as const) {
        expect.soft(result.errors, engine).toEqual([]);
        expect.soft(result.computedGeometry.get(probe.id), engine).toMatchObject({ kind: "text", text: expected });
      }

      const doc = fixture.compiled!.doc;
      const producerHole = Array.from(doc.textTemplates?.values() ?? []).flatMap(template => template.segments)
        .find(segment => segment.kind === "hole");
      const wireHole = input.textTemplates?.find(entry => entry.elementId === probe.id)?.segments.find(segment => segment.kind === "hole");
      const canonical = { kind: "geometryProperty", elementId: edge.id, property: "length", stagePath: ["final"] };
      expect.soft(producerHole, "compiled hole").toMatchObject({ holeKind: "number", expression: canonical });
      expect.soft(wireHole, "actual Rust wire").toMatchObject({ holeKind: "number", expression: canonical });
      const edges = doc.typedDependencyGraph?.edges.filter(e => e.from.kind === "element" && e.from.id === probe.id && e.kind === "geometry-property");
      expect.soft(edges, "direct template edge regardless of const").toEqual([
        expect.objectContaining({
          to: expect.objectContaining({ kind: "geometry-stage", ownerId: edge.id, stagePath: ["final"] }),
          requiredness: "required"
        })
      ]);
    }
  }, 30000);

  it("#1704 resolves forward shadows and preserves before/after stages in arithmetic label holes", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "line AB = segment(start: (1, 0), end: (11, 0))",
      "namespace Outer {",
      "  line AB = segment(start: (2, 0), end: (32, 0))",
      "  namespace Inner {",
      '    text Probe = label(text: "near=${AB#length + 5} x=${AB#start#x} outer=${::Outer::AB#length} root=${::AB#length} pure=${2+3}", anchor: (0, 10), size: 3)',
      "    line AB = segment(start: (3, 0), end: (23, 0))",
      "  }",
      "}",
      "line Stage = segment(start: (0, 0), end: (10, 0))",
      "const BeforeLength: number = Stage#length",
      'text Before = label(text: "${Stage#length}=${BeforeLength}", anchor: (0, 20), size: 3)',
      "move Stage(from: (0, 0), to: (10, 0), scale: 2)",
      "const AfterLength: number = Stage#length",
      'text After = label(text: "${Stage#length}=${AfterLength}", anchor: (0, 30), size: 3)'
    ].join("\n"), true);
    expect(fixture.compiled?.diagnostics).toEqual([]);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const options = optionsFor(fixture);
    const target = fixture.elements.find(element => element.name === "Stage")!;
    const input = buildRustEvaluationInput(fixture.elements, options);
    const typedEdges = fixture.compiled!.doc.typedDependencyGraph!.edges;
    const ts = evaluationPayloadToResult(evaluateElementsReferencePayload(fixture.elements, options));
    const rust = evaluationPayloadToResult(await rustStdio!.evaluateInput(input));
    for (const [engine, result] of [["TypeScript", ts], ["Rust stdio", rust]] as const) {
      expect(result.errors, engine).toEqual([]);
      for (const [name, expected] of [
        ["Probe", "near=25 x=3 outer=30 root=10 pure=5"],
        ["Before", "10=10"],
        ["After", "20=20"]
      ] as const) {
        const textId = fixture.elements.find(element => element.name === name)!.id;
        expect(result.computedGeometry.get(textId), engine).toMatchObject({ kind: "text", text: expected });
      }
    }
    for (const [name, stage] of [["Before", "base"], ["After", options.transformationRecipes![0]!.stageName!]] as const) {
      const textId = fixture.elements.find(element => element.name === name)!.id;
      const hole = input.textTemplates?.find(entry => entry.elementId === textId)?.segments.find(segment => segment.kind === "hole");
      expect(hole).toMatchObject({ holeKind: "number", expression: { kind: "geometryProperty", elementId: target.id, stagePath: [stage] } });
      expect(typedEdges).toContainEqual(expect.objectContaining({
        kind: "geometry-property",
        from: expect.objectContaining({ kind: "element", id: textId }),
        to: expect.objectContaining({ kind: "geometry-stage", ownerId: target.id, stagePath: [stage] }),
        requiredness: "required"
      }));
    }
  }, 30000);

  it("#1704 keeps layer-hidden properties readable and distinguishes failed geometry under lazy dependencies", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "layer HiddenLayer",
      "line Hidden in HiddenLayer = segment(start: (0, 0), end: (12, 0))",
      "line Disabled = segment(start: (0, 0), end: (1 / 0, 0))",
      "const chooseDisabled: boolean = Hidden#length < 0",
      "const Selected: number = if (chooseDisabled) { Disabled#length } else { Hidden#length + 1 }",
      'text VisibleLabel = label(text: "${Hidden#length}", anchor: (0, 10), size: 3)',
      'text ConditionalLabel = label(text: "${Selected}", anchor: (0, 20), size: 3)',
      'text BlockedLabel = label(text: "${Disabled#length}", anchor: (0, 30), size: 3)',
      "line Disjoint = segment(start: (30, 0), end: (40, 0))",
      "line Broken = join(paths: [Hidden, Disjoint], closed: false)",
      'text FailedLabel = label(text: "${Broken#length}", anchor: (0, 40), size: 3)'
    ].join("\n"), true);
    expect(fixture.compiled?.diagnostics).toEqual([]);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const options = optionsFor(fixture);
    const id = (name: string) => fixture.elements.find(element => element.name === name)!.id;
    const doc = fixture.compiled!.doc;
    const selected = doc.bindingAnalysis!.catalog.bindings.find(binding => binding.name === "Selected")!;
    const disabledEdges = doc.typedDependencyGraph!.edges.filter(edge =>
      edge.from.kind === "binding" && edge.from.id === selected.id &&
      edge.to.kind === "geometry-stage" && edge.to.ownerId === id("Disabled"));
    expect(disabledEdges).toEqual([expect.objectContaining({ kind: "geometry-property", requiredness: "conditional" })]);
    const ts = evaluationPayloadToResult(evaluateElementsReferencePayload(fixture.elements, options));
    const rust = evaluationPayloadToResult(await rustStdio!.evaluate(fixture.elements, options));
    for (const [engine, result] of [["TypeScript", ts], ["Rust stdio", rust]] as const) {
      const layer=projectCanvasLayerPresentation({compiledDocument:doc,elements:fixture.elements,evaluation:result});
      const hidden=projectCanvasLayerPresentation({compiledDocument:doc,elements:fixture.elements,evaluation:result,hiddenLayerIds:new Set([layer.layers.find(l=>l.name==="HiddenLayer")!.id])});
      expect(canvasLayerVisibleElementIds(result.effectiveVisibleElementIds!,hidden).has(id("Hidden")),engine).toBe(false);
      expect(result.computedGeometry.get(id("VisibleLabel")), engine).toMatchObject({ kind: "text", text: "12" });
      expect(result.computedGeometry.get(id("ConditionalLabel")), engine).toMatchObject({ kind: "text", text: "13" });
      for (const name of ["BlockedLabel", "FailedLabel"]) {
        expect(result.computedGeometry.has(id(name)), engine).toBe(false);
        expect(result.errors, engine).toContainEqual(expect.objectContaining({
          elementId: id(name), message: expect.stringContaining("evaluation-geometry-property-unavailable")
        }));
      }
      expect(result.errors.map(error => error.elementId).sort(), engine)
        .toEqual([id("Disabled"), id("BlockedLabel"), id("Broken"), id("FailedLabel")].sort());
    }
  }, 30000);

  describe("#2240 exact root typed label holes over real Rust stdio", () => {
    const collection = ["const numbers: number[] = [10, 20, 30]", "const i: number = 0"];
    const records = ["record Inner(x: number)", "record Box(inner: Inner?)"];
    const present = [...records, "const inner: Inner = Inner(x: 7)", "const aliased: Box = Box(inner: inner)"];
    const absent = [...records, "const aliased: Box = Box(inner: none)"];
    const point = ["point A = coordinate(x: 12, y: 4)", "const p: point = A"];
    const geometryText = (source: string[]) => fixtureFromSource(["nui 1", ...source].join("\n"), true);
    const label = (value: string) => `text T = label(text: "${value}", anchor: none, size: 3)`;
    it.each([
      ["T1 relative", collection, "${numbers[i + 1]} ${numbers.length}", "20 3", "array"],
      ["T1 absolute", collection, "${::numbers[::i + 1]} ${::numbers.length}", "20 3", "array"],
      ["T2 present relative", present, "${aliased.inner?.x ?? 0}", "7", "optional"],
      ["T2 present absolute", present, "${::aliased.inner?.x ?? 0}", "7", "optional"],
      ["T2 none relative", absent, "${aliased.inner?.x ?? 0}", "0", "optional"],
      ["T2 none absolute", absent, "${::aliased.inner?.x ?? 0}", "0", "optional"],
      ["T3 immutable", point, "${p#x} ${::p#x}", "12 12", "point"],
      ["T3 immutable line", ["line L = segment(start: (0, 0), end: (5, 0))", "const saved: line = L"], "${saved#length}", "5", "control"],
      ["T1 const control", [...collection, "const selected: number = numbers[i + 1]", "const count: number = numbers.length"],
        "${selected} ${count}", "20 3", "control"],
      ["T4 ordinary drawable", ["point A = coordinate(x: 12, y: 4)"], "${A#x}", "12", "control"]
    ] as const)("%s", async (_name, declarations, value, expected, mode) => {
      const fixture = geometryText([...declarations, label(value)]);
      expect(fixture.compiled?.diagnostics).toEqual([]);
      expect(isRustEligibleFixture(fixture)).toBe(true);
      const options = optionsFor(fixture);
      const input = buildRustEvaluationInput(fixture.elements, options);
      const text = fixture.elements.find(element => element.type === "text" && element.name === "T");
      expect(text).toBeDefined();
      const segments = input.textTemplates?.find(template => template.elementId === text!.id)?.segments.filter(s => s.kind === "hole");
      const bindings = fixture.compiled!.doc.bindingAnalysis?.catalog.bindings ?? [];
      if (mode === "array") {
        const canonical = fixture.compiled!.doc.statements.findIndex(s => s.kind === "typedDeclaration" && s.name === "numbers");
        const arrayId = fixture.compiled!.doc.statementMap?.statementIdByStatementIndex?.get(canonical);
        const i = bindings.find(b => b.name === "i")?.id;
        expect(arrayId).toBeDefined();
        expect(i).toBeDefined();
        expect(fixture.compiled!.doc.typedDependencyGraph?.edges).toContainEqual(expect.objectContaining({
          kind: "template-hole", from: expect.objectContaining({ kind: "element", id: text!.id }),
          to: expect.objectContaining({ kind: "binding", id: i }), requiredness: "required"
        }));
        expect(segments).toMatchObject([
          { holeKind: "number", expression: { kind: "collectionIndex", collectionValueId: arrayId,
            index: { kind: "binary", left: { kind: "reference", bindingId: i }, right: { kind: "numberLiteral", value: 1 } } } },
          { holeKind: "number", expression: { kind: "geometryProperty", collectionValueId: arrayId, property: "length" } }
        ]);
      } else if (mode === "optional") {
        const expectedIds = ["Box", "Inner"].map(name => {
          const statement = fixture.compiled!.doc.statements.findIndex(s => s.kind === "recordDefinition" && s.name === name);
          return fixture.compiled!.doc.statementMap?.statementIdByStatementIndex?.get(statement);
        });
        expect(expectedIds.every(Boolean)).toBe(true);
        expect(segments).toMatchObject([{ holeKind: "number", expression: { kind: "binary", operator: "??",
          left: { kind: "optionalMember", target: { kind: "recordField",
            field: { fieldPath: expectedIds.map(id => ({ recordStatementId: id, fieldIndex: 0 })) } } } } }]);
      } else if (mode === "point") {
        const pointIndex = fixture.compiled!.doc.statements.findIndex(s => s.kind === "typedDeclaration" && s.name === "p");
        const pointId = fixture.compiled!.doc.statementMap?.statementIdByStatementIndex?.get(pointIndex);
        expect(pointId).toBeDefined();
        expect(segments).toMatchObject([0,1].map(() => ({ holeKind: "number", expression: { kind: "geometryProperty",
          elementId: null, property: "x", geometryValueOccurrence: { sourceStatementId: pointId, instancePath: [] } } })));
      }
      for (const payload of [evaluateElementsReferencePayload(fixture.elements, options), await rustStdio!.evaluateInput(input)]) {
        const result = evaluationPayloadToResult(payload);
        expect(result.errors).toEqual([]);
        expect(result.computedGeometry.get(text!.id)).toMatchObject({ kind: "text", text: expected });
      }
    });

    const verifySeparateConstLabel = async (source: string[], names: string[], expected: string) => {
      const fixture = geometryText([...source, label(names.map(name => '${' + name + '}').join(" "))]);
      expect(fixture.compiled?.diagnostics).toEqual([]);
      expect(isRustEligibleFixture(fixture)).toBe(true);
      const id = fixture.elements.find(e => e.type === "text" && e.name === "T")!.id;
      const bindings = fixture.compiled!.doc.bindingAnalysis!.catalog.bindings;
      const options = optionsFor(fixture);
      const input = buildRustEvaluationInput(fixture.elements, options);
      const holes = input.textTemplates?.find(t => t.elementId === id)?.segments.filter(s => s.kind === "hole");
      expect(holes).toMatchObject(names.map(name => ({ kind: "hole", expression: {
        kind: "reference", bindingId: bindings.find(b => b.name === name)!.id
      } })));
      for (const payload of [evaluateElementsReferencePayload(fixture.elements, options), await rustStdio!.evaluateInput(input)]) {
        const result = evaluationPayloadToResult(payload);
        expect(result.errors).toEqual([]);
        expect(result.computedGeometry.get(id)).toMatchObject({ kind: "text", text: expected });
      }
    };

    it.each([["relative", "", 0, "11"], ["absolute", "::", 1, "29"]] as const)(
      "T1 binding-backed indexed member and length have distinct prerequisites (%s)", async (_name, prefix, ordinal, selected) => {
        const source = [
          "const first: number = 11", "const second: number = 29",
          "const numbers: number[] = [first, second]", `const i: number = ${ordinal}`
        ];
        const f = geometryText([
          ...source, label('${' + prefix + 'numbers[' + prefix + 'i]}'),
          'text Length = label(text: "${' + prefix + 'numbers.length}", anchor: none, size: 3)'
        ]);
        expect(f.compiled?.diagnostics).toEqual([]);
        expect(isRustEligibleFixture(f)).toBe(true);
        const doc = f.compiled!.doc;
        const identity = (name: string) => doc.statementMap!.statementIdByStatementIndex!.get(
          doc.statements.findIndex(s => s.kind === "typedDeclaration" && s.name === name))!;
        const binding = (name: string) => doc.bindingAnalysis!.catalog.bindings.find(b => b.name === name)!.id;
        const id = (name: string) => f.elements.find(e => e.type === "text" && e.name === name)!.id;
        const options = optionsFor(f);
        const input = buildRustEvaluationInput(f.elements, options);
        const numberArray = identity("numbers");
        const indexBinding = binding("i");
        expect(input.scalarProgram?.collectionValues?.find(c => c.valueId === numberArray)).toMatchObject({
          kind: "literal", members: ["first", "second"].map(name => ({ kind: "binding", bindingId: binding(name) }))
        });
        expect(input.textTemplates?.find(t => t.elementId === id("T"))?.segments).toMatchObject([
          { kind: "hole", expression: { kind: "collectionIndex", collectionValueId: numberArray,
            index: { kind: "reference", bindingId: indexBinding } } }
        ]);
        expect(input.textTemplates?.find(t => t.elementId === id("Length"))?.segments).toMatchObject([
          { kind: "hole", expression: { kind: "geometryProperty", collectionValueId: numberArray, property: "length" } }
        ]);
        const edges = input.scalarExpressionPayload?.conditionalDependencyGraph?.edges;
        expect(edges).toBeDefined();
        expect(edges?.filter(e => e.from.id === id("Length"))).toEqual([]);
        const indexed = edges?.filter(e => e.from.id === id("T")) ?? [];
        expect(indexed).toHaveLength(3);
        expect(indexed.find(e => e.to.id === indexBinding)).toMatchObject({
          kind: "template-hole", requiredness: "required"
        });
        for (const [member, index] of [["first", 0], ["second", 1]] as const) {
          expect(indexed.find(e => e.to.id === binding(member))).toMatchObject({
            kind: "template-hole", requiredness: "conditional",
            activation: { guards: [{ branch: "then", controllerExpression: {
              kind: "binary", operator: "==", left: { kind: "reference", bindingId: indexBinding },
              right: { kind: "numberLiteral", value: index }
            } }] }
          });
        }
        for (const p of [evaluateElementsReferencePayload(f.elements, options), await rustStdio!.evaluateInput(input)]) {
          const r = evaluationPayloadToResult(p);
          expect(r.errors).toEqual([]);
          expect(r.computedGeometry.get(id("T"))).toMatchObject({ kind: "text", text: selected });
          expect(r.computedGeometry.get(id("Length"))).toMatchObject({ kind: "text", text: "2" });
        }
        await verifySeparateConstLabel([
          ...source, `const selected: number = ${prefix}numbers[${prefix}i]`,
          `const count: number = ${prefix}numbers.length`
        ], ["selected", "count"], selected + " 2");
      }
    );

    it.each([[true, "", "7"], [false, "::", "80"]] as const)(
      "T2 exact authored receiver and optional field proof with present=%s", async (hasPresent, prefix, expected) => {
        const source = [
          ...records, "const field: number = 7", "const inner: Inner = Inner(x: field)",
          "const other: Inner = Inner(x: 71)", "const decoy: Box = Box(inner: other)",
          `const aliased: Box = Box(inner: ${hasPresent ? "inner" : "none"})`, "const fallback: number = 80"
        ];
        const f = geometryText([
          ...source, label('${' + prefix + 'aliased.inner?.x ?? fallback}'),
          'text Decoy = label(text: "${decoy.inner?.x ?? fallback}", anchor: none, size: 3)'
        ]);
        expect(f.compiled?.diagnostics).toEqual([]);
        expect(isRustEligibleFixture(f)).toBe(true);
        const doc = f.compiled!.doc;
        const statement = (name: string) => doc.statements.findIndex(s =>
          (s.kind === "typedDeclaration" || s.kind === "recordDefinition") && s.name === name);
        const identity = (name: string) => doc.statementMap!.statementIdByStatementIndex!.get(statement(name))!;
        const fieldPath = ["Box", "Inner"].map(name => ({ recordStatementId: identity(name), fieldIndex: 0 }));
        const receiverId = "record-value:" + JSON.stringify([[], identity("aliased")]);
        const projectionId = "record-field-collection:" + JSON.stringify([
          receiverId, "path", fieldPath.map(field => [field.recordStatementId, field.fieldIndex])
        ]);
        const binding = (name: string) => doc.bindingAnalysis!.catalog.bindings.find(b => b.name === name)!.id;
        const fieldBinding = binding("aliased.inner.x");
        const fallbackBinding = binding("fallback");
        const options = optionsFor(f);
        const input = buildRustEvaluationInput(f.elements, options);
        const id = (name: string) => f.elements.find(e => e.type === "text" && e.name === name)!.id;
        const collection = input.bindingVersions?.collectionValues;
        expect(collection?.find(c => c.valueId === receiverId)).toMatchObject({
          kind: "literal", members: [{ kind: "record", typeIdentity: identity("Box"),
            fields: [{ bindingId: fieldBinding, fieldPath }] }]
        });
        expect(collection?.find(c => c.valueId === projectionId)).toMatchObject({
          kind: "recordField", sourceValueId: receiverId,
          field: { recordStatementId: identity("Inner"), fieldIndex: 0, fieldPath }
        });
        const optional = { kind: "optionalMember", target: { kind: "recordField", collectionValueId: projectionId,
          field: { recordStatementId: identity("Inner"), fieldIndex: 0, fieldPath } } };
        expect(input.textTemplates?.find(t => t.elementId === id("T"))?.segments).toMatchObject([
          { kind: "hole", expression: { kind: "binary", operator: "??", left: optional,
            right: { kind: "reference", bindingId: fallbackBinding } } }
        ]);
        const edges = input.scalarExpressionPayload?.conditionalDependencyGraph?.edges.filter(e => e.from.id === id("T"));
        expect(edges).toHaveLength(2);
        expect(edges?.find(e => e.to.id === fieldBinding)).toMatchObject({
          kind: "template-hole", requiredness: "required",
          to: { name: "aliased.inner.x", statementIndex: statement("aliased") }
        });
        expect(edges?.find(e => e.to.id === fallbackBinding)).toMatchObject({
          kind: "template-hole", requiredness: "conditional",
          activation: { guards: [{ branch: "right", controllerExpression: optional }] }
        });
        expect(edges?.some(e => e.to.id === binding("decoy.inner.x"))).toBe(false);
        for (const p of [evaluateElementsReferencePayload(f.elements, options), await rustStdio!.evaluateInput(input)]) {
          const r = evaluationPayloadToResult(p);
          expect(r.errors).toEqual([]);
          expect(r.computedScalarBindings?.get(fieldBinding)).toMatchObject({
            status: "ok", value: hasPresent ? { kind: "number", value: 7 } : { kind: "none" }
          });
          expect(r.computedGeometry.get(id("T"))).toMatchObject({ kind: "text", text: expected });
          expect(r.computedGeometry.get(id("Decoy"))).toMatchObject({ kind: "text", text: "71" });
        }
        await verifySeparateConstLabel([
          ...source, "const relative: number = aliased.inner?.x ?? fallback",
          "const absolute: number = ::aliased.inner?.x ?? ::fallback"
        ], ["relative", "absolute"], expected + " " + expected);
      }
    );

    it("T3 separates immutable point and captured line reads from distinct current drawables", async () => {
      const source = [
        ...point, "point Different = coordinate(x: 84, y: 9)",
        "line L = segment(start: (0, 0), end: (5, 0))", "const saved: line = L",
        "move L(from: (0, 0), to: (100, 0), scale: 2)"
      ];
      const f = geometryText([
        ...source, label("${p#x} ${::p#x} ${Different#x} ${saved#length} ${::saved#length} ${L#length}")
      ]);
      expect(f.compiled?.diagnostics).toEqual([]);
      expect(isRustEligibleFixture(f)).toBe(true);
      const doc = f.compiled!.doc;
      const typed = (name: string, property: string) => ({
        kind: "geometryProperty", elementId: null, property,
        geometryValueOccurrence: { instancePath: [], sourceStatementId: doc.statementMap!.statementIdByStatementIndex!.get(
          doc.statements.findIndex(s => s.kind === "typedDeclaration" && s.name === name)) }
      });
      const ordinary = (name: string, property: string) => ({
        kind: "geometryProperty", property, elementId: f.elements.find(e => e.name === name)!.id
      });
      const id = (name: string) => f.elements.find(e => e.type === "text" && e.name === name)!.id;
      const options = optionsFor(f);
      const input = buildRustEvaluationInput(f.elements, options);
      const expressions = (name: string) => input.textTemplates?.find(t => t.elementId === id(name))?.segments.filter(s => s.kind === "hole");
      expect(expressions("T")).toMatchObject([
        typed("p", "x"), typed("p", "x"), ordinary("Different", "x"),
        typed("saved", "length"), typed("saved", "length"), ordinary("L", "length")
      ].map(expression => ({ kind: "hole", expression })));
      for (const p of [evaluateElementsReferencePayload(f.elements, options), await rustStdio!.evaluateInput(input)]) {
        const r = evaluationPayloadToResult(p);
        expect(r.errors).toEqual([]);
        expect(r.computedGeometry.get(id("T"))).toMatchObject({ kind: "text", text: "12 12 84 5 5 10" });
      }
      await verifySeparateConstLabel([
        ...source, "const px: number = p#x", "const absPx: number = ::p#x",
        "const length: number = saved#length", "const absLength: number = ::saved#length"
      ], ["px", "absPx", "length", "absLength"], "12 12 5 5");
    });

    it.each([
      ["literal relative and absolute", "${numbers[1]} ${::numbers[1]}", "20 20",
        [{ kind: "numberLiteral", value: 1 }, { kind: "numberLiteral", value: 1 }]],
      ["arithmetic without any binding", "${numbers[1 + 1]}", "30",
        [{ kind: "binary", operator: "+",
          left: { kind: "numberLiteral", value: 1 }, right: { kind: "numberLiteral", value: 1 } }]],
      ["out of range literal", "${numbers[99]} ${::numbers[98]}", null,
        [{ kind: "numberLiteral", value: 99 }, { kind: "numberLiteral", value: 98 }]]
    ] as const)("T1 reference-free index: %s", async (_name, value, expected, expectedIndices) => {
      const fixture = geometryText(["const numbers: number[] = [10, 20, 30]", label(value)]);
      const doc = fixture.compiled!.doc;
      expect(fixture.compiled?.diagnostics).toEqual([]);
      expect(isRustEligibleFixture(fixture)).toBe(true);
      const statement = doc.statements.findIndex(s => s.kind === "typedDeclaration" && s.name === "numbers");
      const collectionId = doc.statementMap?.statementIdByStatementIndex?.get(statement);
      expect(collectionId).toBeDefined();
      const id = fixture.elements.find(e => e.type === "text" && e.name === "T")!.id;
      const options = optionsFor(fixture);
      const input = buildRustEvaluationInput(fixture.elements, options);
      const segments = input.textTemplates?.find(template => template.elementId === id)?.segments.filter(s => s.kind === "hole");
      expect(segments).toMatchObject(expectedIndices.map(index => ({
        kind: "hole", holeKind: "number", expression: { kind: "collectionIndex", collectionValueId: collectionId, index }
      })));
      for (const payload of [evaluateElementsReferencePayload(fixture.elements, options), await rustStdio!.evaluateInput(input)]) {
        const result = evaluationPayloadToResult(payload);
        if (expected === null) {
          expect(result.computedGeometry.has(id)).toBe(false);
          expect(result.errors.map(error => error.elementId)).toEqual([id]);
        } else {
          expect(result.errors).toEqual([]);
          expect(result.computedGeometry.get(id)).toMatchObject({ kind: "text", text: expected });
        }
      }
    });

    it.each([
      ["present avoids invalid fallback", true, 99, "7"],
      ["none reaches valid fallback", false, 1, "20"],
      ["none reaches invalid fallback", false, 99, null]
    ] as const)("T2/T5 %s", async (_test, hasPresent, fallbackIndex, expected) => {
      const value = "${::aliased.inner?.x ?? numbers[fallbackIndex]}" +
        (expected === null ? " ${numbers[secondIndex]}" : "");
      const fixture = geometryText([
        ...(hasPresent ? present : absent), ...collection,
        `const fallbackIndex: number = ${fallbackIndex}`,
        ...(expected === null ? ["const secondIndex: number = 123"] : []),
        label(value)
      ]);
      const doc = fixture.compiled!.doc;
      expect(fixture.compiled?.diagnostics).toEqual([]);
      expect(isRustEligibleFixture(fixture)).toBe(true);
      const options = optionsFor(fixture);
      const input = buildRustEvaluationInput(fixture.elements, options);
      const id = fixture.elements.find(element => element.type === "text" && element.name === "T")!.id;
      const fallbackBinding = doc.bindingAnalysis!.catalog.bindings.find(b => b.name === "fallbackIndex")!.id;
      const edges = doc.typedDependencyGraph?.edges.filter(edge => edge.from.id === id && edge.to.id === fallbackBinding);
      expect(edges).toHaveLength(1);
      expect(edges?.[0]).toMatchObject({ kind: "template-hole", requiredness: "conditional",
        activation: { guards: [expect.objectContaining({ branch: "right" })] } });
      for (const payload of [evaluateElementsReferencePayload(fixture.elements, options), await rustStdio!.evaluateInput(input)]) {
        const result = evaluationPayloadToResult(payload);
        if (expected === null) {
          expect(result.computedGeometry.has(id)).toBe(false);
          expect(result.errors.filter(error => error.elementId === id)).toHaveLength(1);
        } else {
          expect(result.errors).toEqual([]);
          expect(result.computedGeometry.get(id)).toMatchObject({ kind: "text", text: expected });
        }
      }
    });
  });

  it.each([false, true])("#1704 keeps canonical geometry and iteration identities in one label (shadowed=%s)", async (shadowed) => {
    const body = [
      "const First: number = 1",
      "line Edge = segment(start: (0, 0), end: (10, 0))",
      "for i in range(min: First, max: 2, step: 1) {",
      '  text Probe = label(text: "${Edge#length + i}", anchor: (0, 10), size: 3)',
      '  text Legacy = label(text: "${i + 100}", anchor: (0, 20), size: 3)',
      "}"
    ];
    const fixture = fixtureFromSource([
      "nui 1",
      ...(shadowed ? [
        "namespace Front {",
        "  line Edge = segment(start: (0, 0), end: (30, 0))",
        "}",
        "namespace Back {",
        ...body.map(line => "  " + line),
        "}"
      ] : body)
    ].join("\n"), true);
    const doc = fixture.compiled!.doc;
    expect(fixture.compiled?.diagnostics).toEqual([]);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const back = doc.sourceLexicalNamespace!.allDeclarations.find(d=>d.kind==="namespace"&&d.name==="Back");
    const edgeDecl=doc.sourceLexicalNamespace!.allDeclarations.find(d=>d.name==="Edge"&&(!shadowed||d.scopeId===`namespace:${back!.statementId}`))!;
    const owner=fixture.elements.find(e=>e.id===doc.statementMap.elementIdByStatementIndex.get(edgeDecl.statementIndex))!;
    const iteration = doc.bindingAnalysis!.catalog.bindings.find(binding => binding.kind === "iteration" && binding.name === "i")!;
    expect(iteration?.id).toBeDefined();
    const probe = fixture.elements.find(element => element.name === "Probe")!;
    const legacy = fixture.elements.find(element => element.name === "Legacy")!;
    const options = optionsFor(fixture);
    const input = buildRustEvaluationInput(fixture.elements, options);
    const hole = input.textTemplates?.find(entry => entry.elementId === probe.id)?.segments.find(segment => segment.kind === "hole");
    expect(input.textTemplates?.find(entry => entry.elementId === legacy.id)?.segments).toEqual([
      expect.objectContaining({ kind: "hole", holeKind: "numeric", raw: "i + 100" })
    ]);
    const ts = evaluationPayloadToResult(evaluateElementsReferencePayload(fixture.elements, options));
    const rust = evaluationPayloadToResult(await rustStdio!.evaluateInput(input));
    for (const [engine, result] of [["TypeScript", ts], ["Rust stdio", rust]] as const) {
      expect.soft(result.errors, engine).toEqual([]);
      const values = [...result.computedGeometry.values()].flatMap(geometry => geometry.kind === "text" ? [geometry.text] : []);
      expect.soft(values.sort(), engine).toEqual(["101", "102", "11", "12"]);
    }
    expect.soft(hole).toMatchObject({
      holeKind: "number",
      expression: {
        kind: "binary",
        left: { kind: "geometryProperty", elementId: owner.id, property: "length", stagePath: ["final"] },
        right: { kind: "reference", bindingId: iteration.id }
      }
    });
    expect.soft(doc.typedDependencyGraph?.edges).toContainEqual(expect.objectContaining({
      kind: "template-hole",
      from: expect.objectContaining({ kind: "element", id: probe.id }),
      to: expect.objectContaining({ kind: "binding", id: iteration.id })
    }));
    expect.soft(doc.typedDependencyGraph?.edges).toContainEqual(expect.objectContaining({
      kind: "geometry-property",
      from: expect.objectContaining({ kind: "element", id: probe.id }),
      to: expect.objectContaining({ kind: "geometry-stage", ownerId: owner.id, stagePath: ["final"] }),
      requiredness: "required"
    }));
  }, 30000);

  it("#1831 does not send numeric editing annotations to the Rust evaluator", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "const Sum: number = 8 - 3(step: 0.5, max: 10) * 2",
      "point P = coordinate(x: 5(step: 0.1, max: 10), y: 7 - 2(min: 0))",
      "point Q = coordinate(x: Sum, y: -3(max: 0))"
    ].join("\n"));
    expect(fixture.compiled!.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const options = optionsFor(fixture);
    const wire = buildRustEvaluationInput(fixture.elements, options);
    expect(JSON.stringify(wire)).not.toMatch(/\((?:step|min|max):/);
    const ts = evaluateElementsReferencePayload(fixture.elements, options);
    const rust = await rustStdio!.evaluate(fixture.elements, options);
    expect(normalizeParityPayload(rust)).toEqual(normalizeParityPayload(ts));
    for (const payload of [rust, ts]) {
      const result = evaluationPayloadToResult(payload);
      expect(result.errors).toEqual([]);
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "Sum"), 2);
      expect(result.computedGeometry.get(fixture.elements.find(element => element.name === "P")!.id))
        .toMatchObject({ kind: "point", x: 5, y: 5 });
      expect(result.computedGeometry.get(fixture.elements.find(element => element.name === "Q")!.id))
        .toMatchObject({ kind: "point", x: 2, y: -3 });
    }
  });

  it("#1831 numeric template input is lowered and invalid annotations cannot become raw holes", async () => {
    const source = (suffix: string) => [
      "nui 1",
      'text T = label(text: "n=${3' + suffix + ' + 4(step: 1)}", anchor: none, size: 3)',
      'text Untouched = label(text: "5(step: 0) // literal text", anchor: none, size: 3)'
    ].join("\n");
    const good = fixtureFromSource(source("(step: 1)"));
    const goodOptions = optionsFor(good);
    const id = good.elements.find(el => el.name === "T")!.id;
    expect(buildRustEvaluationInput(good.elements, goodOptions).textTemplates?.find(entry => entry.elementId === id)?.segments)
      .toEqual([{ kind: "literal", cooked: "n=" }, { kind: "hole", holeKind: "numeric", raw: "3 + 4" }]);
    const results = [evaluateElementsReferencePayload(good.elements, goodOptions), await rustStdio!.evaluate(good.elements, goodOptions)];
    for (const payload of results) {
      const result = evaluationPayloadToResult(payload);
      expect(result.errors).toEqual([]);
      expect(result.computedGeometry.get(id)).toMatchObject({ kind: "text", text: "n=7" });
      expect(result.computedGeometry.get(good.elements.find(el => el.name === "Untouched")!.id))
        .toMatchObject({ kind: "text", text: "5(step: 0) // literal text" });
    }
    const badSource = source("(step: 0)");
    const bad = compileDslDocument(badSource);
    expect(compileCanonicalText(regenerateCanonicalFromModel(emptyDocument(), 1), badSource).status).toBe("fatal");
    const offset = badSource.indexOf("0)");
    const diagnostic = bad.diagnostics.find(d => d.code === "invalid-number-literal-options");
    expect(diagnostic?.severity).toBe("error");
    expect(diagnostic?.physicalSpan?.segments).toEqual([{ from: offset, to: offset + 1 }]);
    expect(bad.document).toBeNull();
    const opening = badSource.indexOf('"');
    const closing = badSource.indexOf('"', opening + 1) + 1;
    const partialTemplate = analyzeTextTemplate(badSource, { start: opening, end: closing }, undefined, undefined, 1, undefined);
    expect(partialTemplate.template).toBeNull();
    expect(partialTemplate.diagnostics[0]).toMatchObject({
      code: "invalid-number-literal-options", span: { start: offset, end: offset + 1 }
    });
  });

  it("#1831 rejects template suffixes on nonliteral values and keeps valid template routes", async () => {
    const source = (hole: string) => [
      "nui 1",
      "point Base = coordinate(x: 9, y: 0)",
      "const N: number = 5",
      'text T = label(text: "n=${' + hole + '}", anchor: none, size: 3)'
    ].join("\n");
    for (const [hole, suffix] of [
      ["Base#x(step: 1)", "(step: 1)"],
      ["(3)(step: 1)", "(step: 1)"],
      ["pi(step: 1)", "(step: 1)"],
      ["3(step: 1)(max: 8)", "(max: 8)"],
      ["3(step: 1)()", "()"],
      ["3(step: 1) (max)", "(max)"],
      ["3(step: 1)(step:)", "(step:)"],
      ["3(step: 1) 4", "(step: 1)"],
      ["3(step: 1)[0]", "(step: 1)"],
      ["Base#x(typo: 1)", "typo"],
      ["N(step: 1)", "(step: 1)"],
      ["Base#x + $ + 3(step: 1)()", "(step: 1)"],
      ["Base#x + $ + 3()", "()"],
      ["Base#x + $ + 3(step)", "step"],
      ["Base#x + | + .3()", "()"],
      ["Base#x + | + 3(1 + 2)", "1 + 2"],
      ["Base#x + | + 3 (max)", "max"]
    ]) {
      const authored = source(hole);
      const compiled = compileCanonicalText(regenerateCanonicalFromModel(emptyDocument(), 1, true), authored);
      const offset = authored.indexOf(suffix);
      expect(compiled.status, hole).toBe("fatal");
      expect(compiled.diagnostics.find(d => d.code === "invalid-number-literal-options")?.physicalSpan?.segments, hole)
        .toEqual([{ from: offset, to: offset + suffix.length }]);
      const opening = authored.indexOf('"');
      const end = authored.indexOf('"', opening + 1) + 1;
      expect(analyzeTextTemplate(authored, { start: opening, end }, undefined, undefined, 3, undefined, [], new Map(), undefined, { resolveReceiver: undefined }).template, hole).toBeNull();
    }
    const control = fixtureFromSource(source("Base#x"), true);
    const options = optionsFor(control);
    const label = control.elements.find(element => element.name === "T")!;
    expect(buildRustEvaluationInput(control.elements, options).textTemplates?.find(entry => entry.elementId === label.id)?.segments)
      .toEqual([
        { kind: "literal", cooked: "n=" },
        expect.objectContaining({
          kind: "hole", holeKind: "number",
          expression: expect.objectContaining({
            kind: "geometryProperty", elementId: control.elements.find(element => element.name === "Base")!.id, property: "x"
          })
        })
      ]);
    for (const payload of [evaluateElementsReferencePayload(control.elements, options), await rustStdio!.evaluate(control.elements, options)]) {
      const evaluated = evaluationPayloadToResult(payload);
      expect(evaluated.errors).toEqual([]);
      expect(evaluated.computedGeometry.get(label.id)).toMatchObject({ kind: "text", text: "n=9" });
    }

    const edgeSource = source("distance(Edge#start, Edge#end)").replace(
      "const N: number = 5", "line Edge = segment(start: (0, 0), end: (9, 0))"
    );
    const edge = fixtureFromSource(edgeSource, true);
    const edgeOptions = optionsFor(edge);
    const edgeLabel = edge.elements.find(element => element.name === "T")!;
    expect(buildRustEvaluationInput(edge.elements, edgeOptions).textTemplates?.find(entry => entry.elementId === edgeLabel.id)?.segments[1])
      .toMatchObject({
        kind: "hole", holeKind: "number", expression: {
          kind: "call", name: "distance", args: [
            { kind: "geometryReference", expectedGeometryType: "point", target: { pointKey: "start" } },
            { kind: "geometryReference", expectedGeometryType: "point", target: { pointKey: "end" } }
          ]
        }
      });
    for (const payload of [evaluateElementsReferencePayload(edge.elements, edgeOptions), await rustStdio!.evaluate(edge.elements, edgeOptions)]) {
      const evaluated = evaluationPayloadToResult(payload);
      expect(evaluated.errors).toEqual([]);
      expect(evaluated.computedGeometry.get(edgeLabel.id)).toMatchObject({ kind: "text", text: "n=9" });
    }
    const named = fixtureFromSource(source("spreadAngle(length: 20, spread: 10(step: 1))"), true);
    const namedOptions = optionsFor(named);
    const namedLabel = named.elements.find(element => element.name === "T")!;
    const namedWire = buildRustEvaluationInput(named.elements, namedOptions).textTemplates?.find(entry => entry.elementId === namedLabel.id);
    expect(namedWire?.segments[1]).toMatchObject({ kind: "hole", holeKind: "number", expression: { kind: "call" } });
    expect(JSON.stringify(namedWire)).not.toContain("step:");
    for (const payload of [evaluateElementsReferencePayload(named.elements, namedOptions), await rustStdio!.evaluate(named.elements, namedOptions)]) {
      expect(evaluationPayloadToResult(payload).computedGeometry.get(namedLabel.id)).toMatchObject({ kind: "text", text: "n=28.955" });
    }
  });

  it("#1652 concatenates typed string operands in both production Rust and the TS reference", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      'const Word: string = "日本"',
      'const Joined: string = "" + Word + "\\n" + "A"',
      'const Reversed: string = "A" + Word',
      "const Sum: number = 1 + 2"
    ].join("\n"));
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const options = optionsFor(fixture);
    const ts = evaluateElementsReferencePayload(fixture.elements, options);
    const rust = await rustStdio!.evaluate(fixture.elements, options);
    expect(normalizeParityPayload(rust)).toEqual(normalizeParityPayload(ts));
    for (const payload of [ts, rust]) {
      expect(scalarBindingFor(fixture, payload, "Joined")).toMatchObject({
        status: "ok", value: { kind: "string", value: "日本\nA" }
      });
      expect(scalarBindingFor(fixture, payload, "Reversed")).toMatchObject({
        status: "ok", value: { kind: "string", value: "A日本" }
      });
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "Sum"), 3);
    }
  });

  it.each([false, true] as const)("#1652 renders concatenated templates and string operands through both evaluators (grouped: %s)", async (grouped) => {
    const original = readFileSync(join(repoRoot, "test/fixtures/issue-1652/label-concatenation.nui"), "utf8");
    const source = grouped
      ? original.replace(/^instance P = [^\n]+/m, instance => `namespace Front {\n  ${instance}\n}`).replace("P.title", "Front::P.title")
      : original;
    const fixture = fixtureFromSource(source, true);
    expect(fixture.compiled!.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const options = optionsFor(fixture);
    const resultTemplateId = fixture.elements.find(element => element.name === "FromModule")!.id;
    const bindings = fixture.compiled!.doc.bindingAnalysis!.catalog.bindings;
    const ids = ["P::title", "Q::title"].map(name => bindings.find(binding => binding.name === name)?.id);
    expect(ids.every(Boolean)).toBe(true);
    expect(new Set(ids).size).toBe(2);
    const wire = buildRustEvaluationInput(fixture.elements, options).textTemplates?.find(entry => entry.elementId === resultTemplateId);
    expect(wire?.segments.flatMap(segment => segment.kind === "hole" && segment.holeKind === "string" && segment.expression.kind === "reference"
      ? [segment.expression.bindingId] : [])).toEqual(ids);
    const editor = createNuiLanguageSession(source, { stagedRootScalarReferenceRoles: true });
    const titleRangeAt = (prefix: string) => {
      const from = source.indexOf(prefix) + prefix.length;
      return { from, to: from + "title".length };
    };
    const slotStart = source.indexOf("    title: title,") + 4;
    expect(source.slice(slotStart, slotStart + 12)).toBe("title: title");
    const declarationRange = { from: slotStart, to: slotStart + "title".length };
    const referenceRanges = [titleRangeAt("P."), titleRangeAt("Q.")];
    for (const referenceRange of referenceRanges) {
      expect(editor.definition(referenceRange.from + 1)).toEqual({ referenceRange, declarationRange });
      expect(editor.references(referenceRange.from + 1)).toEqual({ declarationRange, referenceRanges });
    }
    for (const invalid of ["Q::title", "Q#title", "Q.missing"]) {
      expect(compileCanonicalText(
        regenerateCanonicalFromModel(emptyDocument(), 1, true), source.replace("Q.title", invalid)
      ).status).toBe("fatal");
    }
    const ts = evaluateElementsReferencePayload(fixture.elements, options);
    const rust = await rustStdio!.evaluate(fixture.elements, options);
    expect(normalizeParityPayload(rust)).toEqual(normalizeParityPayload(ts));
    for (const payload of [ts, rust]) {
      const result = evaluationPayloadToResult(payload);
      expect(result.errors).toEqual([]);
      const captions = [...result.computedGeometry.values()].flatMap(geometry =>
        geometry.kind === "text" ? [geometry.text] : []);
      expect(captions.sort()).toEqual(["A3\n日本:true!", "日本!", "日本", "甲:5\nfalse", "乙:9\ntrue", "XY", "XY", "copy 甲:乙"].sort());
    }
  });

  it("#1652 preserves scalar grouping and lazy coalescing in root and Module label text", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      'const Present: string? = "X"',
      "const Missing: string? = none",
      "const Zero: number = 0",
      'text PresentRoot = label(text: Present ?? "A" + "B", anchor: (0, 0), size: 3)',
      'text MissingRoot = label(text: Missing ?? "A" + "B", anchor: (0, 8), size: 3)',
      'text LazyRoot = label(text: Present ?? "A" + (if (1 / Zero > 0) { "bad" } else { "bad" }), anchor: (0, 16), size: 3)',
      'text GroupedRoot = label(text: (Present ?? "A") + "B", anchor: (0, 24), size: 3)',
      "module LabelCases(word: string?, zero: number, offset: number) {",
      '  text Normal = label(text: word ?? "C" + "D", anchor: (offset, 0), size: 3)',
      '  text Elsewhere = label(text: (word ?? "C") + "D", anchor: (offset, 8), size: 3)',
      '  text Lazy = label(text: word ?? "C" + (if (4 / zero == 2) { "two" } else { "bad" }), anchor: (offset, 16), size: 3)',
      "}",
      'instance P = LabelCases(word: "Y", zero: 0, offset: 15)',
      "instance M = LabelCases(word: none, zero: 2, offset: 30)"
    ].join("\n"));
    expect(fixture.compiled!.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const options = optionsFor(fixture);
    const ts = evaluateElementsReferencePayload(fixture.elements, options);
    const rust = await rustStdio!.evaluate(fixture.elements, options);
    // Assert authored values by anchor, not the traversal order of independent drawables.
    for (const payload of [ts, rust]) {
      const result = evaluationPayloadToResult(payload);
      expect(result.errors).toEqual([]);
      const captions = [...result.computedGeometry.values()].flatMap(geometry =>
        geometry.kind === "text" ? [[geometry.anchor?.x, geometry.anchor?.y, geometry.text]] : []);
      expect(captions).toHaveLength(10);
      expect(captions).toEqual(expect.arrayContaining([
        [0, 0, "X"], [0, 8, "AB"], [0, 16, "X"], [0, 24, "XB"],
        [15, 0, "Y"], [15, 8, "YD"], [15, 16, "Y"],
        [30, 0, "CD"], [30, 8, "CD"], [30, 16, "Ctwo"]
      ]));
    }
  });

  it("#1780 evaluates label angles, including a forward typed reference, in TS and Rust", async () => {
    const sourceFor = (value: number) => [
      "nui 1",
      'text Default = label(text: "AB", anchor: (7, 6), size: 4)',
      'text Explicit = label(text: "AB", anchor: (7, 6), size: 4, angleDeg: 0)',
      'text Expression = label(text: "AB", anchor: (7, 6), size: 4, angleDeg: Turn + 30)',
      `const Turn: number = ${value}`,
      'text Negative = label(text: "日本", anchor: (7, 6), size: 4, angleDeg: -30)',
      'text FullTurn = label(text: "日本", anchor: (7, 6), size: 4, angleDeg: 360)'
    ].join("\n");
    for (const value of [60, -60]) {
      const fixture = fixtureFromSource(sourceFor(value));
      expect(isRustEligibleFixture(fixture)).toBe(true);
      const options = optionsFor(fixture);
      const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
      const rustPayload = await rustStdio!.evaluate(fixture.elements, options);
      expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
      const result = evaluationPayloadToResult(rustPayload);
      expect(result.errors).toEqual([]);
      const angles = new Map([["Default", 0], ["Explicit", 0], ["Expression", value + 30], ["Negative", -30], ["FullTurn", 360]]);
      for (const [name, angleDeg] of angles) {
        const label = fixture.elements.find(element => element.name === name)!;
        expect(result.computedGeometry.get(label.id)).toMatchObject({
          kind: "text", angleDeg, anchor: { x: 7, y: 6 }
        });
      }
    }
  });

  it("#1780 preserves angle-only parameter bindings for separate Module occurrences", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "module LabelPanel(turn: number, caption: string) {",
      "  point LabelAnchor = coordinate(x: 7, y: 6)",
      "  text Tag = label(text: caption, anchor: LabelAnchor, size: 4, angleDeg: turn)",
      "}",
      'instance Forward = LabelPanel(turn: 90, caption: "AB")',
      'instance Backward = LabelPanel(turn: -30, caption: "AB")'
    ].join("\n"));
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const options = optionsFor(fixture);
    const reference = evaluateElementsReferencePayload(fixture.elements, options);
    const production = await rustStdio!.evaluate(fixture.elements, options);
    expect(normalizeParityPayload(production)).toEqual(normalizeParityPayload(reference));
    const result = evaluationPayloadToResult(production);
    expect(result.errors).toEqual([]);
    const labels = [...result.computedGeometry.values()].filter(geometry => geometry.kind === "text");
    expect(labels).toHaveLength(2);
    expect(new Set(labels.map(label => label.elementId)).size).toBe(2);
    expect(labels.map(label => label.angleDeg).sort((a, b) => (a ?? 0) - (b ?? 0))).toEqual([-30, 90]);
  });

  it("evaluates mirrorCopy as disconnected display-only preview groups", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "line Straight = segment(start: (2, 3), end: (7, 11))",
      "arc Quarter = arc(center: (12, 0), radius: 5, start: 0, end: 90, direction: @counterclockwise)",
      "curve Bend = bezier(start: (3, 0), end: (9, 0), startAngle: 90, startLength: 2, endAngle: 270, endLength: 3)",
      "line Chain = polyline(points: [(4, 0), (6, 4), (10, 4)], closed: false)",
      "line Preview = mirrorCopy(axis1: (0, 0), axis2: (0, 10), baseLines: [Straight, Quarter, Bend, Chain])"
    ].join("\n"));
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const options = optionsFor(fixture);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = await rustStdio!.evaluate(fixture.elements, options);
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));

    const previewElement = fixture.elements.find((element) => element.name === "Preview")!;
    for (const payload of [tsPayload, rustPayload]) {
      const result = evaluationPayloadToResult(payload);
      const preview = result.mirrorCopyPreviews?.get(previewElement.id);
      expect(result.computedGeometry.has(previewElement.id)).toBe(false);
      expect(preview?.groups.map((group) => group.segments.length)).toEqual([1, 1, 1, 2]);
      expect(preview?.groups[0]?.segments[0]).toMatchObject({
        kind: "line",
        start: { x: -2, y: 3 },
        end: { x: -7, y: 11 }
      });
      expect(preview?.groups[1]?.segments[0]).toMatchObject({
        kind: "arc",
        center: { x: -12, y: 0 },
        radius: 5,
        sweepAngleDeg: -90
      });
      expect(preview?.groups[2]?.segments[0]).toMatchObject({
        kind: "bezier",
        start: { x: -3, y: 0 },
        control1: { x: -3, y: 2 },
        end: { x: -9, y: 0 }
      });
    }
  }, 30000);

  it("preserves mirrorCopy paint provenance and suppresses intersecting fill across the wire", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "style Original {",
      "  color: #238946,",
      "  width: 5px,",
      "  lineType: dashed,",
      "  fill: #238946,",
      "  fillOpacity: 0.4,",
      "}",
      "style Parent {",
      "  color: #1133ee,",
      "  width: 8px,",
      "}",
      "style DefaultWidth {",
      "  width: 1px,",
      "}",
      "style Clear {",
      "  width: 0px,",
      "  fill: none,",
      "}",
      "namespace Shapes {",
      "  for i in range(min: 1, max: 2, step: 1) {",
      "    line Ear [Original] = polyline(points: [(i, 0), (i + 4, 0), (i + 4, 4), (i, 4)], closed: true)",
      "    line Cross [Original] = polyline(points: [(i, 0), (i + 4, 4), (i + 4, 0), (i, 4)], closed: true)",
      "    line Open [Original] = polyline(points: [(i, 0), (i + 4, 0), (i + 4, 4), (i, 0)], closed: false)",
      "    line Keep [DefaultWidth] = mirrorCopy(axis1: (0, 0), axis2: (0, 10), baseLines: [Ear, Cross, Open])",
      "    line Erase [Clear] = mirrorCopy(axis1: (0, 0), axis2: (0, 10), baseLines: [Ear, Cross])",
      "  }",
      "}"
    ].join("\n"));
    expect(fixture.compiled?.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const options = optionsFor(fixture);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = await rustStdio!.evaluate(fixture.elements, options);
    // These wire rows decode to a map. The per-owner group array retains
    // authored order; row order across owner IDs is not part of that contract.
    const withKeyedPreviews = (payload: typeof tsPayload) => ({
      ...payload,
      mirrorCopyPreviews: Object.fromEntries((payload.mirrorCopyPreviews ?? []).map(row => [row.elementId, row.preview]))
    });
    expect(normalizeParityPayload(withKeyedPreviews(rustPayload))).toEqual(normalizeParityPayload(withKeyedPreviews(tsPayload)));

    for (const payload of [tsPayload, rustPayload]) {
      const result = evaluationPayloadToResult(payload);
      expect(result.errors).toEqual([]);
      const rows = (name: string) => {
        const template = fixture.elements.find(element => element.name === name)!;
        const matching = result.forGroupGeneratedRows!.filter(row => row.templateElementId === template.id);
        expect(matching.map(row => row.iterationIndex)).toEqual([0, 1]);
        return matching.map(row => row.generatedElementId);
      };
      const ears = rows("Ear");
      const crosses = rows("Cross");
      const opens = rows("Open");
      const kept = rows("Keep");
      const erased = rows("Erase");
      const warningsFor = (elementId: string) => result.warnings.filter(warning => warning.elementId === elementId);
      for (const index of [0, 1]) {
        const keep = kept[index]!;
        const erase = erased[index]!;
        const stroke = { widthPx: 1, style: "dashed", color: { kind: "fixed", hex: "#238946" } };
        const groups = result.mirrorCopyPreviews?.get(keep)?.groups;
        expect(groups).toMatchObject([
          { sourceElementId: ears[index], closed: true, stroke, fill: { color: stroke.color, opacity: 0.4 } },
          { sourceElementId: crosses[index], closed: true, stroke, fill: null },
          { sourceElementId: opens[index], closed: false, stroke, fill: null }
        ]);
        expect(groups?.[0]?.segments[0]).toMatchObject({ start: { x: -(index + 1), y: 0 }, end: { x: -(index + 5), y: 0 } });
        expect(result.mirrorCopyPreviews?.get(erase)?.groups).toMatchObject([
          { sourceElementId: ears[index], closed: true, stroke: { ...stroke, widthPx: 0 }, fill: null },
          { sourceElementId: crosses[index], closed: true, stroke: { ...stroke, widthPx: 0 }, fill: null }
        ]);
        expect(warningsFor(keep)).toEqual([expect.objectContaining({ message: expect.stringContaining("自己交差") })]);
        expect(warningsFor(erase)).toEqual([]);
        expect(result.computedGeometry.has(keep)).toBe(false);
        expect(result.computedGeometry.has(erase)).toBe(false);
      }
    }
  }, 30000);

  it.each([true, false])("#1741 preserves mixed Group, path[] and line inputs with choice unchanged (%s)", async (enabled) => {
    const fixture = fixtureFromSource([
      "nui 1",
      `const Include: boolean = ${enabled}`,
      "namespace Piece {",
      "  line Seam = segment(start: (2, 3), end: (6, 3))",
      "}",
      "line Loose = segment(start: (10, 4), end: (15, 4))",
      "arc Curve = arc(center: (20, 0), radius: 2, start: 0, end: 90, direction: @counterclockwise)",
      "const Sources: path[] = if (Include) { [Loose, Curve] } else { [] }",
      "line Copied = mirrorCopy(axis1: (0, 0), axis2: (0, 100), baseLines: [Piece::Seam, Sources, Loose])"
    ].join("\n"));
    expect(fixture.compiled?.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const options = optionsFor(fixture);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = await rustStdio!.evaluate(fixture.elements, options);
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
    const id = (name: string) => fixture.elements.find(element => element.name === name)!.id;
    const expectedIds = (enabled ? ["Seam", "Loose", "Curve", "Loose"] : ["Seam", "Loose"]).map(id);
    for (const payload of [tsPayload, rustPayload]) {
      const result = evaluationPayloadToResult(payload);
      expect(result.errors).toEqual([]);
      const groups = result.mirrorCopyPreviews?.get(id("Copied"))?.groups;
      expect(groups?.map(group => group.sourceElementId)).toEqual(expectedIds);
      expect(groups?.[0]?.segments[0]).toMatchObject({ start: { x: -2, y: 3 }, end: { x: -6, y: 3 } });
      if (enabled) expect(groups?.[2]?.segments[0]).toMatchObject({ kind: "arc", sweepAngleDeg: -90 });
    }
  }, 30000);

  it.each([null, 0, 2])("#1741 mixes Group, local and parameter path arrays inside a Module (index: %s)", async (index) => {
    const fixture = fixtureFromSource([
      "nui 1",
      "line External = segment(start: (31, 0), end: (34, 0))",
      "module Pattern(Inputs: path[]) {",
      "  point Axis1 = coordinate(x: 0, y: 0)",
      "  point Axis2 = coordinate(x: 0, y: 10)",
      "  namespace Piece {",
      "    line Seam = segment(start: (2, 0), end: (6, 0))",
      "  }",
      "  line Local = segment(start: (11, 0), end: (14, 0))",
      "  const Paths: path[] = [Local]",
      `  line Copied = mirrorCopy(axis1: Axis1, axis2: Axis2, baseLines: [Piece::Seam, Paths, Inputs${index === null ? "" : `, Inputs[${index}]`}])`,
      "}",
      "instance Draft = Pattern(Inputs: [External])"
    ].join("\n"));
    expect(fixture.compiled?.diagnostics).toEqual([]);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const options = optionsFor(fixture);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = await rustStdio!.evaluate(fixture.elements, options);
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
    const id = (name: string) => fixture.elements.find(element => element.name === name)!.id;
    for (const payload of [tsPayload, rustPayload]) {
      const result = evaluationPayloadToResult(payload);
      const preview = result.mirrorCopyPreviews?.get(id("Copied"));
      if (index === 2) {
        expect(result.errors).toEqual([expect.objectContaining({
          elementId: id("Copied"), message: expect.stringContaining("evaluation-collection-index-invalid")
        })]);
        expect(preview).toBeUndefined();
      } else {
        expect(result.errors).toEqual([]);
        expect(preview?.groups.map(group => group.sourceElementId))
          .toEqual((index === null ? ["Seam", "Local", "External"] : ["Seam", "Local", "External", "External"]).map(id));
      }
    }
  }, 30000);

  it.each([[true, 1], [false, 1], [true, 99], [false, 99]] as const)(
    "#1741 preserves indexed path semantics (with Group: %s, index: %s)", async (includeGroup, index) => {
    const fixture = fixtureFromSource([
      "nui 1",
      "namespace Piece {",
      "  line Seam = segment(start: (2, 0), end: (6, 0))",
      "}",
      "line A = segment(start: (11, 0), end: (14, 0))",
      "line B = segment(start: (21, 0), end: (24, 0))",
      "const Paths: path[] = [A, B]",
      `line Copied = mirrorCopy(axis1: (0, 0), axis2: (0, 10), baseLines: [${includeGroup ? "Piece::Seam, " : ""}Paths[${index}], A])`
    ].join("\n"));
    expect(fixture.compiled?.diagnostics).toEqual([]);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const options = optionsFor(fixture);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = await rustStdio!.evaluate(fixture.elements, options);
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
    const id = (name: string) => fixture.elements.find(element => element.name === name)!.id;
    const expected = (includeGroup ? ["Seam", "B", "A"] : ["B", "A"]).map(id);
    for (const payload of [tsPayload, rustPayload]) {
      const result = evaluationPayloadToResult(payload);
      const preview = result.mirrorCopyPreviews?.get(id("Copied"));
      if (index === 99) {
        expect(result.errors).toEqual([expect.objectContaining({
          elementId: id("Copied"), message: expect.stringContaining("evaluation-collection-index-invalid")
        })]);
        expect(preview).toBeUndefined();
      } else {
        expect(result.errors).toEqual([]);
        expect(preview?.groups.map(group => group.sourceElementId)).toEqual(expected);
      }
    }
  }, 30000);

  it("expands mirrorCopy group inputs in the owning Module identically in TypeScript and Rust", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "module Piece() {",
      "  style Filled {",
      "    fill: #238946,",
      "    fillOpacity: 0.3,",
      "  }",
      "  point Axis1 = coordinate(x: 0, y: 0)",
      "  point Axis2 = coordinate(x: 0, y: 10)",
      "  line Individual = segment(start: (5, 0), end: (8, 2))",
      "  namespace HalfPattern {",
      "    line Shoulder = segment(start: (20, 0), end: (25, 0))",
      "    namespace Detail {",
      "      line Dart = segment(start: (30, 0), end: (33, 3))",
      "      arc Round = arc(center: (40, 0), radius: 5, start: 0, end: 180, direction: @counterclockwise)",
      "      curve Return = bezier(start: (35, 0), end: (45, 0), startAngle: 270, startLength: 3, endAngle: 90, endLength: 3)",
      "      line Ear [Filled] = join(paths: [Round, Return], closed: true)",
      "      line Border [Filled] = offset(sources: [Ear], distance: 0.1, side: @right, closed: true, suppressTrimWarnings: false)",
      "    }",
      "  }",
      "  line FullPattern = mirrorCopy(axis1: Axis1, axis2: Axis2, baseLines: [Individual, HalfPattern::Shoulder, HalfPattern::Detail::Dart, HalfPattern::Detail::Round, HalfPattern::Detail::Return, HalfPattern::Detail::Ear, HalfPattern::Detail::Border])",
      "}",
      "instance Draft = Piece()"
    ].join("\n"));
    expect(fixture.compiled?.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const options = optionsFor(fixture);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = await rustStdio!.evaluate(fixture.elements, options);
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));

    const owner = fixture.elements.find((element) => element.name === "FullPattern")!;
    for (const payload of [tsPayload, rustPayload]) {
      const result = evaluationPayloadToResult(payload);
      expect(result.computedGeometry.has(owner.id)).toBe(false);
      expect(result.errors).toEqual([]);
      const groups = result.mirrorCopyPreviews?.get(owner.id)?.groups;
      expect(groups?.map(group => group.closed)).toEqual([false, false, false, false, false, true, true]);
      const ear = fixture.elements.find(element => element.name === "Ear")!;
      const border = fixture.elements.find(element => element.name === "Border")!;
      const fill = { color: { kind: "fixed", hex: "#238946" }, opacity: 0.3 };
      expect(groups?.[5]).toMatchObject({ sourceElementId: ear.id, fill });
      expect(groups?.[5]?.segments.map(segment => segment.kind)).toEqual(["arc", "bezier"]);
      expect(groups?.[5]?.segments[0]).toMatchObject({ center: { x: -40, y: 0 }, radius: 5, sweepAngleDeg: -180 });
      expect(groups?.[6]).toMatchObject({ sourceElementId: border.id, fill });
      expect(groups?.slice(0, 5).map(group => group.fill)).toEqual([null, null, null, null, null]);
    }
  }, 30000);

  it("preserves repeated mirrorCopy Module list occurrences across TypeScript and Rust", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "module Piece() {",
      "  point Axis1 = coordinate(x: 0, y: 0)",
      "  point Axis2 = coordinate(x: 0, y: 10)",
      "  line Individual = segment(start: (10, 1), end: (11, 1))",
      "  namespace HalfPattern {",
      "    line Shoulder = segment(start: (20, 2), end: (21, 2))",
      "  }",
      "  namespace Outer {",
      "    namespace Inner {",
      "      line NestedDart = segment(start: (30, 3), end: (31, 3))",
      "    }",
      "  }",
      "  line RepeatedGroup = mirrorCopy(axis1: Axis1, axis2: Axis2, baseLines: [HalfPattern::Shoulder, HalfPattern::Shoulder])",
      "  line Mixed = mirrorCopy(axis1: Axis1, axis2: Axis2, baseLines: [Individual, HalfPattern::Shoulder, Individual])",
      "  line Nested = mirrorCopy(axis1: Axis1, axis2: Axis2, baseLines: [Outer::Inner::NestedDart])",
      "}",
      "instance Draft = Piece()"
    ].join("\n"));
    expect(fixture.compiled?.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const options = optionsFor(fixture);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = await rustStdio!.evaluate(fixture.elements, options);
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));

    const expectedStartXs = new Map([
      ["RepeatedGroup", [-20, -20]],
      ["Mixed", [-10, -20, -10]],
      ["Nested", [-30]]
    ]);
    for (const payload of [tsPayload, rustPayload]) {
      const result = evaluationPayloadToResult(payload);
      for (const [name, expected] of expectedStartXs) {
        const owner = fixture.elements.find((element) => element.name === name)!;
        const preview = result.mirrorCopyPreviews?.get(owner.id);
        expect(preview?.groups.map((group) => group.segments[0]?.start.x), name).toEqual(expected);
        expect(preview?.groups).toHaveLength(expected.length);
        expect(result.computedGeometry.has(owner.id)).toBe(false);
      }
    }
  }, 30000);

  it("rejects near-coincident mirrorCopy axes consistently and keeps valid axes", async () => {
    const fixtureForAxis = (axisEndY: string) => fixtureFromSource([
      "nui 1",
      "line Base = segment(start: (2, 3), end: (7, 11))",
      `line Preview = mirrorCopy(axis1: (0, 0), axis2: (0, ${axisEndY}), baseLines: [Base])`
    ].join("\n"));

    const near = fixtureForAxis("0.0000000005");
    expect(isRustEligibleFixture(near)).toBe(true);
    const nearOptions = optionsFor(near);
    const nearTsPayload = evaluateElementsReferencePayload(near.elements, nearOptions);
    const nearRustPayload = await rustStdio!.evaluate(near.elements, nearOptions);
    expect(normalizeParityPayload(nearRustPayload)).toEqual(normalizeParityPayload(nearTsPayload));
    const nearTs = evaluationPayloadToResult(nearTsPayload);
    const nearRust = evaluationPayloadToResult(nearRustPayload);
    const nearOwner = near.elements.find((element) => element.name === "Preview")!;
    for (const result of [nearTs, nearRust]) {
      expect(result.errors).toHaveLength(1);
      expect(result.errors[0]?.elementId).toBe(nearOwner.id);
      expect(result.errors[0]?.message).toContain("対称軸は同じ点を2回指定できません");
      expect(result.mirrorCopyPreviews?.has(nearOwner.id)).toBe(false);
    }

    const valid = fixtureForAxis("10");
    expect(isRustEligibleFixture(valid)).toBe(true);
    const validOptions = optionsFor(valid);
    const validTsPayload = evaluateElementsReferencePayload(valid.elements, validOptions);
    const validRustPayload = await rustStdio!.evaluate(valid.elements, validOptions);
    expect(normalizeParityPayload(validRustPayload)).toEqual(normalizeParityPayload(validTsPayload));
    const validTs = evaluationPayloadToResult(validTsPayload);
    const validRust = evaluationPayloadToResult(validRustPayload);
    const validOwner = valid.elements.find((element) => element.name === "Preview")!;
    for (const result of [validTs, validRust]) {
      expect(result.errors).toEqual([]);
      expect(result.mirrorCopyPreviews?.get(validOwner.id)?.groups).toHaveLength(1);
    }
  }, 30000);

  for (const file of ["cases.json", "continuation-cases.json"]) {
    const cases = JSON.parse(readFileSync(join(repoRoot, "test/fixtures/issue-1462", file), "utf8")) as Array<{
      id: string; canonicalSource: string; select: string[]; rejectedNames?: string[];
      expected: Array<{ kind: string; center?: { x: number; y: number }; radius?: number; startAngleDeg?: number; sweepAngleDeg?: number }>;
    }>;
    for (const frozen of cases.filter((candidate) => ["B06", "R01", "X01", "X02"].includes(candidate.id))) {
      it(`Issue 1462 ${frozen.id}: directed arc offsets and radius limits`, async () => {
        const fixture = fixtureFromSource(frozen.canonicalSource);
        expect(isRustEligibleFixture(fixture)).toBe(true);
        const options = optionsFor(fixture);
        const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
        const rustPayload = await rustStdio!.evaluate(fixture.elements, options);
        expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
        const selected = fixture.elements.filter((e) => frozen.select.includes(e.name) && !frozen.rejectedNames?.includes(e.name));
        const predictedArcs = frozen.expected.filter((g) => g.kind === "arcLine");
        for (const result of [evaluationPayloadToResult(tsPayload), evaluationPayloadToResult(rustPayload)]) {
          const rejected = fixture.elements.filter((e) => frozen.rejectedNames?.includes(e.name));
          expect(result.errors.map((error) => error.elementId).sort()).toEqual(rejected.map((e) => e.id).sort());
          const arcs = selected.flatMap((e) => {
            const geometry = result.computedGeometry.get(e.id);
            if (geometry?.kind !== "offsetLine") throw new Error("expected offset path");
            return geometry.segments.filter((segment) => segment.kind === "arc");
          });
          expect(arcs).toHaveLength(predictedArcs.length);
          arcs.forEach((arc, i) => {
            const predicted = predictedArcs[i];
            expect(arc.center.x).toBeCloseTo(predicted.center!.x, 9);
            expect(arc.center.y).toBeCloseTo(predicted.center!.y, 9);
            expect(arc.radius).toBeCloseTo(predicted.radius!, 9);
            expect(arc.startAngleDeg).toBeCloseTo(predicted.startAngleDeg!, 9);
            expect(arc.sweepAngleDeg).toBeCloseTo(predicted.sweepAngleDeg!, 9);
            for (const [endpoint, angle] of [[arc.start, predicted.startAngleDeg!], [arc.end, predicted.startAngleDeg! + predicted.sweepAngleDeg!]] as const) {
              expect(endpoint.x).toBeCloseTo(predicted.center!.x + predicted.radius! * Math.cos(angle * Math.PI / 180), 9);
              expect(endpoint.y).toBeCloseTo(predicted.center!.y + predicted.radius! * Math.sin(angle * Math.PI / 180), 9);
            }
          });
        }
      }, 30_000);
    }
  }

  it("reverses both exact c21 generated Bezier occurrences through persistent Rust stdio", async () => {
    const source = [
      "nui 1",
      "line Axis = segment(start: (100, 40), end: (110, 40))",
      "for i in range(min: 0, max: 1, step: 1) {",
      "  curve C = bezier(start: (i * 30, 0), end: (i * 30 + 20, 5), startAngle: 25, startLength: 12, endAngle: 145, endLength: 8)",
      "  reverse C ()",
      "}",
      "const firstStart: number = lineAngle(C[0]#start, Axis#start)",
      "const secondStart: number = lineAngle(C[1]#start, Axis#start)",
      "const secondEnd: number = lineAngle(C[1]#end, Axis#end)"
    ].join("\n");
    const fixture = fixtureFromSource(source, true);
    const options = optionsFor(fixture);
    expect(fixture.compiled?.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = await rustStdio!.evaluate(fixture.elements, options);
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));

    const template = fixture.elements.find((element) => element.name === "C")!;
    const expected = [
      {
        input: {
          start: { x: 0, y: 0 }, end: { x: 20, y: 5 },
          control1: { x: 10.875693444439799, y: 5.071419140888393 },
          control2: { x: 26.55321635431193, y: 0.41138850919162806 }
        },
        output: {
          start: { x: 20, y: 5 }, end: { x: 0, y: 0 },
          control1: { x: 26.55321635431193, y: 0.41138850919162806 },
          control2: { x: 10.875693444439799, y: 5.071419140888393 }
        }
      },
      {
        input: {
          start: { x: 30, y: 0 }, end: { x: 50, y: 5 },
          control1: { x: 40.8756934444398, y: 5.071419140888393 },
          control2: { x: 56.55321635431193, y: 0.41138850919162806 }
        },
        output: {
          start: { x: 50, y: 5 }, end: { x: 30, y: 0 },
          control1: { x: 56.55321635431193, y: 0.41138850919162806 },
          control2: { x: 40.8756934444398, y: 5.071419140888393 }
        }
      }
    ];
    for (const payload of [tsPayload, rustPayload]) {
      const result = evaluationPayloadToResult(payload);
      const rows = result.forGroupGeneratedRows?.filter((row) => row.templateElementId === template.id) ?? [];
      expect(result.errors).toEqual([]);
      expect(rows.map((row) => row.iterationIndex)).toEqual([0, 1]);
      expect(new Set(rows.map((row) => row.generatedElementId)).size).toBe(2);
      for (const [index, row] of rows.entries()) {
        const inputGeometry = result.preMutationGeometry?.get(row.generatedElementId);
        const outputGeometry = result.computedGeometry.get(row.generatedElementId);
        if (inputGeometry?.kind !== "bezierCurve" || outputGeometry?.kind !== "bezierCurve") {
          throw new Error("expected generated Bezier geometry before and after reverse");
        }
        expect(inputGeometry.elementId).toBe(row.generatedElementId);
        expect(outputGeometry.elementId).toBe(row.generatedElementId);
        const input = inputGeometry.segments[0]!;
        const output = outputGeometry.segments[0]!;
        expect(output.startPointId).toBe(`${row.generatedElementId}:end`);
        expect(output.endPointId).toBe(`${row.generatedElementId}:start`);
        for (const [segment, points] of [[input, expected[index]!.input], [output, expected[index]!.output]] as const) {
          expect(segment.start.x).toBeCloseTo(points.start.x, 10);
          expect(segment.start.y).toBeCloseTo(points.start.y, 10);
          expect(segment.end.x).toBeCloseTo(points.end.x, 10);
          expect(segment.end.y).toBeCloseTo(points.end.y, 10);
          expect(segment.control1.x).toBeCloseTo(points.control1.x, 10);
          expect(segment.control1.y).toBeCloseTo(points.control1.y, 10);
          expect(segment.control2.x).toBeCloseTo(points.control2.x, 10);
          expect(segment.control2.y).toBeCloseTo(points.control2.y, 10);
        }
      }
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "firstStart"), 35);
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "secondStart"), 35);
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "secondEnd"), 25);
    }
  }, 30000);

  it("splits compiler-selected drawable snapshots in root and per-instance Module evaluation", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "module Draft(width: number) {",
      "  line L = segment(start: (0, 0), end: (width, 0))",
      "const L_base: line = L",
      "  move L(from: (0, 0), to: (0, 10))",
      "const L_shifted: line = L",
      "  point Cut = coordinate(x: width / 4, y: 0)",
      "  line Part = split(source: L_base, at: Cut)",
      "  line FinalSource = segment(start: (0, 20), end: (width, 20))",
      "  move FinalSource(from: (0, 20), to: (0, 30))",
      "const FinalSource_raised: line = FinalSource",
      "  point FinalCut = coordinate(x: width / 4, y: 30)",
      "  line PartFinal = split(source: FinalSource, at: FinalCut)",
      "  line Plain = segment(start: (0, 40), end: (width, 40))",
      "  point PlainCut = coordinate(x: width / 4, y: 40)",
      "  line PartPlain = split(source: Plain, at: PlainCut)",
      "  line AliasSource = segment(start: (0, 50), end: (width, 50))",
      "  move AliasSource(from: (0, 50), to: (0, 60))",
      "const AliasSource_aliasStage: line = AliasSource",
      "  const Alias: line = AliasSource_aliasStage",
      "  point AliasCut = coordinate(x: width / 4, y: 60)",
      "  line PartAlias = split(source: Alias, at: AliasCut)",
      "  line MaterialSource = segment(start: (0, 70), end: (width, 70))",
      "const MaterialSource_base: line = MaterialSource",
      "  move MaterialSource(from: (0, 70), to: (0, 80))",
      "const MaterialSource_moved: line = MaterialSource",
      "  line Material = from(source: MaterialSource_base)",
      "  point MaterialCut = coordinate(x: width / 4, y: 70)",
      "  line PartMaterial = split(source: Material, at: MaterialCut)",
      "  arc A = arc(center: (0, 100), radius: 10, start: 0, end: 90)",
      "  move A(from: (10, 100), to: (10, 110))",
      "const A_arcShifted: path = A",
      "  move A(from: (10, 110), to: (10, 120))",
      "const A_arcFinal: path = A",
      "  point ArcCut = coordinate(x: 7.0710678118654755, y: 117.07106781186548)",
      "  line PartArc = split(source: A_arcShifted, at: ArcCut)",
      "}",
      "instance First = Draft(width: 20)",
      "instance Second = Draft(width: 40)",
      "line Root = segment(start: (200, 0), end: (220, 0))",
      "const Root_base: line = Root",
      "move Root(from: (200, 0), to: (200, 10))",
      "const Root_shifted: line = Root",
      "point RootCut = coordinate(x: 205, y: 0)",
      "line RootPart = split(source: Root_base, at: RootCut)"
    ].join("\n"));
    const diagnostics = fixture.compiled?.diagnostics.filter((diagnostic) => diagnostic.severity === "error") ?? [];
    expect(diagnostics).toEqual([]);
    expect(isRustEligibleFixture(fixture)).toBe(true);

    const options = optionsFor(fixture);
    const baseParts = fixture.elements.filter((element) => element.name === "Part" && element.type === "splitLine");
    expect(baseParts).toHaveLength(2);
    const baseTargets = baseParts.map((element) => {
      const target = options.geometryInputTargetsByElementId?.get(element.id)?.get("baseLineId");
      if (!target || !("kind" in target) || target.kind !== "drawable") {
        throw new Error("expected the split source to lower to a drawable snapshot target");
      }
      expect(target.stagePath).toEqual(["base"]);
      expect(target.elementId).toBe(element.baseLineId);
      return target;
    });
    expect(new Set(baseTargets.map((target) => target.elementId)).size).toBe(2);

    const finalPart = fixture.elements.find((element) => element.name === "PartFinal");
    const finalTarget = finalPart && options.geometryInputTargetsByElementId?.get(finalPart.id)?.get("baseLineId");
    expect(finalTarget).toMatchObject({ kind: "drawable", stagePath: [options.transformationRecipes!.find(recipe => recipe.targets.some(target => target.ownerId === fixture.elements.find(element => element.name === "FinalSource")!.id))!.stageName] });
    const aliasPart = fixture.elements.find((element) => element.name === "PartAlias");
    const aliasTarget = aliasPart && options.geometryInputTargetsByElementId?.get(aliasPart.id)?.get("baseLineId");
    expect(aliasTarget).toMatchObject({ kind: "drawable", stagePath: [options.transformationRecipes!.find(recipe => recipe.targets.some(target => target.ownerId === fixture.elements.find(element => element.name === "AliasSource")!.id))!.stageName] });
    const arcPart = fixture.elements.find((element) => element.name === "PartArc");
    const arcTarget = arcPart && options.geometryInputTargetsByElementId?.get(arcPart.id)?.get("baseLineId");
    expect(arcTarget).toMatchObject({ kind: "drawable", stagePath: [options.transformationRecipes!.find(recipe => recipe.targets.some(target => target.ownerId === fixture.elements.find(element => element.name === "A")!.id))!.stageName] });
    const rootPart = fixture.elements.find((element) => element.name === "RootPart");
    const rootTarget = rootPart && options.geometryInputTargetsByElementId?.get(rootPart.id)?.get("baseLineId");
    expect(rootTarget).toMatchObject({ kind: "drawable", stagePath: ["base"] });

    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = await rustStdio!.evaluate(fixture.elements, options);
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));

    for (const payload of [tsPayload, rustPayload]) {
      const result = evaluationPayloadToResult(payload);
      expect(result.errors).toEqual([]);
      const geometries = (name: string) => fixture.elements
        .filter((element) => element.name === name)
        .map((element) => result.computedGeometry.get(element.id));
      const lengths = (name: string) => geometries(name).map((geometry) =>
        geometry && "length" in geometry ? geometry.length : undefined
      ).sort((left, right) => (left ?? 0) - (right ?? 0));

      expect(lengths("Part")).toEqual([15, 30]);
      expect(lengths("PartFinal")).toEqual([15, 30]);
      expect(lengths("PartPlain")).toEqual([15, 30]);
      expect(lengths("PartAlias")).toEqual([15, 30]);
      expect(lengths("PartMaterial")).toEqual([15, 30]);
      expect(lengths("PartArc")[0]).toBeCloseTo(5 * Math.PI / 2, 6);
      expect(lengths("PartArc")[1]).toBeCloseTo(5 * Math.PI / 2, 6);
      expect(geometries("RootPart")[0]).toMatchObject({
        kind: "line", start: { x: 205, y: 0 }, end: { x: 220, y: 0 }, length: 15
      });

    }
  }, 30000);

  it.each(["line", "path"] as const)("#2738 sends two distinct const %s values to Rust in the compiled join order", async kind => {
    const fixture = fixtureFromSource([
      "nui 1",
      `const First: ${kind} = segment(start:(0,0),end:(10,0))`,
      `const Second: ${kind} = segment(start:(10,0),end:(10,20))`,
      "line Tail = segment(start:(10,20),end:(40,20))",
      "line Forward = join(paths:[First,Second,Tail],closed:false)",
      "line Backward = join(paths:[Tail,Second,First],closed:false)"
    ].join("\n"), true);
    expect(fixture.compiled?.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const payload = await rustStdio!.evaluateInput(buildRustEvaluationInput(fixture.elements, optionsFor(fixture)));
    const result = evaluationPayloadToResult(payload);
    expect(result.errors).toEqual([]);
    for (const [name, lengths] of [["Forward", [10, 20, 30]], ["Backward", [30, 20, 10]]] as const) {
      const joined = [...result.computedGeometry.values()].find(geometry => geometry.name === name);
      if (joined?.kind !== "joinedPath") throw new Error(`Missing join ${name}`);
      expect(joined.segments.map(segment => Math.hypot(segment.end.x - segment.start.x, segment.end.y - segment.start.y)))
        .toEqual(lengths);
    }
  });

  it("consumes authored-order selected drawable join snapshots in root and Module evaluation", async () => {
    const rootFixture = fixtureFromSource([
      "nui 1",
      "line L = segment(start: (0, 0), end: (10, 0))",
      "const L_base: line = L",
      "move L(from: (0, 0), to: (0, 20))",
      "const L_shifted: line = L",
      "move L(from: (0, 20), to: (0, 50))",
      "const L_finish: line = L",
      "line Tail = segment(start: (30, 20), end: (10, 20))",
      "line OnlyFinal = segment(start: (10, 50), end: (20, 50))",
      "line Shifted = join(paths: [L_shifted], closed: false)",
      "line Base = join(paths: [L_base], closed: false)",
      "line Final = join(paths: [L], closed: false)",
      "line Ordered = join(paths: [L_shifted, Tail], closed: false)",
      "line FinalOnlyTail = join(paths: [L_shifted, OnlyFinal], closed: false)"
    ].join("\n"));
    const moduleFixture = fixtureFromSource([
      "nui 1",
      "module Draft() {",
      "  line L = segment(start: (0, 0), end: (10, 0))",
      "const L_base: line = L",
      "  move L(from: (0, 0), to: (0, 20))",
      "const L_shifted: line = L",
      "  move L(from: (0, 20), to: (0, 50))",
      "const L_finish: line = L",
      "  line Tail = segment(start: (30, 20), end: (10, 20))",
      "  line OnlyFinal = segment(start: (10, 50), end: (20, 50))",
      "  line Shifted = join(paths: [L_shifted], closed: false)",
      "  line Base = join(paths: [L_base], closed: false)",
      "  line Final = join(paths: [L], closed: false)",
      "  line Ordered = join(paths: [L_shifted, Tail], closed: false)",
      "}",
      "instance Use = Draft()"
    ].join("\n"));

    const verify = async (fixture: ReturnType<typeof fixtureFromSource>, parentName?: string) => {
      const diagnostics = fixture.compiled?.diagnostics.filter((diagnostic) => diagnostic.severity === "error") ?? [];
      expect(diagnostics).toEqual([]);
      expect(isRustEligibleFixture(fixture)).toBe(true);
      const options = optionsFor(fixture);
      const rustInput = buildRustEvaluationInput(fixture.elements, options);
      const targetFor = (name: string) => {
        const parent = parentName ? fixture.elements.find((element) => element.name === parentName) : undefined;
        const element = fixture.elements.find((candidate) => candidate.name === name && (!parent || candidate.parentGroupId === parent.id));
        if (!element) throw new Error(`missing join ${name}`);
        const targets = options.geometryInputTargetsByElementId?.get(element.id)?.get("pathIds");
        return { element, targets };
      };
      const ordered = targetFor("Ordered");
      expect(Array.isArray(ordered.targets)).toBe(true);
      if (!Array.isArray(ordered.targets)) throw new Error("expected a complete ordered canonical target list");
      expect(ordered.targets.map(target => capturedReferenceTarget(fixture, target).stagePath)).toEqual([
        [options.transformationRecipes![0]!.stageName], ["final"]
      ]);
      expect(rustInput.geometryInputTargets?.find((entry) => entry.elementId === ordered.element.id)?.parameters)
        .toEqual([{ parameterKey: "pathIds", target: ordered.targets }]);

      const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
      const rustPayload = await rustStdio!.evaluateInput(rustInput);
      expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
      const result = evaluationPayloadToResult(tsPayload);
      const joinedFor = (name: string) => {
        const { element } = targetFor(name);
        const geometry = result.computedGeometry.get(element.id);
        if (!geometry || geometry.kind !== "joinedPath") throw new Error(`expected ${name} joined geometry`);
        return geometry;
      };
      const shifted = joinedFor("Shifted");
      expect(shifted).toMatchObject({ start: { x: 0, y: 20 }, end: { x: 10, y: 20 }, length: 10 });
      expect(joinedFor("Base")).toMatchObject({ start: { x: 0, y: 0 }, end: { x: 10, y: 0 }, length: 10 });
      expect(joinedFor("Final")).toMatchObject({ start: { x: 0, y: 50 }, end: { x: 10, y: 50 }, length: 10 });
      expect(joinedFor("Ordered").segments.map((segment) => [segment.start.x, segment.start.y, segment.end.x, segment.end.y]))
        .toEqual([[0, 20, 10, 20], [10, 20, 30, 20]]);
      if (!parentName) {
        const finalOnly = targetFor("FinalOnlyTail").element;
        expect(result.computedGeometry.has(finalOnly.id)).toBe(false);
        expect(result.errors.some((error) => error.elementId === finalOnly.id)).toBe(true);
      }
    };

    await verify(rootFixture);
    await verify(moduleFixture, "Use");
  }, 30000);

  it("consumes immutable geometryValue path targets in joined-path parity", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "line L = segment(start: (100, 0), end: (110, 0))",
      "move L (from: (100, 0), to: (100, 50))",
      "const BasePath: path = segment(start: (0, 20), end: (10, 20))",
      "line Joined = join(paths: [BasePath], closed: false)"
    ].join("\n"));
    expect(fixture.compiled?.diagnostics.filter((diagnostic) => diagnostic.severity === "error") ?? []).toEqual([]);
    const options = optionsFor(fixture);
    const joined = fixture.elements.find((element) => element.name === "Joined");
    const owner = fixture.elements.find((element) => element.name === "L");
    if (!joined || !owner) throw new Error("missing joined-path fixture elements");
    const targets = options.geometryInputTargetsByElementId?.get(joined.id)?.get("pathIds");
    expect(Array.isArray(targets)).toBe(true);
    if (!Array.isArray(targets)) throw new Error("expected canonical ordered path targets");
    expect(targets).toHaveLength(1);
    const target = targets[0]!;
    expect(target).toMatchObject({ kind: "geometryValue", geometryType: "path" });
    if (target.kind !== "geometryValue") throw new Error("expected immutable geometry-value path target");

    const rustInput = buildRustEvaluationInput(fixture.elements, options);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = await rustStdio!.evaluateInput(rustInput);
    const result = evaluationPayloadToResult(tsPayload);
    const rustResult = evaluationPayloadToResult(rustPayload);
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
    expect(result.computedGeometryValues?.get(geometryValueOccurrenceKey(target.occurrence))?.value)
      .toMatchObject({ kind: "line", start: { x: 0, y: 20 }, end: { x: 10, y: 20 } });
    expect(rustResult.computedGeometryValues?.get(geometryValueOccurrenceKey(target.occurrence))?.value)
      .toEqual(result.computedGeometryValues?.get(geometryValueOccurrenceKey(target.occurrence))?.value);
    expect(result.computedGeometry.get(owner.id)).toMatchObject({ start: { y: 50 }, end: { y: 50 } });
    expect(result.computedGeometry.get(joined.id)).toMatchObject({
      kind: "joinedPath", start: { x: 0, y: 20 }, end: { x: 10, y: 20 }
    });
  }, 30000);

  it("preserves ordered first-path reversal across drawable and pure joined paths", async () => {
    const fixture = readParityFixture(repoRoot, "nui1-joined-path.nui");
    expect(fixture.compiled?.diagnostics.filter((diagnostic) => diagnostic.severity === "error") ?? []).toEqual([]);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const options = optionsFor(fixture);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = await rustStdio!.evaluate(fixture.elements, options);
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));

    const results = [evaluationPayloadToResult(tsPayload), evaluationPayloadToResult(rustPayload)];
    const element = (name: string) => fixture.elements.find((candidate) => candidate.name === name)!;
    const bindingFor = (name: string) => fixture.compiled?.doc.bindingAnalysis?.catalog.bindings.find((binding) => binding.name === name);
    const valueEntryFor = (name: string) => {
      const binding = bindingFor(name);
      if (!binding) throw new Error(`missing ${name} binding`);
      const entry = options.geometryValueProgram?.find((candidate) => candidate.sourceStatementIndex === binding.statementIndex);
      if (!entry) throw new Error(`missing ${name} geometry value occurrence`);
      return entry;
    };
    const valueFor = (result: ReturnType<typeof evaluationPayloadToResult>, name: string) =>
      result.computedGeometryValues?.get(geometryValueOccurrenceKey(valueEntryFor(name).occurrence))?.value;
    const coordinates = (geometry: ComputedJoinedPath) =>
      geometry.segments.map((segment) => [segment.start.x, segment.start.y, segment.end.x, segment.end.y]);

    for (const result of results) {
      expect(result.errors).toEqual([]);
      expect(result.geometryValueErrors).toEqual([expect.objectContaining({
        occurrence: valueEntryFor("BoundaryAuthoredJoin").occurrence,
        message: "join geometry value construction paths are not continuous in the specified order."
      })]);
      const issueJoin = result.computedGeometry.get(element("J").id);
      if (issueJoin?.kind !== "joinedPath") throw new Error("expected drawable issue join");
      expect(issueJoin).toMatchObject({
        pathIds: [element("A").id, element("B").id, element("C").id],
        start: { x: 0, y: 0 }, end: { x: 30, y: 0 }, length: 30, closed: false
      });
      expect(coordinates(issueJoin)).toEqual([
        [0, 0, 10, 0], [10, 0, 20, 0], [20, 0, 30, 0]
      ]);
      expect(result.computedGeometry.get(element("A").id)).toMatchObject({
        start: { x: 10, y: 0 }, end: { x: 0, y: 0 }
      });

      const two = result.computedGeometry.get(element("TwoInput").id);
      if (two?.kind !== "joinedPath") throw new Error("expected two-input join");
      expect(coordinates(two)).toEqual([[0, 0, 10, 0], [10, 0, 20, 0]]);
      const startEnd = result.computedGeometry.get(element("StartEnd").id);
      if (startEnd?.kind !== "joinedPath") throw new Error("expected start-to-end join");
      expect(coordinates(startEnd)).toEqual([
        [0, 40, 10, 40], [10, 40, 20, 40], [20, 40, 30, 40]
      ]);
      const triangle = result.computedGeometry.get(element("Triangle").id);
      if (triangle?.kind !== "joinedPath") throw new Error("expected closed triangle");
      expect(triangle).toMatchObject({ start: { x: 0, y: 80 }, end: { x: 0, y: 80 }, closed: true });
      expect(triangle.segments).toHaveLength(3);
      expect(triangle.length).toBeCloseTo(20 + Math.sqrt(200), 10);
      const authored = result.computedGeometry.get(element("AuthoredFirst").id);
      if (authored?.kind !== "joinedPath") throw new Error("expected authored-first success");
      expect(coordinates(authored)).toEqual([[0, 120, 10, 120], [10, 120, 0, 120]]);
      const single = result.computedGeometry.get(element("Single").id);
      if (single?.kind !== "joinedPath") throw new Error("expected single-input join");
      expect(coordinates(single)).toEqual([[10, 0, 0, 0]]);
      const repeated = result.computedGeometry.get(element("Repeated").id);
      if (repeated?.kind !== "joinedPath") throw new Error("expected repeated-input join");
      expect(repeated.pathIds).toEqual([element("A").id, element("A").id]);
      expect(coordinates(repeated)).toEqual([[10, 0, 0, 0], [0, 0, 10, 0]]);

      const closureOpen = result.computedGeometry.get(element("ClosureOpen").id);
      const closureRetry = result.computedGeometry.get(element("ClosureRetry").id);
      if (closureOpen?.kind !== "joinedPath" || closureRetry?.kind !== "joinedPath") {
        throw new Error("expected closure control and closure-triggered retry results");
      }
      expect(closureOpen).toMatchObject({
        pathIds: [element("ClosureA").id, element("ClosureB").id],
        start: { x: 0, y: 160 }, end: { x: 2e-9, y: 160 }, closed: false
      });
      expect(closureOpen.length).toBeCloseTo(2.75e-9, 16);
      expect(coordinates(closureOpen)).toEqual([
        [0, 160, 1.5e-9, 160], [0.75e-9, 160, 2e-9, 160]
      ]);
      expect(closureRetry).toMatchObject({
        pathIds: [element("ClosureA").id, element("ClosureB").id],
        start: { x: 1.5e-9, y: 160 }, end: { x: 2e-9, y: 160 }, closed: true
      });
      expect(closureRetry.length).toBeCloseTo(2.75e-9, 16);
      expect(coordinates(closureRetry)).toEqual([
        [1.5e-9, 160, 0, 160], [0.75e-9, 160, 2e-9, 160]
      ]);
      expect(result.computedGeometry.get(element("ClosureA").id)).toMatchObject({
        start: { x: 0, y: 160 }, end: { x: 1.5e-9, y: 160 }
      });
      expect(result.computedGeometry.get(element("ClosureB").id)).toMatchObject({
        start: { x: 0.75e-9, y: 160 }, end: { x: 2e-9, y: 160 }
      });

      const closureOpenValue = valueFor(result, "ClosureOpenValue");
      const closureRetryValue = valueFor(result, "ClosureRetryValue");
      if (closureOpenValue?.kind !== "joinedPath" || closureRetryValue?.kind !== "joinedPath") {
        throw new Error("expected pure closure control and retry values");
      }
      expect(closureOpenValue).toMatchObject({
        start: { x: 0, y: 160 }, end: { x: 2e-9, y: 160 }, closed: false
      });
      expect(closureOpenValue.length).toBeCloseTo(2.75e-9, 16);
      expect(closureOpenValue.segments.map(({ start, end }) => [start.x, start.y, end.x, end.y]))
        .toEqual([[0, 160, 1.5e-9, 160], [0.75e-9, 160, 2e-9, 160]]);
      expect(closureRetryValue).toMatchObject({
        start: { x: 1.5e-9, y: 160 }, end: { x: 2e-9, y: 160 }, closed: true
      });
      expect(closureRetryValue.length).toBeCloseTo(2.75e-9, 16);
      expect(closureRetryValue.segments.map(({ start, end }) => [start.x, start.y, end.x, end.y]))
        .toEqual([[1.5e-9, 160, 0, 160], [0.75e-9, 160, 2e-9, 160]]);

      const boundaryArc = valueFor(result, "BoundaryArc");
      const boundaryActual = valueFor(result, "BoundaryActualJoin");
      const boundaryAuthored = valueFor(result, "BoundaryAuthoredJoin");
      if (boundaryActual?.kind !== "joinedPath") throw new Error("expected the computed reversed-arc endpoint to connect");
      expect(boundaryArc).toMatchObject({ kind: "arcLine", startAngleDeg: 0.1 });
      expect(boundaryArc && boundaryArc.kind === "arcLine" ? boundaryArc.sweepAngleDeg : undefined).toBeCloseTo(179.9, 12);
      const reversedEndAngle = (0.1 + 179.9) - 179.9;
      const computedReversedEndY = 20000000 * Math.sin(reversedEndAngle * Math.PI / 180);
      expect(Math.abs(computedReversedEndY - 34906.56731796444)).toBeLessThan(1e-9);
      expect(Math.abs(computedReversedEndY - 34906.56731796642)).toBeGreaterThan(1e-9);
      expect(boundaryActual).toMatchObject({
        closed: false,
        segments: [
          { kind: "arc" },
          { kind: "line", start: { x: 19999969.538265754, y: 34906.56731796444 }, end: { x: 19999979.538265754, y: 34906.56731796444 } }
        ]
      });
      expect(boundaryActual.segments[0]?.kind).toBe("arc");
      if (boundaryActual.segments[0]?.kind !== "arc") throw new Error("expected reversed arc primitive");
      expect(boundaryActual.segments[0].startAngleDeg).toBeCloseTo(180, 12);
      expect(boundaryActual.segments[0].sweepAngleDeg).toBeCloseTo(-179.9, 12);
      expect(boundaryAuthored).toBeUndefined();

      expect(valueFor(result, "P")).toMatchObject({
        kind: "joinedPath", start: { x: 0, y: 0 }, end: { x: 30, y: 0 }, length: 30, closed: false
      });
      expect(valueFor(result, "TwoInputValue")).toMatchObject({
        kind: "joinedPath", start: { x: 0, y: 0 }, end: { x: 20, y: 0 }, length: 20, closed: false
      });
      expect(valueFor(result, "StartEndValue")).toMatchObject({
        kind: "joinedPath", start: { x: 0, y: 40 }, end: { x: 30, y: 40 }, length: 30, closed: false
      });
      expect(valueFor(result, "TriangleValue")).toMatchObject({
        kind: "joinedPath", start: { x: 0, y: 80 }, end: { x: 0, y: 80 }, closed: true
      });
      expect(valueFor(result, "AuthoredFirstValue")).toMatchObject({
        kind: "joinedPath", start: { x: 0, y: 120 }, end: { x: 0, y: 120 }, closed: false,
        segments: [
          { start: { x: 0, y: 120 }, end: { x: 10, y: 120 } },
          { start: { x: 10, y: 120 }, end: { x: 0, y: 120 } }
        ]
      });
    }
  }, 30000);

  it("accumulates independent point input diagnostics across the persistent Rust stdio boundary", async () => {
    const evaluateSource = async (source: string) => {
      const fixture = fixtureFromSource(source);
      const options = optionsFor(fixture);
      expect(isRustEligibleFixture(fixture)).toBe(true);
      const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
      const rustPayload = await rustStdio!.evaluate(fixture.elements, options);
      const ts = evaluationPayloadToResult(tsPayload);
      const rust = evaluationPayloadToResult(rustPayload);
      expect(rust.errors).toEqual(ts.errors);
      return { fixture, ts, rust };
    };

    const bothAxes = await evaluateSource([
      "nui 1",
      "point A = coordinate(x: 1 / 0, y: sqrt(-1))"
    ].join("\n"));
    const bothAxesPoint = bothAxes.fixture.elements.find((element) => element.name === "A")!;
    for (const result of [bothAxes.ts, bothAxes.rust]) {
      expect(result.computedGeometry.has(bothAxesPoint.id)).toBe(false);
      expect(result.errors).toHaveLength(2);
      expect(result.errors.map((error) => error.missingDependencyId)).toEqual(["1 / 0", "sqrt(-1)"]);
    }

    const diagnosticKeys = (result: { errors: readonly { elementName: string; missingDependencyId: string }[] }) =>
      result.errors.map(({ elementName, missingDependencyId }) => ({ elementName, missingDependencyId }));
    const typedBefore = await evaluateSource([
      "nui 1",
      "const Pad: number = 9",
      "point A = coordinate(x: 1 / 0, y: sqrt(-1))"
    ].join("\n"));
    const typedAfter = await evaluateSource([
      "nui 1",
      "point A = coordinate(x: 1 / 0, y: sqrt(-1))",
      "const Pad: number = 9"
    ].join("\n"));
    for (const evaluated of [typedBefore, typedAfter]) {
      const inputBindings = [...(evaluated.fixture.compiled?.doc.numericBindings?.values() ?? [])]
        .filter((binding) => binding.parameterKey === "x" || binding.parameterKey === "y");
      expect(inputBindings.map((binding) => binding.parameterKey)).toEqual(["x", "y"]);
      expect(inputBindings.every((binding) => binding.typedExpression !== undefined)).toBe(true);
    }
    for (const evaluated of [typedBefore, typedAfter]) {
      const point = evaluated.fixture.elements.find((element) => element.name === "A")!;
      for (const result of [evaluated.ts, evaluated.rust]) {
        expect(result.computedGeometry.has(point.id)).toBe(false);
        expect(diagnosticKeys(result)).toEqual([
          { elementName: "A", missingDependencyId: "1 / 0" },
          { elementName: "A", missingDependencyId: "sqrt(-1)" }
        ]);
      }
    }
    expect(diagnosticKeys(typedBefore.ts)).toEqual(diagnosticKeys(bothAxes.ts));
    expect(diagnosticKeys(typedAfter.ts)).toEqual(diagnosticKeys(bothAxes.ts));

    const multipleTyped = await evaluateSource([
      "nui 1",
      "const Pad: number = 9",
      "point First = coordinate(x: 1 / 0, y: sqrt(-1))",
      "point Second = coordinate(x: sqrt(-1), y: 1 / 0)"
    ].join("\n"));
    for (const result of [multipleTyped.ts, multipleTyped.rust]) {
      for (const name of ["First", "Second"]) {
        const point = multipleTyped.fixture.elements.find((element) => element.name === name)!;
        expect(result.computedGeometry.has(point.id)).toBe(false);
      }
      expect(diagnosticKeys(result)).toEqual([
        { elementName: "First", missingDependencyId: "1 / 0" },
        { elementName: "First", missingDependencyId: "sqrt(-1)" },
        { elementName: "Second", missingDependencyId: "sqrt(-1)" },
        { elementName: "Second", missingDependencyId: "1 / 0" }
      ]);
    }

    const oneTypedAxis = await evaluateSource([
      "nui 1",
      "const Pad: number = 9",
      "point A = coordinate(x: 1 / 0, y: 4)"
    ].join("\n"));
    const oneTypedAxisPoint = oneTypedAxis.fixture.elements.find((element) => element.name === "A")!;
    for (const result of [oneTypedAxis.ts, oneTypedAxis.rust]) {
      expect(result.computedGeometry.has(oneTypedAxisPoint.id)).toBe(false);
      expect(diagnosticKeys(result)).toEqual([{ elementName: "A", missingDependencyId: "1 / 0" }]);
    }

    const disabledTyped = await evaluateSource([
      "nui 1",
      "const Pad: number = 9",
      "if (false) {", "  point A = coordinate(x: 1 / 0, y: sqrt(-1))", "}"
    ].join("\n"));
    const disabledTypedPoint = disabledTyped.fixture.elements.find((element) => element.name === "A")!;
    for (const result of [disabledTyped.ts, disabledTyped.rust]) {
      expect(result.computedGeometry.has(disabledTypedPoint.id)).toBe(false);
      expect(result.errors).toEqual([]);
    }

    const typedCascade = await evaluateSource([
      "nui 1",
      "const Pad: number = 9",
      "point Broken = coordinate(x: 1 / 0, y: 0)",
      "point Child = offset(from: Broken, dx: sqrt(-1), dy: 1)"
    ].join("\n"));
    const typedBrokenPoint = typedCascade.fixture.elements.find((element) => element.name === "Broken")!;
    const typedChildPoint = typedCascade.fixture.elements.find((element) => element.name === "Child")!;
    for (const result of [typedCascade.ts, typedCascade.rust]) {
      expect(result.computedGeometry.has(typedBrokenPoint.id)).toBe(false);
      expect(result.computedGeometry.has(typedChildPoint.id)).toBe(false);
      expect(result.errors).toHaveLength(2);
      expect(result.errors.map(({ elementName, missingDependencyId }) => ({ elementName, missingDependencyId })))
        .toEqual([
          { elementName: "Broken", missingDependencyId: "1 / 0" },
          { elementName: "Child", missingDependencyId: typedBrokenPoint.id }
        ]);
      expect(result.errors.some((error) => error.missingDependencyId === "sqrt(-1)")).toBe(false);
    }

    const oneAxis = await evaluateSource([
      "nui 1",
      "point A = coordinate(x: 1 / 0, y: 4)"
    ].join("\n"));
    const oneAxisPoint = oneAxis.fixture.elements.find((element) => element.name === "A")!;
    for (const result of [oneAxis.ts, oneAxis.rust]) {
      expect(result.computedGeometry.has(oneAxisPoint.id)).toBe(false);
      expect(result.errors).toHaveLength(1);
      expect(result.errors[0].missingDependencyId).toBe("1 / 0");
    }

    const disabled = await evaluateSource([
      "nui 1",
      "if (false) {", "  point A = coordinate(x: 1 / 0, y: sqrt(-1))", "}"
    ].join("\n"));
    const disabledPoint = disabled.fixture.elements.find((element) => element.name === "A")!;
    for (const result of [disabled.ts, disabled.rust]) {
      expect(result.computedGeometry.has(disabledPoint.id)).toBe(false);
      expect(result.errors).toEqual([]);
    }

    const cascade = await evaluateSource([
      "nui 1",
      "point Broken = coordinate(x: 1 / 0, y: 0)",
      "point Child = offset(from: Broken, dx: sqrt(-1), dy: 1)"
    ].join("\n"));
    const brokenPoint = cascade.fixture.elements.find((element) => element.name === "Broken")!;
    const childPoint = cascade.fixture.elements.find((element) => element.name === "Child")!;
    for (const result of [cascade.ts, cascade.rust]) {
      expect(result.computedGeometry.has(brokenPoint.id)).toBe(false);
      expect(result.computedGeometry.has(childPoint.id)).toBe(false);
      expect(result.errors).toHaveLength(2);
      expect(result.errors.map((error) => error.elementId)).toEqual([brokenPoint.id, childPoint.id]);
      expect(result.errors[1].missingDependencyId).toBe(brokenPoint.id);
      expect(result.errors.some((error) => error.missingDependencyId === "sqrt(-1)")).toBe(false);
    }

    const offsetInputs = await evaluateSource([
      "nui 1",
      "point Base = coordinate(x: 0, y: 0)",
      "point Offset = offset(from: Base, dx: 1 / 0, dy: sqrt(-1))"
    ].join("\n"));
    const offsetPoint = offsetInputs.fixture.elements.find((element) => element.name === "Offset")!;
    for (const result of [offsetInputs.ts, offsetInputs.rust]) {
      expect(result.computedGeometry.has(offsetPoint.id)).toBe(false);
      expect(result.errors.map((error) => error.missingDependencyId)).toEqual(["1 / 0", "sqrt(-1)"]);
    }

    const polarInputs = await evaluateSource([
      "nui 1",
      "point Base = coordinate(x: 0, y: 0)",
      "point Polar = polar(from: Base, angle: 1 / 0, distance: sqrt(-1))"
    ].join("\n"));
    const polarPoint = polarInputs.fixture.elements.find((element) => element.name === "Polar")!;
    for (const result of [polarInputs.ts, polarInputs.rust]) {
      expect(result.computedGeometry.has(polarPoint.id)).toBe(false);
      expect(result.errors.map((error) => error.missingDependencyId)).toEqual(["1 / 0", "sqrt(-1)"]);
    }

    const divisionAnchors = await evaluateSource([
      "nui 1",
      "point Between = between(start: (1 / 0, sqrt(-1)), end: (1 / 0, sqrt(-1)), ratio: 0.5)"
    ].join("\n"));
    const divisionPoint = divisionAnchors.fixture.elements.find((element) => element.name === "Between")!;
    for (const result of [divisionAnchors.ts, divisionAnchors.rust]) {
      expect(result.computedGeometry.has(divisionPoint.id)).toBe(false);
      expect(result.errors).toHaveLength(4);
      expect(result.errors.map((error) => error.missingDependencyId)).toEqual([
        "1 / 0", "sqrt(-1)", "1 / 0", "sqrt(-1)"
      ]);
    }
  }, 30000);

  it("keeps immutable geometry values on the canonical dependency execution timeline", async () => {
    const evaluatePureCoordinate = async (source: string, expectForwardSourcePosition: boolean) => {
      const fixture = fixtureFromSource(source, true);
      const options = optionsFor(fixture);
      const use = fixture.elements.find((element) => element.name === "Use");
      const selBinding = fixture.compiled?.doc.bindingAnalysis?.catalog.bindings.find(
        (binding) => binding.kind === "typed" && binding.name === "sel"
      );
      const selEntry = selBinding
        ? options.geometryValueProgram?.find((entry) => entry.sourceStatementIndex === selBinding.statementIndex)
        : undefined;
      const graph = fixture.compiled?.doc.typedDependencyGraph;
      if (!use || !selEntry || !graph) throw new Error("expected Use and sel geometry value with a compiled dependency graph");

      const useSourcePosition = options.scalarExecutionPositionByElementId?.get(use.id) ??
        options.statementInfoByElementId?.get(use.id)?.statementIndex;
      expect(fixture.compiled?.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
      expect(useSourcePosition).toBeDefined();
      expect(selEntry.sourceExecutionPosition).toBeDefined();
      if (useSourcePosition !== undefined && selEntry.sourceExecutionPosition !== undefined) {
        expect(selEntry.sourceExecutionPosition > useSourcePosition).toBe(expectForwardSourcePosition);
      }
      const hasLinearMutationTimeline = Boolean(
        options.conditionalOwnerStatementIdByElementId?.size ||
        options.forGroupMutationOwnerByElementId?.size ||
        options.moduleConditionalOwnerStatementIdByElementId?.size ||
        options.moduleForGroupExecutionOwnerByElementId?.size ||
        options.bindingVersions?.immutableForGroups?.size ||
        options.bindingVersions?.moduleForGroupExecutionOwnersByStatementId?.size ||
        options.bindingVersions?.versions.some((version) =>
          version.predecessorId !== undefined || version.control.ownerChain.length > 0
        )
      );
      expect(hasLinearMutationTimeline).toBe(false);

      const dependencyOrder = resolveTypedDependencyGraphRuntime(graph, new Map()).dependencyOrder;
      const valueRank = dependencyOrder.indexOf(`geometry-value:${geometryValueOccurrenceKey(selEntry.occurrence)}`);
      const consumerRank = dependencyOrder.indexOf(`element:${use.id}`);
      expect(valueRank).toBeGreaterThanOrEqual(0);
      expect(consumerRank).toBeGreaterThanOrEqual(0);
      expect(valueRank).toBeLessThan(consumerRank);

      expect(isRustEligibleFixture(fixture)).toBe(true);
      const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
      const rustPayload = await rustStdio!.evaluate(fixture.elements, options);
      expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
      return {
        use,
        ts: evaluationPayloadToResult(tsPayload),
        rust: evaluationPayloadToResult(rustPayload)
      };
    };
    const pureCoordinateSource = (forward: boolean, padded: boolean) => {
      const lines = ["nui 1"];
      if (padded) lines.push("", "const UnrelatedBefore: number = 7", "", "const UnrelatedBeforeUse: number = 8", "");
      if (forward) {
        lines.push("point Use = from(source: sel)");
        if (padded) lines.push("", "const UnrelatedBetween: number = 11", "");
        lines.push("const sel: point = coordinate(x: 3, y: 4)");
      } else {
        lines.push("const sel: point = coordinate(x: 3, y: 4)");
        if (padded) lines.push("", "const UnrelatedBetween: number = 11", "");
        lines.push("point Use = from(source: sel)");
      }
      return lines.join("\n");
    };
    for (const [forward, padded] of [[true, false], [true, true], [false, false], [false, true]] as const) {
      const result = await evaluatePureCoordinate(pureCoordinateSource(forward, padded), forward);
      for (const evaluated of [result.ts, result.rust]) {
        expect(evaluated.errors).toEqual([]);
        expect(evaluated.warnings).toEqual([]);
        expect(evaluated.computedGeometry.get(result.use.id)).toMatchObject({ kind: "point", x: 3, y: 4 });
      }
    }

    const selectedLazySource = [
      "nui 1",
      "const sel: point = coordinate(x: 3, y: 4)",
      "const Selected: point =",
      "  if (true) {",
      "    sel",
      "  } else {",
      "    coordinate(x: 1, y: 2)",
      "  }",
      "line Use = segment(start: Selected, end: (0, 0))"
    ].join("\n");
    const selectedLazyValue = fixtureFromSource(selectedLazySource, true);
    const selectedLazyOptions = optionsFor(selectedLazyValue);
    const selectedLazyTsPayload = evaluateElementsReferencePayload(selectedLazyValue.elements, selectedLazyOptions);
    const selectedLazyRustPayload = await rustStdio!.evaluate(selectedLazyValue.elements, selectedLazyOptions);
    expect(selectedLazyValue.compiled?.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(isRustEligibleFixture(selectedLazyValue)).toBe(true);
    expect(normalizeParityPayload(selectedLazyRustPayload)).toEqual(normalizeParityPayload(selectedLazyTsPayload));
    const selectedUse = selectedLazyValue.elements.find((element) => element.name === "Use")!;
    for (const payload of [selectedLazyTsPayload, selectedLazyRustPayload]) {
      const result = evaluationPayloadToResult(payload);
      expect(result.errors).toEqual([]);
      expect(result.warnings).toEqual([]);
      expect(result.computedGeometry.get(selectedUse.id)).toMatchObject({
        kind: "line",
        start: { x: 3, y: 4 },
        end: { x: 0, y: 0 }
      });
    }

    const unavailableForwardValue = fixtureFromSource([
      "nui 1",
      "point Use = from(source: sel)",
      "const sel: point = Disabled",
      "point Disabled = coordinate(x: 1 / 0, y: 4)"
    ].join("\n"), true);
    const unavailableForwardOptions = optionsFor(unavailableForwardValue);
    const unavailableForwardTsPayload = evaluateElementsReferencePayload(unavailableForwardValue.elements, unavailableForwardOptions);
    const unavailableForwardRustPayload = await rustStdio!.evaluate(unavailableForwardValue.elements, unavailableForwardOptions);
    expect(unavailableForwardValue.compiled?.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(isRustEligibleFixture(unavailableForwardValue)).toBe(true);
    expect(normalizeParityPayload(unavailableForwardRustPayload)).toEqual(normalizeParityPayload(unavailableForwardTsPayload));
    const unavailableForwardUse = unavailableForwardValue.elements.find((element) => element.name === "Use")!;
    const disabledProducer = unavailableForwardValue.elements.find((element) => element.name === "Disabled")!;
    for (const payload of [unavailableForwardTsPayload, unavailableForwardRustPayload]) {
      const result = evaluationPayloadToResult(payload);
      expect(result.computedGeometry.has(unavailableForwardUse.id)).toBe(false);
      expect(result.errors).toEqual(expect.arrayContaining([
        expect.objectContaining({
          elementId: unavailableForwardUse.id,
          missingDependencyId: unavailableForwardUse.id,
          message: expect.stringContaining("source geometry")
        })
      ]));
      expect(result.geometryValueErrors).toEqual(expect.arrayContaining([
        expect.objectContaining({ message: "Geometry value reference is unavailable at runtime." })
      ]));
      expect(result.computedGeometry.has(disabledProducer.id)).toBe(false);
    }

    const sourceFor = (padding: boolean) => [
      "nui 1",
      ...(padding ? ["const PaddingBefore: number = 3"] : []),
      "const Alias: point = Later",
      ...(padding ? ["const PaddingBetween: number = 9"] : []),
      "line Use = segment(start: Alias, end: (0, 0))",
      "point Later = coordinate(x: 20, y: 0)"
    ].join("\n");
    const evaluate = async (source: string) => {
      const fixture = fixtureFromSource(source, true);
      const options = optionsFor(fixture);
      const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
      const rustPayload = await rustStdio!.evaluate(fixture.elements, options);
      const ts = evaluationPayloadToResult(tsPayload);
      const rust = evaluationPayloadToResult(rustPayload);
      const use = fixture.elements.find((element) => element.name === "Use")!;
      const later = fixture.elements.find((element) => element.name === "Later")!;
      const aliasEntry = options.geometryValueProgram?.find((entry) =>
        entry.construction.kind === "reference" && entry.construction.target.statementId === later.id
      );

      expect(isRustEligibleFixture(fixture)).toBe(true);
      expect(aliasEntry).toBeDefined();
      expect(aliasEntry?.sourceExecutionPosition).toBeDefined();
      expect(aliasEntry?.executionPosition).not.toBe(aliasEntry?.sourceStatementIndex);
      expect(rust.errors).toEqual(ts.errors);
      expect(rust.warnings).toEqual(ts.warnings);
      for (const result of [ts, rust]) {
        expect(result.errors).toEqual([]);
        expect(result.warnings).toEqual([]);
        expect(result.computedGeometry.get(use.id)).toMatchObject({
          kind: "line",
          start: { x: 20, y: 0 },
          end: { x: 0, y: 0 }
        });
      }
      return { fixture, ts, rust };
    };

    await evaluate(sourceFor(false));
    await evaluate(sourceFor(true));

    const typedAliasToLaterValue = fixtureFromSource([
      "nui 1",
      "const b: point = a",
      "point Use = from(source: b)",
      "const a: point = coordinate(x: 2, y: 3)"
    ].join("\n"), true);
    const typedAliasOptions = optionsFor(typedAliasToLaterValue);
    const typedAliasValues = typedAliasToLaterValue.compiled?.doc.moduleSemanticAnalysis?.geometryValues ?? [];
    const typedAliasB = typedAliasValues.find((value) => value.name === "b");
    const typedAliasA = typedAliasValues.find((value) => value.name === "a");
    const typedAliasEntry = typedAliasB
      ? typedAliasOptions.geometryValueProgram?.find((entry) => entry.sourceStatementId === typedAliasB.statementId)
      : undefined;
    expect(typedAliasToLaterValue.compiled?.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(typedAliasB?.initializer?.target).toMatchObject({
      kind: "geometryValue",
      statementId: typedAliasA?.statementId,
      backingTarget: null
    });
    expect(typedAliasEntry?.construction).toMatchObject({
      kind: "reference",
      target: { kind: "geometryValue", statementId: typedAliasA?.statementId }
    });
    expect(isRustEligibleFixture(typedAliasToLaterValue)).toBe(true);
    const typedAliasTsPayload = evaluateElementsReferencePayload(typedAliasToLaterValue.elements, typedAliasOptions);
    const typedAliasRustPayload = await rustStdio!.evaluate(typedAliasToLaterValue.elements, typedAliasOptions);
    expect(normalizeParityPayload(typedAliasRustPayload)).toEqual(normalizeParityPayload(typedAliasTsPayload));
    const typedAliasUse = typedAliasToLaterValue.elements.find((element) => element.name === "Use")!;
    for (const payload of [typedAliasTsPayload, typedAliasRustPayload]) {
      const result = evaluationPayloadToResult(payload);
      expect(result.errors).toEqual([]);
      expect(result.warnings).toEqual([]);
      expect(result.computedGeometry.get(typedAliasUse.id)).toMatchObject({ kind: "point", x: 2, y: 3 });
    }

    const inactiveLaterBranch = fixtureFromSource([
      "nui 1",
      "const flag: boolean = false",
      "const Selected: point =",
      "  if (flag) {",
      "    Late",
      "  } else {",
      "    coordinate(x: 3, y: 4)",
      "  }",
      "line Use = segment(start: Selected, end: (0, 0))",
      "point Late = coordinate(x: 20, y: 0)"
    ].join("\n"), true);
    const inactiveLaterOptions = {
      ...optionsFor(inactiveLaterBranch),
      evaluationLimitIndex: inactiveLaterBranch.elements.findIndex((element) => element.name === "Late")
    };
    const inactiveLaterTsPayload = evaluateElementsReferencePayload(inactiveLaterBranch.elements, inactiveLaterOptions);
    const inactiveLaterRustPayload = await rustStdio!.evaluate(inactiveLaterBranch.elements, inactiveLaterOptions);
    expect(inactiveLaterBranch.compiled?.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(isRustEligibleFixture(inactiveLaterBranch)).toBe(true);
    expect(normalizeParityPayload(inactiveLaterRustPayload)).toEqual(normalizeParityPayload(inactiveLaterTsPayload));
    for (const payload of [inactiveLaterTsPayload, inactiveLaterRustPayload]) {
      const result = evaluationPayloadToResult(payload);
      const use = inactiveLaterBranch.elements.find((element) => element.name === "Use")!;
      const late = inactiveLaterBranch.elements.find((element) => element.name === "Late")!;
      expect(result.errors).toEqual([]);
      expect(result.warnings).toEqual([]);
      expect(result.geometryValueErrors ?? []).toEqual([]);
      expect(result.evaluatedElementIds).toContain(use.id);
      expect(result.evaluatedElementIds).not.toContain(late.id);
      expect(result.computedGeometry.get(use.id)).toMatchObject({
        kind: "line",
        start: { x: 3, y: 4 },
        end: { x: 0, y: 0 }
      });
    }

    const laterDeclaration = fixtureFromSource([
      "nui 1",
      "line Use = segment(start: Later, end: (0, 0))",
      "point Later = coordinate(x: 20, y: 0)"
    ].join("\n"), true);
    const laterOptions = optionsFor(laterDeclaration);
    const laterTs = evaluateElementsReferencePayload(laterDeclaration.elements, laterOptions);
    const laterRust = await rustStdio!.evaluate(laterDeclaration.elements, laterOptions);
    for (const payload of [laterTs, laterRust]) {
      const result = evaluationPayloadToResult(payload);
      const use = laterDeclaration.elements.find((element) => element.name === "Use")!;
      expect(result.errors).toEqual([]);
      expect(result.warnings).toEqual([]);
      expect(result.computedGeometry.get(use.id)).toMatchObject({ kind: "line", start: { x: 20, y: 0 } });
    }
    expect(evaluationPayloadToResult(laterRust).errors).toEqual(evaluationPayloadToResult(laterTs).errors);
    expect(evaluationPayloadToResult(laterRust).warnings).toEqual(evaluationPayloadToResult(laterTs).warnings);

    const moduleFixture = fixtureFromSource([
      "nui 1",
      "module M() {",
      "  const P: point = between(start: Target#start, end: Target#end, ratio: 0.5)",
      "  line Target = segment(start: (20, 0), end: (40, 0))",
      "  export { P: P }",
      "}",
      "instance I = M()",
      "line Use = segment(start: I.P, end: (0, 0))"
    ].join("\n"), true);
    const moduleOptions = optionsFor(moduleFixture);
    const moduleTs = evaluateElementsReferencePayload(moduleFixture.elements, moduleOptions);
    const moduleRust = await rustStdio!.evaluate(moduleFixture.elements, moduleOptions);
    expect(isRustEligibleFixture(moduleFixture)).toBe(true);
    expect(evaluationPayloadToResult(moduleRust).errors).toEqual(evaluationPayloadToResult(moduleTs).errors);
    expect(evaluationPayloadToResult(moduleRust).warnings).toEqual(evaluationPayloadToResult(moduleTs).warnings);
    for (const payload of [moduleTs, moduleRust]) {
      const result = evaluationPayloadToResult(payload);
      const use = moduleFixture.elements.find((element) => element.name === "Use")!;
      expect(result.errors).toEqual([]);
      expect(result.warnings).toEqual([]);
      expect(result.computedGeometry.get(use.id)).toMatchObject({ kind: "line", start: { x: 30, y: 0 } });
    }

    const cycleSource = [
      "nui 1",
      "line A = segment(start: B#end, end: (10, 0))",
      "line B = segment(start: A#end, end: (20, 0))"
    ].join("\n");
    const cycleCompile = compileCanonicalText(regenerateCanonicalFromModel(emptyDocument(), 1, true), cycleSource);
    expect(cycleCompile.diagnostics.map((diagnostic) => diagnostic.code)).toContain("dependency-cycle");
  }, 30000);

  it("accepts explicit Module forGroup execution owners across the persistent Rust stdio boundary", async () => {
    const evaluateSource = async (source: string) => {
      const fixture = fixtureFromSource(source);
      const options = optionsFor(fixture);
      expect(isRustEligibleFixture(fixture)).toBe(true);
      const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
      const rustPayload = await rustStdio!.evaluate(fixture.elements, options);
      expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
      return {
        fixture,
        options,
        tsPayload,
        rustPayload,
        ts: evaluationPayloadToResult(tsPayload),
        rust: evaluationPayloadToResult(rustPayload)
      };
    };
    const markRows = (result: ReturnType<typeof evaluationPayloadToResult>) =>
      result.forGroupGeneratedRows?.filter((row) => row.elementName.includes("Mark")) ?? [];
    const observableMarks = (result: ReturnType<typeof evaluationPayloadToResult>) =>
      markRows(result).map((row) => {
        const geometry = result.computedGeometry.get(row.generatedElementId);
        if (geometry?.kind !== "point") throw new Error("generated Mark must have computed point geometry");
        return {
          iterationIndex: row.iterationIndex,
          variableValue: row.variableValue,
          occurrenceIndexes: row.occurrencePath.map((step) => step.iterationIndex),
          x: geometry.x,
          y: geometry.y
        };
      });
    const expectCanonicalOccurrence = (
      fixture: ReturnType<typeof fixtureFromSource>,
      row: ReturnType<typeof markRows>[number]
    ) => {
      expect(row.occurrencePath).toHaveLength(1);
      expect(row.occurrencePath[0]?.iterationIndex).toBe(row.iterationIndex);
      expect(fixture.elements.some((element) =>
        element.type === "forGroup" && element.id === row.occurrencePath[0]?.templateForGroupId
      )).toBe(true);
    };

    const oneIteration = await evaluateSource([
      "nui 1",
      "module M() {",
      "  for i in range(min: 0, max: 0, step: 1) {",
      "    point Mark = coordinate(x: i, y: 0)",
      "  }",
      "}",
      "instance Use = M()"
    ].join("\n"));
    const oneIterationInput = buildRustEvaluationInput(oneIteration.fixture.elements, oneIteration.options);
    expect(oneIterationInput.bindingVersions?.versions).toEqual([]);
    expect(oneIterationInput.bindingVersions?.immutableForGroups ?? []).toEqual([]);
    expect(oneIterationInput.bindingVersions?.forGroupOwners).toHaveLength(1);
    expect(oneIterationInput.bindingVersions?.forGroupOwners[0]).toMatchObject({ moduleExecutionOwner: true });
    for (const result of [oneIteration.ts, oneIteration.rust]) {
      expect(result.errors).toEqual([]);
      const rows = markRows(result);
      expect(rows).toHaveLength(1);
      expectCanonicalOccurrence(oneIteration.fixture, rows[0]!);
      expect(result.computedGeometry.get(rows[0]!.generatedElementId)).toMatchObject({ kind: "point", x: 0, y: 0 });
    }

    const twoIterations = await evaluateSource([
      "nui 1",
      "module M() {",
      "  for i in range(min: 0, max: 1, step: 1) {",
      "    point Mark = coordinate(x: i, y: 0)",
      "  }",
      "}",
      "instance Use = M()"
    ].join("\n"));
    for (const result of [twoIterations.ts, twoIterations.rust]) {
      expect(result.errors).toEqual([]);
      const rows = markRows(result);
      expect(rows).toHaveLength(2);
      rows.forEach((row) => expectCanonicalOccurrence(twoIterations.fixture, row));
      expect(rows.map((row) => row.iterationIndex)).toEqual([0, 1]);
      expect(rows.map((row) => row.variableValue)).toEqual([0, 1]);
      expect(rows.map((row) => row.occurrencePath.map((step) => step.iterationIndex))).toEqual([[0], [1]]);
      expect(observableMarks(result).map((mark) => [mark.x, mark.y])).toEqual([[0, 0], [1, 0]]);
    }

    const repeatedInstances = await evaluateSource([
      "nui 1",
      "module M() {",
      "  for i in range(min: 0, max: 0, step: 1) {",
      "    point Mark = coordinate(x: i, y: 0)",
      "  }",
      "}",
      "instance First = M()",
      "instance Second = M()"
    ].join("\n"));
    const repeatedRows = markRows(repeatedInstances.rust);
    const moduleInstances = repeatedInstances.fixture.compiled?.doc.moduleSemanticAnalysis?.instances
      .filter((instance) => instance.name === "First" || instance.name === "Second") ?? [];
    const repeatedOrigins = repeatedRows.map((row) => ({
      row,
      origin: repeatedInstances.options.moduleMaterialization?.originByRuntimeElementId.get(row.forGroupId)
    }));
    expect(repeatedInstances.rust.errors).toEqual([]);
    expect(repeatedRows).toHaveLength(2);
    repeatedRows.forEach((row) => expectCanonicalOccurrence(repeatedInstances.fixture, row));
    expect(new Set(repeatedRows.map((row) => row.forGroupId)).size).toBe(2);
    expect(new Set(repeatedRows.map((row) => row.templateElementId)).size).toBe(2);
    expect(new Set(repeatedRows.map((row) => row.generatedElementId)).size).toBe(2);
    expect(repeatedRows.map((row) => row.iterationIndex)).toEqual([0, 0]);
    expect(repeatedRows.map((row) => row.occurrencePath.map((step) => step.iterationIndex))).toEqual([[0], [0]]);
    const owningInstances = repeatedOrigins.map(({ origin }) =>
      moduleInstances.find((instance) => origin?.instancePath.includes(instance.statementId))?.statementId
    );
    expect(owningInstances.every((statementId) => statementId !== undefined)).toBe(true);
    expect(new Set(owningInstances).size).toBe(2);

    const withoutLocal = await evaluateSource([
      "nui 1",
      "module M() {",
      "  for i in range(min: 0, max: 1, step: 1) {",
      "    point Mark = coordinate(x: i, y: 2)",
      "  }",
      "}",
      "instance Use = M()"
    ].join("\n"));
    const withLocal = await evaluateSource([
      "nui 1",
      "module M() {",
      "  for i in range(min: 0, max: 1, step: 1) {",
      "    const unrelated: number = i + 100",
      "    point Mark = coordinate(x: i, y: 2)",
      "  }",
      "}",
      "instance Use = M()"
    ].join("\n"));
    for (const result of [withoutLocal.ts, withoutLocal.rust, withLocal.ts, withLocal.rust]) {
      expect(result.errors).toEqual([]);
      expect(markRows(result)).toHaveLength(2);
    }
    expect(observableMarks(withLocal.ts)).toEqual(observableMarks(withoutLocal.ts));
    expect(observableMarks(withLocal.rust)).toEqual(observableMarks(withoutLocal.rust));
    const withLocalInput = buildRustEvaluationInput(withLocal.fixture.elements, withLocal.options);
    expect(withLocalInput.bindingVersions?.forGroupOwners).toHaveLength(1);
    expect(withLocalInput.bindingVersions?.forGroupOwners[0]).toMatchObject({ moduleExecutionOwner: true });

    const rootLoop = await evaluateSource([
      "nui 1",
      "for i in range(min: 0, max: 1, step: 1) {",
      "  point Mark = coordinate(x: i, y: 2)",
      "}"
    ].join("\n"));
    for (const result of [rootLoop.ts, rootLoop.rust]) {
      expect(result.errors).toEqual([]);
      expect(markRows(result)).toHaveLength(2);
      expect(observableMarks(result)).toEqual(observableMarks(twoIterations.ts).map((mark) => ({ ...mark, y: 2 })));
    }
    const ordinaryOwnerLoop = await evaluateSource([
      "nui 1",
      "for i in range(min: 0, max: 1, step: 1) carry total: number = 0 {",
      "  next total = total + 1",
      "  point Mark = coordinate(x: i, y: 0)",
      "}"
    ].join("\n"));
    const ordinaryOwnerInput = buildRustEvaluationInput(ordinaryOwnerLoop.fixture.elements, ordinaryOwnerLoop.options);
    expect(ordinaryOwnerInput.bindingVersions?.forGroupOwners).toHaveLength(1);
    expect(ordinaryOwnerInput.bindingVersions?.forGroupOwners[0]).not.toHaveProperty("moduleExecutionOwner");
    expect(ordinaryOwnerLoop.rust.errors).toEqual([]);

    const fabricatedInput = buildRustEvaluationInput(oneIteration.fixture.elements, oneIteration.options);
    const fabricatedOwner = fabricatedInput.bindingVersions?.forGroupOwners[0];
    expect(fabricatedOwner?.moduleExecutionOwner).toBe(true);
    if (!fabricatedOwner) throw new Error("expected the Module forGroup owner payload row");
    delete fabricatedOwner.moduleExecutionOwner;
    await expect(rustStdio!.evaluateInput(fabricatedInput)).rejects.toThrow(
      /scalar-payload-invalid-control-owner.*forGroupOwners contains an unused owner/
    );
  }, 60000);

  it("preserves collection statement-for binder values independently of generated ordinals", async () => {
    const evaluateSource = async (source: string) => {
      const fixture = fixtureFromSource(source);
      const options = optionsFor(fixture);
      expect(isRustEligibleFixture(fixture)).toBe(true);
      const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
      const rustPayload = await rustStdio!.evaluate(fixture.elements, options);
      expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
      return {
        fixture,
        options,
        ts: evaluationPayloadToResult(tsPayload),
        rust: evaluationPayloadToResult(rustPayload)
      };
    };
    const markRows = (result: ReturnType<typeof evaluationPayloadToResult>) =>
      result.forGroupGeneratedRows.filter((row) => row.elementName.includes("Mark"));
    const markValues = (result: ReturnType<typeof evaluationPayloadToResult>) =>
      markRows(result).map((row) => {
        const geometry = result.computedGeometry.get(row.generatedElementId);
        if (geometry?.kind !== "point") throw new Error("generated Mark must have computed point geometry");
        return {
          iterationIndex: row.iterationIndex,
          occurrenceIndex: row.occurrencePath[0]?.iterationIndex,
          x: geometry.x
        };
      });
    const expectValuesAndOrdinals = (
      result: ReturnType<typeof evaluationPayloadToResult>,
      expected: readonly number[]
    ) => {
      expect(result.errors).toEqual([]);
      const rows = markRows(result);
      expect(rows.map((row) => row.iterationIndex)).toEqual(expected.map((_, index) => index));
      expect(rows.map((row) => row.occurrencePath.map((step) => step.iterationIndex)))
        .toEqual(expected.map((_, index) => [index]));
      expect(markValues(result).map((row) => row.x)).toEqual(expected);
      expect(rows.every((row) => row.generatedElementId.endsWith(`:${row.iterationIndex}`))).toBe(true);
    };

    const singleton = await evaluateSource([
      "nui 1",
      "const xs: number[] = [2]",
      "for x in xs {",
      "  point Mark = coordinate(x: x, y: 0)",
      "}"
    ].join("\n"));
    for (const result of [singleton.ts, singleton.rust]) expectValuesAndOrdinals(result, [2]);

    const multiMember = await evaluateSource([
      "nui 1",
      "const negative: number = -3",
      "const xs: number[] = [2, 7, negative]",
      "for x in xs {",
      "  point Mark = coordinate(x: x, y: 0)",
      "}"
    ].join("\n"));
    for (const result of [multiMember.ts, multiMember.rust]) expectValuesAndOrdinals(result, [2, 7, -3]);

    const iterationBinding = singleton.fixture.compiled?.doc.bindingAnalysis?.catalog.bindings.find((binding) =>
      binding.kind === "iteration" && binding.name === "x"
    );
    const compiledNumericBinding = [...(singleton.fixture.compiled?.doc.numericBindings?.values() ?? [])]
      .find((binding) => binding.parameterKey === "x");
    expect(iterationBinding).toBeDefined();
    expect(compiledNumericBinding?.references.map((reference) => reference.bindingId)).toEqual([iterationBinding?.id]);
    const rustInput = buildRustEvaluationInput(singleton.fixture.elements, singleton.options);
    const markTemplate = singleton.fixture.elements.find((element) => element.name === "Mark");
    const payloadNumericBinding = rustInput.scalarExpressionPayload?.numericBindings.find((entry) =>
      entry.elementId === markTemplate?.id && entry.parameterKey === "x"
    );
    expect(payloadNumericBinding?.references.map((reference) => reference.bindingId)).toEqual([iterationBinding?.id]);

    const range = await evaluateSource([
      "nui 1",
      "for x in range(min: 2, max: 2, step: 1) {",
      "  point Mark = coordinate(x: x, y: 0)",
      "}"
    ].join("\n"));
    for (const result of [range.ts, range.rust]) expectValuesAndOrdinals(result, [2]);
    expect(markRows(range.ts).map((row) => row.variableValue)).toEqual([2]);

    const carried = await evaluateSource([
      "nui 1",
      "const negative: number = -3",
      "const xs: number[] = [2, 7, negative]",
      "for x in xs carry total: number = 0 {",
      "  next total = total + 1",
      "  point Mark = coordinate(x: x, y: 0)",
      "}"
    ].join("\n"));
    const negativeBinding = carried.fixture.compiled?.doc.bindingAnalysis?.catalog.bindings.find(
      (binding) => binding.kind === "typed" && binding.name === "negative"
    );
    const negativeVersion = carried.options.bindingVersions?.versions.find(
      (version) => version.bindingId === negativeBinding?.id
    );
    const carriedDependencyOrder = carried.options.typedDependencyGraph
      ? resolveTypedDependencyGraphRuntime(carried.options.typedDependencyGraph, new Map()).dependencyOrder
      : undefined;
    if (!negativeBinding || !negativeVersion || !carriedDependencyOrder) {
      throw new Error("expected compiler products for the unranked carried-loop binding");
    }
    expect(carried.options.typedDependencyGraph?.edges.some((edge) =>
      edge.from.kind === "binding" && edge.from.id === negativeBinding.id
    )).toBe(false);
    expect(carriedDependencyOrder).not.toContain(`binding:${negativeBinding.id}`);
    for (const result of [carried.ts, carried.rust]) expectValuesAndOrdinals(result, [2, 7, -3]);

    const paddedAlias = await evaluateSource([
      "nui 1",
      "// harmless source padding",
      "const negative: number = -3",
      "const xs: number[] = [2, 7, negative]",
      "const alias: number[] = xs",
      "const unrelated: number = 100",
      "for x in alias {",
      "  point Mark = coordinate(x: x, y: 0)",
      "}"
    ].join("\n"));
    for (const result of [paddedAlias.ts, paddedAlias.rust]) expectValuesAndOrdinals(result, [2, 7, -3]);
    expect(markValues(paddedAlias.ts).map((row) => row.x)).toEqual(markValues(multiMember.ts).map((row) => row.x));
    expect(markValues(paddedAlias.rust).map((row) => row.x)).toEqual(markValues(multiMember.rust).map((row) => row.x));

    const modulePlacement = await evaluateSource([
      "nui 1",
      "module M() {",
      "  const negative: number = -3",
      "  const items: number[] = [2, 7, negative]",
      "  for x in items {",
      "    point Mark = coordinate(x: x, y: 0)",
      "  }",
      "}",
      "instance Use = M()"
    ].join("\n"));
    for (const result of [modulePlacement.ts, modulePlacement.rust]) expectValuesAndOrdinals(result, [2, 7, -3]);
  }, 60000);

  it("executes the carry-only Module owner case through persistent Rust stdio", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "module M() {",
      "  for i in range(min: 0, max: 0, step: 1) carry n: number = 7 {",
      "    next n = n + 1",
      "  }",
      "  const output: number = n",
      "  export { output: output }",
      "}",
      "instance A = M()",
      "const result: number = A.output"
    ].join("\n"), true);
    const options = optionsFor(fixture);
    const loop = fixture.elements.find((element) => element.type === "forGroup");
    if (!loop || loop.type !== "forGroup") throw new Error("missing carry-only Module forGroup");
    const owner = options.moduleForGroupExecutionOwnerByElementId?.get(loop.id);
    if (!owner) throw new Error("missing canonical carry-only Module execution owner");
    const plan = options.bindingVersions?.immutableForGroups?.get(owner.ownerStatementId);
    if (!plan?.executionOwner) throw new Error("missing carry-only Module immutable-for plan");
    expect(plan.executionOwner).toMatchObject({
      scopeId: owner.scopeId,
      exitSourceOrder: owner.exitSourceOrder,
      iterationBindingId: owner.iterationBindingId
    });
    expect(options.bindingVersions?.moduleForGroupExecutionOwnersByStatementId?.get(owner.ownerStatementId)).toMatchObject({
      kind: owner.kind,
      ownerStatementId: owner.ownerStatementId,
      scopeId: owner.scopeId,
      exitSourceOrder: owner.exitSourceOrder,
      ...(owner.entrySourceOrder !== undefined ? { entrySourceOrder: owner.entrySourceOrder } : {}),
      ...(owner.iterationBindingId ? { iterationBindingId: owner.iterationBindingId } : {})
    });
    expect(options.bindingVersions?.versions.some((version) =>
      version.control.ownerChain.some((candidate) => candidate.kind === "forGroup" && candidate.ownerStatementId === owner.ownerStatementId)
    )).toBe(false);
    expect(isRustEligibleFixture(fixture)).toBe(true);

    const rustInput = buildRustEvaluationInput(fixture.elements, options);
    expect(rustInput.bindingVersions?.forGroupOwners).toContainEqual(expect.objectContaining({
      ownerStatementId: owner.ownerStatementId,
      elementId: loop.id,
      moduleExecutionOwner: true
    }));
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = await rustStdio!.evaluate(fixture.elements, options);
    const normalizeModulePayload = (payload: unknown): unknown => {
      const normalized = normalizeParityPayload(payload);
      if (!normalized || typeof normalized !== "object" || Array.isArray(normalized)) return normalized;
      const record = normalized as Record<string, unknown>;
      const sortEntries = (value: unknown, key: string) => Array.isArray(value)
        ? [...value].sort((left, right) => String((left as Record<string, unknown>)[key]).localeCompare(String((right as Record<string, unknown>)[key])))
        : value;
      return {
        ...record,
        computedScalarBindings: sortEntries(record.computedScalarBindings, "bindingId"),
        computedScalarBindingVersions: sortEntries(record.computedScalarBindingVersions, "versionId")
      };
    };
    expect(normalizeModulePayload(rustPayload)).toEqual(normalizeModulePayload(tsPayload));
    for (const payload of [tsPayload, rustPayload]) {
      const result = evaluationPayloadToResult(payload);
      expect(result.errors).toEqual([]);
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "result"), 8);
    }
  }, 30000);

  it("executes Module point geometry carries with canonical integer source order", async () => {
    const exactSource = [
      "nui 1",
      "module M() {",
      "  point P = coordinate(x: 2, y: 3)",
      "  for i in range(min: 0, max: 0, step: 1) carry last: point = P {",
      "    next last = P",
      "    point Mark = coordinate(x: 0, y: 0)",
      "  }",
      "}",
      "instance A = M()"
    ];
    const fixture = fixtureFromSource(exactSource.join("\n"));
    expect(fixture.compiled?.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    const options = optionsFor(fixture);
    expect(isRustEligibleFixture(fixture)).toBe(true);

    const compiledGeometryCarries = [...(fixture.compiled?.doc.bindingVersions?.immutableForGroups?.values() ?? [])]
      .flatMap((plan) => plan.geometryCarries ?? []);
    expect(compiledGeometryCarries).toHaveLength(1);
    const compiledCarry = compiledGeometryCarries[0]!;
    expect(compiledCarry.nextSourceOrder).toBeGreaterThanOrEqual(0);
    expect(Number.isInteger(compiledCarry.nextSourceOrder)).toBe(true);

    const rustInput = buildRustEvaluationInput(fixture.elements, options);
    const serializedCarry = rustInput.bindingVersions?.immutableForGroups
      ?.flatMap((plan) => plan.geometryCarries ?? [])
      .find((carry) => carry.bindingId === compiledCarry.bindingId);
    expect(serializedCarry).toMatchObject({
      bindingId: compiledCarry.bindingId,
      nextSourceOrder: compiledCarry.nextSourceOrder
    });

    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = await rustStdio!.evaluate(fixture.elements, options);
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));

    const instance = fixture.compiled?.doc.moduleSemanticAnalysis?.instances.find((candidate) => candidate.name === "A");
    if (!instance) throw new Error("missing Module instance A");
    const instancePathFor = (elementId: string) => options.moduleMaterialization?.originByRuntimeElementId.get(elementId)?.instancePath;
    const point = fixture.elements.find((element) => element.name.endsWith("P") &&
      instancePathFor(element.id)?.includes(instance.statementId));
    const loop = fixture.elements.find((element) => element.type === "forGroup" &&
      instancePathFor(element.id)?.includes(instance.statementId));
    if (!point || !loop || loop.type !== "forGroup") throw new Error("missing materialized Module P or carry loop");
    for (const payload of [tsPayload, rustPayload]) {
      const result = evaluationPayloadToResult(payload);
      expect(result.errors).toEqual([]);
      expect(result.computedGeometry.get(point.id)).toMatchObject({ kind: "point", x: 2, y: 3 });
      const marks = result.forGroupGeneratedRows?.filter((row) =>
        row.forGroupId === loop.id && row.elementName.endsWith("Mark")
      ) ?? [];
      expect(marks).toHaveLength(1);
      expect(result.computedGeometry.get(marks[0]!.generatedElementId)).toMatchObject({
        kind: "point",
        x: 0,
        y: 0
      });
    }

    // Consume the final carried point through the existing compiled geometry
    // carry target identity; the exact reduced repro above stays unchanged.
    const observableSource = [
      ...exactSource.slice(0, 7),
      "  line CarryResult = segment(start: last, end: (0, 0))",
      ...exactSource.slice(7)
    ].join("\n");
    const observableFixture = fixtureFromSource(observableSource);
    const observableOptions = optionsFor(observableFixture);
    expect(observableFixture.compiled?.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(isRustEligibleFixture(observableFixture)).toBe(true);
    const observableInstance = observableFixture.compiled?.doc.moduleSemanticAnalysis?.instances
      .find((candidate) => candidate.name === "A");
    if (!observableInstance) throw new Error("missing observable Module instance A");
    const observableInstancePathFor = (elementId: string) =>
      observableOptions.moduleMaterialization?.originByRuntimeElementId.get(elementId)?.instancePath;
    const carryResult = observableFixture.elements.find((element) => element.type === "line" &&
      element.name.endsWith("CarryResult") && observableInstancePathFor(element.id)?.includes(observableInstance.statementId));
    if (!carryResult) throw new Error("missing materialized Module CarryResult line");
    const observableCarry = [...(observableFixture.compiled?.doc.bindingVersions?.immutableForGroups?.values() ?? [])]
      .flatMap((plan) => plan.geometryCarries ?? [])[0];
    if (!observableCarry) throw new Error("missing observable Module geometry carry");
    expect(observableOptions.geometryInputTargetsByElementId?.get(carryResult.id)?.get("startPoint")).toMatchObject({
      kind: "geometryCarry",
      bindingId: observableCarry.bindingId
    });
    const observableTs = evaluateElementsReferencePayload(observableFixture.elements, observableOptions);
    const observableRust = await rustStdio!.evaluate(observableFixture.elements, observableOptions);
    expect(normalizeParityPayload(observableRust)).toEqual(normalizeParityPayload(observableTs));
    for (const payload of [observableTs, observableRust]) {
      const result = evaluationPayloadToResult(payload);
      expect(result.errors).toEqual([]);
      expect(result.computedGeometry.get(carryResult.id)).toMatchObject({
        kind: "line",
        start: { x: 2, y: 3 }
      });
    }

    const rootFixture = fixtureFromSource([
      "nui 1",
      "point P = coordinate(x: 2, y: 3)",
      "for i in range(min: 0, max: 0, step: 1) carry last: point = P {",
      "  next last = P",
      "}",
      "line CarryResult = segment(start: last, end: (0, 0))"
    ].join("\n"));
    const rootOptions = optionsFor(rootFixture);
    expect(isRustEligibleFixture(rootFixture)).toBe(true);
    const rootCarryResult = rootFixture.elements.find((element) => element.type === "line" && element.name === "CarryResult");
    if (!rootCarryResult) throw new Error("missing root CarryResult line");
    const rootTs = evaluateElementsReferencePayload(rootFixture.elements, rootOptions);
    const rootRust = await rustStdio!.evaluate(rootFixture.elements, rootOptions);
    expect(normalizeParityPayload(rootRust)).toEqual(normalizeParityPayload(rootTs));
    for (const payload of [rootTs, rootRust]) {
      const result = evaluationPayloadToResult(payload);
      expect(result.errors).toEqual([]);
      expect(result.computedGeometry.get(rootCarryResult.id)).toMatchObject({
        kind: "line",
        start: { x: 2, y: 3 }
      });
    }

    const malformedInput = structuredClone(rustInput);
    const malformedCarry = malformedInput.bindingVersions?.immutableForGroups
      ?.flatMap((plan) => plan.geometryCarries ?? [])
      .find((carry) => carry.bindingId === compiledCarry.bindingId);
    if (!malformedCarry) throw new Error("missing serialized Module geometry carry to corrupt");
    malformedCarry.nextSourceOrder = 2.5;
    await expect(rustStdio!.evaluateInput(malformedInput)).rejects.toThrow(
      /scalar-payload-invalid-source-order.*immutable geometry carry nextSourceOrder must be a non-negative integer/
    );
  }, 60000);

  it("executes the SAY-471 carry-only Module line reproducer through TypeScript and persistent Rust", async () => {
    const evaluateBoth = async (source: string) => {
      const fixture = fixtureFromSource(source, true);
      expect(fixture.compiled?.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
      const options = optionsFor(fixture);
      expect(isRustEligibleFixture(fixture)).toBe(true);
      const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
      const rustPayload = await rustStdio!.evaluate(fixture.elements, options);
      expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
      return { fixture, options, tsPayload, rustPayload };
    };
    const exactSource = [
      "nui 1",
      "module M() {",
      "  line Seed = segment(start: (0, 0), end: (1, 0))",
      "  for i in range(min: 0, max: 0, step: 1) carry last: line = Seed {",
      "    next last = Seed",
      "  }",
      "  const output: number = last#length",
      "  export { output: output }",
      "}",
      "instance A = M()",
      "const result: number = A.output"
    ].join("\n");
    const decoratedSource = [
      "nui 1",
      "// Preserve source layout around the carry-only loop.",
      "module M() {",
      "  line Seed = segment(start: (0, 0), end: (1, 0))",
      "",
      "  const unrelated: number = 99",
      "  // This declaration is independent of the carried geometry.",
      "",
      "  for i in range(min: 0, max: 0, step: 1) carry last: line = Seed {",
      "    next last = Seed",
      "  }",
      "  const output: number = last#length",
      "  export { output: output }",
      "}",
      "instance Renamed = M()",
      "const result: number = Renamed.output"
    ].join("\n");
    const assertOutputAndResult = (
      fixture: ReturnType<typeof fixtureFromSource>,
      payload: ReturnType<typeof evaluateElementsReferencePayload>,
      instanceName: string
    ) => {
      const module = fixture.compiled?.doc.moduleSemanticAnalysis;
      const instance = module?.instances.find((candidate) => candidate.name === instanceName);
      if (!instance?.callee) throw new Error(`missing Module instance ${instanceName}`);
      const definition = module?.definitionsByStatementId.get(instance.callee.definitionStatementId);
      const output = definition?.localScalars.find((candidate) => candidate.name === "output");
      if (!definition || !output) throw new Error("missing Module output scalar");
      const outputBindingId = moduleScalarBindingIdFor([instance.statementId], definition.statementId, output.statementId);
      const resultBinding = fixture.compiled?.doc.bindingAnalysis?.catalog.bindings.find(
        (candidate) => candidate.kind === "typed" && candidate.name === "result"
      );
      if (!resultBinding) throw new Error("missing root result scalar");
      const computed = evaluationPayloadToResult(payload).computedScalarBindings;
      expect(computed?.get(outputBindingId)).toMatchObject({
        status: "ok",
        value: { kind: "number", value: 1 }
      });
      expect(computed?.get(resultBinding.id)).toMatchObject({
        status: "ok",
        value: { kind: "number", value: 1 }
      });
    };

    const exact = await evaluateBoth(exactSource);
    for (const payload of [exact.tsPayload, exact.rustPayload]) assertOutputAndResult(exact.fixture, payload, "A");

    const exactLoop = exact.fixture.elements.find((element) => element.type === "forGroup");
    if (!exactLoop || exactLoop.type !== "forGroup") throw new Error("missing exact carry-only Module forGroup");
    const exactOwner = exact.options.moduleForGroupExecutionOwnerByElementId?.get(exactLoop.id);
    if (!exactOwner) throw new Error("missing exact carry-only Module execution owner");
    expect(Number.isInteger(exactOwner.exitSourceOrder)).toBe(true);
    expect(exactOwner.exitSourceOrder).toBeGreaterThanOrEqual(0);
    expect(Number.isInteger(exactOwner.entrySourceOrder)).toBe(true);
    expect(exactOwner.entrySourceOrder).toBeGreaterThanOrEqual(0);
    const exactPlan = exact.options.bindingVersions?.immutableForGroups?.get(exactOwner.ownerStatementId);
    expect(exactPlan?.executionOwner).toMatchObject({
      scopeId: exactOwner.scopeId,
      exitSourceOrder: exactOwner.exitSourceOrder,
      entrySourceOrder: exactOwner.entrySourceOrder,
      iterationBindingId: exactOwner.iterationBindingId
    });
    expect(exactPlan?.geometryCarries).toHaveLength(1);
    const exactGeometryCarry = exactPlan?.geometryCarries?.[0];
    if (!exactGeometryCarry) throw new Error("missing exact Module geometry carry plan");
    expect(Number.isInteger(exactGeometryCarry.nextSourceOrder)).toBe(true);
    expect(exactGeometryCarry.nextSourceOrder).toBeGreaterThanOrEqual(0);

    const rustInput = buildRustEvaluationInput(exact.fixture.elements, exact.options);
    const repeatedRustInput = buildRustEvaluationInput(exact.fixture.elements, exact.options);
    const serializedModuleOwners = rustInput.bindingVersions?.forGroupOwners.filter((owner) => owner.moduleExecutionOwner) ?? [];
    expect(serializedModuleOwners).toHaveLength(1);
    expect(serializedModuleOwners).toEqual(
      repeatedRustInput.bindingVersions?.forGroupOwners.filter((owner) => owner.moduleExecutionOwner)
    );
    expect(serializedModuleOwners.every((owner) =>
      Number.isInteger(owner.exitSourceOrder) && owner.exitSourceOrder >= 0
    )).toBe(true);
    const serializedGeometryCarry = rustInput.bindingVersions?.immutableForGroups
      ?.find((plan) => plan.ownerStatementId === exactOwner.ownerStatementId)
      ?.geometryCarries?.[0];
    expect(serializedGeometryCarry).toMatchObject({
      bindingId: exactGeometryCarry.bindingId,
      nextSourceOrder: exactGeometryCarry.nextSourceOrder
    });
    const repeatedCompile = fixtureFromSource(exactSource, true);
    const repeatedOptions = optionsFor(repeatedCompile);
    const repeatedOwnerOrder = buildRustEvaluationInput(repeatedCompile.elements, repeatedOptions)
      .bindingVersions?.forGroupOwners.filter((owner) => owner.moduleExecutionOwner)
      .map((owner) => owner.exitSourceOrder);
    expect(repeatedOwnerOrder).toEqual(serializedModuleOwners.map((owner) => owner.exitSourceOrder));
    const malformedInput = structuredClone(rustInput);
    const malformedOwner = malformedInput.bindingVersions?.forGroupOwners.find(
      (owner) => owner.ownerStatementId === exactOwner.ownerStatementId
    );
    if (!malformedOwner) throw new Error("missing serialized Module forGroup owner to corrupt");
    malformedOwner.exitSourceOrder += 0.5;
    await expect(rustStdio!.evaluateInput(malformedInput)).rejects.toThrow(
      /scalar-payload-invalid-source-order.*forGroup exitSourceOrder must be a non-negative integer/
    );

    const decorated = await evaluateBoth(decoratedSource);
    for (const payload of [decorated.tsPayload, decorated.rustPayload]) assertOutputAndResult(decorated.fixture, payload, "Renamed");

    const moduleWithoutCarry = await evaluateBoth([
      "nui 1",
      "module M() {",
      "  line Seed = segment(start: (0, 0), end: (1, 0))",
      "  const output: number = Seed#length",
      "  export { output: output }",
      "}",
      "instance A = M()",
      "const result: number = A.output"
    ].join("\n"));
    for (const payload of [moduleWithoutCarry.tsPayload, moduleWithoutCarry.rustPayload]) {
      assertOutputAndResult(moduleWithoutCarry.fixture, payload, "A");
    }

    const rootCarry = await evaluateBoth([
      "nui 1",
      "line Seed = segment(start: (0, 0), end: (1, 0))",
      "for i in range(min: 0, max: 0, step: 1) carry last: line = Seed {",
      "  next last = Seed",
      "}",
      "const result: number = last#length"
    ].join("\n"));
    for (const payload of [rootCarry.tsPayload, rootCarry.rustPayload]) {
      const resultBinding = rootCarry.fixture.compiled?.doc.bindingAnalysis?.catalog.bindings.find(
        (candidate) => candidate.kind === "typed" && candidate.name === "result"
      );
      if (!resultBinding) throw new Error("missing root line carry result scalar");
      expect(evaluationPayloadToResult(payload).computedScalarBindings?.get(resultBinding.id)).toMatchObject({
        status: "ok",
        value: { kind: "number", value: 1 }
      });
    }
  }, 60000);

  it("schedules pure geometry argument seeds before Module carry initialization across TypeScript and Rust", async () => {
    const evaluateBoth = async (source: string) => {
      const fixture = fixtureFromSource(source, true);
      expect(fixture.compiled?.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
      const options = optionsFor(fixture);
      expect(isRustEligibleFixture(fixture)).toBe(true);
      const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
      const rustPayload = await rustStdio!.evaluate(fixture.elements, options);
      expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
      for (const payload of [tsPayload, rustPayload]) {
        const result = evaluationPayloadToResult(payload);
        expect(result.errors).toEqual([]);
        expect(result.geometryValueErrors ?? []).toEqual([]);
      }
      return { fixture, tsPayload, rustPayload };
    };
    const expectNumbers = (
      evaluated: Awaited<ReturnType<typeof evaluateBoth>>,
      values: Readonly<Record<string, number>>
    ) => {
      for (const payload of [evaluated.tsPayload, evaluated.rustPayload]) {
        for (const [name, value] of Object.entries(values)) {
          expectScalarNumberClose(scalarBindingFor(evaluated.fixture, payload, name), value);
        }
      }
    };
    const sourceForModuleCarry = (seed: string, type: "point" | "line", property: string, before: readonly string[] = []) => [
      "nui 1",
      seed,
      ...before,
      `module M(input: ${type}) {`,
      `  for i in range(min: 0, max: 0, step: 1) carry p: ${type} = input {`,
      "    next p = p",
      "  }",
      `  const output: number = p#${property}`,
      "  export { output: output }",
      "}",
      "instance A = M(input: seed)",
      "const result: number = A.output"
    ].join("\n");

    const lineSeed = await evaluateBoth(sourceForModuleCarry(
      "const seed: line = segment(start: (0, 0), end: (3, 4))",
      "line",
      "length"
    ));
    expectNumbers(lineSeed, { result: 5 });

    const pointSeed = await evaluateBoth(sourceForModuleCarry(
      "const seed: point = coordinate(x: 3, y: 4)",
      "point",
      "x"
    ));
    expectNumbers(pointSeed, { result: 3 });

    // The prior-consumer case remains a control for the same pure seed.
    const preread = await evaluateBoth(sourceForModuleCarry(
      "const seed: line = segment(start: (0, 0), end: (3, 4))",
      "line",
      "length",
      ["line Pre = from(source: seed)"]
    ));
    expectNumbers(preread, { result: 5 });

    // Drawable Module arguments and root pure geometry carries keep their existing paths.
    const drawable = await evaluateBoth([
      "nui 1",
      "line seed = segment(start: (0, 0), end: (3, 4))",
      "module M(input: line) {",
      "  for i in range(min: 0, max: 0, step: 1) carry p: line = input {",
      "    next p = p",
      "  }",
      "  const output: number = p#length",
      "  export { output: output }",
      "}",
      "instance A = M(input: seed)",
      "const result: number = A.output"
    ].join("\n"));
    expectNumbers(drawable, { result: 5 });

    const rootCarry = await evaluateBoth([
      "nui 1",
      "const seed: line = segment(start: (0, 0), end: (3, 4))",
      "for i in range(min: 0, max: 0, step: 1) carry p: line = seed {",
      "  next p = p",
      "}",
      "const result: number = p#length"
    ].join("\n"));
    expectNumbers(rootCarry, { result: 5 });
  }, 60000);

  it("preserves isolated asymmetric Module carry seeds and selected geometry stages", async () => {
    const evaluateBoth = async (source: string) => {
      const fixture = fixtureFromSource(source, true);
      expect(fixture.compiled?.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
      const options = optionsFor(fixture);
      expect(isRustEligibleFixture(fixture)).toBe(true);
      const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
      const rustPayload = await rustStdio!.evaluate(fixture.elements, options);
      expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
      for (const payload of [tsPayload, rustPayload]) {
        const result = evaluationPayloadToResult(payload);
        expect(result.errors).toEqual([]);
        expect(result.geometryValueErrors ?? []).toEqual([]);
      }
      return { fixture, tsPayload, rustPayload };
    };
    const expectNumbers = (
      evaluated: Awaited<ReturnType<typeof evaluateBoth>>,
      values: Readonly<Record<string, number>>
    ) => {
      for (const payload of [evaluated.tsPayload, evaluated.rustPayload]) {
        for (const [name, value] of Object.entries(values)) {
          expectScalarNumberClose(scalarBindingFor(evaluated.fixture, payload, name), value);
        }
      }
    };

    const instancesFor = (bFirst: boolean) => [
      "nui 1",
      "const SeedA: point = coordinate(x: 2, y: 3)",
      "const SeedB: point = coordinate(x: 9, y: 7)",
      "module M(input: point) {",
      "  for i in range(min: 0, max: 0, step: 1) carry p: point = input {",
      "    next p = p",
      "  }",
      "  const output: number = p#x",
      "  export { output: output }",
      "}",
      ...(bFirst
        ? ["instance B = M(input: SeedB)", "instance A = M(input: SeedA)"]
        : ["instance A = M(input: SeedA)", "instance B = M(input: SeedB)"]),
      "const resultA: number = A.output",
      "const resultB: number = B.output"
    ].join("\n");
    for (const bFirst of [false, true]) {
      const isolated = await evaluateBoth(instancesFor(bFirst));
      expectNumbers(isolated, { resultA: 2, resultB: 9 });

      const compiled = isolated.fixture.compiled?.doc;
      if (!compiled) throw new Error("missing compiled Module instance document");
      const options = optionsFor(isolated.fixture);
      const graph = compiled.typedDependencyGraph;
      if (!graph) throw new Error("missing Module instance dependency graph");
      const seedStatementId = (name: "SeedA" | "SeedB") => {
        const binding = compiled.bindingAnalysis?.catalog.bindings.find(
          (candidate) => candidate.kind === "typed" && candidate.name === name
        );
        if (!binding) throw new Error(`missing pure seed binding ${name}`);
        const statementId = compiled.statementMap?.statementIdByStatementIndex.get(binding.statementIndex);
        if (!statementId) throw new Error(`missing pure seed statement identity ${name}`);
        return statementId;
      };
      for (const [instanceName, seedName] of [["A", "SeedA"], ["B", "SeedB"]] as const) {
        const instance = compiled.moduleSemanticAnalysis?.instances.find((candidate) => candidate.name === instanceName);
        if (!instance) throw new Error(`missing Module instance ${instanceName}`);
        const loop = isolated.fixture.elements.find((element) => element.type === "forGroup" &&
          options.moduleMaterialization?.originByRuntimeElementId.get(element.id)?.instancePath.includes(instance.statementId));
        if (!loop || loop.type !== "forGroup") throw new Error(`missing ${instanceName} carry loop`);
        const owner = options.moduleForGroupExecutionOwnerByElementId?.get(loop.id);
        const carry = owner && compiled.bindingVersions?.immutableForGroups?.get(owner.ownerStatementId)?.geometryCarries?.[0];
        if (carry?.initializerTarget.kind !== "geometryValue") {
          throw new Error(`missing pure geometry initializer target for ${instanceName}`);
        }
        const occurrenceId = geometryValueOccurrenceKey(carry.initializerTarget.occurrence);
        expect(carry.initializerTarget.occurrence).toEqual({
          sourceStatementId: seedStatementId(seedName),
          instancePath: []
        });
        expect(graph.edges).toContainEqual(expect.objectContaining({
          kind: "geometry",
          from: expect.objectContaining({ kind: "element", id: loop.id }),
          to: expect.objectContaining({ kind: "geometry-value", id: occurrenceId })
        }));
        const dependencyOrder = resolveTypedDependencyGraphRuntime(graph, new Map()).dependencyOrder;
        expect(dependencyOrder.indexOf(`geometry-value:${occurrenceId}`)).toBeLessThan(
          dependencyOrder.indexOf(`element:${loop.id}`)
        );
      }
    }

    const selectedStage = await evaluateBoth([
      "nui 1",
      "line A = segment(start: (0, 0), end: (10, 0))",
      "move A(from: (0, 0), to: (0, 0), scale: 2)",
      "line A_stretched = from(source: A)",
      "module M(input: line) {",
      "  for i in range(min: 0, max: 0, step: 1) carry p: line = input {",
      "    next p = p",
      "  }",
      "  const output: number = p#length",
      "  export { output: output }",
      "}",
      "instance Selected = M(input: A_stretched)",
      "const result: number = Selected.output"
    ].join("\n"));
    expectNumbers(selectedStage, { result: 20 });
  }, 60000);

  it("keeps Module geometry carry identity and order paired across instances", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "module M(seed: point) {",
      "  for i in range(min: 0, max: 0, step: 1) carry last: point = seed {",
      "    next last = seed",
      "    point Mark = coordinate(x: 0, y: 0)",
      "  }",
      "  line CarryResult = segment(start: last, end: (0, 0))",
      "}",
      "point SeedA = coordinate(x: 2, y: 3)",
      "point SeedB = coordinate(x: 9, y: 7)",
      "instance A = M(seed: SeedA)",
      "instance B = M(seed: SeedB)",
    ].join("\n"));
    expect(fixture.compiled?.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    const options = optionsFor(fixture);
    expect(isRustEligibleFixture(fixture)).toBe(true);

    const sourceCarry = fixture.compiled?.doc.moduleSemanticAnalysis?.definitions
      .find((definition) => definition.name === "M")?.immutableCarries?.find((carry) => !carry.type);
    if (!sourceCarry) throw new Error("missing canonical Module geometry carry");
    const instances = fixture.compiled?.doc.moduleSemanticAnalysis?.instances
      .filter((instance) => instance.name === "A" || instance.name === "B") ?? [];
    const carryForInstance = (name: "A" | "B") => {
      const instance = instances.find((candidate) => candidate.name === name);
      if (!instance) throw new Error(`missing Module instance ${name}`);
      const loop = fixture.elements.find((element) => element.type === "forGroup" &&
        options.moduleMaterialization?.originByRuntimeElementId.get(element.id)?.instancePath.includes(instance.statementId));
      if (!loop || loop.type !== "forGroup") throw new Error(`missing materialized carry loop for ${name}`);
      const instancePath = options.moduleMaterialization?.originByRuntimeElementId.get(loop.id)?.instancePath;
      const owner = options.moduleForGroupExecutionOwnerByElementId?.get(loop.id);
      if (!instancePath || !owner) throw new Error(`missing runtime identity for carry loop ${name}`);
      const probe = fixture.elements.find((element) => element.type === "line" &&
        element.name.endsWith("CarryResult") &&
        options.moduleMaterialization?.originByRuntimeElementId.get(element.id)?.instancePath.includes(instance.statementId));
      if (!probe) throw new Error(`missing materialized CarryResult line for ${name}`);
      const plan = options.bindingVersions?.immutableForGroups?.get(owner.ownerStatementId);
      const carry = plan?.geometryCarries?.[0];
      if (!carry) throw new Error(`missing geometry carry plan for ${name}`);
      expect(carry.bindingId).toBe(moduleCarryBindingIdFor(instancePath, sourceCarry.bindingId));
      expect(carry.nextSourceOrder).toBeGreaterThanOrEqual(0);
      expect(Number.isInteger(carry.nextSourceOrder)).toBe(true);
      expect(options.geometryInputTargetsByElementId?.get(probe.id)?.get("startPoint")).toMatchObject({
        kind: "geometryCarry",
        bindingId: carry.bindingId
      });
      return { loop, owner, carry, probe };
    };
    const carryA = carryForInstance("A");
    const carryB = carryForInstance("B");
    expect(carryA.owner.ownerStatementId).not.toBe(carryB.owner.ownerStatementId);
    expect(carryA.owner.iterationBindingId).not.toBe(carryB.owner.iterationBindingId);
    expect(carryA.carry.bindingId).not.toBe(carryB.carry.bindingId);
    expect(carryA.carry.nextSourceOrder).not.toBe(carryB.carry.nextSourceOrder);

    const rustInput = buildRustEvaluationInput(fixture.elements, options);
    const compiledPairs = [...(options.bindingVersions?.immutableForGroups ?? [])]
      .flatMap(([ownerStatementId, plan]) => (plan.geometryCarries ?? []).map((carry) =>
        `${ownerStatementId}\u0000${carry.bindingId}\u0000${carry.nextSourceOrder}`
      )).sort();
    const serializedPairs = (rustInput.bindingVersions?.immutableForGroups ?? [])
      .flatMap((plan) => (plan.geometryCarries ?? []).map((carry) =>
        `${plan.ownerStatementId}\u0000${carry.bindingId}\u0000${carry.nextSourceOrder}`
      )).sort();
    expect(compiledPairs).toHaveLength(2);
    expect(serializedPairs).toEqual(compiledPairs);

    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = await rustStdio!.evaluate(fixture.elements, options);
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
    for (const payload of [tsPayload, rustPayload]) {
      const result = evaluationPayloadToResult(payload);
      expect(result.errors).toEqual([]);
      for (const [instanceCarry, expected] of [[carryA, { x: 2, y: 3 }], [carryB, { x: 9, y: 7 }]] as const) {
        expect(result.computedGeometry.get(instanceCarry.probe.id)).toMatchObject({
          kind: "line",
          start: expected
        });
      }
      for (const loop of [carryA.loop, carryB.loop]) {
        const marks = result.forGroupGeneratedRows?.filter((row) =>
          row.forGroupId === loop.id && row.elementName.endsWith("Mark")
        ) ?? [];
        expect(marks).toHaveLength(1);
        expect(result.computedGeometry.get(marks[0]!.generatedElementId)).toMatchObject({
          kind: "point",
          x: 0,
          y: 0
        });
      }
    }
  }, 60000);

  it("evaluates optional record Module parameter members through persistent Rust stdio", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "record R(x: number)",
      "module M(v: R?) {",
      "  const answer: number = v?.x ?? 11",
      "  export { answer: answer }",
      "}",
      "const callerPresent: R? = R(x: 9)",
      "const callerAbsent: R? = none",
      "instance Inline = M(v: R(x: 7))",
      "instance Omitted = M()",
      "instance ExplicitNone = M(v: none)",
      "instance AliasPresent = M(v: callerPresent)",
      "instance AliasAbsent = M(v: callerAbsent)",
      "const inlineResult: number = Inline.answer",
      "const omittedResult: number = Omitted.answer",
      "const noneResult: number = ExplicitNone.answer",
      "const aliasPresentResult: number = AliasPresent.answer",
      "const aliasAbsentResult: number = AliasAbsent.answer"
    ].join("\n"), true);
    expect(fixture.compiled?.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    const options = optionsFor(fixture);
    expect(isRustEligibleFixture(fixture)).toBe(true);

    const rustInput = buildRustEvaluationInput(fixture.elements, options);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = await rustStdio!.evaluateInput(rustInput);
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
    for (const payload of [tsPayload, rustPayload]) {
      const result = evaluationPayloadToResult(payload);
      expect(result.errors).toEqual([]);
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "inlineResult"), 7);
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "omittedResult"), 11);
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "noneResult"), 11);
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "aliasPresentResult"), 9);
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "aliasAbsentResult"), 11);
    }
  }, 30000);

  it("forwards parent-local Module record aliases with collection fields through persistent Rust stdio", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "record Bundle(scalar: number, xs: number[])",
      "module Leaf(input: Bundle) {",
      "  const childAlias: Bundle = input",
      "  const childScalar: number = childAlias.scalar",
      "  const childLength: number = childAlias.xs.length",
      "  export { childScalar: childScalar, childLength: childLength }",
      "}",
      "module Parent(input: Bundle) {",
      "  const alias: Bundle = input",
      "  instance Child = Leaf(input: alias)",
      "  const childScalar: number = Child.childScalar",
      "  const childLength: number = Child.childLength",
      "  export { childScalar: childScalar, childLength: childLength }",
      "}",
      "instance Small = Parent(input: Bundle(scalar: 101, xs: [5, 11]))",
      "instance Large = Parent(input: Bundle(scalar: 203, xs: [3, 7, 13, 19]))",
      "const smallScalar: number = Small.childScalar",
      "const smallLength: number = Small.childLength",
      "const largeScalar: number = Large.childScalar",
      "const largeLength: number = Large.childLength"
    ].join("\n"), true);
    expect(fixture.compiled?.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    const options = optionsFor(fixture);
    expect(isRustEligibleFixture(fixture)).toBe(true);

    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = await rustStdio!.evaluate(fixture.elements, options);
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
    for (const payload of [tsPayload, rustPayload]) {
      const result = evaluationPayloadToResult(payload);
      expect(result.errors).toEqual([]);
      for (const [name, expected] of [
        ["smallScalar", 101],
        ["smallLength", 2],
        ["largeScalar", 203],
        ["largeLength", 4]
      ] as const) {
        expectScalarNumberClose(scalarBindingFor(fixture, payload, name), expected);
      }
    }
  }, 30000);

  it("preserves borrowed record-field event ownership across sibling Grandchild instances over persistent Rust stdio", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "record Bundle(scalar: number, xs: number[])",
      "module Grandchild(input: Bundle) {",
      "  const scalar: number = input.scalar",
      "  const length: number = input.xs.length",
      "  const first: number = input.xs[0]",
      "  const second: number = input.xs[1]",
      "  export { scalar: scalar, length: length, first: first, second: second }",
      "}",
      "module Child(input: Bundle) {",
      "  const alias: Bundle = input",
      "  instance Direct = Grandchild(input: input)",
      "  instance FromAlias = Grandchild(input: alias)",
      "  const directScalar: number = Direct.scalar",
      "  const directLength: number = Direct.length",
      "  const directFirst: number = Direct.first",
      "  const directSecond: number = Direct.second",
      "  const aliasScalar: number = FromAlias.scalar",
      "  const aliasLength: number = FromAlias.length",
      "  const aliasFirst: number = FromAlias.first",
      "  const aliasSecond: number = FromAlias.second",
      "  export { directScalar: directScalar, directLength: directLength, directFirst: directFirst, directSecond: directSecond, aliasScalar: aliasScalar, aliasLength: aliasLength, aliasFirst: aliasFirst, aliasSecond: aliasSecond }",
      "}",
      "module Parent(input: Bundle) {",
      "  instance ChildLevel = Child(input: input)",
      "  const directScalar: number = ChildLevel.directScalar",
      "  const directLength: number = ChildLevel.directLength",
      "  const directFirst: number = ChildLevel.directFirst",
      "  const directSecond: number = ChildLevel.directSecond",
      "  const aliasScalar: number = ChildLevel.aliasScalar",
      "  const aliasLength: number = ChildLevel.aliasLength",
      "  const aliasFirst: number = ChildLevel.aliasFirst",
      "  const aliasSecond: number = ChildLevel.aliasSecond",
      "  export { directScalar: directScalar, directLength: directLength, directFirst: directFirst, directSecond: directSecond, aliasScalar: aliasScalar, aliasLength: aliasLength, aliasFirst: aliasFirst, aliasSecond: aliasSecond }",
      "}",
      "instance Small = Parent(input: Bundle(scalar: 101, xs: [5, 11]))",
      "const smallDirectScalar: number = Small.directScalar",
      "const smallDirectLength: number = Small.directLength",
      "const smallDirectFirst: number = Small.directFirst",
      "const smallDirectSecond: number = Small.directSecond",
      "const smallAliasScalar: number = Small.aliasScalar",
      "const smallAliasLength: number = Small.aliasLength",
      "const smallAliasFirst: number = Small.aliasFirst",
      "const smallAliasSecond: number = Small.aliasSecond"
    ].join("\n"), true);
    expect(fixture.compiled?.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(fixture.compiled?.bindingIssueDiagnostics?.filter((diagnostic) => diagnostic.severity === "error") ?? []).toEqual([]);
    const options = optionsFor(fixture);
    expect(isRustEligibleFixture(fixture)).toBe(true);

    const rustInput = buildRustEvaluationInput(fixture.elements, options);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = await rustStdio!.evaluateInput(rustInput);
    const scalarResult = (payload: typeof tsPayload, name: string) => {
      const value = scalarBindingFor(fixture, payload, name);
      if (value?.status === "ok" && value.value.kind === "number") return value.value.value;
      if (value?.status === "error") return { status: value.status, issueCode: value.issueCode };
      return { status: value?.status };
    };
    const names = [
      "smallDirectScalar",
      "smallDirectLength",
      "smallDirectFirst",
      "smallDirectSecond",
      "smallAliasScalar",
      "smallAliasLength",
      "smallAliasFirst",
      "smallAliasSecond"
    ] as const;
    const outcomes = [tsPayload, rustPayload].map((payload) => {
      const result = evaluationPayloadToResult(payload);
      return {
        errorCount: result.errors.length,
        values: names.map((name) => scalarResult(payload, name))
      };
    });
    expect(outcomes).toEqual([
      {
        errorCount: 0,
        values: [101, 2, 5, 11, 101, 2, 5, 11]
      },
      {
        errorCount: 0,
        values: [101, 2, 5, 11, 101, 2, 5, 11]
      }
    ]);
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
  }, 30000);

  it("forwards whole-record values through all Parent and Child alias routes over persistent Rust stdio", async () => {
    const routes = [
      { name: "directDirect", childInstance: "Direct", childRoute: "direct" },
      { name: "directAlias", childInstance: "Direct", childRoute: "alias" },
      { name: "aliasDirect", childInstance: "FromAlias", childRoute: "direct" },
      { name: "aliasAlias", childInstance: "FromAlias", childRoute: "alias" }
    ] as const;
    const fields = ["Scalar", "Length", "First", "Second"] as const;
    const topLevels = [
      {
        name: "Small",
        prefix: "small",
        input: "Bundle(scalar: 101, xs: [5, 11])",
        expected: { Scalar: 101, Length: 2, First: 5, Second: 11 }
      },
      {
        name: "Large",
        prefix: "large",
        input: "Bundle(scalar: 203, xs: [3, 7, 13, 19])",
        expected: { Scalar: 203, Length: 4, First: 3, Second: 7 }
      }
    ] as const;
    const titleCase = (name: string) => `${name[0]!.toUpperCase()}${name.slice(1)}`;
    const fixture = fixtureFromSource([
      "nui 1",
      "record Bundle(scalar: number, xs: number[])",
      "module Grandchild(input: Bundle) {",
      "  const scalar: number = input.scalar",
      "  const length: number = input.xs.length",
      "  const first: number = input.xs[0]",
      "  const second: number = input.xs[1]",
      "  export { scalar: scalar, length: length, first: first, second: second }",
      "}",
      "module Child(input: Bundle) {",
      "  const alias: Bundle = input",
      "  instance Direct = Grandchild(input: input)",
      "  instance FromAlias = Grandchild(input: alias)",
      "  const directScalar: number = Direct.scalar",
      "  const directLength: number = Direct.length",
      "  const directFirst: number = Direct.first",
      "  const directSecond: number = Direct.second",
      "  const aliasScalar: number = FromAlias.scalar",
      "  const aliasLength: number = FromAlias.length",
      "  const aliasFirst: number = FromAlias.first",
      "  const aliasSecond: number = FromAlias.second",
      "  export { directScalar: directScalar, directLength: directLength, directFirst: directFirst, directSecond: directSecond, aliasScalar: aliasScalar, aliasLength: aliasLength, aliasFirst: aliasFirst, aliasSecond: aliasSecond }",
      "}",
      "module Parent(input: Bundle) {",
      "  const alias: Bundle = input",
      "  instance Direct = Child(input: input)",
      "  instance FromAlias = Child(input: alias)",
      ...routes.flatMap((route) => fields.map((field) =>
        `  const ${route.name}${field}: number = ${route.childInstance}.${route.childRoute}${field}`
      )),
      `  export { ${routes.flatMap((route) => fields.map((field) =>
        `${route.name}${field}: ${route.name}${field}`
      )).join(", ")} }`,
      "}",
      ...topLevels.map((instance) => `instance ${instance.name} = Parent(input: ${instance.input})`),
      ...topLevels.flatMap((instance) => routes.flatMap((route) => fields.map((field) =>
        `const ${instance.prefix}${titleCase(route.name)}${field}: number = ${instance.name}.${route.name}${field}`
      )))
    ].join("\n"), true);
    expect(fixture.compiled?.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(fixture.compiled?.bindingIssueDiagnostics?.filter((diagnostic) => diagnostic.severity === "error") ?? []).toEqual([]);
    const options = optionsFor(fixture);
    expect(isRustEligibleFixture(fixture)).toBe(true);

    const rustInput = buildRustEvaluationInput(fixture.elements, options);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = await rustStdio!.evaluateInput(rustInput);
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
    for (const payload of [tsPayload, rustPayload]) {
      const result = evaluationPayloadToResult(payload);
      expect(result.errors).toEqual([]);
      for (const instance of topLevels) {
        for (const route of routes) {
          for (const field of fields) {
            const name = `${instance.prefix}${titleCase(route.name)}${field}`;
            expectScalarNumberClose(scalarBindingFor(fixture, payload, name), instance.expected[field]);
          }
        }
      }
    }
  }, 30000);

  it("indexes Module record-parameter collection fields through persistent Rust stdio", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "record Bundle(xs: number[])",
      "module Read(input: Bundle) {",
      "  const alias: Bundle = input",
      "  const first: number = input.xs[0]",
      "  const second: number = input.xs[1]",
      "  const aliasFirst: number = alias.xs[0]",
      "  const aliasSecond: number = alias.xs[1]",
      "  const inputLength: number = input.xs.length",
      "  export { first: first, second: second, aliasFirst: aliasFirst, aliasSecond: aliasSecond, inputLength: inputLength }",
      "}",
      "instance Short = Read(input: Bundle(xs: [5, 11]))",
      "instance Long = Read(input: Bundle(xs: [2, 17, 31]))",
      "const shortFirst: number = Short.first",
      "const shortSecond: number = Short.second",
      "const shortAliasFirst: number = Short.aliasFirst",
      "const shortAliasSecond: number = Short.aliasSecond",
      "const shortLength: number = Short.inputLength",
      "const longFirst: number = Long.first",
      "const longSecond: number = Long.second",
      "const longAliasFirst: number = Long.aliasFirst",
      "const longAliasSecond: number = Long.aliasSecond",
      "const longLength: number = Long.inputLength"
    ].join("\n"), true);
    expect(fixture.compiled?.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    const options = optionsFor(fixture);
    expect(isRustEligibleFixture(fixture)).toBe(true);

    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = await rustStdio!.evaluate(fixture.elements, options);
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
    for (const payload of [tsPayload, rustPayload]) {
      const result = evaluationPayloadToResult(payload);
      expect(result.errors).toEqual([]);
      for (const [name, expected] of [
        ["shortFirst", 5],
        ["shortSecond", 11],
        ["shortAliasFirst", 5],
        ["shortAliasSecond", 11],
        ["shortLength", 2],
        ["longFirst", 2],
        ["longSecond", 17],
        ["longAliasFirst", 2],
        ["longAliasSecond", 17],
        ["longLength", 3]
      ] as const) {
        expectScalarNumberClose(scalarBindingFor(fixture, payload, name), expected);
      }
    }
  }, 30000);

  it("evaluates optional record members in numeric geometry inputs through persistent Rust stdio", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "record R(x: number)",
      "const value: R? = R(x: 7)",
      "const missing: R? = none",
      "point RootPresent = coordinate(x: value?.x ?? 11, y: 0)",
      "point RootAbsent = coordinate(x: missing?.x ?? 11, y: 0)",
      "module M(v: R?) {",
      "  point P = coordinate(x: v?.x ?? 11, y: 0)",
      "}",
      "instance Present = M(v: R(x: 7))",
      "instance Absent = M()"
    ].join("\n"));
    expect(fixture.compiled?.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    const options = optionsFor(fixture);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const rustPayload = await rustStdio!.evaluateInput(buildRustEvaluationInput(fixture.elements, options));
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));

    const semantic = fixture.compiled!.doc.moduleSemanticAnalysis!;
    const rootPresent = fixture.elements.find((element) => element.name === "RootPresent")!;
    const rootAbsent = fixture.elements.find((element) => element.name === "RootAbsent")!;
    const modulePointFor = (instanceName: string) => {
      const instance = semantic.instances.find((candidate) => candidate.name === instanceName)!;
      const element = fixture.elements.find((candidate) =>
        candidate.name === "P" && options.moduleMaterialization?.originByRuntimeElementId.get(candidate.id)?.instancePath[0] === instance.statementId
      );
      if (!element) throw new Error(`missing materialized point for ${instanceName}`);
      return element;
    };
    const presentPoint = modulePointFor("Present");
    const absentPoint = modulePointFor("Absent");
    for (const payload of [tsPayload, rustPayload]) {
      const result = evaluationPayloadToResult(payload);
      expect(result.errors).toEqual([]);
      expect(result.computedGeometry.get(rootPresent.id)).toMatchObject({ kind: "point", x: 7 });
      expect(result.computedGeometry.get(rootAbsent.id)).toMatchObject({ kind: "point", x: 11 });
      expect(result.computedGeometry.get(presentPoint.id)).toMatchObject({ kind: "point", x: 7 });
      expect(result.computedGeometry.get(absentPoint.id)).toMatchObject({ kind: "point", x: 11 });
    }
  }, 30000);

  it("executes optional Module scalar carries through TypeScript and persistent Rust", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "module M(seed: number?) {",
      "  for i in range(min: 0, max: 2, step: 1) carry state: number? = none carry alias: number? = seed carry observed: number = -1 {",
      "    next state = if (i == 1) { none } else { i }",
      "    next alias = 3",
      "    next observed = state ?? -1",
      "  }",
      "  const output: number = (state ?? -1) + (alias ?? 0) + observed",
      "  export { output: output }",
      "}",
      "instance A = M(seed: 8)",
      "const result: number = A.output"
    ].join("\n"), true);
    expect(fixture.compiled?.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    const options = optionsFor(fixture);
    expect(isRustEligibleFixture(fixture)).toBe(true);

    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = await rustStdio!.evaluate(fixture.elements, options);
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
    for (const payload of [tsPayload, rustPayload]) {
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "result"), 4);
      expect(evaluationPayloadToResult(payload).errors).toEqual([]);
    }
  }, 30000);

  it("executes Module-local optional scalar aliases through TypeScript and persistent Rust", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "module OptionalAlias(v: number?) {",
      "  const echoed: number? = v",
      "  const first: number? = echoed",
      "  const second: number? = first",
      "  const directOutput: number = echoed ?? 11",
      "  const aliasOutput: number = second ?? 13",
      "  export { directOutput: directOutput, aliasOutput: aliasOutput }",
      "}",
      "instance Present = OptionalAlias(v: 7)",
      "instance Absent = OptionalAlias(v: none)",
      "const presentResult: number = Present.directOutput",
      "const absentResult: number = Absent.directOutput",
      "const presentAliasResult: number = Present.aliasOutput",
      "const absentAliasResult: number = Absent.aliasOutput",
      "module RequiredScalar(v: number) {",
      "  const echoed: number = v",
      "  const output: number = echoed + 1",
      "  export { output: output }",
      "}",
      "instance Required = RequiredScalar(v: 4)",
      "const requiredResult: number = Required.output",
      "const rootOptional: number? = 7",
      "const rootResult: number = rootOptional ?? 11"
    ].join("\n"), true);
    expect(fixture.compiled?.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);

    const options = optionsFor(fixture);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const rustInput = buildRustEvaluationInput(fixture.elements, options);
    const repeatedRustInput = buildRustEvaluationInput(fixture.elements, options);
    expect(rustInput.bindingVersions).toBeDefined();
    expect(JSON.stringify(repeatedRustInput.bindingVersions)).toBe(JSON.stringify(rustInput.bindingVersions));

    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = await rustStdio!.evaluateInput(rustInput);
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
    for (const payload of [tsPayload, rustPayload]) {
      const result = evaluationPayloadToResult(payload);
      expect(result.errors).toEqual([]);
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "presentResult"), 7);
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "absentResult"), 11);
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "presentAliasResult"), 7);
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "absentAliasResult"), 13);
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "requiredResult"), 5);
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "rootResult"), 7);
    }
  }, 30000);

  it("executes root optional scalar carry transitions through persistent Rust stdio", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "const start: number? = none",
      "for i in range(min: 0, max: 2, step: 1) carry maybe: number? = start {",
      "  next maybe = if (i == 0) { 9 } else { if (i == 1) { none } else { 12 } }",
      "}",
      "const resolved: number = maybe ?? 0"
    ].join("\n"));
    const options = optionsFor(fixture);
    const carry = [...(options.bindingVersions?.immutableForGroups?.values() ?? [])]
      .flatMap((plan) => plan.carries)[0];
    expect(carry?.declaredType).toEqual({ kind: "optional", valueType: { kind: "number" } });
    expect(isRustEligibleFixture(fixture)).toBe(true);

    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = await rustStdio!.evaluate(fixture.elements, options);
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
    for (const payload of [tsPayload, rustPayload]) {
      expect(evaluationPayloadToResult(payload).errors).toEqual([]);
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "resolved"), 12);
    }
  }, 30000);

  it("executes multiline optional and choice match arms in root and Module collection carries through TypeScript and persistent Rust", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "const p: number? = 1",
      "const present: number? = 5",
      "const absent: number? = none",
      "const side: choice(left, right) = @right",
      "for i in range(min: 0, max: 0, step: 1) carry selected: number[] = [] {",
      "  next selected = match p {",
      "    none => [2]",
      "    some x => [x]",
      "  }",
      "}",
      "for i in range(min: 0, max: 0, step: 1) carry fromAbsent: number[] = [] {",
      "  next fromAbsent = match absent {",
      "    none => [9, 10]",
      "    some value => [value]",
      "  }",
      "}",
      "for i in range(min: 0, max: 0, step: 1) carry fromChoice: number[] = [] {",
      "  next fromChoice = match side {",
      "    @left => [1]",
      "    @right => [3, 4]",
      "  }",
      "}",
      "for i in range(min: 0, max: 0, step: 1) carry lazyValue: number = 0 {",
      "  next lazyValue = match present {",
      "    none => 1 / 0",
      "    some value => value",
      "  }",
      "}",
      "const result: number = selected[0]",
      "const rootAbsent: number = fromAbsent[0]",
      "const rootChoice: number = fromChoice[1]",
      "const rootLazy: number = lazyValue",
      "module M(value: number?) {",
      "  for i in range(min: 0, max: 0, step: 1) carry selected: number[] = [] {",
      "    next selected = match value {",
      "      none => [17]",
      "      some item => [item]",
      "    }",
      "  }",
      "  const output: number = selected[0]",
      "  export { output: output }",
      "}",
      "instance ModulePresent = M(value: 13)",
      "instance ModuleAbsent = M(value: none)",
      "const modulePresent: number = ModulePresent.output",
      "const moduleAbsent: number = ModuleAbsent.output"
    ].join("\n"), true);
    expect(fixture.compiled?.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    const options = optionsFor(fixture);
    expect(isRustEligibleFixture(fixture)).toBe(true);

    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = await rustStdio!.evaluate(fixture.elements, options);
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
    for (const payload of [tsPayload, rustPayload]) {
      const result = evaluationPayloadToResult(payload);
      expect(result.errors).toEqual([]);
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "result"), 1);
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "rootAbsent"), 9);
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "rootChoice"), 4);
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "rootLazy"), 5);
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "modulePresent"), 13);
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "moduleAbsent"), 17);
    }
  }, 60000);

  it("materializes Module-export geometry aliases and root alias chains across the persistent Rust stdio boundary", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "module AliasProvider(input: point) {",
      "  const Output: point = input",
      "  line DirectConsumer = segment(start: Output, end: (0, 0))",
      "  export { Output: Output }",
      "}",
      "point SourceA = coordinate(x: 11, y: 2)",
      "point SourceB = coordinate(x: 20, y: 5)",
      "instance A = AliasProvider(input: SourceA)",
      "instance B = AliasProvider(input: SourceB)",
      "const RootA: point = A.Output",
      "const ChainA: point = RootA",
      "const RootB: point = B.Output",
      "const ChainB: point = RootB",
      "line UseA = segment(start: ChainA, end: (0, 0))",
      "line UseB = segment(start: ChainB, end: (0, 0))"
    ].join("\n"), true);
    const options = optionsFor(fixture);
    const compiled = fixture.compiled!.doc;
    const program = options.geometryValueProgram ?? [];
    const analysis = compiled.moduleSemanticAnalysis!;
    const moduleDefinition = analysis.definitions.find((definition) => definition.name === "AliasProvider");
    const exportedAlias = moduleDefinition?.localGeometryValues.find((value) => value.name === "Output");
    expect(exportedAlias).toBeDefined();
    const rootValue = (name: string) => analysis.geometryValues.find((value) =>
      value.ownerModuleDefinitionStatementId === null && value.name === name
    );
    const rootA = rootValue("RootA");
    const chainA = rootValue("ChainA");
    const rootB = rootValue("RootB");
    const chainB = rootValue("ChainB");
    expect([rootA, chainA, rootB, chainB].every(Boolean)).toBe(true);
    const entryFor = (statementId: string) => program.find((entry) => entry.sourceStatementId === statementId);
    const exportedEntries = program.filter((entry) => entry.sourceStatementId === exportedAlias!.statementId);
    expect(exportedEntries).toHaveLength(2);
    expect(new Set(exportedEntries.map((entry) => JSON.stringify(entry.occurrence.instancePath))).size).toBe(2);
    expect(exportedEntries.every((entry) => entry.construction.kind === "reference")).toBe(true);
    for (const value of [rootA, chainA, rootB, chainB]) {
      expect(entryFor(value!.statementId)?.construction.kind).toBe("reference");
    }

    const consumers = fixture.elements.filter((element) => ["DirectConsumer", "UseA", "UseB"].includes(element.name));
    const targetOccurrences = consumers.flatMap((element) =>
      [...(options.geometryInputTargetsByElementId?.get(element.id)?.values() ?? [])]
        .flatMap((target) => isGeometryInputTargetList(target) ? [...target] : [target])
        .filter((target) => target.kind === "geometryValue")
        .map((target) => target.occurrence)
    );
    expect(consumers).toHaveLength(4);
    expect(targetOccurrences).toHaveLength(2);
    expect(new Set(targetOccurrences.map((occurrence) => occurrence.sourceStatementId))).toEqual(new Set([
      chainA!.statementId,
      chainB!.statementId
    ]));
    const producedOccurrences = new Set(program.map((entry) => JSON.stringify(entry.occurrence)));
    for (const occurrence of targetOccurrences) {
      expect(producedOccurrences.has(JSON.stringify(occurrence))).toBe(true);
    }

    expect(isRustEligibleFixture(fixture)).toBe(true);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = await rustStdio!.evaluate(fixture.elements, options);
    const useA = fixture.elements.find((element) => element.name === "UseA")!;
    const useB = fixture.elements.find((element) => element.name === "UseB")!;
    for (const result of [evaluationPayloadToResult(tsPayload), evaluationPayloadToResult(rustPayload)]) {
      expect(result.errors).toEqual([]);
      expect(result.warnings).toEqual([]);
      expect(result.geometryValueErrors ?? []).toEqual([]);
      for (const consumer of consumers) expect(result.evaluatedElementIds.has(consumer.id)).toBe(true);
      expect(result.computedGeometry.get(useA.id)).toMatchObject({
        kind: "line",
        start: {
          kind: "point",
          elementId: `${useA.id}:start`,
          name: `${useA.name}.start`,
          x: 11,
          y: 2
        },
        startPointId: null,
        end: { x: 0, y: 0 }
      });
      expect(result.computedGeometry.get(useB.id)).toMatchObject({
        kind: "line",
        start: {
          kind: "point",
          elementId: `${useB.id}:start`,
          name: `${useB.name}.start`,
          x: 20,
          y: 5
        },
        startPointId: null,
        end: { x: 0, y: 0 }
      });
      expect(consumers.filter((element) => element.name === "DirectConsumer").every((element) =>
        result.computedGeometry.has(element.id)
      )).toBe(true);
    }
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
  }, 30000);

  it("projects compiler-resolved point aliases through the persistent Rust evaluator", async () => {
    const sourceFor = (padded: boolean) => [
      "nui 1",
      ...(padded ? ["const PaddingBefore: number = 3"] : []),
      "line AB = segment(start: (0, 0), end: (10, 0))",
      "const BaseStart: point = AB#start",
      "move AB (from: (0, 0), to: (10, 0))",
      "const P: point = AB#start",
      ...(padded ? ["const PaddingBetweenAliases: number = 9"] : []),
      "const P2: point = P",
      "const P2X: number = P2#x",
      "line Use = segment(start: P2, end: (0, 0))",
      "const NamedStageStart: point = AB#start",
      "const FinalStart: point = AB#start",
      ...(padded ? ["const PaddingAfterAliases: number = 15"] : [])
    ].join("\n");

    for (const padded of [false, true]) {
      const fixture = fixtureFromSource(sourceFor(padded), true);
      const options = optionsFor(fixture);
      const program = fixture.compiled?.doc.geometryValueProgram ?? [];
      expect(program).toHaveLength(5);
      expect(options.geometryValueProgram).toEqual(program);

      const referenceTargets = program.map((entry) => {
        expect(entry.declaredInterfaceType).toBe("point");
        if (entry.construction.kind !== "reference") {
          throw new Error("expected compiler-projected point Reference entry");
        }
        return entry.construction.target;
      });
      expect(referenceTargets.map((target) => target.pointKey)).toEqual([
        "start",
        "start",
        "start",
        "start",
        "start"
      ]);
      expect(referenceTargets.map((target) => target.stagePath)).toEqual([
        ["base"],
        [options.transformationRecipes![0]!.stageName],
        [options.transformationRecipes![0]!.stageName],
        [options.transformationRecipes![0]!.stageName],
        [options.transformationRecipes![0]!.stageName]
      ]);

      const use = fixture.elements.find((element) => element.name === "Use")!;
      const useStartTarget = options.geometryInputTargetsByElementId?.get(use.id)?.get("startPoint");
      expect(useStartTarget).toMatchObject({
        kind: "geometryValue",
        occurrence: program[2]!.occurrence
      });
      expect(isRustEligibleFixture(fixture)).toBe(true);

      const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
      const rustPayload = await rustStdio!.evaluate(fixture.elements, options);
      const tsResult = evaluationPayloadToResult(tsPayload);
      const rustResult = evaluationPayloadToResult(rustPayload);

      const valueFor = (
        result: ReturnType<typeof evaluationPayloadToResult>,
        occurrence: (typeof program)[number]["occurrence"]
      ) => [...(result.computedGeometryValues?.values() ?? [])].find((entry) =>
        entry.occurrence.sourceStatementId === occurrence.sourceStatementId &&
        entry.occurrence.instancePath.length === occurrence.instancePath.length &&
        entry.occurrence.instancePath.every((part, index) => part === occurrence.instancePath[index]) &&
        entry.occurrence.mappedMemberIndex === occurrence.mappedMemberIndex
      )?.value;

      const expectedPoints = [
        { kind: "point", x: 0, y: 0 },
        { kind: "point", x: 10, y: 0 },
        { kind: "point", x: 10, y: 0 },
        { kind: "point", x: 10, y: 0 },
        { kind: "point", x: 10, y: 0 }
      ];
      for (let index = 0; index < program.length; index += 1) {
        const occurrence = program[index]!.occurrence;
        const tsValue = valueFor(tsResult, occurrence);
        const rustValue = valueFor(rustResult, occurrence);
        expect(rustValue, "computed geometry value occurrence").toEqual(tsValue);
        expect(tsValue, "TypeScript point occurrence").toEqual(expectedPoints[index]);
        expect(rustValue, "Rust point occurrence").toEqual(expectedPoints[index]);
      }

      for (const [payload, result] of [[tsPayload, tsResult], [rustPayload, rustResult]] as const) {
        expect(result.errors).toEqual([]);
        expect(result.geometryValueErrors ?? []).toEqual([]);
        expect(valueFor(result, program[0]!.occurrence)).toEqual({ kind: "point", x: 0, y: 0 });
        expect(valueFor(result, program[1]!.occurrence)).toEqual({ kind: "point", x: 10, y: 0 });
        expect(valueFor(result, program[2]!.occurrence)).toEqual({ kind: "point", x: 10, y: 0 });
        expect(valueFor(result, program[3]!.occurrence)).toEqual({ kind: "point", x: 10, y: 0 });
        expect(valueFor(result, program[4]!.occurrence)).toEqual({ kind: "point", x: 10, y: 0 });
        expect(result.computedGeometry.get(use.id)).toMatchObject({
          kind: "line",
          start: { x: 10, y: 0 },
          end: { x: 0, y: 0 }
        });
        expectScalarNumberClose(scalarBindingFor(fixture, payload, "P2X"), 10);
      }
    }
  }, 30000);

  it("projects immutable line and path references from compiler-selected stages through persistent Rust stdio", async () => {
    const sourceFor = (padded: boolean) => [
      "nui 1",
      "module StageProvider() {",
      "  line Internal = segment(start: (2, 7), end: (12, 7))",
      "  const Output: line = Internal",
      "  move Internal (from: (2, 7), to: (12, 7))",
      "  move Internal (from: (12, 7), to: (22, 7))",
      "  curve InternalPath = bezier(start: (3, 9), end: (13, 9), startAngle: 45, startLength: 3, endAngle: 135, endLength: 3)",
      "  const OutputPath: path = InternalPath",
      "  move InternalPath (from: (3, 9), to: (13, 9))",
      "  move InternalPath (from: (13, 9), to: (23, 9))",
      "  export { Output: Output, OutputPath: OutputPath }",
      "}",
      "line A = segment(start: (0, 0), end: (10, 0))",
      "const BaseLine: line = A",
      "move A (from: (0, 0), to: (10, 0))",
      "const NamedLine: line = A",
      "move A (from: (10, 0), to: (20, 0))",
      "curve C = bezier(start: (0, 5), end: (10, 5), startAngle: 45, startLength: 3, endAngle: 135, endLength: 3)",
      "const BasePath: path = C",
      "move C (from: (0, 5), to: (10, 5))",
      "const NamedPath: path = C",
      "move C (from: (10, 5), to: (20, 5))",
      ...(padded ? ["const PaddingBefore: number = 17", "", "point Unrelated = coordinate(x: 91, y: 37)", ""] : []),
      "instance Stage = StageProvider()",
      ...(padded ? ["const PaddingBetweenAliases: number = 23", ""] : []),
      "const BaseLineAlias: line = BaseLine",
      "const BaseLineChain: line = BaseLineAlias",
      "const ExplicitFinalLine: line = A",
      "const ImplicitFinalLine: line = A",
      "const BasePathAlias: path = BasePath",
      "const BasePathChain: path = BasePathAlias",
      "const ExplicitFinalPath: path = C",
      "const ImplicitFinalPath: path = C",
      "const ModuleLine: line = Stage.Output",
      "const ModuleLineAlias: line = ModuleLine",
      "const ModulePath: path = Stage.OutputPath",
      ...(padded ? ["", "const PaddingAfterAliases: number = 31"] : [])
    ].join("\n");

    const observedAcrossPadding: Record<string, unknown>[] = [];
    for (const padded of [false, true]) {
      const fixture = fixtureFromSource(sourceFor(padded), true);
      const options = optionsFor(fixture);
      const program = options.geometryValueProgram ?? [];
      const analysis = fixture.compiled?.doc.moduleSemanticAnalysis;
      if (!analysis) throw new Error("missing compiled geometry-value semantic analysis");
      const rootValue = (name: string) => analysis.geometryValues.find((value) =>
        value.ownerModuleDefinitionStatementId === null && value.name === name
      );
      const names = [
        "BaseLine", "BaseLineAlias", "BaseLineChain", "NamedLine", "ExplicitFinalLine", "ImplicitFinalLine",
        "BasePath", "BasePathAlias", "BasePathChain", "NamedPath", "ExplicitFinalPath", "ImplicitFinalPath",
        "ModuleLine", "ModuleLineAlias", "ModulePath"
      ];
      const occurrences = new Map(names.map((name) => {
        const value = rootValue(name);
        if (!value) throw new Error(`missing root geometry value ${name}`);
        const entry = program.find((candidate) => candidate.sourceStatementId === value.statementId);
        if (!entry) throw new Error(`missing geometry-value program entry for ${name}`);
        return [name, entry.occurrence] as const;
      }));
      const moduleDefinition = analysis.definitions.find((definition) => definition.name === "StageProvider");
      const exportedLine = moduleDefinition?.localGeometryValues.find((value) => value.name === "Output");
      const exportedPath = moduleDefinition?.localGeometryValues.find((value) => value.name === "OutputPath");
      if (!exportedLine || !exportedPath) throw new Error("missing exported Module geometry values");
      const moduleLineEntries = program.filter((entry) => entry.sourceStatementId === exportedLine.statementId);
      const modulePathEntries = program.filter((entry) => entry.sourceStatementId === exportedPath.statementId);
      expect(moduleLineEntries).toHaveLength(1);
      expect(modulePathEntries).toHaveLength(1);

      const targetFor = (name: string) => {
        const occurrence = occurrences.get(name)!;
        const entry = program.find((candidate) => candidate.occurrence.sourceStatementId === occurrence.sourceStatementId &&
          candidate.occurrence.instancePath.length === occurrence.instancePath.length &&
          candidate.occurrence.instancePath.every((part, index) => part === occurrence.instancePath[index]));
        if (entry?.construction.kind !== "reference") throw new Error(`${name} must be a compiler-resolved reference`);
        return entry.construction.target;
      };
      const prefix = (owner: string, ordinal: number) => options.transformationRecipes!.filter(recipe =>
        recipe.targets.some(target => target.ownerId === fixture.elements.find(element => element.name === owner)!.id))[ordinal]!.stageName!;
      expect(targetFor("BaseLine").stagePath).toEqual(["base"]);
      expect(targetFor("NamedLine").stagePath).toEqual([prefix("A", 0)]);
      expect(targetFor("ExplicitFinalLine").stagePath).toEqual([prefix("A", 1)]);
      expect(targetFor("ImplicitFinalLine").stagePath).toEqual([prefix("A", 1)]);
      expect(targetFor("BasePath").stagePath).toEqual(["base"]);
      expect(targetFor("NamedPath").stagePath).toEqual([prefix("C", 0)]);
      expect(targetFor("ExplicitFinalPath").stagePath).toEqual([prefix("C", 1)]);
      expect(targetFor("ImplicitFinalPath").stagePath).toEqual([prefix("C", 1)]);
      expect(moduleLineEntries[0]?.construction.kind).toBe("reference");
      if (moduleLineEntries[0]?.construction.kind !== "reference" || modulePathEntries[0]?.construction.kind !== "reference") {
        throw new Error("Module exports must compile to geometry references");
      }
      expect(moduleLineEntries[0].construction.target.stagePath).toEqual(["base"]);
      expect(modulePathEntries[0].construction.target.stagePath).toEqual(["base"]);

      expect(isRustEligibleFixture(fixture)).toBe(true);
      const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
      const rustPayload = await rustStdio!.evaluate(fixture.elements, options);
      expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
      const tsResult = evaluationPayloadToResult(tsPayload);
      const rustResult = evaluationPayloadToResult(rustPayload);
      const valueFor = (
        result: ReturnType<typeof evaluationPayloadToResult>,
        occurrence: (typeof program)[number]["occurrence"]
      ) => [...(result.computedGeometryValues?.values() ?? [])].find((entry) =>
        entry.occurrence.sourceStatementId === occurrence.sourceStatementId &&
        entry.occurrence.instancePath.length === occurrence.instancePath.length &&
        entry.occurrence.instancePath.every((part, index) => part === occurrence.instancePath[index]) &&
        entry.occurrence.mappedMemberIndex === occurrence.mappedMemberIndex
      )?.value;
      const referenceValue = (result: ReturnType<typeof evaluationPayloadToResult>, name: string) =>
        valueFor(result, occurrences.get(name)!);

      for (const result of [tsResult, rustResult]) {
        expect(result.errors).toEqual([]);
        expect(result.geometryValueErrors ?? []).toEqual([]);
        for (const name of ["BaseLine", "BaseLineAlias", "BaseLineChain", "ModuleLine", "ModuleLineAlias"]) {
          expect(referenceValue(result, name)).toMatchObject({
            kind: "line", start: { x: name.startsWith("Module") ? 2 : 0, y: name.startsWith("Module") ? 7 : 0 },
            end: { x: name.startsWith("Module") ? 12 : 10, y: name.startsWith("Module") ? 7 : 0 }
          });
        }
        expect(referenceValue(result, "NamedLine")).toMatchObject({ kind: "line", start: { x: 10, y: 0 }, end: { x: 20, y: 0 } });
        for (const name of ["ExplicitFinalLine", "ImplicitFinalLine"]) {
          expect(referenceValue(result, name)).toMatchObject({ kind: "line", start: { x: 20, y: 0 }, end: { x: 30, y: 0 } });
        }
        for (const name of ["BasePath", "BasePathAlias", "BasePathChain"]) {
          expect(referenceValue(result, name)).toMatchObject({
            kind: "bezierCurve", segments: [{ start: { x: 0, y: 5 }, end: { x: 10, y: 5 } }]
          });
        }
        expect(referenceValue(result, "NamedPath")).toMatchObject({
          kind: "bezierCurve", segments: [{ start: { x: 10, y: 5 }, end: { x: 20, y: 5 } }]
        });
        for (const name of ["ExplicitFinalPath", "ImplicitFinalPath"]) {
          expect(referenceValue(result, name)).toMatchObject({
            kind: "bezierCurve", segments: [{ start: { x: 20, y: 5 }, end: { x: 30, y: 5 } }]
          });
        }
        expect(referenceValue(result, "ModulePath")).toMatchObject({
          kind: "bezierCurve", segments: [{ start: { x: 3, y: 9 }, end: { x: 13, y: 9 } }]
        });

        const moduleLine = valueFor(result, moduleLineEntries[0]!.occurrence);
        const modulePath = valueFor(result, modulePathEntries[0]!.occurrence);
        expect(moduleLine).toMatchObject({ kind: "line", start: { x: 2, y: 7 }, end: { x: 12, y: 7 } });
        expect(modulePath).toMatchObject({
          kind: "bezierCurve", segments: [{ start: { x: 3, y: 9 }, end: { x: 13, y: 9 } }]
        });
      }
      expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
      observedAcrossPadding.push(Object.fromEntries(names.map((name) => [name, referenceValue(tsResult, name)])));
    }
    expect(observedAcrossPadding[1]).toEqual(observedAcrossPadding[0]);
  }, 30000);

  it("preserves optional-member availability through the persistent Rust stdio boundary", async () => {
    const evaluateSource = async (lines: string[]) => {
      const fixture = fixtureFromSource(lines.join("\n"), true);
      const options = optionsFor(fixture);
      expect(isRustEligibleFixture(fixture)).toBe(true);
      const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
      const rustPayload = await rustStdio!.evaluate(fixture.elements, options);
      expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
      const ts = evaluationPayloadToResult(tsPayload);
      const rust = evaluationPayloadToResult(rustPayload);
      expect(rust.errors).toEqual(ts.errors);
      expect(rust.warnings).toEqual(ts.warnings);
      return { fixture, options, tsPayload, rustPayload, ts, rust };
    };

    const firstPosition = await evaluateSource([
      "nui 1",
      "record Piece(amount: number)",
      "const input: Piece? = none",
      "const readAmount: number? = input?.amount"
    ]);
    const firstBinding = firstPosition.fixture.compiled?.doc.bindingAnalysis.catalog.bindings.find(
      (binding) => binding.kind === "typed" && binding.name === "readAmount"
    );
    const firstStatement = firstPosition.options.scalarProgram?.statements.find(
      (statement) => statement.bindingId === firstBinding?.id
    );
    expect(firstStatement?.sourceOrder).toBe(0);
    expect(firstStatement?.declaration.initializer).toMatchObject({
      kind: "optionalMember",
      target: { kind: "recordField", targetSourceOrder: firstStatement?.sourceOrder }
    });
    for (const payload of [firstPosition.tsPayload, firstPosition.rustPayload]) {
      expect(scalarBindingFor(firstPosition.fixture, payload, "readAmount")).toMatchObject({
        status: "ok",
        value: { kind: "none" }
      });
    }

    const presentRecord = await evaluateSource([
      "nui 1",
      "record Piece(amount: number)",
      "const input: Piece? = Piece(amount: 17)",
      "const readAmount: number? = input?.amount"
    ]);
    for (const payload of [presentRecord.tsPayload, presentRecord.rustPayload]) {
      expect(scalarBindingFor(presentRecord.fixture, payload, "readAmount")).toMatchObject({
        status: "ok",
        value: { kind: "number", value: 17 }
      });
    }

    const paddedAbsentRecord = await evaluateSource([
      "nui 1",
      "record Piece(amount: number)",
      "const paddingBefore: number = 101",
      "const input: Piece? = none",
      "const paddingBetween: number = 202",
      "const readAmount: number? = input?.amount",
      "const paddingAfter: number = 303"
    ]);
    for (const payload of [paddedAbsentRecord.tsPayload, paddedAbsentRecord.rustPayload]) {
      expect(scalarBindingFor(paddedAbsentRecord.fixture, payload, "readAmount")).toMatchObject({
        status: "ok",
        value: { kind: "none" }
      });
    }
    expect(scalarBindingFor(paddedAbsentRecord.fixture, paddedAbsentRecord.tsPayload, "readAmount"))
      .toEqual(scalarBindingFor(firstPosition.fixture, firstPosition.tsPayload, "readAmount"));

    const nestedRecord = await evaluateSource([
      "nui 1",
      "record Metadata(label: string)",
      "record Piece(metadata: Metadata)",
      'const input: Piece? = Piece(metadata: Metadata(label: "nested"))',
      "const readLabel: string? = input?.metadata?.label"
    ]);
    const nestedBinding = nestedRecord.fixture.compiled?.doc.bindingAnalysis.catalog.bindings.find(
      (binding) => binding.kind === "typed" && binding.name === "readLabel"
    );
    const nestedInitializer = nestedRecord.options.scalarProgram?.statements.find(
      (statement) => statement.bindingId === nestedBinding?.id
    )?.declaration.initializer;
    expect(nestedInitializer).toMatchObject({
      kind: "optionalMember",
      target: { kind: "recordField", field: { fieldPath: expect.arrayContaining([expect.anything(), expect.anything()]) } }
    });
    for (const payload of [nestedRecord.tsPayload, nestedRecord.rustPayload]) {
      expect(scalarBindingFor(nestedRecord.fixture, payload, "readLabel")).toMatchObject({
        status: "ok",
        value: { kind: "string", value: "nested" }
      });
    }

    const guardedNestedRecord = (value: string, read: string) => [
      "nui 1", "record Metadata(label: string)", "record Piece(metadata: Metadata?)",
      `const input: Piece? = ${value}`, `const readLabel: string? = ${read}`
    ];
    for (const [value, expected] of [
      ['Piece(metadata: Metadata(label: "present"))', { kind: "string", value: "present" }],
      ["Piece(metadata: none)", { kind: "none" }],
      ["none", { kind: "none" }]
    ] as const) {
      const guarded = await evaluateSource(guardedNestedRecord(value, "input?.metadata?.label"));
      for (const payload of [guarded.tsPayload, guarded.rustPayload]) {
        expect(evaluationPayloadToResult(payload).errors).toEqual([]);
        expect(scalarBindingFor(guarded.fixture, payload, "readLabel")).toMatchObject({ status: "ok", value: expected });
      }
    }
    for (const wrong of ["input?.metadata.label", "input?.metadata?#label", "input?.metadata?.missing"]) {
      const source = guardedNestedRecord("none", wrong).join("\n");
      const invalid = compileCanonicalText(regenerateCanonicalFromModel(emptyDocument(), 1, true), source);
      expect(invalid.status, wrong).toBe("fatal");
      expect(invalid.diagnostics, wrong).toContainEqual(expect.objectContaining({ severity: "error", line: 5 }));
    }

    const presentCollection = await evaluateSource([
      "nui 1",
      "const items: number[]? = [1, 2, 3]",
      "const itemCount: number? = items?.length"
    ]);
    for (const payload of [presentCollection.tsPayload, presentCollection.rustPayload]) {
      expect(scalarBindingFor(presentCollection.fixture, payload, "itemCount")).toMatchObject({
        status: "ok",
        value: { kind: "number", value: 3 }
      });
    }

    const absentCollection = await evaluateSource([
      "nui 1",
      "const items: number[]? = none",
      "const itemCount: number? = items?.length"
    ]);
    for (const payload of [absentCollection.tsPayload, absentCollection.rustPayload]) {
      expect(scalarBindingFor(absentCollection.fixture, payload, "itemCount")).toMatchObject({
        status: "ok",
        value: { kind: "none" }
      });
    }
  }, 30000);

  it("evaluates source-position scalar geometry properties through persistent Rust stdio", async () => {
    for (const early of [false, true]) for (const padded of [false, true]) {
      const read = "const observed: number = A#length";
      const source = ["nui 1", ...(padded ? ["// source padding", "", "const unrelated: number = 17"] : []),
        ...(early ? [read] : []),
        "line A = segment(start: (0, 0), end: (10, 0))",
        "const original: line = A",
        "move A(from: (0, 0), to: (10, 0), scale: 2)",
        "const shifted: line = A",
        "move A(from: (10, 0), to: (20, 0), scale: 2)",
        ...(!early ? [read] : []),
        "const originalLength: number = original#length",
        "const shiftedLength: number = shifted#length",
        "const finalLength: number = A#length",
        "const originalEnd: number = original#end#x",
        "const shiftedEnd: number = shifted#end#x",
        "const finalEnd: number = A#end#x"
      ].join("\n");
      const fixture = fixtureFromSource(source, true), options = optionsFor(fixture);
      expect(isRustEligibleFixture(fixture)).toBe(true);
      const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
      const rustPayload = await rustStdio!.evaluate(fixture.elements, options);
      expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
      for (const payload of [tsPayload, rustPayload]) {
        expect(evaluationPayloadToResult(payload).errors).toEqual([]);
        for (const [name, expected] of Object.entries({ observed: early ? 10 : 40,
          originalLength: 10, shiftedLength: 20, finalLength: 40,
          originalEnd: 10, shiftedEnd: 30, finalEnd: 60 })) {
          expectScalarNumberClose(scalarBindingFor(fixture, payload, name), expected);
        }
      }
      const owner = fixture.elements.find(element => element.name === "A")!;
      const graph = fixture.compiled!.doc.typedDependencyGraph!;
      const observed = fixture.compiled!.doc.bindingAnalysis!.catalog.bindings.find(binding => binding.name === "observed")!;
      expect(graph.edges).toContainEqual(expect.objectContaining({
        from: expect.objectContaining({ kind: "binding", id: observed.id }),
        to: expect.objectContaining({ kind: "geometry-stage", ownerId: owner.id,
          stagePath: [early ? "base" : options.transformationRecipes![1]!.stageName!] })
      }));
    }
  }, 30000);

  it("evaluates direct immutable point properties through typed numeric bindings and persistent Rust stdio", async () => {
    const rootSource = (producerFirst: boolean, padded: boolean) => {
      const consumer = [
        "point Probe = coordinate(x: P#x, y: P#y)",
        "const X: number = P#x",
        "const Y: number = P#y",
        "point Lifted = coordinate(x: X, y: Y)"
      ];
      const producer = "const P: point = coordinate(x: 11, y: 23)";
      return [
        "nui 1",
        ...(padded ? ["// SAY-445 harmless padding", "", "const PaddingBefore: number = 5"] : []),
        ...(producerFirst ? [producer, ...consumer] : [consumer[0]!, ...(padded ? ["", "const PaddingBetween: number = 7"] : []), producer, ...consumer.slice(1)]),
        ...(padded ? ["", "const PaddingAfter: number = 9"] : [])
      ].join("\n");
    };
    const moduleSource = (moduleName: string, instanceName: string, padded: boolean, aliasFirst: boolean) => [
      "nui 1",
      `module ${moduleName}() {`,
      "  const Published: point = coordinate(x: 11, y: 23)",
      "  export { Published: Published }",
      "}",
      ...(padded ? ["", "// SAY-445 Module padding", "const PaddingBefore: number = 13", ""] : []),
      `instance ${instanceName} = ${moduleName}()`,
      ...(aliasFirst
        ? [
            `const Alias: point = ${instanceName}.Published`,
            `point Qualified = coordinate(x: ${instanceName}.Published#x, y: ${instanceName}.Published#y)`,
            "point Aliased = coordinate(x: Alias#x, y: Alias#y)"
          ]
        : [
            `point Qualified = coordinate(x: ${instanceName}.Published#x, y: ${instanceName}.Published#y)`,
            `const Alias: point = ${instanceName}.Published`,
            "point Aliased = coordinate(x: Alias#x, y: Alias#y)"
          ])
    ].join("\n");
    const cases = [
      {
        name: "root-producer-first",
        source: rootSource(true, false),
        directPointNames: ["Probe"],
        pointNames: ["Probe", "Lifted"]
      },
      {
        name: "root-consumer-first-padded",
        source: rootSource(false, true),
        directPointNames: ["Probe"],
        pointNames: ["Probe", "Lifted"]
      },
      {
        name: "module-qualified-export-and-alias",
        source: moduleSource("Provider", "Source", false, false),
        directPointNames: ["Qualified", "Aliased"],
        pointNames: ["Qualified", "Aliased"]
      },
      {
        name: "renamed-module-instance-padded",
        source: moduleSource("RenamedProvider", "RenamedSource", true, true),
        directPointNames: ["Qualified", "Aliased"],
        pointNames: ["Qualified", "Aliased"]
      }
    ] as const;

    const assertCompilerAuthoredNumericProperties = (
      fixture: ReturnType<typeof fixtureFromSource>,
      rustInput: ReturnType<typeof buildRustEvaluationInput>,
      elementName: string
    ) => {
      const doc = fixture.compiled?.doc;
      const element = fixture.elements.find((candidate) => candidate.name === elementName);
      if (!doc?.statementMap || !element) throw new Error(`missing compiled ${elementName} element`);
      const statementIndex = [...doc.statementMap.elementIdByStatementIndex]
        .find(([, elementId]) => elementId === element.id)?.[0];
      if (statementIndex === undefined) throw new Error(`missing source statement for ${elementName}`);
      for (const property of ["x", "y"] as const) {
        const compiledBinding = doc.materializedNumericBindings?.find(entry =>
          entry.elementId === element.id && entry.binding.parameterKey === property
        )?.binding ?? doc.numericBindings?.get(propertyBindingOccurrenceKey(statementIndex, property));
        const payloadBinding = rustInput.scalarExpressionPayload?.numericBindings.find((candidate) =>
          candidate.elementId === element.id && candidate.parameterKey === property
        );
        expect(compiledBinding?.references).toEqual([]);
        expect(compiledBinding?.typedExpression).toMatchObject({
          kind: "geometryProperty",
          elementId: null,
          property,
          geometryValueOccurrence: expect.objectContaining({ sourceStatementId: expect.any(String), instancePath: expect.any(Array) })
        });
        expect(payloadBinding?.typedExpression).toEqual(compiledBinding?.typedExpression);
        expect(payloadBinding?.references).toEqual([]);
        const expression = compiledBinding?.typedExpression;
        if (expression?.kind !== "geometryProperty" || !expression.geometryValueOccurrence) {
          throw new Error(`expected compiler-resolved immutable ${elementName}.${property}`);
        }
        const occurrenceId = geometryValueOccurrenceKey(expression.geometryValueOccurrence);
        expect(doc.geometryValueProgram?.some((entry) =>
          geometryValueOccurrenceKey(entry.occurrence) === occurrenceId
        )).toBe(true);
        expect(doc.typedDependencyGraph?.edges).toContainEqual(expect.objectContaining({
          kind: "geometry-property",
          from: expect.objectContaining({ kind: "element", id: element.id }),
          to: expect.objectContaining({ kind: "geometry-value", id: occurrenceId }),
          requiredness: "required"
        }));
        expect(rustInput.scalarExpressionPayload?.conditionalDependencyGraph?.edges).toContainEqual(expect.objectContaining({
          kind: "geometry-property",
          from: expect.objectContaining({ kind: "element", id: element.id }),
          to: expect.objectContaining({ kind: "geometry-value", id: occurrenceId }),
          requiredness: "required"
        }));
      }
    };

    for (const testCase of cases) {
      const fixture = fixtureFromSource(testCase.source, true);
      const options = optionsFor(fixture);
      expect(fixture.compiled?.diagnostics.filter((diagnostic) => diagnostic.severity === "error"), testCase.name).toEqual([]);
      expect(isRustEligibleFixture(fixture), testCase.name).toBe(true);
      const rustInput = buildRustEvaluationInput(fixture.elements, options);
      for (const pointName of testCase.directPointNames) assertCompilerAuthoredNumericProperties(fixture, rustInput, pointName);

      const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
      const rustPayload = await rustStdio!.evaluate(fixture.elements, options);
      expect(normalizeParityPayload(rustPayload), testCase.name).toEqual(normalizeParityPayload(tsPayload));
      const expectedPoints = testCase.pointNames.map((name) => [name, { kind: "point", x: 11, y: 23 }] as const);
      for (const payload of [tsPayload, rustPayload]) {
        const result = evaluationPayloadToResult(payload);
        expect(result.errors, testCase.name).toEqual([]);
        for (const [name, expected] of expectedPoints) {
          const element = fixture.elements.find((candidate) => candidate.name === name);
          expect(element, `${testCase.name}:${name}`).toBeDefined();
          expect(result.computedGeometry.get(element!.id), `${testCase.name}:${name}`).toMatchObject(expected);
        }
      }
    }
  }, 30000);

  it("schedules forward geometry-alias property reads by canonical dependency order", async () => {
    const forward = [
      "nui 1",
      "const result: number = v#length",
      "const v: line = A",
      "line A = segment(start: (0, 0), end: (10, 0))"
    ].join("\n");
    const producerFirst = [
      "nui 1",
      "line A = segment(start: (0, 0), end: (10, 0))",
      "const v: line = A",
      "const result: number = v#length"
    ].join("\n");
    const directForward = [
      "nui 1",
      "const result: number = A#length",
      "line A = segment(start: (0, 0), end: (10, 0))"
    ].join("\n");
    const multiLevel = [
      "nui 1",
      "const result: number = v#length",
      "const v: line = w",
      "const w: line = A",
      "line A = segment(start: (0, 0), end: (10, 0))"
    ].join("\n");
    const paddedWithUnrelated = [
      "nui 1",
      "// SAY-434 source padding comment",
      "",
      "const unrelated: number = 23",
      "",
      "const result: number = v#length",
      "",
      "const v: line = A",
      "",
      "line A = segment(start: (0, 0), end: (10, 0))"
    ].join("\n");
    const scheduled = fixtureFromSource(forward, true);
    const scheduledOptions = optionsFor(scheduled);
    const resultBinding = scheduled.compiled?.doc.bindingAnalysis?.catalog.bindings.find(
      (binding) => binding.kind === "typed" && binding.name === "result"
    );
    const resultVersion = scheduledOptions.bindingVersions?.versions.find(
      (version) => version.bindingId === resultBinding?.id
    );
    const scheduledGraph = scheduledOptions.typedDependencyGraph;
    const backingGeometry = scheduled.elements.find((element) => element.name === "A");
    if (!resultBinding || !resultVersion || !scheduledGraph || !backingGeometry) {
      throw new Error("expected compiler products for the SAY-434 forward alias fixture");
    }
    const scheduledDependencyOrder = resolveTypedDependencyGraphRuntime(scheduledGraph, new Map()).dependencyOrder;
    const resultExecutionPosition = scheduledDependencyOrder.indexOf(`binding:${resultBinding.id}`);
    const backingGeometryPosition = scheduledDependencyOrder.indexOf(`element:${backingGeometry.id}`);
    const backingGeometrySourceOrder = scheduledOptions.statementInfoByElementId?.get(backingGeometry.id)?.statementIndex;
    if (resultExecutionPosition < 0 || backingGeometrySourceOrder === undefined) {
      throw new Error("expected source and dependency execution positions for the forward property read");
    }
    expect(resultVersion.sourceOrder).toBeLessThan(backingGeometrySourceOrder);
    expect(backingGeometryPosition).toBeGreaterThanOrEqual(0);
    expect(resultExecutionPosition).toBeGreaterThan(backingGeometryPosition);
    const scheduledRustInput = buildRustEvaluationInput(scheduled.elements, scheduledOptions);
    const scheduledResultPayload = scheduledRustInput.bindingVersions?.versions.find((version) => version.bindingId === resultBinding.id);
    expect(scheduledResultPayload).toMatchObject({ sourceOrder: resultVersion.sourceOrder });
    expect(scheduledResultPayload).not.toHaveProperty("dependencyExecutionPosition");

    const multiFixture = fixtureFromSource(multiLevel, true);
    const multiOptions = optionsFor(multiFixture);
    const multiResultBinding = multiFixture.compiled?.doc.bindingAnalysis?.catalog.bindings.find(
      (binding) => binding.kind === "typed" && binding.name === "result"
    );
    const multiResultInitializer = multiOptions.scalarProgram?.statements.find(
      (statement) => statement.bindingId === multiResultBinding?.id
    )?.declaration.initializer;
    const multiGraph = multiOptions.typedDependencyGraph;
    if (!multiResultBinding || multiResultInitializer?.kind !== "geometryProperty" ||
      !multiResultInitializer.geometryValueOccurrence || !multiGraph) {
      throw new Error("expected the multi-level alias property dependency in compiler output");
    }
    const multiOccurrenceId = geometryValueOccurrenceKey(multiResultInitializer.geometryValueOccurrence);
    expect(multiGraph.edges).toEqual(expect.arrayContaining([
      expect.objectContaining({
        from: expect.objectContaining({ kind: "binding", id: multiResultBinding.id }),
        to: expect.objectContaining({ kind: "geometry-value", id: multiOccurrenceId })
      })
    ]));
    const multiDependencyOrder = resolveTypedDependencyGraphRuntime(multiGraph, new Map()).dependencyOrder;
    const multiVersion = multiOptions.bindingVersions?.versions.find((version) => version.bindingId === multiResultBinding.id);
    const multiResultExecutionPosition = multiDependencyOrder.indexOf(`binding:${multiResultBinding.id}`);
    if (!multiVersion || multiResultExecutionPosition < 0) {
      throw new Error("expected dependency execution position for the multi-level alias read");
    }
    expect(multiResultExecutionPosition).toBeGreaterThan(multiDependencyOrder.indexOf(`geometry-value:${multiOccurrenceId}`));

    const moduleFixture = fixtureFromSource([
      "nui 1",
      "module M(input: number) {",
      "  const local: number = input + 1",
      "  const output: number = local",
      "  export { output: output }",
      "}",
      "instance One = M(input: 10)",
      "const result: number = One.output"
    ].join("\n"), true);
    const moduleOptions = optionsFor(moduleFixture);
    const moduleCatalog = moduleFixture.compiled?.doc.bindingAnalysis?.catalog;
    const appendBindingIds = new Set(moduleCatalog?.bindings
      .filter((binding) => binding.catalogOrder === "append")
      .map((binding) => binding.id));
    const appendedModuleVersion = moduleOptions.bindingVersions?.versions.find((version) =>
      appendBindingIds.has(version.bindingId)
    );
    if (!appendedModuleVersion) throw new Error("expected a Module-materialized binding version in the append catalog lane");
    expect(appendedModuleVersion.catalogOrder).toBe("append");
    expect(appendedModuleVersion.control.kind).toBe("linear");
    const moduleRustInput = buildRustEvaluationInput(moduleFixture.elements, moduleOptions);
    expect(moduleRustInput.bindingVersions?.versions.find((version) => version.bindingId === appendedModuleVersion.bindingId))
      .toMatchObject({ catalogOrder: "append" });

    const cases = [forward, producerFirst, directForward, multiLevel, paddedWithUnrelated];
    for (const source of cases) {
      const fixture = fixtureFromSource(source, true);
      const options = optionsFor(fixture);
      expect(fixture.compiled?.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
      expect(isRustEligibleFixture(fixture)).toBe(true);
      const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
      const rustPayload = await rustStdio!.evaluate(fixture.elements, options);
      expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
      for (const payload of [tsPayload, rustPayload]) {
        expect(evaluationPayloadToResult(payload).errors).toEqual([]);
        expectScalarNumberClose(scalarBindingFor(fixture, payload, "result"), 10);
      }
    }

    const disabled = fixtureFromSource([
      "nui 1",
      "const result: number = v#length",
      "const v: line = A",
      "line A = segment(start: (0, 0), end: (1 / 0, 0))"
    ].join("\n"), true);
    const disabledOptions = optionsFor(disabled);
    expect(disabled.compiled?.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(isRustEligibleFixture(disabled)).toBe(true);
    const disabledTs = evaluateElementsReferencePayload(disabled.elements, disabledOptions);
    const disabledRust = await rustStdio!.evaluate(disabled.elements, disabledOptions);
    expect(normalizeParityPayload(disabledRust)).toEqual(normalizeParityPayload(disabledTs));
    for (const payload of [disabledTs, disabledRust]) {
      expect(scalarBindingFor(disabled, payload, "result")).toMatchObject({
        status: "error",
        issueCode: "evaluation-geometry-property-unavailable"
      });
    }

    const cycleSource = [
      "nui 1",
      "const result: number = v#x",
      "const v: point = A",
      "point A = coordinate(x: result, y: 0)"
    ].join("\n");
    const cycleCompile = compileCanonicalText(regenerateCanonicalFromModel(emptyDocument(), 1, true), cycleSource);
    expect(cycleCompile.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "dependency-cycle", severity: "error" })
    ]));
  }, 30000);

  it("schedules forward Module geometry-property reads without changing append ownership", async () => {
    const forwardModule = [
      "module M() {",
      "  const value: number = Target#length",
      "  line Target = segment(start: (20, 0), end: (40, 0))",
      "  export { value: value }",
      "}"
    ];
    const producerFirstModule = [
      "module M() {",
      "  line Target = segment(start: (20, 0), end: (40, 0))",
      "  const value: number = Target#length",
      "  export { value: value }",
      "}"
    ];
    const ordinaryTail = [
      "instance I = M()",
      "const exported: number = I.value",
      "point Use = coordinate(x: exported, y: 0)"
    ];
    const source = (...lines: readonly string[]) => ["nui 1", ...lines].join("\n");
    const successCases = [
      { name: "forward", source: source(...forwardModule, ...ordinaryTail) },
      { name: "producer-before-consumer", source: source(...producerFirstModule, ...ordinaryTail) },
      {
        name: "unrelated-root-before-module",
        source: source("const unrelatedBefore: number = 101", ...forwardModule, ...ordinaryTail)
      },
      {
        name: "unrelated-root-between-module-and-instance",
        source: source(...forwardModule, "const unrelatedBetween: number = 202", ...ordinaryTail)
      },
      {
        name: "unrelated-root-after-instance",
        source: source(...forwardModule, "instance I = M()", "const unrelatedAfter: number = 303", ...ordinaryTail.slice(1))
      },
      {
        name: "renamed-module",
        source: source(
          ...forwardModule.map((line) => line.replace("module M()", "module Renamed()")),
          ...ordinaryTail.map((line) => line.replaceAll("M()", "Renamed()"))
        )
      },
      {
        name: "unrelated-module-inserted",
        source: source(
          "module Noise() {",
          "  const ignored: number = 909",
          "}",
          "instance Spare = Noise()",
          ...forwardModule,
          ...ordinaryTail
        )
      },
      {
        name: "unrelated-source-and-scalar-padding",
        source: source(
          "// SAY-441 leading source padding",
          "",
          "const unrelatedBefore: number = 404",
          "",
          "module M() {",
          "  const unrelatedLocal: number = 505",
          "  const value: number = Target#length",
          "  line Target = segment(start: (20, 0), end: (40, 0))",
          "  const unrelatedAfter: number = 606",
          "  export { value: value }",
          "}",
          "",
          ...ordinaryTail
        )
      }
    ];

    for (const variant of successCases) {
      const fixture = fixtureFromSource(variant.source, true);
      const options = optionsFor(fixture);
      expect(fixture.compiled?.diagnostics.filter((diagnostic) => diagnostic.severity === "error"), variant.name).toEqual([]);
      expect(isRustEligibleFixture(fixture), variant.name).toBe(true);
      const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
      const rustPayload = await rustStdio!.evaluate(fixture.elements, options);
      expect(normalizeParityPayload(rustPayload), variant.name).toEqual(normalizeParityPayload(tsPayload));
      const use = fixture.elements.find((element) => element.name === "Use");
      if (!use) throw new Error(`expected the Module property consumer in ${variant.name}`);
      for (const payload of [tsPayload, rustPayload]) {
        const result = evaluationPayloadToResult(payload);
        expect(result.errors, variant.name).toEqual([]);
        expectScalarNumberClose(scalarBindingFor(fixture, payload, "exported"), 20);
        expect(result.computedGeometry.get(use.id), variant.name).toMatchObject({
          kind: "point",
          x: 20,
          y: 0
        });
      }
    }

    const twoInstances = fixtureFromSource([
      "nui 1",
      "module M(distance: number) {",
      "  const value: number = Target#length",
      "  line Target = segment(start: (0, 0), end: (distance, 0))",
      "  point Use = coordinate(x: value, y: 0)",
      "  export { value: value }",
      "}",
      "instance First = M(distance: 20)",
      "instance Second = M(distance: 35)",
      "const first: number = First.value",
      "const second: number = Second.value",
      "point UseFirst = coordinate(x: first, y: 0)",
      "point UseSecond = coordinate(x: second, y: 0)"
    ].join("\n"), true);
    const twoInstanceOptions = optionsFor(twoInstances);
    expect(isRustEligibleFixture(twoInstances)).toBe(true);
    const twoInstanceTs = evaluateElementsReferencePayload(twoInstances.elements, twoInstanceOptions);
    const twoInstanceRust = await rustStdio!.evaluate(twoInstances.elements, twoInstanceOptions);
    expect(normalizeParityPayload(twoInstanceRust)).toEqual(normalizeParityPayload(twoInstanceTs));
    const repeatedUseElements = twoInstances.elements.filter((element) => element.name === "Use");
    expect(repeatedUseElements).toHaveLength(2);
    for (const payload of [twoInstanceTs, twoInstanceRust]) {
      const result = evaluationPayloadToResult(payload);
      expect(result.errors).toEqual([]);
      expectScalarNumberClose(scalarBindingFor(twoInstances, payload, "first"), 20);
      expectScalarNumberClose(scalarBindingFor(twoInstances, payload, "second"), 35);
      expect(repeatedUseElements.map((element) => result.computedGeometry.get(element.id))
        .map((geometry) => geometry?.kind === "point" ? geometry.x : undefined).sort((a, b) => (a ?? 0) - (b ?? 0)))
        .toEqual([20, 35]);
      expect(result.computedGeometry.get(twoInstances.elements.find((element) => element.name === "UseFirst")!.id))
        .toMatchObject({ kind: "point", x: 20, y: 0 });
      expect(result.computedGeometry.get(twoInstances.elements.find((element) => element.name === "UseSecond")!.id))
        .toMatchObject({ kind: "point", x: 35, y: 0 });
    }

    const localAndExported = fixtureFromSource([
      "nui 1",
      "module M() {",
      "  const localValue: number = Target#length",
      "  line Target = segment(start: (20, 0), end: (40, 0))",
      "  const value: number = Target#length",
      "  export { value: value }",
      "}",
      "instance I = M()",
      "const exported: number = I.value",
      "point ExportUse = coordinate(x: exported, y: 0)"
    ].join("\n"), true);
    const localAndExportedOptions = optionsFor(localAndExported);
    const localAndExportedGeometryVersions = localAndExportedOptions.bindingVersions?.versions.filter((version) =>
      version.catalogOrder === "append" && version.initializer?.kind === "geometryProperty"
    ) ?? [];
    expect(localAndExportedGeometryVersions).toHaveLength(2);
    expect(isRustEligibleFixture(localAndExported)).toBe(true);
    const localExportTs = evaluateElementsReferencePayload(localAndExported.elements, localAndExportedOptions);
    const localExportRust = await rustStdio!.evaluate(localAndExported.elements, localAndExportedOptions);
    expect(normalizeParityPayload(localExportRust)).toEqual(normalizeParityPayload(localExportTs));
    for (const payload of [localExportTs, localExportRust]) {
      const result = evaluationPayloadToResult(payload);
      expect(result.errors).toEqual([]);
      expectScalarNumberClose(scalarBindingFor(localAndExported, payload, "exported"), 20);
      for (const version of localAndExportedGeometryVersions) {
        expect(result.computedScalarBindings?.get(version.bindingId)).toMatchObject({
          status: "ok",
          value: { kind: "number", value: 20 }
        });
      }
      expect(result.computedGeometry.get(localAndExported.elements.find((element) => element.name === "ExportUse")!.id))
        .toMatchObject({ kind: "point", x: 20, y: 0 });
    }

    const appendOnly = fixtureFromSource([
      "nui 1",
      "module Plain() {",
      "  const local: number = 7",
      "  const value: number = local + 1",
      "  point Use = coordinate(x: value, y: 0)",
      "  export { value: value }",
      "}",
      "instance I = Plain()",
      "const exported: number = I.value"
    ].join("\n"), true);
    const appendOnlyOptions = optionsFor(appendOnly);
    const appendOnlyGraph = appendOnlyOptions.typedDependencyGraph;
    const appendCatalogIds = new Set(appendOnly.compiled?.doc.bindingAnalysis?.catalog.bindings
      .filter((binding) => binding.catalogOrder === "append")
      .map((binding) => binding.id));
    const appendOnlyVersions = appendOnlyOptions.bindingVersions?.versions.filter((version) => appendCatalogIds.has(version.bindingId)) ?? [];
    expect(appendOnlyVersions.length).toBeGreaterThan(0);
    expect(appendOnlyVersions.every((version) => version.catalogOrder === "append")).toBe(true);
    expect(appendOnlyVersions.every((version) => !appendOnlyGraph ||
      !typedDependencyBindingHasActiveGeometryPrerequisite(appendOnlyGraph, version.bindingId, new Map()))).toBe(true);
    expect(isRustEligibleFixture(appendOnly)).toBe(true);
    const appendOnlyTs = evaluateElementsReferencePayload(appendOnly.elements, appendOnlyOptions);
    const appendOnlyRust = await rustStdio!.evaluate(appendOnly.elements, appendOnlyOptions);
    expect(normalizeParityPayload(appendOnlyRust)).toEqual(normalizeParityPayload(appendOnlyTs));
    for (const payload of [appendOnlyTs, appendOnlyRust]) {
      const result = evaluationPayloadToResult(payload);
      expect(result.errors).toEqual([]);
      expectScalarNumberClose(scalarBindingFor(appendOnly, payload, "exported"), 8);
      expect(result.computedGeometry.get(appendOnly.elements.find((element) => element.name === "Use")!.id))
        .toMatchObject({ kind: "point", x: 8, y: 0 });
    }

    const unavailableCases = [
      {
        source: [
          "nui 1",
          "module M() {",
          "  const value: number = Target#length",
          "  line Target = segment(start: (20, 0), end: (1 / 0, 0))",
          "  export { value: value }",
          "}",
          "instance I = M()"
        ].join("\n"),
        name: "disabled"
      },
      {
        source: [
          "nui 1",
          "module M() {",
          "  const invalid: number = sqrt(-1)",
          "  const value: number = Target#length",
          "  line Target = segment(start: (20, 0), end: (invalid, 0))",
          "  export { value: value }",
          "}",
          "instance I = M()"
        ].join("\n"),
        name: "failed"
      }
    ];
    for (const unavailable of unavailableCases) {
      const fixture = fixtureFromSource(unavailable.source, true);
      const options = optionsFor(fixture);
      const geometryPropertyVersions = options.bindingVersions?.versions.filter((version) =>
        version.catalogOrder === "append" && version.initializer?.kind === "geometryProperty"
      ) ?? [];
      expect(geometryPropertyVersions, unavailable.name).toHaveLength(1);
      expect(isRustEligibleFixture(fixture), unavailable.name).toBe(true);
      const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
      const rustPayload = await rustStdio!.evaluate(fixture.elements, options);
      expect(normalizeParityPayload(rustPayload), unavailable.name).toEqual(normalizeParityPayload(tsPayload));
      for (const payload of [tsPayload, rustPayload]) {
        const result = evaluationPayloadToResult(payload);
        expect(result.computedScalarBindings?.get(geometryPropertyVersions[0]!.bindingId), unavailable.name).toMatchObject({
          status: "error",
          issueCode: "evaluation-geometry-property-unavailable"
        });
      }
    }

  }, 30000);

  it("matches sequential recipes and independent drawable chains", () => {
    const fixture = fixtureFromSource(`nui 1
line A = segment(start: (0, 0), end: (10, 0))
move A(from: (0, 0), to: (10, 0))
const moved: line = A
reverse A()
line Branch = from(source: moved)
extend Branch#end(to: (30, 0))
line Preview = from(source: moved)
const extended: line = Branch
line Extended = from(source: extended)`, true);
    const options = optionsFor(fixture);
    expect(options.transformationRecipes).toHaveLength(3);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = evaluateWithRustOptions(repoRoot, fixture.elements, options, parityExecutionOptions("rustFixtureParityBinaryPath"));
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
    for (const result of [evaluationPayloadToResult(tsPayload), evaluationPayloadToResult(rustPayload)]) {
      expect(result.errors).toEqual([]);
      expect(result.geometryValueErrors).toEqual([]);
      for (const [name, start, end] of [["A", 20, 10], ["Branch", 10, 30], ["Preview", 10, 20], ["Extended", 10, 30]] as const) {
        expect(result.computedGeometry.get(fixture.elements.find(element => element.name === name)!.id))
          .toMatchObject({ start: { x: start, y: 0 }, end: { x: end, y: 0 } });
      }
    }
  }, 30000);

  it("matches root and per-instance Module scalar transformation inputs through persistent Rust stdio", async () => {
    const rootFixture = fixtureFromSource([
      "nui 1",
      "const dx: number = 3",
      "const factor: number = 2",
      "line L = segment(start: (0, 0), end: (2, 0))",
      "move L (from: (0, 0), to: (dx, 10), scale: factor)"
    ].join("\n"));
    const rootOptions = optionsFor(rootFixture);
    expect(rootFixture.compiled?.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(isRustEligibleFixture(rootFixture)).toBe(true);
    const rootInput = buildRustEvaluationInput(rootFixture.elements, rootOptions);
    expect(rootInput.transformationRecipes && !Array.isArray(rootInput.transformationRecipes)
      ? rootInput.transformationRecipes.numericBindings
      : []).toHaveLength(2);
    const rootTs = evaluateElementsReferencePayload(rootFixture.elements, rootOptions);
    const rootRust = await rustStdio!.evaluate(rootFixture.elements, rootOptions);
    expect(normalizeParityPayload(rootRust)).toEqual(normalizeParityPayload(rootTs));
    for (const payload of [rootTs, rootRust]) {
      const result = evaluationPayloadToResult(payload);
      const line = rootFixture.elements.find((element) => element.name === "L")!;
      expect(result.errors).toEqual([]);
      expect(result.computedGeometry.get(line.id)).toMatchObject({
        kind: "line",
        start: { x: 3, y: 10 },
        end: { x: 7, y: 10 }
      });
    }

    const moduleFixture = fixtureFromSource([
      "nui 1",
      "module M(dx: number) {",
      "  const local: number = dx + 1",
      "  line L = segment(start: (0, 0), end: (20, 0))",
      "  move L(from: (0, 0), to: (dx, 0))",
      "line L_direct = from(source: L)",
      "  move L_direct(from: (0, 0), to: (local, 10))",
      "line L_localMove = from(source: L)",
      "}",
      "instance First = M(dx: 3)",
      "instance Second = M(dx: 8)"
    ].join("\n"));
    const moduleOptions = optionsFor(moduleFixture);
    expect(moduleFixture.compiled?.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(isRustEligibleFixture(moduleFixture)).toBe(true);
    const moduleInput = buildRustEvaluationInput(moduleFixture.elements, moduleOptions);
    const moduleRecipeIds = new Set((moduleOptions.transformationRecipes ?? [])
      .filter(recipe => recipe.targets.some(target => moduleFixture.elements.find(element => element.id === target.ownerId)?.name === "L"))
      .map((recipe) => recipe.id));
    const moduleNumericBindings = moduleInput.transformationRecipes && !Array.isArray(moduleInput.transformationRecipes)
      ? moduleInput.transformationRecipes.numericBindings.filter((entry) => moduleRecipeIds.has(entry.recipeId))
      : [];
    expect(moduleNumericBindings).toHaveLength(2);
    expect(new Set(moduleNumericBindings.map((entry) => entry.references[0]?.bindingId)).size).toBe(2);
    const moduleTs = evaluateElementsReferencePayload(moduleFixture.elements, moduleOptions);
    const moduleRust = await rustStdio!.evaluate(moduleFixture.elements, moduleOptions);
    expect(normalizeParityPayload(moduleRust)).toEqual(normalizeParityPayload(moduleTs));
    for (const payload of [moduleTs, moduleRust]) {
      const result = evaluationPayloadToResult(payload);
      expect(result.errors).toEqual([]);
      for (const ownerName of ["L", "L_direct"] as const) {
        const recipes = (moduleOptions.transformationRecipes ?? []).filter(recipe => recipe.targets.some(target => moduleFixture.elements.find(element => element.id === target.ownerId)?.name === ownerName));
        expect(recipes).toHaveLength(2);
        const y = ownerName === "L" ? 0 : 10;
        const expectedStarts = ownerName === "L" ? [3, 8] : [7, 17];
        const stageGeometries = recipes.map((recipe) => {
          const target = recipe.targets[0]!;
          const stagePath = [...target.stagePath, recipe.stageName].join(".");
          return result.transformationStageGeometry?.get(`${target.ownerId}\u0000*\u0000${stagePath}`);
        });
        expect(stageGeometries).toEqual(expect.arrayContaining(expectedStarts.map((x) =>
          expect.objectContaining({
            kind: "line",
            start: expect.objectContaining({ x, y }),
            end: expect.objectContaining({ x: x + 20, y })
          })
        )));
      }
    }
  }, 30000);

  it("lowers Module-local transformation argument anchors through persistent Rust stdio", async () => {
    const cases = [
      {
        source: [
          "nui 1",
          "module M() {",
          "  line L = segment(start: (11, 23), end: (20, 35))",
          "  line P = segment(start: (-31, 47), end: (-26, 59))",
          "  move L (from: P#start, to: P#end)",
          "}",
          "instance I = M()"
        ].join("\n"),
        targetName: "L",
        anchorName: "P",
        stagePaths: [["final"], ["final"]] as const,
        pointKeys: ["start", "end"] as const,
        expectedGeometry: { start: { x: 16, y: 35 }, end: { x: 25, y: 47 } }
      },
      {
        source: [
          "nui 1",
          "// unrelated source padding",
          "",
          "module M() {",
          "  line Target = segment(start: (11, 23), end: (20, 35))",
          "  // Local names and source positions do not define runtime identity.",
          "  move Target (from: Anchor#start, to: Anchor#end)",
          "  line Anchor = segment(start: (-31, 47), end: (-26, 59))",
          "}",
          "instance I = M()"
        ].join("\n"),
        targetName: "Target",
        anchorName: "Anchor",
        stagePaths: [["final"], ["final"]] as const,
        pointKeys: ["start", "end"] as const,
        expectedGeometry: { start: { x: 16, y: 35 }, end: { x: 25, y: 47 } }
      },
      {
        source: [
      "nui 1",
      "module M() {",
      "  line P = segment(start: (-31, 47), end: (-26, 59))",
      "const P_base: line = P",
      "  line L = segment(start: (11, 23), end: (20, 35))",
      "  move P(from: (0, 0), to: (3, 4))",
      "const P_shifted: line = P",
      "  move L (from: P_base#start, to: P_shifted#start)",
      "}",
      "instance I = M()"
    ].join("\n"),
        targetName: "L",
        anchorName: "P",
        stagePaths: [["base"], ["shifted"]] as const,
        pointKeys: ["start", "start"] as const,
        expectedGeometry: { start: { x: 14, y: 27 }, end: { x: 23, y: 39 } }
      }
    ];

    for (const testCase of cases) {
      const fixture = fixtureFromSource(testCase.source, true);
      const options = optionsFor(fixture);
      const target = fixture.elements.find((element) => element.name === testCase.targetName);
      const anchor = fixture.elements.find((element) => element.name === testCase.anchorName);
      if (!target || !anchor) throw new Error("expected materialized Module target and anchor geometry");
      expect(fixture.compiled?.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
      expect(isRustEligibleFixture(fixture)).toBe(true);

      const runtimeRecipe = options.transformationRecipes?.find((recipe) =>
        recipe.construction === "move" && recipe.targets.some((selector) => selector.ownerId === target.id)
      );
      if (!runtimeRecipe || runtimeRecipe.operation.kind !== "move") {
        throw new Error("expected the Module move recipe in runtime evaluation options");
      }
      const expectedRuntimeAnchors = {
        startPoint: {
          mode: "derived",
          elementId: anchor.id,
          pointKey: testCase.pointKeys[0],
          stagePath: testCase.stagePaths[0]
        },
        endPoint: {
          mode: "derived",
          elementId: anchor.id,
          pointKey: testCase.pointKeys[1],
          stagePath: testCase.stagePaths[1][0] === "shifted" ? [options.transformationRecipes!.find(recipe => recipe.targets.some(target => target.ownerId === anchor.id))!.stageName] : testCase.stagePaths[1]
        }
      };
      expect(runtimeRecipe.targets[0]?.ownerId).toBe(target.id);
      expect(runtimeRecipe.operation).toMatchObject({ kind: "move", ...expectedRuntimeAnchors });
      const runtimeAnchorIdentities = [runtimeRecipe.operation.startPoint, runtimeRecipe.operation.endPoint].map((pointAnchor) =>
        pointAnchor.mode === "reference" ? pointAnchor.pointId : pointAnchor.mode === "derived" ? pointAnchor.elementId : "coordinate"
      );
      expect(runtimeAnchorIdentities.every((identity) => !identity.startsWith("@"))).toBe(true);

      const preparedRustInput = buildRustEvaluationInput(fixture.elements, options);
      const preparedRecipe = preparedRustInput.transformationRecipes?.recipes.find((recipe) => recipe.id === runtimeRecipe.id);
      expect(preparedRecipe).toMatchObject({
        targets: [expect.objectContaining({ ownerId: target.id })],
        operation: { kind: "move", ...expectedRuntimeAnchors }
      });

      const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
      const rustPayload = await rustStdio!.evaluate(fixture.elements, options);
      expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
      for (const payload of [tsPayload, rustPayload]) {
        const result = evaluationPayloadToResult(payload);
        expect(result.errors).toEqual([]);
        expect(result.computedGeometry.get(target.id)).toMatchObject({
          kind: "line",
          start: testCase.expectedGeometry.start,
          end: testCase.expectedGeometry.end
        });
      }
    }
  }, 30000);

  it("matches compiler-resolved final, base, and named-stage reads", () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "line A = segment(start: (0, 0), end: (10, 0))",
      "const A_base: line = A",
      "move A(from: (0, 0), to: (10, 0))",
      "const A_moved: line = A",
      "line StageStart = segment(start: A_moved#start, end: (20, 0))",
      "const finalLength: number = A#length",
      "const explicitFinalLength: number = A#length",
      "const baseLength: number = A_base#length",
      "const movedLength: number = A_moved#length"
    ].join("\n"), true);
    const options = optionsFor(fixture);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = evaluateWithRustOptions(repoRoot, fixture.elements, options, parityExecutionOptions("rustFixtureParityBinaryPath"));
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));

    for (const payload of [tsPayload, rustPayload]) {
      const result = evaluationPayloadToResult(payload);
      expect(result.errors).toEqual([]);
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "finalLength"), 10);
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "explicitFinalLength"), 10);
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "baseLength"), 10);
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "movedLength"), 10);
      const stageStart = fixture.elements.find((element) => element.name === "StageStart");
      expect(stageStart && result.computedGeometry.get(stageStart.id)).toMatchObject({
        kind: "line",
        start: { x: 10, y: 0 },
        end: { x: 20, y: 0 }
      });
    }
  }, 30000);

  it("matches dynamic selected lazy-branch activation and cycle handling", () => {
    for (const controller of [true, false]) {
      const fixture = fixtureFromSource([
        "nui 1",
        `const controller: boolean = ${controller}`,
        "const selected: number = if (controller) { other } else { 10 }",
        "const other: number = selected"
      ].join("\n"));
      const options = optionsFor(fixture);
      expect(isRustEligibleFixture(fixture)).toBe(true);
      const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
      const rustPayload = evaluateWithRustOptions(repoRoot, fixture.elements, options, parityExecutionOptions("rustFixtureParityBinaryPath"));
      expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));

      const selected = scalarBindingFor(fixture, tsPayload, "selected");
      for (const payload of [tsPayload, rustPayload]) {
        const value = scalarBindingFor(fixture, payload, "selected");
        if (controller) {
          expect(value).toMatchObject({ status: "error", issueCode: "evaluation-binding-cycle-guard" });
        } else {
          expect(value).toMatchObject({ status: "ok", value: { value: 10 } });
        }
      }
      expect(selected).toBeDefined();
    }
  }, 30000);

  it("activates dynamic cross-domain geometry branches for readiness and cycles", () => {
    for (const controller of [true, false]) {
      const fixture = fixtureFromSource([
        "nui 1",
        `const controller: boolean = ${controller}`,
        "const gate: boolean = if (controller) { A#length > 0 } else { true }",
        "line A = segment(start: (if (gate) { 0 } else { 1 }, 0), end: (10, 0))"
      ].join("\n"), true);
      const options = optionsFor(fixture);
      const graph = fixture.compiled?.doc.typedDependencyGraph;
      expect(graph?.edges.some((edge) => edge.activation?.guards.some((guard) => guard.controllerId))).toBe(true);
      expect(isRustEligibleFixture(fixture)).toBe(true);
      const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
      const rustPayload = evaluateWithRustOptions(repoRoot, fixture.elements, options, parityExecutionOptions("rustFixtureParityBinaryPath"));
      expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
      const tsResult = evaluationPayloadToResult(tsPayload);
      const rustResult = evaluationPayloadToResult(rustPayload);
      if (controller) {
        expect(tsResult.errors).toEqual(expect.arrayContaining([
          expect.objectContaining({ code: "dependency-cycle" })
        ]));
        expect(rustResult.errors).toEqual(expect.arrayContaining([
          expect.objectContaining({ code: "dependency-cycle" })
        ]));
      } else {
        expect(tsResult.errors).not.toEqual(expect.arrayContaining([
          expect.objectContaining({ code: "dependency-cycle" })
        ]));
        expect(rustResult.errors).not.toEqual(expect.arrayContaining([
          expect.objectContaining({ code: "dependency-cycle" })
        ]));
        expect(tsResult.computedGeometry.size).toBeGreaterThan(0);
        expect(rustResult.computedGeometry.size).toBeGreaterThan(0);
      }
    }
  }, 30000);

  it("matches typed numeric lazy binding activation and cross-domain cycles", () => {
    for (const flag of [false, true]) {
      const fixture = fixtureFromSource([
        "nui 1",
        `const flag: boolean = ${flag}`,
        "point P = coordinate(x: if (flag) { later } else { 0 }, y: 0)",
        "const later: number = P#x"
      ].join("\n"), true);
      const options = optionsFor(fixture);
      const point = fixture.elements.find((element) => element.name === "P")!;
      const later = fixture.compiled?.doc.bindingAnalysis?.catalog.bindings.find((binding) => binding.name === "later");
      if (!later) throw new Error("expected later binding");
      const numericEdges = fixture.compiled?.doc.typedDependencyGraph?.edges.filter((edge) =>
        edge.kind === "numeric-expression" && edge.from.kind === "element" && edge.from.id === point.id
      ) ?? [];
      const laterEdges = numericEdges.filter((edge) => edge.to.kind === "binding" && edge.to.id === later.id);
      expect(laterEdges).toHaveLength(1);
      expect(laterEdges[0]).toMatchObject({ requiredness: "conditional" });
      expect(isRustEligibleFixture(fixture)).toBe(true);

      const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
      const rustPayload = evaluateWithRustOptions(repoRoot, fixture.elements, options, parityExecutionOptions("rustFixtureParityBinaryPath"));
      expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
      for (const payload of [tsPayload, rustPayload]) {
        const result = evaluationPayloadToResult(payload);
        if (flag) {
          expect(result.errors).toEqual(expect.arrayContaining([
            expect.objectContaining({ code: "dependency-cycle" })
          ]));
          expect(result.errors).not.toEqual(expect.arrayContaining([
            expect.objectContaining({ code: "evaluation-binding-cycle-guard" })
          ]));
        } else {
          expect(result.errors).not.toEqual(expect.arrayContaining([
            expect.objectContaining({ code: "dependency-cycle" })
          ]));
          expect(result.computedGeometry.get(point.id)).toMatchObject({ kind: "point", x: 0, y: 0 });
          expectScalarNumberClose(scalarBindingFor(fixture, payload, "later"), 0);
        }
      }
    }
  }, 30000);

  it("schedules a selected dynamic forward geometry branch before its consumer", () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "const chooseLater: boolean = true",
      "const selectedLength: number = if (chooseLater) { Later#length } else { 0 }",
      "line Consumer = segment(start: (0, 0), end: (selectedLength, 1))",
      "line Later = segment(start: (0, 0), end: (10, 0))"
    ].join("\n"), true);
    const options = optionsFor(fixture);
    const dependencyGraph = fixture.compiled?.doc.typedDependencyGraph;
    const selectedLengthBinding = fixture.compiled?.doc.bindingAnalysis?.catalog.bindings.find(
      (binding) => binding.kind === "typed" && binding.name === "selectedLength"
    );
    const selectedLengthGeometryEdge = dependencyGraph?.directByEndpointId
      .get(`binding:${selectedLengthBinding?.id}`)
      ?.find((edge) => edge.to.kind === "geometry-value" || edge.to.kind === "geometry-stage" || edge.to.kind === "module-occurrence");
    const geometryGuard = selectedLengthGeometryEdge?.activation?.guards[0];
    if (!dependencyGraph || !selectedLengthBinding || !geometryGuard) {
      throw new Error("expected a guarded geometry prerequisite for selectedLength");
    }
    expect(typedDependencyBindingHasActiveGeometryPrerequisite(dependencyGraph, selectedLengthBinding.id, new Map())).toBe(false);
    expect(typedDependencyBindingHasActiveGeometryPrerequisite(
      dependencyGraph,
      selectedLengthBinding.id,
      new Map([[geometryGuard.controllerId, geometryGuard.branch]])
    )).toBe(true);
    expect(typedDependencyBindingHasActiveGeometryPrerequisite(
      dependencyGraph,
      selectedLengthBinding.id,
      new Map([[geometryGuard.controllerId, geometryGuard.branch === "then" ? "else" : "then"]])
    )).toBe(false);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = evaluateWithRustOptions(repoRoot, fixture.elements, options, parityExecutionOptions("rustFixtureParityBinaryPath"));
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
    for (const payload of [tsPayload, rustPayload]) {
      const result = evaluationPayloadToResult(payload);
      expect(result.errors).toEqual([]);
      const consumer = fixture.elements.find((element) => element.name === "Consumer")!;
      expect(result.computedGeometry.get(consumer.id)).toMatchObject({ end: { x: 10, y: 1 } });
    }
  }, 30000);

  it("matches conditionalGroup lazy geometry activation in TypeScript and Rust", () => {
    const sourceFor = (chooseLater: boolean) => [
      "nui 1",
      `const chooseLater: boolean = ${chooseLater}`,
      "if (if (chooseLater) { Later#length > 0 } else { false }) {",
      "  point Inside = coordinate(x: 1, y: 1)",
      "}",
      "line Later = segment(start: (0, 0), end: (10, 0))"
    ].join("\n");

    for (const chooseLater of [false, true]) {
      const fixture = fixtureFromSource(sourceFor(chooseLater));
      const options = optionsFor(fixture);
      const conditional = fixture.elements.find((element) => element.type === "conditionalGroup")!;
      const inside = fixture.elements.find((element) => element.name === "Inside")!;
      const later = fixture.elements.find((element) => element.name === "Later")!;
      const graphEdges = fixture.compiled?.doc.typedDependencyGraph?.edges.filter((edge) =>
        edge.from.kind === "element" &&
        edge.from.id === conditional.id &&
        edge.to.kind === "geometry-stage" &&
        edge.to.ownerId === later.id
      ) ?? [];
      expect(graphEdges).toHaveLength(1);
      expect(graphEdges[0]).toMatchObject({ kind: "geometry-property", requiredness: "conditional" });
      expect(fixture.compiled?.doc.typedDependencyGraph?.edges.some((edge) =>
        edge.from.kind === "element" &&
        edge.from.id === conditional.id &&
        edge.to.kind === "geometry-stage" &&
        edge.to.ownerId === later.id &&
        edge.kind === "geometry" &&
        edge.requiredness === "required"
      )).toBe(false);
      expect(isRustEligibleFixture(fixture)).toBe(true);

      const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
      const rustPayload = evaluateWithRustOptions(repoRoot, fixture.elements, options, parityExecutionOptions("rustFixtureParityBinaryPath"));
      expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
      for (const payload of [tsPayload, rustPayload]) {
        const result = evaluationPayloadToResult(payload);
        expect(result.errors).toEqual([]);
        expect(result.errors).not.toEqual(expect.arrayContaining([
          expect.objectContaining({ code: "dependency-cycle" })
        ]));
        if (chooseLater) {
          const computedIds = [...result.computedGeometry.keys()];
          expect(result.computedGeometry.get(inside.id)).toMatchObject({ kind: "point", x: 1, y: 1 });
          expect(computedIds.indexOf(later.id) < computedIds.indexOf(inside.id)).toBe(true);
        } else {
          expect(result.computedGeometry.has(inside.id)).toBe(false);
        }
      }
    }
  }, 30000);

  it("matches numeric coalescing fallback activation in TypeScript and Rust", () => {
    for (const maybeValue of ["5", "none"] as const) {
      const fixture = fixtureFromSource([
        "nui 1",
        `const maybe: number? = ${maybeValue}`,
        "point P = coordinate(x: maybe ?? Later#length, y: 0)",
        "line Later = segment(start: (0, 0), end: (10, 0))"
      ].join("\n"), true);
      const options = optionsFor(fixture);
      const point = fixture.elements.find((element) => element.name === "P")!;
      const later = fixture.elements.find((element) => element.name === "Later")!;
      const fallbackEdges = fixture.compiled?.doc.typedDependencyGraph?.edges.filter((edge) =>
        edge.from.kind === "element" &&
        edge.from.id === point.id &&
        edge.to.kind === "geometry-stage" &&
        edge.to.ownerId === later.id &&
        edge.kind === "geometry-property"
      ) ?? [];
      expect(fallbackEdges).toHaveLength(1);
      expect(fallbackEdges[0]).toMatchObject({ requiredness: "conditional" });
      expect(fallbackEdges[0]!.activation?.guards[0]).toMatchObject({ branch: "right" });
      expect(fallbackEdges[0]!.activation?.guards[0]?.controllerExpression).toBeDefined();
      expect(isRustEligibleFixture(fixture)).toBe(true);

      const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
      const rustPayload = evaluateWithRustOptions(repoRoot, fixture.elements, options, parityExecutionOptions("rustFixtureParityBinaryPath"));
      expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
      for (const payload of [tsPayload, rustPayload]) {
        const result = evaluationPayloadToResult(payload);
        expect(result.errors).toEqual([]);
        expect(result.computedGeometry.get(point.id)).toMatchObject({ kind: "point", x: maybeValue === "5" ? 5 : 10, y: 0 });
        const computedIds = [...result.computedGeometry.keys()];
        expect(computedIds.indexOf(later.id) < computedIds.indexOf(point.id)).toBe(maybeValue === "none");
      }
    }
  }, 30000);

  it("retries a geometry-dependent dynamic controller after its predecessor is ready", () => {
    const sourceFor = (condition: string) => [
      "nui 1",
      "const gateFromGeometry: boolean = GateGeometry#length " + condition + " 0",
      "const selectedLength: number = if (gateFromGeometry) { Later#length } else { 0 }",
      "line Consumer = segment(start: (0, 0), end: (selectedLength, 1))",
      "line Later = segment(start: (0, 0), end: (10, 0))",
      "line GateGeometry = segment(start: (0, 0), end: (5, 0))"
    ].join("\n");

    for (const [condition, expectedLength, branchIsSelected] of [[">", 10, true], ["<", 0, false]] as const) {
      const fixture = fixtureFromSource(sourceFor(condition), true);
      const options = optionsFor(fixture);
      const graph = fixture.compiled?.doc.typedDependencyGraph;
      expect(isRustEligibleFixture(fixture)).toBe(true);
      expect(graph?.edges.some((edge) =>
        edge.kind === "geometry-property" &&
        edge.from.kind === "binding" &&
        edge.activation?.guards.some((guard) => guard.controllerExpression)
      )).toBe(true);

      const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
      const rustPayload = evaluateWithRustOptions(repoRoot, fixture.elements, options, parityExecutionOptions("rustFixtureParityBinaryPath"));
      expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
      const consumer = fixture.elements.find((element) => element.name === "Consumer")!;
      const later = fixture.elements.find((element) => element.name === "Later")!;
      const gateGeometry = fixture.elements.find((element) => element.name === "GateGeometry")!;
      for (const payload of [tsPayload, rustPayload]) {
        const result = evaluationPayloadToResult(payload);
        const computedGeometryIds = [...result.computedGeometry.keys()];
        expect(result.errors).not.toEqual(expect.arrayContaining([
          expect.objectContaining({ code: "dependency-cycle" })
        ]));
        expect(result.computedGeometry.get(consumer.id)).toMatchObject({ end: { x: expectedLength, y: 1 } });
        const gateIndex = computedGeometryIds.indexOf(gateGeometry.id);
        const consumerIndex = computedGeometryIds.indexOf(consumer.id);
        const laterIndex = computedGeometryIds.indexOf(later.id);
        expect(gateIndex).toBeLessThan(consumerIndex);
        expect(laterIndex < consumerIndex).toBe(branchIsSelected);
      }
    }
  }, 30000);

  it("keeps colliding local lazy controller spans independent across bindings", () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "const flagA: boolean = false",
      "const flagB: boolean = true",
      "const valueA: number = if (flagA) { LaterA#length } else { 0 }",
      "const valueB: number = if (flagB) { LaterB#length } else { 0 }",
      "line ConsumerA = segment(start: (0, 0), end: (valueA, 1))",
      "line ConsumerB = segment(start: (0, 0), end: (valueB, 1))",
      "line LaterA = segment(start: (0, 0), end: (20, 0))",
      "line LaterB = segment(start: (0, 0), end: (10, 0))"
    ].join("\n"), true);
    const options = optionsFor(fixture);
    const graph = fixture.compiled?.doc.typedDependencyGraph;
    const guardedEdges = graph?.edges.filter((edge) =>
      edge.from.kind === "binding" &&
      (edge.from.name === "valueA" || edge.from.name === "valueB") &&
      edge.activation?.guards.some((guard) => guard.controllerExpression)
    ) ?? [];
    expect(guardedEdges).toHaveLength(2);
    expect(guardedEdges[0]!.activation!.guards[0]!.controllerExpression!.span.start)
      .toBe(guardedEdges[1]!.activation!.guards[0]!.controllerExpression!.span.start);
    expect(new Set(guardedEdges.map((edge) => edge.activation!.guards[0]!.controllerId))).toHaveLength(2);
    expect(isRustEligibleFixture(fixture)).toBe(true);

    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = evaluateWithRustOptions(repoRoot, fixture.elements, options, parityExecutionOptions("rustFixtureParityBinaryPath"));
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));

    const consumerA = fixture.elements.find((element) => element.name === "ConsumerA")!;
    const consumerB = fixture.elements.find((element) => element.name === "ConsumerB")!;
    const laterA = fixture.elements.find((element) => element.name === "LaterA")!;
    const laterB = fixture.elements.find((element) => element.name === "LaterB")!;
    for (const payload of [tsPayload, rustPayload]) {
      const result = evaluationPayloadToResult(payload);
      expect(result.errors).toEqual([]);
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "valueA"), 0);
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "valueB"), 10);
      expect(result.computedGeometry.get(consumerA.id)).toMatchObject({ end: { x: 0, y: 1 } });
      expect(result.computedGeometry.get(consumerB.id)).toMatchObject({ end: { x: 10, y: 1 } });
      const computedGeometryIds = [...result.computedGeometry.keys()];
      expect(computedGeometryIds.indexOf(laterA.id) < computedGeometryIds.indexOf(consumerA.id)).toBe(false);
      expect(computedGeometryIds.indexOf(laterB.id) < computedGeometryIds.indexOf(consumerB.id)).toBe(true);
    }
  }, 30000);

  it("keeps same-element numeric lazy controller occurrences independent", () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "const flagX: boolean = false",
      "const flagY: boolean = true",
      "point P = coordinate(x: if (flagX) { LaterX#length } else { 0 }, y: if (flagY) { LaterY#length } else { 0 })",
      "line LaterX = segment(start: (0, 0), end: (20, 0))",
      "line LaterY = segment(start: (0, 0), end: (10, 0))"
    ].join("\n"), true);
    const options = optionsFor(fixture);
    const point = fixture.elements.find((element) => element.name === "P")!;
    const numericKeys = [...(fixture.compiled?.doc.numericBindings ?? [])]
      .map(([key]) => key)
      .filter((key) => key.endsWith(":x") || key.endsWith(":y"));
    const xKey = numericKeys.find((key) => key.endsWith(":x"));
    const yKey = numericKeys.find((key) => key.endsWith(":y"));
    expect(xKey).toBeDefined();
    expect(yKey).toBeDefined();
    expect(xKey).not.toBe(yKey);

    const guardedEdges = fixture.compiled?.doc.typedDependencyGraph?.edges.filter((edge) =>
      edge.kind === "geometry-property" &&
      edge.from.kind === "element" &&
      edge.from.id === point.id &&
      edge.activation?.guards.some((guard) => guard.controllerExpression)
    ) ?? [];
    const xEdges = guardedEdges.filter((edge) => edge.to.name.startsWith("LaterX."));
    const yEdges = guardedEdges.filter((edge) => edge.to.name.startsWith("LaterY."));
    expect(xEdges).toHaveLength(1);
    expect(yEdges).toHaveLength(1);
    expect(xEdges[0]!.from.id).toBe(yEdges[0]!.from.id);
    expect(xEdges[0]!.activation!.guards[0]!.controllerExpression!.span.start)
      .toBe(yEdges[0]!.activation!.guards[0]!.controllerExpression!.span.start);
    expect(new Set(xEdges.map((edge) => edge.activation!.guards[0]!.controllerId))).toHaveLength(1);
    expect(new Set(yEdges.map((edge) => edge.activation!.guards[0]!.controllerId))).toHaveLength(1);
    expect(xEdges[0]!.activation!.guards[0]!.controllerId)
      .not.toBe(yEdges[0]!.activation!.guards[0]!.controllerId);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = evaluateWithRustOptions(repoRoot, fixture.elements, options, parityExecutionOptions("rustFixtureParityBinaryPath"));
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));

    const laterX = fixture.elements.find((element) => element.name === "LaterX")!;
    const laterY = fixture.elements.find((element) => element.name === "LaterY")!;
    for (const payload of [tsPayload, rustPayload]) {
      const result = evaluationPayloadToResult(payload);
      expect(result.errors).toEqual([]);
      expect(result.computedGeometry.get(point.id)).toMatchObject({ kind: "point", x: 0, y: 10 });
      const computedGeometryIds = [...result.computedGeometry.keys()];
      expect(computedGeometryIds.indexOf(laterX.id) < computedGeometryIds.indexOf(point.id)).toBe(false);
      expect(computedGeometryIds.indexOf(laterY.id) < computedGeometryIds.indexOf(point.id)).toBe(true);
    }
  }, 30000);

  it("preserves nested lazy guard ancestry and activates the inner cycle only on the selected path", () => {
    const sourceFor = (outer: boolean) => [
      "nui 1",
      `const outer: boolean = ${outer}`,
      "const inner: boolean = true",
      "const gate: boolean = if (outer) { if (inner) { A#length > 0 } else { true } } else { true }",
      "line A = segment(start: (if (gate) { 0 } else { 1 }, 0), end: (10, 0))"
    ].join("\n");

    for (const outer of [false, true]) {
      const fixture = fixtureFromSource(sourceFor(outer), true);
      const options = optionsFor(fixture);
      const graph = fixture.compiled?.doc.typedDependencyGraph;
      const guardedEdge = graph?.edges.find((edge) =>
        edge.kind === "geometry-property" && edge.from.kind === "binding" && edge.activation
      );
      expect(guardedEdge?.activation?.guards).toHaveLength(2);
      expect(guardedEdge?.activation?.guards.map((guard) => guard.branch)).toEqual(["then", "then"]);
      expect(guardedEdge?.activation?.guards.every((guard) => guard.controllerExpression)).toBe(true);
      expect(isRustEligibleFixture(fixture)).toBe(true);

      const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
      const rustPayload = evaluateWithRustOptions(repoRoot, fixture.elements, options, parityExecutionOptions("rustFixtureParityBinaryPath"));
      expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
      for (const payload of [tsPayload, rustPayload]) {
        const result = evaluationPayloadToResult(payload);
        if (outer) {
          expect(result.errors).toEqual(expect.arrayContaining([
            expect.objectContaining({ code: "dependency-cycle" })
          ]));
        } else {
          expect(result.errors).not.toEqual(expect.arrayContaining([
            expect.objectContaining({ code: "dependency-cycle" })
          ]));
          expect(result.computedGeometry.size).toBeGreaterThan(0);
        }
      }
    }
  }, 30000);

  it("matches forward transformation argument scheduling in TypeScript and Rust", () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "line A = segment(start: (0, 0), end: (1, 0))",
      "move A (from: B#start, to: (10, 0))",
      "line B = segment(start: (5, 0), end: (6, 0))"
    ].join("\n"), true);
    const options = optionsFor(fixture);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = evaluateWithRustOptions(repoRoot, fixture.elements, options, parityExecutionOptions("rustFixtureParityBinaryPath"));
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
    const aId = fixture.elements.find((element) => element.name === "A")!.id;
    expect(evaluationPayloadToResult(tsPayload).computedGeometry.get(aId)).toBeDefined();
  }, 30000);

  it("keeps incompatible geometry-value construction in the occurrence-owned error channel", () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "const PointValue: point = coordinate(x: 1, y: 2)",
      "const LineValue: line = segment(start: (0, 0), end: (10, 0))"
    ].join("\n"));
    const program = fixture.compiled?.doc.geometryValueProgram;
    if (!program || program.length !== 2) throw new Error("expected two geometry value program entries");
    const options = {
      ...optionsFor(fixture),
      geometryValueProgram: [
        { ...program[0]!, declaredInterfaceType: "line" as const },
        { ...program[1]!, declaredInterfaceType: "point" as const }
      ]
    };
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = evaluateWithRustOptions(repoRoot, fixture.elements, options, parityExecutionOptions("rustFixtureParityBinaryPath"));

    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
    expect(tsPayload.errors).toEqual([]);
    expect(tsPayload.computedGeometryValues).toBeUndefined();
    expect(tsPayload.geometryValueErrors).toEqual([
      {
        occurrence: program[0]!.occurrence,
        message: "Geometry value construction is incompatible with its declared interface type."
      },
      {
        occurrence: program[1]!.occurrence,
        message: "Geometry value construction is incompatible with its declared interface type."
      }
    ]);
  }, 30000);

  it("matches direct pure arc values and radius diagnostics across TypeScript and Rust", () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "const Valid: path = arc(center: (0, 0), radius: 10, start: 0, end: 90, direction: @clockwise)",
      "const Invalid: path = arc(center: (0, 0), radius: -5, start: 0, end: 90, direction: @counterclockwise)"
    ].join("\n"));
    const program = fixture.compiled?.doc.geometryValueProgram;
    if (!program || program.length !== 2) throw new Error("expected valid and invalid pure arc program entries");
    const validEntry = program[0]!;
    const invalidEntry = program[1]!;
    const options = optionsFor(fixture);

    expect(isRustEligibleFixture(fixture)).toBe(true);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = evaluateWithRustOptions(repoRoot, fixture.elements, options, parityExecutionOptions("rustFixtureParityBinaryPath"));
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));

    const ts = evaluationPayloadToResult(tsPayload);
    const rust = evaluationPayloadToResult(rustPayload);
    const sameOccurrence = (
      left: typeof validEntry.occurrence,
      right: typeof validEntry.occurrence
    ) => left.sourceStatementId === right.sourceStatementId &&
      left.instancePath.length === right.instancePath.length &&
      left.instancePath.every((value, index) => value === right.instancePath[index]);
    const valueFor = (
      result: ReturnType<typeof evaluationPayloadToResult>,
      occurrence: typeof validEntry.occurrence
    ) => [...(result.computedGeometryValues?.values() ?? [])]
      .find((entry) => sameOccurrence(entry.occurrence, occurrence))?.value;

    for (const result of [ts, rust]) {
      expect(result.errors).toEqual([]);
      const validValue = valueFor(result, validEntry.occurrence);
      expect(validValue).toMatchObject({ kind: "arcLine", radius: 10, sweepAngleDeg: -270 });
      expect(validValue).not.toHaveProperty("elementId");
      expect(valueFor(result, invalidEntry.occurrence)).toBeUndefined();
      expect(result.geometryValueErrors).toEqual([{
        occurrence: invalidEntry.occurrence,
        message: "円弧の半径は0より大きい値で指定してください。"
      }]);
      expect(result.geometryValueErrors?.every((error) => !("elementId" in error))).toBe(true);
    }
  }, 30000);

  it("matches named transformCopy path values across TypeScript and Rust", () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "const Curve: path = bezier(start: (0, 0), end: (10, 0), startAngle: 90, startLength: 2, endAngle: -90, endLength: 2)",
      "transformCopy Copies_Transformed(startPoint: (0, 0), endPoint: (20, 10), scale: 2, angleDeg: 90, mirrorX: true, parts: [Transformed: Curve])",
      "const Arc: path = arc(center: (0, 0), radius: 10, start: 0, end: 90, direction: @counterclockwise)"
    ].join("\n"));
    const program = fixture.compiled?.doc.geometryValueProgram;
    if (!program || program.length !== 3) throw new Error("expected three pure path program entries");
    const options = optionsFor(fixture);

    expect(isRustEligibleFixture(fixture)).toBe(true);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = evaluateWithRustOptions(repoRoot, fixture.elements, options, parityExecutionOptions("rustFixtureParityBinaryPath"));
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));

    for (const result of [evaluationPayloadToResult(tsPayload), evaluationPayloadToResult(rustPayload)]) {
      expect(result.errors).toEqual([]);
      const values = [...(result.computedGeometryValues?.values() ?? [])].map((entry) => entry.value);
      expect(values).toHaveLength(3);
      expect(values[0]).toMatchObject({ kind: "bezierCurve", segments: [{ control1: expect.any(Object), control2: expect.any(Object) }] });
      expect(values[1]).toMatchObject({
        kind: "offsetLine",
        start: { x: 20, y: 10 },
        end: { x: 20, y: -10 },
        segments: [{ kind: "bezier", control1: { x: 16, y: 10 }, control2: { x: 16, y: -10 } }]
      });
      expect(values[2]).toMatchObject({ kind: "arcLine", radius: 10, sweepAngleDeg: 90 });
      expect(values.every((value) => !("elementId" in value) && !("name" in value) && !("baseLineIds" in value))).toBe(true);
      expect(values[1]).not.toHaveProperty("elementId");
      expect(result.geometryValueErrors).toEqual([]);
    }
  }, 30000);

  it("projects drawable and materialized geometry references to canonical identity-free values through Rust stdio", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "line Baseline = segment(start: (10, 10), end: (20, 10))",
      "arc Quarter = arc(center: (0, 0), radius: 10, start: 0, end: 90, direction: @counterclockwise)",
      "curve Bezier = bezier(start: (0, 10), end: (10, 10), startAngle: 90, startLength: 2, endAngle: -90, endLength: 2)",
      "line Outline = polyline(points: [(0, 0), (3, 4), (3, 0)], closed: false)",
      "line Shifted = offset(sources: [Quarter], distance: 2, side: @right, closed: false)",
      "line Connector = segment(start: (0, 10), end: (10, 10))",
      "line Joined = join(paths: [Quarter, Connector, Baseline], closed: false)",
      "const StrictLineAlias: line = Baseline",
      "const StrictLineAliasCopy: line = StrictLineAlias",
      "const PathAlias: path = Quarter",
      "const OptionalPathAlias: path? = Baseline",
      "const ArcAlias: path = Quarter",
      "const BezierAlias: path = Bezier",
      "const PolylineAlias: path = Outline",
      "const OffsetAlias: path = Shifted",
      "const JoinedAlias: path = Joined"
    ].join("\n"));
    const program = fixture.compiled?.doc.geometryValueProgram;
    if (!program) throw new Error("expected compiled geometry reference program");
    const referenceEntries = program.filter((entry) => entry.construction.kind === "reference");
    expect(referenceEntries).toHaveLength(9);

    const options = optionsFor(fixture);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = await rustStdio!.evaluate(fixture.elements, options);
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));

    const valueFor = (
      payload: typeof tsPayload,
      occurrence: (typeof referenceEntries)[number]["occurrence"]
    ) => {
      const result = evaluationPayloadToResult(payload);
      return [...(result.computedGeometryValues?.values() ?? [])]
        .find((entry) => entry.occurrence.sourceStatementId === occurrence.sourceStatementId &&
          entry.occurrence.instancePath.length === occurrence.instancePath.length &&
          entry.occurrence.instancePath.every((part, index) => part === occurrence.instancePath[index]))
        ?.value;
    };
    const expectKeys = (value: unknown, keys: string[]) => {
      if (value === null || typeof value !== "object" || Array.isArray(value)) {
        throw new Error("expected a structural geometry object");
      }
      expect(Object.keys(value).sort()).toEqual([...keys].sort());
      return value as Record<string, unknown>;
    };
    const expectCoordinate = (value: unknown) => {
      expectKeys(value, ["x", "y"]);
      const coordinate = value as { x: unknown; y: unknown };
      expect(typeof coordinate.x).toBe("number");
      expect(typeof coordinate.y).toBe("number");
    };
    const expectCanonicalShape = (value: unknown) => {
      if (value === null || typeof value !== "object" || Array.isArray(value)) {
        throw new Error("expected a geometry value object");
      }
      const geometry = value as Record<string, unknown>;
      switch (geometry.kind) {
        case "line": {
          expectKeys(value, ["kind", "start", "end", "length", "startAngleDeg", "endAngleDeg", "startTangentAngleDeg", "endTangentAngleDeg"]);
          expectCoordinate(geometry.start);
          expectCoordinate(geometry.end);
          break;
        }
        case "arcLine": {
          expectKeys(value, ["kind", "center", "start", "end", "radius", "startAngleDeg", "endAngleDeg", "startTangentAngleDeg", "endTangentAngleDeg", "sweepAngleDeg", "length"]);
          expectCoordinate(geometry.center);
          expectCoordinate(geometry.start);
          expectCoordinate(geometry.end);
          break;
        }
        case "bezierCurve": {
          expectKeys(value, ["kind", "segments", "length"]);
          expect(Array.isArray(geometry.segments)).toBe(true);
          for (const segment of geometry.segments as unknown[]) {
            const projected = expectKeys(segment, ["start", "control1", "control2", "end"]);
            for (const key of ["start", "control1", "control2", "end"]) expectCoordinate(projected[key]);
          }
          break;
        }
        case "polyline": {
          expectKeys(value, ["kind", "segments", "closed", "start", "end", "length", "startTangentAngleDeg", "endTangentAngleDeg"]);
          expect(Array.isArray(geometry.segments)).toBe(true);
          for (const segment of geometry.segments as unknown[]) {
            const projected = expectKeys(segment, ["start", "end", "length"]);
            expectCoordinate(projected.start);
            expectCoordinate(projected.end);
          }
          expectCoordinate(geometry.start);
          expectCoordinate(geometry.end);
          break;
        }
        case "offsetLine":
        case "joinedPath": {
          expectKeys(value, ["kind", "start", "end", "segments", "closed", "length", "startTangentAngleDeg", "endTangentAngleDeg"]);
          if (geometry.start !== null) expectCoordinate(geometry.start);
          if (geometry.end !== null) expectCoordinate(geometry.end);
          expect(Array.isArray(geometry.segments)).toBe(true);
          for (const segment of geometry.segments as unknown[]) {
            if (segment === null || typeof segment !== "object" || Array.isArray(segment)) {
              throw new Error("expected a path segment object");
            }
            const primitive = segment as Record<string, unknown>;
            if (primitive.kind === "line") {
              const projected = expectKeys(segment, ["kind", "start", "end", "length"]);
              expectCoordinate(projected.start);
              expectCoordinate(projected.end);
            } else if (primitive.kind === "bezier") {
              const projected = expectKeys(segment, ["kind", "start", "control1", "control2", "end", "length"]);
              for (const key of ["start", "control1", "control2", "end"]) expectCoordinate(projected[key]);
            } else if (primitive.kind === "arc") {
              const projected = expectKeys(segment, ["kind", "center", "start", "end", "radius", "startAngleDeg", "sweepAngleDeg", "length"]);
              for (const key of ["center", "start", "end"]) expectCoordinate(projected[key]);
            } else {
              throw new Error("unexpected path segment kind");
            }
          }
          break;
        }
        default:
          throw new Error(`unexpected geometry reference kind: ${String(geometry.kind)}`);
      }
    };

    const aliases = [tsPayload, rustPayload].map((payload) =>
      referenceEntries.map((entry) => valueFor(payload, entry.occurrence))
    );
    for (const values of aliases) {
      expect(values.every((value) => value !== undefined)).toBe(true);
      for (const value of values) expectCanonicalShape(value);

      expect(values[0]).toMatchObject({
        kind: "line", start: { x: 10, y: 10 }, end: { x: 20, y: 10 }, length: 10,
        startAngleDeg: 0, endAngleDeg: 180, startTangentAngleDeg: 0, endTangentAngleDeg: 180
      });
      expect(values[0]).not.toHaveProperty("startPointId");
      expect(values[0]).not.toHaveProperty("endPointId");
      expect(values[1]).toMatchObject({ kind: "line", start: { x: 10, y: 10 }, end: { x: 20, y: 10 }, length: 10 });
      expect(values[1]).not.toHaveProperty("startPointId");
      expect(values[1]).not.toHaveProperty("endPointId");
      expect(values[2]).toMatchObject({
        kind: "arcLine", radius: 10, start: { x: 10, y: 0 },
        end: { x: expect.closeTo(0, 10), y: 10 }, sweepAngleDeg: 90,
        startAngleDeg: 0, endAngleDeg: 90, startTangentAngleDeg: 90, endTangentAngleDeg: 0
      });
      expect(values[3]).toMatchObject({ kind: "line", start: { x: 10, y: 10 }, end: { x: 20, y: 10 }, length: 10 });
      expect(values[3]).not.toHaveProperty("startPointId");
      expect(values[3]).not.toHaveProperty("endPointId");
      expect(values[4]).toMatchObject({ kind: "arcLine", radius: 10, sweepAngleDeg: 90, length: Math.PI * 5 });
      expect(values[5]).toMatchObject({
        kind: "bezierCurve",
        segments: [{ start: { x: 0, y: 10 }, control1: { x: expect.closeTo(0, 10), y: 12 }, control2: { x: 10, y: 12 }, end: { x: 10, y: 10 } }]
      });
      expect((values[5] as { length: number }).length).toBeGreaterThan(0);
      expect(values[6]).toMatchObject({
        kind: "polyline", closed: false, start: { x: 0, y: 0 }, end: { x: 3, y: 0 }, length: 9,
        segments: [{ start: { x: 0, y: 0 }, end: { x: 3, y: 4 }, length: 5 }, { start: { x: 3, y: 4 }, end: { x: 3, y: 0 }, length: 4 }],
        startTangentAngleDeg: expect.any(Number), endTangentAngleDeg: expect.any(Number)
      });
      expect(values[7]).toMatchObject({
        // Right of this CCW radius10 arc is outward by2: radius12.
        kind: "offsetLine", closed: false, start: { x: 12, y: 0 }, end: { x: expect.closeTo(0, 10), y: 12 },
        segments: [{ kind: "arc", radius: 12, startAngleDeg: 0, sweepAngleDeg: 90 }],
        startTangentAngleDeg: expect.any(Number), endTangentAngleDeg: expect.any(Number)
      });
      expect((values[7] as { length: number }).length).toBeGreaterThan(0);
      expect(values[8]).toMatchObject({
        kind: "joinedPath", closed: false, start: { x: 10, y: 0 }, end: { x: 20, y: 10 },
        segments: [
          { kind: "arc", radius: 10, sweepAngleDeg: 90 },
          { kind: "line", start: { x: 0, y: 10 }, end: { x: 10, y: 10 }, length: 10 },
          { kind: "line", start: { x: 10, y: 10 }, end: { x: 20, y: 10 }, length: 10 }
        ],
        startTangentAngleDeg: expect.any(Number), endTangentAngleDeg: expect.any(Number)
      });
      expect((values[8] as { length: number }).length).toBeGreaterThan(0);
    }
  }, 30000);

  it("matches invalid shared transformCopy scale across TypeScript and Rust", () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "line First = segment(start: (0, 0), end: (10, 0))",
      "line Second = segment(start: (20, 0), end: (30, 0))",
      "transformCopy BadScale(startPoint: (0, 0), scale: 0, parts: [first: First, second: Second])"
    ].join("\n"));
    const entries = fixture.compiled?.doc.geometryValueProgram?.filter(entry => entry.construction.kind === "transformCopy") ?? [];
    expect(entries).toHaveLength(2);
    const options = optionsFor(fixture);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = evaluateWithRustOptions(repoRoot, fixture.elements, options, parityExecutionOptions("rustFixtureParityBinaryPath"));
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));

    for (const payload of [tsPayload, rustPayload]) {
      const result = evaluationPayloadToResult(payload);
      expect(result.computedGeometryValues?.size ?? 0).toBe(0);
      expect(result.geometryValueErrors).toEqual(entries.map(entry => ({
        occurrence: entry.occurrence,
        message: "transformCopy geometry value construction scale must be a finite positive number."
      })));
      for (const element of fixture.elements.filter(element => ["first", "second"].includes(element.name))) {
        expect(result.computedGeometry.has(element.id)).toBe(false);
      }
    }
  }, 30000);

  it("matches pure polar point and strict-line values across TypeScript and Rust", () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "point Base = coordinate(x: 10, y: 20)",
      "const P: point = polar(from: Base, angle: 90, distance: 20)",
      "const DefaultP: point = polar(from: Base)",
      "const L: line = polar(start: P, angle: 30, length: 100)",
      "const DefaultL: line = polar(start: P)",
      "const Path: path = L",
      "const Px: number = P#x",
      "const Ly: number = L#end#y"
    ].join("\n"), true);
    const program = fixture.compiled?.doc.geometryValueProgram;
    if (!program || program.length !== 5) throw new Error("expected five pure polar geometry value program entries, including the Path alias");
    const options = optionsFor(fixture);

    expect(isRustEligibleFixture(fixture)).toBe(true);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = evaluateWithRustOptions(repoRoot, fixture.elements, options, parityExecutionOptions("rustFixtureParityBinaryPath"));
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));

    for (const result of [evaluationPayloadToResult(tsPayload), evaluationPayloadToResult(rustPayload)]) {
      expect(result.errors).toEqual([]);
      const values = [...(result.computedGeometryValues?.values() ?? [])];
      expect(values).toHaveLength(5);
      expect(values[0]?.value).toMatchObject({ kind: "point", x: expect.closeTo(10, 10), y: 40 });
      expect(values[1]?.value).toEqual({ kind: "point", x: 10, y: 20 });
      expect(values[2]?.value).toMatchObject({ kind: "line", start: { x: expect.closeTo(10, 10), y: 40 }, length: expect.closeTo(100, 10) });
      expect(values[3]?.value).toMatchObject({ kind: "line", start: { x: expect.closeTo(10, 10), y: 40 }, end: { x: expect.closeTo(110, 10), y: 40 }, length: expect.closeTo(100, 10) });
      expect(values[4]?.value).toMatchObject({ kind: "line", start: { x: expect.closeTo(10, 10), y: 40 }, end: { x: expect.closeTo(10 + Math.cos(Math.PI / 6) * 100, 10), y: 90 }, length: expect.closeTo(100, 10) });
      expect(values.every((entry) => !("elementId" in entry.value) && !("name" in entry.value))).toBe(true);
    }
  }, 30000);

  it("matches pure commonTangent solutions and pure arc inputs across TypeScript and Rust", () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "point C1 = coordinate(x: 0, y: 0)",
      "point C2 = coordinate(x: 60, y: 0)",
      "arc A = arc(center: C1, radius: 20, start: 40, end: 80)",
      "arc B = arc(center: C2, radius: 10, start: 210, end: 250)",
      "const ExternalLeft: line = commonTangent(first: A, second: B, kind: @external, side: @left)",
      "const ExternalRight: line = commonTangent(first: A, second: B, kind: @external, side: @right)",
      "const InternalLeft: line = commonTangent(first: A, second: B, kind: @internal, side: @left)",
      "const InternalRight: line = commonTangent(first: A, second: B, kind: @internal, side: @right)",
      "const PureFirst: path = arc(center: (0, 0), radius: 20, start: 0, end: 90, direction: @counterclockwise)",
      "const PureSecond: path = through(point1: (70, 0), point2: (60, 10), point3: (50, 0), start: 0, end: 90)",
      "const PureInputs: line = commonTangent(first: PureFirst, second: PureSecond, kind: @external, side: @left)"
    ].join("\n"));
    const program = fixture.compiled?.doc.geometryValueProgram;
    if (!program || program.length !== 7) throw new Error("expected seven pure commonTangent program entries");
    const options = optionsFor(fixture);

    expect(isRustEligibleFixture(fixture)).toBe(true);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = evaluateWithRustOptions(repoRoot, fixture.elements, options, parityExecutionOptions("rustFixtureParityBinaryPath"));
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));

    for (const result of [evaluationPayloadToResult(tsPayload), evaluationPayloadToResult(rustPayload)]) {
      expect(result.errors).toEqual([]);
      expect(result.geometryValueErrors).toEqual([]);
      const values = [...(result.computedGeometryValues?.values() ?? [])];
      expect(values).toHaveLength(7);
      expect(values.filter((entry) => entry.value.kind === "line")).toHaveLength(5);
      expect(values.filter((entry) => entry.value.kind === "line").every((entry) => {
        const value = entry.value;
        return value.kind === "line" && !(
          "elementId" in value || "name" in value
        );
      })).toBe(true);
      expect(values.at(-1)?.value).toMatchObject({ kind: "line", length: expect.any(Number) });
    }
  }, 30000);

  it("matches pure Bezier feature points from pure and drawable sources", () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "const Curve: path = bezier(start: (0, 0), end: (10, 0), startAngle: 90, startLength: 10, endAngle: -90, endLength: 10)",
      "const PureExtreme: point = bezierExtremePoint(source: Curve, segmentIndex: 0, direction: 450)",
      "const PureBulge: point = bezierBulgePoint(source: Curve)",
      "curve Drawable = bezier(start: (0, 0), end: (10, 0), startAngle: 90, startLength: 10, endAngle: -90, endLength: 10)",
      "const DrawableExtreme: point = bezierExtremePoint(source: Drawable, direction: 90)",
      "const DrawableBulge: point = bezierBulgePoint(source: Drawable)"
    ].join("\n"));
    const program = fixture.compiled?.doc.geometryValueProgram;
    if (!program || program.length !== 5) throw new Error("expected five pure Bezier feature-point program entries");
    const options = optionsFor(fixture);

    expect(isRustEligibleFixture(fixture)).toBe(true);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = evaluateWithRustOptions(repoRoot, fixture.elements, options, parityExecutionOptions("rustFixtureParityBinaryPath"));
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));

    for (const result of [evaluationPayloadToResult(tsPayload), evaluationPayloadToResult(rustPayload)]) {
      expect(result.errors).toEqual([]);
      expect(result.geometryValueErrors).toEqual([]);
      const values = [...(result.computedGeometryValues?.values() ?? [])];
      expect(values).toHaveLength(5);
      for (const entry of values.filter((candidate) => candidate.value.kind === "point")) {
        expect(entry.value).toMatchObject({
          kind: "point",
          x: expect.closeTo(5, 10),
          y: expect.closeTo(7.5, 10)
        });
        expect(entry.value).not.toHaveProperty("elementId");
        expect(entry.value).not.toHaveProperty("name");
      }
    }
  }, 30000);

  it("matches pure tangentOffset angle and curve-side values across TypeScript and Rust", () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "const Line: path = segment(start: (0, 0), end: (10, 0))",
      "const Base: point = coordinate(x: 0, y: 0)",
      "const Explicit: point = tangentOffset(line: Line, base: Base, angle: 90, distance: 2)",
      "const Default: point = tangentOffset(line: Line, base: Base, distance: 2)",
      "const Curve: path = bezier(start: (0, 0), end: (10, 0), startAngle: 90, startLength: 10, endAngle: -90, endLength: 10)",
      "const Convex: point = tangentOffset(line: Curve, base: (5, 7.5), curveSide: @convex, distance: 1)",
      "const Concave: point = tangentOffset(line: Curve, base: (5, 7.5), curveSide: @concave, distance: 1)",
      "line Use = segment(start: Explicit, end: Concave)"
    ].join("\n"));
    const program = fixture.compiled?.doc.geometryValueProgram;
    if (!program || program.length !== 7) throw new Error("expected seven pure tangentOffset program entries");
    const options = optionsFor(fixture);

    expect(isRustEligibleFixture(fixture)).toBe(true);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = evaluateWithRustOptions(repoRoot, fixture.elements, options, parityExecutionOptions("rustFixtureParityBinaryPath"));
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));

    for (const result of [evaluationPayloadToResult(tsPayload), evaluationPayloadToResult(rustPayload)]) {
      expect(result.errors).toEqual([]);
      expect(result.geometryValueErrors).toEqual([]);
      const values = [...(result.computedGeometryValues?.values() ?? [])];
      expect(values).toHaveLength(7);
      expect(values[2]?.value).toMatchObject({ kind: "point", x: expect.closeTo(0, 10), y: expect.closeTo(2, 10) });
      expect(values[3]?.value).toMatchObject({ kind: "point", x: expect.closeTo(2, 10), y: expect.closeTo(0, 10) });
      expect(values[5]?.value).toMatchObject({ kind: "point", x: expect.closeTo(5, 10), y: expect.closeTo(8.5, 10) });
      expect(values[6]?.value).toMatchObject({ kind: "point", x: expect.closeTo(5, 10), y: expect.closeTo(6.5, 10) });
      expect(values.every(({ value }) => !("elementId" in value) && !("name" in value))).toBe(true);
    }
  }, 30000);

  it("matches pure between and onLine division points across TypeScript and Rust", () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "const A: point = coordinate(x: 0, y: 0)",
      "const B: point = coordinate(x: 100, y: 0)",
      "const BetweenRatio: point = between(start: A, end: B, ratio: 0.5)",
      "const BetweenDistance: point = between(start: A, end: B, distance: 25)",
      "const L: line = segment(start: A, end: B)",
      "const OnLineRatio: point = onLine(from: L#start, ratio: 0.5)",
      "const OnLineDistance: point = onLine(from: L#end, distance: 25)",
      "line Use = segment(start: BetweenRatio, end: OnLineDistance)"
    ].join("\n"), true);
    const program = fixture.compiled?.doc.geometryValueProgram;
    if (!program) throw new Error("expected pure division geometry value program entries");
    const entryFor = (sourceStatementIndex: number) => program.find((entry) => entry.sourceStatementIndex === sourceStatementIndex);
    const betweenRatio = entryFor(3);
    const betweenDistance = entryFor(4);
    const line = entryFor(5);
    const onLineRatio = entryFor(6);
    const onLineDistance = entryFor(7);
    if (!betweenRatio || !betweenDistance || !line || !onLineRatio || !onLineDistance) {
      throw new Error("expected all pure division geometry value entries");
    }
    const options = optionsFor(fixture);

    expect(isRustEligibleFixture(fixture)).toBe(true);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = evaluateWithRustOptions(repoRoot, fixture.elements, options, parityExecutionOptions("rustFixtureParityBinaryPath"));
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));

    const valueFor = (
      result: ReturnType<typeof evaluationPayloadToResult>,
      occurrence: typeof betweenRatio.occurrence
    ) => [...(result.computedGeometryValues?.values() ?? [])]
      .find((entry) => entry.occurrence.sourceStatementId === occurrence.sourceStatementId &&
        entry.occurrence.instancePath.join("\0") === occurrence.instancePath.join("\0"))?.value;

    for (const result of [evaluationPayloadToResult(tsPayload), evaluationPayloadToResult(rustPayload)]) {
      expect(result.errors).toEqual([]);
      expect(result.geometryValueErrors).toEqual([]);
      expect(valueFor(result, betweenRatio.occurrence)).toEqual({ kind: "point", x: 50, y: 0 });
      expect(valueFor(result, betweenDistance.occurrence)).toEqual({ kind: "point", x: 25, y: 0 });
      expect(valueFor(result, line.occurrence)).toMatchObject({ kind: "line", start: { x: 0, y: 0 }, end: { x: 100, y: 0 }, length: 100 });
      expect(valueFor(result, onLineRatio.occurrence)).toEqual({ kind: "point", x: 50, y: 0 });
      expect(valueFor(result, onLineDistance.occurrence)).toEqual({ kind: "point", x: 75, y: 0 });
      expect([...result.computedGeometryValues!.values()].every(({ value }) => !("elementId" in value) && !("name" in value))).toBe(true);
      expect([...result.computedGeometry.values()][0]).toMatchObject({ kind: "line", start: { x: 50, y: 0 }, end: { x: 75, y: 0 } });
    }
  }, 30000);

  it("preserves explicitly selected snapshots for pure onLine values across persistent Rust stdio", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "line L = segment(start: (0, 0), end: (10, 0))",
      "const L_base: line = L",
      "move L(from: (0, 0), to: (0, 20))",
      "const L_shifted: line = L",
      "move L(from: (0, 20), to: (0, 50))",
      "const L_finish: line = L",
      "const BaseStart: point = onLine(from: L_base#start, ratio: 0)",
      "const ShiftedStart: point = onLine(from: L_shifted#start, ratio: 0)",
      "const FinalStart: point = onLine(from: L#start, ratio: 0)",
      "const ShiftedEnd: point = onLine(from: L_shifted#end, distance: 2)",
      "const Alias: path = L_shifted",
      "const AliasStart: point = onLine(from: Alias#start, ratio: 0)",
      "module M(source: path) {",
      "  const LocalStart: point = onLine(from: source#start, ratio: 0)",
      "  const LocalEnd: point = onLine(from: source#end, distance: 2)",
      "}",
      "instance Base = M(source: L_base)",
      "instance Shifted = M(source: L_shifted)",
      "instance Final = M(source: L)",
      "line Use = segment(start: ShiftedStart, end: ShiftedEnd)"
    ].join("\n"), true);
    const options = optionsFor(fixture);
    const program = options.geometryValueProgram ?? [];
    const analysis = fixture.compiled?.doc.moduleSemanticAnalysis;
    const rootValue = (name: string) => analysis?.geometryValues.find((value) =>
      value.ownerModuleDefinitionStatementId === null && value.name === name
    );
    const rootOccurrences = new Map(["BaseStart", "ShiftedStart", "FinalStart", "ShiftedEnd", "AliasStart"].map((name) => {
      const value = rootValue(name);
      if (!value) throw new Error(`missing root onLine geometry value ${name}`);
      const entry = program.find((candidate) => candidate.sourceStatementId === value.statementId);
      if (!entry) throw new Error(`missing geometry-value program entry for ${name}`);
      return [name, entry.occurrence] as const;
    }));
    const moduleDefinition = analysis?.definitions.find((definition) => definition.name === "M");
    const localStart = moduleDefinition?.localGeometryValues.find((value) => value.name === "LocalStart");
    const localEnd = moduleDefinition?.localGeometryValues.find((value) => value.name === "LocalEnd");
    if (!localStart || !localEnd) throw new Error("missing Module-local onLine geometry values");
    const localStartEntries = program.filter((entry) => entry.sourceStatementId === localStart.statementId);
    const localEndEntries = program.filter((entry) => entry.sourceStatementId === localEnd.statementId);
    expect(localStartEntries).toHaveLength(3);
    expect(localEndEntries).toHaveLength(3);

    expect(fixture.compiled?.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = await rustStdio!.evaluate(fixture.elements, options);
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
    const valueFor = (
      result: ReturnType<typeof evaluationPayloadToResult>,
      occurrence: (typeof program)[number]["occurrence"]
    ) => [...(result.computedGeometryValues?.values() ?? [])].find((entry) =>
      entry.occurrence.sourceStatementId === occurrence.sourceStatementId &&
      entry.occurrence.instancePath.length === occurrence.instancePath.length &&
      entry.occurrence.instancePath.every((part, index) => part === occurrence.instancePath[index]) &&
      entry.occurrence.mappedMemberIndex === occurrence.mappedMemberIndex
    )?.value;
    const valuesForSource = (result: ReturnType<typeof evaluationPayloadToResult>, statementId: string) =>
      [...(result.computedGeometryValues?.values() ?? [])]
        .filter((entry) => entry.occurrence.sourceStatementId === statementId)
        .map((entry) => entry.value);
    const ts = evaluationPayloadToResult(tsPayload);
    const rust = evaluationPayloadToResult(rustPayload);
    for (const result of [ts, rust]) {
      expect(result.errors).toEqual([]);
      expect(result.geometryValueErrors ?? []).toEqual([]);
      expect(valueFor(result, rootOccurrences.get("BaseStart")!)).toEqual({ kind: "point", x: 0, y: 0 });
      expect(valueFor(result, rootOccurrences.get("ShiftedStart")!)).toEqual({ kind: "point", x: 0, y: 20 });
      expect(valueFor(result, rootOccurrences.get("FinalStart")!)).toEqual({ kind: "point", x: 0, y: 50 });
      expect(valueFor(result, rootOccurrences.get("ShiftedEnd")!)).toEqual({ kind: "point", x: 8, y: 20 });
      expect(valueFor(result, rootOccurrences.get("AliasStart")!)).toEqual({ kind: "point", x: 0, y: 20 });
      expect(valuesForSource(result, localStart.statementId)).toEqual(expect.arrayContaining([
        { kind: "point", x: 0, y: 0 },
        { kind: "point", x: 0, y: 20 },
        { kind: "point", x: 0, y: 50 }
      ]));
      expect(valuesForSource(result, localEnd.statementId)).toEqual(expect.arrayContaining([
        { kind: "point", x: 8, y: 0 },
        { kind: "point", x: 8, y: 20 },
        { kind: "point", x: 8, y: 50 }
      ]));
    }
  }, 30000);

  it("matches physical concrete-arc onLine traversal for drawable and pure values across TypeScript and Rust", () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "arc Arc = arc(center: (0, 0), radius: 10, start: 0, end: 90, direction: @counterclockwise)",
      "point DrawableStart = onLine(from: Arc#start, ratio: 0)",
      "point DrawableEnd = onLine(from: Arc#start, ratio: 1)",
      "point DrawableReverseEnd = onLine(from: Arc#end, ratio: 1)",
      "point DrawableMid = onLine(from: Arc#start, ratio: 0.5)",
      "const PureArc: path = arc(center: (0, 0), radius: 10, start: 0, end: 90, direction: @counterclockwise)",
      "const PureArcTangent: point = tangentOffset(line: PureArc, base: PureArc#start, angle: 0, distance: 10)",
      "const PureStart: point = onLine(from: PureArc#start, ratio: 0)",
      "const PureEnd: point = onLine(from: PureArc#start, ratio: 1)",
      "const PureReverseEnd: point = onLine(from: PureArc#end, ratio: 1)",
      "const PureMid: point = onLine(from: PureArc#start, ratio: 0.5)",
      "arc Clockwise = arc(center: (0, 0), radius: 7, start: 25, end: 255, direction: @clockwise)",
      "point DrawableClockwiseMid = onLine(from: Clockwise#start, ratio: 0.5)",
      "const PureClockwise: path = arc(center: (0, 0), radius: 7, start: 25, end: 255, direction: @clockwise)",
      "const PureClockwiseMid: point = onLine(from: PureClockwise#start, ratio: 0.5)",
      "line PureStarts = segment(start: PureStart, end: PureEnd)",
      "line PureEndpoints = segment(start: PureEnd, end: PureReverseEnd)",
      "line PureMids = segment(start: PureMid, end: PureClockwiseMid)",
      "line PureTangentUse = segment(start: (0, 0), end: PureArcTangent)",
      "line Before = segment(start: (0, 0), end: (10, 0))",
      "line After = segment(start: (0, 10), end: (0, 30))",
      "line Joined = join(paths: [Before, Arc, After], closed: false)",
      "point JoinedPastArc = onLine(from: Joined#start, distance: Arc#length + 15)",
      "point JoinedInsideArc = onLine(from: Joined#start, distance: 10 + Arc#length * 0.4)"
    ].join("\n"), true);
    const options = optionsFor(fixture);

    expect(fixture.compiled?.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = evaluateWithRustOptions(repoRoot, fixture.elements, options, parityExecutionOptions("rustFixtureParityBinaryPath"));
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));

    const elementNamed = (name: string) => {
      const element = fixture.elements.find((candidate) => candidate.name === name);
      if (!element) throw new Error(`expected ${name} element`);
      return element;
    };
    const results = [evaluationPayloadToResult(tsPayload), evaluationPayloadToResult(rustPayload)];
    for (const result of results) {
      expect(result.errors).toEqual([]);
      expect(result.geometryValueErrors).toEqual([]);
      const pointFor = (name: string) => result.computedGeometry.get(elementNamed(name).id);
      expect(pointFor("DrawableStart")).toMatchObject({ kind: "point", x: 10, y: 0 });
      expect(pointFor("DrawableEnd")).toMatchObject({ kind: "point", x: expect.closeTo(0, 10), y: expect.closeTo(10, 10) });
      expect(pointFor("DrawableReverseEnd")).toMatchObject({ kind: "point", x: 10, y: 0 });
      expect(pointFor("DrawableMid")).toMatchObject({
        kind: "point",
        x: expect.closeTo(10 / Math.sqrt(2), 10),
        y: expect.closeTo(10 / Math.sqrt(2), 10)
      });
      const clockwiseMid = { x: 7 * Math.cos(-40 * Math.PI / 180), y: 7 * Math.sin(-40 * Math.PI / 180) };
      expect(pointFor("DrawableClockwiseMid")).toMatchObject({
        kind: "point",
        x: expect.closeTo(clockwiseMid.x, 10),
        y: expect.closeTo(clockwiseMid.y, 10)
      });
      expect(pointFor("PureEndpoints")).toMatchObject({
        kind: "line",
        start: { x: expect.closeTo(0, 10), y: expect.closeTo(10, 10) },
        end: { x: 10, y: 0 }
      });
      expect(pointFor("PureStarts")).toMatchObject({
        kind: "line",
        start: { x: 10, y: 0 },
        end: { x: expect.closeTo(0, 10), y: expect.closeTo(10, 10) }
      });
      expect(pointFor("PureMids")).toMatchObject({
        kind: "line",
        start: { x: expect.closeTo(10 / Math.sqrt(2), 10), y: expect.closeTo(10 / Math.sqrt(2), 10) },
        end: { x: expect.closeTo(clockwiseMid.x, 10), y: expect.closeTo(clockwiseMid.y, 10) }
      });
      expect(pointFor("PureTangentUse")).toMatchObject({
        kind: "line",
        end: { x: 10, y: 10 }
      });
      expect(pointFor("JoinedPastArc")).toMatchObject({ kind: "point", x: expect.closeTo(0, 10), y: 15 });
      expect(pointFor("JoinedInsideArc")).toMatchObject({
        kind: "point",
        x: expect.closeTo(10 * Math.cos(36 * Math.PI / 180), 10),
        y: expect.closeTo(10 * Math.sin(36 * Math.PI / 180), 10)
      });
    }
  }, 30000);

  it("matches pure intersection points, extensions, and path inputs across TypeScript and Rust", () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "line Horizontal = segment(start: (0, 0), end: (100, 0))",
      "line Vertical = segment(start: (50, -50), end: (50, 50))",
      "const Default: point = intersection(line1: Horizontal, line2: Vertical)",
      "const Explicit: point = intersection(line1: Horizontal, line2: Vertical, index: 0, extensions: false)",
      "const Path: path = polyline(points: [(0, 0), (100, 0)], closed: false)",
      "const FromPath: point = intersection(line1: Path, line2: Vertical)",
      "line Far = segment(start: (150, -50), end: (150, 50))",
      "const NoIntersection: point = intersection(line1: Horizontal, line2: Far)",
      "const Extended: point = intersection(line1: Horizontal, line2: Far, extensions: true)",
      "line Use = segment(start: Default, end: FromPath)"
    ].join("\n"));
    const program = fixture.compiled?.doc.geometryValueProgram;
    if (!program) throw new Error("expected pure intersection geometry value program entries");
    const entryFor = (sourceStatementIndex: number) => program.find((entry) => entry.sourceStatementIndex === sourceStatementIndex);
    const defaultEntry = entryFor(3);
    const explicitEntry = entryFor(4);
    const pathEntry = entryFor(5);
    const fromPathEntry = entryFor(6);
    const noIntersectionEntry = entryFor(8);
    const extendedEntry = entryFor(9);
    if (!defaultEntry || !explicitEntry || !pathEntry || !fromPathEntry || !noIntersectionEntry || !extendedEntry) {
      throw new Error("expected all pure intersection entries");
    }
    const options = optionsFor(fixture);

    expect(isRustEligibleFixture(fixture)).toBe(true);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = evaluateWithRustOptions(repoRoot, fixture.elements, options, parityExecutionOptions("rustFixtureParityBinaryPath"));
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));

    const valueFor = (
      result: ReturnType<typeof evaluationPayloadToResult>,
      occurrence: typeof defaultEntry.occurrence
    ) => [...(result.computedGeometryValues?.values() ?? [])]
      .find((entry) => entry.occurrence.sourceStatementId === occurrence.sourceStatementId &&
        entry.occurrence.instancePath.join("\0") === occurrence.instancePath.join("\0"))?.value;

    for (const result of [evaluationPayloadToResult(tsPayload), evaluationPayloadToResult(rustPayload)]) {
      expect(result.errors).toEqual([]);
      expect(valueFor(result, defaultEntry.occurrence)).toEqual({ kind: "point", x: 50, y: 0 });
      expect(valueFor(result, explicitEntry.occurrence)).toEqual({ kind: "point", x: 50, y: 0 });
      expect(valueFor(result, pathEntry.occurrence)).toMatchObject({ kind: "polyline", closed: false });
      expect(valueFor(result, fromPathEntry.occurrence)).toEqual({ kind: "point", x: 50, y: 0 });
      expect(valueFor(result, extendedEntry.occurrence)).toEqual({ kind: "point", x: 150, y: 0 });
      expect(result.geometryValueErrors).toEqual([{
        occurrence: noIntersectionEntry.occurrence,
        message: "intersection geometry value could not find an intersection between the referenced geometry inputs. Check line1, line2, or extensions."
      }]);
      expect([...result.computedGeometryValues!.values()].every(({ value }) => !("elementId" in value) && !("name" in value))).toBe(true);
    }
  }, 30000);

  it("matches deterministic nonzero pure intersection indexes across TypeScript and Rust", () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "line Horizontal = segment(start: (-20, 0), end: (20, 0))",
      "const Circle: path = arc(center: (0, 0), radius: 10, start: 0, end: 360, direction: @counterclockwise)",
      "const First: point = intersection(line1: Horizontal, line2: Circle, index: 0, extensions: false)",
      "const Second: point = intersection(line1: Horizontal, line2: Circle, index: 1, extensions: false)",
      "line Use = segment(start: First, end: Second)"
    ].join("\n"));
    const program = fixture.compiled?.doc.geometryValueProgram;
    if (!program) throw new Error("expected pure intersection geometry value program entries");
    const firstEntry = program.find((entry) => entry.sourceStatementIndex === 3);
    const secondEntry = program.find((entry) => entry.sourceStatementIndex === 4);
    if (!firstEntry || !secondEntry) throw new Error("expected both indexed pure intersection entries");
    const options = optionsFor(fixture);

    expect(isRustEligibleFixture(fixture)).toBe(true);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = evaluateWithRustOptions(repoRoot, fixture.elements, options, parityExecutionOptions("rustFixtureParityBinaryPath"));
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));

    const valueFor = (
      result: ReturnType<typeof evaluationPayloadToResult>,
      occurrence: typeof firstEntry.occurrence
    ) => [...(result.computedGeometryValues?.values() ?? [])]
      .find((entry) => entry.occurrence.sourceStatementId === occurrence.sourceStatementId &&
        entry.occurrence.instancePath.join("\0") === occurrence.instancePath.join("\0"))?.value;

    for (const payload of [tsPayload, rustPayload]) {
      const result = evaluationPayloadToResult(payload);
      expect(result.errors).toEqual([]);
      expect(result.geometryValueErrors).toEqual([]);
      expect(valueFor(result, firstEntry.occurrence)).toEqual({ kind: "point", x: -10, y: 0 });
      expect(valueFor(result, secondEntry.occurrence)).toEqual({ kind: "point", x: 10, y: 0 });
      expect([...result.computedGeometryValues!.values()].every(({ value }) => !("elementId" in value) && !("name" in value))).toBe(true);
    }
  }, 30000);

  it("matches same-source alias rejection and unavailable intersection inputs across TypeScript and Rust", () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "line Source = segment(start: (0, 0), end: (100, 0))",
      "const First: path = Source",
      "const Second: line = Source",
      "const Same: point = intersection(line1: First, line2: Second)",
      "line Vertical = segment(start: (5, -10), end: (5, 10))",
      "const Invalid: path = polyline(points: [(0, 0), (10 / 0, 0)], closed: false)",
      "const Failed: point = intersection(line1: Invalid, line2: Vertical)"
    ].join("\n"));
    const program = fixture.compiled?.doc.geometryValueProgram;
    if (!program) throw new Error("expected pure intersection geometry value program entries");
    const firstEntry = program.find((entry) => entry.sourceStatementIndex === 2);
    const secondEntry = program.find((entry) => entry.sourceStatementIndex === 3);
    const sameEntry = program.find((entry) => entry.sourceStatementIndex === 4);
    const invalidEntry = program.find((entry) => entry.sourceStatementIndex === 6);
    const failedEntry = program.find((entry) => entry.sourceStatementIndex === 7);
    if (!firstEntry || !secondEntry || !sameEntry || !invalidEntry || !failedEntry) {
      throw new Error("expected both alias and unavailable intersection entries");
    }
    const options = optionsFor(fixture);

    expect(isRustEligibleFixture(fixture)).toBe(true);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = evaluateWithRustOptions(repoRoot, fixture.elements, options, parityExecutionOptions("rustFixtureParityBinaryPath"));
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
    const valueEntryFor = (
      result: ReturnType<typeof evaluationPayloadToResult>,
      occurrence: typeof firstEntry.occurrence
    ) => [...(result.computedGeometryValues?.values() ?? [])].find((entry) =>
      entry.occurrence.sourceStatementId === occurrence.sourceStatementId &&
      entry.occurrence.instancePath.length === occurrence.instancePath.length &&
      entry.occurrence.instancePath.every((part, index) => part === occurrence.instancePath[index])
    );
    for (const payload of [tsPayload, rustPayload]) {
      const result = evaluationPayloadToResult(payload);
      expect(result.errors).toEqual([]);
      const firstValue = valueEntryFor(result, firstEntry.occurrence);
      const secondValue = valueEntryFor(result, secondEntry.occurrence);
      expect(firstValue).toBeDefined();
      expect(secondValue).toBeDefined();
      expect(firstValue?.value).toMatchObject({
        kind: "line",
        start: { x: 0, y: 0 },
        end: { x: 100, y: 0 }
      });
      expect(secondValue?.value).toMatchObject({
        kind: "line",
        start: { x: 0, y: 0 },
        end: { x: 100, y: 0 }
      });
      const aliasValues = [firstValue, secondValue];
      expect(aliasValues.map((entry) => entry?.occurrence.sourceStatementId)).toEqual([
        firstEntry.occurrence.sourceStatementId,
        secondEntry.occurrence.sourceStatementId
      ]);
      expect([...result.computedGeometryValues!.values()]).toHaveLength(2);
      expect(aliasValues.every((entry) =>
        entry !== undefined && !("elementId" in entry.value) && !("name" in entry.value)
      )).toBe(true);
      expect(result.geometryValueErrors).toEqual([
        {
          occurrence: sameEntry.occurrence,
          message: "intersection geometry value cannot intersect the same source geometry twice."
        },
        {
          occurrence: invalidEntry.occurrence,
          message: "Polyline geometry value construction inputs are unavailable or invalid."
        },
        {
          occurrence: failedEntry.occurrence,
          message: "intersection geometry value inputs are unavailable or invalid."
        }
      ]);
      expect(result.geometryValueErrors?.every((error) => !("elementId" in error))).toBe(true);
    }
  }, 30000);

  it("matches pure intersection source, index, and cardinality diagnostics across TypeScript and Rust", () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "line Horizontal = segment(start: (0, 0), end: (100, 0))",
      "line Vertical = segment(start: (50, -50), end: (50, 50))",
      "const Same: point = intersection(line1: Horizontal, line2: Horizontal)",
      "const Negative: point = intersection(line1: Horizontal, line2: Vertical, index: -1)",
      "const Fractional: point = intersection(line1: Horizontal, line2: Vertical, index: 0.5)",
      "const OutOfRange: point = intersection(line1: Horizontal, line2: Vertical, index: 1)"
    ].join("\n"));
    const program = fixture.compiled?.doc.geometryValueProgram;
    if (!program) throw new Error("expected pure intersection geometry value program entries");
    const entryFor = (sourceStatementIndex: number) => program.find((entry) => entry.sourceStatementIndex === sourceStatementIndex);
    const same = entryFor(3);
    const negative = entryFor(4);
    const fractional = entryFor(5);
    const outOfRange = entryFor(6);
    if (!same || !negative || !fractional || !outOfRange) throw new Error("expected all intersection diagnostic entries");
    const options = optionsFor(fixture);

    expect(isRustEligibleFixture(fixture)).toBe(true);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = evaluateWithRustOptions(repoRoot, fixture.elements, options, parityExecutionOptions("rustFixtureParityBinaryPath"));
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
    for (const payload of [tsPayload, rustPayload]) {
      const result = evaluationPayloadToResult(payload);
      expect(result.errors).toEqual([]);
      expect(result.geometryValueErrors).toEqual([
        { occurrence: same.occurrence, message: "intersection geometry value cannot intersect the same source geometry twice." },
        { occurrence: negative.occurrence, message: "intersection geometry value index must be a finite non-negative integer." },
        { occurrence: fractional.occurrence, message: "intersection geometry value index must be a finite non-negative integer." },
        { occurrence: outOfRange.occurrence, message: "intersection geometry value index 1 is unavailable. There are 1 intersections." }
      ]);
      expect(result.geometryValueErrors?.every((error) => !("elementId" in error))).toBe(true);
    }
  }, 30000);

  it("matches pure division-point degenerate diagnostics across TypeScript and Rust", () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "const A: point = coordinate(x: 0, y: 0)",
      "const B: point = coordinate(x: 0, y: 0)",
      "const BetweenDistance: point = between(start: A, end: B, distance: 1)",
      "const L: line = segment(start: A, end: B)",
      "const OnLineDistance: point = onLine(from: L#start, distance: 1)"
    ].join("\n"), true);
    const program = fixture.compiled?.doc.geometryValueProgram;
    if (!program) throw new Error("expected pure division geometry value program entries");
    const betweenDistance = program.find((entry) => entry.sourceStatementIndex === 3);
    const onLineDistance = program.find((entry) => entry.sourceStatementIndex === 5);
    if (!betweenDistance || !onLineDistance) throw new Error("expected degenerate division entries");
    const options = optionsFor(fixture);

    expect(isRustEligibleFixture(fixture)).toBe(true);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = evaluateWithRustOptions(repoRoot, fixture.elements, options, parityExecutionOptions("rustFixtureParityBinaryPath"));
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
    expect(evaluationPayloadToResult(tsPayload).errors).toEqual([]);
    expect(evaluationPayloadToResult(rustPayload).errors).toEqual([]);
    for (const payload of [tsPayload, rustPayload]) {
      const result = evaluationPayloadToResult(payload);
      expect(result.geometryValueErrors).toEqual([
        {
          occurrence: betweenDistance.occurrence,
          message: "between construction cannot determine a distance direction because its endpoints coincide."
        },
        {
          occurrence: onLineDistance.occurrence,
          message: "onLine construction cannot determine a point from the referenced line. Specify a usable line-like geometry."
        }
      ]);
      expect(result.geometryValueErrors?.every((error) => !("elementId" in error))).toBe(true);
    }
  }, 30000);

  it("matches pure through values and degenerate diagnostics across TypeScript and Rust", () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "const P1: point = coordinate(x: 10, y: 0)",
      "const P2: point = coordinate(x: 0, y: 10)",
      "const P3: point = coordinate(x: -10, y: 0)",
      "const Valid: path = through(point1: P1, point2: P2, point3: P3, start: 30, end: 120)",
      "const Invalid: path = through(point1: (0, 0), point2: (1, 1), point3: (2, 2))"
    ].join("\n"));
    const program = fixture.compiled?.doc.geometryValueProgram;
    if (!program) throw new Error("expected pure through geometry value program entries");
    const validEntry = program.find((entry) => entry.construction.kind === "through" && entry.sourceStatementIndex === 4);
    const invalidEntry = program.find((entry) => entry.construction.kind === "through" && entry.sourceStatementIndex === 5);
    if (!validEntry || !invalidEntry) throw new Error("expected valid and invalid pure through program entries");
    const options = optionsFor(fixture);

    expect(isRustEligibleFixture(fixture)).toBe(true);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = evaluateWithRustOptions(repoRoot, fixture.elements, options, parityExecutionOptions("rustFixtureParityBinaryPath"));
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));

    const ts = evaluationPayloadToResult(tsPayload);
    const rust = evaluationPayloadToResult(rustPayload);
    const sameOccurrence = (
      left: typeof validEntry.occurrence,
      right: typeof validEntry.occurrence
    ) => left.sourceStatementId === right.sourceStatementId &&
      left.instancePath.length === right.instancePath.length &&
      left.instancePath.every((value, index) => value === right.instancePath[index]);
    const valueFor = (
      result: ReturnType<typeof evaluationPayloadToResult>,
      occurrence: typeof validEntry.occurrence
    ) => [...(result.computedGeometryValues?.values() ?? [])]
      .find((entry) => sameOccurrence(entry.occurrence, occurrence))?.value;

    for (const result of [ts, rust]) {
      expect(result.errors).toEqual([]);
      expect(result.geometryValueErrors).toEqual([{
        occurrence: invalidEntry.occurrence,
        message: "点1・点2・点3から円を作れません。3点が重複しているか、一直線上にあります。別の3点を指定してください。"
      }]);
      const validValue = valueFor(result, validEntry.occurrence);
      expect(validValue).toMatchObject({
        kind: "arcLine",
        center: { x: 0, y: 0 },
        radius: 10,
        startAngleDeg: 30,
        endAngleDeg: 120,
        sweepAngleDeg: 90,
        length: 10 * Math.PI / 2
      });
      expect(validValue).not.toHaveProperty("elementId");
      expect(valueFor(result, invalidEntry.occurrence)).toBeUndefined();
      expect(result.geometryValueErrors?.every((error) => !("elementId" in error))).toBe(true);
    }
  }, 30000);

  it("matches pure bezier values, intermediates, and invalid-input diagnostics across TypeScript and Rust", () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "const Start: point = coordinate(x: 0, y: 0)",
      "const Middle: point = coordinate(x: 5, y: 2)",
      "const End: point = coordinate(x: 10, y: 0)",
      "const Valid: path = bezier(start: Start, end: End, startAngle: 0, startLength: 3, endAngle: 180, endLength: 4, intermediates: [knot(point: Middle, angle: 90, incoming: 1, outgoing: 2)])",
      "const Invalid: path = bezier(start: (0, 0), end: (10, 0), startAngle: 0, startLength: 10 / 0, endAngle: 180, endLength: 2)"
    ].join("\n"));
    const program = fixture.compiled?.doc.geometryValueProgram;
    if (!program) throw new Error("expected pure bezier geometry value program entries");
    const validEntry = program.find((entry) => entry.construction.kind === "bezier" && entry.sourceStatementIndex === 4);
    const invalidEntry = program.find((entry) => entry.construction.kind === "bezier" && entry.sourceStatementIndex === 5);
    if (!validEntry || !invalidEntry) throw new Error("expected valid and invalid pure bezier program entries");
    const options = optionsFor(fixture);

    expect(isRustEligibleFixture(fixture)).toBe(true);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = evaluateWithRustOptions(repoRoot, fixture.elements, options, parityExecutionOptions("rustFixtureParityBinaryPath"));
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));

    const ts = evaluationPayloadToResult(tsPayload);
    const rust = evaluationPayloadToResult(rustPayload);
    const sameOccurrence = (
      left: typeof validEntry.occurrence,
      right: typeof validEntry.occurrence
    ) => left.sourceStatementId === right.sourceStatementId &&
      left.instancePath.length === right.instancePath.length &&
      left.instancePath.every((value, index) => value === right.instancePath[index]);
    const valueFor = (
      result: ReturnType<typeof evaluationPayloadToResult>,
      occurrence: typeof validEntry.occurrence
    ) => [...(result.computedGeometryValues?.values() ?? [])]
      .find((entry) => sameOccurrence(entry.occurrence, occurrence))?.value;

    for (const result of [ts, rust]) {
      expect(result.errors).toEqual([]);
      expect(result.geometryValueErrors).toEqual([{
        occurrence: invalidEntry.occurrence,
        message: "Bezier geometry value construction inputs are unavailable or invalid."
      }]);
      expect(valueFor(result, validEntry.occurrence)).toMatchObject({
        kind: "bezierCurve",
        segments: [
          { start: { x: 0, y: 0 }, control1: { x: 3, y: 0 }, control2: { x: 5, y: 1 }, end: { x: 5, y: 2 } },
          { start: { x: 5, y: 2 }, control1: { x: 5, y: 4 }, control2: { x: 14 }, end: { x: 10, y: 0 } }
        ]
      });
      expect(valueFor(result, validEntry.occurrence)).not.toHaveProperty("elementId");
      expect(valueFor(result, invalidEntry.occurrence)).toBeUndefined();
      expect(result.geometryValueErrors?.every((error) => !("elementId" in error))).toBe(true);
    }
  }, 30000);

  it("matches pure polyline values and occurrence-owned cardinality diagnostics across TypeScript and Rust", () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "const Open: path = polyline(points: [(0, 0), (3, 4), (3, 0)], closed: false)",
      "const Closed: path = polyline(points: [(0, 0), (3, 4), (3, 0)], closed: true)",
      "const Invalid: path = polyline(points: [(0, 0)], closed: false)"
    ].join("\n"));
    const program = fixture.compiled?.doc.geometryValueProgram;
    if (!program) throw new Error("expected pure polyline geometry value program entries");
    const openEntry = program.find((entry) => entry.construction.kind === "polyline" && entry.sourceStatementIndex === 1);
    const closedEntry = program.find((entry) => entry.construction.kind === "polyline" && entry.sourceStatementIndex === 2);
    const invalidEntry = program.find((entry) => entry.construction.kind === "polyline" && entry.sourceStatementIndex === 3);
    if (!openEntry || !closedEntry || !invalidEntry) throw new Error("expected open, closed, and invalid pure polyline entries");
    const options = optionsFor(fixture);

    expect(isRustEligibleFixture(fixture)).toBe(true);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = evaluateWithRustOptions(repoRoot, fixture.elements, options, parityExecutionOptions("rustFixtureParityBinaryPath"));
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));

    const ts = evaluationPayloadToResult(tsPayload);
    const rust = evaluationPayloadToResult(rustPayload);
    const valueFor = (
      result: ReturnType<typeof evaluationPayloadToResult>,
      occurrence: typeof openEntry.occurrence
    ) => [...(result.computedGeometryValues?.values() ?? [])]
      .find((entry) => entry.occurrence.sourceStatementId === occurrence.sourceStatementId && entry.occurrence.instancePath.join("\0") === occurrence.instancePath.join("\0"))?.value;

    for (const result of [ts, rust]) {
      expect(result.errors).toEqual([]);
      expect(valueFor(result, openEntry.occurrence)).toMatchObject({ kind: "polyline", closed: false, length: 9 });
      expect(valueFor(result, closedEntry.occurrence)).toMatchObject({ kind: "polyline", closed: true, length: 12, end: { x: 0, y: 0 } });
      expect(valueFor(result, openEntry.occurrence)).not.toHaveProperty("elementId");
      expect(valueFor(result, invalidEntry.occurrence)).toBeUndefined();
      expect(result.geometryValueErrors).toEqual([{
        occurrence: invalidEntry.occurrence,
        message: "Polyline geometry value construction requires at least 2 finite points."
      }]);
      expect(result.geometryValueErrors?.every((error) => !("elementId" in error))).toBe(true);
    }
  }, 30000);

  it("matches pure point and line offset values, joins, and occurrence diagnostics across TypeScript and Rust", () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "point BasePoint = coordinate(x: 1, y: 2)",
      "line AB = segment(start: (0, 0), end: (10, 0))",
      "line BC = segment(start: (10, 0), end: (10, 10))",
      "line CA = segment(start: (10, 10), end: (0, 0))",
      "line CD = segment(start: (20, 0), end: (30, 0))",
      "const Point: point = offset(from: BasePoint, dx: 1 + 2, dy: -4)",
      "const Open: path = offset(sources: [AB, BC], distance: 2, side: @right, closed: false, suppressTrimWarnings: false)",
      "const Closed: path = offset(sources: [AB, BC, CA], distance: 2, side: @right, closed: true, suppressTrimWarnings: false)",
      "const Invalid: path = offset(sources: [AB, CD], distance: 1, side: @right, closed: false, suppressTrimWarnings: false)",
      "line Use = segment(start: Point, end: Open#start)"
    ].join("\n"), true);
    const program = fixture.compiled?.doc.geometryValueProgram;
    if (!program) throw new Error("expected pure offset geometry value program entries");
    const pointEntry = program.find((entry) => entry.construction.kind === "offsetPoint");
    const openEntry = program.find((entry) => entry.construction.kind === "offsetPath" && entry.sourceStatementIndex === 7);
    const closedEntry = program.find((entry) => entry.construction.kind === "offsetPath" && entry.sourceStatementIndex === 8);
    const invalidEntry = program.find((entry) => entry.construction.kind === "offsetPath" && entry.sourceStatementIndex === 9);
    if (!pointEntry || !openEntry || !closedEntry || !invalidEntry) throw new Error("expected point, open, closed, and invalid offset entries");
    const options = optionsFor(fixture);

    expect(isRustEligibleFixture(fixture)).toBe(true);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = evaluateWithRustOptions(repoRoot, fixture.elements, options, parityExecutionOptions("rustFixtureParityBinaryPath"));
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));

    const valueFor = (
      payload: ReturnType<typeof evaluationPayloadToResult>,
      occurrence: typeof pointEntry.occurrence
    ) => [...(payload.computedGeometryValues?.values() ?? [])]
      .find((entry) => entry.occurrence.sourceStatementId === occurrence.sourceStatementId && entry.occurrence.instancePath.join("\0") === occurrence.instancePath.join("\0"))?.value;
    for (const payload of [evaluationPayloadToResult(tsPayload), evaluationPayloadToResult(rustPayload)]) {
      expect(payload.errors).toEqual([]);
      expect(valueFor(payload, pointEntry.occurrence)).toEqual({ kind: "point", x: 4, y: -2 });
      expect(valueFor(payload, pointEntry.occurrence)).not.toHaveProperty("elementId");
      expect(valueFor(payload, openEntry.occurrence)).toMatchObject({ kind: "offsetLine", closed: false, start: { x: 0, y: -2 }, end: { x: 12, y: 10 } });
      expect(valueFor(payload, closedEntry.occurrence)).toMatchObject({ kind: "offsetLine", closed: true });
      expect(valueFor(payload, closedEntry.occurrence)).not.toHaveProperty("name");
      expect(valueFor(payload, invalidEntry.occurrence)).toBeUndefined();
      expect(payload.geometryValueErrors).toEqual([{
        occurrence: invalidEntry.occurrence,
        message: "geometry value の sources は前の線.end から次の線.start へ連続していません。reverse を使うか順序を見直してください。"
      }]);
      expect(payload.geometryValueErrors?.every((error) => !("elementId" in error))).toBe(true);
    }
  }, 30000);

  it("evaluates construction-input aliases from the original input across TypeScript and Rust", () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "point A = coordinate(x: 3, y: 4)",
      "point B = offset(from: A, dx: 100, dy: 0)",
      "point C = offset(from: B#input#from, dx: 2, dy: 3)"
    ].join("\n"), true);
    const options = optionsFor(fixture);

    expect(isRustEligibleFixture(fixture)).toBe(true);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = evaluateWithRustOptions(repoRoot, fixture.elements, options, parityExecutionOptions("rustFixtureParityBinaryPath"));
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));

    const pointB = fixture.elements.find((element) => element.name === "B");
    const pointC = fixture.elements.find((element) => element.name === "C");
    if (!pointB || !pointC) throw new Error("expected points B and C");
    for (const payload of [tsPayload, rustPayload]) {
      const result = evaluationPayloadToResult(payload);
      expect(result.computedGeometry.get(pointB.id)).toMatchObject({kind:"point",x:103,y:4});
      expect(result.computedGeometry.get(pointC.id)).toMatchObject({ kind: "point", x: 5, y: 7 });
    }
  }, 30000);

  it.each([7,8])("#2946 numeric construction inputs drive boolean, choice and text consumers independently (x=%i)",x=>{
    for(const qualified of [false,true]){
      const ref=qualified?"::G::P":"P";
      const source=["nui 1",...(qualified?["namespace G {"] : []),`point P=coordinate(x:${x},y:0)`,...(qualified?["}"]:[]),
        `line Loop=polyline(points:[(0,0),(10,0),(10,10)],closed:(${ref}#input#x==7 && ${ref}#input#x>0))`,
        `text Label=label(text:if(${ref}#input#x==7){"yes"}else{"no"},anchor:(0,0),size:3)`,
        `arc Turn=arc(center:(0,0),radius:5,start:0,end:90,direction:if(${ref}#input#x==7){@counterclockwise}else{@clockwise})`].join("\n");
      const fixture=fixtureFromSource(source,true),options=optionsFor(fixture);
      expect(fixture.compiled?.diagnostics).toEqual([]);expect(isRustEligibleFixture(fixture)).toBe(true);
      const ts=evaluateElementsReferencePayload(fixture.elements,options),rust=evaluateWithRustOptions(repoRoot,fixture.elements,options, parityExecutionOptions("rustFixtureParityBinaryPath"));
      expect(normalizeParityPayload(rust)).toEqual(normalizeParityPayload(ts));
      for(const payload of [ts,rust]){
        const result=evaluationPayloadToResult(payload),get=(name:string)=>result.computedGeometry.get(fixture.elements.find(row=>row.name===name)!.id);
        expect(result.errors).toEqual([]);expect(result.scalarBindingErrors??[]).toEqual([]);
        expect(get("Loop")).toMatchObject({kind:"polyline",closed:x===7});
        expect(get("Label")).toMatchObject({kind:"text",text:x===7?"yes":"no"});
        expect(get("Turn")).toMatchObject({kind:"arcLine",sweepAngleDeg:x===7?90:-270});
      }
    }
  },30000);

  it("matches root collection length evaluation across TypeScript and Rust", () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "const numbers: number[] = [1, 1, 2]",
      "const count: number = numbers.length"
    ].join("\n"));
    const options = optionsFor(fixture);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = evaluateWithRustOptions(repoRoot, fixture.elements, options, parityExecutionOptions("rustFixtureParityBinaryPath"));
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
    expectScalarNumberClose(scalarBindingFor(fixture, tsPayload, "count"), 3);
    expectScalarNumberClose(scalarBindingFor(fixture, rustPayload, "count"), 3);
  }, 30000);

  it("matches optional collection literal length evaluation across TypeScript and Rust", () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "const xs: number?[] = [none]",
      "const present: number?[] = [2]",
      "const mixed: number?[] = [2, none]",
      "const result: number = xs.length",
      "const presentResult: number = present.length",
      "const mixedResult: number = mixed.length"
    ].join("\n"));
    const options = optionsFor(fixture);
    expect(isRustEligibleFixture(fixture)).toBe(true);

    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = evaluateWithRustOptions(repoRoot, fixture.elements, options, parityExecutionOptions("rustFixtureParityBinaryPath"));
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
    for (const payload of [tsPayload, rustPayload]) {
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "result"), 1);
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "presentResult"), 1);
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "mixedResult"), 2);
    }
  }, 30000);

  it("matches optional scalar collection indexing through persistent Rust stdio", async () => {
    const fixture = fixtureFromSource([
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
    const options = optionsFor(fixture);
    expect(isRustEligibleFixture(fixture)).toBe(true);

    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = await rustStdio!.evaluate(fixture.elements, options);
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));

    const optionalNumber = { kind: "optional", valueType: { kind: "number" } } as const;
    const expected = new Map<string, ReturnType<typeof scalarBindingFor>>([
      ["selected", { status: "ok", type: optionalNumber, value: { kind: "number", value: 7 } }],
      ["selectedNone", { status: "ok", type: optionalNumber, value: { kind: "none" } }],
      ["first", { status: "ok", type: optionalNumber, value: { kind: "number", value: 2 } }],
      ["middle", { status: "ok", type: optionalNumber, value: { kind: "none" } }],
      ["last", { status: "ok", type: optionalNumber, value: { kind: "number", value: 5 } }],
      ["aliasFirst", { status: "ok", type: optionalNumber, value: { kind: "number", value: 2 } }],
      ["aliasNone", { status: "ok", type: optionalNumber, value: { kind: "none" } }],
      ["required", { status: "ok", type: { kind: "number" }, value: { kind: "number", value: 8 } }],
      ["widened", { status: "ok", type: optionalNumber, value: { kind: "number", value: 3 } }],
      ["count", { status: "ok", type: { kind: "number" }, value: { kind: "number", value: 1 } }]
    ]);
    for (const payload of [tsPayload, rustPayload]) {
      expect(evaluationPayloadToResult(payload).errors).toEqual([]);
      for (const [name, value] of expected) expect(scalarBindingFor(fixture, payload, name)).toEqual(value);
    }
  }, 30000);

  it("matches scalar and choice value-if evaluation while skipping the unselected branch", () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "const flag: boolean = true",
      "const amount: number = if (flag) { 10 } else { 1 / 0 }",
      "const side: choice(left, right) = if (flag) { @left } else { @right }"
    ].join("\n"));
    const options = optionsFor(fixture);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = evaluateWithRustOptions(repoRoot, fixture.elements, options, parityExecutionOptions("rustFixtureParityBinaryPath"));
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
    expectScalarNumberClose(scalarBindingFor(fixture, tsPayload, "amount"), 10);
    expectScalarNumberClose(scalarBindingFor(fixture, rustPayload, "amount"), 10);
    expect(scalarBindingFor(fixture, tsPayload, "side")).toMatchObject({
      status: "ok",
      value: { kind: "choice", value: "left", options: ["left", "right"] }
    });
    expect(scalarBindingFor(fixture, rustPayload, "side")).toMatchObject({
      status: "ok",
      value: { kind: "choice", value: "left", options: ["left", "right"] }
    });
  }, 30000);

  it("matches geometry value if and exhaustive match while skipping unselected runtime failures", () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 10, y: 0)",
      "line Base = segment(start: A, end: B)",
      "const side: choice(left, right) = @right",
      "const SelectedPoint: point = if (true) { coordinate(x: 1, y: 2) } else { between(start: A, end: B, ratio: 1 / 0) }",
      "const SelectedPath: path = match side { @left => arc(center: A, radius: 0, start: 0, end: 90, direction: @counterclockwise) @right => segment(start: A, end: B) }"
    ].join("\n"));
    const program = fixture.compiled?.doc.geometryValueProgram;
    if (!program || program.length !== 2) throw new Error("expected two dynamic geometry value program entries");
    const pointEntry = program.find((entry) => entry.sourceStatementIndex === 5);
    const pathEntry = program.find((entry) => entry.sourceStatementIndex === 6);
    if (!pointEntry || !pathEntry) throw new Error("expected point and path dynamic entries");
    const options = optionsFor(fixture);

    expect(isRustEligibleFixture(fixture)).toBe(true);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = evaluateWithRustOptions(repoRoot, fixture.elements, options, parityExecutionOptions("rustFixtureParityBinaryPath"));
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));

    const valueFor = (
      payload: ReturnType<typeof evaluationPayloadToResult>,
      occurrence: typeof pointEntry.occurrence
    ) => [...(payload.computedGeometryValues?.values() ?? [])]
      .find((entry) => entry.occurrence.sourceStatementId === occurrence.sourceStatementId &&
        entry.occurrence.instancePath.join("\0") === occurrence.instancePath.join("\0"))?.value;
    for (const payload of [evaluationPayloadToResult(tsPayload), evaluationPayloadToResult(rustPayload)]) {
      expect(payload.errors).toEqual([]);
      expect(payload.geometryValueErrors).toEqual([]);
      expect(valueFor(payload, pointEntry.occurrence)).toEqual({ kind: "point", x: 1, y: 2 });
      expect(valueFor(payload, pathEntry.occurrence)).toMatchObject({
        kind: "line",
        start: { x: 0, y: 0 },
        end: { x: 10, y: 0 }
      });
    }
  }, 30000);

  it("does not emit selector diagnostics for excluded parameterized Module geometry values", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "module M(x: number) {",
      "  const flag: boolean = true",
      "  const chosen: point = if (flag) { coordinate(x: x, y: 2) } else { coordinate(x: 7, y: 8) }",
      "  point Use = from(source: chosen)",
      "  export { Use: Use }",
      "}",
      "instance A = M(x: 4)",
      "instance B = M(x: 9)"
    ].join("\n"));
    expect(fixture.compiled?.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(isRustEligibleFixture(fixture)).toBe(true);

    const fullOptions = optionsFor(fixture);
    const zeroOptions = optionsFor({ ...fixture, evaluationLimitIndex: 0 });
    const selectedBindingId = (instanceName: string) => {
      const module = fixture.compiled?.doc.moduleSemanticAnalysis;
      const instance = module?.instances.find((candidate) => candidate.name === instanceName);
      if (!instance?.callee) throw new Error(`missing Module instance ${instanceName}`);
      const definition = module?.definitionsByStatementId.get(instance.callee.definitionStatementId);
      const flag = definition?.localScalars.find((candidate) => candidate.name === "flag");
      if (!definition || !flag) throw new Error("missing Module flag binding");
      return moduleScalarBindingIdFor([instance.statementId], definition.statementId, flag.statementId);
    };
    const evaluateBoth = async (options: ReturnType<typeof optionsFor>) => {
      const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
      const rustPayload = await rustStdio!.evaluate(fixture.elements, options);
      expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
      return { ts: evaluationPayloadToResult(tsPayload), rust: evaluationPayloadToResult(rustPayload) };
    };

    const full = await evaluateBoth(fullOptions);
    for (const result of [full.ts, full.rust]) {
      expect(result.errors).toEqual([]);
      expect(result.geometryValueErrors).toEqual([]);
      const uses = fixture.elements.filter((element) => element.name === "Use");
      expect(uses).toHaveLength(2);
      expect(result.computedGeometry.get(uses[0]!.id)).toMatchObject({ kind: "point", x: 4, y: 2 });
      expect(result.computedGeometry.get(uses[1]!.id)).toMatchObject({ kind: "point", x: 9, y: 2 });
      for (const instanceName of ["A", "B"]) {
        expect(result.computedScalarBindings?.get(selectedBindingId(instanceName))).toMatchObject({
          status: "ok",
          value: { kind: "boolean", value: true }
        });
      }
    }

    const zero = await evaluateBoth(zeroOptions);
    for (const result of [zero.ts, zero.rust]) {
      expect(result.errors).toEqual([]);
      expect(result.geometryValueErrors).toEqual([]);
      expect(result.computedGeometry.size).toBe(0);
    }

    const fullAgain = await evaluateBoth(fullOptions);
    for (const result of [fullAgain.ts, fullAgain.rust]) {
      expect(result.errors).toEqual([]);
      expect(result.geometryValueErrors).toEqual([]);
      const uses = fixture.elements.filter((element) => element.name === "Use");
      expect(result.computedGeometry.get(uses[0]!.id)).toMatchObject({ kind: "point", x: 4, y: 2 });
      expect(result.computedGeometry.get(uses[1]!.id)).toMatchObject({ kind: "point", x: 9, y: 2 });
    }

    const snapshots = fullOptions.moduleMaterialization?.instanceBaseGeometrySnapshots;
    const indexByElementId = new Map(fixture.elements.map((element, index) => [element.id, index]));
    if (!snapshots || snapshots.length !== 2) throw new Error("expected two compiled Module instance boundaries");
    const firstInstanceIndices = snapshots[0]!.descendantIds.map((id) => indexByElementId.get(id));
    const secondInstanceIndices = snapshots[1]!.descendantIds.map((id) => indexByElementId.get(id));
    if (firstInstanceIndices.some((index) => index === undefined) || secondInstanceIndices.some((index) => index === undefined)) {
      throw new Error("compiled Module boundaries must refer to materialized elements");
    }
    const firstInstanceBoundary = Math.max(...firstInstanceIndices as number[]) + 1;
    expect(firstInstanceBoundary).toBeGreaterThan(0);
    expect(firstInstanceBoundary).toBeLessThan(fixture.elements.length);
    expect((firstInstanceIndices as number[]).every((index) => index < firstInstanceBoundary)).toBe(true);
    expect((secondInstanceIndices as number[]).every((index) => index >= firstInstanceBoundary)).toBe(true);
    const firstInstanceOnly = await evaluateBoth(optionsFor({ ...fixture, evaluationLimitIndex: firstInstanceBoundary }));
    for (const result of [firstInstanceOnly.ts, firstInstanceOnly.rust]) {
      expect(result.errors).toEqual([]);
      expect(result.geometryValueErrors).toEqual([]);
      expect(result.computedGeometry.size).toBe(1);
      const firstUse = fixture.elements.find((element) => element.name === "Use")!;
      expect(result.computedGeometry.get(firstUse.id)).toMatchObject({ kind: "point", x: 4, y: 2 });
    }
  }, 30000);

  it("preserves per-instance geometry-value match selectors at Module evaluation limits", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "module M(x: number) {",
      "  const side: choice(left, right) = if (x > 5) { @right } else { @left }",
      "  const chosen: point = match side { @left => coordinate(x: 7, y: 8) @right => coordinate(x: x, y: 2) }",
      "  point Use = from(source: chosen)",
      "  export { Use: Use }",
      "}",
      "instance A = M(x: 4)",
      "instance B = M(x: 9)"
    ].join("\n"));
    expect(fixture.compiled?.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(isRustEligibleFixture(fixture)).toBe(true);

    const fullOptions = optionsFor(fixture);
    const zeroOptions = optionsFor({ ...fixture, evaluationLimitIndex: 0 });
    const selectedBindingId = (instanceName: string) => {
      const module = fixture.compiled?.doc.moduleSemanticAnalysis;
      const instance = module?.instances.find((candidate) => candidate.name === instanceName);
      if (!instance?.callee) throw new Error(`missing Module instance ${instanceName}`);
      const definition = module?.definitionsByStatementId.get(instance.callee.definitionStatementId);
      const side = definition?.localScalars.find((candidate) => candidate.name === "side");
      if (!definition || !side) throw new Error("missing Module side binding");
      return moduleScalarBindingIdFor([instance.statementId], definition.statementId, side.statementId);
    };
    const evaluateBoth = async (options: ReturnType<typeof optionsFor>) => {
      const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
      const rustPayload = await rustStdio!.evaluate(fixture.elements, options);
      expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
      return { ts: evaluationPayloadToResult(tsPayload), rust: evaluationPayloadToResult(rustPayload) };
    };
    const expectedPoints = [
      { instance: "A", x: 7, y: 8, side: "left" },
      { instance: "B", x: 9, y: 2, side: "right" }
    ] as const;
    const uses = fixture.elements.filter((element) => element.name === "Use");

    const full = await evaluateBoth(fullOptions);
    for (const result of [full.ts, full.rust]) {
      expect(result.errors).toEqual([]);
      expect(result.geometryValueErrors).toEqual([]);
      expect(uses).toHaveLength(2);
      for (const [index, expected] of expectedPoints.entries()) {
        expect(result.computedGeometry.get(uses[index]!.id)).toMatchObject({
          kind: "point",
          x: expected.x,
          y: expected.y
        });
        expect(result.computedScalarBindings?.get(selectedBindingId(expected.instance))).toMatchObject({
          status: "ok",
          value: { kind: "choice", value: expected.side }
        });
      }
    }

    const zero = await evaluateBoth(zeroOptions);
    for (const result of [zero.ts, zero.rust]) {
      expect(result.errors).toEqual([]);
      expect(result.geometryValueErrors).toEqual([]);
      expect(result.computedGeometry.size).toBe(0);
    }

    const fullAgain = await evaluateBoth(fullOptions);
    for (const result of [fullAgain.ts, fullAgain.rust]) {
      expect(result.errors).toEqual([]);
      expect(result.geometryValueErrors).toEqual([]);
      for (const [index, expected] of expectedPoints.entries()) {
        expect(result.computedGeometry.get(uses[index]!.id)).toMatchObject({
          kind: "point",
          x: expected.x,
          y: expected.y
        });
      }
    }
  }, 30000);

  it("preserves literal, root, and genuinely invalid geometry selectors at evaluation limits", async () => {
    const fixtures = [
      fixtureFromSource([
        "nui 1",
        "module Plain() {",
        "  const chosen: point = if (true) { coordinate(x: 2, y: 3) } else { coordinate(x: 7, y: 8) }",
        "  point Use = from(source: chosen)",
        "  export { Use: Use }",
        "}",
        "instance Only = Plain()"
      ].join("\n")),
      fixtureFromSource([
        "nui 1",
        "const flag: boolean = true",
        "const side: choice(left, right) = @right",
        "const SelectedIf: point = if (flag) { coordinate(x: 1, y: 2) } else { coordinate(x: 7, y: 8) }",
        "const SelectedMatch: point = match side { @left => coordinate(x: 7, y: 8) @right => coordinate(x: 9, y: 4) }",
        "point UseIf = from(source: SelectedIf)",
        "point UseMatch = from(source: SelectedMatch)"
      ].join("\n"))
    ];
    for (const fixture of fixtures) {
      expect(fixture.compiled?.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
      expect(isRustEligibleFixture(fixture)).toBe(true);
      const fullOptions = optionsFor(fixture);
      const zeroOptions = optionsFor({ ...fixture, evaluationLimitIndex: 0 });
      for (const options of [zeroOptions, fullOptions]) {
        const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
        const rustPayload = await rustStdio!.evaluate(fixture.elements, options);
        expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
        const results = [evaluationPayloadToResult(tsPayload), evaluationPayloadToResult(rustPayload)];
        for (const result of results) {
          expect(result.errors).toEqual([]);
          expect(result.geometryValueErrors).toEqual([]);
          if (options.evaluationLimitIndex === 0) {
            expect(result.computedGeometry.size).toBe(0);
          } else if (fixture.elements.some((element) => element.name === "UseIf")) {
            expect(result.computedGeometry.get(fixture.elements.find((element) => element.name === "UseIf")!.id))
              .toMatchObject({ kind: "point", x: 1, y: 2 });
            expect(result.computedGeometry.get(fixture.elements.find((element) => element.name === "UseMatch")!.id))
              .toMatchObject({ kind: "point", x: 9, y: 4 });
          } else {
            expect(result.computedGeometry.get(fixture.elements.find((element) => element.name === "Use")!.id))
              .toMatchObject({ kind: "point", x: 2, y: 3 });
          }
        }
      }
    }

    const invalid = fixtureFromSource([
      "nui 1",
      "module M() {",
      "  const invalid: boolean = (1 / 0) > 0",
      "  const chosen: point = if (invalid) { coordinate(x: 1, y: 2) } else { coordinate(x: 7, y: 8) }",
      "  point Use = from(source: chosen)",
      "  export { Use: Use }",
      "}",
      "instance Only = M()"
    ].join("\n"));
    expect(invalid.compiled?.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(isRustEligibleFixture(invalid)).toBe(true);
    const invalidOptions = optionsFor(invalid);
    const invalidTs = evaluateElementsReferencePayload(invalid.elements, invalidOptions);
    const invalidRust = await rustStdio!.evaluate(invalid.elements, invalidOptions);
    expect(normalizeParityPayload(invalidRust)).toEqual(normalizeParityPayload(invalidTs));
    for (const payload of [invalidTs, invalidRust]) {
      const result = evaluationPayloadToResult(payload);
      expect(result.geometryValueErrors).toHaveLength(1);
      expect(result.geometryValueErrors?.[0]?.message)
        .toBe("Geometry value if condition is unavailable or not boolean.");
    }
  }, 30000);

  it("matches Module collection length evaluation across TypeScript and Rust", () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "const values: number[] = [1, 2, 2]",
      "module M(items: number[]) {",
      "  const localLength: number = items.length",
      "  const output: number[] = items",
      "  export { output: output }",
      "}",
      "instance Use = M(items: values)",
      "const exportLength: number = Use.output.length"
    ].join("\n"), true);
    const options = optionsFor(fixture);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = evaluateWithRustOptions(repoRoot, fixture.elements, options, parityExecutionOptions("rustFixtureParityBinaryPath"));
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
    for (const name of ["localLength", "exportLength"]) {
      expectScalarNumberClose(scalarBindingFor(fixture, tsPayload, name), 3);
      expectScalarNumberClose(scalarBindingFor(fixture, rustPayload, name), 3);
    }
  }, 30000);

  it("evaluates inline and optional Module collection arguments through persistent Rust parity", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "const values: number[] = [12]",
      "module M(items: number[], optionalItems: number[]?) {",
      "  const selected: number = items[0]",
      "  const resolvedOptional: number[] = optionalItems ?? [17]",
      "  const optionalSelected: number = resolvedOptional[0]",
      "  export { selected: selected, optionalSelected: optionalSelected }",
      "}",
      "instance RequiredLiteral = M(items: [7])",
      "instance OptionalLiteral = M(items: [8], optionalItems: [9])",
      "instance OptionalNone = M(items: [10], optionalItems: none)",
      "instance OptionalOmitted = M(items: [11])",
      "instance Alias = M(items: values)",
      "const requiredValue: number = RequiredLiteral.selected",
      "const optionalLiteralValue: number = OptionalLiteral.optionalSelected",
      "const optionalNoneValue: number = OptionalNone.optionalSelected",
      "const optionalOmittedValue: number = OptionalOmitted.optionalSelected",
      "const aliasValue: number = Alias.selected"
    ].join("\n"), true);
    const options = optionsFor(fixture);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = await rustStdio!.evaluate(fixture.elements, options);
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));

    for (const payload of [tsPayload, rustPayload]) {
      expect(evaluationPayloadToResult(payload).errors).toEqual([]);
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "requiredValue"), 7);
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "optionalLiteralValue"), 9);
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "optionalNoneValue"), 17);
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "optionalOmittedValue"), 17);
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "aliasValue"), 12);
    }
  }, 30000);

  it("matches terminal Module descendant completion across TypeScript and Rust", () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "module M() {",
      "  if (false) {",
      "    line Inactive = segment(start: (0, 0), end: (1, 0))",
      "  }",
      "  arc Error = arc(center: (0, 0), radius: 0, start: 0, end: 90)",
      "  if (false) {", "    line Disabled = segment(start: (0, 0), end: (5, 0))", "  }",
      "  line Good = segment(start: (0, 0), end: (10, 0))",
      "}",
      "instance A = M()"
    ].join("\n"));
    const options = optionsFor(fixture);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = evaluateWithRustOptions(repoRoot, fixture.elements, options, parityExecutionOptions("rustFixtureParityBinaryPath"));
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));

    const instance = fixture.elements.find((element) => element.name === "A")!;
    const good = fixture.elements.find((element) => element.name === "Good")!;
    for (const payload of [tsPayload, rustPayload]) {
      const result = evaluationPayloadToResult(payload);
      expect(result.instanceBaseGeometry?.has(instance.id)).toBe(false);
      expect(result.computedGeometry.has(good.id)).toBe(false);
      expect(result.errors).toEqual(expect.arrayContaining([
        expect.objectContaining({ elementName: "Error" })
      ]));
    }
  }, 30000);

  it("matches repeated Module conditional collection selectors across TypeScript and Rust", () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "const first: number[] = [2]",
      "const second: number[] = [0]",
      "module M(items: number[]) {",
      "  const selected: number[] = if (items[0] > 0) { [10] } else { [20, 30] }",
      "  const count: number = selected.length",
      "  export { selected: selected, count: count }",
      "}",
      "instance A = M(items: first)",
      "instance B = M(items: second)",
      "const aItem: number = A.selected[0]",
      "const aCount: number = A.count",
      "const bItem: number = B.selected[1]",
      "const bCount: number = B.count"
    ].join("\n"), true);
    const options = optionsFor(fixture);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = evaluateWithRustOptions(repoRoot, fixture.elements, options, parityExecutionOptions("rustFixtureParityBinaryPath"));
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
    for (const [name, expected] of [["aItem", 10], ["aCount", 1], ["bItem", 30], ["bCount", 2]] as const) {
      expectScalarNumberClose(scalarBindingFor(fixture, tsPayload, name), expected);
      expectScalarNumberClose(scalarBindingFor(fixture, rustPayload, name), expected);
    }
  }, 30000);

  it("matches conditional geometry collection length and consumers across TypeScript and Rust", () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "point A = coordinate(x: 1, y: 2)",
      "point B = coordinate(x: 3, y: 4)",
      "const n: number = 1",
      "const selected: point[] = if (n > 0) { [B, A] } else { [A] }",
      "const count: number = selected.length",
      "line Use = segment(start: selected[0], end: selected[0])",
      "line Outline = polyline(points: selected, closed: false)"
    ].join("\n"));
    const options = optionsFor(fixture);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = evaluateWithRustOptions(repoRoot, fixture.elements, options, parityExecutionOptions("rustFixtureParityBinaryPath"));
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
    expectScalarNumberClose(scalarBindingFor(fixture, tsPayload, "count"), 2);
    expectScalarNumberClose(scalarBindingFor(fixture, rustPayload, "count"), 2);
    const selected = fixture.elements.find((element) => element.name === "Use")!;
    const outline = fixture.elements.find((element) => element.name === "Outline")!;
    for (const result of [evaluationPayloadToResult(tsPayload), evaluationPayloadToResult(rustPayload)]) {
      expect(result.errors).toEqual([]);
      expect(result.computedGeometry.get(selected.id)).toMatchObject({
        kind: "line",
        start: { x: 3, y: 4 },
        end: { x: 3, y: 4 }
      });
      expect(result.computedGeometry.get(outline.id)).toMatchObject({
        kind: "polyline",
        segments: [{ start: { x: 3, y: 4 }, end: { x: 1, y: 2 } }]
      });
    }
  }, 30000);

  it("matches conditional scalar collection length and indexing across TypeScript and Rust", () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "const trueFlag: boolean = true",
      "const falseFlag: boolean = false",
      "const left: number[] = [1]",
      "const right: number[] = [2, 3]",
      "const selectedTrue: number[] = if (trueFlag) { left } else { right }",
      "const selectedFalse: number[] = if (falseFlag) { left } else { right }",
      "const trueCount: number = selectedTrue.length",
      "const trueItem: number = selectedTrue[0]",
      "const falseCount: number = selectedFalse.length",
      "const falseItem: number = selectedFalse[1]"
    ].join("\n"));
    const options = optionsFor(fixture);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = evaluateWithRustOptions(repoRoot, fixture.elements, options, parityExecutionOptions("rustFixtureParityBinaryPath"));
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
    for (const [name, expected] of [["trueCount", 1], ["trueItem", 1], ["falseCount", 2], ["falseItem", 3]] as const) {
      expectScalarNumberClose(scalarBindingFor(fixture, tsPayload, name), expected);
      expectScalarNumberClose(scalarBindingFor(fixture, rustPayload, name), expected);
    }
  }, 30000);

  it("keeps scalar value-for binding order stable through persistent Rust stdio", async () => {
    const cases = [
      { name: "without records", beforeMap: [], betweenMapAndConsumer: [], afterConsumer: [] },
      { name: "one record before the map", beforeMap: ["record Before(x: number)"], betweenMapAndConsumer: [], afterConsumer: [] },
      { name: "one record between the map and consumer", beforeMap: [], betweenMapAndConsumer: ["record Between(x: number)"], afterConsumer: [] },
      { name: "one record after the declarations", beforeMap: [], betweenMapAndConsumer: [], afterConsumer: ["record After(x: number)"] },
      { name: "two records before the map", beforeMap: ["record BeforeA(x: number)", "record BeforeB(x: number)"], betweenMapAndConsumer: [], afterConsumer: [] },
      { name: "an unrelated scalar before the map", beforeMap: ["const unrelated: number = 9"], betweenMapAndConsumer: [], afterConsumer: [] },
      { name: "an unrelated empty Module", beforeMap: ["module Empty() {", "}"], betweenMapAndConsumer: [], afterConsumer: [] }
    ];

    for (const variant of cases) {
      const fixture = fixtureFromSource([
        "nui 1",
        "const values: number[] = [2]",
        ...variant.beforeMap,
        "const mapped: number[] = for item in values { item * 3 }",
        ...variant.betweenMapAndConsumer,
        "const result: number = mapped[0]",
        ...variant.afterConsumer
      ].join("\n"));
      const options = optionsFor(fixture);
      expect(isRustEligibleFixture(fixture), variant.name).toBe(true);

      const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
      expect(tsPayload.errors, variant.name).toEqual([]);
      expectScalarNumberClose(scalarBindingFor(fixture, tsPayload, "result"), 6);

      // This uses the production compiler payload through the persistent
      // Node -> Rust stdio client; the payload is not repaired in the test.
      const rustPayload = await rustStdio!.evaluate(fixture.elements, options);
      expect(rustPayload.errors, variant.name).toEqual([]);
      expect(normalizeParityPayload(rustPayload), variant.name).toEqual(normalizeParityPayload(tsPayload));
      expectScalarNumberClose(scalarBindingFor(fixture, rustPayload, "result"), 6);
    }
  }, 60000);

  it("matches nominal-record collection value-for field projections across TypeScript and Rust", () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "record Pair(",
      "  x: number,",
      "  label: string,",
      ")",
      "const first: Pair = Pair(x: 1, label: \"one\")",
      "const second: Pair = Pair(x: 2, label: \"two\")",
      "const pairs: Pair[] = [first, second]",
      "const mapped: Pair[] = for item in pairs { Pair(x: item.x + 10, label: item.label) }",
      "const selected: Pair = mapped[1]",
      "const selectedX: number = selected.x",
      "const selectedLabel: string = selected.label"
    ].join("\n"));
    const options = optionsFor(fixture);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = evaluateWithRustOptions(repoRoot, fixture.elements, options, parityExecutionOptions("rustFixtureParityBinaryPath"));
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
    expectScalarNumberClose(scalarBindingFor(fixture, tsPayload, "selectedX"), 12);
    expectScalarNumberClose(scalarBindingFor(fixture, rustPayload, "selectedX"), 12);
    for (const payload of [tsPayload, rustPayload]) {
      const selectedLabel = scalarBindingFor(fixture, payload, "selectedLabel");
      expect(selectedLabel?.status).toBe("ok");
      if (selectedLabel?.status === "ok") expect(selectedLabel.value).toEqual({ kind: "string", value: "two" });
    }
  }, 30000);

  it("lowers Module nominal-record maps with integer order through persistent Rust stdio", async () => {
    const source = [
      "nui 1",
      "record Pair(amount: number, label: string)",
      'const first: Pair = Pair(amount: 2, label: "first")',
      'const second: Pair = Pair(amount: 7, label: "second")',
      "const left: Pair[] = [first]",
      "const right: Pair[] = [second]",
      "const rootMapped: Pair[] = for item in left { item }",
      "module Mapper(items: Pair[], offset: number) {",
      "  const mapped: Pair[] = for item in items { Pair(amount: item.amount + offset, label: item.label) }",
      "  const output: Pair = mapped[0]",
      "  export { output: output }",
      "}",
      "instance A = Mapper(items: left, offset: 10)",
      "instance B = Mapper(items: right, offset: 20)",
      "const rootOutput: Pair = rootMapped[0]",
      "const rootAmount: number = rootOutput.amount",
      "const aOutput: Pair = A.output",
      "const bOutput: Pair = B.output",
      "const aAmount: number = aOutput.amount",
      "const bAmount: number = bOutput.amount",
      "const aLabel: string = aOutput.label",
      "const bLabel: string = bOutput.label"
    ].join("\n");
    const fixture = fixtureFromSource(source, true);
    const repeated = fixtureFromSource(source, true);
    const options = optionsFor(fixture);
    expect(fixture.compiled?.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(isRustEligibleFixture(fixture)).toBe(true);

    const recordMapsFor = (doc: NonNullable<typeof fixture.compiled>["doc"]) =>
      doc.scalarProgram?.collectionValues?.filter((value) => value.kind === "recordMap") ?? [];
    const recordMaps = recordMapsFor(fixture.compiled!.doc);
    const repeatedRecordMaps = recordMapsFor(repeated.compiled!.doc);
    expect(recordMaps).toHaveLength(3);
    const descriptorOrder = (maps: typeof recordMaps) => maps.map(({ valueId, sourceOrder }) => ({ valueId, sourceOrder }));
    expect(recordMaps.map(({ sourceOrder }) => sourceOrder)).toEqual(
      repeatedRecordMaps.map(({ sourceOrder }) => sourceOrder)
    );
    for (const recordMap of recordMaps) {
      expect(Number.isInteger(recordMap.sourceOrder)).toBe(true);
      expect(recordMap.sourceOrder).toBeGreaterThanOrEqual(0);
    }

    const rustInput = buildRustEvaluationInput(fixture.elements, options);
    const rustRecordMaps = (rustInput.scalarProgram?.collectionValues ?? rustInput.bindingVersions?.collectionValues ?? [])
      .filter((value) => value.kind === "recordMap");
    expect(descriptorOrder(rustRecordMaps)).toEqual(descriptorOrder(recordMaps));

    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = await rustStdio!.evaluateInput(rustInput);
    expect(evaluationPayloadToResult(tsPayload).errors).toEqual([]);
    expect(evaluationPayloadToResult(rustPayload).errors).toEqual([]);
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
    for (const payload of [tsPayload, rustPayload]) {
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "rootAmount"), 2);
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "aAmount"), 12);
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "bAmount"), 27);
      expect(scalarBindingFor(fixture, payload, "aLabel")).toMatchObject({
        status: "ok",
        value: { kind: "string", value: "first" }
      });
      expect(scalarBindingFor(fixture, payload, "bLabel")).toMatchObject({
        status: "ok",
        value: { kind: "string", value: "second" }
      });
    }
  }, 30000);

  it("matches record-valued optional-match binder lowering through persistent Rust stdio", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "record R(x: number)",
      "const present: number? = 7",
      "const absent: number? = none",
      "const selectedPresent: R = match present { none => R(x: 0) some renamedUnused => R(x: 1) }",
      "const selectedAbsent: R = match absent { none => R(x: 2) some absentUnused => R(x: 3) }",
      "const selectedBound: R = match present { none => R(x: 0) some inputAmount => R(x: inputAmount + 5) }",
      "const selectedLazy: R = match absent { none => R(x: 11) some dormantValue => R(x: 1 / 0) }",
      "const presentResult: number = selectedPresent.x",
      "const absentResult: number = selectedAbsent.x",
      "const boundResult: number = selectedBound.x",
      "const lazyResult: number = selectedLazy.x"
    ].join("\n"));
    expect(fixture.compiled!.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(fixture.compiled!.diagnostics.map((diagnostic) => diagnostic.code)).not.toContain("optional-match-missing-binder");
    expect(isRustEligibleFixture(fixture)).toBe(true);

    const options = optionsFor(fixture);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const tsResult = evaluationPayloadToResult(tsPayload);
    expect(tsResult.errors).toEqual([]);
    for (const [name, expected] of [
      ["presentResult", 1],
      ["absentResult", 2],
      ["boundResult", 12],
      ["lazyResult", 11]
    ] as const) {
      expectScalarNumberClose(scalarBindingFor(fixture, tsPayload, name), expected);
    }

    const rustPayload = await rustStdio!.evaluate(fixture.elements, options);
    const rustResult = evaluationPayloadToResult(rustPayload);
    expect(rustResult.errors).toEqual([]);
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
    expectScalarNumberClose(scalarBindingFor(fixture, rustPayload, "presentResult"), 1);
    expectScalarNumberClose(scalarBindingFor(fixture, rustPayload, "absentResult"), 2);
    expectScalarNumberClose(scalarBindingFor(fixture, rustPayload, "boundResult"), 12);
    // The division-by-zero expression belongs to the unselected some arm.
    expectScalarNumberClose(scalarBindingFor(fixture, rustPayload, "lazyResult"), 11);
  }, 30000);

  it("matches SAY-442 Module record-field optional-match materialization through persistent Rust stdio", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "record R(x: number)",
      "module M(input: number?) {",
      "  const a: number? = input",
      "  const chosen: R = match a { none => R(x: 3) some unused => R(x: 7) }",
      "  const selectedBound: R = match a { none => R(x: 3) some renamed => R(x: renamed + 5) }",
      "  const absent: number? = none",
      "  const selectedLazy: R = match absent { none => R(x: 11) some dormant => R(x: 1 / 0) }",
      "  const result: number = chosen.x",
      "  const output: number = result",
      "  const boundResult: number = selectedBound.x",
      "  const boundOutput: number = boundResult",
      "  const lazyResult: number = selectedLazy.x",
      "  const lazyOutput: number = lazyResult",
      "  export { output: output, boundOutput: boundOutput, lazyOutput: lazyOutput }",
      "}",
      "instance Present = M(input: 7)",
      "instance Absent = M(input: none)",
      "const present: number = Present.output",
      "const absent: number = Absent.output",
      "const presentBound: number = Present.boundOutput",
      "const absentBound: number = Absent.boundOutput",
      "const presentLazy: number = Present.lazyOutput",
      "const absentLazy: number = Absent.lazyOutput"
    ].join("\n"), true);

    expect(fixture.compiled!.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const options = optionsFor(fixture);
    const rustInput = buildRustEvaluationInput(fixture.elements, options);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    expect(evaluationPayloadToResult(tsPayload).errors).toEqual([]);

    const rustPayload = await rustStdio!.evaluateInput(rustInput);
    expect(evaluationPayloadToResult(rustPayload).errors).toEqual([]);
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
    for (const payload of [tsPayload, rustPayload]) {
      for (const [name, expected] of [
        ["present", 7],
        ["absent", 3],
        ["presentBound", 12],
        ["absentBound", 3],
        ["presentLazy", 11],
        ["absentLazy", 11]
      ] as const) {
        expectScalarNumberClose(scalarBindingFor(fixture, payload, name), expected);
      }
    }
  }, 30000);

  it("matches optional coalescing for geometry, nominal records, and scalar collections", () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "point presentPoint = coordinate(x: 1, y: 2)",
      "point fallbackPoint = coordinate(x: 10, y: 20)",
      "const maybePoint: point? = presentPoint",
      "const fallbackPointValue: point = fallbackPoint",
      "const resolvedPoint: point = maybePoint ?? fallbackPointValue",
      "const nonePoint: point? = none",
      "const resolvedNonePoint: point = nonePoint ?? fallbackPointValue",
      "line selectedPresentPoint = segment(start: resolvedPoint, end: fallbackPoint)",
      "line selectedNonePoint = segment(start: resolvedNonePoint, end: fallbackPoint)",
      "record Pair(x: number)",
      "const presentPair: Pair = Pair(x: 7)",
      "const fallbackPair: Pair = Pair(x: 11)",
      "const maybePair: Pair? = presentPair",
      "const resolvedPair: Pair = maybePair ?? fallbackPair",
      "const nonePair: Pair? = none",
      "const resolvedNonePair: Pair = nonePair ?? fallbackPair",
      "const resolvedPairX: number = resolvedPair.x",
      "const resolvedNonePairX: number = resolvedNonePair.x",
      "const presentNumbers: number[]? = [1, 2]",
      "const fallbackNumbers: number[] = [10, 20]",
      "const resolvedNumbers: number[] = presentNumbers ?? fallbackNumbers",
      "const noneNumbers: number[]? = none",
      "const resolvedNoneNumbers: number[] = noneNumbers ?? fallbackNumbers",
      "const resolvedNumber: number = resolvedNumbers[0]",
      "const resolvedNoneNumber: number = resolvedNoneNumbers[0]"
    ].join("\n"));
    const options = optionsFor(fixture);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = evaluateWithRustOptions(repoRoot, fixture.elements, options, parityExecutionOptions("rustFixtureParityBinaryPath"));
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));

    const ts = evaluationPayloadToResult(tsPayload);
    const rust = evaluationPayloadToResult(rustPayload);
    for (const result of [ts, rust]) {
      expect(result.errors).toEqual([]);
      expect(result.computedGeometry.get(fixture.elements.find((element) => element.name === "selectedPresentPoint")!.id)).toMatchObject({
        kind: "line",
        start: { x: 1, y: 2 },
        end: { x: 10, y: 20 }
      });
      expect(result.computedGeometry.get(fixture.elements.find((element) => element.name === "selectedNonePoint")!.id)).toMatchObject({
        kind: "line",
        start: { x: 10, y: 20 },
        end: { x: 10, y: 20 }
      });
    }
    expectScalarNumberClose(scalarBindingFor(fixture, tsPayload, "resolvedPairX"), 7);
    expectScalarNumberClose(scalarBindingFor(fixture, rustPayload, "resolvedPairX"), 7);
    expectScalarNumberClose(scalarBindingFor(fixture, tsPayload, "resolvedNonePairX"), 11);
    expectScalarNumberClose(scalarBindingFor(fixture, rustPayload, "resolvedNonePairX"), 11);
    expectScalarNumberClose(scalarBindingFor(fixture, tsPayload, "resolvedNumber"), 1);
    expectScalarNumberClose(scalarBindingFor(fixture, rustPayload, "resolvedNumber"), 1);
    expectScalarNumberClose(scalarBindingFor(fixture, tsPayload, "resolvedNoneNumber"), 10);
    expectScalarNumberClose(scalarBindingFor(fixture, rustPayload, "resolvedNoneNumber"), 10);
  }, 30000);

  it("runs optional collection match some/none binders lazily through persistent Rust stdio", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "const present: number? = 7",
      "const absent: number? = none",
      "const fromSome: number[]? = match present { none => none some value => if (value > 0) { [value] } else { [0] } }",
      "const fromNone: number[] = match absent { none => [3, 4] some value => if (1 / 0 > 0) { [value] } else { [0] } }",
      "const emptyFromNone: number[]? = match absent { none => none some value => [value] }",
      "const coalescedSome: number[] = fromSome ?? [90]",
      "const coalescedNone: number[] = emptyFromNone ?? fromNone",
      "const someLength: number = coalescedSome.length",
      "const someIndex: number = coalescedSome[0]",
      "const noneLength: number = coalescedNone.length",
      "const noneFirst: number = coalescedNone[0]",
      "const noneIndex: number = coalescedNone[1]",
      "line Output = segment(start: (someIndex, noneIndex), end: (0, 0))"
    ].join("\n"));
    const options = optionsFor(fixture);
    expect(fixture.compiled?.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    // This call uses the shared long-lived evaluation_stdio process started in beforeAll.
    const rustPayload = await rustStdio!.evaluate(fixture.elements, options);
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));

    for (const payload of [tsPayload, rustPayload]) {
      const result = evaluationPayloadToResult(payload);
      expect(result.errors).toEqual([]);
      expect(result.computedGeometry.get(fixture.elements.find((element) => element.name === "Output")!.id)).toMatchObject({
        kind: "line",
        start: { x: 7, y: 4 },
        end: { x: 0, y: 0 }
      });
    }

    for (const [name, expected] of [["someLength", 1], ["someIndex", 7], ["noneLength", 2], ["noneFirst", 3], ["noneIndex", 4]] as const) {
      expectScalarNumberClose(scalarBindingFor(fixture, tsPayload, name), expected);
      expectScalarNumberClose(scalarBindingFor(fixture, rustPayload, name), expected);
    }
  }, 30000);

  it("matches whole optional collection scrutinees and required some binders through persistent Rust stdio", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "const present: number[]? = [7]",
      "const absent: number[]? = none",
      "const alias: number[]? = present",
      "const unusedSome: number = match present { none => 0 some unused => 7 }",
      "const noneArm: number = match absent { none => 9 some unused => 0 }",
      "const wholeCollection: number[] = match present { none => [0] some items => items }",
      "const wholeAliasCollection: number[] = match alias { none => [0] some collection => collection }",
      "const wholeNoneCollection: number[] = match absent { none => [9] some ignored => ignored }",
      "const wholeLength: number = wholeCollection.length",
      "const wholeIndex: number = wholeCollection[0]",
      "const wholeAliasIndex: number = wholeAliasCollection[0]",
      "const wholeNoneIndex: number = wholeNoneCollection[0]",
      "const someLength: number = match present { none => 0 some items => items.length }",
      "const someIndex: number = match present { none => 0 some values => values[0] }",
      "const aliasLength: number = match alias { none => 0 some collection => collection.length }",
      "const renamedBinder: number = match present { none => 0 some renamed => renamed[0] }"
    ].join("\n"));
    const options = optionsFor(fixture);
    expect(fixture.compiled?.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(isRustEligibleFixture(fixture)).toBe(true);

    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = await rustStdio!.evaluate(fixture.elements, options);
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
    for (const payload of [tsPayload, rustPayload]) {
      expect(evaluationPayloadToResult(payload).errors).toEqual([]);
      for (const [name, expected] of [
        ["unusedSome", 7],
        ["noneArm", 9],
        ["wholeLength", 1],
        ["wholeIndex", 7],
        ["wholeAliasIndex", 7],
        ["wholeNoneIndex", 9],
        ["someLength", 1],
        ["someIndex", 7],
        ["aliasLength", 1],
        ["renamedBinder", 7]
      ] as const) {
        expectScalarNumberClose(scalarBindingFor(fixture, payload, name), expected);
      }
    }
  }, 30000);

  it("matches Module optional collection binders through persistent Rust stdio", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "module M(optional: number[]?) {",
      "  const alias: number[]? = optional",
      "  const unused: number = match optional { none => 0 some ignored => 7 }",
      "  const length: number = match alias { none => 0 some values => values.length }",
      "  const first: number = match optional { none => 0 some items => items[0] }",
      "  const copied: number[] = match alias { none => [3] some collection => collection }",
      "  const result: number = unused + length + first + copied[0]",
      "  export { result: result }",
      "}",
      "instance Present = M(optional: [7, 8])",
      "instance Absent = M(optional: none)",
      "const presentResult: number = Present.result",
      "const absentResult: number = Absent.result"
    ].join("\n"), true);
    const options = optionsFor(fixture);
    expect(fixture.compiled?.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(isRustEligibleFixture(fixture)).toBe(true);

    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = await rustStdio!.evaluate(fixture.elements, options);
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
    for (const payload of [tsPayload, rustPayload]) {
      expect(evaluationPayloadToResult(payload).errors).toEqual([]);
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "presentResult"), 23);
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "absentResult"), 3);
    }
  }, 30000);

  it("matches optional Module geometry collection binders through persistent Rust stdio", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "point A = coordinate(x: 1, y: 2)",
      "point B = coordinate(x: 3, y: 4)",
      "module M(optional: point[]?) {",
      "  const binderLength: number = match optional { none => 0 some items => items.length }",
      "  const result: number = binderLength",
      "  export { result: result }",
      "}",
      "instance Present = M(optional: [A, B])",
      "instance Absent = M(optional: none)",
      "const presentResult: number = Present.result",
      "const absentResult: number = Absent.result"
    ].join("\n"), true);
    const options = optionsFor(fixture);
    expect(fixture.compiled?.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(isRustEligibleFixture(fixture)).toBe(true);

    const rustInput = buildRustEvaluationInput(fixture.elements, options);
    const collectionValues = rustInput.scalarProgram?.collectionValues ?? rustInput.bindingVersions?.collectionValues ?? [];
    const moduleCollectionAliases = collectionValues.filter((value) =>
      value.kind === "alias" && value.valueId.startsWith("module-collection-binder:")
    );
    const geometryCollectionNodesById = new Map(
      (rustInput.geometryCollectionNodes ?? []).map(({ collectionValueId, value }) => [collectionValueId, value])
    );
    expect(moduleCollectionAliases.every((alias) => geometryCollectionNodesById.has(alias.targetValueId))).toBe(true);
    expect(moduleCollectionAliases.some((alias) =>
      geometryCollectionNodesById.get(alias.targetValueId)?.kind === "none"
    )).toBe(true);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = await rustStdio!.evaluateInput(rustInput);
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
    for (const payload of [tsPayload, rustPayload]) {
      expect(evaluationPayloadToResult(payload).errors).toEqual([]);
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "presentResult"), 2);
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "absentResult"), 0);
    }
  }, 30000);

  it("keeps present empty optional collections on the some arm through persistent Rust stdio", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "const xs: number[]? = []",
      "const absent: number[]? = none",
      "const result: number = match xs { none => 1 some items => 2 }",
      "const presentLength: number = match xs { none => -1 some items => items.length }",
      "const absentResult: number = match absent { none => 1 some items => 2 }"
    ].join("\n"));
    const options = optionsFor(fixture);
    expect(fixture.compiled?.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(isRustEligibleFixture(fixture)).toBe(true);

    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = await rustStdio!.evaluate(fixture.elements, options);
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
    for (const payload of [tsPayload, rustPayload]) {
      expect(evaluationPayloadToResult(payload).errors).toEqual([]);
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "result"), 2);
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "presentLength"), 0);
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "absentResult"), 1);
    }
  }, 30000);

  it("matches optional geometry collection binders through persistent Rust stdio", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "point A = coordinate(x: 1, y: 2)",
      "point B = coordinate(x: 3, y: 4)",
      "const points: point[]? = [A, B]",
      "const absent: point[]? = none",
      "const selected: point[] = match points { none => [] some items => items }",
      "const absentSelected: point[] = match absent { none => [A] some items => items }",
      "const presentLength: number = match points { none => -1 some items => items.length }",
      "const absentArm: number = match absent { none => 1 some items => items.length }",
      "line Selected = segment(start: selected[0], end: selected[1])",
      "line AbsentSelected = segment(start: absentSelected[0], end: absentSelected[0])"
    ].join("\n"));
    const options = optionsFor(fixture);
    expect(fixture.compiled?.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(isRustEligibleFixture(fixture)).toBe(true);

    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = await rustStdio!.evaluate(fixture.elements, options);
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
    const selected = fixture.elements.find((element) => element.name === "Selected")!;
    const absentSelected = fixture.elements.find((element) => element.name === "AbsentSelected")!;
    for (const payload of [tsPayload, rustPayload]) {
      const result = evaluationPayloadToResult(payload);
      expect(result.errors).toEqual([]);
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "presentLength"), 2);
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "absentArm"), 1);
      expect(result.computedGeometry.get(selected.id)).toMatchObject({
        kind: "line",
        start: { x: 1, y: 2 },
        end: { x: 3, y: 4 }
      });
      expect(result.computedGeometry.get(absentSelected.id)).toMatchObject({
        kind: "line",
        start: { x: 1, y: 2 },
        end: { x: 1, y: 2 }
      });
    }
  }, 30000);

  it("matches optional nominal-record collection binders through persistent Rust stdio", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "record Pair(x: number, label: string)",
      'const first: Pair = Pair(x: 1, label: "first")',
      'const second: Pair = Pair(x: 2, label: "second")',
      "const pairs: Pair[]? = [first, second]",
      "const absent: Pair[]? = none",
      "const selected: Pair[] = match pairs { none => [] some items => items }",
      "const presentLength: number = match pairs { none => -1 some items => items.length }",
      "const indexedX: number = selected[1].x",
      "const selectedLabel: string = selected[1].label",
      "const absentArm: number = match absent { none => 1 some items => items.length }"
    ].join("\n"));
    const options = optionsFor(fixture);
    expect(fixture.compiled?.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(isRustEligibleFixture(fixture)).toBe(true);

    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = await rustStdio!.evaluate(fixture.elements, options);
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
    for (const payload of [tsPayload, rustPayload]) {
      expect(evaluationPayloadToResult(payload).errors).toEqual([]);
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "presentLength"), 2);
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "indexedX"), 2);
      expect(scalarBindingFor(fixture, payload, "selectedLabel")).toMatchObject({
        status: "ok",
        value: { kind: "string", value: "second" }
      });
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "absentArm"), 1);
    }
  }, 30000);

  it("preserves optional scalar fields selected from nominal-record collections through persistent Rust stdio", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "record R(x: number?)",
      "const first: R = R(x: 7)",
      "const absent: R = R(x: none)",
      "const third: R = R(x: 23)",
      "const xs: R[] = [first, absent, third]",
      "const selected: R = xs[0]",
      "const selectedAbsent: R = xs[1]",
      "const selectedThird: R = xs[2]",
      "const presentResult: number = selected.x ?? 19",
      "const absentResult: number = selectedAbsent.x ?? 19",
      "const laterResult: number = selectedThird.x ?? 19"
    ].join("\n"));
    const options = optionsFor(fixture);
    expect(fixture.compiled?.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(isRustEligibleFixture(fixture)).toBe(true);

    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = await rustStdio!.evaluate(fixture.elements, options);
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
    for (const payload of [tsPayload, rustPayload]) {
      expect(evaluationPayloadToResult(payload).errors).toEqual([]);
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "presentResult"), 7);
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "absentResult"), 19);
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "laterResult"), 23);
    }
  }, 30000);

  it("resolves optional geometry collection length through persistent Rust stdio", async () => {
    const cases: Array<{
      name: string;
      source: string[];
      bindingName: string;
      expected: number;
    }> = [
      {
        name: "absent optional geometry collection coalesces to 17",
        source: [
          "nui 1",
          "const maybe: point[]? = none",
          "const result: number = maybe?.length ?? 17"
        ],
        bindingName: "result",
        expected: 17
      },
      {
        name: "present empty optional geometry collection has length zero",
        source: [
          "nui 1",
          "const maybe: point[]? = []",
          "const result: number? = maybe?.length"
        ],
        bindingName: "result",
        expected: 0
      },
      {
        name: "present one-member optional geometry collection has length one",
        source: [
          "nui 1",
          "point A = coordinate(x: 0, y: 0)",
          "const maybe: point[]? = [A]",
          "const result: number? = maybe?.length"
        ],
        bindingName: "result",
        expected: 1
      },
      {
        name: "non-optional empty geometry collection keeps length zero",
        source: [
          "nui 1",
          "const maybe: point[] = []",
          "const result: number = maybe.length"
        ],
        bindingName: "result",
        expected: 0
      },
      {
        name: "absent optional scalar collection remains none",
        source: [
          "nui 1",
          "const maybe: number[]? = none",
          "const result: number = maybe?.length ?? 17"
        ],
        bindingName: "result",
        expected: 17
      },
      {
        name: "present empty optional scalar collection keeps length zero",
        source: [
          "nui 1",
          "const maybe: number[]? = []",
          "const result: number? = maybe?.length"
        ],
        bindingName: "result",
        expected: 0
      }
    ];

    for (const testCase of cases) {
      const fixture = fixtureFromSource(testCase.source.join("\n"));
      const options = optionsFor(fixture);
      expect(
        fixture.compiled?.diagnostics.filter((diagnostic) => diagnostic.severity === "error"),
        `${testCase.name} must compile without errors`
      ).toEqual([]);
      expect(isRustEligibleFixture(fixture), `${testCase.name} must use the production Rust route`).toBe(true);

      const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
      const rustPayload = await rustStdio!.evaluate(fixture.elements, options);
      expect(normalizeParityPayload(rustPayload), testCase.name).toEqual(normalizeParityPayload(tsPayload));
      expectScalarNumberClose(scalarBindingFor(fixture, tsPayload, testCase.bindingName), testCase.expected);
      expectScalarNumberClose(scalarBindingFor(fixture, rustPayload, testCase.bindingName), testCase.expected);

      const binding = fixture.compiled?.doc.bindingAnalysis?.catalog.bindings.find(
        (candidate) => candidate.kind === "typed" && candidate.name === testCase.bindingName
      );
      if (!binding) throw new Error(`typed binding "${testCase.bindingName}" not found`);
      const rustBinding = rustPayload.computedScalarBindings?.find(
        (candidate) => candidate.bindingId === binding.id
      );
      expect(rustBinding, `${testCase.name} must include the raw Rust binding payload`).toBeDefined();
      expect(rustBinding?.evaluation).toMatchObject({
        status: "ok",
        value: { kind: "number", value: testCase.expected }
      });
    }
  }, 30000);

  it("evaluates optional nested-record fields through TypeScript and persistent Rust", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "record Inner(x: number)",
      "record Box(inner: Inner?)",
      "const inner: Inner = Inner(x: 7)",
      "const direct: Box = Box(inner: Inner(x: 7))",
      "const directX: number? = direct.inner?.x"
    ].join("\n"));
    const options = optionsFor(fixture);
    expect(fixture.compiled?.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(isRustEligibleFixture(fixture)).toBe(true);

    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = await rustStdio!.evaluate(fixture.elements, options);
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
    expect(evaluationPayloadToResult(tsPayload).errors).toEqual([]);
    expect(evaluationPayloadToResult(rustPayload).errors).toEqual([]);
    for (const payload of [tsPayload, rustPayload]) {
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "directX"), 7);
    }
  }, 30000);

  it("matches general optional member chaining for geometry, records, and collections", () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 10, y: 0)",
      "line Baseline = segment(start: A, end: B)",
      "const presentPath: path? = Baseline",
      "const absentPath: path? = none",
      "const presentLength: number? = presentPath?#length",
      "const absentLength: number? = absentPath?#length",
      "record Piece(note: string?, outline: path?)",
      'const presentPiece: Piece? = Piece(note: "present", outline: Baseline)',
      "const absentPiece: Piece? = none",
      "const presentNote: string? = presentPiece?.note",
      "const absentNote: string? = absentPiece?.note",
      'const presentRecord: Piece = Piece(note: "record", outline: Baseline)',
      'const absentRecord: Piece = Piece(note: "record", outline: none)',
      "const presentRecordLength: number? = presentRecord.outline?#length",
      "const absentRecordLength: number? = absentRecord.outline?#length",
      "const presentNumbers: number[]? = [1, 2, 3]",
      "const absentNumbers: number[]? = none",
      "const presentCount: number? = presentNumbers?.length",
      "const absentCount: number? = absentNumbers?.length"
    ].join("\n"), true);
    const options = optionsFor(fixture);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = evaluateWithRustFixture(repoRoot, fixture, parityExecutionOptions("rustFixtureParityBinaryPath"));

    for (const payload of [tsPayload, rustPayload]) {
      expect(evaluationPayloadToResult(payload).errors).toEqual([]);
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "presentLength"), 10);
      expect(scalarBindingFor(fixture, payload, "absentLength")).toMatchObject({ status: "ok", value: { kind: "none" } });
      expect(scalarBindingFor(fixture, payload, "presentNote")).toMatchObject({ status: "ok", value: { kind: "string", value: "present" } });
      expect(scalarBindingFor(fixture, payload, "absentNote")).toMatchObject({ status: "ok", value: { kind: "none" } });
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "presentRecordLength"), 10);
      expect(scalarBindingFor(fixture, payload, "absentRecordLength")).toMatchObject({ status: "ok", value: { kind: "none" } });
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "presentCount"), 3);
      expect(scalarBindingFor(fixture, payload, "absentCount")).toMatchObject({ status: "ok", value: { kind: "none" } });
    }
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
  }, 30000);

  it("matches generalized record geometry and collection projections across TypeScript and Rust", () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "point P = coordinate(x: 3, y: 4)",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 10, y: 0)",
      "line Baseline = segment(start: A, end: B)",
      "record Piece(outline: path, edge: line, points: point[])",
      "const piece: Piece = Piece(outline: polyline(points: [A, B], closed: false), edge: segment(start: A, end: B), points: [A, B])",
      "const outlineLength: number = piece.outline#length",
      "const distance: number = lineDistance(P, piece.edge)",
      "const selectedX: number = piece.points[1]#x"
    ].join("\n"), true);
    const options = optionsFor(fixture);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = evaluateWithRustOptions(repoRoot, fixture.elements, options, parityExecutionOptions("rustFixtureParityBinaryPath"));
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
    expectScalarNumberClose(scalarBindingFor(fixture, tsPayload, "distance"), 4);
    expectScalarNumberClose(scalarBindingFor(fixture, rustPayload, "distance"), 4);
    expectScalarNumberClose(scalarBindingFor(fixture, tsPayload, "outlineLength"), 10);
    expectScalarNumberClose(scalarBindingFor(fixture, rustPayload, "outlineLength"), 10);
    expectScalarNumberClose(scalarBindingFor(fixture, tsPayload, "selectedX"), 10);
    expectScalarNumberClose(scalarBindingFor(fixture, rustPayload, "selectedX"), 10);
  }, 30000);

  it("matches lazy unrequested mapped record field failures across TypeScript and Rust", () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "record Pair(x: number, label: string)",
      'const source: Pair = Pair(x: 2, label: "source")',
      'const labels: string[] = ["valid"]',
      "const pairs: Pair[] = [source]",
      "const mapped: Pair[] = for item in pairs { Pair(x: item.x + 10, label: labels[99]) }",
      "const selected: Pair = mapped[0]",
      "const selectedX: number = selected.x"
    ].join("\n"));
    const options = optionsFor(fixture);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = evaluateWithRustOptions(repoRoot, fixture.elements, options, parityExecutionOptions("rustFixtureParityBinaryPath"));
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
    for (const payload of [tsPayload, rustPayload]) {
      expect(evaluationPayloadToResult(payload).errors).toEqual([]);
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "selectedX"), 12);
    }
  }, 30000);

  it("matches lazy unused source record binder field failures across TypeScript and Rust", () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "record Pair(x: number, label: string)",
      'const labels: string[] = ["valid"]',
      "const source: Pair = Pair(x: 7, label: labels[99])",
      "const pairs: Pair[] = [source]",
      "const offset: number = 1",
      'const mapped: Pair[] = for item in pairs { Pair(x: item.x + offset, label: "mapped") }',
      "const selected: Pair = mapped[0]",
      "const selectedX: number = selected.x"
    ].join("\n"));
    const options = optionsFor(fixture);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = evaluateWithRustOptions(repoRoot, fixture.elements, options, parityExecutionOptions("rustFixtureParityBinaryPath"));
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
    for (const payload of [tsPayload, rustPayload]) {
      expect(evaluationPayloadToResult(payload).errors).toEqual([]);
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "selectedX"), 8);
    }
  }, 30000);

  it("matches collection selector source-order capabilities across TypeScript and Rust", () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "const base: number[] = [2]",
      "const selectedByIndex: number[] = if (base[0] > 0) { [10] } else { [20, 30] }",
      "const indexItem: number = selectedByIndex[0]",
      "const selectedByLength: number[] = if (base.length > 0) { [11] } else { [21, 31] }",
      "const lengthCount: number = selectedByLength.length",
      "const lengthItem: number = selectedByLength[0]",
      "const choices: choice(left, right)[] = [@left]",
      "const selectedByMatch: number[] = match choices[0] { @left => [12] @right => [22, 32] }",
      "const matchItem: number = selectedByMatch[0]",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 10, y: 0)",
      "line AB = segment(start: A, end: B)",
      "const selectedByProperty: point[] = if (AB#length > 0) { [A, B] } else { [A] }",
      "const propertyCount: number = selectedByProperty.length",
      "line PropertyUse = segment(start: selectedByProperty[0], end: selectedByProperty[1])",
      "const selectedByBuiltin: point[] = if (distance(A, B) > 0) { [A, B] } else { [A] }",
      "const builtinCount: number = selectedByBuiltin.length",
      "line BuiltinUse = segment(start: selectedByBuiltin[0], end: selectedByBuiltin[1])"
    ].join("\n"), true);
    const options = optionsFor(fixture);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = evaluateWithRustOptions(repoRoot, fixture.elements, options, parityExecutionOptions("rustFixtureParityBinaryPath"));
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
    for (const name of ["indexItem", "lengthItem", "matchItem"] as const) {
      const expected = name === "indexItem" ? 10 : name === "lengthItem" ? 11 : 12;
      expectScalarNumberClose(scalarBindingFor(fixture, tsPayload, name), expected);
      expectScalarNumberClose(scalarBindingFor(fixture, rustPayload, name), expected);
    }
    expectScalarNumberClose(scalarBindingFor(fixture, tsPayload, "lengthCount"), 1);
    expectScalarNumberClose(scalarBindingFor(fixture, rustPayload, "lengthCount"), 1);
    for (const name of ["propertyCount", "builtinCount"] as const) {
      expectScalarNumberClose(scalarBindingFor(fixture, tsPayload, name), 2);
      expectScalarNumberClose(scalarBindingFor(fixture, rustPayload, name), 2);
    }
    const propertyUse = fixture.elements.find((element) => element.name === "PropertyUse")!;
    const builtinUse = fixture.elements.find((element) => element.name === "BuiltinUse")!;
    for (const result of [evaluationPayloadToResult(tsPayload), evaluationPayloadToResult(rustPayload)]) {
      expect(result.errors).toEqual([]);
      expect(result.computedGeometry.get(propertyUse.id)).toMatchObject({ kind: "line", start: { x: 0, y: 0 }, end: { x: 10, y: 0 } });
      expect(result.computedGeometry.get(builtinUse.id)).toMatchObject({ kind: "line", start: { x: 0, y: 0 }, end: { x: 10, y: 0 } });
    }
  }, 30000);

  it("matches typed dynamic geometry collection indexing across TypeScript and Rust", () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "const index: number = 1",
      "point A = coordinate(x: 1, y: 2)",
      "point B = coordinate(x: 3, y: 4)",
      "const points: point[] = [A, B]",
      "line Selected = segment(start: points[index], end: points[index - 1])"
    ].join("\n"));
    const options = optionsFor(fixture);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = evaluateWithRustOptions(repoRoot, fixture.elements, options, parityExecutionOptions("rustFixtureParityBinaryPath"));
    const ts = evaluationPayloadToResult(tsPayload);
    const rust = evaluationPayloadToResult(rustPayload);
    const selected = fixture.elements.find((element) => element.name === "Selected")!;

    expect(isRustEligibleFixture(fixture)).toBe(true);
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
    expect(ts.errors).toEqual([]);
    expect(rust.errors).toEqual([]);
    for (const result of [ts, rust]) {
      expect(result.computedGeometry.get(selected.id)).toMatchObject({
        kind: "line",
        start: { x: 3, y: 4 },
        end: { x: 1, y: 2 }
      });
    }
  }, 30000);

  it("matches invalid dynamic geometry collection indexes across TypeScript and Rust", () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "const badIndex: number = -1",
      "point A = coordinate(x: 1, y: 2)",
      "const points: point[] = [A]",
      "line Invalid = segment(start: points[badIndex], end: A)"
    ].join("\n"));
    const options = optionsFor(fixture);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = evaluateWithRustOptions(repoRoot, fixture.elements, options, parityExecutionOptions("rustFixtureParityBinaryPath"));
    const ts = evaluationPayloadToResult(tsPayload);
    const rust = evaluationPayloadToResult(rustPayload);
    const invalid = fixture.elements.find((element) => element.name === "Invalid")!;

    expect(isRustEligibleFixture(fixture)).toBe(true);
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
    for (const result of [ts, rust]) {
      expect(result.computedGeometry.get(invalid.id)).toBeUndefined();
      expect(result.errors).toEqual(expect.arrayContaining([
        expect.objectContaining({ message: expect.stringContaining("evaluation-collection-index-invalid") })
      ]));
    }
  }, 30000);

  describe("SAY-491 computed geometry value publication", () => {
    it("publishes the selected carried map member with its canonical occurrence exactly once", async () => {
      const fixture = fixtureFromSource([
        "nui 1",
        "const source: point[] = [(1, 2)]",
        "for i in range(min: 0, max: 0, step: 1) carry a: point[] = source {",
        "  const mapped: point[] = for item in a { coordinate(x: item#x + 1, y: item#y) }",
        "  next a = mapped",
        "}",
        "line Use = segment(start: a[0], end: (0, 0))"
      ].join("\n"), true);
      expect(fixture.compiled?.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
      const options = optionsFor(fixture);
      expect(isRustEligibleFixture(fixture)).toBe(true);

      const expectedOccurrence = compilerMappedGeometryValueOccurrence(fixture, "mapped", 0, 0);
      const key = geometryValueOccurrenceKey(expectedOccurrence);
      const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
      const rustPayload = await rustStdio!.evaluate(fixture.elements, options);
      const entriesFor = (payload: typeof tsPayload) => (payload.computedGeometryValues ?? [])
        .filter((entry) => geometryValueOccurrenceKey(entry.occurrence) === key);

      expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
      expect(entriesFor(tsPayload)).toHaveLength(1);
      expect(entriesFor(rustPayload)).toHaveLength(1);
      expect(entriesFor(rustPayload)[0]).toEqual({
        occurrence: expectedOccurrence,
        value: { kind: "point", x: 2, y: 2 }
      });
      const use = fixture.elements.find((element) => element.name === "Use")!;
      for (const payload of [tsPayload, rustPayload]) {
        const result = evaluationPayloadToResult(payload);
        expect(result.computedGeometry.get(use.id)).toMatchObject({
          kind: "line",
          start: { x: 2, y: 2 },
          end: { x: 0, y: 0 }
        });
        expect(result.computedGeometryValues?.get(key)).toEqual(entriesFor(payload)[0]);
      }
    }, 30000);

    it("preserves the static mapped occurrence identity and program order", async () => {
      const fixture = fixtureFromSource([
        "nui 1",
        "const source: point[] = [(1, 2)]",
        "const mapped: point[] = for item in source { coordinate(x: item#x + 1, y: item#y) }",
        "line Use = segment(start: mapped[0], end: (0, 0))"
      ].join("\n"), true);
      const options = optionsFor(fixture);
      expect(isRustEligibleFixture(fixture)).toBe(true);
      const expectedOccurrence = compilerMappedGeometryValueOccurrence(fixture, "mapped", 0);
      const staticProgramOccurrences = (options.geometryValueProgram ?? [])
        .filter((entry) => entry.occurrence.sourceStatementId === expectedOccurrence.sourceStatementId)
        .map((entry) => entry.occurrence);
      expect(staticProgramOccurrences).toEqual([expectedOccurrence]);

      const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
      const rustPayload = await rustStdio!.evaluate(fixture.elements, options);
      expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
      for (const payload of [tsPayload, rustPayload]) {
        const entries = payload.computedGeometryValues ?? [];
        expect(entries.map((entry) => entry.occurrence)).toEqual(staticProgramOccurrences);
        expect(entries[0]?.value).toEqual({ kind: "point", x: 2, y: 2 });
      }
    }, 30000);

    it("does not publish an unselected carried map member", async () => {
      const fixture = fixtureFromSource([
        "nui 1",
        "const source: point[] = [(1, 2), (3, 4)]",
        "for i in range(min: 0, max: 0, step: 1) carry a: point[] = source {",
        "  const mapped: point[] = for item in a { coordinate(x: item#x + 1, y: item#y) }",
        "  next a = mapped",
        "}",
        "line Use = segment(start: a[0], end: (0, 0))"
      ].join("\n"), true);
      const options = optionsFor(fixture);
      expect(isRustEligibleFixture(fixture)).toBe(true);
      const selected = compilerMappedGeometryValueOccurrence(fixture, "mapped", 0, 0);
      const unselected = compilerMappedGeometryValueOccurrence(fixture, "mapped", 1, 0);
      const selectedKey = geometryValueOccurrenceKey(selected);
      const unselectedKey = geometryValueOccurrenceKey(unselected);
      const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
      const rustPayload = await rustStdio!.evaluate(fixture.elements, options);
      const entriesFor = (payload: typeof tsPayload) => payload.computedGeometryValues ?? [];

      expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
      for (const payload of [tsPayload, rustPayload]) {
        const entries = entriesFor(payload);
        expect(entries).toHaveLength(1);
        expect(entries.map((entry) => geometryValueOccurrenceKey(entry.occurrence))).toEqual([selectedKey]);
        expect(entries.some((entry) => geometryValueOccurrenceKey(entry.occurrence) === unselectedKey)).toBe(false);
        expect(payload.geometryValueErrors ?? []).toEqual([]);
      }
    }, 30000);

    it("deduplicates repeated selections and retains distinct selected member identities in stable order", async () => {
      const fixture = fixtureFromSource([
        "nui 1",
        "const source: point[] = [(1, 2), (3, 4)]",
        "for i in range(min: 0, max: 0, step: 1) carry a: point[] = source {",
        "  const mapped: point[] = for item in a { coordinate(x: item#x + 1, y: item#y) }",
        "  next a = mapped",
        "}",
        "line Repeat = segment(start: a[0], end: a[0])",
        "line First = segment(start: a[0], end: (0, 0))",
        "line Second = segment(start: a[1], end: (0, 0))"
      ].join("\n"), true);
      const options = optionsFor(fixture);
      expect(isRustEligibleFixture(fixture)).toBe(true);
      const expectedOccurrences = [
        compilerMappedGeometryValueOccurrence(fixture, "mapped", 0, 0),
        compilerMappedGeometryValueOccurrence(fixture, "mapped", 1, 0)
      ];
      const expectedKeys = expectedOccurrences.map(geometryValueOccurrenceKey);
      const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
      const rustPayload = await rustStdio!.evaluate(fixture.elements, options);
      const repeatedRustPayload = await rustStdio!.evaluate(fixture.elements, options);

      expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
      expect(repeatedRustPayload.computedGeometryValues).toEqual(rustPayload.computedGeometryValues);
      for (const payload of [tsPayload, rustPayload]) {
        const entries = payload.computedGeometryValues ?? [];
        expect(entries.map((entry) => geometryValueOccurrenceKey(entry.occurrence))).toEqual(expectedKeys);
        expect(entries.filter((entry) => geometryValueOccurrenceKey(entry.occurrence) === expectedKeys[0])).toHaveLength(1);
        expect(entries.filter((entry) => geometryValueOccurrenceKey(entry.occurrence) === expectedKeys[1])).toHaveLength(1);
      }
      const first = fixture.elements.find((element) => element.name === "First")!;
      const second = fixture.elements.find((element) => element.name === "Second")!;
      for (const payload of [tsPayload, rustPayload]) {
        const result = evaluationPayloadToResult(payload);
        expect(result.computedGeometry.get(first.id)).toMatchObject({ start: { x: 2, y: 2 } });
        expect(result.computedGeometry.get(second.id)).toMatchObject({ start: { x: 4, y: 4 } });
      }
    }, 30000);

    it("preserves selected carried construction errors without publishing a failed value", async () => {
      const fixture = fixtureFromSource([
        "nui 1",
        "line H = segment(start: (0, 0), end: (10, 0))",
        "line V = segment(start: (3, -5), end: (3, 5))",
        "const source: point[] = [(-1, 0), (0, 0)]",
        "for i in range(min: 0, max: 0, step: 1) carry a: point[] = source {",
        "  const mapped: point[] = for item in a { intersection(line1: H, line2: V, index: item#x) }",
        "  next a = mapped",
        "}",
        "line Use = segment(start: a[0], end: (0, 0))"
      ].join("\n"), true);
      const options = optionsFor(fixture);
      expect(isRustEligibleFixture(fixture)).toBe(true);
      const failedOccurrence = compilerMappedGeometryValueOccurrence(fixture, "mapped", 0, 0);
      const failedKey = geometryValueOccurrenceKey(failedOccurrence);
      const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
      const rustPayload = await rustStdio!.evaluate(fixture.elements, options);

      expect(tsPayload.geometryValueErrors).toEqual(rustPayload.geometryValueErrors);
      expect(tsPayload.geometryValueErrors).toEqual([{
        occurrence: failedOccurrence,
        message: "intersection geometry value index must be a finite non-negative integer."
      }]);
      for (const payload of [tsPayload, rustPayload]) {
        expect((payload.computedGeometryValues ?? []).some(
          (entry) => geometryValueOccurrenceKey(entry.occurrence) === failedKey
        )).toBe(false);
        expect(evaluationPayloadToResult(payload).computedGeometryValues?.has(failedKey)).toBe(false);
      }
    }, 30000);
  });

  it.each(fixtureNames)("%s matches the TypeScript reference payload", (name: string) => {
    const fixture = readParityFixture(repoRoot, name);
    const options = optionsFor(fixture);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = evaluateWithRustFixture(repoRoot, fixture, parityExecutionOptions("rustFixtureParityBinaryPath"));

    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));

    // Independent coordinate and terminal-text oracles for the migrated
    // scalar carry initializer and update, not just agreement between engines.
    if (name === "nui1-typed-geometry-properties.nui" || name === "nui1-linear-mutation-terminal.nui") {
      const outputName = name === "nui1-typed-geometry-properties.nui" ? "C" : "Label";
      const output = fixture.elements.find(element => element.name === outputName);
      if (!output) throw new Error(`missing carry oracle output ${outputName}`);
      for (const payload of [tsPayload, rustPayload]) {
        const evaluated = evaluationPayloadToResult(payload);
        expect(evaluated.errors).toEqual([]);
        expect(evaluated.computedGeometry.get(output.id)).toMatchObject(outputName === "C"
          ? { kind: "point", x: 15, y: 0 }
          : { kind: "text", text: "new 7" });
      }
    }

    if (!isCurrentReleaseFixture(name)) return;
    expect(isRustEligibleFixture(fixture), `${name} must use the production Rust route`).toBe(true);
    expect(normalizeParityPayload(runtimeDiagnosticsFor(fixture, rustPayload))).toEqual(
      normalizeParityPayload(runtimeDiagnosticsFor(fixture, tsPayload))
    );
  }, 30000);

  it("matches the descending range fixture through the production evaluation stdio process", async () => {
    const fixture = readParityFixture(repoRoot, "nui1-statement-for-descending-range.nui");
    const options = optionsFor(fixture);
    expect(isRustEligibleFixture(fixture)).toBe(true);

    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const independentRust = createRustStdioParityClient(repoRoot, parityExecutionOptions("rustStdioParityBinaryPath"));
    const rustPayload = await (async () => {
      try {
        return await independentRust.evaluate(fixture.elements, options);
      } finally {
        independentRust.dispose();
      }
    })();
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));

    const tsResult = evaluationPayloadToResult(tsPayload);
    const rustResult = evaluationPayloadToResult(rustPayload);
    for (const result of [tsResult, rustResult]) {
      expect(result.errors).toEqual(expect.arrayContaining([
        expect.objectContaining({ message: expect.stringContaining("min は max 以下") })
      ]));
      expect(result.forGroupGeneratedRows).toEqual([]);
      expect(result.computedGeometry.size).toBe(0);
    }

    const tsRuntimeDiagnostics = runtimeDiagnosticsFor(fixture, tsPayload);
    const rustRuntimeDiagnostics = runtimeDiagnosticsFor(fixture, rustPayload);
    if (tsRuntimeDiagnostics.length > 0 || rustRuntimeDiagnostics.length > 0) {
      expect(normalizeParityPayload(rustRuntimeDiagnostics)).toEqual(
        normalizeParityPayload(tsRuntimeDiagnostics)
      );
    }
  }, 30000);

  it("preserves mapped collection carry environments through persistent Node-to-Rust stdio", async () => {
    const evaluateBoth = async (source: string) => {
      const fixture = fixtureFromSource(source);
      expect(fixture.compiled?.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
      const options = optionsFor(fixture);
      expect(isRustEligibleFixture(fixture)).toBe(true);
      const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
      const rustPayload = await rustStdio!.evaluate(fixture.elements, options);
      expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
      return { fixture, tsPayload, rustPayload };
    };

    const exact = await evaluateBoth([
      "nui 1",
      "const nums: number[] = [2]",
      "for i in range(min: 0, max: 0, step: 1) carry a: number[] = [0] {",
      "  const mapped: number[] = for x in nums { i }",
      "  next a = mapped",
      "}",
      "const result: number = a[0]"
    ].join("\n"));
    for (const payload of [exact.tsPayload, exact.rustPayload]) {
      expect(evaluationPayloadToResult(payload).errors).toEqual([]);
      expect(scalarBindingFor(exact.fixture, payload, "result")).toMatchObject({
        status: "ok",
        value: { kind: "number", value: 0 }
      });
    }

    const multiIteration = await evaluateBoth([
      "nui 1",
      "const nums: number[] = [2, 4]",
      "for i in range(min: 0, max: 2, step: 1) carry state: number = 10 carry values: number[] = [0] {",
      "  const offset: number = i + 10",
      "  const mapped: number[] = for x in nums { state + i + offset + x }",
      "  next state = state + 100",
      "  next values = mapped",
      "}",
      "const first: number = values[0]",
      "const second: number = values[1]",
      "const length: number = values.length",
      "const finalState: number = state"
    ].join("\n"));
    for (const payload of [multiIteration.tsPayload, multiIteration.rustPayload]) {
      expect(evaluationPayloadToResult(payload).errors).toEqual([]);
      expectScalarNumberClose(scalarBindingFor(multiIteration.fixture, payload, "first"), 226);
      expectScalarNumberClose(scalarBindingFor(multiIteration.fixture, payload, "second"), 228);
      expectScalarNumberClose(scalarBindingFor(multiIteration.fixture, payload, "length"), 2);
      expectScalarNumberClose(scalarBindingFor(multiIteration.fixture, payload, "finalState"), 310);
    }
  }, 30000);

  it("executes collection-backed statement-for loops through the persistent Rust stdio boundary", async () => {
    const normalizeModuleCarryPayload = (payload: unknown): unknown => {
      const normalized = normalizeParityPayload(payload);
      if (!normalized || typeof normalized !== "object" || Array.isArray(normalized)) return normalized;
      const sortEntries = (value: unknown, key: string) => Array.isArray(value)
        ? [...value].sort((left, right) => String((left as Record<string, unknown>)[key]).localeCompare(String((right as Record<string, unknown>)[key])))
        : value;
      const record = normalized as Record<string, unknown>;
      return {
        ...record,
        computedScalarBindings: sortEntries(record.computedScalarBindings, "bindingId"),
        computedScalarBindingVersions: sortEntries(record.computedScalarBindingVersions, "versionId")
      };
    };
    const evaluateSource = async (source: string, sortModuleScalarOutputs = false) => {
      const fixture = fixtureFromSource(source, true);
      const options = optionsFor(fixture);
      expect(isRustEligibleFixture(fixture)).toBe(true);
      const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
      const rustPayload = await rustStdio!.evaluate(fixture.elements, options);
      const normalize = sortModuleScalarOutputs ? normalizeModuleCarryPayload : normalizeParityPayload;
      expect(normalize(rustPayload)).toEqual(normalize(tsPayload));
      return {
        fixture,
        options,
        tsPayload,
        rustPayload,
        ts: evaluationPayloadToResult(tsPayload),
        rust: evaluationPayloadToResult(rustPayload)
      };
    };

    const strings = await evaluateSource([
      "nui 1",
      'const items: string[] = ["a", "b"]',
      'for item in items carry last: string = "" {',
      "  next last = item",
      "  point Mark = coordinate(x: 0, y: 0)",
      "}",
      "const result: string = last"
    ].join("\n"));
    for (const result of [strings.ts, strings.rust]) {
      expect(result.errors).toEqual([]);
      expect(scalarBindingFor(strings.fixture, result === strings.ts ? strings.tsPayload : strings.rustPayload, "result"))
        .toMatchObject({ status: "ok", type: { kind: "string" }, value: { kind: "string", value: "b" } });
    }
    const stringLoop = strings.fixture.elements.find((element) => element.type === "forGroup")!;
    const markRows = strings.ts.forGroupGeneratedRows?.filter((row) => row.forGroupId === stringLoop.id) ?? [];
    expect(markRows.map((row) => row.iterationIndex)).toEqual([0, 1]);
    expect(markRows.map((row) => row.variableValue)).toEqual([0, 1]);
    expect(markRows.every((row) => row.occurrencePath.at(-1)?.iterationIndex === row.iterationIndex)).toBe(true);

    const geometry = await evaluateSource([
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 2, y: 0)",
      "const items: point[] = [A, B]",
      "for item in items carry cursor: point = A {",
      "  next cursor = item",
      "}",
      "const result: number = cursor#x"
    ].join("\n"));
    for (const result of [geometry.ts, geometry.rust]) {
      expect(result.errors).toEqual([]);
      const payload = result === geometry.ts ? geometry.tsPayload : geometry.rustPayload;
      expectScalarNumberClose(scalarBindingFor(geometry.fixture, payload, "result"), 2);
    }

    const empty = await evaluateSource([
      "nui 1",
      "const items: number[] = []",
      "for item in items carry total: number = 7 {",
      "  next total = total + 1",
      "  point Mark = coordinate(x: 0, y: 0)",
      "}",
      "const result: number = total"
    ].join("\n"));
    for (const result of [empty.ts, empty.rust]) {
      expect(result.errors).toEqual([]);
      const payload = result === empty.ts ? empty.tsPayload : empty.rustPayload;
      expectScalarNumberClose(scalarBindingFor(empty.fixture, payload, "result"), 7);
      const loop = empty.fixture.elements.find((element) => element.type === "forGroup")!;
      expect(result.forGroupGeneratedRows?.filter((row) => row.forGroupId === loop.id) ?? []).toEqual([]);
      expect([...result.computedGeometry.keys()].some((id) => id.includes(`@${loop.id}:`))).toBe(false);
    }

    const emptyModule = await evaluateSource([
      "nui 1",
      "module M() {",
      "  const items: number[] = []",
      "  for item in items carry total: number = 7 {",
      "    next total = total + 1",
      "    point Mark = coordinate(x: 0, y: 0)",
      "  }",
      "  const output: number = total",
      "  export { output: output }",
      "}",
      "instance A = M()",
      "const result: number = A.output"
    ].join("\n"));
    for (const [result, payload] of [
      [emptyModule.ts, emptyModule.tsPayload],
      [emptyModule.rust, emptyModule.rustPayload]
    ] as const) {
      expect(result.errors).toEqual([]);
      expectScalarNumberClose(scalarBindingFor(emptyModule.fixture, payload, "result"), 7);
      expect(result.forGroupGeneratedRows).toEqual([]);
    }
    const emptyModuleCarry = [...(emptyModule.fixture.compiled?.doc.bindingVersions?.immutableForGroups?.values() ?? [])]
      .flatMap((plan) => plan.carries)[0];
    if (!emptyModuleCarry?.nextBindingId) throw new Error("expected the compiled Module carry next binding identity");
    const emptyModuleInput = buildRustEvaluationInput(emptyModule.fixture.elements, emptyModule.options);
    const serializedEmptyModuleCarries = emptyModuleInput.bindingVersions?.immutableForGroups?.flatMap((plan) => plan.carries) ?? [];
    expect(serializedEmptyModuleCarries).toHaveLength(1);
    expect(serializedEmptyModuleCarries[0]).toMatchObject({
      bindingId: emptyModuleCarry.bindingId,
      nextBindingId: emptyModuleCarry.nextBindingId
    });

    const rootCarry = await evaluateSource([
      "nui 1",
      "for i in range(min: 0, max: 2, step: 1) carry total: number = 0 {",
      "  next total = total + 1",
      "}",
      "const result: number = total"
    ].join("\n"));
    const rootCarryPlan = [...(rootCarry.fixture.compiled?.doc.bindingVersions?.immutableForGroups?.values() ?? [])]
      .flatMap((plan) => plan.carries)[0];
    if (!rootCarryPlan?.nextBindingId) throw new Error("expected the root carry next binding identity");
    expect(rootCarryPlan.nextBindingId).toMatch(/^binding:next:/);
    const rootCarryInput = buildRustEvaluationInput(rootCarry.fixture.elements, rootCarry.options);
    const serializedRootCarry = rootCarryInput.bindingVersions?.immutableForGroups?.flatMap((plan) => plan.carries)[0];
    expect(serializedRootCarry).toMatchObject({
      bindingId: rootCarryPlan.bindingId,
      nextBindingId: rootCarryPlan.nextBindingId
    });
    for (const [result, payload] of [
      [rootCarry.ts, rootCarry.tsPayload],
      [rootCarry.rust, rootCarry.rustPayload]
    ] as const) {
      expect(result.errors).toEqual([]);
      expectScalarNumberClose(scalarBindingFor(rootCarry.fixture, payload, "result"), 3);
    }

    const moduleCarry = await evaluateSource([
      "nui 1",
      "module M(start: number) {",
      "  const items: number[] = [0, 1, 2]",
      "  for item in items carry total: number = start {",
      "    next total = total + 1",
      "    point Mark = coordinate(x: start, y: 0)",
      "  }",
      "  const output: number = total",
      "  export { output: output }",
      "}",
      "instance A = M(start: 5)",
      "instance B = M(start: 20)",
      "const resultA: number = A.output",
      "const resultB: number = B.output"
    ].join("\n"), true);
    const moduleCarryPlans = [...(moduleCarry.fixture.compiled?.doc.bindingVersions?.immutableForGroups?.values() ?? [])]
      .flatMap((plan) => plan.carries);
    expect(moduleCarryPlans).toHaveLength(2);
    expect(moduleCarryPlans.every((carry) => carry.bindingId.startsWith("module-binding:") && carry.nextBindingId?.startsWith("module-binding:"))).toBe(true);
    expect(moduleCarryPlans.every((carry) => Number.isInteger(carry.nextSourceOrder) && carry.nextSourceOrder >= 0)).toBe(true);
    expect(new Set(moduleCarryPlans.map((carry) => carry.bindingId)).size).toBe(2);
    expect(new Set(moduleCarryPlans.map((carry) => carry.nextBindingId)).size).toBe(2);
    const moduleCarryInput = buildRustEvaluationInput(moduleCarry.fixture.elements, moduleCarry.options);
    const serializedModuleCarryPlans = moduleCarryInput.bindingVersions?.immutableForGroups?.flatMap((plan) => plan.carries) ?? [];
    expect(serializedModuleCarryPlans).toHaveLength(2);
    const identityPairs = (carries: typeof moduleCarryPlans) => new Set(carries.map((carry) =>
      JSON.stringify([carry.bindingId, carry.nextBindingId])
    ));
    expect(identityPairs(serializedModuleCarryPlans)).toEqual(identityPairs(moduleCarryPlans));
    expect(serializedModuleCarryPlans.map(({ bindingId, nextBindingId, nextSourceOrder }) =>
      JSON.stringify([bindingId, nextBindingId, nextSourceOrder])
    ).sort()).toEqual(moduleCarryPlans.map(({ bindingId, nextBindingId, nextSourceOrder }) =>
      JSON.stringify([bindingId, nextBindingId, nextSourceOrder])
    ).sort());

    const moduleInstances = moduleCarry.fixture.compiled?.doc.moduleSemanticAnalysis?.instances
      .filter((instance) => instance.name === "A" || instance.name === "B") ?? [];
    const loopForInstance = (name: string) => {
      const instance = moduleInstances.find((candidate) => candidate.name === name);
      if (!instance) throw new Error(`missing Module instance ${name}`);
      const loop = moduleCarry.fixture.elements.find((element) => element.type === "forGroup" &&
        moduleCarry.options.moduleMaterialization?.originByRuntimeElementId.get(element.id)?.instancePath.includes(instance.statementId));
      if (!loop || loop.type !== "forGroup") throw new Error(`missing materialized carry loop for ${name}`);
      return loop;
    };
    const moduleRowsFor = (result: ReturnType<typeof evaluationPayloadToResult>, loopId: string) =>
      result.forGroupGeneratedRows?.filter((row) => row.forGroupId === loopId && row.elementName.endsWith("Mark")) ?? [];
    const markCoordinates = (result: ReturnType<typeof evaluationPayloadToResult>, loopId: string) =>
      moduleRowsFor(result, loopId).map((row) => {
        const geometry = result.computedGeometry.get(row.generatedElementId);
        if (geometry?.kind !== "point") throw new Error("generated Module Mark must have point geometry");
        return [row.iterationIndex, geometry.x, geometry.y];
      });
    const loopA = loopForInstance("A");
    const loopB = loopForInstance("B");
    const carryForLoop = (loopId: string) => {
      const owner = moduleCarry.options.moduleForGroupExecutionOwnerByElementId?.get(loopId);
      if (!owner) throw new Error(`missing Module carry owner for ${loopId}`);
      const plan = moduleCarry.fixture.compiled?.doc.bindingVersions?.immutableForGroups?.get(owner.ownerStatementId);
      if (!plan?.carries[0]) throw new Error(`missing Module carry plan for ${loopId}`);
      return plan.carries[0];
    };
    const carryA = carryForLoop(loopA.id);
    const carryB = carryForLoop(loopB.id);
    for (const [loop, carry] of [[loopA, carryA], [loopB, carryB]] as const) {
      const projectedOwner = moduleCarry.options.moduleForGroupExecutionOwnerByElementId?.get(loop.id);
      if (!projectedOwner) throw new Error(`missing projected owner for ${loop.id}`);
      const graphOwner = moduleCarry.options.bindingVersions?.versions
        .flatMap((version) => version.control.ownerChain)
        .find((owner) => owner.kind === "forGroup" && owner.ownerStatementId === projectedOwner.ownerStatementId);
      const moduleGraphOwner = moduleCarry.options.bindingVersions?.moduleForGroupExecutionOwnersByStatementId?.get(projectedOwner.ownerStatementId);
      const plan = moduleCarry.options.bindingVersions?.immutableForGroups?.get(projectedOwner.ownerStatementId);
      if (!moduleGraphOwner || !plan?.executionOwner) throw new Error(`missing graph execution owner for ${loop.id}`);
      expect(projectedOwner).toMatchObject(moduleGraphOwner);
      if (graphOwner?.kind === "forGroup") expect(moduleGraphOwner).toMatchObject(graphOwner);
      expect(plan?.carries).toContainEqual(expect.objectContaining({ bindingId: carry.bindingId }));
      expect(carry.nextSourceOrder).toBeLessThan(plan.executionOwner.exitSourceOrder);
      expect(plan.executionOwner).toMatchObject({
        scopeId: moduleGraphOwner.scopeId,
        exitSourceOrder: moduleGraphOwner.exitSourceOrder,
        iterationBindingId: moduleGraphOwner.iterationBindingId
      });
    }
    const sourceCarry = moduleCarry.fixture.compiled?.doc.moduleSemanticAnalysis?.definitions
      .find((definition) => definition.name === "M")?.immutableCarries?.[0];
    if (!sourceCarry) throw new Error("missing canonical Module source carry");
    for (const [loop, carry] of [[loopA, carryA], [loopB, carryB]] as const) {
      const instancePath = moduleCarry.options.moduleMaterialization?.originByRuntimeElementId.get(loop.id)?.instancePath;
      if (!instancePath) throw new Error(`missing Module instance path for ${loop.id}`);
      expect(carry.bindingId).toBe(moduleCarryBindingIdFor(instancePath, sourceCarry.bindingId));
      expect(carry.nextBindingId).toBe(moduleCarryBindingIdFor(
        instancePath,
        `binding:next:${sourceCarry.statementId}:${sourceCarry.nextStatementIndex}`
      ));
    }
    expect(carryA.bindingId).not.toBe(carryB.bindingId);
    expect(carryA.nextBindingId).not.toBe(carryB.nextBindingId);
    for (const [result, payload] of [
      [moduleCarry.ts, moduleCarry.tsPayload],
      [moduleCarry.rust, moduleCarry.rustPayload]
    ] as const) {
      expect(result.errors).toEqual([]);
      expectScalarNumberClose(scalarBindingFor(moduleCarry.fixture, payload, "resultA"), 8);
      expectScalarNumberClose(scalarBindingFor(moduleCarry.fixture, payload, "resultB"), 23);
      expect(markCoordinates(result, loopA.id)).toEqual([[0, 5, 0], [1, 5, 0], [2, 5, 0]]);
      expect(markCoordinates(result, loopB.id)).toEqual([[0, 20, 0], [1, 20, 0], [2, 20, 0]]);
    }

    const gated = await evaluateSource([
      "nui 1",
      "const items: number[] = [1, 2]", "layer HiddenLayer",
      "for item in items {",
      "  point Hidden in HiddenLayer = coordinate(x: 0, y: 0)",
      "}"
    ].join("\n"));
    for (const result of [gated.ts, gated.rust]) {
      expect(result.errors).toEqual([]);
      const loop = gated.fixture.elements.find((element) => element.type === "forGroup")!;
      const hiddenRows = result.forGroupGeneratedRows?.filter((row) =>
        row.forGroupId === loop.id && row.elementName.endsWith("Hidden")
      ) ?? [];
      expect(hiddenRows).toHaveLength(2);
      expect(hiddenRows.every((row) => result.computedGeometry.has(row.generatedElementId))).toBe(true);
      const compiled=gated.fixture.compiled!.doc;
      const layers=projectCanvasLayerPresentation({compiledDocument:compiled,elements:gated.fixture.elements,evaluation:result});
      const hidden=projectCanvasLayerPresentation({compiledDocument:compiled,elements:gated.fixture.elements,evaluation:result,hiddenLayerIds:new Set([layers.layers.find(l=>l.name==="HiddenLayer")!.id])});
      const ids=canvasLayerVisibleElementIds(result.effectiveVisibleElementIds!,hidden);
      expect(hiddenRows.some(row=>ids.has(row.generatedElementId))).toBe(false);
    }

    const nested = await evaluateSource([
      "nui 1",
      "const outerItems: number[] = [7, 8]",
      'const innerItems: string[] = ["a", "b"]',
      "for outer in outerItems {",
      "  for inner in innerItems {",
      "    point Mark = coordinate(x: 0, y: 0)",
      "  }",
      "}"
    ].join("\n"));
    for (const result of [nested.ts, nested.rust]) {
      expect(result.errors).toEqual([]);
      const markRows = result.forGroupGeneratedRows?.filter((row) => row.elementName.endsWith("Mark")) ?? [];
      expect(markRows).toHaveLength(4);
      expect(markRows.map((row) => row.iterationIndex)).toEqual([0, 1, 0, 1]);
      expect(markRows.every((row) => row.occurrencePath.length === 2)).toBe(true);
    }

    const moduleCollections = await evaluateSource([
      "nui 1",
      "module M(first: number, second: number, word: string) {",
      "  const numbers: number[] = [first, second]",
      "  const words: string[] = [word, \"tail\"]",
      "  for item in numbers {",
      "    const value: number = item",
      "    point Mark = coordinate(x: value, y: 0)",
      "  }",
      '  for item in words {',
      '    text WordItem = label(text: "${item}", anchor: none, size: 3)',
      "  }",
      "}",
      "instance First = M(first: 2, second: 4, word: \"a\")",
      "instance Second = M(first: 7, second: 9, word: \"x\")"
    ].join("\n"));
    const moduleAnalysis = moduleCollections.fixture.compiled?.doc.moduleSemanticAnalysis;
    const moduleOptions = optionsFor(moduleCollections.fixture);
    expect(isRustEligibleFixture(moduleCollections.fixture)).toBe(true);
    const moduleLoops = moduleCollections.fixture.elements.filter((element) => element.type === "forGroup");
    const moduleLoopFor = (instanceName: string, elementKind: "number" | "string") => {
      const instance = moduleAnalysis?.instances.find((candidate) => candidate.name === instanceName);
      const loop = moduleLoops.find((element) => element.type === "forGroup" &&
        element.iterationElementValueType?.kind === elementKind &&
        instance !== undefined && moduleOptions.moduleMaterialization?.originByRuntimeElementId.get(element.id)?.instancePath.includes(instance.statementId)
      );
      if (!loop || loop.type !== "forGroup") throw new Error(`missing ${elementKind} loop for Module instance ${instanceName}`);
      return loop;
    };
    const firstNumberLoop = moduleLoopFor("First", "number");
    const secondNumberLoop = moduleLoopFor("Second", "number");
    const firstStringLoop = moduleLoopFor("First", "string");
    const secondStringLoop = moduleLoopFor("Second", "string");
    expect([...moduleOptions.moduleForGroupExecutionOwnerByElementId!.keys()].sort()).toEqual(moduleLoops.map((loop) => loop.id).sort());
    for (const owner of moduleOptions.moduleForGroupExecutionOwnerByElementId!.values()) {
      const graphOwner = moduleOptions.bindingVersions?.versions
        .flatMap((version) => version.control.ownerChain)
        .find((candidate) => candidate.kind === "forGroup" && candidate.ownerStatementId === owner.ownerStatementId);
      const moduleGraphOwner = moduleOptions.bindingVersions?.moduleForGroupExecutionOwnersByStatementId?.get(owner.ownerStatementId);
      expect(moduleGraphOwner).toBeDefined();
      expect(moduleGraphOwner).toMatchObject({
        scopeId: owner.scopeId,
        exitSourceOrder: owner.exitSourceOrder,
        iterationBindingId: owner.iterationBindingId
      });
      if (graphOwner?.kind === "forGroup") expect(moduleGraphOwner).toMatchObject(graphOwner);
    }
    expect(new Set([firstNumberLoop.iterationSourceValueId, secondNumberLoop.iterationSourceValueId]).size).toBe(2);
    expect(new Set([firstStringLoop.iterationSourceValueId, secondStringLoop.iterationSourceValueId]).size).toBe(2);
    for (const result of [moduleCollections.ts, moduleCollections.rust]) {
      expect(result.errors).toEqual([]);
      const pointValues = (loopId: string) => (result.forGroupGeneratedRows ?? [])
        .filter((row) => row.forGroupId === loopId)
        .map((row) => result.computedGeometry.get(row.generatedElementId))
        .map((geometry) => {
          if (geometry?.kind !== "point") throw new Error("expected generated Module point geometry");
          return geometry.x;
        });
      const textValues = (loopId: string) => (result.forGroupGeneratedRows ?? [])
        .filter((row) => row.forGroupId === loopId)
        .map((row) => result.computedGeometry.get(row.generatedElementId))
        .map((geometry) => {
          if (geometry?.kind !== "text") throw new Error("expected generated Module text geometry");
          return geometry.text;
        });
      expect(pointValues(firstNumberLoop.id)).toEqual([2, 4]);
      expect(pointValues(secondNumberLoop.id)).toEqual([7, 9]);
      expect(textValues(firstStringLoop.id)).toEqual(["a", "tail"]);
      expect(textValues(secondStringLoop.id)).toEqual(["x", "tail"]);
    }

    const unavailableSource = await evaluateSource([
      "nui 1",
      "const controller: boolean = true",
      'const items: string[] = if (controller) { other } else { ["a"] }',
      "const other: string[] = items",
      'for item in items carry last: string = "seed" {',
      "  next last = item",
      "}",
      "const result: string = last"
    ].join("\n"));
    for (const result of [unavailableSource.ts, unavailableSource.rust]) {
      expect(result.errors.some((error) => error.message.includes("collection iteration source"))).toBe(true);
      expect(result.errors.every((error) => !error.message.includes("min は max 以下"))).toBe(true);
    }

    const unavailableMember = await evaluateSource([
      "nui 1",
      "point Seed = coordinate(x: 0, y: 0)",
      "point Missing = coordinate(x: 10 / 0, y: 0)",
      "const items: point[] = [Missing]",
      "for item in items carry cursor: point = Seed {",
      "  next cursor = item",
      "}",
      "const result: number = cursor#x"
    ].join("\n"));
    for (const result of [unavailableMember.ts, unavailableMember.rust]) {
      const payload = result === unavailableMember.ts
        ? unavailableMember.tsPayload
        : unavailableMember.rustPayload;
      expect(runtimeDiagnosticsFor(unavailableMember.fixture, payload)).toEqual(expect.arrayContaining([
        expect.objectContaining({ code: "evaluation-geometry-property-unavailable", origin: "runtime" })
      ]));
      expect(result.errors.some((error) => error.message.includes("collection iteration source"))).toBe(false);
      expect(result.errors.every((error) => !error.message.includes("min は max 以下"))).toBe(true);
    }
  }, 30000);

  it("uses the materialized runtime position for Module geometry-property reads", () => {
    const fixture = readParityFixture(repoRoot, "nui1-geometry-value-module-runtime-order.nui");
    const options = optionsFor(fixture);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = evaluateWithRustFixture(repoRoot, fixture, parityExecutionOptions("rustFixtureParityBinaryPath"));
    const use = fixture.elements.find((element) => element.name === "Use")!;

    expect(isRustEligibleFixture(fixture)).toBe(true);
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
    for (const payload of [tsPayload, rustPayload]) {
      const result = evaluationPayloadToResult(payload);
      expect(result.errors).toEqual([]);
      expect(result.computedGeometry.get(use.id)).toMatchObject({
        kind: "line",
        start: { x: 7, y: 42 },
        end: { x: 0, y: 42 }
      });
    }
  }, 30000);

  it("evaluates Module-local pure point consumers across the persistent Rust stdio boundary", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "module M() {",
      "  const v: point = coordinate(x: 3, y: 4)",
      "  point Probe = offset(from: v, dx: 1, dy: 2)",
      "}",
      "instance i = M()"
    ].join("\n"));
    const options = optionsFor(fixture);
    expect(isRustEligibleFixture(fixture)).toBe(true);

    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = await rustStdio!.evaluate(fixture.elements, options);
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));

    const tsResult = evaluationPayloadToResult(tsPayload);
    const rustResult = evaluationPayloadToResult(rustPayload);
    const tsDiagnostics = {
      errors: tsResult.errors,
      warnings: tsResult.warnings,
      geometryValueErrors: tsResult.geometryValueErrors ?? [],
      runtime: runtimeDiagnosticsFor(fixture, tsPayload)
    };
    const rustDiagnostics = {
      errors: rustResult.errors,
      warnings: rustResult.warnings,
      geometryValueErrors: rustResult.geometryValueErrors ?? [],
      runtime: runtimeDiagnosticsFor(fixture, rustPayload)
    };
    expect(normalizeParityPayload(rustDiagnostics)).toEqual(normalizeParityPayload(tsDiagnostics));
    expect(rustDiagnostics.errors).toEqual([]);
    expect(rustDiagnostics.geometryValueErrors).toEqual([]);

    const probe = fixture.elements.find((element) => element.name === "Probe");
    if (!probe) throw new Error("missing materialized Probe point");
    for (const result of [tsResult, rustResult]) {
      expect(result.computedGeometry.get(probe.id)).toMatchObject({ kind: "point", x: 4, y: 6 });
    }
  }, 30000);

  it("uses the discriminated geometry input target for immutable segment consumers", () => {
    const fixture = readParityFixture(repoRoot, "nui1-geometry-value-segment-consumer.nui");
    const options = optionsFor(fixture);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = evaluateWithRustFixture(repoRoot, fixture, parityExecutionOptions("rustFixtureParityBinaryPath"));
    const ts = evaluationPayloadToResult(tsPayload);
    const rust = evaluationPayloadToResult(rustPayload);

    expect(isRustEligibleFixture(fixture)).toBe(true);
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
    const mirrorOwner = fixture.elements.find((element) => element.name === "Mirror")!;
    expect(ts.errors).toEqual([]);
    expect(rust.errors).toEqual([]);
    for (const result of [ts, rust]) {
      expect(result.computedGeometry.get(fixture.elements.find((element) => element.name === "Tangent")!.id)).toMatchObject({ kind: "point" });
      expect(result.computedGeometry.get(fixture.elements.find((element) => element.name === "Division")!.id)).toMatchObject({ kind: "point" });
      expect(result.computedGeometry.get(fixture.elements.find((element) => element.name === "Transform")!.id)).toMatchObject({ kind: "offsetLine" });
      expect(result.computedGeometry.has(mirrorOwner.id)).toBe(false);
      const preview = result.mirrorCopyPreviews?.get(mirrorOwner.id);
      expect(preview?.groups).toHaveLength(1);
      expect(preview?.groups[0]).toMatchObject({
        segments: [{
          kind: "line",
          start: { x: 0, y: 0 },
          end: { x: 3, y: 4 },
          length: 5
        }]
      });
      expect(preview?.groups[0]).not.toHaveProperty("sourceElementId");
      expect(preview?.groups[0]).not.toHaveProperty("elementId");
      expect(preview?.groups[0]).not.toHaveProperty("name");
    }
  }, 30000);

  it("evaluates Label, Bare, and Boolean through the Rust-first declarations/templates fixture", () => {
    const fixture = readParityFixture(repoRoot, "nui1-declarations-templates.nui");
    const options = optionsFor(fixture);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = evaluateWithRustFixture(repoRoot, fixture, parityExecutionOptions("rustFixtureParityBinaryPath"));
    const ts = evaluationPayloadToResult(tsPayload);
    const rust = evaluationPayloadToResult(rustPayload);
    const label = fixture.elements.find((element) => element.type === "text" && element.name === "Label")!;
    const bare = fixture.elements.find((element) => element.type === "text" && element.name === "Bare")!;
    const boolean = fixture.elements.find((element) => element.type === "text" && element.name === "Boolean")!;

    expect(isRustEligibleFixture(fixture)).toBe(true);
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
    for (const result of [ts, rust]) {
      expect(result.errors.filter((error) => [label.id, bare.id, boolean.id].includes(error.elementId))).toEqual([]);
      expect(result.computedGeometry.get(label.id)).toMatchObject({ kind: "text", text: "{draft} 前身頃 12.346\n" });
      expect(result.computedGeometry.get(bare.id)).toMatchObject({ kind: "text", text: "前身頃" });
      expect(result.computedGeometry.get(boolean.id)).toMatchObject({ kind: "text", text: "true false true true" });
    }
  }, 30000);

  it("evaluates reference-free boolean templates through the Rust production boundary", () => {
    const fixture = readParityFixture(repoRoot, "nui1-reference-free-boolean-template.nui");
    const options = optionsFor(fixture);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = evaluateWithRustFixture(repoRoot, fixture, parityExecutionOptions("rustFixtureParityBinaryPath"));
    const ts = evaluationPayloadToResult(tsPayload);
    const rust = evaluationPayloadToResult(rustPayload);
    const booleanLiteral = fixture.elements.find((element) => element.type === "text" && element.name === "BooleanLiteral")!;
    const booleanCall = fixture.elements.find((element) => element.type === "text" && element.name === "BooleanCall")!;

    expect(isRustEligibleFixture(fixture)).toBe(true);
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
    for (const result of [ts, rust]) {
      expect(result.errors).toEqual([]);
      expect(result.computedGeometry.get(booleanLiteral.id)).toMatchObject({ kind: "text", text: "false" });
      expect(result.computedGeometry.get(booleanCall.id)).toMatchObject({ kind: "text", text: "true" });
    }
  }, 30000);

  it("keeps tangentOffset curveSide signed distance, choice binding, and pathReverse parity", () => {
    const fixture = readParityFixture(repoRoot, "nui1-tangent-offset-curve-side.nui");
    const options = optionsFor(fixture);
    const ts = evaluationPayloadToResult(evaluateElementsReferencePayload(fixture.elements, options));
    const rust = evaluationPayloadToResult(evaluateWithRustFixture(repoRoot, fixture, parityExecutionOptions("rustFixtureParityBinaryPath")));

    expect(isRustEligibleFixture(fixture)).toBe(true);
    expect(ts.errors).toEqual([]);
    expect(rust.errors).toEqual([]);
    expect(rust.errors).toEqual(ts.errors);
    for (const name of ["Convex", "Concave", "Bound", "ReverseConvex", "NegativeConvex", "NegativeConcave", "PureResult", "AngleNegative", "ReverseNegative"]) {
      const element = fixture.elements.find((candidate) => candidate.name === name)!;
      expect(ts.computedGeometry.get(element.id)).toMatchObject({ kind: "point" });
      const tsPoint = ts.computedGeometry.get(element.id);
      const rustPoint = rust.computedGeometry.get(element.id);
      expect(rustPoint).toMatchObject({ kind: "point" });
      if (tsPoint?.kind !== "point" || rustPoint?.kind !== "point") throw new Error("expected tangentOffset points");
      expect(rustPoint.x).toBeCloseTo(tsPoint.x, 10);
      expect(rustPoint.y).toBeCloseTo(tsPoint.y, 10);
    }
    const convex = fixture.elements.find((candidate) => candidate.name === "Convex")!;
    const concave = fixture.elements.find((candidate) => candidate.name === "Concave")!;
    const reverseConvex = fixture.elements.find((candidate) => candidate.name === "ReverseConvex")!;
    for (const [element, x, y] of [[convex, 5, 8.5], [concave, 5, 6.5], [reverseConvex, 5, 8.5]] as const) {
      const geometry = ts.computedGeometry.get(element.id);
      expect(geometry).toMatchObject({ kind: "point" });
      if (geometry?.kind !== "point") throw new Error("expected tangentOffset point");
      expect(geometry.x).toBeCloseTo(x, 10);
      expect(geometry.y).toBeCloseTo(y, 10);
    }

    for (const [name, y] of [
      ["NegativeConvex", -2.5], ["NegativeConcave", 17.5], ["PureResult", -2.5],
      ["AngleNegative", -2.5], ["ReverseNegative", -2.5]
    ] as const) {
      const element = fixture.elements.find(candidate => candidate.name === name)!;
      for (const result of [ts, rust]) {
        expect(result.computedGeometry.get(element.id)).toMatchObject({
          kind: "point", x: expect.closeTo(5, 10), y: expect.closeTo(y, 10)
        });
      }
    }
    expect(ts.geometryValueErrors).toEqual([]);
    expect(rust.geometryValueErrors).toEqual([]);
    for (const name of ["Split", "TrimCurve", "ExtendCurve"]) {
      const element = fixture.elements.find((candidate) => candidate.name === name)!;
      expect(ts.computedGeometry.get(element.id)).toMatchObject({ kind: "bezierCurve" });
      expect(rust.computedGeometry.get(element.id)).toMatchObject({ kind: "bezierCurve" });
    }
    for (const name of ["SplitOffset", "TrimOffset", "ExtendOffset"]) {
      const element = fixture.elements.find((candidate) => candidate.name === name)!;
      const tsPoint = ts.computedGeometry.get(element.id);
      const rustPoint = rust.computedGeometry.get(element.id);
      expect(tsPoint).toMatchObject({ kind: "point" });
      expect(rustPoint).toMatchObject({ kind: "point" });
      if (tsPoint?.kind !== "point" || rustPoint?.kind !== "point") throw new Error("expected tangentOffset point");
      expect(rustPoint.x).toBeCloseTo(tsPoint.x, 10);
      expect(rustPoint.y).toBeCloseTo(tsPoint.y, 10);
    }
  }, 30000);

  it("matches TS/Rust for ordinary Style cascade and unavailable geometry dependency", () => {
    const fixture = readParityFixture(repoRoot, "nui1-drawing-modifier-cascade.nui");
    const options = optionsFor(fixture);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = evaluateWithRustFixture(repoRoot, fixture, parityExecutionOptions("rustFixtureParityBinaryPath"));
    const ts = evaluationPayloadToResult(tsPayload);
    const rust = evaluationPayloadToResult(rustPayload);
    const styled = fixture.elements.find((element) => element.name === "Styled");
    const broken = fixture.elements.find((element) => element.name === "Broken");
    const dependent = fixture.elements.find((element) => element.name === "Dependent");

    expect(isRustEligibleFixture(fixture)).toBe(true);
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
    expect(ts.effectiveDrawingModifierStrokes?.get(styled!.id)).toEqual({
      widthPx: 0.5,
      style: "dashed",
      color: { kind: "themeRole", role: "warning" }
    });
    expect(rust.effectiveDrawingModifierStrokes?.get(styled!.id)).toEqual(ts.effectiveDrawingModifierStrokes?.get(styled!.id));
    expect(ts.effectiveVisibleElementIds).toContain(broken!.id);
    expect(ts.effectiveEnabledElementIds).toContain(broken!.id);
    expect(ts.computedGeometry.has(broken!.id)).toBe(false);
    expect(ts.errors).toEqual(expect.arrayContaining([
      expect.objectContaining({ elementId: dependent!.id, missingDependencyId: broken!.id })
    ]));
    expect(rust.effectiveVisibleElementIds).toContain(broken!.id);
    expect(rust.effectiveEnabledElementIds).toContain(broken!.id);
    expect(rust.computedGeometry.has(broken!.id)).toBe(false);
  }, 30000);

  it("matches TS/Rust explicit Style cascade for anonymous geometry (#1715)", () => {
    const fixture = readParityFixture(repoRoot, "nui1-anonymous-drawing-modifiers.nui");
    const options = optionsFor(fixture);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = evaluateWithRustFixture(repoRoot, fixture, parityExecutionOptions("rustFixtureParityBinaryPath"));
    expect(isRustEligibleFixture(fixture)).toBe(true);
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
    expect(fixture.elements.every(element => element.name === "")).toBe(true);
    expect(new Set(fixture.elements.map(element => element.id)).size).toBe(fixture.elements.length);
    const [styled, noStroke, hidden, control] = fixture.elements.filter(element => element.type === "line");
    for (const payload of [tsPayload, rustPayload]) {
      const result = evaluationPayloadToResult(payload);
      expect(result.errors).toEqual([]);
      expect(result.effectiveDrawingModifierStrokes?.get(styled.id)).toEqual({
        widthPx: 2, style: "dashed", color: { kind: "themeRole", role: "accent" }
      });
      expect(result.effectiveDrawingModifierStrokes?.get(noStroke.id)).toEqual({
        widthPx: 0, style: "dashed", color: { kind: "themeRole", role: "muted" }
      });
      expect(result.computedGeometry.has(noStroke.id)).toBe(true);
      expect(result.effectiveVisibleElementIds).toContain(hidden.id);
      const compiled=fixture.compiled!.doc;
      const presentation=projectCanvasLayerPresentation({compiledDocument:compiled,elements:fixture.elements,evaluation:result,sourceVisibility:true});
      const layer=presentation.layers.find(row=>row.id===presentation.layerIdByElementId.get(hidden.id))!;
      expect(layer.name).toBe("Hidden");
      const view=projectCanvasLayerPresentation({compiledDocument:compiled,elements:fixture.elements,evaluation:result,sourceVisibility:true,
        viewOverrides:new Map([[layer.id,{rowId:layer.id,sourceVisible:true,visible:false}]])});
      expect(canvasLayerVisibleElementIds(new Set(result.computedGeometry.keys()),view).has(hidden.id)).toBe(false);
      expect(result.computedGeometry.has(hidden.id)).toBe(true);
      expect(result.effectiveDrawingModifierStrokes?.get(control.id)).toBeUndefined();
    }
  }, 30000);

  it("asserts nui1 builtin scalar values and runtime errors in both evaluators", () => {
    const fixture = readParityFixture(repoRoot, "nui1-builtin-functions.nui");
    const options = optionsFor(fixture);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = evaluateWithRustFixture(repoRoot, fixture, parityExecutionOptions("rustFixtureParityBinaryPath"));

    expect(isRustEligibleFixture(fixture)).toBe(true);

    for (const payload of [tsPayload, rustPayload]) {
      expect(scalarBindingFor(fixture, payload, "absValue")).toMatchObject({ status: "ok", value: { kind: "number", value: 5 } });
      expect(scalarBindingFor(fixture, payload, "minValue")).toMatchObject({ status: "ok", value: { kind: "number", value: 10 } });
      expect(scalarBindingFor(fixture, payload, "maxValue")).toMatchObject({ status: "ok", value: { kind: "number", value: 20 } });
      expect(scalarBindingFor(fixture, payload, "sqrtValue")).toMatchObject({ status: "ok", value: { kind: "number", value: 5 } });
      expect(scalarBindingFor(fixture, payload, "roundPositive")).toMatchObject({ status: "ok", value: { kind: "number", value: 2 } });
      expect(scalarBindingFor(fixture, payload, "roundNegative")).toMatchObject({ status: "ok", value: { kind: "number", value: -2 } });
      expect(scalarBindingFor(fixture, payload, "roundDecimal")).toMatchObject({ status: "ok", value: { kind: "number", value: 12.35 } });
      expect(scalarBindingFor(fixture, payload, "roundDecimalCoefficientBoundary")).toMatchObject({
        status: "ok",
        value: { kind: "number", value: 9484088218495944 }
      });
      expect(scalarBindingFor(fixture, payload, "roundCoarse")).toMatchObject({ status: "ok", value: { kind: "number", value: 1200 } });
      expect(scalarBindingFor(fixture, payload, "floorDecimal")).toMatchObject({ status: "ok", value: { kind: "number", value: 12.34 } });
      expect(scalarBindingFor(fixture, payload, "floorCoarse")).toMatchObject({ status: "ok", value: { kind: "number", value: 1200 } });
      expect(scalarBindingFor(fixture, payload, "ceilDecimal")).toMatchObject({ status: "ok", value: { kind: "number", value: 12.35 } });
      expect(scalarBindingFor(fixture, payload, "ceilCoarse")).toMatchObject({ status: "ok", value: { kind: "number", value: 1300 } });
      expect(scalarBindingFor(fixture, payload, "roundToValue")).toMatchObject({ status: "ok", value: { kind: "number", value: 12.5 } });
      expect(scalarBindingFor(fixture, payload, "roundToNonFiniteResult")).toMatchObject({
        status: "error",
        issueCode: "evaluation-non-finite-result"
      });
      expect(scalarBindingFor(fixture, payload, "closeValue")).toMatchObject({ status: "ok", value: { kind: "boolean", value: true } });
      expect(scalarBindingFor(fixture, payload, "nestedValue")).toMatchObject({ status: "ok", value: { kind: "number", value: 3 } });
      expect(scalarBindingFor(fixture, payload, "referenceArgument")).toMatchObject({ status: "ok", value: { kind: "number", value: 5 } });
      expect(scalarBindingFor(fixture, payload, "geometryArgument")).toMatchObject({ status: "ok", value: { kind: "number", value: 5 } });
      expect(scalarBindingFor(fixture, payload, "sqrtInvalid")).toMatchObject({
        status: "error",
        issueCode: "evaluation-sqrt-negative-input"
      });
      expect(scalarBindingFor(fixture, payload, "roundToInvalid")).toMatchObject({
        status: "error",
        issueCode: "evaluation-round-to-non-positive-step"
      });
      expect(scalarBindingFor(fixture, payload, "closeInvalid")).toMatchObject({
        status: "error",
        issueCode: "evaluation-is-close-negative-tolerance"
      });
      const offset = fixture.elements.find((element) => element.name === "BuiltinOffset")!;
      const template = fixture.elements.find((element) => element.name === "BuiltinTemplate")!;
      const evaluated = evaluationPayloadToResult(payload);
      expect(evaluated.errors.filter((error) => error.elementId === offset.id || error.elementId === template.id)).toEqual([]);
      expect(evaluated.computedGeometry.get(offset.id)).toMatchObject({ kind: "offsetLine" });
      expect(evaluated.computedGeometry.get(template.id)).toMatchObject({ kind: "text", text: "丸め=10" });
    }
  }, 30000);

  it("asserts the canonical pi number literal through the Rust production boundary", () => {
    const fixture = readParityFixture(repoRoot, "nui1-builtin-constant-pi.nui");
    const options = optionsFor(fixture);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = evaluateWithRustFixture(repoRoot, fixture, parityExecutionOptions("rustFixtureParityBinaryPath"));

    expect(isRustEligibleFixture(fixture)).toBe(true);
    const piBinding = fixture.compiled?.doc.bindingAnalysis?.catalog.bindings.find((binding) => binding.kind === "typed" && binding.name === "piValue");
    expect(fixture.compiled?.doc.scalarProgram?.statements.find((statement) => statement.bindingId === piBinding?.id)?.declaration.initializer).toMatchObject({
      kind: "numberLiteral",
      value: Math.PI
    });
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
    for (const payload of [tsPayload, rustPayload]) {
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "piValue"), Math.PI);
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "piScaled"), 2 * Math.PI);
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "piRadius"), 6 * Math.PI);
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "builtinPiWithUserBinding"), Math.PI);
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "explicitUserPi"), 2);
      expect(scalarBindingFor(fixture, payload, "piComparison")).toMatchObject({
        status: "ok",
        value: { kind: "boolean", value: true }
      });
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "piMutable"), Math.PI);
      const evaluated = evaluationPayloadToResult(payload);
      const point = fixture.elements.find((element) => element.name === "PiPoint")!;
      const template = fixture.elements.find((element) => element.name === "PiTemplate")!;
      expect(evaluated.errors.filter((error) => error.elementId === point.id || error.elementId === template.id)).toEqual([]);
      expect(evaluated.computedGeometry.get(point.id)).toMatchObject({ kind: "point", x: Math.PI, y: 2 * Math.PI });
      expect(evaluated.computedGeometry.get(template.id)).toMatchObject({ kind: "text", text: "円周率=3.142" });
    }
  }, 30000);

  it("asserts public choice geometry properties through the Rust production boundary", () => {
    const fixture = readParityFixture(repoRoot, "nui1-choice-geometry-properties.nui");
    const options = optionsFor(fixture);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = evaluateWithRustFixture(repoRoot, fixture, parityExecutionOptions("rustFixtureParityBinaryPath"));

    expect(isRustEligibleFixture(fixture)).toBe(true);
    for (const payload of [tsPayload, rustPayload]) {
      expect(scalarBindingFor(fixture, payload, "direction")).toEqual({
        status: "ok",
        type: { kind: "choice", options: ["counterclockwise", "clockwise"] },
        value: { kind: "choice", options: ["counterclockwise", "clockwise"], value: "clockwise" }
      });
      expect(scalarBindingFor(fixture, payload, "isClockwise")).toMatchObject({
        status: "ok",
        value: { kind: "boolean", value: true }
      });
    }
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
  }, 30000);

  it("asserts current intermediate Bezier handle properties through the Rust production boundary", () => {
    const fixture = readParityFixture(repoRoot, "nui1-bezier-intermediate-handle-properties.nui");
    const options = optionsFor(fixture);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = evaluateWithRustFixture(repoRoot, fixture, parityExecutionOptions("rustFixtureParityBinaryPath"));

    expect(isRustEligibleFixture(fixture)).toBe(true);
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
    for (const payload of [tsPayload, rustPayload]) {
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "incomingAngle"), 225);
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "incomingLength"), 3);
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "outgoingAngle"), 45);
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "outgoingLength"), 4);
    }
  }, 30000);

  it("asserts nui1 trigonometric scalar, geometry, module, and text values in both evaluators", () => {
    const fixture = readParityFixture(repoRoot, "nui1-trigonometric-functions.nui");
    const options = optionsFor(fixture);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = evaluateWithRustFixture(repoRoot, fixture, parityExecutionOptions("rustFixtureParityBinaryPath"));

    expect(isRustEligibleFixture(fixture)).toBe(true);
    for (const payload of [tsPayload, rustPayload]) {
      for (const [name, expected] of [
        ["sin30", 0.5], ["cos60", 0.5], ["tan45", 1],
        ["asinHalf", 30], ["acosHalf", 60], ["atanOne", 45],
        ["atan2Right", 0], ["atan2Up", 90], ["atan2Left", 180], ["atan2Down", 270],
        ["atan2Diagonal", 45], ["atan2Zero", 0], ["nestedTrig", 30], ["referenceTrig", -1]
      ] as const) {
        expectScalarNumberClose(scalarBindingFor(fixture, payload, name), expected);
      }
      for (const name of ["tanInvalid90", "tanInvalid270", "tanInvalidNegative90"] as const) {
        expect(scalarBindingFor(fixture, payload, name)).toMatchObject({
          status: "error",
          issueCode: "evaluation-tan-odd-multiple-of-90"
        });
      }
      for (const name of ["asinInvalidLow", "asinInvalidHigh"] as const) {
        expect(scalarBindingFor(fixture, payload, name)).toMatchObject({ status: "error", issueCode: "evaluation-asin-out-of-range" });
      }
      for (const name of ["acosInvalidLow", "acosInvalidHigh"] as const) {
        expect(scalarBindingFor(fixture, payload, name)).toMatchObject({ status: "error", issueCode: "evaluation-acos-out-of-range" });
      }

      const evaluated = evaluationPayloadToResult(payload);
      const origin = fixture.elements.find((element) => element.name === "Origin")!;
      const offset = fixture.elements.find((element) => element.name === "TrigOffset")!;
      const template = fixture.elements.find((element) => element.name === "TrigTemplate")!;
      const modulePoint = fixture.elements.find((element) => element.name === "ModulePoint")!;
      expect(evaluated.computedGeometry.get(origin.id)).toMatchObject({ kind: "point" });
      const originGeometry = evaluated.computedGeometry.get(origin.id);
      if (originGeometry?.kind !== "point") throw new Error("Origin must be a computed point");
      expect(originGeometry.x).toBeCloseTo(0.5, 10);
      expect(originGeometry.y).toBeCloseTo(0.5, 10);
      expect(evaluated.errors.filter((error) => error.elementId === offset.id)).toEqual([]);
      expect(evaluated.computedGeometry.get(offset.id)).toMatchObject({ kind: "offsetLine" });
      expect(evaluated.computedGeometry.get(template.id)).toMatchObject({ kind: "text", text: "sin30=0.5" });
      const moduleGeometry = evaluated.computedGeometry.get(modulePoint.id);
      expect(moduleGeometry).toMatchObject({ kind: "point", y: 0 });
      if (moduleGeometry?.kind !== "point") throw new Error("ModulePoint must be a computed point");
      expect(moduleGeometry.x).toBeCloseTo(0.5, 10);

    }
  }, 30000);

  it("evaluates named-only builtin call-local references in both evaluators (#1678)", () => {
    const fixture = fixtureFromSource(`nui 1
const L: number = 100
const S: number = 10
const Direct: number = spreadAngle(length: L, spread: .length * 0.1)
const Reversed: number = spreadAngle(spread: S, length: .spread * 10)
const Nested: number = abs(spreadAngle(length: L, spread: .length * 0.1))
const Control: number = spreadAngle(length: 100, spread: 10)
`);
    const expected = 2 * Math.asin(0.05) * 180 / Math.PI;
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, optionsFor(fixture));
    const rustPayload = evaluateWithRustFixture(repoRoot, fixture, parityExecutionOptions("rustFixtureParityBinaryPath"));
    for (const payload of [tsPayload, rustPayload]) {
      for (const name of ["Direct", "Reversed", "Nested", "Control"]) {
        expectScalarNumberClose(scalarBindingFor(fixture, payload, name), expected);
      }
    }
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
  }, 30000);

  it("asserts nui1 spreadAngle named arguments, domains, module, and text values in both evaluators", () => {
    const fixture = readParityFixture(repoRoot, "nui1-spread-angle.nui");
    const options = optionsFor(fixture);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = evaluateWithRustFixture(repoRoot, fixture, parityExecutionOptions("rustFixtureParityBinaryPath"));
    const expected = 11.4783409545;

    expect(isRustEligibleFixture(fixture)).toBe(true);
    for (const payload of [tsPayload, rustPayload]) {
      for (const name of ["spreadBasic", "spreadReversed", "spreadReferences", "spreadComputed"] as const) {
        expectScalarNumberClose(scalarBindingFor(fixture, payload, name), expected);
      }
      expect(scalarBindingFor(fixture, payload, "spreadZero")).toMatchObject({ status: "ok", value: { kind: "number", value: 0 } });
      expect(scalarBindingFor(fixture, payload, "spreadStraight")).toMatchObject({ status: "ok", value: { kind: "number", value: 180 } });
      for (const name of [
        "spreadInvalidLengthZero",
        "spreadInvalidLengthNegative",
        "spreadInvalidNegative",
        "spreadInvalidTooLarge"
      ] as const) {
        expect(scalarBindingFor(fixture, payload, name)).toMatchObject({
          status: "error",
          issueCode: "evaluation-invalid-builtin-argument"
        });
      }

      const evaluated = evaluationPayloadToResult(payload);
      const origin = fixture.elements.find((element) => element.name === "Origin")!;
      const template = fixture.elements.find((element) => element.name === "SpreadTemplate")!;
      const modulePoint = fixture.elements.find((element) => element.name === "ModulePoint")!;
      const originGeometry = evaluated.computedGeometry.get(origin.id);
      if (originGeometry?.kind !== "point") throw new Error("Origin must be a computed point");
      expect(originGeometry.x).toBeCloseTo(expected, 10);
      expect(evaluated.computedGeometry.get(template.id)).toMatchObject({ kind: "text", text: "angle=11.478" });
      const moduleGeometry = evaluated.computedGeometry.get(modulePoint.id);
      if (moduleGeometry?.kind !== "point") throw new Error("ModulePoint must be a computed point");
      expect(moduleGeometry.x).toBeCloseTo(expected, 10);

    }

    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
  }, 30000);

  it("asserts nui1 geometry builtin values and mutation through both evaluators", () => {
    const fixture = readParityFixture(repoRoot, "nui1-geometry-builtin-functions.nui");
    const options = optionsFor(fixture);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = evaluateWithRustFixture(repoRoot, fixture, parityExecutionOptions("rustFixtureParityBinaryPath"));

    expect(isRustEligibleFixture(fixture)).toBe(true);

    for (const payload of [tsPayload, rustPayload]) {
      expect(scalarBindingFor(fixture, payload, "distanceFive")).toMatchObject({
        status: "ok",
        value: { kind: "number", value: 5 }
      });
      expect(scalarBindingFor(fixture, payload, "distanceZero")).toMatchObject({
        status: "ok",
        value: { kind: "number", value: 0 }
      });
      expect(scalarBindingFor(fixture, payload, "distanceTen")).toMatchObject({
        status: "ok",
        value: { kind: "number", value: 10 }
      });
      expect(scalarBindingFor(fixture, payload, "unavailableDistance")).toMatchObject({
        status: "error",
        issueCode: "evaluation-geometry-builtin-unavailable"
      });
      expect(scalarBindingFor(fixture, payload, "derivedDistance")).toMatchObject({
        status: "ok",
        value: { kind: "number", value: 7 }
      });
      expect(scalarBindingFor(fixture, payload, "derivedAngle")).toMatchObject({
        status: "ok",
        value: { kind: "number", value: 135 }
      });
      expect(scalarBindingFor(fixture, payload, "derivedLineDistance")).toMatchObject({
        status: "ok",
        value: { kind: "number", value: 0 }
      });
      expect(scalarBindingFor(fixture, payload, "angleRight")).toMatchObject({ status: "ok", value: { kind: "number", value: 0 } });
      expect(scalarBindingFor(fixture, payload, "angleUp")).toMatchObject({ status: "ok", value: { kind: "number", value: 90 } });
      expect(scalarBindingFor(fixture, payload, "angleLeft")).toMatchObject({ status: "ok", value: { kind: "number", value: 180 } });
      expect(scalarBindingFor(fixture, payload, "angleDown")).toMatchObject({ status: "ok", value: { kind: "number", value: 270 } });
      expect(scalarBindingFor(fixture, payload, "angleDiagonal")).toMatchObject({ status: "ok", value: { kind: "number", value: 45 } });
      expect(scalarBindingFor(fixture, payload, "angleSame")).toMatchObject({ status: "ok", value: { kind: "number", value: 0 } });
      expect(scalarBindingFor(fixture, payload, "lineDistanceHorizontal")).toMatchObject({
        status: "ok",
        value: { kind: "number", value: 3 }
      });
      expect(scalarBindingFor(fixture, payload, "lineDistanceVertical")).toMatchObject({
        status: "ok",
        value: { kind: "number", value: 5 }
      });
      const diagonal = scalarBindingFor(fixture, payload, "lineDistanceDiagonal");
      expect(diagonal?.status).toBe("ok");
      if (diagonal?.status !== "ok" || diagonal.value.kind !== "number") {
        throw new Error("lineDistanceDiagonal must be a numeric success");
      }
      expect(diagonal.value.value).toBeCloseTo(Math.SQRT2, 12);
      expect(scalarBindingFor(fixture, payload, "lineDistanceOnLine")).toMatchObject({
        status: "ok",
        value: { kind: "number", value: 0 }
      });
      expect(scalarBindingFor(fixture, payload, "lineDistanceZero")).toMatchObject({
        status: "error",
        issueCode: "evaluation-zero-length-line"
      });
      expect(scalarBindingFor(fixture, payload, "mutationValue")).toMatchObject({
        status: "ok",
        value: { kind: "number", value: 5 }
      });
      expect(runtimeDiagnosticsFor(fixture, payload)).toEqual(expect.arrayContaining([
        expect.objectContaining({
          code: "evaluation-geometry-builtin-unavailable",
          message: "組み込み関数のgeometry引数を評価できません。参照先のgeometryが有効で、正常に評価済みか確認してください。",
          origin: "runtime"
        })
      ]));
    }

    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
  }, 30000);

  it("asserts lineAngle semantics and errors through both evaluators", () => {
    const fixture = readParityFixture(repoRoot, "nui1-line-angle.nui");
    const options = optionsFor(fixture);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = evaluateWithRustFixture(repoRoot, fixture, parityExecutionOptions("rustFixtureParityBinaryPath"));

    expect(isRustEligibleFixture(fixture)).toBe(true);
    for (const payload of [tsPayload, rustPayload]) {
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "parallel"), 0);
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "diagonal45"), 45);
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "perpendicular"), 90);
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "reversedParallel"), 0);
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "directed135"), 45);
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "spatiallySeparated"), 45);
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "reverseFirst"), 45);
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "reverseSecond"), 45);
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "swapped"), 45);
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "polarAngle"), 45);
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "setValue"), 90);
      expect(scalarBindingFor(fixture, payload, "zeroFirst")).toMatchObject({
        status: "error",
        issueCode: "evaluation-geometry-endpoint-tangent-unavailable"
      });
      expect(scalarBindingFor(fixture, payload, "zeroSecond")).toMatchObject({
        status: "error",
        issueCode: "evaluation-geometry-endpoint-tangent-unavailable"
      });
    }

    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
  }, 30000);

  it("matches optional value-if, optional match, coalescing, and choice control flow", () => {
    const fixture = readParityFixture(repoRoot, "nui1-optional-value-control-flow.nui");
    const options = optionsFor(fixture);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = evaluateWithRustFixture(repoRoot, fixture, parityExecutionOptions("rustFixtureParityBinaryPath"));

    expect(isRustEligibleFixture(fixture)).toBe(true);
    for (const payload of [tsPayload, rustPayload]) {
      expect(scalarBindingFor(fixture, payload, "missing")).toMatchObject({ status: "ok", value: { kind: "none" } });
      expect(scalarBindingFor(fixture, payload, "selected")).toMatchObject({ status: "ok", value: { kind: "string", value: "hello" } });
      expect(scalarBindingFor(fixture, payload, "resolved")).toMatchObject({ status: "ok", value: { kind: "string", value: "fallback" } });
      expect(scalarBindingFor(fixture, payload, "matched")).toMatchObject({ status: "ok", value: { kind: "string", value: "hello" } });
      expect(scalarBindingFor(fixture, payload, "choiceResult")).toMatchObject({ status: "ok", value: { kind: "string", value: "left" } });
    }
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
  }, 30000);

  it.each([
    ["same name", "5", "2", "0", "value", "value", "", 7],
    ["renamed inner", "5", "2", "0", "innerValue", "innerValue", "", 7],
    ["inner none", "5", "none", "0", "value", "value", "", 5],
    ["outer none", "none", "2", "0", "value", "value / 0", "", 0],
    ["lazy inner arm reads outer from none", "5", "none", "value", "value", "value / 0", " + value", 109]
  ] as const)("#2237 preserves %s on persistent Rust stdio and TypeScript", async (
    _name, outer, inner, innerNone, innerBinder, innerArm, tail, y
  ) => {
    const expression = `match outer { none => 0 some value => (match inner { none => ${innerNone} some ${innerBinder} => ${innerArm} }) + value }`;
    const fixture = fixtureFromSource([
      "nui 1",
      "const value: number = 99",
      `const outer: number? = ${outer}`,
      `const inner: number? = ${inner}`,
      `const result: number = ${tail ? `(${expression})${tail}` : expression}`,
      "point Probe = coordinate(x: ::value, y: result)"
    ].join("\n"));
    expect(fixture.compiled!.diagnostics.filter(({ severity }) => severity === "error")).toEqual([]);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const probe = fixture.elements.find(({ name }) => name === "Probe")!;
    const options = optionsFor(fixture);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = await rustStdio!.evaluate(fixture.elements, options);
    for (const payload of [tsPayload, rustPayload]) {
      const result = evaluationPayloadToResult(payload);
      expect(result.errors).toEqual([]);
      expect(result.computedGeometry.get(probe.id)).toMatchObject({ kind: "point", x: 99, y });
    }
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
  });

  it("resolves inline optional match binders in numeric geometry inputs through persistent Rust stdio", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "const amount: number? = 2",
      "const absent: number? = none",
      "const heldNumber: number = match amount { none => 0 some selectedValue => selectedValue }",
      "point Direct = coordinate(x: match amount { none => 0 some mm => mm }, y: 0)",
      "point NoneCase = coordinate(x: match absent { none => 9 some elementCount => elementCount }, y: 0)",
      "point Intermediate = coordinate(x: heldNumber, y: 0)",
      "point Lazy = coordinate(x: match absent { none => 11 some neverSelected => neverSelected / 0 }, y: 0)",
      "point Anchor = coordinate(x: 1, y: 2)",
      "point Translated = offset(from: Anchor, dx: match amount { none => 0 some shiftAmount => shiftAmount }, dy: 1)"
    ].join("\n"));
    const doc = fixture.compiled!.doc;
    expect(fixture.compiled!.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(isRustEligibleFixture(fixture)).toBe(true);

    const numericBindingFor = (statementName: string, parameterKey: string) => {
      const statementIndex = doc.statements.findIndex((statement) => statement.name === statementName);
      if (statementIndex < 0) throw new Error(`statement "${statementName}" not found`);
      return doc.numericBindings?.get(propertyBindingOccurrenceKey(statementIndex, parameterKey));
    };
    expect(numericBindingFor("Direct", "x")?.references.map((reference) => reference.name)).toEqual(["amount"]);
    expect(numericBindingFor("NoneCase", "x")?.references.map((reference) => reference.name)).toEqual(["absent"]);
    expect(numericBindingFor("Lazy", "x")?.references.map((reference) => reference.name)).toEqual(["absent"]);
    expect(numericBindingFor("Translated", "dx")?.references.map((reference) => reference.name)).toEqual(["amount"]);
    expect(numericBindingFor("Direct", "x")?.typedExpression).toBeDefined();

    const options = optionsFor(fixture);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = await rustStdio!.evaluate(fixture.elements, options);
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));

    for (const payload of [tsPayload, rustPayload]) {
      const result = evaluationPayloadToResult(payload);
      expect(result.errors).toEqual([]);
      expect(result.warnings).toEqual([]);
      for (const [name, point] of [
        ["Direct", { x: 2, y: 0 }],
        ["NoneCase", { x: 9, y: 0 }],
        ["Intermediate", { x: 2, y: 0 }],
        ["Lazy", { x: 11, y: 0 }],
        ["Translated", { x: 3, y: 3 }]
      ] as const) {
        const element = fixture.elements.find((candidate) => candidate.name === name)!;
        expect(result.computedGeometry.get(element.id)).toMatchObject({ kind: "point", ...point });
      }
    }

    const unresolved = compileCanonicalText(regenerateCanonicalFromModel(emptyDocument(), 1), [
      "nui 1",
      "const amount: number? = 2",
      "point Invalid = coordinate(x: missing + match amount { none => 0 some payload => payload }, y: 0)"
    ].join("\n"));
    const unresolvedDiagnostics = unresolved.diagnostics.filter((diagnostic) =>
      diagnostic.code === "numeric-binding-unresolved"
    );
    expect(unresolvedDiagnostics).toHaveLength(1);
    expect(unresolvedDiagnostics[0]).toMatchObject({
      presentation: { key: "diagnostic.numeric-binding-unresolved", parameters: { name: "missing" } }
    });
  }, 30000);

  it("asserts module geometry builtin lowering values and parity through both evaluators", () => {
    const fixture = readParityFixture(repoRoot, "nui1-module-geometry-builtin-functions.nui");
    const options = optionsFor(fixture);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = evaluateWithRustFixture(repoRoot, fixture, parityExecutionOptions("rustFixtureParityBinaryPath"));

    expect(isRustEligibleFixture(fixture)).toBe(true);
    for (const payload of [tsPayload, rustPayload]) {
      expect(scalarBindingFor(fixture, payload, "radius")).toMatchObject({ status: "ok", value: { kind: "number", value: 5 } });
      expect(scalarBindingFor(fixture, payload, "direction")).toMatchObject({ status: "ok", value: { kind: "number", value: 45 } });
      expect(scalarBindingFor(fixture, payload, "height")).toMatchObject({ status: "ok", value: { kind: "number", value: 3 } });
      expect(scalarBindingFor(fixture, payload, "lineAngleValue")).toMatchObject({ status: "ok", value: { kind: "number", value: 90 } });
      expect(scalarBindingFor(fixture, payload, "localDistance")).toMatchObject({ status: "ok", value: { kind: "number", value: 5 } });
      expect(scalarBindingFor(fixture, payload, "childDistance")).toMatchObject({ status: "ok", value: { kind: "number", value: 5 } });
      expect(scalarBindingFor(fixture, payload, "childLineDistance")).toMatchObject({ status: "ok", value: { kind: "number", value: 4 } });
      expect(scalarBindingFor(fixture, payload, "parameterStartDistance")).toMatchObject({ status: "ok", value: { kind: "number", value: 2 } });
      expect(scalarBindingFor(fixture, payload, "parameterEndAngle")).toMatchObject({ status: "ok", value: { kind: "number", value: 180 } });
      expect(scalarBindingFor(fixture, payload, "localEndpointLineDistance")).toMatchObject({ status: "ok", value: { kind: "number", value: 2 } });
      expect(scalarBindingFor(fixture, payload, "measured")).toMatchObject({ status: "ok", value: { kind: "number", value: 5 } });
      expect(scalarBindingFor(fixture, payload, "rootDistance")).toMatchObject({ status: "ok", value: { kind: "number", value: 5 } });
      expect(scalarBindingFor(fixture, payload, "rootLineDistance")).toMatchObject({ status: "ok", value: { kind: "number", value: 3 } });
      expect(scalarBindingFor(fixture, payload, "rootLineAngle")).toMatchObject({ status: "ok", value: { kind: "number", value: 0 } });
    }
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
  }, 30000);

  it("matches direct qualified Module scalar geometry inputs through persistent Rust stdio", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "module M() {",
      "  const value: number = 2",
      "  export { value: value }",
      "}",
      "instance I = M()",
      "point Origin = coordinate(x: 0, y: 0)",
      "point Use = coordinate(x: I.value, y: 0)",
      "point Shifted = offset(from: Origin, dx: I.value, dy: 3)"
    ].join("\n"), true);
    const options = optionsFor(fixture);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = await rustStdio!.evaluate(fixture.elements, options);
    const ts = evaluationPayloadToResult(tsPayload);
    const rust = evaluationPayloadToResult(rustPayload);
    const use = fixture.elements.find((element) => element.name === "Use")!;
    const shifted = fixture.elements.find((element) => element.name === "Shifted")!;

    expect(fixture.compiled?.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    expect(ts.errors).toEqual([]);
    expect(rust.errors).toEqual([]);
    expect(ts.computedGeometry.get(use.id)).toMatchObject({ kind: "point", x: 2, y: 0 });
    expect(rust.computedGeometry.get(use.id)).toMatchObject({ kind: "point", x: 2, y: 0 });
    expect(ts.computedGeometry.get(shifted.id)).toMatchObject({ kind: "point", x: 2, y: 3 });
    expect(rust.computedGeometry.get(shifted.id)).toMatchObject({ kind: "point", x: 2, y: 3 });
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
  }, 30000);

  it("preserves a Module-forwarded selected line stage for onLine through persistent Rust stdio", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "line L = segment(start: (0, 0), end: (20, 0))",
      "const L_base: line = L",
      "move L(from: (0, 0), to: (0, 10))",
      "module M(g: line) {",
      "  point P = onLine(from: g#start, ratio: 0.5)",
      "}",
      "instance Base = M(g: L_base)",
      "instance Final = M(g: L)"
    ].join("\n"), true);
    const options = optionsFor(fixture);
    expect(fixture.compiled?.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(isRustEligibleFixture(fixture)).toBe(true);

    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = await rustStdio!.evaluate(fixture.elements, options);
    const ts = evaluationPayloadToResult(tsPayload);
    const rust = evaluationPayloadToResult(rustPayload);
    const child = (parentName: string, name: string) => {
      const parent = fixture.elements.find((element) => element.name === parentName);
      if (!parent) throw new Error(`missing instance ${parentName}`);
      const element = fixture.elements.find((candidate) =>
        candidate.name === name && candidate.parentGroupId === parent.id
      );
      if (!element) throw new Error(`missing ${parentName}::${name}`);
      return element;
    };

    expect(ts.errors).toEqual([]);
    expect(rust.errors).toEqual([]);
    for (const result of [ts, rust]) {
      expect(result.computedGeometry.get(child("Base", "P").id)).toMatchObject({ kind: "point", x: 10, y: 0 });
      expect(result.computedGeometry.get(child("Final", "P").id)).toMatchObject({ kind: "point", x: 10, y: 10 });
    }
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
  }, 30000);

  it("matches immutable Module-local line and path endpoints through persistent Rust stdio", async () => {
    const cases = [
      {
        source: [
          "nui 1",
          "module M() {",
          "  line Use = segment(start: L#start, end: L#end)",
          "  const L: line = segment(start: (11, 23), end: (41, 63))",
          "}",
          "instance I = M()"
        ].join("\n")
      },
      {
        source: [
          "nui 1",
          "module M() {",
          "  const L: line = segment(start: (11, 23), end: (41, 63))",
          "  line Use = segment(start: L#start, end: L#end)",
          "}",
          "instance I = M()"
        ].join("\n")
      },
      {
        source: [
          "nui 1",
          "module M() {",
          "  line Use = segment(start: L#start, end: L#end)",
          "  const L: path = polyline(points: [(11, 23), (41, 63)], closed: false)",
          "}",
          "instance I = M()"
        ].join("\n")
      }
    ] as const;

    for (const { source } of cases) {
      const fixture = fixtureFromSource(source, true);
      const options = optionsFor(fixture);
      const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
      const rustPayload = await rustStdio!.evaluate(fixture.elements, options);
      const ts = evaluationPayloadToResult(tsPayload);
      const rust = evaluationPayloadToResult(rustPayload);
      const use = fixture.elements.find((element) => element.name === "Use");

      expect(fixture.compiled?.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
      expect(fixture.compiled?.diagnostics.filter((diagnostic) => diagnostic.code === "undefined-geometry-reference")).toEqual([]);
      expect(isRustEligibleFixture(fixture)).toBe(true);
      expect(ts.errors).toEqual([]);
      expect(rust.errors).toEqual([]);
      expect(use).toBeDefined();
      for (const result of [ts, rust]) {
        expect(result.computedGeometry.get(use!.id)).toMatchObject({
          kind: "line",
          start: { x: 11, y: 23 },
          end: { x: 41, y: 63 },
          length: 50
        });
      }
      expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
    }
  }, 30000);

  it("asserts the Module numeric geometry builtin through the Rust production boundary", () => {
    const fixture = readParityFixture(repoRoot, "nui1-module-numeric-geometry-builtin.nui");
    const options = optionsFor(fixture);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = evaluateWithRustFixture(repoRoot, fixture, parityExecutionOptions("rustFixtureParityBinaryPath"));
    const tsResult = evaluationPayloadToResult(tsPayload);
    const rustResult = evaluationPayloadToResult(rustPayload);
    const modulePoint = fixture.elements.find((element) => element.name === "Q");

    expect(isRustEligibleFixture(fixture)).toBe(true);
    expect(tsResult.errors).toEqual([]);
    expect(rustResult.errors).toEqual([]);
    expect(modulePoint).toBeDefined();
    expect(tsResult.computedGeometry.get(modulePoint!.id)).toMatchObject({ kind: "point", x: 7, y: 4 });
    expect(rustResult.computedGeometry.get(modulePoint!.id)).toMatchObject({ kind: "point", x: 7, y: 4 });
    expectScalarNumberClose(scalarBindingFor(fixture, tsPayload, "moduleCheck"), 0);
    expectScalarNumberClose(scalarBindingFor(fixture, rustPayload, "moduleCheck"), 0);
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
  }, 30000);

  it("asserts root immutable geometry builtin resolution with an unrelated module through both evaluators", () => {
    const fixture = readParityFixture(repoRoot, "nui1-module-root-geometry-builtin-functions.nui");
    const options = optionsFor(fixture);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = evaluateWithRustFixture(repoRoot, fixture, parityExecutionOptions("rustFixtureParityBinaryPath"));

    expect(isRustEligibleFixture(fixture)).toBe(true);
    for (const payload of [tsPayload, rustPayload]) {
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "distanceValue"), 5);
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "angleValue"), 90);
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "lineDistanceValue"), 3);
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "lineAngleValue"), 90);
    }

    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
  }, 30000);

  it("runs scalar, collection, and geometry immutable carries through the Rust boundary", () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 2, y: 0)",
      "const numsA: number[] = [1, 2]",
      "const numsB: number[] = [3, 4]",
      "const points: point[] = [A, B]",
      "for i in range(min: 0, max: 1, step: 1) carry a: number[] = numsA carry b: number[] = numsB carry cursor: point = A carry path: point[] = points {",
      "  line Edge = segment(start: cursor, end: B)",
      "  next a = b",
      "  next b = a",
      "  next cursor = Edge#end",
      "  next path = path",
      "}",
      "const swapped: number = a[0] + b[1]",
      "const cursorX: number = cursor#x",
      "const pointCount: number = path.length"
    ].join("\n"), true);
    const options = optionsFor(fixture);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = evaluateWithRustOptions(repoRoot, fixture.elements, options, parityExecutionOptions("rustFixtureParityBinaryPath"));
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
    expectScalarNumberClose(scalarBindingFor(fixture, tsPayload, "swapped"), 5);
    expectScalarNumberClose(scalarBindingFor(fixture, rustPayload, "swapped"), 5);
    expectScalarNumberClose(scalarBindingFor(fixture, tsPayload, "cursorX"), 2);
    expectScalarNumberClose(scalarBindingFor(fixture, rustPayload, "cursorX"), 2);
    expectScalarNumberClose(scalarBindingFor(fixture, tsPayload, "pointCount"), 2);
    expectScalarNumberClose(scalarBindingFor(fixture, rustPayload, "pointCount"), 2);
  }, 30000);

  it("runs generalized-record immutable carries through the Rust boundary", () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "point A = coordinate(x: 3, y: 4)",
      "line Edge = segment(start: (0, 0), end: (10, 0))",
      "record Metadata(label: string)",
      "record Piece(count: number, edge: line, points: point[], metadata: Metadata)",
      'const first: Piece = Piece(count: 1, edge: Edge, points: [A], metadata: Metadata(label: "ok"))',
      "for i in range(min: 0, max: 0, step: 1) carry last: Piece = first {",
      '  next last = Piece(count: last.count + 1, edge: last.edge, points: last.points, metadata: last.metadata)',
      "}",
      "const count: number = last.count",
      "const pointCount: number = last.points.length",
      "const edgeLength: number = last.edge#length",
      "const label: string = last.metadata.label"
    ].join("\n"), true);
    const options = optionsFor(fixture);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = evaluateWithRustOptions(repoRoot, fixture.elements, options, parityExecutionOptions("rustFixtureParityBinaryPath"));
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
    for (const payload of [tsPayload, rustPayload]) {
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "count"), 2);
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "pointCount"), 1);
      expectScalarNumberClose(scalarBindingFor(fixture, payload, "edgeLength"), 10);
      const labelBinding = fixture.compiled?.doc?.bindingAnalysis?.catalog.bindings.find(
        (candidate) => candidate.kind === "typed" && candidate.name === "label"
      );
      const label = labelBinding
        ? evaluationPayloadToResult(payload).computedScalarBindings?.get(labelBinding.id)
        : undefined;
      expect(label).toMatchObject({ status: "ok", value: { kind: "string", value: "ok" } });
    }
  }, 30000);

  it("resolves Module collection-valued record field lengths through persistent Rust stdio", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "record Box(xs: number[], ys: number[])",
      "module Example(input: Box) {",
      "  const empty: Box = Box(xs: [], ys: [])",
      "  const one: Box = Box(xs: [7], ys: [8])",
      "  const two: Box = Box(xs: [7, 13], ys: [2, 4])",
      "  const three: Box = Box(xs: [7, 13, 19], ys: [3, 5, 7])",
      "  const alias: Box = two",
      "  const boxes: Box[] = [two, three]",
      "  const selectedFieldLength: number = boxes[1].xs.length",
      "  const emptyLength: number = empty.xs.length",
      "  const oneLength: number = one.xs.length",
      "  const twoLength: number = two.xs.length",
      "  const threeLength: number = three.xs.length",
      "  const aliasLength: number = alias.xs.length",
      "  const twoFieldLength: number = two.ys.length",
      "  const threeFieldLength: number = three.ys.length",
      "  const inputLength: number = input.xs.length",
      "  const ordinary: number[] = [1, 2, 3]",
      "  const ordinaryLength: number = ordinary.length",
      "}",
      "instance Use = Example(input: Box(xs: [17, 19, 23, 29], ys: [1]))"
    ].join("\n"));
    const options = optionsFor(fixture);
    expect(isRustEligibleFixture(fixture)).toBe(true);

    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = await rustStdio!.evaluate(fixture.elements, options);
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
    for (const payload of [tsPayload, rustPayload]) {
      for (const [name, expected] of [
        ["emptyLength", 0],
        ["oneLength", 1],
        ["twoLength", 2],
        ["threeLength", 3],
        ["aliasLength", 2],
        ["selectedFieldLength", 3],
        ["twoFieldLength", 2],
        ["threeFieldLength", 3],
        ["inputLength", 4],
        ["ordinaryLength", 3]
      ] as const) {
        expectScalarNumberClose(scalarBindingFor(fixture, payload, name), expected);
      }
    }
  }, 30000);

  it("matches qualified Module exported record collection fields through persistent Rust stdio", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "record Bundle(amount: number, xs: number[])",
      "module M() {",
      "  const output: Bundle = Bundle(amount: 3, xs: [5, 11])",
      "  export { output: output }",
      "}",
      "module Direct(start: number, xs: number[]) {",
      "  const output: Bundle = Bundle(amount: start, xs: xs)",
      "  const ordinary: number[] = [1, 2]",
      "  export { output: output, ordinary: ordinary }",
      "}",
      "module Alias(start: number, xs: number[]) {",
      "  const local: Bundle = Bundle(amount: start, xs: xs)",
      "  const output: Bundle = local",
      "  export { output: output }",
      "}",
      "instance Use = M()",
      "instance A = Direct(start: 5, xs: [5, 11])",
      "instance B = Direct(start: 17, xs: [17, 19])",
      "instance AliasUse = Alias(start: 29, xs: [29, 31])",
      "const reducedFirst: number = Use.output.xs[0]",
      "const reducedSecond: number = Use.output.xs[1]",
      "const reducedLength: number = Use.output.xs.length",
      "const first: number = A.output.xs[0]",
      "const second: number = A.output.xs[1]",
      "const length: number = A.output.xs.length",
      "const otherFirst: number = B.output.xs[0]",
      "const otherLength: number = B.output.xs.length",
      "const aliasFirst: number = AliasUse.output.xs[0]",
      "const aliasLength: number = AliasUse.output.xs.length",
      "const directScalar: number = A.output.amount",
      "const ordinaryExportIndex: number = A.ordinary[1]",
      "const ordinaryExportLength: number = A.ordinary.length",
      "const outOfRange: number = A.output.xs[4]"
    ].join("\n"), true);
    expect(fixture.compiled?.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    const options = optionsFor(fixture);
    expect(isRustEligibleFixture(fixture)).toBe(true);

    // Constructing this input exercises the unchanged Rust payload validator
    // with the canonical field-contents collection IDs and producer nodes.
    const rustInput = buildRustEvaluationInput(fixture.elements, options);
    const rustCollections = rustInput.scalarProgram?.collectionValues ?? rustInput.bindingVersions?.collectionValues ?? [];
    const rustCollectionIds = new Set(rustCollections.map((collection) => collection.valueId));
    const compiledDoc = fixture.compiled!.doc;
    const initializerFor = (name: string) => {
      const binding = compiledDoc.bindingAnalysis?.catalog.bindings.find((candidate) => candidate.kind === "typed" && candidate.name === name);
      return compiledDoc.scalarProgram?.statements.find((statement) => statement.bindingId === binding?.id)?.declaration.initializer;
    };
    for (const name of ["reducedFirst", "reducedSecond", "first", "second", "otherFirst", "aliasFirst", "outOfRange"]) {
      const initializer = initializerFor(name);
      expect(initializer?.kind).toBe("collectionIndex");
      if (initializer?.kind !== "collectionIndex") throw new Error(`expected ${name} to lower to a collection index`);
      expect(initializer.collectionValueId).toMatch(/^record-field-contents:/);
      expect(rustCollectionIds.has(initializer.collectionValueId!)).toBe(true);
      expect(Number.isInteger(initializer.targetSourceOrder)).toBe(true);
      expect(initializer.targetSourceOrder).toBeGreaterThanOrEqual(0);
    }
    for (const name of ["reducedLength", "length", "otherLength", "aliasLength"]) {
      const initializer = initializerFor(name);
      expect(initializer?.kind).toBe("geometryProperty");
      if (initializer?.kind !== "geometryProperty") throw new Error(`expected ${name} to lower to collection length`);
      expect(initializer.collectionValueId).toMatch(/^record-field-contents:/);
      expect(rustCollectionIds.has(initializer.collectionValueId!)).toBe(true);
      expect(Number.isInteger(initializer.targetSourceOrder)).toBe(true);
      expect(initializer.targetSourceOrder).toBeGreaterThanOrEqual(0);
    }
    for (const [indexName, lengthName] of [
      ["reducedFirst", "reducedLength"],
      ["first", "length"],
      ["otherFirst", "otherLength"],
      ["aliasFirst", "aliasLength"]
    ] as const) {
      expect(initializerFor(indexName)?.targetSourceOrder).toBe(initializerFor(lengthName)?.targetSourceOrder);
    }

    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = await rustStdio!.evaluateInput(rustInput);
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
    for (const payload of [tsPayload, rustPayload]) {
      for (const [name, expected] of [
        ["reducedFirst", 5],
        ["reducedSecond", 11],
        ["reducedLength", 2],
        ["first", 5],
        ["second", 11],
        ["length", 2],
        ["otherFirst", 17],
        ["otherLength", 2],
        ["aliasFirst", 29],
        ["aliasLength", 2],
        ["directScalar", 5],
        ["ordinaryExportIndex", 2],
        ["ordinaryExportLength", 2]
      ] as const) {
        expectScalarNumberClose(scalarBindingFor(fixture, payload, name), expected);
      }
      expect(scalarBindingFor(fixture, payload, "outOfRange")).toMatchObject({
        status: "error",
        issueCode: "evaluation-collection-index-invalid"
      });
    }
  }, 30000);

  it("matches chained indexed record-field collections through persistent Rust stdio", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "record Bundle(xs: number[])",
      "const source: Bundle = Bundle(xs: [3, 5])",
      "const values: Bundle[] = [source]",
      "const rootFirst: number = values[0].xs[0]",
      "const rootSecond: number = values[0].xs[1]",
      "module M(items: Bundle[]) {",
      "  const mapped: Bundle[] = for item in items { item }",
      "  const recordIndex: number = 0",
      "  const fieldIndex: number = 1",
      "  const first: number = mapped[0].xs[0]",
      "  const second: number = mapped[0].xs[1]",
      "  const ordinaryFirst: number = items[0].xs[0]",
      "  const ordinarySecond: number = items[0].xs[1]",
      "  const dynamic: number = items[recordIndex].xs[fieldIndex]",
      "  export { first: first, second: second, ordinaryFirst: ordinaryFirst, ordinarySecond: ordinarySecond, dynamic: dynamic }",
      "}",
      "instance Use = M(items: values)",
      "const rootFirstResult: number = rootFirst",
      "const rootSecondResult: number = rootSecond",
      "const firstResult: number = Use.first",
      "const secondResult: number = Use.second",
      "const ordinaryFirstResult: number = Use.ordinaryFirst",
      "const ordinarySecondResult: number = Use.ordinarySecond",
      "const dynamicResult: number = Use.dynamic"
    ].join("\n"), true);
    const diagnostics = fixture.compiled?.diagnostics.filter((diagnostic) => diagnostic.severity === "error") ?? [];
    expect(diagnostics).toEqual([]);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const options = optionsFor(fixture);
    const collectionValues = fixture.compiled!.doc.scalarProgram?.collectionValues ?? [];
    const fieldIndexes = fixture.compiled!.doc.scalarProgram?.statements.flatMap((statement) => {
      const initializer = statement.declaration.initializer;
      return initializer.kind === "collectionIndex" &&
        (initializer.collectionValueId?.startsWith("record-field-contents:") || initializer.collectionSelection)
        ? [initializer]
        : [];
    }) ?? [];
    expect(fieldIndexes).toHaveLength(7);
    const direct = fieldIndexes.filter(initializer => !initializer.collectionSelection);
    const selected = fieldIndexes.filter(initializer => initializer.collectionSelection);
    expect(direct).toHaveLength(6);
    expect(selected).toHaveLength(1);
    const ids = fieldIndexes.flatMap(initializer => initializer.collectionSelection?.candidateValueIds ??
      (initializer.collectionValueId ? [initializer.collectionValueId] : []));
    expect(ids.length).toBe(7);
    expect(ids.every(id => id.startsWith("record-field-contents:") && collectionValues.some(value => value.valueId === id))).toBe(true);
    expect(selected[0]?.collectionValueId).toBeNull();

    const rustInput = buildRustEvaluationInput(fixture.elements, options);
    const rustCollectionValues = rustInput.scalarProgram?.collectionValues ?? rustInput.bindingVersions?.collectionValues ?? [];
    expect(rustCollectionValues).toEqual(collectionValues);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = await rustStdio!.evaluateInput(rustInput);
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
    for (const payload of [tsPayload, rustPayload]) {
      for (const [name, expected] of [
        ["rootFirstResult", 3],
        ["rootSecondResult", 5],
        ["firstResult", 3],
        ["secondResult", 5],
        ["ordinaryFirstResult", 3],
        ["ordinarySecondResult", 5],
        ["dynamicResult", 5]
      ] as const) {
        expectScalarNumberClose(scalarBindingFor(fixture, payload, name), expected);
      }
    }
  }, 30000);

  it("matches collection-valued fields selected from Module record maps through persistent Rust stdio", async () => {
    const source = [
      "nui 1",
      "record Bundle(amount: number, label: string, xs: number[])",
      'const empty: Bundle = Bundle(amount: 0, label: "empty", xs: [])',
      'const one: Bundle = Bundle(amount: 1, label: "one", xs: [7])',
      'const multi: Bundle = Bundle(amount: 2, label: "multi", xs: [3, 5])',
      'const otherFirst: Bundle = Bundle(amount: 7, label: "other first", xs: [19])',
      'const otherSecond: Bundle = Bundle(amount: 8, label: "other second", xs: [23, 29])',
      'const other: Bundle = Bundle(amount: 9, label: "other", xs: [11, 13, 17])',
      "const inputA: Bundle[] = [empty, one, multi]",
      "const inputB: Bundle[] = [otherFirst, otherSecond, other]",
      "const rootMapped: Bundle[] = for item in inputA { item }",
      "const rootSelected: Bundle = rootMapped[2]",
      "const rootAmount: number = rootSelected.amount",
      "const rootLabel: string = rootSelected.label",
      "module Mapper(items: Bundle[]) {",
      "  const mapped: Bundle[] = for item in items { item }",
      "  const transformed: Bundle[] = for item in items { Bundle(amount: item.amount + 10, label: item.label, xs: [31]) }",
      "  const emptyLengthValue: number = mapped[0].xs.length",
      "  const oneLengthValue: number = mapped[1].xs.length",
      "  const multiLengthValue: number = mapped[2].xs.length",
      "  const transformedLengthValue: number = transformed[2].xs.length",
      "  const selectedAmount: number = mapped[2].amount",
      "  const selectedLabel: string = mapped[2].label",
      "  const emptyLength: number = emptyLengthValue",
      "  const oneLength: number = oneLengthValue",
      "  const multiLength: number = multiLengthValue",
      "  const transformedAmount: number = transformed[2].amount",
      "  const transformedLabel: string = transformed[2].label",
      "  const transformedLength: number = transformedLengthValue",
      "  export { selectedAmount: selectedAmount, selectedLabel: selectedLabel, emptyLength: emptyLength, oneLength: oneLength, multiLength: multiLength, transformedAmount: transformedAmount, transformedLabel: transformedLabel, transformedLength: transformedLength }",
      "}",
      "instance A = Mapper(items: inputA)",
      "instance B = Mapper(items: inputB)",
      "const aAmount: number = A.selectedAmount",
      "const aLabel: string = A.selectedLabel",
      "const aEmptyLength: number = A.emptyLength",
      "const aOneLength: number = A.oneLength",
      "const aMultiLength: number = A.multiLength",
      "const aTransformedAmount: number = A.transformedAmount",
      "const aTransformedLabel: string = A.transformedLabel",
      "const aTransformedLength: number = A.transformedLength",
      "const bMultiLength: number = B.multiLength",
    ].join("\n");
    const fixture = fixtureFromSource(source, true);
    const repeated = fixtureFromSource(source, true);
    const options = optionsFor(fixture);
    expect(fixture.compiled?.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(isRustEligibleFixture(fixture)).toBe(true);

    const collectionValues = fixture.compiled!.doc.scalarProgram?.collectionValues ?? [];
    const repeatedCollectionValues = repeated.compiled!.doc.scalarProgram?.collectionValues ?? [];
    const recordMaps = collectionValues.filter((value) => value.kind === "recordMap");
    const repeatedRecordMaps = repeatedCollectionValues.filter((value) => value.kind === "recordMap");
    expect(recordMaps).toHaveLength(5);
    expect(recordMaps.map(({ sourceOrder }) => sourceOrder)).toEqual(
      repeatedRecordMaps.map(({ sourceOrder }) => sourceOrder)
    );
    expect(recordMaps.every(({ sourceOrder }) => Number.isInteger(sourceOrder) && sourceOrder >= 0)).toBe(true);

    const collectionById = new Map(collectionValues.map((value) => [value.valueId, value]));
    const fieldContents = collectionValues.filter((value) => value.valueId.startsWith("record-field-contents:"));
    expect(fieldContents.length).toBeGreaterThan(0);
    for (const value of fieldContents) {
      if (value.kind === "alias") expect(collectionById.has(value.targetValueId)).toBe(true);
    }
    const fieldContentLiterals = fieldContents.filter((value) => value.kind === "literal");
    expect(fieldContentLiterals).toContainEqual(expect.objectContaining({ kind: "literal", members: [] }));
    expect(fieldContentLiterals).toContainEqual(expect.objectContaining({ kind: "literal", members: [{ kind: "literal", type: { kind: "number" }, value: { kind: "number", value: 7 } }] }));
    expect(fieldContentLiterals).toContainEqual(expect.objectContaining({ kind: "literal", members: [{ kind: "literal", type: { kind: "number" }, value: { kind: "number", value: 31 } }] }));

    const rustInput = buildRustEvaluationInput(fixture.elements, options);
    const rustCollectionValues = rustInput.scalarProgram?.collectionValues ?? rustInput.bindingVersions?.collectionValues ?? [];
    expect(rustCollectionValues).toEqual(collectionValues);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = await rustStdio!.evaluateInput(rustInput);
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
    for (const payload of [tsPayload, rustPayload]) {
      for (const [name, expected] of [
        ["rootAmount", 2],
        ["rootLabel", "multi"],
        ["aAmount", 2],
        ["aLabel", "multi"],
        ["aEmptyLength", 0],
        ["aOneLength", 1],
        ["aMultiLength", 2],
        ["aTransformedAmount", 12],
        ["aTransformedLabel", "multi"],
        ["aTransformedLength", 1],
        ["bMultiLength", 3]
      ] as const) {
        if (typeof expected === "number") expectScalarNumberClose(scalarBindingFor(fixture, payload, name), expected);
        else expect(scalarBindingFor(fixture, payload, name)).toMatchObject({ status: "ok", value: { kind: "string", value: expected } });
      }
    }
  }, 30000);
});

it.skipIf(!runRustParity).each([
  ["offset typed axes", "offset(from: (n + 3, n + 5), dx: 1, dy: 2)", [6, 9], ["fromPoint:x", "fromPoint:y"]],
  ["offset typed x", "offset(from: (n + 3, 7), dx: 1, dy: 2)", [6, 9], ["fromPoint:x"]],
  ["offset typed y", "offset(from: (5, n + 5), dx: 1, dy: 2)", [6, 9], ["fromPoint:y"]],
  ["offset identical typed axes", "offset(from: (n + 3, n + 3), dx: 1, dy: 2)", [6, 7], ["fromPoint:x", "fromPoint:y"]],
  ["offset literal", "offset(from: (5, 7), dx: 1, dy: 2)", [6, 9], []],
  ["offset named", "offset(from: Seed, dx: 1, dy: 2)", [6, 9], []],
  ["offset derived", "offset(from: Control#start, dx: 1, dy: 2)", [6, 9], []],
  ["offset typed displacement", "offset(from: (5, 7), dx: n - 1, dy: n)", [6, 9], ["dx", "dy"]],
  ["polar typed axes", "polar(from: (n + 3, n + 5), angle: 0, distance: 2)", [7, 7], ["fromPoint:x", "fromPoint:y"]],
  ["polar literal", "polar(from: (5, 7), angle: 0, distance: 2)", [7, 7], []],
  ["polar named", "polar(from: Seed, angle: 0, distance: 2)", [7, 7], []],
] as const)("#2176 %s keeps canonical bindings and computes the expected point in both engines", async (_label, construction, [x, y], keys) => {
  const fixture = fixtureFromSource([
    "nui 1", "const n: number = 2", "point Seed = coordinate(x: n + 3, y: n + 5)",
    `point P = ${construction}`,
    "line Control = segment(start: (n + 3, n + 5), end: (10, 10))",
  ].join("\n"), true);
  expect(fixture.compiled!.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
  expect(isRustEligibleFixture(fixture)).toBe(true);
  const p = fixture.elements.find(element => element.name === "P")!;
  const control = fixture.elements.find(element => element.name === "Control")!;
  const options = optionsFor(fixture);
  const input = buildRustEvaluationInput(fixture.elements, options);
  expect(input.inspectionSelector).toBeUndefined();
  const entries = input.scalarExpressionPayload?.numericBindings ?? [];
  const ownEntries = entries.filter(entry => entry.elementId === p.id);
  expect.soft(ownEntries.map(entry => entry.parameterKey).sort()).toEqual(keys);
  const doc = fixture.compiled!.doc;
  const pIndex = doc.statements.findIndex(statement => statement.name === "P");
  for (const entry of ownEntries) {
    const binding = doc.numericBindings?.get(propertyBindingOccurrenceKey(pIndex, entry.parameterKey));
    expect(binding?.typedExpression).toBeDefined();
    expect(entry.typedExpression).toEqual(binding?.typedExpression);
    expect(entry.expression).toEqual(binding?.expression);
    expect(entry.references).toEqual(binding?.references.map(({ bindingId, expressionStart, expressionEnd }) => expect.objectContaining({ bindingId, expressionStart, expressionEnd })));
  }
  const seed = fixture.elements.find(element => element.name === "Seed")!;
  const seedIndex = doc.statements.findIndex(statement => statement.name === "Seed");
  expect(entries.filter(entry => entry.elementId === seed.id).map(entry => entry.parameterKey).sort()).toEqual(["x", "y"]);
  for (const key of ["x", "y"]) {
    expect(doc.numericBindings?.get(propertyBindingOccurrenceKey(seedIndex, key))?.typedExpression).toBeDefined();
  }
  expect(entries.filter(entry => entry.elementId === control.id).map(entry => entry.parameterKey).sort()).toEqual(["startPoint:x", "startPoint:y"]);
  for (const [engine, payload] of [["TS", evaluateElementsReferencePayload(fixture.elements, options)], ["Rust", await rustStdio!.evaluateInput(input)]] as const) {
    const evaluation = evaluationPayloadToResult(payload);
    expect.soft(evaluation.errors, engine).toEqual([]);
    expect.soft(evaluation.computedGeometry.get(p.id), engine).toMatchObject({ kind: "point", x, y });
    expect(evaluation.computedGeometry.get(control.id), engine).toMatchObject({ kind: "line", start: { x: 5, y: 7 }, end: { x: 10, y: 10 } });
  }
}, 30_000);

it.skipIf(!runRustParity)("#2176 unresolved anchor input follows the existing tuple evaluation failure rather than inventing a point", async () => {
  const fixture = fixtureFromSource([
    "nui 1",
    "point P = offset(from: (Missing + 3, 7), dx: 1, dy: 2)",
    "line Control = segment(start: (Missing + 3, 7), end: (10, 10))",
  ].join("\n"));
  expect(fixture.compiled!.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
  expect(isRustEligibleFixture(fixture)).toBe(true);
  const options = optionsFor(fixture);
  for (const [engine, payload] of [["TS", evaluateElementsReferencePayload(fixture.elements, options)], ["Rust", await rustStdio!.evaluate(fixture.elements, options)]] as const) {
    const result = evaluationPayloadToResult(payload);
    for (const name of ["P", "Control"]) {
      const id = fixture.elements.find(element => element.name === name)!.id;
      expect(result.computedGeometry.has(id), engine).toBe(false);
      expect(result.errors.some(error => error.elementId === id), engine).toBe(true);
    }
  }
}, 30_000);

it.skipIf(!runRustParity).each([
  ["offset", "offset(from: (n + 3, n + 5), dx: 1, dy: 2)", 6, 9],
  ["polar", "polar(from: (n + 3, n + 5), angle: 0, distance: 2)", 7, 7],
] as const)("#2176 exact minimal %s fixture preserves the declaration and raw axis identity", async (_label, construction, x, y) => {
  const source = `nui 1\nconst n: number = 2\npoint P = ${construction}`;
  const fixture = fixtureFromSource(source, true);
  const doc = fixture.compiled!.doc;
  expect(fixture.compiled!.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
  expect(isRustEligibleFixture(fixture)).toBe(true);
  const declaration = doc.bindingAnalysis!.catalog.bindings.filter(binding => binding.kind === "typed" && binding.name === "n");
  expect(declaration).toHaveLength(1);
  const declarationId = declaration[0]!.id;
  const p = fixture.elements.find(element => element.name === "P")!;
  if (p.type !== "offsetPoint" && p.type !== "polarOffsetPoint") throw new Error("expected an authored offset point");
  const statementIndex = doc.statements.findIndex(statement => statement.name === "P");
  expect(doc.statementMap?.elementIdByStatementIndex.get(statementIndex)).toEqual(p.id);
  const options = optionsFor(fixture);
  const wire = buildRustEvaluationInput(fixture.elements, options);
  expect(wire.inspectionSelector).toBeUndefined();
  const wirePoint = wire.elements.find(element => element.id === p.id);
  const optionEntries = options.numericBindingEntries?.filter(entry => entry.elementId === p.id) ?? [];
  const wireEntries = wire.scalarExpressionPayload?.numericBindings.filter(entry => entry.elementId === p.id) ?? [];
  for (const entries of [optionEntries, wireEntries]) {
    expect(entries.map(entry => entry.parameterKey).sort()).toEqual(["fromPoint:x", "fromPoint:y"]);
  }
  for (const [axis, spelling, addend] of [["x", "n + 3", 3], ["y", "n + 5", 5]] as const) {
    const key = `fromPoint:${axis}`;
    const from = source.indexOf(spelling);
    const to = from + spelling.length;
    expect(from).toBeGreaterThan(source.indexOf("point P"));
    const raw = p.fromPoint?.mode === "coordinate" ? p.fromPoint[axis] : undefined;
    expect(raw).toMatchObject({ kind: "expression", expression: spelling });
    expect(wirePoint).toMatchObject({ fromPoint: { mode: "coordinate", [axis]: { kind: "expression", expression: spelling } } });
    const binding = doc.numericBindings?.get(propertyBindingOccurrenceKey(statementIndex, key));
    expect(binding).toMatchObject({
      parameterKey: key,
      expression: spelling,
      references: [{
        bindingId: declarationId,
        name: "n",
        site: { statementIndex },
        physicalNameSpan: { segments: [{ from, to: from + 1 }] }
      }],
      typedExpression: {
        kind: "binary", operator: "+", type: { kind: "number" },
        left: { kind: "reference", bindingId: declarationId },
        right: { kind: "numberLiteral", value: addend }
      }
    });
    expect(source.slice(from, to)).toBe(spelling);
    for (const entries of [optionEntries, wireEntries]) {
      expect(entries.find(entry => entry.parameterKey === key)).toMatchObject({
        elementId: p.id, parameterKey: key, expression: spelling,
        typedExpression: {
          kind: "binary", operator: "+", left: { kind: "reference", bindingId: declarationId },
          right: { kind: "numberLiteral", value: addend }
        },
        references: [{ bindingId: declarationId, expressionStart: 0, expressionEnd: 1 }]
      });
    }
  }
  for (const [engine, payload] of [["TS", evaluateElementsReferencePayload(fixture.elements, options)], ["Rust", await rustStdio!.evaluateInput(wire)]] as const) {
    const evaluation = evaluationPayloadToResult(payload);
    expect(evaluation.errors, engine).toEqual([]);
    expect(evaluation.computedGeometry.get(p.id), engine).toMatchObject({ kind: "point", x, y });
  }
}, 30_000);

describe.runIf(runRustParity)("#2310 Source Layer boolean publication", () => {
  it.each([false, true])("retains ordinary geometry and formal output effects of a shared Boolean (%s)", show => {
    const sourceFor = (flag: boolean) => [
      "nui 1", `const Show: boolean = ${flag}`, "layer Guide", "namespace Pattern {",
      "  line Base in Guide = segment(start: (10, 10), end: (30, 10))",
      "  if (Show) {", "    line Optional in Guide = segment(start: (40, 20), end: (50, 20))", "  }",
      "}", "group PatternSet = Pattern::*", "layout Sheet {", "  place PatternSet(at: (0, 0))", "}",
      "svg PatternSVG(layout: Sheet, layers: [Guide], margin: 0)"
    ].join("\n");
    const before = fixtureFromSource(sourceFor(!show), true);
    const compiled = before.compiled!.doc;
    const statementIndex = compiled.statements.findIndex(statement => statement.kind === "layerDeclaration" && statement.name === "Guide");
    const statementId = compiled.statementMap?.statementIdByStatementIndex?.get(statementIndex);
    expect(statementId).toBeTruthy();
    const patched = planDslLayerVisibilityOperation({
      compiled, sourceText: sourceFor(!show), sourceRevision: compiled.spans.sourceMap.sourceRevision,
      operation: { targets: [{ kind: "declaration", statementId: statementId! }], visible: show }
    });
    expect(patched).toBeNull();
    // This comparison is against an independently authored ordinary edit.
    const fixture = fixtureFromSource(sourceFor(show), true);
    const target = fixture.compiled!.doc;
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const [base, optional] = ["Base", "Optional"].map(
      name => fixture.elements.find(element => element.name?.split("::").at(-1) === name)!.id
    );
    const typeScript = evaluateElementsReferencePayload(fixture.elements, optionsFor(fixture));
    const productionRust = evaluateWithRustFixture(repoRoot, fixture, parityExecutionOptions("rustFixtureParityBinaryPath"));
    const main = { kind: "line", start: { x: 10, y: 10 }, end: { x: 30, y: 10 } };
    const enabled = { kind: "line", start: { x: 40, y: 20 }, end: { x: 50, y: 20 } };
    for (const payload of [typeScript, productionRust]) {
      expect(payload.errors).toEqual([]);
      expect(scalarBindingFor(fixture, payload, "Show")).toMatchObject({
        status: "ok", value: { kind: "boolean", value: show }
      });
      expect(payload.effectiveEnabledElementIds).toContain(base);
      expect(payload.effectiveVisibleElementIds).toContain(base);
      const result = evaluationPayloadToResult(payload);
      if(!show)expect(result.conditionInactiveElementIds?.has(optional)).toBe(true);
      expect(result.computedGeometry.get(base)).toMatchObject(main);
      if (show) expect(result.computedGeometry.get(optional)).toMatchObject(enabled);
      else expect(result.computedGeometry.has(optional)).toBe(false);
      const svg = buildOutputPlan({ compiledDocument: target, output: target.document.svgOutputs[0]!, evaluation: result });
      expect(svg.drawables).toMatchObject(show ? [main, enabled] : [main]);
      expect(svg.drawables.map(drawable => drawable.name)).toEqual(show ? ["Base", "Optional"] : ["Base"]);
    }
  });
});
