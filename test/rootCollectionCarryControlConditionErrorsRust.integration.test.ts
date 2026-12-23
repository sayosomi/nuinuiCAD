import { compileDslDocument, geometryValueOccurrenceKey, parseDslSnapshot, recordFieldCollectionValueIdFor, recordScalarBindingIdFor, recordValueCollectionIdFor, type TypedScalarExpression } from "@nuinuicad/nui-language";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { evaluationPayloadToResult, type EvaluationPayload } from "../src/geometry/evaluationPayload";
import { buildEvaluationOptions } from "../src/geometry/productionEvaluationContext";
import { canUseRustEvaluationForElements } from "../src/geometry/rustEvaluationEligibility";
import { buildRustEvaluationInput } from "../src/geometry/rustEvaluationInput";
import {
  createRustStdioParityClient,
  fixtureFromSource,
  isRustEligibleFixture,
  normalizeParityPayload,
  optionsFor
} from "./evaluationParitySupport";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");

const scalarFor = (
  fixture: ReturnType<typeof fixtureFromSource>,
  payload: EvaluationPayload,
  name = "result"
) => {
  const binding = fixture.compiled?.doc.bindingAnalysis?.catalog.bindings.find(
    (candidate) => candidate.kind === "typed" && candidate.name === name
  );
  if (!binding) throw new Error(`typed binding ${name} not found`);
  return evaluationPayloadToResult(payload).computedScalarBindings?.get(binding.id);
};

const normalizePersistentParityPayload = (payload: EvaluationPayload): unknown => {
  const normalized = normalizeParityPayload(payload);
  if (!normalized || typeof normalized !== "object" || Array.isArray(normalized)) return normalized;
  const record = normalized as Record<string, unknown>;
  const computedScalarBindings = record.computedScalarBindings;
  if (!Array.isArray(computedScalarBindings)) return normalized;
  return {
    ...record,
    computedScalarBindings: [...computedScalarBindings].sort((left, right) =>
      String((left as { bindingId?: unknown }).bindingId ?? "")
        .localeCompare(String((right as { bindingId?: unknown }).bindingId ?? ""))
    )
  };
};

type CarryCase = {
  name: string;
  source: string;
  error?: string;
  expectedValue?: number;
  resultBinding?: string;
};

