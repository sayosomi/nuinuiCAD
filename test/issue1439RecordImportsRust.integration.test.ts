import { queryDslDefinition } from "@nuinuicad/nui-language";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, expect, it } from "vitest";
import { buildRecordImport as compileRecordImport } from "./issue1439Support";
import { SavedDocumentArtifactCache } from "@nuinuicad/nui-language/workspace";
import { createRustStdioParityClient, fixtureFromSource as compileFixtureFromSource, normalizeParityPayload } from "./evaluationParitySupport";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { evaluationPayloadToResult, type EvaluationPayload } from "../src/geometry/evaluationPayload";
import { buildEvaluationOptions } from "../src/geometry/productionEvaluationContext";
import { prepareRustEvaluation } from "../src/geometry/rustEvaluationRunner";

import { canonicalRegressionSource } from "./canonicalRegressionSource";

const read = (name: string) => canonicalRegressionSource(readFileSync(`test/fixtures/issue-1439/${name}`, "utf8"));
const forwardMembers = [
  ["left::out", "left.out"], ["right::out", "right.out"],
  ["right::width", "right.width"], ["rows::out", "rows.out"],
  ["missing::out", "missing.out"], ["present::out", "present.out"],
  ["left::anchor.x", "left.anchor#x"], ["right::anchor", "right.anchor"]
] as const;
const authoredReplayMembers: Readonly<Record<string, readonly (readonly [string, string])[]>> = {
  "root.nui": forwardMembers,
  "same-document.nui": forwardMembers,
  "wrappers.nui": [
    ["factory::out", "factory.out"], ["maybeRows::out", "maybeRows.out"],
    ["absentRows::out", "absentRows.out"], ["presentRows::out", "presentRows.out"],
    ["nestedFactory::out", "nestedFactory.out"], ["relay::out", "relay.out"]
  ],
  "modules.nui": [["nested::out", "nested.out"]]
};
const readAuthoredReplay = (name: string) => {
  // Only instance-member and geometry sites change; archived fixtures and observations stay sealed.
  let source = read(name);
  for (const [legacy, authored] of authoredReplayMembers[name] ?? []) {
    if (!source.includes(legacy)) throw new Error(`Missing expected ${legacy} in ${name}`);
    source = source.replaceAll(legacy, authored);
  }
  return source;
};
const buildRecordImport = (source: string, saved: Record<string, string>, cache?: SavedDocumentArtifactCache) =>
  compileRecordImport(source, saved, cache, true);
const fixtureFromSource = (source: string) => compileFixtureFromSource(source, true);
let rust: ReturnType<typeof createRustStdioParityClient>;
beforeAll(() => { rust = createRustStdioParityClient(process.cwd()); }, 120_000);
afterAll(() => { rust?.dispose(); });

for (const rootName of ["root.nui", "same-document.nui", "wrappers.nui"]) it(`preserves ${rootName} nested fields, collections, optionals and asymmetric Modules in reference and persistent Rust`, async () => {
  const { graph, analysis, compiled, errors } = await buildRecordImport(readAuthoredReplay(rootName), Object.fromEntries(
    ["seam.nui", "facade.nui", "modules.nui"].map(name => [name, readAuthoredReplay(name)])
  ));
  expect(graph.valid, JSON.stringify([...graph.nodes.values()].map(n => ({ id: n.documentId, errors: n.sourceDiagnostics })))).toBe(true);
  expect(analysis.valid, JSON.stringify(analysis.diagnostics)).toBe(true);
  expect(errors).toEqual([]);
  if (!compiled.document || !compiled.statementMap || compiled.majorVersion === null) throw new Error("fixture failed to compile");
  const document = { ...compiled, document: compiled.document, statementMap: compiled.statementMap, majorVersion: compiled.majorVersion };
  const elements = document.document.elements;
  const options = buildEvaluationOptions({ compiledDocument: document });
  const prepared = prepareRustEvaluation(elements, options);
  expect(prepared.rustEligible).toBe(true);
  const expected = rootName === "wrappers.nui"
    ? { selectedWidth: 31, conditionalWidth: 41, firstWidth: 47, secondWidth: 17, rowWidth: 17, nestedWidth: 59, factoryWidth: 67, forwardedMaybeWidth: 17, absentRowsLength: 71, presentRowsLength: 1, nestedFactoryWidth: 79, nestedFactoryAbsent: 101, nestedFactoryLength: 1, relayedWidth: 17 }
    : JSON.parse(read("observations.json")) as Record<string, number>;
  const assertObservations = (payload: EvaluationPayload) => {
    const result = evaluationPayloadToResult(payload);
    for (const [name, value] of Object.entries(expected)) {
      const binding = compiled.bindingAnalysis?.catalog.bindings.find(b => b.name === name);
      expect(binding, name).toBeDefined();
      expect(result.computedScalarBindings?.get(binding!.id), `${name}: ${JSON.stringify(result.computedScalarBindings?.get(binding!.id))}`).toMatchObject({ status: "ok", value: { kind: "number", value } });
    }
    expect(result.errors).toEqual([]);
    expect(result.geometryValueErrors ?? []).toEqual([]);
    if (rootName !== "wrappers.nui") {
      const point = elements.find(e => e.name === "Result");
      expect(point).toBeDefined();
      expect(result.computedGeometry.get(point!.id)).toMatchObject({ x: 30, y: 36 });
    }
  };
  const reference = evaluateElementsReferencePayload(elements, options);
  assertObservations(reference);
  const production = await rust.evaluateInput(prepared.input);
  assertObservations(production);
  expect(normalizeParityPayload(production)).toEqual(normalizeParityPayload(reference));
});

