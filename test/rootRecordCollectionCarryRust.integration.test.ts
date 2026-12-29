import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { evaluationPayloadToResult, type EvaluationPayload } from "../src/geometry/evaluationPayload";
import { buildRustEvaluationInput } from "../src/geometry/rustEvaluationInput";
import { moduleRecordCollectionBinderFieldIdForPath, physicalSpanForLogicalRange, queryDslEvaluationResult, readDslEvaluationResult, readDslScalarInspectionRows, recordFieldCollectionValueIdFor, recordScalarBindingIdForPath, recordValueCollectionIdFor, recordDefaultKeyFor, recordComputedReceiverKeyFor } from "@nuinuicad/nui-language";
import { compileFreshCanonicalText } from "@nuinuicad/nui-language/document";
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
  name: string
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

const successfulCases = [
  {
    name: "#2145 original D4 selects present and absent records without losing the index",
    source: [
      "nui 1",
      "record Config(amount: number)",
      "record Wrapper(inner: Config?)",
      "const a: Config = Config(amount: 12)",
      "const b: Config = Config(amount: 4)",
      "const items: Config?[] = [a, b, none]",
      "const holder: Wrapper = Wrapper(inner: a)",
      "const empty: Wrapper = Wrapper(inner: none)",
      "const indexedFirst: number = items[0]?.amount ?? 0",
      "const indexedSecond: number = items[1]?.amount ?? 0",
      "const indexedNone: number = items[2]?.amount ?? 0",
      "const nestedPresent: number = holder.inner?.amount ?? 0",
      "const nestedNone: number = empty.inner?.amount ?? 0"
    ].join("\n"),
    expectedValues: { indexedFirst: 12, indexedSecond: 4, indexedNone: 0, nestedPresent: 12, nestedNone: 0 }
  },
  {
    name: "#2145 array aliases use the authored dynamic index and direct geometry index",
    source: [
      "nui 1",
      "record Config(amount: number)",
      "const a: Config = Config(amount: 12)",
      "const b: Config = Config(amount: 4)",
      "const items: Config?[] = [a, b, none]",
      "const alias: Config?[] = items",
      "const i: number = 0",
      "const j: number = P#x",
      "const first: number = alias[i]?.amount ?? 0",
      "const other: number = alias[j]?.amount ?? 0",
      "const absent: number = alias[j + 1]?.amount ?? 0",
      "const pointRead: number = items[P#x]?.amount ?? 0",
      "const reversed: Config?[] = [b, a, none]",
      "const chosen: Config?[] = if (P#x == 1) { reversed } else { items }",
      "namespace Piece {",
      "  const branchRead: number = chosen[j]?.amount ?? 0",
      "  point C = coordinate(x: pointRead, y: branchRead)",
      "}",
      "point P = coordinate(x: 1, y: 0)"
    ].join("\n"),
    expectedValues: { first: 12, other: 4, absent: 0, pointRead: 4, branchRead: 12 },
    expectedPoint: { name: "C", x: 4, y: 12 }
  },
  {
    name: "#2145 equal amounts do not collapse distinct selected record fields",
    source: [
      "nui 1", "record Config(amount: number, marker: number)",
      "const a: Config = Config(amount: 12, marker: 101)",
      "const b: Config = Config(amount: 12, marker: 202)",
      "const items: Config?[] = [a, b]",
      "const i: number = 0", "const j: number = 1",
      "const amtA: number = items[i]?.amount ?? 0",
      "const amtB: number = items[j]?.amount ?? 0",
      "const tagA: number = items[i]?.marker ?? 0",
      "const tagB: number = items[j]?.marker ?? 0"
    ].join("\n"),
    expectedValues: { amtA: 12, amtB: 12, tagA: 101, tagB: 202 }
  },
  {
    name: "#2145 preserves present zero and lazy optional selection",
    source: [
      "nui 1",
      "record Config(amount: number)",
      "const a: Config = Config(amount: 0)",
      "const b: Config = Config(amount: 4)",
      "const items: Config?[] = [a, b, none]",
      "const zero: number = 0",
      "const preserved: number = items[zero]?.amount ?? (1 / zero)",
      "const recovered: number = items[2]?.amount ?? 17",
      "const live: number = if (true) { items[1]?.amount ?? 0 } else { items[100 + zero]?.amount ?? 9 }"
    ].join("\n"),
    expectedValues: { preserved: 0, recovered: 17, live: 4 }
  },
  {
    name: "nested record field selected from an ordinary collection index",
    source: [
      "nui 1",
      "record Size(value: number)",
      "record Pair(size: Size)",
      "const seed: Pair = Pair(size: Size(value: 42))",
      "const pairs: Pair[] = [seed]",
      "const chosen: Pair = pairs[0]",
      "const result: number = chosen.size.value"
    ].join("\n"),
    expectedValues: { result: 42 }
  },
  {
    name: "nested constructor access and whole-record aliases retain their field backing",
    source: [
      "nui 1",
      "record Size(value: number)",
      "record Pair(size: Size)",
      "const seed: Pair = Pair(size: Size(value: 42))",
      "const alias: Pair = seed",
      "const directResult: number = seed.size.value",
      "const aliasResult: number = alias.size.value"
    ].join("\n"),
    expectedValues: { directResult: 42, aliasResult: 42 }
  },
  {
    name: "simple record indexing keeps its scalar field identity",
    source: [
      "nui 1",
      "record Pair(value: number)",
      "const seed: Pair = Pair(value: 42)",
      "const pairs: Pair[] = [seed]",
      "const chosen: Pair = pairs[0]",
      "const result: number = chosen.value"
    ].join("\n"),
    expectedValues: { result: 42 }
  },
  {
    name: "empty statement-for source preserves its nominal-record initializer",
    source: [
      "nui 1",
      "record Pair(x: number)",
      "const seed: Pair = Pair(x: 1)",
      "const empty: number[] = []",
      "for i in empty carry a: Pair[] = [seed] {",
      "  next a = a",
      "}",
      "const chosen: Pair = a[0]",
      "const result: number = chosen.x"
    ].join("\n"),
    expectedValues: { result: 1 }
  },
  {
    name: "direct record literal field access remains correct",
    source: [
      "nui 1",
      "record Pair(x: number)",
      "const chosen: Pair = Pair(x: 1)",
      "const result: number = chosen.x"
    ].join("\n"),
    expectedValues: { result: 1 }
  },
  {
    name: "record map without carry keeps nominal field identity",
    source: [
      "nui 1",
      "record Pair(x: number)",
      "const seed: Pair = Pair(x: 1)",
      "const pairs: Pair[] = [seed]",
      "const mapped: Pair[] = for item in pairs { Pair(x: item.x + 10) }",
      "const chosen: Pair = mapped[0]",
      "const result: number = chosen.x"
    ].join("\n"),
    expectedValues: { result: 11 }
  },
  {
    name: "two-field record map preserves field identity and both mapped values",
    source: [
      "nui 1",
      "record Pair(x: number, y: number)",
      "const seed: Pair = Pair(x: 1, y: 2)",
      "const pairs: Pair[] = [seed]",
      "const mapped: Pair[] = for item in pairs { Pair(x: item.x + 10, y: item.y + 20) }",
      "const chosen: Pair = mapped[0]",
      "const resultX: number = chosen.x",
      "const resultY: number = chosen.y"
    ].join("\n"),
    expectedValues: { resultX: 11, resultY: 22 }
  },
  {
    name: "if-selected root record carry reference retains the incoming collection",
    source: [
      "nui 1",
      "record Pair(x: number)",
      "const seed: Pair = Pair(x: 1)",
      "for i in range(min: 0, max: 0, step: 1) carry a: Pair[] = [seed] {",
      "  next a = if (true) { a } else { [seed] }",
      "}",
      "const chosen: Pair = a[0]",
      "const result: number = chosen.x"
    ].join("\n"),
    expectedValues: { result: 1 }
  },
  {
    name: "exhaustive match can select a root record carry reference",
    source: [
      "nui 1",
      "record Pair(x: number)",
      "const seed: Pair = Pair(x: 1)",
      "const selector: choice(left, right) = @left",
      "for i in range(min: 0, max: 0, step: 1) carry a: Pair[] = [seed] {",
      "  next a = match selector { @left => a @right => [seed] }",
      "}",
      "const chosen: Pair = a[0]",
      "const result: number = chosen.x"
    ].join("\n"),
    expectedValues: { result: 1 }
  },
  {
    name: "if and match collection carries swap from one incoming record snapshot",
    source: [
      "nui 1",
      "record Pair(x: number)",
      "const first: Pair = Pair(x: 1)",
      "const second: Pair = Pair(x: 2)",
      "const selector: choice(left, right) = @left",
      "for i in range(min: 0, max: 0, step: 1) carry a: Pair[] = [first] carry b: Pair[] = [second] {",
      "  next a = if (true) { b } else { [first] }",
      "  next b = match selector { @left => a @right => b }",
      "}",
      "const chosenA: Pair = a[0]",
      "const chosenB: Pair = b[0]",
      "const resultA: number = chosenA.x",
      "const resultB: number = chosenB.x"
    ].join("\n"),
    expectedValues: { resultA: 2, resultB: 1 }
  },
  {
    name: "unselected error-producing if record branch remains lazy",
    source: [
      "nui 1",
      "record Pair(x: number)",
      "const seed: Pair = Pair(x: 1)",
      "for i in range(min: 0, max: 0, step: 1) carry a: Pair[] = [seed] {",
      "  next a = if (true) { a } else { if (1 / 0 > 0) { [seed] } else { [seed] } }",
      "}",
      "const chosen: Pair = a[0]",
      "const result: number = chosen.x"
    ].join("\n"),
    expectedValues: { result: 1 }
  },
  {
    name: "unselected error-producing exhaustive match record arm remains lazy",
    source: [
      "nui 1",
      "record Pair(x: number)",
      "const seed: Pair = Pair(x: 1)",
      "const selector: choice(left, right) = @left",
      "for i in range(min: 0, max: 0, step: 1) carry a: Pair[] = [seed] {",
      "  next a = match selector { @left => a @right => if (1 / 0 > 0) { [seed] } else { [seed] } }",
      "}",
      "const chosen: Pair = a[0]",
      "const result: number = chosen.x"
    ].join("\n"),
    expectedValues: { result: 1 }
  },
  {
    name: "a selected record literal branch keeps nominal field lowering",
    source: [
      "nui 1",
      "record Pair(x: number)",
      "const seed: Pair = Pair(x: 1)",
      "for i in range(min: 0, max: 0, step: 1) carry a: Pair[] = [seed] {",
      "  next a = if (true) { [seed] } else { a }",
      "}",
      "const chosen: Pair = a[0]",
      "const result: number = chosen.x"
    ].join("\n"),
    expectedValues: { result: 1 }
  },
  {
    name: "direct root record carry swaps retain both incoming fields",
    source: [
      "nui 1",
      "record Pair(x: number)",
      "const first: Pair = Pair(x: 1)",
      "const second: Pair = Pair(x: 2)",
      "for i in range(min: 0, max: 0, step: 1) carry a: Pair[] = [first] carry b: Pair[] = [second] {",
      "  next a = b",
      "  next b = a",
      "}",
      "const chosenA: Pair = a[0]",
      "const chosenB: Pair = b[0]",
      "const resultA: number = chosenA.x",
      "const resultB: number = chosenB.x"
    ].join("\n"),
    expectedValues: { resultA: 2, resultB: 1 }
  }
] as const;

const escapedRecordCarrySource = [
  "nui 1",
  "record Pair(x: number)",
  "const seed: Pair = Pair(x: 1)",
  "for i in range(min: 0, max: 0, step: 1) carry a: Pair[] = [seed] {",
  "  next a = a",
  "}",
  "const chosen: Pair = a[0]",
  "const result: number = chosen.x"
].join("\n");

const forwardCollectionSource = [
  "nui 1",
  "for i in range(min: 0, max: 0, step: 1) carry total: number = 0 {",
  "  next total = items[0]",
  "}",
  "const items: number[] = [2]",
  "const result: number = total"
].join("\n");