const cases: CarryCase[] = [
  {
    name: "minimal selected collection-if carry decision preserves remainder-by-zero",
    source: [
      "nui 1",
      "for i in range(min: 0, max: 0, step: 1) carry a: number[] = [0] {",
      "  const b: number[] = if (5 % 0 > 0) { [1] } else { [2] }",
      "  next a = b",
      "}",
      "const result: number = a[0]"
    ].join("\n"),
    error: "evaluation-remainder-by-zero"
  },
  {
    name: "the equivalent collection-if failure without carry keeps its diagnostic",
    source: [
      "nui 1",
      "const b: number[] = if (5 % 0 > 0) { [1] } else { [2] }",
      "const result: number = b[0]"
    ].join("\n"),
    error: "evaluation-remainder-by-zero"
  },
  {
    name: "a successful selected condition carries its selected value through an alias",
    source: [
      "nui 1",
      "for i in range(min: 0, max: 0, step: 1) carry a: number[] = [0] {",
      "  const selected: number[] = if (i == 0) { [11, 12] } else { [21] }",
      "  const alias: number[] = selected",
      "  next a = alias",
      "}",
      "const result: number = a[1]"
    ].join("\n"),
    expectedValue: 12
  },
  {
    name: "an unselected failing collection branch remains lazy",
    source: [
      "nui 1",
      "const source: number[] = [1]",
      "for i in range(min: 0, max: 0, step: 1) carry a: number[] = [0] {",
      "  const failing: number[] = for x in source { x / 0 }",
      "  const selected: number[] = if (i == 0) { [2] } else { failing }",
      "  next a = selected",
      "}",
      "const result: number = a[0]"
    ].join("\n"),
    expectedValue: 2
  },
  {
    name: "a selected collection member body failure survives carry resolution",
    source: [
      "nui 1",
      "const source: number[] = [1]",
      "for i in range(min: 0, max: 0, step: 1) carry a: number[] = [0] {",
      "  const failing: number[] = for x in source { x / 0 }",
      "  const selected: number[] = if (i == 0) { failing } else { [2] }",
      "  next a = selected",
      "}",
      "const result: number = a[0]"
    ].join("\n"),
    error: "evaluation-divide-by-zero"
  },
  {
    name: "an optional match scrutinee failure survives carry snapshot materialization",
    source: [
      "nui 1",
      "const selector: number? = 5 % 0",
      "for i in range(min: 0, max: 0, step: 1) carry a: number[] = [] {",
      "  const selected: number[] = match selector { none => [0] some value => [value] }",
      "  next a = selected",
      "}",
      "const result: number = a[0]"
    ].join("\n"),
    error: "evaluation-remainder-by-zero"
  },
  {
    name: "a choice match scrutinee failure survives carry snapshot materialization",
    source: [
      "nui 1",
      "const selector: choice(left, right) = if (5 % 0 > 0) { @left } else { @right }",
      "for i in range(min: 0, max: 0, step: 1) carry a: number[] = [] {",
      "  const selected: number[] = match selector { @left => [1] @right => [2] }",
      "  next a = selected",
      "}",
      "const result: number = a[0]"
    ].join("\n"),
    error: "evaluation-remainder-by-zero"
  },
  {
    name: "a nested carry propagates an inner committed decision failure",
    source: [
      "nui 1",
      "for i in range(min: 0, max: 0, step: 1) carry outer: number[] = [] {",
      "  for j in range(min: 0, max: 0, step: 1) carry inner: number[] = [] {",
      "    const selected: number[] = if (5 % 0 > 0) { [4] } else { [5] }",
      "    next inner = selected",
      "  }",
      "  next outer = inner",
      "}",
      "const result: number = outer[0]"
    ].join("\n"),
    error: "evaluation-remainder-by-zero"
  },
  {
    name: "a Module-local optional match preserves a failed scrutinee through its carry",
    source: [
      "nui 1",
      "module Select() {",
      "  const localSelector: number? = 5 % 0",
      "  for i in range(min: 0, max: 0, step: 1) carry selected: number[] = [] {",
      "    const branch: number[] = match localSelector { none => [31] some value => [value] }",
      "    next selected = branch",
      "  }",
      "  const first: number = selected[0]",
      "  export { first: first }",
      "}",
      "instance Example = Select()",
      "const result: number = Example.first"
    ].join("\n"),
    error: "evaluation-remainder-by-zero"
  },
  {
    name: "a successful Module-local optional match retains its selected binder",
    source: [
      "nui 1",
      "module Select(p: number?) {",
      "  const localSelector: number? = p",
      "  for i in range(min: 0, max: 0, step: 1) carry selected: number[] = [] {",
      "    const branch: number[] = match localSelector { none => [0] some value => [value] }",
      "    next selected = branch",
      "  }",
      "  const first: number = selected[0]",
      "  export { first: first }",
      "}",
      "instance Example = Select(p: 17)",
      "const result: number = Example.first"
    ].join("\n"),
    expectedValue: 17
  }
];

describe("SAY-484 collection carry control-condition errors through persistent Rust stdio", () => {
  let rustStdio: ReturnType<typeof createRustStdioParityClient> | undefined;

  beforeAll(() => {
    rustStdio = createRustStdioParityClient(repoRoot);
  }, 120_000);

  afterAll(() => rustStdio?.dispose());

  it.each(cases)("$name", async (testCase) => {
    const fixture = fixtureFromSource(testCase.source, true);
    const compiled = fixture.compiled?.doc;
    if (!compiled) throw new Error(`${testCase.name}: expected a compiled fixture`);
    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error"), testCase.name).toEqual([]);

    const options = optionsFor(fixture);
    expect(isRustEligibleFixture(fixture), testCase.name).toBe(true);

    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = await rustStdio!.evaluate(fixture.elements, options);
    expect(normalizePersistentParityPayload(rustPayload), testCase.name).toEqual(
      normalizePersistentParityPayload(tsPayload)
    );

    for (const payload of [tsPayload, rustPayload]) {
      const value = scalarFor(fixture, payload, testCase.resultBinding);
      if (testCase.error) {
        expect(value, testCase.name).toMatchObject({ status: "error", issueCode: testCase.error });
        expect(JSON.stringify(payload), testCase.name).not.toContain("evaluation-collection-index-unavailable");
        expect(JSON.stringify(payload), testCase.name).toContain(testCase.error);
      } else {
        expect(value, testCase.name).toMatchObject({
          status: "ok",
          value: { kind: "number", value: testCase.expectedValue }
        });
      }
    }
  }, 60_000);
});