it.each([
  ["same-document.nui", "const rejected: Corner = rows::out[1]"],
  ["same-document.nui", "const rejected: Settings = rows.out[1]"],
  ["same-document.nui", "const rejected: number = left.out.maybe.width"],
  ["same-document.nui", "const rejected: number = left.out.inner?.width ?? 0"],
  ["wrappers.nui", "const rejected: number = presentRows.out.length"],
  ["wrappers.nui", "const rejected: number = absentRows.out?#length ?? 0"]
])("rejects incorrect public Record access in %s: %s", async (fixture, statement) => {
  const root = `${readAuthoredReplay(fixture).trimEnd()}\n${statement}`;
  const { graph, analysis, errors } = await buildRecordImport(root, Object.fromEntries(
    ["seam.nui", "facade.nui", "modules.nui"].map(name => [name, readAuthoredReplay(name)])
  ));
  const line = root.split("\n").length;
  const graphSourceErrors = graph.nodes.get(graph.rootDocumentId)?.sourceDiagnostics ?? [];
  expect(errors.some(issue => issue.line === line) ||
    graphSourceErrors.some(issue => issue.line === line && issue.severity === "error") ||
    analysis.diagnostics.some(issue => issue.location?.source.documentId === graph.rootDocumentId &&
      issue.location.range.from >= root.lastIndexOf(statement)),
    JSON.stringify({ errors: errors.map(issue => [issue.code, issue.line]),
      graph: graphSourceErrors.map(issue => [issue.code, issue.line]), analysis: analysis.diagnostics })
  ).toBe(true);
});

it("same-document control uses the ordinary compiler", () => {
  expect(() => fixtureFromSource(readAuthoredReplay("same-document.nui"))).not.toThrow();
});

it.each([false, true])("#1658 record construction (defaulted=%s) uses the correct values", async (defaulted) => {
  const source = [
    "nui 1",
    "const pad: number = 5",
    defaulted ? "record Seam(wide: number = pad + 2, narrow: number = 1)" : "record Seam(wide: number, narrow: number)",
    defaulted ? "const a: Seam = Seam()" : "const a: Seam = Seam(wide: 7, narrow: 1)",
    defaulted ? "const b: Seam = Seam(wide: 10)" : "const b: Seam = Seam(wide: 10, narrow: 1)",
    "const firstWide: number = a.wide",
    "const firstNarrow: number = a.narrow",
    "const secondWide: number = b.wide",
    "const secondNarrow: number = b.narrow"
  ].join("\n");
  const fixture = fixtureFromSource(source);
  const compiled = fixture.compiled!.doc;
  const options = buildEvaluationOptions({ compiledDocument: compiled });
  const prepared = prepareRustEvaluation(fixture.elements, options);
  expect(prepared.rustEligible).toBe(true);
  const expected = { firstWide: 7, firstNarrow: 1, secondWide: 10, secondNarrow: 1 };
  const reference = evaluateElementsReferencePayload(fixture.elements, options);
  const production = await rust.evaluateInput(prepared.input);
  for (const payload of [reference, production]) {
    const result = evaluationPayloadToResult(payload);
    expect(result.errors).toEqual([]);
    for (const [name, value] of Object.entries(expected)) {
      const binding = compiled.bindingAnalysis?.catalog.bindings.find(entry => entry.name === name);
      expect(binding, name).toBeDefined();
      expect(result.computedScalarBindings?.get(binding!.id), name).toMatchObject({
        status: "ok", value: { kind: "number", value }
      });
    }
  }
});

it("#1658 checks an overridden initializer at the definition site", () => {
  const source = [
    "nui 1",
    'record Seam(wide: number = "wrong")',
    "const a: Seam = Seam(wide: 12)"
  ].join("\n");
  expect(() => fixtureFromSource(source)).toThrow(/scalar-type-mismatch/);
});

