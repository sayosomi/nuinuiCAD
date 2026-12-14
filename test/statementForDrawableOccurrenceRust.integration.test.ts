import { renderHook, waitFor } from "@testing-library/react";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { emptyDocument, geometryValueOccurrenceKey } from "@nuinuicad/nui-language";
import { compileCanonicalText, regenerateCanonicalFromModel } from "@nuinuicad/nui-language/document";
import type { GeometryInputTarget } from "../src/types/geometry";
import { evaluationPayloadToResult } from "../src/geometry/evaluationPayload";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { useEvaluationEngine } from "../src/geometry/useEvaluationEngine";
import { buildRustEvaluationInput } from "../src/geometry/rustEvaluationInput";
import type { RustEvaluationTransport } from "../src/geometry/rustEvaluationRunner";
import {
  createRustStdioParityClient,
  fixtureFromSource,
  isRustEligibleFixture,
  normalizeParityPayload,
  optionsFor,
  runtimeDiagnosticsFor,
  type EvaluationFixture
} from "./evaluationParitySupport";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");

let rustStdio: ReturnType<typeof createRustStdioParityClient>;

const expectCompiledWithoutErrors = (fixture: EvaluationFixture) => {
  if (!fixture.compiled) throw new Error("fixture has no compiled document");
  expect(fixture.compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
};

const evaluateBoth = async (fixture: EvaluationFixture) => {
  const options = optionsFor(fixture);
  const referencePayload = evaluateElementsReferencePayload(fixture.elements, options);
  const rustPayload = await rustStdio.evaluate(fixture.elements, options);
  expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(referencePayload));
  return {
    options,
    referencePayload,
    rustPayload,
    reference: evaluationPayloadToResult(referencePayload),
    rust: evaluationPayloadToResult(rustPayload)
  };
};

const elementNamed = (fixture: EvaluationFixture, name: string) => {
  const element = fixture.elements.find((candidate) => candidate.name === name);
  if (!element) throw new Error(`fixture has no element ${name}`);
  return element;
};

const geometryFor = (
  fixture: EvaluationFixture,
  result: ReturnType<typeof evaluationPayloadToResult>,
  name: string
) => result.computedGeometry.get(elementNamed(fixture, name).id);

const generatedLinesFor = (
  fixture: EvaluationFixture,
  result: ReturnType<typeof evaluationPayloadToResult>,
  name: string
) => result.forGroupGeneratedRows
  .filter((row) => row.templateElementId === elementNamed(fixture, name).id)
  .map((row) => {
    const geometry = result.computedGeometry.get(row.generatedElementId);
    if (geometry?.kind !== "line") throw new Error(`generated ${name} has no line geometry`);
    return { row, geometry };
  });

const geometryTargetsFor = (fixture: EvaluationFixture, consumerName: string): GeometryInputTarget[] => {
  const id = elementNamed(fixture, consumerName).id;
  const parameters = fixture.compiled?.doc.geometryInputTargetsByElementId?.get(id);
  return [...(parameters?.values() ?? [])].flatMap((value) =>
    Array.isArray(value) ? [...value] : [value as GeometryInputTarget]
  );
};

const sourceOrderFor = (fixture: EvaluationFixture, elementName: string) => {
  const id = elementNamed(fixture, elementName).id;
  return optionsFor(fixture).scalarExecutionPositionByElementId?.get(id) ??
    fixture.compiled?.doc.statementMap.byElementId.get(id)?.statementIndex ??
    -1;
};

const occurrenceTargetFor = (fixture: EvaluationFixture, consumerName: string) => {
  const target = geometryTargetsFor(fixture, consumerName).find((candidate) => candidate.kind === "forGroupOccurrence");
  if (!target || target.kind !== "forGroupOccurrence") {
    throw new Error(`${consumerName} has no canonical forGroupOccurrence target`);
  }
  return target;
};

const occurrencePointsFor = (
  fixture: EvaluationFixture,
  result: ReturnType<typeof evaluationPayloadToResult>,
  templateElementId: string
) => result.forGroupGeneratedRows
  .filter((row) => row.templateElementId === templateElementId)
  .map((row) => {
    const geometry = result.computedGeometry.get(row.generatedElementId);
    if (geometry?.kind !== "point") throw new Error("generated point occurrence has no point geometry");
    return { row, point: { x: geometry.x, y: geometry.y } };
  });

const scalarNumberFor = (
  fixture: EvaluationFixture,
  result: ReturnType<typeof evaluationPayloadToResult>,
  name: string
) => {
  const binding = fixture.compiled?.doc.bindingAnalysis?.catalog.bindings.find((candidate) => candidate.name === name);
  if (!binding) throw new Error(`fixture has no scalar binding ${name}`);
  return result.computedScalarBindings?.get(binding.id);
};

const recordsWith = (root: unknown, predicate: (record: Record<string, unknown>) => boolean) => {
  const matches: Record<string, unknown>[] = [];
  const visit = (value: unknown) => {
    if (Array.isArray(value)) {
      value.forEach(visit);
      return;
    }
    if (!value || typeof value !== "object") return;
    const record = value as Record<string, unknown>;
    if (predicate(record)) matches.push(record);
    Object.values(record).forEach(visit);
  };
  visit(root);
  return matches;
};

const issueMessagesFor = (result: ReturnType<typeof evaluationPayloadToResult>, elementName: string) =>
  result.errors.filter((error) => error.elementName === elementName).map((error) => error.message);