describe("SAY-488 record collection carry indexing through persistent Rust stdio", () => {
  let rustStdio: ReturnType<typeof createRustStdioParityClient> | undefined;

  beforeAll(() => {
    rustStdio = createRustStdioParityClient(repoRoot);
  }, 120_000);

  afterAll(() => rustStdio?.dispose());

  it.each([
    { values: [7, 23], points: [[7, 2], [23, 2]] },
    { values: [23, 7], points: [[23, 2], [7, 2]] },
    { values: [31], points: [[31, 2]] },
    { values: [], points: [] }
  ])("#2414 reads ordered record fields as drawable arguments ($values)", async ({ values, points }) => {
    const fixture = fixtureFromSource([
      "nui 1",
      "record Sample(value: number)",
      `const items: Sample[] = [${values.map(value => `Sample(value: ${value})`).join(", ")}]`,
      "for item in items carry count: number = 0 {",
      "  point Out = coordinate(x: item.value, y: 2)",
      "  next count = count + 1",
      "}"
    ].join("\n"));
    const doc = fixture.compiled?.doc;
    if (!doc) throw new Error("expected the canonical document");
    expect(doc.diagnostics).toEqual([]);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const opts = optionsFor(fixture);
    const wire = buildRustEvaluationInput(fixture.elements, opts);
    const loop = wire.elements.find(element => element.type === "forGroup");
    const point = wire.elements.find(element => element.name === "Out");
    const recordId = doc.statementMap.statementIdByStatementIndex?.get(1);
    const sourceId = doc.statementMap.statementIdByStatementIndex?.get(2);
    if (!loop || !point || !recordId || !sourceId) throw new Error("missing loop, drawable, or source");
    const path = [{ recordStatementId: recordId, fieldIndex: 0 }];
    const bindingId = moduleRecordCollectionBinderFieldIdForPath([], `binding:iteration:${loop.id}`, path);
    expect(loop).toMatchObject({
      iterationSourceValueId: sourceId,
      iterationElementValueType: { kind: "record", identity: recordId },
      iterationRecordProjection: {
        typeIdentity: recordId, fields: [{ bindingId, fieldPath: path, type: { kind: "number" } }]
      }
    });
    expect(wire.scalarExpressionPayload?.numericBindings).toEqual(expect.arrayContaining([
      expect.objectContaining({
        elementId: point.id,
        typedExpression: expect.objectContaining({ kind: "reference", bindingId, type: { kind: "number" } })
      })
    ]));
    expect(wire.bindingVersions?.versions.some(version => version.bindingId === bindingId)).toBe(false);
    const check = (payload: EvaluationPayload) => {
      const result = evaluationPayloadToResult(payload);
      expect(result.errors).toEqual([]);
      const rows = (result.forGroupGeneratedRows ?? []).filter(row => row.templateElementId === point.id);
      expect(rows.map(row => row.occurrencePath)).toEqual(points.map((_, iterationIndex) => [
        { templateForGroupId: loop.id, iterationIndex }
      ]));
      expect(rows.map(row => {
        const geometry = result.computedGeometry.get(row.generatedElementId);
        if (geometry?.kind !== "point") throw new Error("missing generated point");
        return [geometry.x, geometry.y];
      })).toEqual(points);
      expect(scalarFor(fixture, payload, "count")).toMatchObject({
        status: "ok", value: { kind: "number", value: values.length }
      });
      expect(result.computedScalarBindings?.has(bindingId) ?? false).toBe(false);
    };
    check(evaluateElementsReferencePayload(fixture.elements, opts));
    check(await rustStdio!.evaluateInput(wire));
  }, 60_000);

  it("#2414 admits an enclosing ordered field but not the sibling or escaped field", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "record Inner(value: number)",
      "record Sample(inner: Inner, tag: number)",
      "record Other(value: number)",
      "const items: Sample[] = [Sample(inner: Inner(value: 3), tag: 8), Sample(inner: Inner(value: 17), tag: 4)]",
      "const others: Other[] = [Other(value: 3), Other(value: 17)]",
      "const outside: number = 103",
      "for item in items carry count: number = 0 {",
      "  point Direct = coordinate(x: item.inner.value + 1, y: item.tag)",
      "  for i in range(min: 0, max: 1, step: 1) carry innerCount: number = 0 {",
      "    point Nested = coordinate(x: item.inner.value, y: i)",
      "    next innerCount = innerCount + 1",
      "  }",
      "  next count = count + 1",
      "}",
      "for item in others carry other: number = 0 {",
      "  point Peer = coordinate(x: item.value, y: outside)",
      "  next other = other + 1",
      "}",
      "point After = coordinate(x: outside, y: 23)"
    ].join("\n"));
    expect(fixture.compiled?.doc.diagnostics).toEqual([]);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const opts = optionsFor(fixture);
    const wire = buildRustEvaluationInput(fixture.elements, opts);
    const [outer, inner, peer] = wire.elements.filter(e => e.type === "forGroup");
    const [direct, nested, sibling, after] = ["Direct", "Nested", "Peer", "After"].map(name =>
      wire.elements.find(e => e.name === name)!
    );
    const outerField = outer?.iterationRecordProjection?.fields.find(field => field.fieldPath.length === 2);
    const peerField = peer?.iterationRecordProjection?.fields[0];
    if (!outerField || !peerField || !inner || !outer) throw new Error("missing lexical field projections");
    expect(outerField.bindingId).not.toBe(peerField.bindingId);
    const check = (payload: EvaluationPayload) => {
      const result = evaluationPayloadToResult(payload);
      expect(result.errors).toEqual([]);
      const points = (id: string) => (result.forGroupGeneratedRows ?? [])
        .filter(row => row.templateElementId === id)
        .map(row => {
          const point = result.computedGeometry.get(row.generatedElementId);
          if (point?.kind !== "point") throw new Error("missing generated point");
          return [row.occurrencePath?.map(entry => [entry.templateForGroupId, entry.iterationIndex]), point.x, point.y];
        });
      expect(points(direct.id)).toEqual([[[[outer.id, 0]], 4, 8], [[[outer.id, 1]], 18, 4]]);
      expect(points(nested.id)).toEqual([
        [[[outer.id, 0], [inner.id, 0]], 3, 0], [[[outer.id, 0], [inner.id, 1]], 3, 1],
        [[[outer.id, 1], [inner.id, 0]], 17, 0], [[[outer.id, 1], [inner.id, 1]], 17, 1]
      ]);
      expect(points(sibling.id)).toEqual([[[[peer.id, 0]], 3, 103], [[[peer.id, 1]], 17, 103]]);
      expect(result.computedGeometry.get(after.id)).toMatchObject({ kind: "point", x: 103, y: 23 });
    };
    check(evaluateElementsReferencePayload(fixture.elements, opts));
    check(await rustStdio!.evaluateInput(wire));

    const mutations = [
      { name: "unlisted ID", consumer: nested.id, patch: { bindingId: "module-collection-binder-field:unlisted" }, diagnostic: /does not exist in the scalar program/ },
      { name: "sibling ID", consumer: nested.id, patch: { bindingId: peerField.bindingId }, diagnostic: /invalid type or inactive owner/ },
      { name: "escaped ID", consumer: after.id, patch: { bindingId: outerField.bindingId }, diagnostic: /invalid type or inactive owner/ }
    ];
    for (const { name, consumer, patch, diagnostic } of mutations) {
      const changed = structuredClone(wire);
      const entry = changed.scalarExpressionPayload?.numericBindings?.find(candidate =>
        candidate.elementId === consumer && candidate.typedExpression?.kind === "reference" &&
        candidate.expression === (consumer === after.id ? "outside" : "item.inner.value")
      );
      if (entry?.typedExpression?.kind !== "reference") throw new Error(`missing reference for ${name}`);
      Object.assign(entry.typedExpression, patch);
      await expect(rustStdio!.evaluateInput(changed), name).rejects.toThrow(diagnostic);
    }
    const malformed = structuredClone(wire);
    const malformedLoop = malformed.elements.find(element => element.id === outer.id);
    if (malformedLoop?.type !== "forGroup") throw new Error("missing loop");
    delete malformedLoop.iterationRecordProjection;
    await expect(rustStdio!.evaluateInput(malformed)).rejects.toThrow(/does not exist in the scalar program/);
    check(await rustStdio!.evaluateInput(wire));
  }, 60_000);

  it.each([
    { innerX: "3", direct: [], values: [7, 23], entry: 10, exit: 13, points: [[3, 0], [3, 1], [3, 0], [3, 1]] },
    { innerX: "item.value", direct: [], values: [7, 23], entry: 4, exit: 6, points: [[7, 0], [7, 1], [23, 0], [23, 1]] },
    { innerX: "3", direct: ["  point Direct = coordinate(x: item.value, y: 2)"], values: [], entry: 3, exit: 5, points: [] }
  ])("#2414 schedules a plain range in an ordered record iteration ($innerX / $values)", async ({
    direct, innerX, values, entry, exit, points
  }) => {
    const source = [
      "nui 1",
      "record Sample(value: number)",
      `const items: Sample[] = [${values.map(value => `Sample(value: ${value})`).join(", ")}]`,
      "for item in items carry count: number = 0 {",
      ...direct,
      "  for i in range(min: 0, max: 1, step: 1) {",
      `    point Out = coordinate(x: ${innerX}, y: i)`,
      "  }",
      "  next count = count + 1",
      "}",
      "point After = coordinate(x: 47, y: 5)"
    ];
    for (const staged of [undefined, true] as const) {
      const fixture = fixtureFromSource(source.join("\n"), staged);
      expect(fixture.compiled?.doc.diagnostics).toEqual([]);
      expect(isRustEligibleFixture(fixture)).toBe(true);
      const options = optionsFor(fixture);
      const wire = buildRustEvaluationInput(fixture.elements, options);
      const [outer, inner] = wire.elements.filter(element => element.type === "forGroup");
      if (!outer || !inner) throw new Error("expected both source loops");
      const versions = wire.bindingVersions;
      if (!versions) throw new Error("expected bindingVersions");
      expect(outer.iterationRecordProjection?.fields).toHaveLength(1);
      expect(inner.parentGroupId).toBe(outer.id);
      expect(versions.forGroupOwners.find(owner => owner.elementId === inner.id)).toEqual({
        ownerStatementId: inner.id, elementId: inner.id, scopeId: `for:${inner.id}`,
        iterationBindingId: `binding:iteration:${inner.id}`, exitSourceOrder: exit
      });
      expect(versions.elementSourceOrders.find(position => position.elementId === inner.id)?.sourceOrder).toBe(entry);
      expect(versions.immutableForGroups?.find(plan => plan.ownerStatementId === inner.id)).toEqual({
        ownerStatementId: inner.id, carries: []
      });
      const check = (payload: EvaluationPayload) => {
        expect(payload.errors).toEqual([]);
        expect(payload.computedGeometry.flatMap(point => point.kind === "point" ? [[point.x, point.y]] : [])).toEqual([...points, [47, 5]]);
        const out = wire.elements.find(element => element.name === "Out");
        expect((payload.forGroupGeneratedRows ?? []).filter(row => row.templateElementId === out?.id)
          .map(row => row.occurrencePath?.map(step => step.iterationIndex))).toEqual(
          values.flatMap((_, index) => [[index, 0], [index, 1]])
        );
      };
      check(evaluateElementsReferencePayload(fixture.elements, options));
      check(await rustStdio!.evaluateInput(wire));
      const malformed = structuredClone(wire);
      Object.assign(malformed.bindingVersions!, {
        forGroupOwners: versions.forGroupOwners.filter(owner => owner.elementId !== inner.id),
        immutableForGroups: versions.immutableForGroups?.filter(plan => plan.ownerStatementId !== inner.id)
      });
      // Reject before the scheduler whether the consumer is a projected read,
      // a literal-only point, or dormant in an empty outer collection.
      if (innerX === "3" && direct.length === 0) {
        const fieldIds = outer.iterationRecordProjection?.fields.map(field => field.bindingId) ?? [];
        const numeric = JSON.stringify(malformed.scalarExpressionPayload?.numericBindings ?? []);
        for (const id of fieldIds) expect(numeric).not.toContain(id);
      }
      await expect(rustStdio!.evaluateInput(malformed)).rejects.toThrow(
        /scalar-payload-invalid-control-owner: .*ownerless nested ordered loop/
      );
      check(await rustStdio!.evaluateInput(wire));
      if (innerX === "3" && direct.length === 0) {
        const noNumericPayload = structuredClone(malformed);
        delete noNumericPayload.scalarExpressionPayload;
        await expect(rustStdio!.evaluateInput(noNumericPayload)).rejects.toThrow(
          /scalar-payload-invalid-control-owner: .*ownerless nested ordered loop/
        );
        check(await rustStdio!.evaluateInput(wire));
      }
      const carryFixture = fixtureFromSource([...source, "const finalCount: number = count"].join("\n"), staged);
      expect(carryFixture.compiled?.doc.diagnostics).toEqual([]);
      const carryOptions = optionsFor(carryFixture);
      for (const payload of [
        evaluateElementsReferencePayload(carryFixture.elements, carryOptions),
        await rustStdio!.evaluate(carryFixture.elements, carryOptions)
      ]) {
        expect(payload.errors).toEqual([]);
        expect(scalarFor(carryFixture, payload, "finalCount")).toMatchObject({
          status: "ok", value: { kind: "number", value: values.length }
        });
      }
    }
  }, 60_000);

  it.each([
    { values: [7, 23], nested: false, peers: false },
    { values: [23, 7], nested: false, peers: false },
    { values: [23], nested: true, peers: true },
    { values: [], nested: false, peers: true }
  ])("#2414 reads exact generic record fields without ordered ownership ($values/$nested/$peers)", async ({
    values, nested, peers
  }) => {
    const fixture = fixtureFromSource([
      "nui 1",
      "record Inner(value: number)",
      "record Sample(inner: Inner, other: number)",
      `const items: Sample[] = [${values.map(value => `Sample(inner: Inner(value: ${value}), other: ${value + 1})`).join(", ")}]`,
      "for item in items {",
      ...(nested ? ["  for j in range(min: 0, max: 1, step: 1) {",
        "    point Out = coordinate(x: item.inner.value, y: item.other + j)", "  }"]
        : ["  point Out = coordinate(x: item.inner.value, y: item.other)"]),
      "}",
      "point After = coordinate(x: 47, y: 5)",
      ...(nested ? [
        "record Other(value: number)", "const siblings: Other[] = [Other(value: 71)]",
        "for item in siblings {", "  point Sibling = coordinate(x: item.value, y: 72)", "}"
      ] : []),
      ...(peers ? [
        "for j in range(min: 0, max: 1, step: 1) carry count: number = 0 {",
        "  point Peer = coordinate(x: 31, y: j)", "  next count = count + 1", "}",
        "point Tail = coordinate(x: count, y: 9)"
      ] : [])
    ].join("\n"));
    expect(fixture.compiled?.doc.diagnostics).toEqual([]);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const options = optionsFor(fixture);
    const wire = buildRustEvaluationInput(fixture.elements, options);
    const [loop] = wire.elements.filter(element => element.type === "forGroup");
    const ids = fixture.compiled?.doc.statementMap.statementIdByStatementIndex;
    const innerId = ids?.get(1), nominal = ids?.get(2), valueId = ids?.get(3);
    if (!loop || !nominal || !innerId || !valueId || !wire.bindingVersions) throw new Error("missing generic record proof");
    expect(loop.iterationSourceValueId).toBe(valueId);
    expect(loop.iterationElementValueType).toMatchObject({ kind: "record", identity: nominal });
    const fields = loop.iterationRecordProjection?.fields;
    const fieldPath = [{ recordStatementId: nominal, fieldIndex: 0 }, { recordStatementId: innerId, fieldIndex: 0 }];
    const fieldId = moduleRecordCollectionBinderFieldIdForPath([], `binding:iteration:${loop.id}`, fieldPath);
    expect(loop.iterationRecordProjection?.typeIdentity).toBe(nominal);
    expect(fields).toHaveLength(2);
    expect(fields).toContainEqual({
      recordStatementId: innerId, fieldIndex: 0, fieldPath, bindingId: fieldId, type: { kind: "number" }
    });
    expect(wire.bindingVersions.forGroupOwners.some(owner => owner.elementId === loop.id)).toBe(false);
    expect(wire.bindingVersions.immutableForGroups?.some(plan => plan.ownerStatementId === loop.id) ?? false).toBe(false);
    const out = wire.elements.find(element => element.name === "Out");
    const check = (payload: EvaluationPayload) => {
      expect(payload.errors).toEqual([]);
      const points = values.flatMap(value => nested ? [[value, value + 1], [value, value + 2]] : [[value, value + 1]]);
      expect(payload.computedGeometry.flatMap(point => point.kind === "point" ? [[point.x, point.y]] : [])).toEqual([
        ...points, [47, 5], ...(nested ? [[71, 72]] : []), ...(peers ? [[31, 0], [31, 1], [2, 9]] : [])
      ]);
      const rows = (payload.forGroupGeneratedRows ?? []).filter(row => row.templateElementId === out?.id);
      expect(rows.map(row => row.occurrencePath?.map(step => step.iterationIndex))).toEqual(
        values.flatMap((_, index) => nested ? [[index, 0], [index, 1]] : [[index]])
      );
      expect(new Set(rows.map(row => row.generatedElementId)).size).toBe(points.length);
    };
    check(evaluateElementsReferencePayload(fixture.elements, options));
    check(await rustStdio!.evaluateInput(wire));
    for (const invalid of ["absent", "duplicate", "nominal", "path", "wrong-type", "unknown-id", "wrong-consumer"] as const) {
      const changed = structuredClone(wire);
      const changedLoop = changed.elements.find(element => element.id === loop.id);
      const entry = changed.scalarExpressionPayload?.numericBindings.find(e => e.elementId === out?.id && e.parameterKey === "x");
      if (changedLoop?.type !== "forGroup" || !changedLoop.iterationRecordProjection || entry?.typedExpression?.kind !== "reference") {
        throw new Error("missing mutable generic fixture");
      }
      const projection = changedLoop.iterationRecordProjection;
      switch (invalid) {
        case "absent": delete changedLoop.iterationRecordProjection; break;
        case "duplicate": Object.assign(projection, { fields: [...projection.fields, projection.fields[0]] }); break;
        case "nominal": Object.assign(projection, { typeIdentity: "wrong-nominal" }); break;
        case "path": Object.assign(projection.fields[0]!, { fieldPath: [{ recordStatementId: nominal, fieldIndex: 9 }] }); break;
        case "wrong-type": Object.assign(entry.typedExpression, { type: { kind: "boolean" } }); break;
        case "unknown-id": Object.assign(entry.typedExpression, { bindingId: "stale-field" }); break;
        case "wrong-consumer": {
          // Keep the sibling consumer's own normal binding and replace its
          // authored field with the unrelated, but otherwise valid, outer ID.
          if (nested) {
            const siblingId = changed.elements.find(element => element.name === "Sibling")?.id;
            const sibling = changed.scalarExpressionPayload?.numericBindings.find(binding => binding.elementId === siblingId);
            if (!sibling) throw new Error("missing sibling numeric consumer");
            Object.assign(sibling, { typedExpression: entry.typedExpression });
          } else {
            Object.assign(entry, { elementId: changed.elements.find(element => element.name === "After")!.id });
          }
          break;
        }
      }
      await expect(rustStdio!.evaluateInput(changed), invalid).rejects.toThrow(/payload-invalid/);
      check(await rustStdio!.evaluateInput(wire));
    }
  }, 60_000);

  it("allows same-source-order escaped carry access and preserves the forward-reference error", async () => {
    const legalFixture = fixtureFromSource(escapedRecordCarrySource);
    const legalCompiled = legalFixture.compiled?.doc;
    if (!legalCompiled) throw new Error("expected a compiled escaped-record-carry fixture");
    expect(legalCompiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(isRustEligibleFixture(legalFixture)).toBe(true);

    const legalOptions = optionsFor(legalFixture);
    const legalTsPayload = evaluateElementsReferencePayload(legalFixture.elements, legalOptions);
    const legalRustPayload = await rustStdio!.evaluate(legalFixture.elements, legalOptions);
    expect(normalizePersistentParityPayload(legalRustPayload)).toEqual(
      normalizePersistentParityPayload(legalTsPayload)
    );
    for (const payload of [legalTsPayload, legalRustPayload]) {
      expect(evaluationPayloadToResult(payload).errors).toEqual([]);
      expect(scalarFor(legalFixture, payload, "result")).toMatchObject({
        status: "ok",
        value: { kind: "number", value: 1 }
      });
    }

    const forwardFixture = fixtureFromSource(forwardCollectionSource);
    const forwardCompiled = forwardFixture.compiled?.doc;
    if (!forwardCompiled) throw new Error("expected a compiled forward-reference fixture");
    expect(forwardCompiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(isRustEligibleFixture(forwardFixture)).toBe(true);
    const forwardOptions = optionsFor(forwardFixture);
    const forwardRustPayload = await rustStdio!.evaluate(forwardFixture.elements, forwardOptions);
    expect(scalarFor(forwardFixture, forwardRustPayload, "total")).toMatchObject({
      status: "error",
      issueCode: "evaluation-collection-index-unavailable"
    });
    expect(JSON.stringify(forwardRustPayload)).toContain("evaluation-collection-index-unavailable");
  }, 60_000);

  it.each([
    { items: "Pair(value: 7), Pair(value: 23)", expected: 23 },
    { items: "Pair(value: 23), Pair(value: 7)", expected: 7 },
    { items: "Pair(value: 31)", expected: 31 },
    { items: "", expected: 1 }
  ])("#2243 evaluates a readonly record iteration field ($items)", async ({ items, expected }) => {
    const fixture = fixtureFromSource([
      "nui 1",
      "record Pair(value: number)",
      `const Items: Pair[] = [${items}]`,
      "for item in Items carry last: Pair = Pair(value: 1) {",
      "  next last = item",
      "}",
      "const observed: number = last.value",
      "point Probe = coordinate(x: observed, y: 0)"
    ].join("\n"));
    const doc = fixture.compiled?.doc;
    if (!doc) throw new Error("canonical fixture must compile");
    expect(doc.diagnostics).toEqual([]);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const opts = optionsFor(fixture);
    const wire = buildRustEvaluationInput(fixture.elements, opts);
    const loop = wire.elements.find(element => element.type === "forGroup");
    const pair = doc.statementMap.statementIdByStatementIndex?.get(1);
    const source = doc.statementMap.statementIdByStatementIndex?.get(2);
    if (!loop || loop.type !== "forGroup" || !pair || !source) throw new Error("missing canonical loop identity");
    const path = [{ recordStatementId: pair, fieldIndex: 0 }];
    const owner = wire.bindingVersions?.forGroupOwners.find(entry => entry.elementId === loop.id);
    expect(owner?.iterationBindingId).toBe(`binding:iteration:${loop.id}`);
    const field = moduleRecordCollectionBinderFieldIdForPath([], `binding:iteration:${loop.id}`, path);
    expect(loop).toMatchObject({
      iterationSourceValueId: source,
      iterationElementValueType: { kind: "record", identity: pair },
      iterationRecordProjection: {
        typeIdentity: pair, fields: [{ ...path[0], fieldPath: path, type: { kind: "number" }, bindingId: field }]
      }
    });
    expect(wire.bindingVersions?.versions.some(version => version.bindingId === field)).toBe(false);

    for (const result of [
      evaluateElementsReferencePayload(fixture.elements, opts),
      await rustStdio!.evaluateInput(wire)
    ]) {
      const payload = evaluationPayloadToResult(result);
      expect(payload.errors).toEqual([]);
      expect(scalarFor(fixture, result, "observed")).toMatchObject({
        status: "ok", value: { kind: "number", value: expected }
      });
      expect([...payload.computedGeometry.values()].find(value => value.name === "Probe"))
        .toMatchObject({ kind: "point", x: expected, y: 0 });
      expect(payload.computedScalarBindings?.has(field) ?? false).toBe(false);
    }
  }, 60_000);

  it("#2243 preserves full nested paths and reads incoming values before simultaneous next commits", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "record Inner(value: number)",
      "record Pair(size: Inner, other: number)",
      "const Items: Pair[] = [Pair(size: Inner(value: 7), other: 71), Pair(size: Inner(value: 23), other: 231)]",
      "for item in Items carry last: Pair = Pair(size: Inner(value: 1), other: 11) carry previous: number = 0 {",
      "  next last = item",
      "  next previous = last.size.value",
      "}",
      "const leaf: number = last.size.value",
      "const other: number = last.other",
      "point Probe = coordinate(x: leaf, y: other)"
    ].join("\n"));
    const doc = fixture.compiled?.doc;
    if (!doc) throw new Error("canonical fixture must compile");
    expect(doc.diagnostics).toEqual([]);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const opts = optionsFor(fixture);
    const wire = buildRustEvaluationInput(fixture.elements, opts);
    const ids = doc.statementMap.statementIdByStatementIndex;
    const inner = ids?.get(1), pair = ids?.get(2);
    const loop = wire.elements.find(element => element.type === "forGroup");
    if (!inner || !pair || !loop || loop.type !== "forGroup") throw new Error("missing nested nominal identity");
    const leaf = [{ recordStatementId: pair, fieldIndex: 0 }, { recordStatementId: inner, fieldIndex: 0 }];
    const other = [{ recordStatementId: pair, fieldIndex: 1 }];
    const projected = [leaf, other].map(path => moduleRecordCollectionBinderFieldIdForPath([], `binding:iteration:${loop.id}`, path));
    expect(loop.iterationRecordProjection).toMatchObject({ typeIdentity: pair, fields: [
      { fieldPath: leaf, bindingId: projected[0] }, { fieldPath: other, bindingId: projected[1] }
    ] });
    for (const result of [
      evaluateElementsReferencePayload(fixture.elements, opts),
      await rustStdio!.evaluateInput(wire)
    ]) {
      const payload = evaluationPayloadToResult(result);
      expect(payload.errors).toEqual([]);
      for (const [name, expected] of [["leaf", 23], ["other", 231], ["previous", 7]] as const) {
        expect(scalarFor(fixture, result, name)).toMatchObject({ status: "ok", value: { kind: "number", value: expected } });
      }
      expect([...payload.computedGeometry.values()].find(value => value.name === "Probe"))
        .toMatchObject({ kind: "point", x: 23, y: 231 });
    }
  }, 60_000);

  it("#2243 uses independent nominal owners for same-valued fields and iteration-local aliases", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "record A(value: number)",
      "record B(value: number)",
      "const a: A[] = [A(value: 7), A(value: 23)]",
      "const b: B[] = [B(value: 7), B(value: 23)]",
      "for item in a carry first: number = 0 {",
      "  const projected: number = item.value",
      "  next first = projected",
      "}",
      "for item in b carry second: number = 0 {",
      "  const projected: number = item.value",
      "  next second = projected + 208",
      "}",
      "point Probe = coordinate(x: first, y: second)"
    ].join("\n"));
    expect(fixture.compiled?.doc.diagnostics).toEqual([]);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const opts = optionsFor(fixture);
    const wire = buildRustEvaluationInput(fixture.elements, opts);
    const loops = wire.elements.filter(element => element.type === "forGroup");
    expect(loops).toHaveLength(2);
    const projections = loops.map(loop => loop.iterationRecordProjection);
    expect(projections[0]?.typeIdentity).toBeDefined();
    expect(projections[1]?.typeIdentity).toBeDefined();
    expect(projections[0]?.typeIdentity).not.toBe(projections[1]?.typeIdentity);
    expect(projections[0]?.fields[0]?.bindingId).not.toBe(projections[1]?.fields[0]?.bindingId);
    for (const result of [
      evaluateElementsReferencePayload(fixture.elements, opts),
      await rustStdio!.evaluateInput(wire)
    ]) {
      const payload = evaluationPayloadToResult(result);
      expect(payload.errors).toEqual([]);
      expect([...payload.computedGeometry.values()].find(value => value.name === "Probe"))
        .toMatchObject({ kind: "point", x: 23, y: 231 });
    }
  }, 60_000);

  it("#2243 keeps an enclosing record projection visible when an inner loop seeds and commits", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "record Pair(value: number)",
      "const Items: Pair[] = [Pair(value: 7), Pair(value: 23)]",
      "for item in Items carry latest: number = 0 {",
      "  for i in range(min: 0, max: 1, step: 1) carry inner: number = item.value {",
      "    next inner = inner + item.value",
      "  }",
      "  next latest = inner",
      "}",
      "const observed: number = latest",
      "point Probe = coordinate(x: observed, y: 0)"
    ].join("\n"));
    expect(fixture.compiled?.doc.diagnostics).toEqual([]);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const opts = optionsFor(fixture);
    for (const result of [
      evaluateElementsReferencePayload(fixture.elements, opts),
      await rustStdio!.evaluate(fixture.elements, opts)
    ]) {
      const payload = evaluationPayloadToResult(result);
      expect(payload.errors).toEqual([]);
      expect([...payload.computedGeometry.values()].find(value => value.name === "Probe"))
        .toMatchObject({ kind: "point", x: 69, y: 0 });
    }
  }, 60_000);

  it("#2243 rejects malformed, mistyped or inactive projections at the native payload boundary", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      "record A(value: number)",
      "record B(value: number)",
      "const a: A[] = [A(value: 7)]",
      "const b: B[] = [B(value: 7)]",
      "for item in a carry first: number = 0 {",
      "  const alias: number = item.value",
      "  next first = item.value",
      "}",
      "for item in b carry second: number = 0 {",
      "  const siblingAlias: number = item.value",
      "  next second = item.value",
      "}",
      "const outside: number = first + second",
      "point Probe = coordinate(x: outside, y: 0)"
    ].join("\n"));
    if (!fixture.compiled) throw new Error("missing canonical fixture");
    expect(fixture.compiled.doc.diagnostics).toEqual([]);
    const options = optionsFor(fixture);
    const original = buildRustEvaluationInput(fixture.elements, options);
    const native = evaluationPayloadToResult(await rustStdio!.evaluateInput(original));
    expect(native.errors).toEqual([]);
    expect([...native.computedGeometry.values()].find(g => g.name === "Probe")).toMatchObject({ x: 14, y: 0 });
    const catalog = fixture.compiled.doc.bindingAnalysis?.catalog;
    const versionIdFor = (name: string) => catalog?.bindings.find(binding => binding.name === name)?.id;
    type Wire = typeof original;
    const select = (value: Wire) => {
      const [first, second] = value.elements.filter(e => e.type === "forGroup");
      const fp = first?.iterationRecordProjection;
      const sp = second?.iterationRecordProjection;
      const field = fp?.fields[0];
      const plans = value.bindingVersions?.immutableForGroups;
      const p1 = plans?.find(plan => plan.ownerStatementId === first?.id)?.carries[0];
      const p2 = plans?.find(plan => plan.ownerStatementId === second?.id)?.carries[0];
      const outside = value.bindingVersions?.versions.find(v => v.bindingId === versionIdFor("outside"));
      const sibling = value.bindingVersions?.versions.find(v => v.bindingId === versionIdFor("siblingAlias"));
      if (!first || !second || !fp || !sp || !field || !p1 || !p2 || !outside || !sibling) {
        throw new Error("missing projection, version or carry under test");
      }
      return { first, second, fp, sp, field, p1, p2, outside, sibling };
    };
    const cases: [string, (test: ReturnType<typeof select>) => void, RegExp][] = [
      ["unlisted ID", ({ p1 }) => { Object.assign(p1.nextExpression, { bindingId: "module-collection-binder-field:unlisted" }); }, /unknown binding reference/],
      ["noncanonical descriptor ID", ({ field }) => { Object.assign(field, { bindingId: "made-up" }); }, /noncanonical bindingId/],
      ["malformed path", ({ field }) => { Object.assign(field, { fieldPath: [] }); }, /fieldPath must not be empty/],
      ["duplicate descriptor", ({ fp, field }) => { Object.assign(fp, { fields: [field, field] }); }, /duplicate or noncanonical bindingId/],
      ["different nominal source", ({ first, second }) => { Object.assign(first, { iterationSourceValueId: second.iterationSourceValueId }); }, /different nominal type|canonical Record projection requires nominal source members/],
      ["different nominal field", ({ field, sp }) => { Object.assign(field, { fieldPath: sp.fields[0]!.fieldPath }); }, /nominal owner or leaf/],
      ["wrong owner", ({ first, sp }) => { Object.assign(first, { iterationRecordProjection: { ...sp, typeIdentity: first.iterationRecordProjection!.typeIdentity } }); }, /nominal owner or leaf/],
      ["wrong descriptor type", ({ field }) => { Object.assign(field, { type: { kind: "string" } }); }, /unique typed member field/],
      ["wrong reference type", ({ p1 }) => {
        const type = { kind: "string" };
        Object.assign(p1, { declaredType: type, initializer: { kind: "stringLiteral", span: { start: 0, end: 2 }, value: "", type } });
        Object.assign(p1.nextExpression, { type });
      }, /invalid type or inactive owner/],
      ["sibling carry reference", ({ p1, p2 }) => { Object.assign(p2, { nextExpression: p1.nextExpression }); }, /invalid type or inactive owner/],
      ["sibling version initializer", ({ p1, sibling }) => { Object.assign(sibling, { initializer: p1.nextExpression }); }, /invalid type or inactive owner/],
      ["own carry initializer", ({ p1 }) => { Object.assign(p1, { initializer: p1.nextExpression }); }, /invalid type or inactive owner/],
      ["escaped version initializer", ({ p1, outside }) => { Object.assign(outside, { initializer: p1.nextExpression }); }, /invalid type or inactive owner/]
    ];
    for (const [name, mutate, diagnostic] of cases) {
      const wire = structuredClone(original);
      mutate(select(wire));
      await expect(rustStdio!.evaluateInput(wire), name).rejects.toThrow(diagnostic);
    }
  }, 60_000);

  it.each(([
    ["geometry collection property", "Paths[1]#length"],
    ["geometry collection argument", "distance(Points[1], Origin)"],
    ["generated geometry property", "Generated[1]#x"]
  ] as const).flatMap(([route, indexed]) =>
    (["versionIndex", "carryIndex"] as const).map(site => ({ route, indexed, site }))
  ))("#2243 checks projection ownership in a $route index at $site", async ({ route, indexed, site }) => {
    const fixture = fixtureFromSource([
      "nui 1",
      "point Origin = coordinate(x: 0, y: 0)",
      "const Points: point[] = [(11, 0), (23, 0)]",
      "line First = segment(start: (0, 0), end: (11, 0))",
      "line Second = segment(start: (0, 0), end: (23, 0))",
      "const Paths: path[] = [First, Second]",
      "for i in range(min: 0, max: 1, step: 1) {",
      "  point Generated = coordinate(x: 11 + 12 * i, y: 0)",
      "}",
      `const template: number = ${indexed}`,
      "record Row(index: number)",
      "const rows: Row[] = [Row(index: 1)]",
      "for item in rows carry first: number = 0 {",
      "  next first = item.index",
      "}",
      "for item in rows carry second: number = 0 {",
      "  const picked: number = 23",
      "  next second = picked + 23",
      "}",
      "point Probe = coordinate(x: second, y: 0)"
    ].join("\n"), true);
    expect(fixture.compiled?.doc.diagnostics).toEqual([]);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const original = buildRustEvaluationInput(fixture.elements, optionsFor(fixture));
    const selected = (wire: typeof original) => {
      const bindingId = (name: string) => fixture.compiled?.doc.bindingAnalysis?.catalog.bindings
        .find(binding => binding.name === name)?.id;
      const versions = wire.bindingVersions?.versions;
      const local = versions?.find(entry => entry.bindingId === bindingId("picked"));
      const template = versions?.find(entry => entry.bindingId === bindingId("template"))?.initializer;
      const carries = wire.bindingVersions?.immutableForGroups?.flatMap(plan => plan.carries);
      const first = carries?.find(carry => carry.nextExpression?.kind === "reference");
      const second = carries?.find(carry => carry.nextExpression?.kind === "binary");
      const owned = wire.elements.filter(element => element.type === "forGroup" && element.iterationRecordProjection);
      const ownerField = owned[1]?.type === "forGroup" && owned[1].iterationRecordProjection?.fields[0];
      const sibling = first?.nextExpression;
      if (!local || !template || !second || second.nextExpression?.kind !== "binary" ||
          !ownerField || sibling?.kind !== "reference" || !sibling.bindingId) {
        throw new Error("missing projection references or index consumers");
      }
      const indexOf = (node: typeof template) => {
        if (route === "generated geometry property" && node.kind === "geometryProperty") {
          return node.forGroupOccurrenceIndex;
        }
        if (route === "geometry collection property" && node.kind === "geometryProperty") {
          const target = node.geometryCollectionPropertyArgument?.target;
          return target?.kind === "geometryCollectionIndex" ? target.index : undefined;
        }
        if (route === "geometry collection argument" && node.kind === "call") {
          const argument = node.args[0];
          const target = argument?.kind === "geometryReference" ? argument.target : undefined;
          return target?.kind === "geometryCollectionIndex" ? target.index : undefined;
        }
      };
      const versionExpression = structuredClone(template);
      const carryExpression = structuredClone(template);
      Object.assign(local, { initializer: versionExpression });
      Object.assign(second.nextExpression, { right: carryExpression });
      const versionIndex = indexOf(versionExpression);
      const carryIndex = indexOf(carryExpression);
      if (versionIndex?.kind !== "numberLiteral" || carryIndex?.kind !== "numberLiteral") {
        throw new Error("missing the compiler's original literal geometry indices");
      }
      return { versionIndex, carryIndex, sibling, ownerField };
    };
    const active = structuredClone(original);
    const { versionIndex, carryIndex, sibling, ownerField } = selected(active);
    for (const index of [versionIndex, carryIndex]) {
      // An ordinary index of 1 becomes the equivalent live readonly field
      // value from the owner of this version and carry.
      Reflect.deleteProperty(index, "value");
      Object.assign(index, { ...sibling, bindingId: ownerField.bindingId });
    }
    const literal = structuredClone(original);
    selected(literal);
    for (const wire of [literal, active]) {
      // An occurrence index from a prior generated loop is not evaluated
      // inside this ordered carry fixture. Check decoder admission only for
      // that route; the two collection routes also verify native results.
      const result = evaluationPayloadToResult(await rustStdio!.evaluateInput(wire));
      if (route !== "generated geometry property") {
        expect(result.errors).toEqual([]);
        expect([...result.computedGeometry.values()].find(value => value.name === "Probe"))
          .toMatchObject({ kind: "point", x: 46, y: 0 });
      }
    }
    const wire = structuredClone(original);
    const parsed = selected(wire);
    Reflect.deleteProperty(parsed[site], "value");
    Object.assign(parsed[site], parsed.sibling);
    await expect(rustStdio!.evaluateInput(wire)).rejects.toThrow(/invalid type or inactive owner/);
  }, 60_000);

  it.each([false, true])("#2145 ordered direct index only reaches unavailable geometry when selected (%s)", async enabled => {
    const fixture = fixtureFromSource([
      "nui 1", "record Config(amount: number)",
      "const mark: Config = Config(amount: 12)",
      "const items: Config?[] = [mark]",
      `const useGeometry: boolean = ${enabled}`,
      "const selected: number = if (useGeometry) { items[Unavailable#x]?.amount ?? 99 } else { 17 }",
      "point Unavailable = coordinate(x: 1 / 0, y: 0)"
    ].join("\n"));
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const doc = fixture.compiled!.doc;
    const gateId = doc.bindingAnalysis!.catalog.bindings.find(binding => binding.name === "useGeometry")!.id;
    const selectedId = doc.bindingAnalysis!.catalog.bindings.find(binding => binding.name === "selected")!.id;
    const unavailableId = fixture.elements.find(element => element.name === "Unavailable")!.id;
    const options = optionsFor(fixture);
    const wire = buildRustEvaluationInput(fixture.elements, options);
    expect(wire.scalarProgram).toBeUndefined();
    const gateOrder = wire.bindingVersions?.versions.find(version => version.bindingId === gateId)?.sourceOrder;
    const selectedOrder = wire.bindingVersions?.versions.find(version => version.bindingId === selectedId)?.sourceOrder;
    if (typeof gateOrder !== "number" || typeof selectedOrder !== "number") throw new Error("missing ordered source positions");
    expect(gateOrder).toBeLessThan(selectedOrder);
    const geometryEdges = doc.typedDependencyGraph!.edges.filter(edge =>
      edge.from.id === selectedId && edge.to.kind === "geometry-stage" && edge.to.ownerId === unavailableId);
    expect(geometryEdges.length).toBeGreaterThan(0);
    for (const edge of geometryEdges) {
      expect(edge.requiredness).toBe("conditional");
      expect(edge.activation?.guards[0]).toMatchObject({
        branch: "then", controllerExpression: { kind: "reference", bindingId: gateId }
      });
    }

    for (const payload of [
      evaluateElementsReferencePayload(fixture.elements, options),
      await rustStdio!.evaluate(fixture.elements, options)
    ]) {
      expect(payload.errors.map(error => error.elementId)).toEqual([unavailableId]);
      expect(payload.computedGeometry.some(geometry => geometry.elementId === unavailableId)).toBe(false);
      expect(scalarFor(fixture, payload, "selected")).toMatchObject(enabled
        ? { status: "error", issueCode: "evaluation-geometry-property-unavailable" }
        : { status: "ok", value: { kind: "number", value: 17 } });
    }
  });

  it("#2145 returns the selected optional value before any coalesce", async () => {
    const fixture = fixtureFromSource([
      "nui 1", "record Config(amount: number)",
      "const a: Config = Config(amount: 12)",
      "const b: Config = Config(amount: 4)",
      "const items: Config?[] = [a, b, none]",
      "const first: number? = items[0]?.amount",
      "const other: number? = items[1]?.amount",
      "const absent: number? = items[2]?.amount"
    ].join("\n"));
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const options = optionsFor(fixture);
    for (const payload of [
      evaluateElementsReferencePayload(fixture.elements, options),
      await rustStdio!.evaluate(fixture.elements, options)
    ]) {
      expect(payload.errors).toEqual([]);
      for (const [name, value] of [
        ["first", { kind: "number", value: 12 }], ["other", { kind: "number", value: 4 }],
        ["absent", { kind: "none" }]
      ] as const) {
        expect(scalarFor(fixture, payload, name)).toMatchObject({
          status: "ok", type: { kind: "optional", valueType: { kind: "number" } }, value
        });
      }
    }
  });

  const optionalRecordCases = [
    ["[Pair(x: 7), none]", [7, 83]],
    ["[none, Pair(x: 7)]", [83, 7]],
    ["[none, none]", [83, 83]],
    ["[Pair(x: 0), Pair(x: 23)]", [0, 23]],
    ["[]", []],
    ["[Pair(x: 7), Pair(x: 7)]", [7, 7]]
  ] as const;
  it.each(optionalRecordCases.flatMap(([items, expected]) =>
    [false, true].map(ordered => ({ items, expected, ordered }))
  ))("#2511 reads the actual iteration member $items (ordered=$ordered)", async ({ items, expected, ordered }) => {
    const fixture = fixtureFromSource([
      "nui 1", "record Pair(x: number)",
      `const items: Pair?[] = ${items}`,
      ordered ? "for item in items carry count: number = 0 {" : "for item in items {",
      "  point Mark = coordinate(x: item?.x ?? 83, y: 0)",
      ...(ordered ? ["  next count = count + 1"] : []),
      "}"
    ].join("\n"), true);
    expect(fixture.compiled?.doc.diagnostics).toEqual([]);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const options = optionsFor(fixture);
    const loop = fixture.elements.find(element => element.type === "forGroup");
    const mark = fixture.elements.find(element => element.name === "Mark");
    if (!loop || !mark) throw new Error("missing live iteration consumer");
    const wire = buildRustEvaluationInput(fixture.elements, options);
    expect(Boolean(wire.bindingVersions?.forGroupOwners.some(owner => owner.elementId === loop.id))).toBe(ordered);
    const plan = wire.bindingVersions?.immutableForGroups?.find(candidate => candidate.ownerStatementId === loop.id);
    if (ordered) expect(plan?.carries).toHaveLength(1);
    else expect(plan).toBeUndefined();
    for (const payload of [
      evaluateElementsReferencePayload(fixture.elements, options),
      await rustStdio!.evaluateInput(wire)
    ]) {
      const result = evaluationPayloadToResult(payload);
      expect(result.errors).toEqual([]);
      if (ordered) expect(scalarFor(fixture, payload, "count")).toMatchObject({
        status: "ok", value: { kind: "number", value: expected.length }
      });
      expect(result.forGroupGeneratedRows.filter(row => row.templateElementId === mark.id)
        .map(row => [row.iterationIndex, result.computedGeometry.get(row.generatedElementId)])).toEqual(
        expected.map((x, index) => [index, expect.objectContaining({ kind: "point", x, y: 0 })])
      );
    }
  });

  it("#2511 preserves ordinal-only expansion when no optional field is consumed", async () => {
    const fixture = fixtureFromSource([
      "nui 1", "record Pair(x: number)",
      "const items: Pair?[] = [Pair(x: 1 / 0), none]",
      "for item in items {", "  point Mark = coordinate(x: 37, y: 0)", "}"
    ].join("\n"), true);
    expect(fixture.compiled?.doc.diagnostics).toEqual([]);
    const options = optionsFor(fixture);
    const wire = buildRustEvaluationInput(fixture.elements, options);
    const loop = wire.elements.find(element => element.type === "forGroup");
    expect(loop).toBeDefined();
    expect(loop?.iterationRecordProjection).toBeUndefined();
    for (const payload of [
      evaluateElementsReferencePayload(fixture.elements, options),
      await rustStdio!.evaluateInput(wire)
    ]) {
      expect(payload.errors).toEqual([]);
      expect(payload.computedGeometry.flatMap(point => point.kind === "point" ? [point.x] : [])).toEqual([37, 37]);
    }
  });

  it.each([false, true])("#2511 distinguishes absent members from errors without reading unused fields (ordered=%s)", async ordered => {
    const fixture = fixtureFromSource([
      "nui 1", "record Pair(x: number, unused: number)",
      "const incoming: number = 7",
      "const items: Pair?[] = [Pair(x: incoming, unused: 1 / 0), none, Pair(x: 1 / 0, unused: 23)]",
      ordered ? "for item in items carry count: number = 0 {" : "for item in items {",
      "  point Fallback = coordinate(x: item?.x ?? 83, y: 0)",
      "  point Lazy = coordinate(x: item?.x ?? 2 / 0, y: 1)",
      ...(ordered ? ["  next count = count + 1"] : []),
      "}"
    ].join("\n"), true);
    expect(fixture.compiled?.doc.diagnostics).toEqual([]);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const options = optionsFor(fixture);
    const wire = buildRustEvaluationInput(fixture.elements, options);
    const loop = wire.elements.find(element => element.type === "forGroup");
    const projection = loop?.iterationRecordProjection;
    if (!loop || !projection) throw new Error("missing actual loop projection");
    const nominalId = fixture.compiled!.doc.statementMap.statementIdByStatementIndex?.get(1);
    const sourceId = fixture.compiled!.doc.statementMap.statementIdByStatementIndex?.get(3);
    expect(loop.iterationSourceValueId).toBe(sourceId);
    expect(projection.fields).toEqual([{
      bindingId: moduleRecordCollectionBinderFieldIdForPath([], `binding:iteration:${loop.id}`, [
        { recordStatementId: nominalId!, fieldIndex: 0 }
      ]),
      recordStatementId: nominalId,
      fieldIndex: 0,
      fieldPath: [{ recordStatementId: nominalId, fieldIndex: 0 }],
      type: { kind: "optional", valueType: { kind: "number" } }
    }]);
    expect(wire.bindingVersions?.versions.some(version => version.bindingId === projection.fields[0]!.bindingId)).toBe(false);
    expect(wire.bindingVersions?.forGroupOwners.some(owner => owner.elementId === loop.id)).toBe(ordered);
    for (const payload of [
      evaluateElementsReferencePayload(fixture.elements, options),
      await rustStdio!.evaluateInput(wire)
    ]) {
      const result = evaluationPayloadToResult(payload);
      const fieldId = projection.fields[0]!.bindingId;
      expect(result.computedScalarBindings?.has(fieldId) ?? false).toBe(false);
      const coordinates = (name: string) => {
        const template = wire.elements.find(element => element.name === name);
        return result.forGroupGeneratedRows.filter(row => row.templateElementId === template?.id)
          .map(row => {
            const point = result.computedGeometry.get(row.generatedElementId);
            return [row.occurrencePath, point?.kind === "point" ? point.x : null];
          });
      };
      const byOrdinal = (values: (number | null)[]) => values.map((x, iterationIndex) => [
        [{ templateForGroupId: loop.id, iterationIndex }], x
      ]);
      expect(coordinates("Fallback")).toEqual(byOrdinal([7, 83, null]));
      expect(coordinates("Lazy")).toEqual(byOrdinal([7, null, null]));
      expect(result.errors).toHaveLength(3);
      if (ordered) expect(scalarFor(fixture, payload, "count")).toMatchObject({
        status: "ok", value: { kind: "number", value: 3 }
      });
    }
  });

  it.each([
    ["Pair?[]", "[Pair(x: 7), none]", "item?.unknown ?? 83", "module-record-field-unknown"],
    ["Pair[]", "[Pair(x: 7)]", "item?.x ?? 83", "numeric-binding-unresolved"],
    ["Pair?[]", "[Pair(x: 7), none]", "item.x", "numeric-binding-unresolved"],
    ["Pair?[]", "[Other(x: 7), none]", "item?.x ?? 83", "record-nominal-type-mismatch"],
    ["Pair?[]", "[Pair(x: 7), none]", "(item?.x ?? 83) + 1", "module-optional-member-reference"]
  ])("#2511 rejects source outside the direct numeric member route (%s %s %s)", (type, items, expression, diagnostic) => {
    expect(() => fixtureFromSource([
      "nui 1", "record Pair(x: number)", "record Other(x: number)",
      `const items: ${type} = ${items}`, "for item in items {",
      `  point Mark = coordinate(x: ${expression}, y: 0)`, "}"
    ].join("\n"), true)).toThrow(`"code":"${diagnostic}"`);
  });

  it.each([false, true])("#2511 anchors coherent source and field substitutions to compiler authority (ordered=%s)", async ordered => {
    const header = ordered ? " carry count: number = 0" : "";
    const next = ordered ? ["  next count = count + 1"] : [];
    const fixture = fixtureFromSource([
      "nui 1", "record Pair(x: number, label: string)",
      'const live: Pair?[] = [Pair(x: 7, label: "a"), none]',
      'const other: Pair?[] = [Pair(x: 17, label: "b"), none]',
      "const absent: Pair?[] = [none, none]", "const empty: Pair?[] = []",
      `for item in live${header} {`, "  point Live = coordinate(x: item?.x ?? 83, y: 0)", ...next, "}",
      "for item in other {", "  point OtherPoint = coordinate(x: item?.x ?? 83, y: 0)", "}",
      "for item in absent {", "  point Absent = coordinate(x: item?.x ?? 83, y: 0)", "}",
      "for item in empty {", "  point Empty = coordinate(x: item?.x ?? 83, y: 0)", "}"
    ].join("\n"), true);
    expect(fixture.compiled?.doc.diagnostics).toEqual([]);
    const original = buildRustEvaluationInput(fixture.elements, optionsFor(fixture));
    const authority = original.bindingVersions?.optionalRecordIterationAuthority;
    expect(authority?.schemas).toEqual([{ typeIdentity: authority?.owners[0]?.typeIdentity, requiredNumericFields: [0] }]);
    expect(authority?.owners.map(owner => owner.source)).toEqual(["live", "other", "absent", "empty"]);
    expect((await rustStdio!.evaluateInput(original)).errors).toEqual([]);

    const swapped = structuredClone(original);
    const [live, other] = swapped.elements.filter(element => element.type === "forGroup");
    if (!live?.iterationRecordProjection || !other?.iterationRecordProjection) throw new Error("missing live and peer owner");
    Object.assign(live, { iterationSourceValueId: other.iterationSourceValueId });
    Object.assign(live.iterationRecordProjection, {
      optionalMemberValueIds: other.iterationRecordProjection.optionalMemberValueIds
    });
    await expect(rustStdio!.evaluateInput(swapped)).rejects.toThrow(/lexical source or nominal schema/);

    for (const [ordinal, fieldIndex, name] of [[2, 77, "Absent"], [3, 1, "Empty"]] as const) {
      const forged = structuredClone(original);
      const loop = forged.elements.filter(element => element.type === "forGroup")[ordinal];
      const projection = loop?.iterationRecordProjection;
      const consumer = forged.elements.find(element => element.name === name);
      const expression = forged.scalarExpressionPayload?.numericBindings?.find(binding => binding.elementId === consumer?.id)?.typedExpression;
      if (!loop || !projection || expression?.kind !== "binary" || expression.left.kind !== "reference") {
        throw new Error("missing optional field projection for absence-only source");
      }
      const fieldPath = [{ recordStatementId: projection.typeIdentity, fieldIndex }];
      const bindingId = moduleRecordCollectionBinderFieldIdForPath([], `binding:iteration:${loop.id}`, fieldPath);
      Object.assign(projection.fields[0]!, { fieldIndex, fieldPath, bindingId });
      Object.assign(expression.left, { bindingId });
      await expect(rustStdio!.evaluateInput(forged), name).rejects.toThrow(/lexical source or nominal schema/);
    }

    const wrongBinder = structuredClone(original);
    const presentId = live.type==="forGroup"?live.recordIterationFrame?.memberValueIds[0]:undefined;
    const member = wrongBinder.bindingVersions?.collectionValues?.find(value => value.valueId === presentId);
    if (member?.kind !== "recordMap") throw new Error("missing canonical present Record constructor");
    Object.assign(member, { binderId: "unrelated-record-map-binder" });
    await expect(rustStdio!.evaluateInput(wrongBinder)).rejects.toThrow(/Record iteration frame.*compiled owner or members/);

    for (const defect of ["missing", "duplicate-owner", "unused-owner", "duplicate-field"] as const) {
      const forged = structuredClone(original);
      const proof = forged.bindingVersions?.optionalRecordIterationAuthority;
      if (!proof) throw new Error("missing compiler authority");
      if (defect === "missing") Reflect.deleteProperty(forged.bindingVersions!, "optionalRecordIterationAuthority");
      if (defect === "duplicate-owner") Object.assign(proof, { owners: [...proof.owners, proof.owners[0]] });
      if (defect === "unused-owner") Object.assign(proof, { owners: [
        ...proof.owners, { ...proof.owners[0], ownerId: "unused-loop-owner" }
      ] });
      if (defect === "duplicate-field") Object.assign(proof.schemas[0]!, { requiredNumericFields: [0, 0] });
      await expect(rustStdio!.evaluateInput(forged), defect).rejects.toThrow(/optional Record iteration|canonical optional Record projection/);
    }
  });

  it("#2511 rejects malformed transported optional members and a sibling field owner", async () => {
    const fixture = fixtureFromSource([
      "nui 1", "record Pair(x: number)", "record Other(x: number)",
      "const items: Pair?[] = [Pair(x: 7), none]",
      "const peers: Other?[] = [Other(x: 17), none]",
      "for item in items {", "  point Mark = coordinate(x: item?.x ?? 83, y: 0)", "}",
      "for item in peers {", "  point Peer = coordinate(x: item?.x ?? 31, y: 0)", "}"
    ].join("\n"), true);
    expect(fixture.compiled?.doc.diagnostics).toEqual([]);
    const original = buildRustEvaluationInput(fixture.elements, optionsFor(fixture));
    const cases = ["short-list", "swapped", "duplicate", "wrong-source", "foreign-singleton", "missing-singleton",
      "present-forged-as-none", "unknown-tag", "wrong-nominal-field", "wrong-slot-type", "sibling-binding", "non-direct-coalesce"] as const;
    for (const item of cases) {
      const wire = structuredClone(original);
      const [loop, sibling] = wire.elements.filter(element => element.type === "forGroup");
      const projection = loop?.iterationRecordProjection;
      const frame=loop?.type==="forGroup"?loop.recordIterationFrame:undefined;
      const siblingFrame=sibling?.type==="forGroup"?sibling.recordIterationFrame:undefined;
      const ids=[...(frame?.memberValueIds??[])];
      const foreign = sibling?.iterationRecordProjection;
      if (!loop || !projection || !foreign || !frame || !siblingFrame || ids.length !== 2) throw new Error("missing two real projected sources");
      if (item === "short-list") Object.assign(frame, { memberValueIds: ids.slice(0, 1) });
      if (item === "swapped") Object.assign(frame, { memberValueIds: [...ids].reverse() });
      if (item === "duplicate") Object.assign(frame, { memberValueIds: [ids[0], ids[0]] });
      if (item === "wrong-source") Object.assign(loop, { iterationSourceValueId: sibling.iterationSourceValueId });
      if (item === "foreign-singleton") Object.assign(frame, { memberValueIds: [siblingFrame.memberValueIds[0], ids[1]] });
      if (item === "missing-singleton") Object.assign(wire.bindingVersions!, {
        collectionValues: wire.bindingVersions?.collectionValues?.filter(value => value.valueId !== ids[1])
      });
      if (item === "present-forged-as-none") Object.assign(wire.bindingVersions!, {
        collectionValues: wire.bindingVersions?.collectionValues?.map(value =>
          value.valueId === ids[0] ? { kind: "none", valueId: value.valueId } : value
        )
      });
      if (item === "unknown-tag") Object.assign(projection, { optionalKind: "unknown" });
      if (item === "wrong-nominal-field") Object.assign(projection.fields[0]!, { recordStatementId: foreign.typeIdentity });
      if (item === "wrong-slot-type") Object.assign(projection.fields[0]!, { type: { kind: "optional", valueType: { kind: "boolean" } } });
      if (item === "sibling-binding" || item === "non-direct-coalesce") {
        const mark = wire.elements.find(element => element.name === "Mark");
        const expression = wire.scalarExpressionPayload?.numericBindings?.find(binding => binding.elementId === mark?.id)?.typedExpression;
        if (expression?.kind !== "binary" || expression.left.kind !== "reference") throw new Error("missing Mark expression");
        if (item === "sibling-binding") Object.assign(expression.left, { bindingId: foreign.fields[0]!.bindingId });
        else Object.assign(expression, {
          operator: "+", left: structuredClone(expression), right: expression.right
        });
      }
      await expect(rustStdio!.evaluateInput(wire), item).rejects.toThrow(
        item === "sibling-binding" || item === "non-direct-coalesce"
          ? /invalid type or inactive owner/ : /record iteration|Record iteration|canonical (?:optional )?Record projection|record reference member/i
      );
    }
  });

  it("#2145 distinguishes present false, empty text and one optional field from absent receivers", async () => {
    const fixture = fixtureFromSource([
      "nui 1",
      'record Config(amount: number, enabled: boolean, textValue: string, optionalAmount: number?)',
      'const a: Config = Config(amount: 0, enabled: false, textValue: "", optionalAmount: 4)',
      "const items: Config?[] = [a, none]",
      "const zero: number = items[0]?.amount ?? 9",
      "const disabled: boolean = items[0]?.enabled ?? true",
      'const emptyText: string = items[0]?.textValue ?? "fallback"',
      "const optionalAmount: number? = items[0]?.optionalAmount",
      "const missing: boolean = items[1]?.enabled ?? true"
    ].join("\n"));
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const options = optionsFor(fixture);
    for (const result of [
      evaluateElementsReferencePayload(fixture.elements, options),
      await rustStdio!.evaluate(fixture.elements, options)
    ]) {
      expect(result.errors).toEqual([]);
      for (const [name, kind, value] of [
        ["zero", "number", 0], ["disabled", "boolean", false], ["emptyText", "string", ""],
        ["optionalAmount", "number", 4], ["missing", "boolean", true]
      ] as const) {
        expect(scalarFor(fixture, result, name)).toMatchObject({ status: "ok", value: { kind, value } });
      }
      expect(scalarFor(fixture, result, "optionalAmount")).toMatchObject({
        type: { kind: "optional", valueType: { kind: "number" } }
      });
    }
  });

  it.each([
    ["negative", "[recordOne]", "-1", "evaluation-collection-index-invalid"],
    ["fractional", "[recordOne]", "0.5", "evaluation-collection-index-invalid"],
    ["out of range", "[recordOne]", "9", "evaluation-collection-index-invalid"],
    ["empty", "[]", "0", "evaluation-collection-index-invalid"],
    ["numeric failure", "[recordOne]", "1 / 0", "evaluation-divide-by-zero"]
  ] as const)("#2145 refuses %s index instead of reaching the fallback", async (_mode, array, index, issueCode) => {
    const fixture = fixtureFromSource([
      "nui 1", "record Config(amount: number)",
      "const recordOne: Config = Config(amount: 12)",
      `const items: Config?[] = ${array}`,
      `const i: number = ${index}`,
      "const result: number = items[i]?.amount ?? 99"
    ].join("\n"));
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const options = optionsFor(fixture);
    for (const result of [
      evaluateElementsReferencePayload(fixture.elements, options),
      await rustStdio!.evaluate(fixture.elements, options)
    ]) {
      expect(scalarFor(fixture, result, "result")).toMatchObject({ status: "error", issueCode });
    }
  });

  it.each(successfulCases)("$name", async (testCase) => {
    const fixture = fixtureFromSource(testCase.source);
    const compiled = fixture.compiled?.doc;
    if (!compiled) throw new Error(`${testCase.name}: expected a compiled fixture`);
    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error"), testCase.name).toEqual([]);
    expect(isRustEligibleFixture(fixture), testCase.name).toBe(true);

    const options = optionsFor(fixture);
    if ("expectedPoint" in testCase) {
      const wire = buildRustEvaluationInput(fixture.elements, options);
      const collections = wire.bindingVersions?.collectionValues ?? wire.scalarProgram?.collectionValues;
      const statementId = (name: string) => {
        const index = compiled.statements.findIndex(statement => statement.name === name);
        const id = compiled.statementMap.statementIdByStatementIndex?.get(index);
        if (!id) throw new Error(`missing authored ${name}`);
        return id;
      };
      const collection = statementId("alias");
      for (const [consumer, indexName] of [["first", "i"], ["other", "j"]] as const) {
        const line = testCase.source.split("\n").find(candidate => candidate.startsWith(`const ${consumer}:`))!;
        const indexStart = line.indexOf(`[${indexName}]`) + 1;
        const selector = `index:direct:${JSON.stringify([statementId(consumer), indexStart, indexStart + 1])}`;
        const selectedId = `record-value:${JSON.stringify([[collection, selector], collection])}`;
        const fieldId = `record-field-collection:${JSON.stringify([selectedId, statementId("Config"), 0])}`;
        const bindingId = compiled.bindingAnalysis?.catalog.bindings.find(binding => binding.name === indexName)?.id;
        expect(bindingId).toBeDefined();
        expect(collections).toContainEqual(expect.objectContaining({
          valueId: selectedId, kind: "if",
          condition: expect.objectContaining({
            left: expect.objectContaining({ kind: "collectionIndex", collectionLength: 3,
              index: expect.objectContaining({ kind: "reference", bindingId }) })
          })
        }));
        expect(collections).toContainEqual(expect.objectContaining({
          valueId: fieldId, kind: "recordField", sourceValueId: selectedId,
          field: expect.objectContaining({ recordStatementId: statementId("Config"), fieldIndex: 0 })
        }));
      }
    }
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = await rustStdio!.evaluate(fixture.elements, options);
    expect(normalizePersistentParityPayload(rustPayload), testCase.name).toEqual(
      normalizePersistentParityPayload(tsPayload)
    );

    for (const payload of [tsPayload, rustPayload]) {
      const result = evaluationPayloadToResult(payload);
      expect(result.errors, testCase.name).toEqual([]);
      if ("expectedPoint" in testCase) {
        expect(payload.computedGeometry).toContainEqual(expect.objectContaining({
          kind: "point", ...testCase.expectedPoint
        }));
      }
      expect(JSON.stringify(payload), testCase.name).not.toContain("evaluation-collection-index-unavailable");
      for (const [name, expected] of Object.entries(testCase.expectedValues)) {
        expect(scalarFor(fixture, payload, name), `${testCase.name}: ${name}`).toMatchObject({
          status: "ok",
          value: { kind: "number", value: expected }
        });
      }
    }
  }, 60_000);
  it("#3417 keeps genuine same-spelling namespace owners independent in both engines",async()=>{
    const fixture=fixtureFromSource(["nui 1","record Leaf(v:number)","record Box(next:Leaf)",
      "namespace Left {","const O:Box=Box(next:Leaf(v:7))","const Read:number=O.next.v",
      "const Again:number=O.next.v","point LeftValue=coordinate(x:Read,y:Again)","}",
      "namespace Right {","const O:Box=Box(next:Leaf(v:17))","const Read:number=O.next.v",
      "point RightValue=coordinate(x:Read,y:59)","}"].join("\n"),true,true);
    expect(fixture.compiled!.diagnostics).toEqual([]);
    const options=optionsFor(fixture),wire=buildRustEvaluationInput(fixture.elements,options);
    const ts=evaluateElementsReferencePayload(fixture.elements,options),native=await rustStdio!.evaluateInput(wire);
    expect(normalizeParityPayload(native)).toEqual(normalizeParityPayload(ts));
    for(const payload of [ts,native]){
      expect(payload.errors).toEqual([]);
      expect(payload.computedGeometry).toContainEqual(expect.objectContaining({kind:"point",name:"LeftValue",x:7,y:7}));
      expect(payload.computedGeometry).toContainEqual(expect.objectContaining({kind:"point",name:"RightValue",x:17,y:59}));
    }
  });

  it("#3417 preserves the ordinary receipt and all previously admitted acyclic consumer routes in both engines", async () => {
    const required=["record Leaf(v:number)","record Box(next:Leaf)","const O:Box=Box(next:Leaf(v:7))"];
    const optional=["record Leaf(v:number)","record Box(next:Leaf?)"];
    const directRead="const Read:number=O.next.v";
    const cases=[
      {name:"direct",lines:["record Leaf(v:number)","const O:Leaf=Leaf(v:7)","const Read:number=O.v"],safe:7},
      {name:"nested",lines:[...required,directRead],safe:7},
      {name:"guarded present",lines:[...optional,"const O:Box=Box(next:Leaf(v:7))","const Read:number=O.next?.v??99"],safe:7},
      {name:"guarded absent",lines:[...optional,"const O:Box=Box(next:none)","const Read:number=O.next?.v??99"],safe:99},
      {name:"constructor argument",lines:[...required,"const C:Leaf=Leaf(v:O.next.v)","const Read:number=C.v"],safe:7},
      {name:"Module scalar argument",lines:[...required,directRead,"module M(N:number){","point Inner=coordinate(x:N,y:8)","}","instance I=M(N:Read)"],safe:7,extra:"Inner"},
      {name:"Module direct argument",lines:[...required,directRead,"module M(N:number){","point Inner=coordinate(x:N,y:8)","}","instance I=M(N:O.next.v)"],safe:7,extra:"Inner"},
      {name:"geometry carry",lines:[...required,directRead,"const Seed:point=coordinate(x:1,y:2)","for i in range(min:0,max:0,step:1) carry prev:point=Seed {",
        "next prev=coordinate(x:Read,y:8)","}","point Out=from(source:prev)"],safe:7,extra:"Out"}
    ];
    for(const row of cases){
      const fixture=fixtureFromSource(["nui 1",...row.lines,"point Safe=coordinate(x:Read,y:59)"].join("\n"),true,true);
      expect(fixture.compiled!.diagnostics,row.name).toEqual([]);
      const options=optionsFor(fixture),wire=buildRustEvaluationInput(fixture.elements,options);
      const ts=evaluateElementsReferencePayload(fixture.elements,options),native=await rustStdio!.evaluateInput(wire);
      if(row.name==="geometry carry"){
        // On protected 7e448 the reference evaluator also publishes the
        // internal carry-next value, while native publishes authored Out/Safe.
        // Preserve this exact pre-existing difference; compare every other
        // payload field and do not silently drop other geometry occurrences.
        const carries=[...fixture.compiled!.doc.bindingVersions!.immutableForGroups!.values()]
          .flatMap(plan=>plan.geometryCarries??[]);
        expect(carries).toHaveLength(1);
        const internalId=`geometry-carry:${carries[0]!.bindingId}`;
        const nextId=`geometry-carry-next:${encodeURIComponent(carries[0]!.bindingId)}:root`;
        expect(ts.computedGeometry.filter(shape=>shape.elementId===internalId)).toEqual([
          expect.objectContaining({kind:"point",x:7,y:8})
        ]);
        expect(native.computedGeometry.some(shape=>shape.elementId===internalId)).toBe(false);
        expect(ts.computedGeometryValues?.filter(entry=>entry.occurrence.sourceStatementId===nextId)).toEqual([
          expect.objectContaining({value:{kind:"point",x:7,y:8}})
        ]);
        expect(native.computedGeometryValues?.some(entry=>entry.occurrence.sourceStatementId===nextId)).toBe(false);
        const authoredTS={...ts,computedGeometry:ts.computedGeometry.filter(shape=>shape.elementId!==internalId),
          computedGeometryValues:ts.computedGeometryValues?.filter(entry=>entry.occurrence.sourceStatementId!==nextId)};
        expect(normalizeParityPayload(native),row.name).toEqual(normalizeParityPayload(authoredTS));
      }else expect(normalizeParityPayload(native),row.name).toEqual(normalizeParityPayload(ts));
      for(const payload of [ts,native]){
        expect(payload.errors,row.name).toEqual([]);
        expect(payload.computedGeometry,row.name).toContainEqual(expect.objectContaining({kind:"point",name:"Safe",x:row.safe,y:59}));
        if(row.extra)expect(payload.computedGeometry,row.name).toContainEqual(expect.objectContaining({kind:"point",name:row.extra,x:7,y:8}));
      }
    }
  });

  type GuardProjectionExpectation = {
    sourceValueId: string;
    fieldPath: readonly {recordStatementId:string;fieldIndex:number}[];
  };

  const checkGuardProjectionWire = (
    fixture: ReturnType<typeof fixtureFromSource>,
    expected: readonly GuardProjectionExpectation[]
  ) => {
    const wire=buildRustEvaluationInput(fixture.elements,optionsFor(fixture));
    const expectedIds=expected.map(({sourceValueId,fieldPath})=>
      recordFieldCollectionValueIdFor(sourceValueId,fieldPath.at(-1)!,fieldPath));
    // The actual native program must contain exactly one producer of each
    // canonical guarded field, not merely a valid-looking consumer ID.
    const projections=wire.bindingVersions?.collectionValues?.filter(value=>value.kind==="recordField")??[];
    expect(projections.map(value=>value.valueId).sort()).toEqual([...expectedIds].sort());
    for(const [index,entry] of expected.entries()){
      const leaf=entry.fieldPath.at(-1)!;
      expect(projections.filter(value=>value.valueId===expectedIds[index])).toEqual([
        expect.objectContaining({kind:"recordField",sourceValueId:entry.sourceValueId,
          field:{...leaf,type:entry.fieldPath.length===1?{kind:"number"}:{kind:"optional",valueType:{kind:"number"}},
            ...(entry.fieldPath.length>1?{fieldPath:entry.fieldPath}:{})}})
      ]);
    }
    // Inspect serialized typed operands, not source spelling or runtime values.
    const targetIds=new Set<string>();
    const visit=(value:unknown):void=>{
      if(!value||typeof value!=="object")return;
      const node=value as Record<string,unknown>;
      if(node.kind==="optionalMember" && node.target && typeof node.target==="object"){
        const target=node.target as Record<string,unknown>;
        if(target.kind==="recordField"&&typeof target.collectionValueId==="string"){
          // A direct optional Record lifts the scalar read, not its leaf
          // schema; an optional intermediate already lifts the nested field.
          expect(node.type).toEqual({kind:"optional",valueType:{kind:"number"}});
          const index=expectedIds.indexOf(target.collectionValueId);
          expect(index).toBeGreaterThanOrEqual(0);
          const path=expected[index]!.fieldPath;
          expect(target.field).toEqual({...path.at(-1)!,type:path.length===1?{kind:"number"}:{kind:"optional",valueType:{kind:"number"}},
            ...(path.length>1?{fieldPath:path}:{})});
          targetIds.add(target.collectionValueId);
        }
      }
      for(const child of Object.values(node))visit(child);
    };
    visit(wire);
    expect([...targetIds].sort()).toEqual([...expectedIds].sort());
    return wire;
  };

  const guardLeaves = (fixture:ReturnType<typeof fixtureFromSource>,single:boolean) => {
    const analysis=fixture.compiled!.doc.sourceLexicalNamespace!.recordSemanticAnalysis!;
    const leaf=[...analysis.definitionsByStatementId.values()].find(row=>row.name==="Leaf")!.fields[0]!.identity;
    const outer=[...analysis.definitionsByStatementId.values()].find(row=>row.name==="Box")?.fields[0]?.identity;
    return {analysis,fieldPath:single?[leaf]:[outer!,leaf]};
  };

  const guardConsumer=(mode:"module"|"carry",expr:string)=>mode==="module"
    ? ["instance I=M(N:"+expr+")"]
    : ["const Seed:point=coordinate(x:1,y:2)","for i in range(min:0,max:0,step:1) carry prev:point=Seed {",
        "next prev=coordinate(x:"+expr+",y:8)","}","point Out=from(source:prev)"];
  const guardModule=["module M(N:number){","point Inner=coordinate(x:N,y:8)","}"];
  const guardMatrix=[false,true].flatMap(single=>[false,true].flatMap(present=>[false,true].flatMap(alias=>
    (["module","carry"] as const).flatMap(mode=>[false,true].map(witness=>({single,present,alias,mode,witness}))))));

  it.each(guardMatrix)("#3426 guarded supplied parameter/carry next $mode single=$single present=$present alias=$alias ordinary=$witness",async(row)=>{
    const type=row.single?"Leaf?":"Box";
    const value=row.single
      ? row.present?"Leaf(v:7)":"none"
      : "Box(next:"+(row.present?"Leaf(v:7)":"none")+")";
    const expr=(row.alias?"A":"O")+(row.single?"?.v":".next?.v")+"??99";
    const fixture=fixtureFromSource(["nui 1","record Leaf(v:number)",...(row.single?[]:["record Box(next:Leaf?)"]),
      "const O:"+type+"="+value,"const A:"+type+"=O",...guardModule,
      ...(row.witness?["const Read:number="+expr,"point Witness=coordinate(x:Read,y:0)"]:[]),
      ...guardConsumer(row.mode,expr)].join("\n"),true,true);
    expect(fixture.compiled!.diagnostics).toEqual([]);
    const {analysis,fieldPath}=guardLeaves(fixture,row.single);
    const owner=[...analysis.valuesByStatementId.values()].find(v=>v.name===(row.alias?"A":"O"))!;
    const wire=checkGuardProjectionWire(fixture,[{sourceValueId:recordValueCollectionIdFor([],owner.statementId),fieldPath}]);
    const options=optionsFor(fixture),ts=evaluateElementsReferencePayload(fixture.elements,options),native=await rustStdio!.evaluateInput(wire);
    const expected=row.present?7:99;
    for(const payload of [ts,native]){
      expect(payload.errors).toEqual([]);
      expect(payload.computedGeometry.filter(g=>g.name===(row.mode==="module"?"Inner":"Out"))).toEqual([
        expect.objectContaining({kind:"point",x:expected,y:8})
      ]);
      if(row.witness)expect(payload.computedGeometry.filter(g=>g.name==="Witness")).toEqual([
        expect.objectContaining({kind:"point",x:expected,y:0})
      ]);
    }
    // The already documented TS-internal geometry carry occurrence is not
    // an authored output. In the module lane the full payload agrees.
    if(row.mode==="module")expect(normalizePersistentParityPayload(native)).toEqual(normalizePersistentParityPayload(ts));
    else{
      const carries=[...fixture.compiled!.doc.bindingVersions!.immutableForGroups!.values()].flatMap(plan=>plan.geometryCarries??[]);
      expect(carries).toHaveLength(1);
      const internalId=`geometry-carry:${carries[0]!.bindingId}`;
      const nextId=`geometry-carry-next:${encodeURIComponent(carries[0]!.bindingId)}:root`;
      expect(ts.computedGeometry.filter(g=>g.elementId===internalId)).toEqual([expect.objectContaining({kind:"point",x:expected,y:8})]);
      expect(native.computedGeometry.some(g=>g.elementId===internalId)).toBe(false);
      expect(ts.computedGeometryValues?.filter(g=>g.occurrence.sourceStatementId===nextId)).toEqual([
        expect.objectContaining({value:{kind:"point",x:expected,y:8}})
      ]);
      expect(native.computedGeometryValues?.some(g=>g.occurrence.sourceStatementId===nextId)).toBe(false);
      expect(normalizePersistentParityPayload(native)).toEqual(normalizePersistentParityPayload({...ts,
        computedGeometry:ts.computedGeometry.filter(g=>g.elementId!==internalId),
        computedGeometryValues:ts.computedGeometryValues?.filter(g=>g.occurrence.sourceStatementId!==nextId)}));
    }
  });

  it.each((["module","carry"] as const).flatMap(mode=>(["namespace","example"] as const).map(scope=>({mode,scope}))))("#3426 $scope $mode uses the actual distinct source owner without a witness read",async({mode,scope})=>{
    const local=(v:number)=>["const O:Box=Box(next:Leaf(v:"+v+"))",...guardConsumer(mode,"O.next?.v??99")];
    const lines=scope==="namespace"?["namespace Left {",...local(7),"}","namespace Right {",...local(17),"}"]:
      ["example {",...local(7),"}"];
    const fixture=fixtureFromSource(["nui 1","record Leaf(v:number)","record Box(next:Leaf?)",...guardModule,...lines].join("\n"),true,true);
    expect(fixture.compiled!.diagnostics).toEqual([]);
    const {analysis,fieldPath}=guardLeaves(fixture,false);
    const owners=[...analysis.valuesByStatementId.values()].filter(value=>value.name==="O");
    expect(owners).toHaveLength(scope==="namespace"?2:1);
    const wire=checkGuardProjectionWire(fixture,owners.map(owner=>({fieldPath,sourceValueId:recordValueCollectionIdFor([],owner.statementId)})));
    const options=optionsFor(fixture);
    for(const payload of [evaluateElementsReferencePayload(fixture.elements,options),await rustStdio!.evaluateInput(wire)]){
      expect(payload.errors).toEqual([]);
      expect(payload.computedGeometry.filter(g=>g.name===(mode==="module"?"Inner":"Out")).map(g=>g.kind==="point"?[g.x,g.y]:null))
        .toEqual(scope==="namespace"?[[7,8],[17,8]]:[[7,8]]);
    }
  });

  it("#3426 nested supplied scalar arguments retain the caller occurrence and deduplicate each projection",async()=>{
    const fixture=fixtureFromSource(["nui 1","record Leaf(v:number)","record Box(next:Leaf?)",...guardModule,
      "module Outer(V:number){","const O:Box=Box(next:Leaf(v:V))",
      "instance First=M(N:O.next?.v??99)","instance Again=M(N:O.next?.v??99)","}",
      "instance A=Outer(V:7)","instance B=Outer(V:17)"].join("\n"),true,true);
    expect(fixture.compiled!.diagnostics).toEqual([]);
    const doc=fixture.compiled!.doc,{analysis,fieldPath}=guardLeaves(fixture,false);
    const owner=[...analysis.valuesByStatementId.values()].find(value=>value.name==="O")!;
    const callers=(doc.moduleSemanticAnalysis??doc.sourceSemanticAnalysis)!.instances.filter(instance=>
      instance.callerModuleDefinitionStatementId===null&&(instance.name==="A"||instance.name==="B"));
    expect(callers).toHaveLength(2);
    const wire=checkGuardProjectionWire(fixture,callers.map(caller=>({fieldPath,sourceValueId:recordValueCollectionIdFor([caller.statementId],owner.statementId)})));
    const options=optionsFor(fixture),ts=evaluateElementsReferencePayload(fixture.elements,options),native=await rustStdio!.evaluateInput(wire);
    for(const payload of [ts,native]){
      expect(payload.errors).toEqual([]);
      expect(payload.computedGeometry.filter(g=>g.name==="Inner").map(g=>g.kind==="point"?[g.x,g.y]:null))
        .toEqual([[7,8],[7,8],[17,8],[17,8]]);
    }
    expect(normalizePersistentParityPayload(native)).toEqual(normalizePersistentParityPayload(ts));
  });

  it.each((["module","carry"] as const).flatMap(mode=>[
    {mode,expr:"O.next?.missing??99",codes:["module-record-field-unknown"]},
    {mode,expr:"O?.next?.v??99",codes:["module-optional-member-non-optional-receiver","module-scalar-type-mismatch"]},
    {mode,expr:"O.next.v??99",codes:["module-record-field-unknown"]}
  ]))("#3426 preserves the $mode negative $expr",({mode,expr,codes})=>{
    const current=compileFreshCanonicalText(["nui 1","record Leaf(v:number)","record Box(next:Leaf?)",
      "const O:Box=Box(next:Leaf(v:7))",...guardModule,...guardConsumer(mode,expr)].join("\n"),true,true).currentCompiled;
    expect(current.document).toBeNull();
    expect(current.diagnostics.map(d=>d.code)).toEqual(codes);
  });

  it.each([false, true])("#2170 proves actual default/computed slots without treating an alias as a producer (ordered=%s)", async ordered => {
    const lines = ["nui 1", ...(ordered ? [
      "for i in range(min: 0, max: 0, step: 1) carry total: number = 0 {", "  next total = total + 1", "}"
    ] : []), "record Config(amount: number = 12) {", "  const doubled: number = self.amount * 2", "}",
    "const first: Config = Config()", "const copied: Config = first",
    "const same: Config = Config()", "const overridden: Config = Config(amount: 15)"];
    const fixture = fixtureFromSource(lines.join("\n"), true), compiled = fixture.compiled!, doc = compiled.doc;
    expect(compiled.diagnostics).toEqual([]);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const options = optionsFor(fixture), wire = buildRustEvaluationInput(fixture.elements, options);
    expect(Boolean(wire.bindingVersions)).toBe(ordered);
    expect(wire).not.toHaveProperty("inspectionSelector");
    const ownerFor = (name: string) => {
      const i = doc.statements.findIndex(statement => statement.name === name);
      const id = doc.statementMap?.statementIdByStatementIndex?.get(i);
      if (!id) throw new Error("missing exact statement owner for " + name);
      return { id, index: i };
    };
    const def = ownerFor("Config").id;
    const bindings = doc.bindingAnalysis!.catalog.bindingsById;
    const amount = { recordStatementId: def, fieldIndex: 0 }, doubled = { recordStatementId: def, fieldIndex: 1 };
    const known = [["first", 12], ["same", 12], ["overridden", 15]] as const;
    const ids = known.flatMap(([name, value]) => [amount, doubled].map((field, index) => ({
      owner: ownerFor(name), field, value: index ? value * 2 : value
    }))).map(slot => ({
      ...slot, id: recordScalarBindingIdForPath(slot.owner.id, [slot.field])
    }));
    expect(new Set(ids.map(slot => slot.id)).size).toBe(6);
    const source=lines.join("\n"), sourceMap=doc.spans.sourceMap;
    const definitions=doc.sourceLexicalNamespace!.recordSemanticAnalysis!.definitionsByStatementId;
    const definition=definitions.get(def)!;
    const templates=doc.recordDefinitionScalarTemplates!;
    const runtimeRecords=(doc.moduleSemanticAnalysis??doc.sourceSemanticAnalysis)!.rootRecordValuesByStatementId;
    const defaultKey=recordDefaultKeyFor(def,0);
    const computedKey=recordScalarBindingIdForPath(recordComputedReceiverKeyFor(def),[doubled]);
    expect(bindings.has(defaultKey)).toBe(false);
    expect(bindings.has(computedKey)).toBe(false);
    const orderByOwner = new Map<string, number[]>();
    for (const slot of ids) {
      const binding = bindings.get(slot.id);
      expect(binding).toMatchObject({ statementIndex: slot.owner.index, resolutionMode: "preResolvedOnly",effectiveScopeId:"root" });
      const runtime=runtimeRecords.get(slot.owner.id)!;
      if(runtime.valueExpression?.kind!=="constructor")throw Error("missing actual nominal constructor");
      expect(runtime.valueExpression.constructor.targetTypeIdentity).toBe(def);
      const argument=runtime.valueExpression.constructor.fields.find(field=>field.field.fieldIndex===0)!;
      const amountId=recordScalarBindingIdForPath(slot.owner.id,[amount]);
      const isAmount=slot.field.fieldIndex===0;
      const isOverride=slot.owner.id===ownerFor("overridden").id;
      const template=templates.get(isAmount?defaultKey:computedKey)!.initializer!;
      const sourceLine=isAmount?(isOverride?lines.findIndex(line=>line.includes("const overridden"))+1:lines.findIndex(line=>line.startsWith("record Config"))+1)
        :lines.findIndex(line=>line.includes("const doubled"))+1;
      const logical=sourceMap.statements.find(item=>item.range.startLine===sourceLine)!;
      const expectedSpan=isAmount?argument.valueSpan:definition.computedFields![0]!.source.payloadSpans.initializer;
      if(isAmount){
        if(isOverride)expect(argument.defaultOrigin).toBeUndefined();
        else expect(argument.defaultOrigin).toEqual({recordStatementId:def,fieldIndex:0,statementIndex:definition.statementIndex});
      }
      const expectedText=isAmount?(isOverride?"15":"12"):"self.amount * 2";
      const physical=physicalSpanForLogicalRange(sourceMap,logical,expectedSpan)!.segments;
      expect(physical.map(segment=>source.slice(segment.from,segment.to))).toEqual([expectedText]);
      if(!isAmount||!isOverride)expect(expectedSpan).toEqual(template.span);
      const checkInitializer=(expression:typeof template|undefined)=>{
        expect(expression?.span).toEqual(expectedSpan);
        expect(physicalSpanForLogicalRange(sourceMap,logical,expression!.span)?.segments).toEqual(physical);
        if(isAmount)expect(expression).toMatchObject({kind:"numberLiteral",value:slot.value});
        else expect(expression).toMatchObject({kind:"binary",operator:"*",left:{bindingId:amountId,name:"self.amount"},right:{kind:"numberLiteral",value:2}});
      };
      if (ordered) {
        const versionId = binding!.declarationVersionId!;
        expect(doc.bindingVersions?.versionIdsByBindingId.get(slot.id)).toEqual([versionId]);
        const producer = doc.bindingVersions?.versionsById.get(versionId);
        expect(producer).toMatchObject({
          id: versionId, kind: "declare", bindingId: slot.id, control: { kind: "linear", ownerChain: [] }
        });
        expect(wire.bindingVersions!.versions.find(version => version.bindingId === slot.id)).toMatchObject({
          versionId, sourceOrder: producer!.sourceOrder
        });
        checkInitializer(producer!.initializer);
        checkInitializer(wire.bindingVersions!.versions.find(version=>version.bindingId===slot.id)?.initializer);
        orderByOwner.set(slot.owner.id, [...orderByOwner.get(slot.owner.id) ?? [], producer!.sourceOrder]);
      } else {
        const producer = doc.scalarProgram!.statements.find(statement => statement.bindingId === slot.id);
        expect(producer).toMatchObject({ bindingId: slot.id });
        expect(wire.scalarProgram?.statements.find(statement => statement.bindingId === slot.id)).toMatchObject({
          sourceOrder: producer!.sourceOrder
        });
        checkInitializer(producer!.declaration.initializer);
        checkInitializer(wire.scalarProgram?.statements.find(statement=>statement.bindingId===slot.id)?.declaration.initializer);
        orderByOwner.set(slot.owner.id, [...orderByOwner.get(slot.owner.id) ?? [], producer!.sourceOrder]);
      }
    }
    const [firstOrder, sameOrder, overrideOrder] = [...orderByOwner.values()] as [number[], number[], number[]];
    expect(Math.max(...firstOrder)).toBeLessThan(Math.min(...sameOrder));
    expect(Math.max(...sameOrder)).toBeLessThan(Math.min(...overrideOrder));
    for (const payload of [evaluateElementsReferencePayload(fixture.elements, options), await rustStdio!.evaluateInput(wire)]) {
      const evaluated = evaluationPayloadToResult(payload);
      expect(evaluated.errors).toEqual([]);
      for (const slot of ids) {
        expect(evaluated.computedScalarBindings?.get(slot.id)).toMatchObject({
          status: "ok", value: { kind: "number", value: slot.value }
        });
        if (ordered) {
          const versionId = bindings.get(slot.id)!.declarationVersionId!;
          expect(evaluated.computedScalarBindingVersions?.get(versionId)).toMatchObject({
            versionId, bindingId: slot.id, status: "executed",
            evaluation: { status: "ok", value: { kind: "number", value: slot.value } }
          });
        }
      }
      for (const field of [amount, doubled]) {
        const aliasId = recordScalarBindingIdForPath(ownerFor("copied").id, [field]);
        expect(bindings.has(aliasId)).toBe(false);
        expect(evaluated.computedScalarBindings?.has(aliasId)).toBe(false);
      }
    }
  });

  it("#2170 keeps collection and carry candidate headers distinct from observed record slots", async () => {
    const source = [
      "nui 1", "record Config(amount: number = 12)",
      "record Wrapper(inner: Config)", "record Other(amount: number)",
      "const first: Config = Config()", "const wrap: Wrapper = Wrapper(inner: first)",
      "const fresh: Wrapper = Wrapper(inner: Config())",
      "const rows: Config[] = [first, Config()]",
      "const forwardRows: Config[] = rows",
      "const rowsOfWrap: Wrapper[] = [wrap, fresh]",
      "const mapped: Config[] = for row in rows { Config(amount: row.amount + 3) }",
      "const maybeRows: Config[]? = rows", "const absentRows: Config[]? = none", "const absentRecord: Config? = none",
      "const nums: number[] = [0, 1]",
      "const others: Other[] = [Other(amount: 33)]",
      "for i in nums carry cfg: Config = first carry total: number = 0 {",
      "  next cfg = cfg",
      "  next total = total + 1",
      "}",
      "const viaNested: number = wrap.inner.amount", "const viaFresh: number = fresh.inner.amount",
      "const viaWrappedIndex: number = rowsOfWrap[1 - 1].inner.amount",
      "const viaInlineIndex: number = forwardRows[1 - 1].amount", "const viaNewInline: number = forwardRows[1].amount",
      "const viaMap: number = mapped[0].amount", "const viaMapSecond: number = mapped[1].amount",
      "const viaLength: number = maybeRows?.length ?? 17",
      "const viaCarry: number = cfg.amount",
      "const unrelated: number = others[0].amount + nums.length + total"
    ].join("\n");
    const fixture = fixtureFromSource(source, true), compiled = fixture.compiled!, doc = compiled.doc;
    expect(compiled.diagnostics).toEqual([]);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const ownerFor = (name: string) => {
      const index = doc.statements.findIndex(statement => statement.name === name);
      return doc.statementMap!.statementIdByStatementIndex!.get(index)!;
    };
    const nominal = ownerFor("Config");
    const namespace = doc.sourceLexicalNamespace!;
    const generic = namespace.geometryArraySemanticAnalysis!.genericValuesByStatementId;
    for (const [name, identity] of [
      ["rows", nominal], ["forwardRows", nominal], ["mapped", nominal],
      ["rowsOfWrap", ownerFor("Wrapper")], ["maybeRows", nominal], ["absentRows", nominal], ["others", ownerFor("Other")]
    ] as const) {
      expect(generic.get(ownerFor(name))).toMatchObject({ valueType: {
        kind: "array", elementType: { kind: "record", identity }
      } });
    }
    expect(generic.get(ownerFor("maybeRows"))?.declaredValueType).toMatchObject({
      kind: "optional", valueType: { kind: "array", elementType: { kind: "record", identity: nominal } }
    });
    expect(generic.get(ownerFor("nums"))?.valueType).toMatchObject({ kind: "array", elementType: { kind: "number" } });
    for (const [name, kind] of [["rows", "literal"], ["forwardRows", "alias"], ["mapped", "map"]] as const) {
      expect(generic.get(ownerFor(name))?.value?.kind).toBe(kind);
    }

    const index = doc.statements.findIndex(statement => statement.kind === "element" && statement.type === "forGroup");
    const loop = doc.statements[index];
    const loopId = doc.statementMap!.statementIdByStatementIndex!.get(index)!;
    const slot = namespace.scopeIndex.forGroupIterationSlots.get(`for:${loopId}`);
    expect(slot).toMatchObject({ name: "i", statementIndex: index, scopeId: `for:${loopId}` });
    expect(loop).toMatchObject({ forCarries: [
      { name: "cfg", valueType: { kind: "record", name: "Config" } },
      { name: "total", valueType: { kind: "number" } }
    ] });

    const options = optionsFor(fixture), wire = buildRustEvaluationInput(fixture.elements, options);
    expect(wire.bindingVersions?.immutableForGroups).toHaveLength(1);
    expect(wire).not.toHaveProperty("inspectionSelector");
    const directBindingId = recordScalarBindingIdForPath(ownerFor("first"), [{ recordStatementId: nominal, fieldIndex: 0 }]);
    const field={recordStatementId:nominal,fieldIndex:0};
    const nestedPath=[{recordStatementId:ownerFor("Wrapper"),fieldIndex:0},field];
    const wrapSlot=recordScalarBindingIdForPath(ownerFor("wrap"),nestedPath);
    const freshSlot=recordScalarBindingIdForPath(ownerFor("fresh"),nestedPath);
    const records=(doc.moduleSemanticAnalysis??doc.sourceSemanticAnalysis)!.rootRecordValuesByStatementId;
    expect(records.get(ownerFor("wrap"))?.valueExpression).toMatchObject({kind:"constructor",constructor:{fields:[
      {valueExpression:{kind:"record",expression:{kind:"reference",reference:{target:{statementId:ownerFor("first"),typeIdentity:nominal}}}}}
    ]}});
    expect(records.get(ownerFor("fresh"))?.valueExpression).toMatchObject({kind:"constructor",constructor:{fields:[
      {valueExpression:{kind:"record",expression:{kind:"constructor",constructor:{targetTypeIdentity:nominal,fields:[
        {field,defaultOrigin:{recordStatementId:nominal,fieldIndex:0}}
      ]}}}}
    ]}});
    const inline=[...records.values()].find(row=>row.value.name==="rows[1]")!;
    expect(inline.value.typeIdentity).toBe(nominal);
    expect(inline.valueExpression).toMatchObject({kind:"constructor",constructor:{targetTypeIdentity:nominal}});
    const inlineSlot=recordScalarBindingIdForPath(inline.value.statementId,[field]);
    expect(new Set([directBindingId,wrapSlot,freshSlot,inlineSlot]).size).toBe(4);
    const collections=wire.bindingVersions!.collectionValues??[];
    const collection=(valueId:string)=>collections.find(node=>node.valueId===valueId);
    const nestedMember=(bindingId:string)=>({kind:"record",typeIdentity:ownerFor("Wrapper"),fields:[{...field,fieldPath:nestedPath,type:{kind:"number"},bindingId}]});
    expect(collection(recordValueCollectionIdFor([],ownerFor("wrap")))).toMatchObject({kind:"literal",members:[nestedMember(wrapSlot)]});
    expect(collection(recordValueCollectionIdFor([],ownerFor("fresh")))).toMatchObject({kind:"literal",members:[nestedMember(freshSlot)]});
    expect(collection(ownerFor("rows"))).toMatchObject({kind:"literal",members:[
      {kind:"record",typeIdentity:nominal,fields:[{...field,bindingId:directBindingId}]},
      {kind:"record",typeIdentity:nominal,fields:[{...field,bindingId:inlineSlot}]}
    ]});
    expect(collection(ownerFor("forwardRows"))).toMatchObject({kind:"alias",targetValueId:ownerFor("rows")});
    expect(collection(ownerFor("rowsOfWrap"))).toMatchObject({kind:"literal",members:[nestedMember(wrapSlot),nestedMember(freshSlot)]});
    expect(collection(ownerFor("maybeRows"))).toMatchObject({kind:"alias",targetValueId:ownerFor("rows")});
    expect(generic.get(ownerFor("absentRows"))?.value?.kind).toBe("none");
    expect(collection(ownerFor("absentRows"))).toMatchObject({kind:"none"});
    expect(records.get(ownerFor("absentRecord"))).toMatchObject({value:{typeIdentity:nominal,constructor:null},valueExpression:{kind:"none"}});
    expect(collection(recordValueCollectionIdFor([],ownerFor("absentRecord")))).toMatchObject({kind:"none"});
    const mapped=collection(ownerFor("mapped"));
    if(mapped?.kind!=="recordMap")throw Error("missing actual mapped producer");
    expect(mapped).toMatchObject({sourceValueId:ownerFor("rows"),sourceTypeIdentity:nominal,resultTypeIdentity:nominal});
    const mappedField=mapped.binderFields.find(f=>f.recordStatementId===nominal&&f.fieldIndex===0)!;
    expect(mapped.fields).toContainEqual(expect.objectContaining({...field,body:expect.objectContaining({kind:"binary",operator:"+",left:expect.objectContaining({bindingId:mappedField.bindingId}),right:expect.objectContaining({value:3})})}));
    const carryPlan=wire.bindingVersions!.immutableForGroups![0]!.carries.find(c=>c.initializer.kind==="reference"&&c.initializer.bindingId===directBindingId)!;
    expect(carryPlan.nextExpression).toMatchObject({kind:"reference",bindingId:carryPlan.bindingId});
    const versions=wire.bindingVersions!.versions;
    expect(versions.find(v=>v.bindingId===wrapSlot)?.initializer).toMatchObject({kind:"reference",bindingId:directBindingId});
    for(const actual of [directBindingId,freshSlot,inlineSlot])expect(versions.find(v=>v.bindingId===actual)?.initializer).toMatchObject({kind:"numberLiteral",value:12});
    // The mapped carrier's actual field body is distinct from ordinary scalar
    // slot history. An individual mapped execution has no ordinary version.
    expect(versions.some(v=>v.bindingId===mappedField.bindingId)).toBe(false);
    const known = [
      ["viaNested", 12], ["viaFresh",12], ["viaWrappedIndex", 12], ["viaInlineIndex", 12], ["viaNewInline",12],
      ["viaMap", 15], ["viaMapSecond",15], ["viaLength", 2], ["viaCarry", 12], ["unrelated", 37]
    ] as const;
    const catalog = doc.bindingAnalysis!.catalog;
    for (const payload of [evaluateElementsReferencePayload(fixture.elements, options), await rustStdio!.evaluateInput(wire)]) {
      const result = evaluationPayloadToResult(payload);
      expect(result.errors).toEqual([]);
      for(const bindingId of [directBindingId,wrapSlot,freshSlot,inlineSlot]){
        const version=versions.find(v=>v.bindingId===bindingId)!;
        expect(result.computedScalarBindings?.get(bindingId)).toMatchObject({status:"ok",value:{kind:"number",value:12}});
        expect(result.computedScalarBindingVersions?.get(version.versionId)).toMatchObject({bindingId,status:"executed",evaluation:{status:"ok",value:{kind:"number",value:12}}});
      }
      expect(result.computedScalarBindings?.get(carryPlan.bindingId)).toMatchObject({status:"ok",value:{kind:"number",value:12}});
      for (const [name, n] of known) {
        const statementIndex = doc.statements.findIndex(statement => statement.name === name);
        const binding = catalog.bindings.find(entry => entry.statementIndex === statementIndex && entry.name === name)!;
        expect(binding, name).toMatchObject({ kind: "typed", statementIndex });
        expect(result.computedScalarBindings?.get(binding.id), name).toMatchObject({
          status: "ok", value: { kind: "number", value: n }
        });
        const versionIds = doc.bindingVersions!.versionIdsByBindingId.get(binding.id);
        expect(versionIds, name).toHaveLength(1);
        expect(result.computedScalarBindingVersions?.get(versionIds![0]!), name).toMatchObject({
          bindingId: binding.id, status: "executed", evaluation: { status: "ok", value: { kind: "number", value: n } }
        });
      }
    }
  });

  it.each([
    [true, 15, 12, 101], [false, 15, 15, 202], [false, 12, 12, 202]
  ] as const)("#2170 retains both authored branch candidates (condition=%s, else=%s)", async (condition, otherAmount, expectedAmount, expectedMarker) => {
    const lines = [
      "nui 1", "record Config(amount: number = 12, marker: number)",
      "for i in range(min: 0, max: 0, step: 1) carry total: number = 0 {", "  next total = total + 1", "}",
      `const chosen: Config = if (${condition}) { Config(marker: 101) } else { Config(amount: ${otherAmount}, marker: 202) }`,
      "const actual: number = chosen.amount", "const branchMarker: number = chosen.marker"
    ];
    const source = lines.join("\n");
    const fixture = fixtureFromSource(source, true), compiled = fixture.compiled!, doc = compiled.doc;
    expect(compiled.diagnostics).toEqual([]);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const id = (name: string) => doc.statementMap!.statementIdByStatementIndex!.get(
      doc.statements.findIndex(statement => statement.name === name)
    )!;
    const runtime = (doc.moduleSemanticAnalysis ?? doc.sourceSemanticAnalysis)!.rootRecordValuesByStatementId.get(id("chosen"));
    expect(runtime?.value.typeIdentity).toBe(id("Config"));
    expect(runtime?.value.constructor).toBeNull();
    const branches = runtime?.valueExpression;
    expect(branches?.kind).toBe("if");
    if (branches?.kind !== "if") throw new Error("missing authored branch candidates");
    const sourceMap = doc.spans.sourceMap;
    const logical = sourceMap.statements.find(statement => statement.range.startLine === 6)!;
    const leaves = [branches.thenBranch, branches.elseBranch];
    expect(leaves.map(branch => {
      if (branch?.kind !== "constructor") throw new Error("missing nominal constructor branch");
      const segments = physicalSpanForLogicalRange(sourceMap, logical, branch.span)!.segments;
      expect(segments).toHaveLength(1);
      return source.slice(segments[0]!.from, segments[0]!.to);
    })).toEqual(["Config(marker: 101)", `Config(amount: ${otherAmount}, marker: 202)`]);
    expect(leaves[0]?.span.end).toBeLessThan(leaves[1]!.span.start);
    const options = optionsFor(fixture), wire = buildRustEvaluationInput(fixture.elements, options);
    expect(wire.bindingVersions?.immutableForGroups).toHaveLength(1);
    expect(wire).not.toHaveProperty("inspectionSelector");
    const nominal=id("Config"), chosenId=recordValueCollectionIdFor([],id("chosen"));
    const collection=(valueId:string)=>wire.bindingVersions!.collectionValues?.find(row=>row.valueId===valueId);
    const chosen=collection(chosenId);
    if(chosen?.kind!=="if")throw Error("missing actual conditional Record carrier");
    expect(chosen.condition).toMatchObject({kind:"booleanLiteral",value:condition});
    expect(chosen.thenValueId).not.toBe(chosen.elseValueId);
    const branchIds=[chosen.thenValueId,chosen.elseValueId];
    for(const [index,branchId] of branchIds.entries()){
      const producer=collection(branchId);
      if(producer?.kind!=="recordMap")throw Error("missing branch Record producer");
      expect(producer).toMatchObject({sourceTypeIdentity:nominal,resultTypeIdentity:nominal,binderFields:[]});
      expect(collection(producer.sourceValueId)).toMatchObject({kind:"literal",members:[{kind:"record",typeIdentity:nominal,fields:[]}]});
      const authored=leaves[index]!;
      if(authored.kind!=="constructor")throw Error("missing branch constructor");
      expect(authored.constructor.targetTypeIdentity).toBe(nominal);
      const expected=[index===0?12:otherAmount,index===0?101:202];
      for(const [fieldIndex,value] of expected.entries()){
        const actual=producer.fields.find(field=>field.recordStatementId===nominal&&field.fieldIndex===fieldIndex)!;
        const argument=authored.constructor.fields.find(field=>field.field.fieldIndex===fieldIndex)!;
        expect(actual.body).toMatchObject({kind:"numberLiteral",value,span:argument.valueSpan});
        const owner=argument.defaultOrigin?sourceMap.statements.find(stmt=>stmt.range.startLine===2)!:logical;
        expect(physicalSpanForLogicalRange(sourceMap,owner,actual.body.span)?.segments.map(segment=>source.slice(segment.from,segment.to)))
          .toEqual([String(value)]);
        if(argument.defaultOrigin)expect(argument.defaultOrigin).toMatchObject({recordStatementId:nominal,fieldIndex});
      }
    }
    const versions=wire.bindingVersions!.versions;
    const selectedSlots=[0,1].map(fieldIndex=>({
      bindingId:recordScalarBindingIdForPath(id("chosen"),[{recordStatementId:nominal,fieldIndex}]),
      then:fieldIndex===0?12:101,else:fieldIndex===0?otherAmount:202
    }));
    for(const slot of selectedSlots){
      const actual=versions.find(version=>version.bindingId===slot.bindingId)!;
      expect(actual.initializer).toMatchObject({kind:"valueIf",condition:{kind:"booleanLiteral",value:condition},
        thenBranch:{kind:"numberLiteral",value:slot.then},elseBranch:{kind:"numberLiteral",value:slot.else}});
      if(actual.initializer?.kind!=="valueIf")throw Error("missing actual selected scalar initializer");
      const fieldIndex=slot===selectedSlots[0]?0:1;
      const projectedBranches=branchIds.map(branchId=>{
        const producer=collection(branchId);
        if(producer?.kind!=="recordMap")throw Error("missing branch producer");
        return producer.fields.find(field=>field.recordStatementId===nominal&&field.fieldIndex===fieldIndex)!.body;
      });
      expect(actual.initializer.elseBranch?.span).toEqual(projectedBranches[1]!.span);
      if(fieldIndex===1)expect(actual.initializer.thenBranch?.span).toEqual(projectedBranches[0]!.span);
      else {
        // The default's Record-map body retains the definition span; the
        // merged valueIf has a distinct lowered span. No physical definition
        // token -> selected version join is proved for this branch by spans.
        expect(actual.initializer.thenBranch?.span).not.toEqual(projectedBranches[0]!.span);
      }
      // Branch members exist independently in collection carriers, but are
      // not separate ordinary scalar versions. The emitted shared slot alone
      // cannot prove a complete definition-site execution census.
      expect(versions.filter(version=>version.bindingId===slot.bindingId)).toHaveLength(1);
    }
    for (const payload of [evaluateElementsReferencePayload(fixture.elements, options), await rustStdio!.evaluateInput(wire)]) {
      const result = evaluationPayloadToResult(payload);
      expect(result.errors).toEqual([]);
      for(const slot of selectedSlots){
        const version=versions.find(row=>row.bindingId===slot.bindingId)!;
        expect(result.computedScalarBindingVersions?.get(version.versionId)).toMatchObject({bindingId:slot.bindingId,status:"executed",
          evaluation:{status:"ok",value:{kind:"number",value:condition?slot.then:slot.else}}});
      }
      expect(scalarFor(fixture, payload, "actual")).toMatchObject({
        status: "ok", value: { kind: "number", value: expectedAmount }
      });
      expect(scalarFor(fixture, payload, "branchMarker")).toMatchObject({
        status: "ok", value: { kind: "number", value: expectedMarker }
      });
    }
  });

  it("#2170 observes a failed computed candidate on real stdio without dropping its header or slot", async()=>{
    const fixture=fixtureFromSource([
      "nui 1","record Config(amount: number = 12) { const result: number = 24 / self.amount }",
      "const first: Config = Config()","const failed: Config = Config(amount: 0)",
      "point Good=coordinate(x:first.result,y:0)","point Bad=coordinate(x:failed.result,y:0)"
    ].join("\n"),true),doc=fixture.compiled!.doc;
    expect(fixture.compiled!.diagnostics).toEqual([]);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const id=(name:string)=>doc.statementMap!.statementIdByStatementIndex!.get(doc.statements.findIndex(statement=>statement.name===name))!;
    const nominal=id("Config"),field={recordStatementId:nominal,fieldIndex:1};
    const first=recordScalarBindingIdForPath(id("first"),[field]),failed=recordScalarBindingIdForPath(id("failed"),[field]);
    expect(first).not.toBe(failed);
    const records=(doc.moduleSemanticAnalysis??doc.sourceSemanticAnalysis)!.rootRecordValuesByStatementId;
    for(const owner of ["first","failed"])expect(records.get(id(owner))).toMatchObject({value:{typeIdentity:nominal},valueExpression:{kind:"constructor"}});
    const options=optionsFor(fixture),wire=buildRustEvaluationInput(fixture.elements,options);
    for(const slot of [first,failed])expect(doc.bindingAnalysis!.catalog.bindingsById.get(slot)).toMatchObject({resolutionMode:"preResolvedOnly"});
    // Independent runtime oracle; success and error are checked separately,
    // rather than treating parity agreement or a query null as refusal.
    for(const payload of [evaluateElementsReferencePayload(fixture.elements,options),await rustStdio!.evaluateInput(wire)]){
      const result=evaluationPayloadToResult(payload);
      expect(result.computedScalarBindings?.get(first)).toMatchObject({status:"ok",value:{kind:"number",value:2}});
      expect(result.computedScalarBindings?.get(failed)).toMatchObject({status:"error",issueCode:"evaluation-divide-by-zero"});
      expect(payload.computedGeometry).toContainEqual(expect.objectContaining({kind:"point",name:"Good",x:2,y:0}));
      expect(payload.computedGeometry.some(shape=>shape.name==="Bad")).toBe(false);
      expect(result.errors).toHaveLength(1);
      expect(result.errors[0]).toMatchObject({elementName:"Bad",missingDependencyId:"failed.result",message:expect.stringContaining("0での除算")});
    }
  });

  it.each([false,true])("#2170 P1 inspects the actual unique direct default and computed definition slot (ordered=%s)", async ordered => {
    const lines = ["nui 1", "const seed: number = 5",
      "record Config(amount: number = seed + 7) {",
      "  const doubled: number = self.amount * 2", "}",
      "const Actual: Config = Config()", "const Alias: Config = Actual",
      "record Other(amount: number = 31)", "const Others: Other[] = [Other()]",
      ...(ordered ? ["for i in range(min: 0, max: 1, step: 1) carry C: number = 0 {","next C = C + 1","}"] : [])];
    const fixture = fixtureFromSource(lines.join("\n"), true, true), doc = fixture.compiled!.doc;
    const records = doc.sourceLexicalNamespace!.recordSemanticAnalysis!;
    const nominal = [...records.definitionsByStatementId.values()].find(d => d.name === "Config")!.statementId;
    const owner = [...records.valuesByStatementId.values()].find(d => d.name === "Actual")!.statementId;
    const options = optionsFor(fixture);
    for (const [line,token,field,values,rows] of [
      [2,"+",0,[12,5,7],["seed + 7","seed","7"]],
      [3,"*",1,[24,12,2],["self.amount * 2","self.amount","2"]],
      [3,"amount",1,[12],["self.amount"]]
    ] as const) {
      const target = queryDslEvaluationResult(doc,{line,character:lines[line]!.lastIndexOf(token)});
      const bindingId = recordScalarBindingIdForPath(owner,[{recordStatementId:nominal,fieldIndex:field}]);
      expect(target?.selector).toMatchObject({bindingId,mode:ordered?"ordered":"ordinary"});
      expect(target?.owner.bindingId).toBe(bindingId);
      expect(target?.token && lines.join("\n").slice(target.token.from,target.token.to)).toBe(token);
      const requested = {...options,inspectionSelector:target!.selector};
      const wire = buildRustEvaluationInput(fixture.elements,requested);
      expect(wire.inspectionSelector).toEqual(target!.selector);
      for (const payload of [evaluateElementsReferencePayload(fixture.elements,requested),await rustStdio!.evaluateInput(wire)]) {
        expect(payload.errors).toEqual([]);
        const result=evaluationPayloadToResult(payload);
        const root=readDslEvaluationResult(target!,result);
        expect(root).toEqual({kind:"number",value:field===0?12:24});
        expect(readDslScalarInspectionRows(doc,target!,result.inspectionResult,root!))
          .toEqual(rows.map((expression,i)=>({expression,value:{kind:"number",value:values[i]}})));
      }
    }
    expect(buildRustEvaluationInput(fixture.elements,options)).not.toHaveProperty("inspectionSelector");
  });

  it("#2170 P1 preprojection refuses unresolved ownership and distinct equal candidates before a selector", () => {
    const base=["nui 1","record Config(amount: number = 5 + 7) { const doubled: number = self.amount * 2 }"];
    const known="const Known: Config = Config()";
    const cases: readonly [string, readonly string[], boolean, boolean][] = [
      ["one",[known],true,true],
      ["equal",[known,"const Equal: Config = Config()"],false,false],
      ["override",[known,"const Explicit: Config = Config(amount: 12)"],true,false],
      ["empty",[],false,false],
      ["alias",[known,"const Alias: Config = Known"],true,true],
      ["unrelated",[known,"record Other(amount: number = 12)","const Others: Other[] = [Other()]",
        "for i in range(min: 0, max: 1, step: 1) carry C: number = 0 {","next C = C + 1","}"],true,true],
      ["unrelated iteration",[known,"record Other(amount: number = 12)","const Others: Other[] = [Other()]",
        "for row in Others {","point Q = coordinate(x: row.amount, y: 0)","}"],true,true],
      ["wrapper",[known,"record Wrapper(inner: Config)","const W: Wrapper = Wrapper(inner: Config())"],false,false],
      ["optional",[known,"const Maybe: Config? = none"],false,false],
      ["branch",[known,"const Chosen: Config = if (false) { Config() } else { Config(amount: 15) }"],false,false],
      ["module generic",[known,"module M(c: Config[]) {","point P = coordinate(x: c[0].amount,y: 0)","}","instance A = M(c: [Known])"],false,false],
      ["generated Module",[known,"module M(c: Config) {","point P = coordinate(x: c.amount,y: 0)","}",
        "for i in range(min: 0,max: 1,step: 1) {","instance A = M(c: Config())","}"],false,false],
      ["mapped",[known,"const Rows: Config[] = [Known]","const More: Config[] = for row in Rows { Config(amount: row.amount + 1) }"],false,false],
      ["module",[known,"module M(c: Config) {","point P = coordinate(x: c.amount,y: 0)","}","instance A = M(c: Config())"],false,false],
      ["dormant",[known,"module M() {","const Hidden: Config = Config()","}"],false,false],
      ["generated",[known,"for i in range(min: 0,max: 1,step: 1) {","const Generated: Config = Config()","point P = coordinate(x: Generated.amount,y: i)","}"],false,false],
      ["carry",[known,"for i in range(min: 0,max: 1,step: 1) carry C: Config = Config() {","next C = Config(amount: 20 + i)","}"],false,false],
      ["nested carry",[known,"record Wrapper(inner: Config)","for i in range(min: 0,max: 1,step: 1) carry C: Wrapper = Wrapper(inner: Config()) {","next C = Wrapper(inner: Config(amount: 20 + i))","}"],false,false],
      ["256 headers",[known,...Array.from({length:255},(_,i)=>"const Override"+i+": Config = Config(amount: 12)")],true,false],
      ["257 headers",[known,...Array.from({length:256},(_,i)=>"const Override"+i+": Config = Config(amount: 12)")],false,false],
      ["260 unrelated",[known,"record Other(amount: number)",...Array.from({length:260},(_,i)=>"const Other"+i+": Other = Other(amount: 12)")],true,true]
    ];
    for (const [label,body,defaultExpected,computedExpected] of cases) {
      const fixture=fixtureFromSource([...base,...body].join("\n"),true,true),doc=fixture.compiled!.doc;
      expect(!!queryDslEvaluationResult(doc,{line:1,character:base[1]!.indexOf("+")}),label).toBe(defaultExpected);
      expect(!!queryDslEvaluationResult(doc,{line:1,character:base[1]!.indexOf("*")}),label).toBe(computedExpected);
      expect(queryDslEvaluationResult(doc,{line:1,character:base[1]!.indexOf("Config")}),label).toBeNull();
    }
  });

  it("#2170 P1 refuses failed and unexecuted lazy scalar observer rows", async () => {
    for (const [expression,token] of [["24 / self.amount","/"],["if (false) { 1 / 0 } else { 12 }","/"]] as const) {
      const lines=["nui 1", "record Config(amount: number = 12) {", "const result: number = "+expression, "}",
        "const Actual: Config = Config(amount: 0)"];
      const fixture=fixtureFromSource(lines.join("\n"),true,true),doc=fixture.compiled!.doc;
      const target=queryDslEvaluationResult(doc,{line:2,character:lines[2]!.indexOf(token)});
      expect(target?.selector).toBeDefined();
      const options={...optionsFor(fixture),inspectionSelector:target!.selector};
      for(const payload of [evaluateElementsReferencePayload(fixture.elements,options),await rustStdio!.evaluateInput(buildRustEvaluationInput(fixture.elements,options))]){
        const result=evaluationPayloadToResult(payload),root=readDslEvaluationResult(target!,result);
        expect(readDslScalarInspectionRows(doc,target!,result.inspectionResult,root??undefined)).toBeNull();
        expect(result.inspectionResult).toMatchObject({status:"unavailable"});
      }
    }
  });

  it("#2170 P1 binds physical source, nominal template and actual version rather than validation or sibling data", () => {
    const lines=["nui 1","record Config(amount: number = 5 + 7) { const doubled: number = self.amount * 2 }",
      "const Actual: Config = Config()","record Other(amount: number = 5 + 7) { const doubled: number = self.amount * 2 }",
      "const Sibling: Other = Other()"];
    const fixture=fixtureFromSource(lines.join("\n"),true,true),doc=fixture.compiled!.doc;
    const caret={line:1,character:lines[1]!.indexOf("*")}, selected=queryDslEvaluationResult(doc,caret)!;
    const sibling=queryDslEvaluationResult(doc,{line:3,character:lines[3]!.indexOf("*")})!;
    expect(selected.owner.bindingId).not.toBe(sibling.owner.bindingId);
    const versions=doc.bindingVersions!,actual=versions.versionsById.get(selected.owner.versionId)!;
    const foreign=versions.versionsById.get(sibling.owner.versionId)!;
    const withVersion=(initializer: typeof actual.initializer) => ({...doc,bindingVersions:{...versions,
      versionsById:new Map(versions.versionsById).set(actual.id,{...actual,initializer})}});
    expect(queryDslEvaluationResult(withVersion(foreign.initializer),caret)).toBeNull();
    expect(queryDslEvaluationResult(withVersion({...actual.initializer!,span:{start:actual.initializer!.span.start+1,end:actual.initializer!.span.end}}),caret)).toBeNull();
    const records=doc.sourceLexicalNamespace!.recordSemanticAnalysis!;
    const nominal=[...records.definitionsByStatementId.values()].find(d=>d.name==="Config")!.statementId;
    const validation=recordScalarBindingIdForPath(recordComputedReceiverKeyFor(nominal),[{recordStatementId:nominal,fieldIndex:1}]);
    const template=doc.recordDefinitionScalarTemplates!.get(validation)!.initializer;
    expect(queryDslEvaluationResult(withVersion(template),caret)).toBeNull();
    expect(queryDslEvaluationResult({...doc,bindingVersions:{...versions,
      versionIdsByBindingId:new Map(versions.versionIdsByBindingId).set(selected.owner.bindingId,[foreign.id])}},caret)).toBeNull();
    const wrongSource={...doc,spans:{...doc.spans,sourceMap:{...doc.spans.sourceMap,sourceRevision:doc.spans.sourceMap.sourceRevision+1}}};
    expect(queryDslEvaluationResult(wrongSource,caret)).toBeNull();
    expect(queryDslEvaluationResult(doc,{line:1,character:lines[1]!.indexOf("doubled")})).toBeNull();
  });

  it("#2170 P1 shared work caps stop before detailed metadata access (synthetic oversized headers)", () => {
    const lines=["nui 1","record Config(amount: number = 5 + 7)","const Actual: Config = Config()",
      "record Other(amount: number)","const Sibling: Other = Other(amount: 12)"];
    const doc=fixtureFromSource(lines.join("\n"),true,true).compiled!.doc;
    const namespace=doc.sourceLexicalNamespace!,records=namespace.recordSemanticAnalysis!;
    const caret={line:1,character:lines[1]!.indexOf("+")};
    expect(queryDslEvaluationResult(doc,caret)?.selector).toBeDefined();
    const sibling=[...records.valuesByStatementId.values()].find(v=>v.name==="Sibling")!;
    let detailReads=0;
    const oversized=new Map(records.valuesByStatementId);
    for(let i=0;i<20_001;i++){
      const id=String(i);
      oversized.set(id,{...sibling,statementId:id,typeIdentity:"o",
        typeReference:{...sibling.typeReference,typeIdentity:"o"},
        get declaredValueType(){detailReads++;return sibling.declaredValueType}});
    }
    const withHeaders=(valuesByStatementId: typeof records.valuesByStatementId)=>({...doc,sourceLexicalNamespace:{...namespace,
      recordSemanticAnalysis:{...records,valuesByStatementId}}});
    expect(queryDslEvaluationResult(withHeaders(oversized),caret)).toBeNull();
    expect(detailReads).toBe(0);
    const longId="x".repeat(262_145);
    const byteOversized=new Map(records.valuesByStatementId);
    byteOversized.set(longId,{...sibling,statementId:longId,get declaredValueType(){detailReads++;return sibling.declaredValueType}});
    expect(queryDslEvaluationResult(withHeaders(byteOversized),caret)).toBeNull();
    expect(detailReads).toBe(0);
  });

  it("#2170 P1 keeps multiline default and inline computed tokens on their exact physical source", async () => {
    const lines=["nui 1","record Config("," amount: number = max(","  5, 12", " )",
      ") { const doubled: number = self.amount * 2 }","const Actual: Config = Config()"];
    const fixture=fixtureFromSource(lines.join("\n"),true,true),doc=fixture.compiled!.doc;
    for(const [line,token,expected] of [[2,"max",12],[3,"5",5],[5,"*",24],[5,"amount",12]] as const) {
      const target=queryDslEvaluationResult(doc,{line,character:lines[line]!.lastIndexOf(token)});
      expect(target?.selector).toBeDefined();
      expect(lines.join("\n").slice(target!.token.from,target!.token.to)).toBe(token);
      const requested={...optionsFor(fixture),inspectionSelector:target!.selector};
      for(const payload of [evaluateElementsReferencePayload(fixture.elements,requested),await rustStdio!.evaluateInput(buildRustEvaluationInput(fixture.elements,requested))]) {
        const result=evaluationPayloadToResult(payload),root=readDslEvaluationResult(target!,result);
        expect(readDslScalarInspectionRows(doc,target!,result.inspectionResult,root??undefined)?.[0]?.value).toEqual({kind:"number",value:expected});
      }
    }
  });

  it("#2170 P1 refuses unknown, cyclic, foreign or missing source metadata (synthetic corruptions, not legal fixtures)", () => {
    const lines=["nui 1","record Config(amount: number = 5 + 7)","const Actual: Config = Config()",
      "record Other(amount: number)","const Sibling: Other = Other(amount: 12)"];
    const doc=fixtureFromSource(lines.join("\n"),true,true).compiled!.doc;
    const namespace=doc.sourceLexicalNamespace!,records=namespace.recordSemanticAnalysis!;
    const caret={line:1,character:lines[1]!.indexOf("+")};
    expect(queryDslEvaluationResult(doc,caret)?.selector).toBeDefined();
    const other=[...records.definitionsByStatementId.values()].find(d=>d.name==="Other")!;
    const withDefinition=(definition: typeof other) => ({...doc,sourceLexicalNamespace:{...namespace,recordSemanticAnalysis:{...records,
      definitionsByStatementId:new Map(records.definitionsByStatementId).set(other.statementId,definition),
      definitionsByStatementIndex:new Map(records.definitionsByStatementIndex).set(other.statementIndex,definition)}}});
    for(const identity of [undefined,other.statementId,"foreign-id"]){
      const changed={...other,fields:[{...other.fields[0]!,type:{kind:"record" as const,name:"Other",identity}}]};
      expect(queryDslEvaluationResult(withDefinition(changed),caret)).toBeNull();
    }
    const actual=[...records.valuesByStatementId.values()].find(v=>v.name==="Actual")!;
    const missing=new Map(records.valuesByStatementId);missing.delete(actual.statementId);
    expect(queryDslEvaluationResult({...doc,sourceLexicalNamespace:{...namespace,recordSemanticAnalysis:{...records,valuesByStatementId:missing}}},caret)).toBeNull();
  });

  it("#2170 P1 reserves the command work cap before a legal multiline definition's physical caret walk", () => {
    const lines=["nui 1","record Config("," amount: number = ("," ".repeat(21_000)+"5 + 7"," )",")","const Actual: Config = Config()"];
    const fixture=fixtureFromSource(lines.join("\n"),true,true),doc=fixture.compiled!.doc,map=doc.spans.sourceMap;
    expect(doc.diagnostics).toEqual([]);
    const caret={line:3,character:lines[3]!.indexOf("+")};
    const logical=map.statements.find(row=>row.range.startLine===2)!;
    expect(logical.range.to-logical.range.from).toBeGreaterThan(20_000);
    let indexed=0,slices=0;
    const original=map.source;
    const counted=new Proxy(Object(original),{get(target,key){
      if(typeof key==="string"&&/^\d+$/.test(key))indexed++;
      if(key==="slice")return (...args: Parameters<string["slice"]>)=>{slices++;return original.slice(...args);};
      const value=Reflect.get(target,key,target);
      return typeof value==="function"?value.bind(original):value;
    }}) as unknown as string;
    expect(queryDslEvaluationResult({...doc,spans:{...doc.spans,sourceMap:{...map,source:counted}}},caret)).toBeNull();
    expect(indexed).toBe(0); // the physical verification reservation alone exceeds the remaining cap
    expect(slices).toBe(0);
    // Ordinary declaration selection continues to use its own existing
    // caret/typed-expression contract, not the new definition census cap.
    const ordinary=["nui 1","const Actual: number = ("," ".repeat(21_000)+"5 + 7"," )"];
    const ordinaryDoc=fixtureFromSource(ordinary.join("\n"),true,true).compiled!.doc;
    expect(queryDslEvaluationResult(ordinaryDoc,{line:2,character:ordinary[2]!.indexOf("+")})?.selector).toBeDefined();
  });

  it("#2170 P1 joins the actual unique scalar program declaration to the ordinary and ordered version", () => {
    for(const ordered of [false,true]) {
      const lines=["nui 1","record Config(amount: number = 5 + 7)","const Actual: Config = Config()",
        ...(ordered?["for i in range(min: 0,max: 1,step: 1) carry C: number = 0 {","next C = C + 1","}"]:[])];
      const doc=fixtureFromSource(lines.join("\n"),true,true).compiled!.doc,caret={line:1,character:lines[1]!.indexOf("+")};
      const selected=queryDslEvaluationResult(doc,caret)!;
      expect(selected.selector?.mode).toBe(ordered?"ordered":"ordinary");
      const versions=doc.bindingVersions!,version=versions.versionsById.get(selected.owner.versionId)!;
      const program=doc.scalarProgram!,actual=program.statements.find(row=>row.bindingId===selected.owner.bindingId)!;
      expect(actual.sourceOrder).toBe(version.sourceOrder);
      expect(actual.declaration.initializer).toBe(version.initializer);
      const changedVersion={...doc,bindingVersions:{...versions,versionsById:new Map(versions.versionsById)
        .set(version.id,{...version,sourceOrder:version.sourceOrder+1})}};
      expect(queryDslEvaluationResult(changedVersion,caret)).toBeNull();
      for(const statements of [
        program.statements.filter(row=>row!==actual),
        [...program.statements,actual],
        program.statements.map(row=>row===actual?{...row,sourceOrder:row.sourceOrder+1}:row),
        program.statements.map(row=>row===actual?{...row,declaration:{...row.declaration,initializer:{...row.declaration.initializer}}}:row)
      ]) expect(queryDslEvaluationResult({...doc,scalarProgram:{...program,statements}},caret)).toBeNull();
    }
  });

  it("#2170 P1 rejects a synthetically missing pair of source headers when the independent actual runtime roster retains the sibling", () => {
    const lines=["nui 1","record Config(amount: number = 5 + 7)","const Actual: Config = Config()","const Sibling: Config = Config()"];
    const doc=fixtureFromSource(lines.join("\n"),true,true).compiled!.doc,caret={line:1,character:lines[1]!.indexOf("+")};
    expect(queryDslEvaluationResult(doc,caret)).toBeNull(); // two real distinct equal-valued constructors
    const namespace=doc.sourceLexicalNamespace!,records=namespace.recordSemanticAnalysis!;
    const sibling=[...records.valuesByStatementId.values()].find(row=>row.name==="Sibling")!;
    const ids=new Map(records.valuesByStatementId),indices=new Map(records.valuesByStatementIndex);
    ids.delete(sibling.statementId);indices.delete(sibling.statementIndex);
    const mutated={...doc,sourceLexicalNamespace:{...namespace,recordSemanticAnalysis:{...records,valuesByStatementId:ids,valuesByStatementIndex:indices}}};
    expect((mutated.moduleSemanticAnalysis??mutated.sourceSemanticAnalysis)!.rootRecordValuesByStatementId.has(sibling.statementId)).toBe(true);
    expect(queryDslEvaluationResult(mutated,caret)).toBeNull(); // synthetic metadata inconsistency, not a compiler omission claim
  });

});