it("#1658 resolves a same-document default before a Module caller's shadowing parameter", async () => {
  const fixture = fixtureFromSource([
    "nui 1",
    "const pad: number = 5",
    "record Seam(wide: number = pad + 2)",
    "module Draft(pad: number) {",
    "  const seam: Seam = Seam()",
    "  const width: number = seam.wide",
    "  export { width: width }",
    "}",
    "instance Front = Draft(pad: 100)",
    "const result: number = Front.width"
  ].join("\n"));
  const compiled = fixture.compiled!.doc;
  const options = buildEvaluationOptions({ compiledDocument: compiled });
  const prepared = prepareRustEvaluation(fixture.elements, options);
  expect(prepared.rustEligible).toBe(true);
  const binding = compiled.bindingAnalysis?.catalog.bindings.find(entry => entry.name === "result");
  expect(binding).toBeDefined();
  const reference = evaluateElementsReferencePayload(fixture.elements, options);
  const production = await rust.evaluateInput(prepared.input);
  for (const payload of [reference, production]) {
    const result = evaluationPayloadToResult(payload);
    expect(result.errors).toEqual([]);
    expect(result.computedScalarBindings?.get(binding!.id)).toMatchObject({
      status: "ok", value: { kind: "number", value: 7 }
    });
  }
});

it("#1658 keeps explicit none and skips a runtime-invalid default when overridden", async () => {
  const fixture = fixtureFromSource([
    "nui 1",
    "record Seam(wide: number? = 7, narrow: number = 1 / 0)",
    "const seam: Seam = Seam(wide: none, narrow: 12)",
    "const width: number = seam.wide ?? 99",
    "const narrow: number = seam.narrow"
  ].join("\n"));
  const compiled = fixture.compiled!.doc;
  const options = buildEvaluationOptions({ compiledDocument: compiled });
  const prepared = prepareRustEvaluation(fixture.elements, options);
  expect(prepared.rustEligible).toBe(true);
  const reference = evaluateElementsReferencePayload(fixture.elements, options);
  const production = await rust.evaluateInput(prepared.input);
  for (const payload of [reference, production]) {
    const result = evaluationPayloadToResult(payload);
    expect(result.errors).toEqual([]);
    for (const [name, value] of Object.entries({ width: 99, narrow: 12 })) {
      const binding = compiled.bindingAnalysis?.catalog.bindings.find(entry => entry.name === name);
      expect(binding, name).toBeDefined();
      expect(result.computedScalarBindings?.get(binding!.id), name).toMatchObject({
        status: "ok", value: { kind: "number", value }
      });
    }
  }
});

it.each([[7, false], [13, false], [7, true]])("#1658 uses the saved definition through a facade (width=%s, module=%s)", async (width, module) => {
  const root = [
    "nui 1",
    'import "./facade.nui" as F',
    "const pad: number = 101",
    ...(module ? [
      "module Draft(seam: F::Seam) {",
      "  const width: number = seam.wide",
      "  export { width: width }",
      "}",
      "instance Front = Draft(seam: F::Seam())",
      "const result: number = Front.width"
    ] : [
      "const seam: F::Seam = F::Seam()",
      "const result: number = seam.wide"
    ])
  ].join("\n");
  const { graph, analysis, compiled, errors } = await buildRecordImport(root, {
    "seam.nui": ["nui 1", `const pad: number = ${width - 2}`, "export record Seam(wide: number = pad + 2)"].join("\n"),
    "facade.nui": ["nui 1", 'import "./seam.nui" as S', "export S::Seam"].join("\n")
  });
  expect(graph.valid, JSON.stringify([...graph.nodes.values()].map(node => ({ id: node.documentId, source: node.sourceDiagnostics, api: node.publicApiDiagnostics, imports: node.imports })))).toBe(true);
  expect(analysis.valid, JSON.stringify(analysis.diagnostics)).toBe(true);
  expect(errors).toEqual([]);
  if (!compiled.document || !compiled.statementMap || compiled.majorVersion === null) throw new Error("fixture failed to compile");
  const doc = { ...compiled, document: compiled.document, statementMap: compiled.statementMap, majorVersion: compiled.majorVersion };
  const options = buildEvaluationOptions({ compiledDocument: doc });
  const prepared = prepareRustEvaluation(doc.document.elements, options);
  expect(prepared.rustEligible).toBe(true);
  const binding = compiled.bindingAnalysis?.catalog.bindings.find(entry => entry.name === "result");
  expect(binding).toBeDefined();
  const reference = evaluateElementsReferencePayload(doc.document.elements, options);
  const production = await rust.evaluateInput(prepared.input);
  for (const payload of [reference, production]) {
    const result = evaluationPayloadToResult(payload);
    expect(result.errors).toEqual([]);
    expect(result.computedScalarBindings?.get(binding!.id)).toMatchObject({
      status: "ok", value: { kind: "number", value: width }
    });
  }
});

