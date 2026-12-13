import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { evaluationPayloadToResult } from "../src/geometry/evaluationPayload";
import {
  createRustStdioParityClient,
  fixtureFromSource,
  isRustEligibleFixture,
  normalizeParityPayload,
  optionsFor,
  runtimeDiagnosticsFor
} from "./evaluationParitySupport";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");

describe("SAY-468 root value-for analysis-only binders over Rust stdio", () => {
  let rustStdio: ReturnType<typeof createRustStdioParityClient> | undefined;

  beforeAll(() => {
    rustStdio = createRustStdioParityClient(repoRoot);
  }, 30000);

  afterAll(() => rustStdio?.dispose());

  const checkMapFixture = async (
    source: string,
    expected?: number,
    config: { requireCatalogBinder?: boolean; authored?: true } = {}
  ) => {
    const fixture = fixtureFromSource(source, config.authored);
    const compiled = fixture.compiled?.doc;
    if (!compiled) throw new Error("expected a compiled value-for fixture");
    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect((compiled.bindingIssueDiagnostics ?? []).filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);

    const map = compiled.scalarProgram?.collectionValues?.find((value) => value.kind === "map");
    if (!map || map.kind !== "map") throw new Error("expected a compiled value-for map");
    const binder = compiled.bindingAnalysis?.catalog.bindingsById.get(map.binderId);
    if ((config.requireCatalogBinder ?? true) && !binder) {
      throw new Error("expected the root value-for binder to remain in the binding catalog");
    }
    if (binder) expect(binder.resolutionMode).toBe("preResolvedOnly");
    expect(compiled.bindingVersions?.versions.some((version) => version.bindingId === map.binderId)).toBe(false);

    const evaluationOptions = optionsFor(fixture);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, evaluationOptions);
    const rustPayload = await rustStdio!.evaluate(fixture.elements, evaluationOptions);
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));

    for (const payload of [tsPayload, rustPayload]) {
      const result = evaluationPayloadToResult(payload);
      expect(result.errors).toEqual([]);
      expect(runtimeDiagnosticsFor(fixture, payload)).toEqual([]);
      expect(result.computedScalarBindings?.has(map.binderId) ?? false).toBe(false);
      expect([...(result.computedScalarBindingVersions?.values() ?? [])]
        .some((history) => history.bindingId === map.binderId)).toBe(false);

      if (expected !== undefined) {
        const resultBinding = compiled.bindingAnalysis?.catalog.bindings.find(
          (binding) => binding.kind === "typed" && binding.name === "result"
        );
        if (!resultBinding) throw new Error("expected a typed result binding");
        expect(result.computedScalarBindings?.get(resultBinding.id)).toMatchObject({
          status: "ok",
          value: { kind: "number", value: expected }
        });
      }
    }
  };

  it("keeps the reduced indexed root map lexical and evaluates it cleanly", async () => {
    await checkMapFixture([
      "nui 1",
      "const xs: number[] = [1]",
      "const mapped: number[] = for x in xs { x }",
      "const result: number = mapped[0]"
    ].join("\n"), 1);
  }, 30000);

  it("evaluates a constant-body root map without materializing its binder", async () => {
    await checkMapFixture([
      "nui 1",
      "const xs: number[] = [1]",
      "const mapped: number[] = for x in xs { 2 }",
      "const result: number = mapped[0]"
    ].join("\n"), 2);
  }, 30000);

  it("keeps harmless comments, blank lines, and scalar padding from poisoning a root map", async () => {
    await checkMapFixture([
      "nui 1",
      "const xs: number[] = [1]",
      "// harmless padding",
      "",
      "const unrelated: number = 9",
      "const mapped: number[] = for x in xs { x }",
      "const result: number = mapped[0]"
    ].join("\n"), 1);
  }, 30000);

  it("keeps root maps clean when only their length is consumed", async () => {
    await checkMapFixture([
      "nui 1",
      "const xs: number[] = [1]",
      "const mapped: number[] = for x in xs { x }",
      "const result: number = mapped.length"
    ].join("\n"), 1);
  }, 30000);

  it("keeps an unused root map binder out of executable state", async () => {
    await checkMapFixture([
      "nui 1",
      "const xs: number[] = [1]",
      "const mapped: number[] = for x in xs { x }"
    ].join("\n"));
  }, 30000);

  it.each([
    { name: "same name, then", condition: true, elseBinder: "item", expected: [2, 3] },
    { name: "same name, else", condition: false, elseBinder: "item", expected: [3, 4] },
    { name: "different names, then", condition: true, elseBinder: "other", expected: [2, 3] },
    { name: "different names, else", condition: false, elseBinder: "other", expected: [3, 4] }
  ])("#2238 keeps sibling value-for binders distinct ($name)", async ({ condition, elseBinder, expected }) => {
    const fixture = fixtureFromSource([
      "nui 1",
      "const src: number[] = [1, 2]",
      "const item: number = 99",
      `const flag: boolean = ${condition}`,
      `const mapped: number[] = if (flag) { for item in src { item + 1 } } else { for ${elseBinder} in src { ${elseBinder} + 2 } }`,
      "const result: number = mapped[0]",
      "point Probe = coordinate(x: result, y: 0)",
      "const second: number = mapped[1]",
      "const length: number = mapped.length",
      "const outer: number = ::item",
      "const single: number[] = for item in src { item + 1 }",
      "const singleFirst: number = single[0]"
    ].join("\n"));
    const doc = fixture.compiled!.doc;
    expect([...doc.diagnostics, ...(doc.bindingIssueDiagnostics ?? [])]).toEqual([]);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const opts = optionsFor(fixture);
    const rootedBinderIds = new Set((doc.scalarProgram?.collectionValues ?? [])
      .flatMap(value => value.kind === "map" ? [value.binderId] : []));
    for (const [engine, payload] of [
      ["TS reference", evaluateElementsReferencePayload(fixture.elements, opts)],
      ["native Rust", await rustStdio!.evaluate(fixture.elements, opts)]
    ] as const) {
      const result = evaluationPayloadToResult(payload);
      expect.soft(result.errors, engine).toEqual([]);
      expect([...rootedBinderIds].filter(id => result.computedScalarBindings?.has(id))).toEqual([]);
      expect([...(result.computedScalarBindingVersions?.values() ?? [])]
        .filter(version => rootedBinderIds.has(version.bindingId))).toEqual([]);
      expect.soft(runtimeDiagnosticsFor(fixture, payload), engine).toEqual([]);
      expect.soft([...result.computedGeometry.values()].find(shape => shape.name === "Probe"), engine)
        .toMatchObject({ kind: "point", x: expected[0], y: 0 });
      for (const [name, value] of Object.entries({ second: expected[1], length: 2, outer: 99, singleFirst: 2 })) {
        const bindingId = doc.bindingAnalysis!.catalog.bindings.find(binding => binding.name === name)?.id;
        expect(bindingId).toBeDefined();
        expect.soft(result.computedScalarBindings?.get(bindingId!), engine + " " + name)
          .toMatchObject({ status: "ok", value: { kind: "number", value } });
      }
    }
    const values = doc.scalarProgram?.collectionValues ?? [];
    const branch = values.find(value => value.kind === "if");
    if (!branch || branch.kind !== "if") throw new Error("missing collection conditional");
    const thenMap = values.find(value => value.valueId === branch.thenValueId);
    const elseMap = values.find(value => value.valueId === branch.elseValueId);
    if (thenMap?.kind !== "map" || elseMap?.kind !== "map") throw new Error("missing branch map");
    const memberMaps = values.filter(value => value.kind === "map" && value.valueId !== thenMap.valueId && value.valueId !== elseMap.valueId);
    expect(memberMaps).toHaveLength(1);
    expect.soft(new Set([thenMap.binderId, elseMap.binderId, memberMaps[0]?.binderId]).size).toBe(3);
    expect(thenMap.sourceValueId).toBe(elseMap.sourceValueId);
    for (const [map, increment] of [[thenMap, 1], [elseMap, 2]] as const) {
      expect.soft(map.body).toMatchObject({
        kind: "binary", operator: "+",
        left: { kind: "reference", bindingId: map.binderId },
        right: { kind: "numberLiteral", value: increment }
      });
      const binder = doc.bindingAnalysis!.catalog.bindingsById.get(map.binderId);
      expect.soft(binder).toMatchObject({ resolutionMode: "preResolvedOnly", mutability: "readonly" });
      expect(doc.scalarProgram?.statements.some(statement => statement.bindingId === map.binderId)).toBe(false);
      expect(doc.bindingVersions?.versions.some(version => version.bindingId === map.binderId) ?? false).toBe(false);
    }
  }, 60_000);

  it.each([
    { thenBody: "item + 1", elseBody: "other / 0", flag: true, read: "mapped[0]", expected: 2 },
    { thenBody: "item / 0", elseBody: "other + 2", flag: false, read: "mapped[0]", expected: 3 },
    { thenBody: "item + 1", elseBody: "other / 0", flag: false, read: "mapped[0]", expected: null },
    { thenBody: "item / 0", elseBody: "other + 2", flag: true, read: "mapped[0]", expected: null },
    { thenBody: "item / 0", elseBody: "other / 0", flag: false, read: "mapped.length", expected: 2 },
    { thenBody: "item / 0", elseBody: "other / 0", flag: true, source: "[]", read: "mapped.length", expected: 0 },
    { thenBody: "item + 1", elseBody: "other + 2", flag: false, source: "[7, 7, 9]", read: "mapped[1] * 100 + mapped[2]", expected: 911 },
    { thenBody: "item + ::item + other", elseBody: "other + 2", flag: true, read: "mapped[0]", expected: 150 },
    { thenBody: "item + ::item + other", elseBody: "other + 2", flag: false, read: "mapped[0]", expected: 3 }
  ])("#2238 preserves demand-driven branch reads and the enclosing namespace", async ({ thenBody, elseBody, flag, source = "[1, 2]", read, expected }) => {
    const fixture = fixtureFromSource([
      "nui 1", `const src: number[] = ${source}`, "const item: number = 99", "const other: number = 50",
      `const flag: boolean = ${flag}`,
      `const mapped: number[] = if (flag) { for item in src { ${thenBody} } } else { for other in src { ${elseBody} } }`,
      `const result: number = ${read}`,
      "point Probe = coordinate(x: result, y: 0)"
    ].join("\n"));
    expect(fixture.compiled?.diagnostics).toEqual([]);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const opts = optionsFor(fixture);
    for (const payload of [
      evaluateElementsReferencePayload(fixture.elements, opts),
      await rustStdio!.evaluate(fixture.elements, opts)
    ]) {
      const result = evaluationPayloadToResult(payload);
      const probe = [...result.computedGeometry.values()].find(shape => shape.name === "Probe");
      if (expected === null) {
        expect(probe).toBeUndefined();
        expect(runtimeDiagnosticsFor(fixture, payload).map(diagnostic => diagnostic.code)).toEqual(["evaluation-divide-by-zero"]);
        expect(result.errors).toMatchObject([{ elementName: "Probe" }]);
      } else {
        expect(result.errors).toEqual([]);
        expect(runtimeDiagnosticsFor(fixture, payload)).toEqual([]);
        expect(probe).toMatchObject({ kind: "point", x: expected, y: 0 });
      }
    }
  }, 60_000);

  const mapBody = "for item in src { item + 1 }";
  const errorBody = "for item in src { item / 0 }";
  it.each([
    { name: "C1 absent", left: "none", expr: `maybe ?? ${mapBody}`, x: 2 },
    { name: "C1 present", left: "[8]", expr: `maybe ?? ${mapBody}`, x: 8 },
    { name: "C2 direct", left: "none", expr: mapBody, x: 2 },
    { name: "C2 absent with literal fallback", left: "none", expr: "maybe ?? [9]", x: 9 },
    { name: "C2 present with literal fallback", left: "[8]", expr: "maybe ?? [9]", x: 8 },
    { name: "C2 present empty", left: "[]", expr: `maybe ?? ${mapBody}`, read: "mapped.length", x: 0 },
    { name: "C3 direct failing member", left: "none", expr: errorBody, error: "evaluation-divide-by-zero" },
    { name: "C3 selected failing member", left: "none", expr: `maybe ?? ${errorBody}`, error: "evaluation-divide-by-zero" },
    { name: "C3 unselected failing member", left: "[8]", expr: `maybe ?? ${errorBody}`, x: 8 },
    { name: "C3 selected length only", left: "none", expr: `maybe ?? ${errorBody}`, read: "mapped.length", x: 2 },
    { name: "C4 absent with outer item", left: "none", expr: `maybe ?? ${mapBody}`, shadow: true, x: 2 },
    { name: "C4 present with outer item", left: "[8]", expr: `maybe ?? ${mapBody}`, shadow: true, x: 8 },
    { name: "C5 map branch", left: "none", expr: `maybe ?? if (true) { ${mapBody} } else { [9] }`, x: 2 },
    { name: "C5 literal branch", left: "none", expr: `maybe ?? if (false) { ${mapBody} } else { [9] }`, x: 9 },
    { name: "C5 present", left: "[8]", expr: `maybe ?? if (true) { ${mapBody} } else { [9] }`, x: 8 }
  ])("$name: evaluates selected values without eagerly running the fallback body", async (testCase) => {
    const source = [
      "nui 1",
      "const src: number[] = [1, 2]",
      ...(testCase.shadow ? ["const item: number = 99"] : []),
      `const maybe: number[]? = ${testCase.left}`,
      `const mapped: number[] = ${testCase.expr}`,
      `const result: number = ${testCase.read ?? "mapped[0]"}`,
      `point Probe = coordinate(x: result, y: ${testCase.shadow ? "::item" : "0"})`,
      ...(testCase.shadow ? ["const outer: number = item"] : [])
    ].join("\n");
    const fixture = fixtureFromSource(source);
    const compiled = fixture.compiled?.doc;
    if (!compiled) throw new Error("expected a compiled coalesce fixture");
    expect([...compiled.diagnostics, ...(compiled.bindingIssueDiagnostics ?? [])]
      .filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const opts = optionsFor(fixture);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, opts);
    const rustPayload = await rustStdio!.evaluate(fixture.elements, opts);

    for (const [engine, payload] of [["TypeScript", tsPayload], ["Rust", rustPayload]] as const) {
      const result = evaluationPayloadToResult(payload);
      const points = [...result.computedGeometry.values()].filter((element) => element.name === "Probe");
      const diagnosticCodes = runtimeDiagnosticsFor(fixture, payload).map((diagnostic) => diagnostic.code);
      if (testCase.error) {
        expect(diagnosticCodes, engine).toEqual([testCase.error]);
        expect(points, engine).toEqual([]);
        expect(result.errors, engine).toEqual([expect.objectContaining({ elementName: "Probe" })]);
      } else {
        expect(diagnosticCodes, engine).toEqual([]);
        expect(result.errors, engine).toEqual([]);
        expect(points, engine).toEqual([expect.objectContaining({ x: testCase.x, y: testCase.shadow ? 99 : 0 })]);
      }
      if (testCase.shadow) {
        const bindings = compiled.bindingAnalysis?.catalog.bindings ?? [];
        const outer = bindings.find((binding) => binding.kind === "typed" && binding.name === "outer");
        expect(outer, engine).toBeDefined();
        expect(result.computedScalarBindings?.get(outer!.id), engine).toMatchObject({
          status: "ok", value: { kind: "number", value: 99 }
        });
        const map = compiled.scalarProgram?.collectionValues?.find((value) => value.kind === "map");
        const binderId = map?.kind === "map" ? map.binderId : undefined;
        expect(binderId, engine).toBeDefined();
        expect(result.computedScalarBindings?.has(binderId!) ?? false, engine).toBe(false);
        expect([...(result.computedScalarBindingVersions?.values() ?? [])]
          .some((history) => history.bindingId === binderId), engine).toBe(false);
      }
    }
  }, 30_000);

  it("preserves Module-local indexed-map scalar evaluation", async () => {
    await checkMapFixture([
      "nui 1",
      "const xs: number[] = [1]",
      "module Mapper(items: number[]) {",
      "  const mapped: number[] = for x in items { x }",
      "  const selected: number = mapped[0]",
      "  export { selected: selected }",
      "}",
      "instance I = Mapper(items: xs)",
      "const result: number = I.selected"
    ].join("\n"), 1, { requireCatalogBinder: false, authored: true });
  }, 30000);
});