describe("#2430 ordinary array control condition", () => {
  let rust: ReturnType<typeof createRustStdioParityClient>;
  beforeAll(() => { rust = createRustStdioParityClient(repoRoot); }, 120_000);
  afterAll(() => rust?.dispose());

  const families = ["record", "immutable geometry", "geometry builtin", "optional record", "drawable control"] as const;
  const roles = ["condition and literal", "condition only", "literal only"] as const;
  const cells = (["root", "group"] as const).flatMap(scope => ([false, true] as const).flatMap(absolute =>
    families.flatMap(family => roles.map(role => ({scope, absolute, family, role, none: false})))));
  const optionalControls = (["root", "group"] as const).map(scope =>
    ({scope, absolute: true, family: "optional record" as const, role: "condition and literal" as const, none: true}));

  it.each([...cells, ...optionalControls])("$scope $family $role absolute=$absolute none=$none", async ({scope, absolute, family, role, none}) => {
    const qualify = (name: string) => absolute ? (scope === "group" ? `::Front::${name}` : `::${name}`) : name;
    const term = {
      record: `${qualify("pair")}.x`,
      "immutable geometry": `${qualify("Anchor")}#x`,
      "geometry builtin": `distance(${qualify("Origin")}, ${qualify("Anchor")})`,
      "optional record": `(${qualify("maybe")}.inner?.x ?? 0)`,
      "drawable control": `${qualify("Origin")}#x`
    }[family];
    const lines = [
      "point Origin = coordinate(x: 7, y: 0)",
      "point Twin = coordinate(x: 7, y: 0)",
      "const Anchor: point = coordinate(x: 7, y: 1)",
      "const pair: Pair = Pair(x: 7)",
      "const twin: Pair = Pair(x: 7)",
      `const maybe: Box = Box(inner: ${none ? "none" : "pair"})`,
      "const xs: number[] = [7]",
      `const out: number[] = if (${role === "literal only" ? "true" : `(${term}) > 0`}) { ${role === "condition only" ? "[8]" : `[(${term}) + 1]`} } else { xs }`,
      "point Probe = coordinate(x: out[0], y: 0)"
    ];
    const source = ["nui 1", "record Pair(x: number)", "record Box(inner: Pair?)", ...(scope === "group" ? ["namespace Front {", ...lines.map(line => `  ${line}`), "}"] : lines)].join("\n");
    const snapshot = { normalizedSource: source, sourceRevision: 17 };
    const preparsed = parseDslSnapshot(snapshot, true);
    const authoredIds = new Map(preparsed.statements.map((_, index) => [index, `fixed:2430:${scope}:${index}`]));
    const compiled = compileDslDocument(source, { preparsed, assignedElementIds: authoredIds, assignedStatementIds: authoredIds });
    expect(compiled.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
    const elements = compiled.document.elements;
    const probe = elements.find(element => element.name === "Probe");
    expect(probe).toBeDefined();
    const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: compiled.document.evaluationLimitIndex });
    expect(canUseRustEvaluationForElements(elements, options)).toBe(true);
    const input = buildRustEvaluationInput(elements, options);
    const ts = evaluationPayloadToResult(evaluateElementsReferencePayload(elements, options));
    const native = await rust.evaluateInput(input).then(evaluationPayloadToResult, error => ({ error: String(error) }));
    // Independent identity oracle: derive expected owners/fields from the
    // authored declarations, never from the condition or selected map itself.
    const sourceDoc = compiled!;
    const identityFor = (name: string) => {
      const index = sourceDoc.statements.findIndex(statement => statement.name === name);
      const id = sourceDoc.statementMap.statementIdByStatementIndex?.get(index);
      if (!id) throw new Error(`Missing authored statement identity for ${name}`);
      return id;
    };
    const descriptor = (input.bindingVersions?.collectionValues ?? input.scalarProgram?.collectionValues ?? [])
      .find(value => value.valueId === identityFor("out"));
    if (descriptor?.kind !== "if") throw new Error("Missing compiled controlled collection");
    const unwrap = (node: TypedScalarExpression): TypedScalarExpression =>
      node.kind === "group" ? unwrap(node.expression) : node;
    const anchor = { sourceStatementId: identityFor("Anchor"), instancePath: [] };
    const origin = elements.find(element => element.name === "Origin")!.id;
    const pairField = { recordStatementId: identityFor("Pair"), fieldIndex: 0 };
    const maybeFieldPath = [{ recordStatementId: identityFor("Box"), fieldIndex: 0 }, pairField];
    const maybeRecord = recordValueCollectionIdFor([], identityFor("maybe"));
    const expectedProjection = recordFieldCollectionValueIdFor(maybeRecord, pairField, maybeFieldPath);
    const delta = 0; // Pure namespaces add no runtime source-order entry.
    expect(descriptor.sourceOrder).toBe(6 + delta);
    const valueOrder = 1.5 + delta;
    const admitted = (node: TypedScalarExpression, placement: "condition" | "member") => {
      const authored = unwrap(node);
      if (family === "record") {
        const bindingId = recordScalarBindingIdFor(identityFor("pair"), pairField);
        expect(authored).toMatchObject({ kind: "reference", bindingId });
        const version = input.bindingVersions?.versions.find(entry => entry.bindingId === bindingId);
        expect(version).toMatchObject({ bindingId, sourceOrder: 2 + delta });
        expect(version?.versionId).toBe(version?.statementId);
        expect(version?.statementId).toContain(identityFor("pair"));
      }
      if (family === "immutable geometry") expect(authored).toMatchObject({
        kind: "geometryProperty", property: "x", geometryValueOccurrence: anchor, targetSourceOrder: valueOrder
      });
      if (family === "drawable control") expect(authored).toMatchObject({
        kind: "geometryProperty", property: "x", elementId: origin
      });
      if (family === "geometry builtin") expect(authored).toMatchObject({ kind: "call", target: { kind: "builtin", name: "distance" },
        args: [{ kind: "geometryReference", target: { statementId: origin, statementIndex: delta, stagePath: ["final"] } },
          { kind: "geometryReference", target: { kind: "geometryValue", occurrence: anchor, statementIndex: valueOrder } }]
      });
      if (family === "optional record") {
        if (authored.kind !== "binary" || authored.operator !== "??") throw new Error("Missing authored fallback");
        expect(unwrap(authored.left)).toMatchObject({ kind: "optionalMember", target: {
          kind: "recordField", collectionValueId: expectedProjection,
          targetSourceOrder: placement === "condition" ? 4 + delta : 8 + (scope === "group" ? 1 : 0),
          field: { ...pairField, fieldPath: maybeFieldPath }
        } });
        expect((input.bindingVersions?.collectionValues ?? input.scalarProgram?.collectionValues)?.find(
          value => value.valueId === expectedProjection
        )).toMatchObject({ kind: "recordField", sourceValueId: maybeRecord, sourceOrder: 4 + delta,
          field: { ...pairField, fieldPath: maybeFieldPath } });
      }
    };
    if (role === "literal only") expect(descriptor.condition).toMatchObject({ kind: "booleanLiteral", value: true });
    else {
      if (descriptor.condition.kind !== "binary" || descriptor.condition.operator !== ">") {
        throw new Error("Missing authored condition");
      }
      admitted(descriptor.condition.left, "condition");
    }
    const selected = (input.bindingVersions?.collectionValues ?? input.scalarProgram?.collectionValues ?? [])
      .find(value => value.valueId === descriptor.thenValueId);
    if (role === "condition only") expect(selected).toMatchObject({ kind: "literal", members: [
      { kind: "literal", value: { kind: "number", value: 8 } }
    ] });
    else {
      if (selected?.kind !== "map" || selected.body.kind !== "binary" || selected.body.operator !== "+") {
        throw new Error("Missing selected compiled map");
      }
      expect(selected).toMatchObject({ valueId: `${identityFor("out")}:then`,
        sourceValueId: `${identityFor("out")}:then:literal-ordinals`,
        binderId: `${identityFor("out")}:then:literal-member`, sourceOrder: sourceDoc.statements.findIndex(statement => statement.name === "out") });
      expect((input.bindingVersions?.collectionValues ?? input.scalarProgram?.collectionValues)?.find(
        value => value.valueId === selected.sourceValueId)).toMatchObject({ kind: "literal",
          members: [{ kind: "literal", value: { kind: "number", value: 0 } }] });
      admitted(selected.body.left, "member");
    }
    if (family === "geometry builtin" || family === "immutable geometry") {
      expect(input.geometryValueProgram?.find(entry => entry.sourceStatementId === anchor.sourceStatementId))
        .toMatchObject({ occurrence: anchor, sourceExecutionPosition: valueOrder });
      const edges = input.scalarExpressionPayload?.conditionalDependencyGraph?.edges.filter(edge =>
        edge.from.id === probe?.id && edge.to.kind === "geometry-value" && edge.to.id === geometryValueOccurrenceKey(anchor)) ?? [];
      if (role !== "literal only") {
        expect(edges.some(edge => edge.requiredness === "required" && !edge.activation)).toBe(true);
      } else {
        expect(edges.some(edge => edge.requiredness === "required")).toBe(false);
      }
      if (role !== "condition only") {
        expect(edges).toContainEqual(expect.objectContaining({ requiredness: "conditional", activation: { guards: [
          expect.objectContaining({ controllerId: expect.stringContaining(`collection:${identityFor("out")}`),
            branch: "then", controllerExpression: descriptor.condition })
        ] } }));
      }
    }
    const x = none ? 7 : role === "condition only" ? 8 : family === "geometry builtin" ? 2 : 8;
    const actual = {
      ts: ts.computedGeometry.get(probe!.id),
      rust: "error" in native ? native.error : native.computedGeometry.get(probe!.id)
    };
    expect(actual).toMatchObject({ts: {kind: "point", x, y: 0}, rust: {kind: "point", x, y: 0}});
  }, 60_000);
});