it("#1658 materializes point, nested record, and collection defaults", async () => {
  const fixture = fixtureFromSource([
    "nui 1",
    "const pad: number = 6",
    "record Corner(width: number = pad)",
    "record Seam(origin: point = coordinate(x: pad, y: 8), corner: Corner = Corner(), xs: number[] = [pad, 12])",
    "const seam: Seam = Seam()",
    "const width: number = seam.corner.width",
    "const count: number = seam.xs.length",
    "point Result = coordinate(x: seam.origin#x, y: seam.origin#y)"
  ].join("\n"));
  const compiled = fixture.compiled!.doc;
  const options = buildEvaluationOptions({ compiledDocument: compiled });
  const prepared = prepareRustEvaluation(fixture.elements, options);
  expect(prepared.rustEligible).toBe(true);
  const reference = evaluateElementsReferencePayload(fixture.elements, options);
  const production = await rust.evaluateInput(prepared.input);
  for (const payload of [reference, production]) {
    const result = evaluationPayloadToResult(payload);
    expect(result.errors).toEqual([]);
    for (const [name, value] of Object.entries({ width: 6, count: 2 })) {
      const binding = compiled.bindingAnalysis?.catalog.bindings.find(entry => entry.name === name);
      expect(binding, name).toBeDefined();
      expect(result.computedScalarBindings?.get(binding!.id), name).toMatchObject({
        status: "ok", value: { kind: "number", value }
      });
    }
    const point = fixture.elements.find(element => element.name === "Result");
    expect(point).toBeDefined();
    expect(result.computedGeometry.get(point!.id)).toMatchObject({ x: 6, y: 8 });
  }
});

it.each([
  { expression: "Corner()", facade: false },
  { expression: "Corner(width: pad)", facade: false },
  { expression: "Corner(width: pad)", facade: true },
  { expression: "privateCorner", facade: true }
])("#1658 preserves imported structural defaults and private dependencies ($expression, $facade)", async ({ expression, facade }) => {
  const root = [
    "nui 1",
    `import "./${facade ? "facade" : "seam"}.nui" as S`,
    "const pad: number = 101",
    "const seam: S::Seam = S::Seam()",
    "const width: number = seam.corner.width",
    "const count: number = seam.xs.length",
    "point Result = coordinate(x: seam.origin#x, y: seam.origin#y)"
  ].join("\n");
  const { graph, analysis, compiled, errors } = await buildRecordImport(root, {
    ...(facade ? { "facade.nui": 'nui 1\nimport "./seam.nui" as Source\nexport Source::Seam' } : {}),
    "seam.nui": [
      "nui 1",
      "const pad: number = 6",
      expression === "Corner()" ? "record Corner(width: number = pad)" : "record Corner(width: number)",
      ...(expression === "privateCorner" ? ["const privateCorner: Corner = Corner(width: pad)"] : []),
      `export record Seam(origin: point = coordinate(x: pad, y: 8), corner: Corner = ${expression}, xs: number[] = [pad, 12])`
    ].join("\n")
  });
  expect(graph.valid, JSON.stringify([...graph.nodes.values()].map(n => ({ id: n.documentId, errors: n.sourceDiagnostics })))).toBe(true);
  expect(analysis.valid, JSON.stringify(analysis.diagnostics)).toBe(true);
  expect(errors).toEqual([]);
  if (!compiled.document || !compiled.statementMap || compiled.majorVersion === null) throw new Error("fixture failed to compile");
  const doc = { ...compiled, document: compiled.document, statementMap: compiled.statementMap, majorVersion: compiled.majorVersion };
  const options = buildEvaluationOptions({ compiledDocument: doc });
  const prepared = prepareRustEvaluation(doc.document.elements, options);
  expect(prepared.rustEligible).toBe(true);
  const reference = evaluateElementsReferencePayload(doc.document.elements, options);
  const production = await rust.evaluateInput(prepared.input);
  for (const payload of [reference, production]) {
    const result = evaluationPayloadToResult(payload);
    expect(result.errors).toEqual([]);
    for (const [name, value] of Object.entries({ width: 6, count: 2 })) {
      const binding = compiled.bindingAnalysis?.catalog.bindings.find(entry => entry.name === name);
      expect(binding, name).toBeDefined();
      expect(result.computedScalarBindings?.get(binding!.id), name).toMatchObject({
        status: "ok", value: { kind: "number", value }
      });
    }
    const point = doc.document.elements.find(element => element.name === "Result");
    expect(point).toBeDefined();
    expect(result.computedGeometry.get(point!.id)).toMatchObject({ x: 6, y: 8 });
  }
});

