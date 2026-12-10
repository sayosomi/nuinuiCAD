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
    config: { requireCatalogBinder?: boolean } = {}
  ) => {
    const fixture = fixtureFromSource(source);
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
      "  export const selected: number = mapped[0]",
      "}",
      "instance I = Mapper(items: xs)",
      "const result: number = I::selected"
    ].join("\n"), 1, { requireCatalogBinder: false });
  }, 30000);
});