describe("statement-for drawable occurrence targets through persistent Rust stdio", () => {
  beforeAll(() => {
    rustStdio = createRustStdioParityClient(repoRoot);
  }, 120_000);

  afterAll(() => rustStdio?.dispose());

  it.each([
    { source: "[3, 7]", expected: 7 },
    { source: "[7, 3]", expected: 3 },
    { source: "[3]", expected: 3 },
    { source: "[]", expected: 1 }
  ])("selects the local scalar iteration slot for $source", async ({ source, expected }) => {
    for (const alias of [false, true]) {
      const fixture = fixtureFromSource([
        "nui 1",
        "const item: number = 99",
        `const Inputs: number[] = ${source}`,
        "for item in Inputs carry last: number = 1 {",
        "  const rooted: number = ::item",
        "  point Body = coordinate(x: rooted, y: 0)",
        ...(alias ? ["  const value: number = item"] : []),
        `  next last = ${alias ? "value" : "item"}`,
        "}",
        "const outside: number = item",
        "point Probe = coordinate(x: last, y: outside)"
      ].join("\n"), true);
      expectCompiledWithoutErrors(fixture);
      expect(isRustEligibleFixture(fixture)).toBe(true);
      const doc = fixture.compiled!.doc;
      const opts = optionsFor(fixture);
      const packet = buildRustEvaluationInput(fixture.elements, opts).bindingVersions;
      const owner = packet?.forGroupOwners?.[0];
      expect(owner?.iterationBindingId).toMatch(/^binding:iteration:/);
      const valueId = doc.bindingAnalysis?.catalog.bindings.find(binding => binding.name === "value")?.id;
      const carrier = alias
        ? packet?.versions.find(version => version.bindingId === valueId && version.kind === "declare")?.initializer
        : packet?.immutableForGroups?.[0]?.carries[0]?.nextExpression;
      expect(carrier).toMatchObject({ kind: "reference", bindingId: owner?.iterationBindingId });
      const { referencePayload, rustPayload, reference, rust } = await evaluateBoth(fixture);
      for (const [result, payload] of [[reference, referencePayload], [rust, rustPayload]] as const) {
        expect(runtimeDiagnosticsFor(fixture, payload)).toEqual([]);
        expect(result.errors).toEqual([]);
        expect(geometryFor(fixture, result, "Probe")).toMatchObject({ x: expected, y: 99 });
        const body = elementNamed(fixture, "Body");
        const emitted = result.forGroupGeneratedRows.filter(row => row.templateElementId === body.id);
        expect(emitted).toHaveLength(JSON.parse(source).length);
        for (const row of emitted) expect(result.computedGeometry.get(row.generatedElementId))
          .toMatchObject({ x: 99, y: 0 });
      }
    }
  }, 60_000);

  it.each([false, true])("preserves optional and string binder identity without changing their types (alias: %s)", (alias) => {
    for (const entry of [
      { outerType: "number", outer: "99", array: "number?[]", values: "[3, none]", carry: "number?", start: "none",
        declaredType: { kind: "optional", valueType: { kind: "number" } } },
      { outerType: "string", outer: '"outer"', array: "string[]", values: '["alpha", "omega"]', carry: "string", start: '"seed"',
        declaredType: { kind: "string" } }
    ]) {
      const fixture = fixtureFromSource([
        "nui 1",
        `const item: ${entry.outerType} = ${entry.outer}`,
        `const Inputs: ${entry.array} = ${entry.values}`,
        `for item in Inputs carry last: ${entry.carry} = ${entry.start} {`,
        ...(alias ? [`  const value: ${entry.carry} = item`] : []),
        `  next last = ${alias ? "value" : "item"}`,
        "}"
      ].join("\n"), true);
      expectCompiledWithoutErrors(fixture);
      const catalog = fixture.compiled!.doc.bindingAnalysis!.catalog;
      const packet = buildRustEvaluationInput(fixture.elements, optionsFor(fixture)).bindingVersions!;
      const owner = packet.forGroupOwners[0]!;
      expect(catalog.bindingsById.get(owner.iterationBindingId!)).toMatchObject({
        kind: "iteration", declaredType: entry.declaredType
      });
      const valueId = catalog.bindings.find(binding => binding.name === "value")?.id;
      const carrier = alias
        ? packet.versions.find(version => version.bindingId === valueId && version.kind === "declare")?.initializer
        : packet.immutableForGroups?.[0]?.carries[0]?.nextExpression;
      expect(carrier).toMatchObject({ kind: "reference", bindingId: owner.iterationBindingId });
    }
  });

  it("uses each real string member through an alias without replacing the outer label", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      'const item: string = "outer"',
      'const Items: string[] = ["alpha", "omega"]',
      'for item in Items carry last: string = "seed" {',
      "  const alias: string = item",
      "  text ItemLabel = label(text: alias, anchor: none, size: 3)",
      "  next last = alias",
      "}",
      "text LastLabel = label(text: last, anchor: none, size: 3)",
      "text OuterLabel = label(text: item, anchor: none, size: 3)"
    ].join("\n"), true);
    expectCompiledWithoutErrors(fixture);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const { referencePayload, rustPayload, reference, rust } = await evaluateBoth(fixture);
    for (const [result,payload] of [[reference, referencePayload], [rust, rustPayload]] as const) {
      expect(runtimeDiagnosticsFor(fixture, payload)).toEqual([]);
      expect(result.errors).toEqual([]);
      const templateId = elementNamed(fixture, "ItemLabel").id;
      const emitted = result.forGroupGeneratedRows.filter(row => row.templateElementId === templateId);
      expect(emitted.map(row => result.computedGeometry.get(row.generatedElementId))).toEqual([
        expect.objectContaining({text: "alpha"}), expect.objectContaining({text: "omega"})
      ]);
      expect(geometryFor(fixture, result, "LastLabel")).toMatchObject({ text: "omega" });
      expect(geometryFor(fixture, result, "OuterLabel")).toMatchObject({ text: "outer" });
    }
  }, 60_000);

  it.each([
    ["direct", ["alpha", "omega"], ["alpha", "omega"]],
    ["alias", ["alpha", "omega"], ["alpha", "omega"]],
    ["literal", ["alpha", "omega"], ["control", "control"]],
    ["direct", ["", "0", "false", "omega"], ["", "0", "false", "omega"]],
    ["direct", [], []],
    ["direct", ["singleton"], ["singleton"]]
  ] as const)("#2241 preserves exact collection label values (%s, %j)", async (mode, values, expected) => {
    const fixture = fixtureFromSource([
      "nui 1", 'const item: string = "outer"',
      `const Items: string[] = ${JSON.stringify(values)}`,
      'const Other: string[] = ["separate"]',
      "for item in Items {",
      ...(mode === "alias" ? ["  const value: string = item"] : []),
      `  text Main = label(text: ${mode === "alias" ? "value" : mode === "literal" ? '"control"' : "item"}, anchor: none, size: 3)`,
      "}", "for item in Other {",
      ...(mode === "direct" ? [] : ["  const peerValue: string = item"]),
      `  text Peer = label(text: ${mode === "direct" ? "item" : "peerValue"}, anchor: none, size: 3)`, "}",
      "text Outside = label(text: item, anchor: none, size: 3)"
    ].join("\n"), true);
    expectCompiledWithoutErrors(fixture);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const input = buildRustEvaluationInput(fixture.elements, optionsFor(fixture));
    expect(input.bindingVersions).toBeUndefined();
    const loops = input.elements.filter(element => element.type === "forGroup");
    expect(loops).toHaveLength(2);
    const main = elementNamed(fixture, "Main"), peer = elementNamed(fixture, "Peer");
    const outside = elementNamed(fixture, "Outside");
    const binding = fixture.compiled!.doc.bindingAnalysis!.catalog.bindings;
    const mainId = binding.find(entry => entry.kind === "iteration" && entry.id === `binding:iteration:${loops[0]!.id}`)!.id;
    const peerId = binding.find(entry => entry.kind === "iteration" && entry.id === `binding:iteration:${loops[1]!.id}`)!.id;
    const outsideId = binding.find(entry => entry.kind === "typed" && entry.name === "item")!.id;
    expect(new Set([mainId, peerId, outsideId]).size).toBe(3);
    const aliasId = binding.find(entry => entry.kind === "typed" && entry.name === "value")?.id;
    const peerAliasId = binding.find(entry => entry.kind === "typed" && entry.name === "peerValue")?.id;
    if (mode !== "direct") {
      expect(input.scalarProgram?.statements.find(statement => statement.bindingId === peerAliasId)?.declaration.initializer)
        .toMatchObject({ kind: "reference", bindingId: peerId });
    }
    for (const entries of [input.propertyBindings, input.textPropertyBindings]) {
      const lookup = (elementId: string) => entries?.find(entry => entry.elementId === elementId && entry.parameterKey === "text");
      expect(lookup(peer.id)).toMatchObject({ bindingId: mode === "direct" ? peerId : peerAliasId, expectedType: { kind: "string" } });
      expect(lookup(outside.id)).toMatchObject({ bindingId: outsideId, expectedType: { kind: "string" } });
      if (mode === "literal") expect(lookup(main.id)).toBeUndefined();
      else expect(lookup(main.id)).toMatchObject({
        bindingId: mode === "alias" ? aliasId : mainId, expectedType: { kind: "string" }
      });
    }
    const { reference, rust, referencePayload, rustPayload } = await evaluateBoth(fixture);
    for (const [result, payload] of [[reference, referencePayload], [rust, rustPayload]] as const) {
      expect(result.errors).toEqual([]);
      expect(runtimeDiagnosticsFor(fixture, payload)).toEqual([]);
      const rows = result.forGroupGeneratedRows.filter(row => row.templateElementId === main.id);
      expect(rows.map(row => row.occurrencePath)).toEqual(expected.map((_, iterationIndex) =>
        [{ templateForGroupId: loops[0]!.id, iterationIndex }]));
      expect(rows.map(row => result.computedGeometry.get(row.generatedElementId))).toEqual(
        expected.map(text => expect.objectContaining({ text })));
      const peers = result.forGroupGeneratedRows.filter(row => row.templateElementId === peer.id);
      expect(peers.map(row => row.occurrencePath)).toEqual([[{ templateForGroupId: loops[1]!.id, iterationIndex: 0 }]]);
      expect(result.computedGeometry.get(peers[0]!.generatedElementId)).toMatchObject({ text: "separate" });
      expect(geometryFor(fixture, result, "Outside")).toMatchObject({ text: "outer" });
      expect(result.computedScalarBindings?.has(mainId) ?? false).toBe(false);
      expect(result.computedScalarBindings?.has(peerId) ?? false).toBe(false);
    }
  });

  it("#2241 rejects unproven string iteration ownership through either decoder", async () => {
    const fixture = fixtureFromSource([
      "nui 1", 'const Outer: string = "outside"',
      'const Items: string[] = ["alpha"]', 'const Other: string[] = ["peer"]',
      "for item in Items {", "  text Main = label(text: item, anchor: none, size: 3)", "}",
      "for item in Other {", "  text Peer = label(text: item, anchor: none, size: 3)", "}",
      "text Outside = label(text: Outer, anchor: none, size: 3)"
    ].join("\n"), true);
    expectCompiledWithoutErrors(fixture);
    const input = buildRustEvaluationInput(fixture.elements, optionsFor(fixture));
    const main = elementNamed(fixture, "Main"), peer = elementNamed(fixture, "Peer");
    const outside = elementNamed(fixture, "Outside");
    const mainId = input.propertyBindings!.find(entry => entry.elementId === main.id && entry.parameterKey === "text")!.bindingId!;
    const peerId = input.propertyBindings!.find(entry => entry.elementId === peer.id && entry.parameterKey === "text")!.bindingId!;
    expect(mainId).not.toBe(peerId);
    for (const decoder of ["propertyBindings", "textPropertyBindings"] as const) {
      const negative = async (elementId: string, bindingId: string, wrongType = false, duplicateOwner = false) => {
        const entries = input[decoder]!.map(entry => entry.elementId === elementId && entry.parameterKey === "text"
          ? { ...entry, bindingId, ...(wrongType ? {expectedType: {kind:"number"} as const} : {}) }
          : entry);
        const owner = input.elements.find(element => mainId === `binding:iteration:${element.id}`)!;
        await expect(rustStdio.evaluateInput({
          ...input,
          ...(decoder === "textPropertyBindings" ? {propertyBindings: undefined} : {}),
          ...(duplicateOwner ? {elements: [...input.elements, owner]} : {}),
          [decoder]: entries
        })).rejects.toThrow(new RegExp(decoder === "propertyBindings"
          ? "invalid-binding-id: property binding" : "invalid-binding-id: text property binding"));
      };
      await negative(main.id, "binding:iteration:unknown");
      await negative(main.id, peerId);
      await negative(outside.id, mainId);
      await negative(main.id, mainId, true);
      await negative(main.id, mainId, false, true);
    }
  });

  it.each(["propertyBindings", "textPropertyBindings"] as const)(
    "#2241 B1 rejects contradictory collection member types in %s before evaluation", async (decoder) => {
      const fixture = fixtureFromSource([
        "nui 1", 'const Items: string[] = ["alpha", "omega"]',
        "for item in Items {", "  text Main = label(text: item, anchor: none, size: 3)", "}"
      ].join("\n"), true);
      expectCompiledWithoutErrors(fixture);
      const input = buildRustEvaluationInput(fixture.elements, optionsFor(fixture));
      const source = input.scalarProgram?.collectionValues?.find(value => value.kind === "literal");
      if (!source) throw new Error("expected authored string collection");
      const member = {kind:"literal",type:{kind:"number"},value:{kind:"number",value:7}} as const;
      for (const throughAlias of [false, true]) {
        const contradictory = throughAlias ? [
          {kind:"alias", valueId:source.valueId, targetValueId:"alternative-number-collection"} as const,
          {kind:"literal", valueId:"alternative-number-collection", members:[member]} as const
        ] : [{...source, members:[member]}];
        await expect.soft(rustStdio.evaluateInput({
          ...input, ...(decoder === "textPropertyBindings" ? {propertyBindings:undefined} : {}),
          scalarProgram: {...input.scalarProgram!, collectionValues:contradictory}
        })).rejects.toThrow(new RegExp(decoder === "propertyBindings"
          ? "invalid-binding-id: property binding" : "invalid-binding-id: text property binding"));
      }
    }
  );

  it.each(["propertyBindings", "textPropertyBindings"] as const)(
    "#2241 B1 rejects map producer dependencies in %s before evaluation", async (decoder) => {
      const fixture = fixtureFromSource([
        "nui 1", 'const Items: string[] = ["alpha"]',
        "for item in Items {", "  text Main = label(text: item, anchor: none, size: 3)", "}"
      ].join("\n"), true);
      expectCompiledWithoutErrors(fixture);
      const input = buildRustEvaluationInput(fixture.elements, optionsFor(fixture));
      const program = input.scalarProgram;
      const source = program?.collectionValues?.find(value => value.kind === "literal");
      if (!program || !source) throw new Error("expected authored string collection");
      const body = {kind:"stringLiteral", type:{kind:"string"}, value:"mapped", span:{start:0,end:1}} as const;
      const field = {recordStatementId:"Result", fieldIndex:0, type:{kind:"string"}} as const;
      const record = {kind:"recordMap", valueId:"mapped", sourceValueId:"source",
        sourceTypeIdentity:"Input", resultTypeIdentity:"Result",
        binderId:"local", binderFields:[], fields:[{...field, body}], sourceOrder:0} as const;
      const scalar = {kind:"map", valueId:"mapped", sourceValueId:"source", sourceElementType:{kind:"number"},
        resultElementType:{kind:"string"}, binderId:"local", body, sourceOrder:0} as const;
      const mismatch = {kind:"literal", valueId:"source", members:source.members} as const;
      const cycle = {kind:"alias", valueId:"source", targetValueId:"mapped"} as const;
      for (const producer of [scalar, record]) {
        const root = producer.kind === "recordMap"
          ? {kind:"recordField", valueId:source.valueId, sourceValueId:"mapped", field, sourceOrder:0} as const
          : {kind:"alias", valueId:source.valueId, targetValueId:"mapped"} as const;
        for (const dependency of [[], [cycle], [mismatch]]) {
          await expect.soft(rustStdio.evaluateInput({
            ...input, ...(decoder === "textPropertyBindings" ? {propertyBindings:undefined} : {}),
            scalarProgram: {...program, collectionValues:[root, producer, ...dependency]}
          })).rejects.toThrow(new RegExp(decoder === "propertyBindings"
            ? "invalid-binding-id: property binding" : "invalid-binding-id: text property binding"));
        }
      }
    }
  );

  it.each([
    ["Alias", ["alpha", "omega"]], ["Nothing", []]
  ] as const)("#2241 B1 retains ordinary typed aliases and empty sources (%s)", async (source, expected) => {
    const fixture = fixtureFromSource([
      "nui 1", 'const Words: string[] = ["alpha", "omega"]',
      "const Alias: string[] = Words",
      "const Nothing: string[] = []", `for item in ${source} {`,
      "  text Main = label(text: item, anchor: none, size: 3)", "}"
    ].join("\n"), true);
    expectCompiledWithoutErrors(fixture);
    const input = buildRustEvaluationInput(fixture.elements, optionsFor(fixture));
    expect(input.bindingVersions).toBeUndefined();
    expect(input.scalarProgram?.collectionValues?.some(entry => entry.kind === "alias")).toBe(true);
    const {reference, rust, referencePayload, rustPayload} = await evaluateBoth(fixture);
    const template = elementNamed(fixture, "Main");
    for (const [result, payload] of [[reference, referencePayload], [rust, rustPayload]] as const) {
      const rows = result.forGroupGeneratedRows.filter(row => row.templateElementId === template.id);
      expect(rows.map(row => result.computedGeometry.get(row.generatedElementId)))
        .toEqual(expected.map(text => expect.objectContaining({text})));
      expect(result.errors).toEqual([]);
      expect(runtimeDiagnosticsFor(fixture, payload)).toEqual([]);
    }
  });

  it("lowers the minimal indexed drawable reproducer and dispatches production Rust", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "for i in range(min: 0, max: 1, step: 1) {",
      "  point P = coordinate(x: i, y: 2)",
      "}",
      "line Use = segment(start: P[1], end: (0, 0))"
    ].join("\n"), true);
    expectCompiledWithoutErrors(fixture);

    const pointTemplate = elementNamed(fixture, "P");
    const target = occurrenceTargetFor(fixture, "Use");
    const pointSourceOrder = sourceOrderFor(fixture, "P");
    expect(target).toMatchObject({
      templateElementId: pointTemplate.id,
      geometryType: "point",
      sourceText: "P[1]"
    });
    expect(target.targetSourceOrder).toBe(pointSourceOrder);
    expect(target.index).not.toBeNull();

    const { reference, rust, options } = await evaluateBoth(fixture);
    for (const result of [reference, rust]) {
      expect(result.errors).toEqual([]);
      expect(occurrencePointsFor(fixture, result, pointTemplate.id).map(({ point }) => point)).toEqual([
        { x: 0, y: 2 },
        { x: 1, y: 2 }
      ]);
      expect(geometryFor(fixture, result, "Use")).toMatchObject({
        kind: "line",
        start: { x: 1, y: 2 },
        end: { x: 0, y: 0 }
      });
    }

    // The production host admits the same canonical occurrence input.
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const hostTransport = vi.fn<RustEvaluationTransport>((input) => rustStdio.evaluateInput(input));
    const { result: host } = renderHook(() => useEvaluationEngine(fixture.elements, options, 1, hostTransport));
    expect(host.current.rustEligible).toBe(true);
    await waitFor(() => expect(host.current.source).toBe("rust"));
    expect(host.current.evaluation.errors).toEqual([]);
    await waitFor(() => expect(host.current.evaluation.computedGeometry.get(elementNamed(fixture, "Use").id)).toMatchObject({
      kind: "line",
      start: { x: 1, y: 2 },
      end: { x: 0, y: 0 }
    }));
    expect(hostTransport).toHaveBeenCalledTimes(1);
  }, 30_000);

  it("selects the requested occurrences for two consumers of a numeric-carry loop", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "for i in range(min: 0, max: 1, step: 1) carry shift: number = 0 {",
      "  point P = coordinate(x: i + shift, y: 4)",
      "  next shift = shift + 10",
      "}",
      "line First = segment(start: P[0], end: (-1, 4))",
      "line Second = segment(start: P[0 + 1], end: (-1, 4))"
    ].join("\n"), true);
    expectCompiledWithoutErrors(fixture);

    const pointTemplate = elementNamed(fixture, "P");
    const firstTarget = occurrenceTargetFor(fixture, "First");
    const secondTarget = occurrenceTargetFor(fixture, "Second");
    expect(firstTarget).toMatchObject({ kind: "forGroupOccurrence", templateElementId: pointTemplate.id, targetSourceOrder: sourceOrderFor(fixture, "P") });
    expect(firstTarget.index).not.toBeNull();
    expect(secondTarget).toMatchObject({ kind: "forGroupOccurrence", templateElementId: pointTemplate.id, targetSourceOrder: sourceOrderFor(fixture, "P") });
    expect(secondTarget.index).toMatchObject({ kind: expect.any(String) });

    const { reference, rust } = await evaluateBoth(fixture);
    for (const result of [reference, rust]) {
      expect(result.errors).toEqual([]);
      expect(occurrencePointsFor(fixture, result, pointTemplate.id).map(({ point }) => point)).toEqual([
        { x: 0, y: 4 },
        { x: 11, y: 4 }
      ]);
      expect(geometryFor(fixture, result, "First")).toMatchObject({ start: { x: 0, y: 4 } });
      expect(geometryFor(fixture, result, "Second")).toMatchObject({ start: { x: 11, y: 4 } });
    }
  }, 30_000);

  it("keeps no-carry and nested occurrence order in compiler targets and runtime provenance", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "for i in range(min: 0, max: 1, step: 1) {",
      "  for j in range(min: 0, max: 1, step: 1) {",
      "    point P = coordinate(x: i * 10 + j, y: 5)",
      "  }",
      "}",
      "line First = segment(start: P[0], end: (0, 0))",
      "line Last = segment(start: P[3], end: (0, 0))"
    ].join("\n"), true);
    expectCompiledWithoutErrors(fixture);

    const pointTemplate = elementNamed(fixture, "P");
    const firstTarget = occurrenceTargetFor(fixture, "First");
    const lastTarget = occurrenceTargetFor(fixture, "Last");
    expect(firstTarget.templateElementId).toBe(pointTemplate.id);
    expect(lastTarget.templateElementId).toBe(pointTemplate.id);
    expect(firstTarget.targetSourceOrder).toBe(sourceOrderFor(fixture, "P"));
    expect(lastTarget.targetSourceOrder).toBe(sourceOrderFor(fixture, "P"));

    const { reference, rust } = await evaluateBoth(fixture);
    for (const result of [reference, rust]) {
      expect(result.errors).toEqual([]);
      const rows = occurrencePointsFor(fixture, result, pointTemplate.id);
      expect(rows.map(({ row }) => row.occurrencePath.map((step) => step.iterationIndex))).toEqual([
        [0, 0],
        [0, 1],
        [1, 0],
        [1, 1]
      ]);
      expect(rows.map(({ point }) => point)).toEqual([
        { x: 0, y: 5 },
        { x: 1, y: 5 },
        { x: 10, y: 5 },
        { x: 11, y: 5 }
      ]);
      expect(geometryFor(fixture, result, "First")).toMatchObject({ start: { x: 0, y: 5 } });
      expect(geometryFor(fixture, result, "Last")).toMatchObject({ start: { x: 11, y: 5 } });
    }
  }, 30_000);

  it("lowers occurrence indexes for derived-point and geometry-property consumers", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "for i in range(min: 0, max: 1, step: 1) {",
      "  line H = segment(start: (0, i * 10), end: (10, i * 10))",
      "}",
      "line Use = segment(start: H[1]#end, end: (0, 0))",
      "point Measure = coordinate(x: H[1]#length, y: 0)"
    ].join("\n"), true);
    expectCompiledWithoutErrors(fixture);

    const lineTemplate = elementNamed(fixture, "H");
    const loweredOccurrenceNodes = recordsWith([...(fixture.compiled?.doc.numericBindings?.values() ?? [])], (record) =>
      record.forGroupOccurrenceTemplateElementId === lineTemplate.id
    );
    expect(loweredOccurrenceNodes.length).toBeGreaterThan(0);
    expect(loweredOccurrenceNodes.every((record) => record.forGroupOccurrenceIndex !== null)).toBe(true);
    expect(loweredOccurrenceNodes[0]?.targetSourceOrder).toBe(sourceOrderFor(fixture, "H"));
    expect(occurrenceTargetFor(fixture, "Use")).toMatchObject({
      templateElementId: lineTemplate.id,
      pointKey: "end",
      targetSourceOrder: sourceOrderFor(fixture, "H")
    });

    const { reference, rust } = await evaluateBoth(fixture);
    for (const result of [reference, rust]) {
      expect(result.errors).toEqual([]);
      expect(geometryFor(fixture, result, "Use")).toMatchObject({
        kind: "line",
        start: { x: 10, y: 10 },
        end: { x: 0, y: 0 }
      });
      expect(geometryFor(fixture, result, "Measure")).toMatchObject({
        kind: "point",
        x: 10,
        y: 0
      });
    }
  }, 30_000);

  it("keeps canonical diagnostics for invalid, unavailable, and out-of-range selectors", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "for i in range(min: 0, max: 1, step: 1) {",
      "  point P = coordinate(x: i, y: 2)",
      "}",
      "line Negative = segment(start: P[-1], end: (0, 0))",
      "line Fractional = segment(start: P[0.5], end: (0, 0))",
      "line NonFinite = segment(start: P[1 / 0], end: (0, 0))",
      "line OutOfRange = segment(start: P[2], end: (0, 0))",
      "line Bare = segment(start: P, end: (0, 0))"
    ].join("\n"), true);
    const { reference, rust } = await evaluateBoth(fixture);

    for (const result of [reference, rust]) {
      expect(issueMessagesFor(result, "Negative").join("\n")).toContain("evaluation-collection-index-invalid");
      expect(issueMessagesFor(result, "Fractional").join("\n")).toContain("evaluation-collection-index-invalid");
      expect(issueMessagesFor(result, "OutOfRange").join("\n")).toContain("evaluation-collection-index-invalid");
      expect(issueMessagesFor(result, "NonFinite").join("\n")).toContain("evaluation-divide-by-zero");
      expect(result.errors.some((error) => error.elementName === "Bare" && error.missingDependencyId === "P")).toBe(true);
      expect(result.errors.some((error) => error.elementName !== "Bare" && error.missingDependencyId.startsWith("P["))).toBe(false);
    }

    const invalidType = compileCanonicalText(regenerateCanonicalFromModel(emptyDocument(), 1, true), [
      "nui 1",
      "for i in range(min: 0, max: 0, step: 1) {",
      "  point P = coordinate(x: i, y: 2)",
      "}",
      "line Invalid = segment(start: P[true], end: (0, 0))"
    ].join("\n"));
    expect(invalidType.status).toBe("fatal");
    expect(invalidType.diagnostics.some((diagnostic) => diagnostic.severity === "error")).toBe(true);
    expect(invalidType.diagnostics.some((diagnostic) => diagnostic.code.includes("index"))).toBe(true);
  }, 30_000);

  it("preserves source-position availability and legacy root/map controls", async () => {
    const early = fixtureFromSource([
      "nui 1",
      "line Early = segment(start: P[0], end: (0, 0))",
      "for i in range(min: 0, max: 0, step: 1) {",
      "  point P = coordinate(x: i, y: 2)",
      "}"
    ].join("\n"), true);
    expectCompiledWithoutErrors(early);
    const earlyResults = await evaluateBoth(early);
    for (const result of [earlyResults.reference, earlyResults.rust]) {
      expect(issueMessagesFor(result, "Early").join("\n")).toContain("evaluation-collection-index-unavailable");
      expect(geometryFor(early, result, "Early")).toBeUndefined();
    }

    const singular = fixtureFromSource([
      "nui 1",
      "point P = coordinate(x: 4, y: 6)",
      "line Use = segment(start: P, end: (0, 0))"
    ].join("\n"), true);
    expectCompiledWithoutErrors(singular);
    expect(geometryTargetsFor(singular, "Use").some((target) => target.kind === "forGroupOccurrence")).toBe(false);
    const singularResults = await evaluateBoth(singular);
    for (const result of [singularResults.reference, singularResults.rust]) {
      expect(result.errors).toEqual([]);
      expect(geometryFor(singular, result, "Use")).toMatchObject({ start: { x: 4, y: 6 } });
    }

    const immutableMap = fixtureFromSource([
      "nui 1",
      "const points: point[] = [(1, 2), (3, 4)]",
      "line Use = segment(start: points[1], end: (0, 0))"
    ].join("\n"), true);
    expectCompiledWithoutErrors(immutableMap);
    const mapResults = await evaluateBoth(immutableMap);
    for (const result of [mapResults.reference, mapResults.rust]) {
      expect(result.errors).toEqual([]);
      expect(geometryFor(immutableMap, result, "Use")).toMatchObject({ start: { x: 3, y: 4 } });
    }

    // SAY-491 control: runtime-generated immutable map values remain published
    // with their compiler-owned occurrence identities through persistent Rust.
    const carriedMap = fixtureFromSource([
      "nui 1",
      "point Seed = coordinate(x: 0, y: 0)",
      "const points: point[] = [(1, 2), (3, 4)]",
      "const mapped: point[] = for p in points { p }",
      "for p in mapped carry last: point = Seed {",
      "  next last = p",
      "}",
      "const resultX: number = last#x"
    ].join("\n"), true);
    expectCompiledWithoutErrors(carriedMap);
    const carryResults = await evaluateBoth(carriedMap);
    const expectedMapEntries = carriedMap.compiled?.doc.geometryValueProgram?.filter((entry) =>
      entry.occurrence.mappedMemberIndex !== undefined
    ) ?? [];
    expect(expectedMapEntries).toHaveLength(2);
    expect(expectedMapEntries.map((entry) => entry.occurrence.mappedMemberIndex)).toEqual([0, 1]);
    for (const result of [carryResults.reference, carryResults.rust]) {
      const published = expectedMapEntries.map((entry) =>
        result.computedGeometryValues.get(geometryValueOccurrenceKey(entry.occurrence))
      );
      expect(published.map((entry) => entry?.value)).toEqual([
        { kind: "point", x: 1, y: 2 },
        { kind: "point", x: 3, y: 4 }
      ]);
      expect(scalarNumberFor(carriedMap, result, "resultX")).toMatchObject({
        status: "ok",
        value: { kind: "number", value: 3 }
      });
    }
  }, 60_000);

  it("preserves nested mapped geometry snapshots for each outer carry iteration", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "const initial: point[] = [(1, 2)]",
      "for i in range(min: 0, max: 1, step: 1) carry a: point[] = initial {",
      "  for j in range(min: 0, max: 0, step: 1) carry b: point[] = a {",
      "    const mapped: point[] = for item in b { coordinate(x: item#x + 1, y: item#y) }",
      "    next b = mapped",
      "  }",
      "  line Observe = segment(start: b[0], end: (0, 0))",
      "  next a = b",
      "}",
      "line EscapedCarry = segment(start: a[0], end: (0, 0))",
      "line Use = segment(start: Observe[1]#start, end: (0, 0))"
    ].join("\n"), true);
    expectCompiledWithoutErrors(fixture);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    expect(geometryTargetsFor(fixture, "Observe")).toEqual(
      expect.arrayContaining([expect.objectContaining({ kind: "collectionIndex" })])
    );

    const { options, referencePayload, rustPayload, reference, rust } = await evaluateBoth(fixture);
    const referenceObservers = generatedLinesFor(fixture, reference, "Observe");
    const rustObservers = generatedLinesFor(fixture, rust, "Observe");

    expect(referenceObservers.map(({ geometry }) => ({ x: geometry.start.x, y: geometry.start.y })))
      .toEqual([{ x: 2, y: 2 }, { x: 3, y: 2 }]);
    expect(rustObservers.map(({ geometry }) => ({ x: geometry.start.x, y: geometry.start.y })))
      .toEqual([{ x: 2, y: 2 }, { x: 3, y: 2 }]);
    expect(new Set(rustObservers.map(({ row }) => row.generatedElementId)).size).toBe(2);
    expect(rustObservers.map(({ row }) => row.occurrencePath)).toEqual(
      referenceObservers.map(({ row }) => row.occurrencePath)
    );
    expect(rustObservers.map(({ row }) => row.occurrencePath.map((step) => step.iterationIndex)))
      .toEqual([[0], [1]]);
    expect(geometryFor(fixture, rust, "Use")).toMatchObject({
      kind: "line",
      start: { x: 3, y: 2 },
      end: { x: 0, y: 0 }
    });
    expect(geometryFor(fixture, rust, "EscapedCarry")).toMatchObject({
      kind: "line",
      start: { x: 3, y: 2 },
      end: { x: 0, y: 0 }
    });
    expect(rust.errors).toEqual([]);
    expect(runtimeDiagnosticsFor(fixture, referencePayload)).toEqual([]);
    expect(runtimeDiagnosticsFor(fixture, rustPayload)).toEqual([]);

    const hostTransport = vi.fn<RustEvaluationTransport>((input) => rustStdio.evaluateInput(input));
    const { result: host } = renderHook(() => useEvaluationEngine(fixture.elements, options, 1, hostTransport));
    expect(host.current.rustEligible).toBe(true);
    await waitFor(() => expect(host.current.source).toBe("rust"));
    expect(host.current.evaluation.errors).toEqual([]);
    await waitFor(() => expect(geometryFor(fixture, host.current.evaluation, "Use")).toMatchObject({
      kind: "line",
      start: { x: 3, y: 2 }
    }));
    expect(hostTransport).toHaveBeenCalledTimes(1);
  }, 30_000);

  it("carries three refreshed mapped geometry snapshots across outer iterations", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "const initial: point[] = [(1, 2)]",
      "for i in range(min: 0, max: 2, step: 1) carry a: point[] = initial {",
      "  for j in range(min: 0, max: 0, step: 1) carry b: point[] = a {",
      "    const mapped: point[] = for item in b { coordinate(x: item#x + 2, y: item#y + 1) }",
      "    next b = mapped",
      "  }",
      "  line Observe = segment(start: b[0], end: (0, 0))",
      "  next a = b",
      "}"
    ].join("\n"), true);
    expectCompiledWithoutErrors(fixture);
    const { reference, rust, referencePayload, rustPayload } = await evaluateBoth(fixture);

    for (const result of [reference, rust]) {
      const observers = generatedLinesFor(fixture, result, "Observe");
      expect(observers.map(({ geometry }) => ({ x: geometry.start.x, y: geometry.start.y })))
        .toEqual([{ x: 3, y: 3 }, { x: 5, y: 4 }, { x: 7, y: 5 }]);
      expect(new Set(observers.map(({ row }) => row.generatedElementId)).size).toBe(3);
      expect(observers.map(({ row }) => row.occurrencePath.map((step) => step.iterationIndex)))
        .toEqual([[0], [1], [2]]);
      expect(result.errors).toEqual([]);
    }
    expect(runtimeDiagnosticsFor(fixture, referencePayload)).toEqual([]);
    expect(runtimeDiagnosticsFor(fixture, rustPayload)).toEqual([]);
  }, 30_000);

  it("preserves both mapped members in each nested carry snapshot and keeps root and one-iteration controls", async () => {
    const twoMembers = fixtureFromSource([
      "nui 1",
      "const initial: point[] = [(1, 2), (3, 4)]",
      "for i in range(min: 0, max: 1, step: 1) carry a: point[] = initial {",
      "  for j in range(min: 0, max: 0, step: 1) carry b: point[] = a {",
      "    const mapped: point[] = for item in b { coordinate(x: item#x + 1, y: item#y) }",
      "    next b = mapped",
      "  }",
      "  line Observe = segment(start: b[0], end: b[1])",
      "  next a = b",
      "}"
    ].join("\n"), true);
    expectCompiledWithoutErrors(twoMembers);
    const twoMemberResults = await evaluateBoth(twoMembers);
    for (const result of [twoMemberResults.reference, twoMemberResults.rust]) {
      const observers = generatedLinesFor(twoMembers, result, "Observe");
      expect(observers.map(({ geometry }) => ({
        start: { x: geometry.start.x, y: geometry.start.y },
        end: { x: geometry.end.x, y: geometry.end.y }
      }))).toEqual([
        { start: { x: 2, y: 2 }, end: { x: 4, y: 4 } },
        { start: { x: 3, y: 2 }, end: { x: 5, y: 4 } }
      ]);
      expect(new Set(observers.map(({ row }) => row.generatedElementId)).size).toBe(2);
      expect(observers.map(({ row }) => row.occurrencePath.map((step) => step.iterationIndex)))
        .toEqual([[0], [1]]);
      expect(result.errors).toEqual([]);
    }
    expect(runtimeDiagnosticsFor(twoMembers, twoMemberResults.rustPayload)).toEqual([]);

    const oneIteration = fixtureFromSource([
      "nui 1",
      "const initial: point[] = [(1, 2)]",
      "for i in range(min: 0, max: 0, step: 1) carry a: point[] = initial {",
      "  for j in range(min: 0, max: 0, step: 1) carry b: point[] = a {",
      "    const mapped: point[] = for item in b { coordinate(x: item#x + 1, y: item#y) }",
      "    next b = mapped",
      "  }",
      "  line Observe = segment(start: b[0], end: (0, 0))",
      "  next a = b",
      "}"
    ].join("\n"), true);
    expectCompiledWithoutErrors(oneIteration);
    const oneIterationResults = await evaluateBoth(oneIteration);
    for (const result of [oneIterationResults.reference, oneIterationResults.rust]) {
      const observers = generatedLinesFor(oneIteration, result, "Observe");
      expect(observers.map(({ geometry }) => ({ x: geometry.start.x, y: geometry.start.y })))
        .toEqual([{ x: 2, y: 2 }]);
      expect(result.errors).toEqual([]);
    }

    const rootMap = fixtureFromSource([
      "nui 1",
      "const points: point[] = [(1, 2), (4, 5)]",
      "const mapped: point[] = for item in points { coordinate(x: item#x + 1, y: item#y) }",
      "line Use = segment(start: mapped[1], end: (0, 0))"
    ].join("\n"), true);
    expectCompiledWithoutErrors(rootMap);
    const rootResults = await evaluateBoth(rootMap);
    for (const result of [rootResults.reference, rootResults.rust]) {
      expect(geometryFor(rootMap, result, "Use")).toMatchObject({
        kind: "line",
        start: { x: 5, y: 5 },
        end: { x: 0, y: 0 }
      });
      expect(result.errors).toEqual([]);
    }
    expect(runtimeDiagnosticsFor(rootMap, rootResults.rustPayload)).toEqual([]);
  }, 60_000);
});