it("#1659 gives each instance its own forward computed dependencies in TS and real Rust", async () => {
  const fixture = fixtureFromSource([
    "nui 1",
    "const allowance: number = 5",
    "record Seam(wide: number = 7) {",
    "  const double: number = self.notch * 2",
    "  const notch: number = self.wide + allowance",
    "}",
    "const first: Seam = Seam()",
    "const second: Seam = Seam(wide: 10)",
    "const alias: Seam = first",
    "const a: number = first.notch",
    "const b: number = alias.double",
    "const c: number = second.notch",
    "const d: number = second.double",
    "record Garment(seam: Seam)",
    "const sleeve: Garment = Garment(seam: Seam(wide: 20))",
    "const e: number = sleeve.seam.notch",
    "const selected: Seam = if (false) {",
    "  Seam(wide: 2)",
    "} else {",
    "  Seam()",
    "}",
    "const f: number = selected.double",
    "const rows: Seam[] = [first, second]",
    "const indexed: Seam = rows[1]",
    "const g: number = indexed.notch",
    "const absent: Seam? = none",
    "const recovered: Seam = absent ?? first",
    "const h: number = recovered.notch",
    "const i: number = absent?.notch ?? 83"
  ].join("\n"));
  const compiled = fixture.compiled!.doc;
  const options = buildEvaluationOptions({ compiledDocument: compiled });
  const prepared = prepareRustEvaluation(fixture.elements, options);
  expect(prepared.rustEligible).toBe(true);
  const reference = evaluateElementsReferencePayload(fixture.elements, options);
  const production = await rust.evaluateInput(prepared.input);
  for (const payload of [reference, production]) {
    const result = evaluationPayloadToResult(payload);
    expect(result.errors).toEqual([]);
    for (const [name, value] of Object.entries({ a: 12, b: 24, c: 15, d: 30, e: 25, f: 24, g: 15, h: 12, i: 83 })) {
      const binding = compiled.bindingAnalysis?.catalog.bindings.find(entry => entry.name === name);
      expect(binding, name).toBeDefined();
      expect(result.computedScalarBindings?.get(binding!.id), name).toMatchObject({
        status: "ok", value: { kind: "number", value }
      });
    }
  }
});

it("#1659 computes only the selected lazy constructor's members", async () => {
  const fixture = fixtureFromSource([
    "nui 1",
    "record Seam(wide: number) {",
    "  const double: number = self.notch * 2",
    "  const notch: number = self.wide + 50 / self.wide",
    "}",
    "const absent: Seam? = none",
    "const recovered: Seam = absent ?? Seam(wide: 10)",
    "const present: Seam? = Seam(wide: 25)",
    "const kept: Seam = present ?? Seam(wide: 0)",
    "const a: number = recovered.notch",
    "const b: number = recovered.double",
    "const c: number = kept.notch",
    "const d: number = kept.double"
  ].join("\n"));
  const compiled = fixture.compiled!.doc;
  const options = buildEvaluationOptions({ compiledDocument: compiled });
  const prepared = prepareRustEvaluation(fixture.elements, options);
  expect(prepared.rustEligible).toBe(true);
  const reference = evaluateElementsReferencePayload(fixture.elements, options);
  const production = await rust.evaluateInput(prepared.input);
  for (const payload of [reference, production]) {
    const result = evaluationPayloadToResult(payload);
    expect(result.errors).toEqual([]);
    for (const [name, value] of Object.entries({ a: 15, b: 30, c: 27, d: 54 })) {
      const binding = compiled.bindingAnalysis?.catalog.bindings.find(entry => entry.name === name);
      expect(binding, name).toBeDefined();
      expect(result.computedScalarBindings?.get(binding!.id), name).toMatchObject({
        status: "ok", value: { kind: "number", value }
      });
    }
  }
});

it("#1659 imports definition-owned dependencies for a lazy constructor without eager instances", async () => {
  const { graph, analysis, compiled, errors } = await buildRecordImport([
    "nui 1",
    'import "./seam.nui" as S',
    "const offset: number = 101",
    "record Input(width: number)",
    "const input: Input = Input(width: 12)",
    "const inputs: Input[] = [input]",
    "const mapped: S::Seam[] = for item in inputs { S::Seam(wide: item.width) }",
    "const mappedResult: number = mapped[0].double",
    "const absent: S::Seam? = none",
    "const fallback: S::Seam = absent ?? S::Seam()",
    "const result: number = fallback.double"
  ].join("\n"), {
    "seam.nui": [
      "nui 1",
      "const offset: number = 5",
      "export record Seam(wide: number = offset + 5) {",
      "  const double: number = self.notch * 2",
      "  const notch: number = self.wide + offset",
      "}"
    ].join("\n")
  });
  expect(graph.valid).toBe(true);
  expect(analysis.valid, JSON.stringify(analysis.diagnostics)).toBe(true);
  expect(errors).toEqual([]);
  if (!compiled.document || !compiled.statementMap || compiled.majorVersion === null) throw new Error("fixture failed to compile");
  const doc = { ...compiled, document: compiled.document, statementMap: compiled.statementMap, majorVersion: compiled.majorVersion };
  const options = buildEvaluationOptions({ compiledDocument: doc });
  const prepared = prepareRustEvaluation(doc.document.elements, options);
  expect(prepared.rustEligible).toBe(true);
  const reference = evaluateElementsReferencePayload(doc.document.elements, options);
  const production = await rust.evaluateInput(prepared.input);
  for (const payload of [reference, production]) {
    const result = evaluationPayloadToResult(payload);
    expect(result.errors).toEqual([]);
    for (const [name, value] of Object.entries({ mappedResult: 34, result: 30 })) {
      const binding = compiled.bindingAnalysis?.catalog.bindings.find(entry => entry.name === name);
      expect(binding, name).toBeDefined();
      expect(result.computedScalarBindings?.get(binding!.id), name).toMatchObject({
        status: "ok", value: { kind: "number", value }
      });
    }
  }
});

it("#1659 preserves computed record fields through identity and constructor maps", async () => {
  const fixture = fixtureFromSource([
    "nui 1",
    "const increment: number = 5",
    "record Seam(wide: number) {",
    "  const double: number = self.notch * 2",
    "  const notch: number = self.wide + increment",
    "}",
    "const first: Seam = Seam(wide: 7)",
    "const second: Seam = Seam(wide: 20)",
    "const rows: Seam[] = [first, second]",
    "const shifted: Seam[] = for item in rows { Seam(wide: item.wide + 3) }",
    "const aliases: Seam[] = for item in rows { item }",
    "const fromComputed: Seam[] = for item in rows { Seam(wide: item.notch * 2) }",
    "const dangerous: Seam[] = for item in rows { Seam(wide: 78 / (20 - item.wide)) }",
    "const idx: number = 1",
    "const a: number = shifted[0].notch",
    "const b: number = shifted[idx].double",
    "const c: number = aliases[0].notch",
    "const d: number = aliases[idx].double",
    "const e: number = fromComputed[idx].notch",
    "const f: number = dangerous[0].notch"
  ].join("\n"));
  const compiled = fixture.compiled!.doc;
  const options = buildEvaluationOptions({ compiledDocument: compiled });
  const prepared = prepareRustEvaluation(fixture.elements, options);
  expect(prepared.rustEligible).toBe(true);
  const reference = evaluateElementsReferencePayload(fixture.elements, options);
  const production = await rust.evaluateInput(prepared.input);
  for (const payload of [reference, production]) {
    const result = evaluationPayloadToResult(payload);
    expect(result.errors).toEqual([]);
    for (const [name, value] of Object.entries({ a: 15, b: 56, c: 12, d: 50, e: 55, f: 11 })) {
      const binding = compiled.bindingAnalysis?.catalog.bindings.find(entry => entry.name === name);
      expect(binding, name).toBeDefined();
      expect(result.computedScalarBindings?.get(binding!.id), name).toMatchObject({
        status: "ok", value: { kind: "number", value }
      });
    }
  }
});

it("#1659 an imported computed expression closes over its defining Source through a facade", async () => {
  const root = [
    "nui 1",
    'import "./facade.nui" as F',
    "const allowance: number = 101",
    "const first: F::Seam = F::Seam()",
    "const second: F::Seam = F::Seam(wide: 10)",
    "const a: number = first.notch",
    "const b: number = second.double",
    "module Draft(value: F::Seam) {",
    "  const local: F::Seam = F::Seam(wide: 20)",
    "  const width: number = value.notch + local.notch",
    "  const out: F::Seam = local",
    "  export { width: width, out: out }",
    "}",
    "instance fromRoot = Draft(value: first)",
    "instance fromInline = Draft(value: F::Seam(wide: 10))",
    "const c: number = fromRoot.width",
    "const d: number = fromInline.width",
    "const e: number = fromInline.out.notch",
    "const aliased: F::Seam = fromInline.out",
    "const f: number = aliased.double"
  ].join("\n");
  const cache = new SavedDocumentArtifactCache();
  for (const allowance of [5, 9]) {
    const { graph, analysis, compiled, errors } = await buildRecordImport(root, {
      "seam.nui": [
        "nui 1",
        `const allowance: number = ${allowance}`,
        "export record Seam(wide: number = 7) {",
        "  const double: number = self.notch * 2",
        "  const notch: number = self.wide + allowance",
        "}"
      ].join("\n"),
      "facade.nui": 'nui 1\nimport "./seam.nui" as S\nexport S::Seam'
    }, cache);
    expect(graph.valid).toBe(true);
    expect(analysis.valid, JSON.stringify(analysis.diagnostics)).toBe(true);
    expect(errors).toEqual([]);
    if (!compiled.document || !compiled.statementMap || compiled.majorVersion === null) throw new Error("fixture failed to compile");
    const doc = { ...compiled, document: compiled.document, statementMap: compiled.statementMap, majorVersion: compiled.majorVersion };
    const options = buildEvaluationOptions({ compiledDocument: doc });
    const prepared = prepareRustEvaluation(doc.document.elements, options);
    expect(prepared.rustEligible).toBe(true);
    const reference = evaluateElementsReferencePayload(doc.document.elements, options);
    const production = await rust.evaluateInput(prepared.input);
    for (const payload of [reference, production]) {
      const result = evaluationPayloadToResult(payload);
      expect(result.errors).toEqual([]);
      for (const [name, value] of Object.entries(allowance === 5
        ? { a: 12, b: 30, c: 37, d: 40, e: 25, f: 50 }
        : { a: 16, b: 38, c: 45, d: 48, e: 29, f: 58 })) {
        const binding = compiled.bindingAnalysis?.catalog.bindings.find(entry => entry.name === name);
        expect(binding, name).toBeDefined();
        expect(result.computedScalarBindings?.get(binding!.id), name).toMatchObject({
          status: "ok", value: { kind: "number", value }
        });
      }
    }
  }
});

it("#1658 gives line, path, and choice defaults their declared immutable value semantics", async () => {
  const fixture = fixtureFromSource([
    "nui 1",
    "record Cut(",
    "  edge: line = segment(start: (0, 0), end: (3, 4)),",
    "  outline: path = polyline(points: [(0, 0), (3, 0), (3, 4)], closed: false),",
    "  side: choice(left, right) = @left,",
    ")",
    "const cut: Cut = Cut()",
    "const length: number = cut.edge#length",
    "const outlineLength: number = cut.outline#length",
    "const firstSide: boolean = cut.side == @left"
  ].join("\n"));
  const compiled = fixture.compiled!.doc;
  const options = buildEvaluationOptions({ compiledDocument: compiled });
  const prepared = prepareRustEvaluation(fixture.elements, options);
  expect(prepared.rustEligible).toBe(true);
  const reference = evaluateElementsReferencePayload(fixture.elements, options);
  const production = await rust.evaluateInput(prepared.input);
  for (const payload of [reference, production]) {
    const result = evaluationPayloadToResult(payload);
    expect(result.errors).toEqual([]);
    for (const [name, expected] of Object.entries({
      length: { kind: "number", value: 5 },
      outlineLength: { kind: "number", value: 7 },
      firstSide: { kind: "boolean", value: true }
    })) {
      const binding = compiled.bindingAnalysis?.catalog.bindings.find(entry => entry.name === name);
      expect(binding, name).toBeDefined();
      expect(result.computedScalarBindings?.get(binding!.id), name).toMatchObject({ status: "ok", value: expected });
    }
  }
});

it("#1658 reports an invalid saved default even when the importing constructor overrides it", async () => {
  const source = [
    "nui 1",
    'import "./seam.nui" as S',
    "const seam: S::Seam = S::Seam(width: 12)"
  ].join("\n");
  const { analysis } = await buildRecordImport(source, {
    "seam.nui": 'nui 1\nexport record Seam(width: number = "not a number")'
  });
  expect(analysis.valid).toBe(false);
  expect(JSON.stringify(analysis.diagnostics)).toContain("scalar-type-mismatch");
});

it("#1658 preserves the defining scope inside a record-valued conditional", async () => {
  const fixture = fixtureFromSource([
    "nui 1",
    "const pad: number = 7",
    "record Seam(width: number = pad)",
    "namespace G {",
    "  const pad: number = 100",
    "  const first: Seam = if (true) {",
    "    Seam()",
    "  } else {",
    "    Seam(width: 3)",
    "  }",
    "  const width: number = first.width",
    "  point Result = coordinate(x: width, y: 0)",
    "}"
  ].join("\n"));
  const compiled = fixture.compiled!.doc;
  const options = buildEvaluationOptions({ compiledDocument: compiled });
  const prepared = prepareRustEvaluation(fixture.elements, options);
  expect(prepared.rustEligible).toBe(true);
  const reference = evaluateElementsReferencePayload(fixture.elements, options);
  const production = await rust.evaluateInput(prepared.input);
  for (const payload of [reference, production]) {
    const result = evaluationPayloadToResult(payload);
    expect(result.errors).toEqual([]);
    const point = fixture.elements.find(element => element.name === "Result");
    expect(point).toBeDefined();
    expect(result.computedGeometry.get(point!.id)).toMatchObject({ x: 7, y: 0 });
  }
});

it.each(["match", "for"] as const)("#1658 defaults remain bound through %s and a whole-record alias", async (mode) => {
  const fixture = fixtureFromSource([
    "nui 1",
    "const pad: number = 7",
    "record Seam(width: number = pad)",
    "namespace G {",
    "  const pad: number = 100",
    ...(mode === "match" ? [
      "  const side: choice(left, right) = @left",
      "  const first: Seam = match side {",
      "    @left => Seam()",
      "    @right => Seam(width: 3)",
      "  }"
    ] : [
      "  const src: Seam[] = [Seam(width: 1), Seam(width: 2)]",
      "  const mapped: Seam[] = for item in src { Seam() }",
      "  const first: Seam = mapped[1]"
    ]),
    "  const aliased: Seam = first",
    "  point Result = coordinate(x: aliased.width, y: 0)",
    "}"
  ].join("\n"));
  const options = buildEvaluationOptions({ compiledDocument: fixture.compiled!.doc });
  const prepared = prepareRustEvaluation(fixture.elements, options);
  expect(prepared.rustEligible).toBe(true);
  const reference = evaluateElementsReferencePayload(fixture.elements, options);
  const production = await rust.evaluateInput(prepared.input);
  for (const payload of [reference, production]) {
    const result = evaluationPayloadToResult(payload);
    expect(result.errors).toEqual([]);
    const point = fixture.elements.find(element => element.name === "Result");
    expect(point).toBeDefined();
    expect(result.computedGeometry.get(point!.id)).toMatchObject({ x: 7, y: 0 });
  }
});

it.each([[100, 7], [10, 3]])("#1658 keeps identically positioned caller and default reads distinct (caller length=%s)", async (callerLength, expected) => {
  const definition = "record Seam(width: number = Edge#length)";
  const condition = "const firstLong: Seam = if (Edge#length > 50) {";
  expect(definition.indexOf("Edge")).toBe(condition.indexOf("Edge"));
  const fixture = fixtureFromSource([
    "nui 1",
    "line Edge = segment(start: (0, 0), end: (7, 0))",
    definition,
    "namespace G {",
    `  line Edge = segment(start: (0, 0), end: (${callerLength}, 0))`,
    `  ${condition}`,
    "    Seam()",
    "  } else {",
    "    Seam(width: 3)",
    "  }",
    "  point Result = coordinate(x: firstLong.width, y: 0)",
    "}"
  ].join("\n"));
  const options = buildEvaluationOptions({ compiledDocument: fixture.compiled!.doc });
  const prepared = prepareRustEvaluation(fixture.elements, options);
  expect(prepared.rustEligible).toBe(true);
  const reference = evaluateElementsReferencePayload(fixture.elements, options);
  const production = await rust.evaluateInput(prepared.input);
  for (const payload of [reference, production]) {
    const result = evaluationPayloadToResult(payload);
    expect(result.errors).toEqual([]);
    const point = fixture.elements.find(element => element.name === "Result");
    expect(point).toBeDefined();
    expect(result.computedGeometry.get(point!.id)).toMatchObject({ x: expected, y: 0 });
  }
});

it("#1678 preserves local numeric dependencies through imported record and Module calls", async () => {
  const root = [
    "nui 1", 'import "./lib.nui" as lib',
    "const L: number = 120",
    "const Size: lib::Dimensions = lib::Dimensions(width: L, height: .width * 0.5)",
    "point Root = coordinate(x: Size.width, y: Size.height)",
    "instance Use = lib::Sample(height: 40, width: .height * 2)"
  ].join("\n");
  const library = [
    "nui 1",
    "export record Dimensions(width: number, height: number)",
    "export module Sample(width: number, height: number) {",
    "  point Local = coordinate(x: width, y: height)",
    "  export { Local: Local }",
    "}"
  ].join("\n");
  const { graph, analysis, compiled, errors } = await buildRecordImport(root, { "lib.nui": library });
  expect(graph.valid, JSON.stringify([...graph.nodes.values()].map(node => node.sourceDiagnostics))).toBe(true);
  expect(analysis.valid, JSON.stringify(analysis.diagnostics)).toBe(true);
  expect(errors).toEqual([]);
  if (!compiled.document || !compiled.statementMap || compiled.majorVersion === null) throw new Error("fixture failed to compile");
  const source = { normalizedSource: graph.rootSource.normalizedSource, sourceRevision: graph.rootSource.sourceRevision };
  for (const name of ["width", "height"]) {
    const from = source.normalizedSource.indexOf("." + name + " *") + 1;
    const target = source.normalizedSource.lastIndexOf(name + ":", from);
    expect(queryDslDefinition({ source, position: from + 1, semantic: { compiled, sourceRevision: source.sourceRevision } }))
      .toEqual({ referenceRange: { from, to: from + name.length }, declarationRange: { from: target, to: target + name.length } });
  }
  const options = buildEvaluationOptions({ compiledDocument: { ...compiled, document: compiled.document, statementMap: compiled.statementMap, majorVersion: compiled.majorVersion } });
  const elements = compiled.document.elements;
  const prepared = prepareRustEvaluation(elements, options);
  expect(prepared.rustEligible).toBe(true);
  for (const payload of [evaluateElementsReferencePayload(elements, options), await rust.evaluateInput(prepared.input)]) {
    const result = evaluationPayloadToResult(payload);
    expect(result.errors).toEqual([]);
    const points = [...result.computedGeometry.values()].filter(value => value.kind === "point");
    expect(points).toEqual(expect.arrayContaining([
      expect.objectContaining({ x: 120, y: 60 }),
      expect.objectContaining({ x: 80, y: 40 })
    ]));
  }
});
