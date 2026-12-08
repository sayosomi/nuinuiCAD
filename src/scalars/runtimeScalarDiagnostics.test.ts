import { describe, expect, it } from "vitest";
import { compileDslDocument } from "@nuinuicad/nui-language";
import { parseDsl } from "@nuinuicad/nui-language";
import type { BindingId } from "@nuinuicad/nui-language";
import { runtimeScalarDiagnostics, type RuntimeScalarDiagnosticsInput } from "./runtimeScalarDiagnostics";
import type { CadElement } from "../types/geometry";
import type { ScalarEvaluation } from "@nuinuicad/nui-language";

const compile = (source: string) => {
  const parsed = parseDsl(source);
  const assignedStatementIds = new Map(parsed.statements.map((_, index) => [index, `statement:test:${index}`]));
  const compiled = compileDslDocument(source, { assignedStatementIds, preparsed: parsed });
  expect(compiled.document, `must compile:\n${source}`).not.toBeNull();
  return compiled;
};

const bindingIdFor = (compiled: ReturnType<typeof compile>, name: string): BindingId => {
  const binding = compiled.bindingAnalysis!.catalog.bindings.find((item) => item.kind === "typed" && item.name === name);
  if (!binding) throw new Error(`no typed binding named ${name}`);
  return binding.id;
};

const FRESH = { isSourceDirty: false, isEvaluationStale: false };

const baseInput = (
  compiled: ReturnType<typeof compile>,
  computedScalarBindings: RuntimeScalarDiagnosticsInput["computedScalarBindings"],
  freshness = FRESH,
  elements: readonly CadElement[] = []
): RuntimeScalarDiagnosticsInput => ({
  computedScalarBindings,
  bindingAnalysis: compiled.bindingAnalysis!,
  statements: compiled.statements,
  spans: compiled.spans,
  elementIdByStatementIndex: compiled.statementMap!.elementIdByStatementIndex,
  propertySourcesByOccurrenceKey: compiled.propertyBindings ?? new Map(),
  occurrenceKeysByBindingId: compiled.occurrenceKeysByBindingId ?? new Map(),
  numericConsumerReferencesByBindingId: compiled.numericConsumerReferencesByBindingId ?? new Map(),
  elements,
  freshness
});

const errorEvaluation = (issueCode: string): ScalarEvaluation => ({ status: "error", type: { kind: "number" }, issueCode });
const okEvaluation: ScalarEvaluation = { status: "ok", type: { kind: "number" }, value: { kind: "number", value: 1 } };

describe("runtimeScalarDiagnostics", () => {
  it("reports a declaration-level diagnostic for a binding with no property consumer", () => {
    const source = ["nui 1", "const x: number = 1"].join("\n");
    const compiled = compile(source);
    const bindingId = bindingIdFor(compiled, "x");
    const diagnostics = runtimeScalarDiagnostics(
      baseInput(compiled, new Map([[bindingId, errorEvaluation("poisoned-binding")]]))
    );
    expect(diagnostics).toHaveLength(1);
    const [diagnostic] = diagnostics;
    expect(diagnostic.code).toBe("poisoned-binding");
    expect(diagnostic.origin).toBe("runtime");
    expect(diagnostic.exactSpanOnly).toBe(true);
    expect(diagnostic.bindingId).toBe(bindingId);
    expect(diagnostic.navigationTarget).toEqual({ kind: "binding", bindingId });
    expect(diagnostic.runtimeContext).toBeUndefined();
    expect(diagnostic.physicalSpan).toBeDefined();
    const [segment] = diagnostic.physicalSpan!.segments;
    expect(source.slice(segment.from, segment.to)).toBe("x");
  });

  it("reports at the exact property value span instead of the declaration when a live property consumer exists", () => {
    const source = ['nui 1', 'const label: string = "A"', "text T = label(text: label, anchor: none, size: 3)"].join("\n");
    const compiled = compile(source);
    const bindingId = bindingIdFor(compiled, "label");
    const diagnostics = runtimeScalarDiagnostics(
      baseInput(compiled, new Map([[bindingId, errorEvaluation("evaluation-binding-unavailable")]]))
    );
    expect(diagnostics).toHaveLength(1);
    const [diagnostic] = diagnostics;
    expect(diagnostic.navigationTarget?.kind).toBe("property");
    expect(diagnostic.elementId).toBeDefined();
    expect(diagnostic.propertyKey).toBe("text");
    expect(diagnostic.bindingId).toBe(bindingId);
    const [segment] = diagnostic.physicalSpan!.segments;
    expect(source.slice(segment.from, segment.to)).toBe("label");
    // Never both: no declaration-level diagnostic for this same binding.
    expect(diagnostics.some((item) => item.navigationTarget?.kind === "binding")).toBe(false);
  });

  it("reports at the exact numeric property consumer span instead of the declaration", () => {
    const source = [
      "nui 1",
      "const broken: number = 1",
      "point P = coordinate(x: broken, y: 0)"
    ].join("\n");
    const compiled = compile(source);
    const bindingId = bindingIdFor(compiled, "broken");
    const diagnostics = runtimeScalarDiagnostics(
      baseInput(compiled, new Map([[bindingId, errorEvaluation("evaluation-divide-by-zero")]]))
    );
    expect(diagnostics).toHaveLength(1);
    const [diagnostic] = diagnostics;
    expect(diagnostic.navigationTarget?.kind).toBe("property");
    expect(diagnostic.propertyKey).toBe("x");
    expect(diagnostic.line).toBe(3);
    const [segment] = diagnostic.physicalSpan!.segments;
    expect(source.slice(segment.from, segment.to)).toBe("broken");
    expect(diagnostics.some((item) => item.navigationTarget?.kind === "binding")).toBe(false);
  });

  it("falls back to the scalar declaration when its only numeric consumer is a transformation", () => {
    const source = [
      "nui 1",
      "const broken: number = 1",
      "line L = segment(start: (0, 0), end: (20, 0))",
      "move L (from: (0, 0), to: (broken, 10))"
    ].join("\n");
    const compiled = compile(source);
    const bindingId = bindingIdFor(compiled, "broken");
    const transformationBinding = compiled.transformationNumericBindings?.find((candidate) =>
      candidate.binding.references.some((reference) => reference.bindingId === bindingId)
    );
    const recipePlan = compiled.typedDependencyGraph?.transformationPlans.find((plan) =>
      plan.recipeId === transformationBinding?.recipeId
    );
    const diagnostics = runtimeScalarDiagnostics(
      baseInput(compiled, new Map([[bindingId, errorEvaluation("evaluation-divide-by-zero")]]))
    );

    expect(transformationBinding).toMatchObject({
      parameterPath: "endPoint.x",
      binding: { references: [expect.objectContaining({ bindingId })] }
    });
    expect(recipePlan?.scalarPrerequisites).toContain(bindingId);
    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({
      code: "evaluation-divide-by-zero",
      origin: "runtime",
      bindingId,
      line: 2,
      navigationTarget: { kind: "binding", bindingId }
    });
    const [segment] = diagnostics[0]!.physicalSpan!.segments;
    expect(source.slice(segment.from, segment.to)).toBe("broken");
  });

  it("reports one diagnostic per consumer, in source order, when multiple properties reference the same binding", () => {
    const source = [
      "nui 1",
      'const label: string = "A"',
      "text T1 = label(text: label, anchor: none, size: 3)",
      "text T2 = label(text: label, anchor: none, size: 3)"
    ].join("\n");
    const compiled = compile(source);
    const bindingId = bindingIdFor(compiled, "label");
    const diagnostics = runtimeScalarDiagnostics(
      baseInput(compiled, new Map([[bindingId, errorEvaluation("poisoned-binding")]]))
    );
    expect(diagnostics).toHaveLength(2);
    expect(diagnostics.every((diagnostic) => diagnostic.navigationTarget?.kind === "property")).toBe(true);
    expect(diagnostics[0].line).toBeLessThan(diagnostics[1].line);
  });

  it("reports nothing for a binding whose final evaluation is ok", () => {
    const compiled = compile(["nui 1", "const x: number = 1"].join("\n"));
    const bindingId = bindingIdFor(compiled, "x");
    const diagnostics = runtimeScalarDiagnostics(baseInput(compiled, new Map([[bindingId, okEvaluation]])));
    expect(diagnostics).toEqual([]);
  });

  it.each([
    ["dirty source", { isSourceDirty: true, isEvaluationStale: false }],
    ["stale evaluation", { isSourceDirty: false, isEvaluationStale: true }],
    ["both dirty and stale", { isSourceDirty: true, isEvaluationStale: true }]
  ])("returns nothing while %s, even though a fresh error would otherwise be reported", (_label, freshness) => {
    const compiled = compile(["nui 1", "const x: number = 1"].join("\n"));
    const bindingId = bindingIdFor(compiled, "x");
    const diagnostics = runtimeScalarDiagnostics(
      baseInput(compiled, new Map([[bindingId, errorEvaluation("poisoned-binding")]]), freshness)
    );
    expect(diagnostics).toEqual([]);
  });

  it("recovery: an error becomes ok on a later evaluation and leaves no stale diagnostic", () => {
    const compiled = compile(["nui 1", "const x: number = 1"].join("\n"));
    const bindingId = bindingIdFor(compiled, "x");
    const poisoned = runtimeScalarDiagnostics(baseInput(compiled, new Map([[bindingId, errorEvaluation("poisoned-binding")]])));
    expect(poisoned).toHaveLength(1);
    const recovered = runtimeScalarDiagnostics(baseInput(compiled, new Map([[bindingId, okEvaluation]])));
    expect(recovered).toEqual([]);
  });

  it("returns nothing when computedScalarBindings is absent entirely", () => {
    const compiled = compile(["nui 1", "const x: number = 1"].join("\n"));
    expect(runtimeScalarDiagnostics(baseInput(compiled, undefined))).toEqual([]);
  });

  it("skips (fail-closed) a bindingId that no longer resolves against the current statements, without mis-positioning", () => {
    const compiled = compile(["nui 1", "const x: number = 1"].join("\n"));
    const diagnostics = runtimeScalarDiagnostics(
      baseInput(compiled, new Map([["binding:stale-removed" as BindingId, errorEvaluation("poisoned-binding")]]))
    );
    expect(diagnostics).toEqual([]);
  });

  it("preserves geometry builtin runtime context as clone-safe structured data independent of localized wording", () => {
    const compiled = compile(["nui 1", "const x: number = 1"].join("\n"));
    const bindingId = bindingIdFor(compiled, "x");
    const evaluation: ScalarEvaluation = {
      status: "error",
      type: { kind: "number" },
      issueCode: "evaluation-geometry-builtin-disabled",
      context: { kind: "geometryBuiltinTarget", targetElementId: "target-id", pointKey: "center" }
    };
    const namedDiagnostics = runtimeScalarDiagnostics(
      baseInput(compiled, new Map([[bindingId, evaluation]]), FRESH, [{ id: "target-id", name: "Shoulder" } as CadElement])
    );
    const fallbackDiagnostics = runtimeScalarDiagnostics(
      baseInput(compiled, new Map([[bindingId, evaluation]]))
    );
    expect(namedDiagnostics[0]?.message).not.toBe(fallbackDiagnostics[0]?.message);
    expect(namedDiagnostics[0]?.runtimeContext).toEqual({
      kind: "geometryBuiltinTarget",
      targetElementId: "target-id",
      pointKey: "center"
    });
    expect(namedDiagnostics[0]?.presentation).toEqual({
      key: "diagnostic.runtime.evaluation-geometry-builtin-disabled.target",
      parameters: { target: "Shoulder.center", base: "Shoulder" }
    });
    expect(fallbackDiagnostics[0]?.runtimeContext).toEqual(namedDiagnostics[0]?.runtimeContext);
    expect(structuredClone(namedDiagnostics[0])).toEqual(namedDiagnostics[0]);
  });
});

describe("compiler-owned poisoned declaration echoes", () => {
  const source = ["nui 1", "const broken: number = missing", "const valid: number = 1"].join("\n");

  it("removes only the exact diagnosed binding's declaration echo", () => {
    const compiled = compile(source);
    const broken = bindingIdFor(compiled, "broken"), valid = bindingIdFor(compiled, "valid");
    const marks = compiled.bindingIssueDiagnostics!;
    expect(marks).toHaveLength(1);
    expect(marks[0]).toMatchObject({ code: "undefined-binding", bindingId: broken });
    expect(source.slice(marks[0]!.physicalSpan!.segments[0]!.from, marks[0]!.physicalSpan!.segments[0]!.to)).toBe("missing");
    const errors = new Map([[broken, errorEvaluation("poisoned-binding")], [valid, errorEvaluation("poisoned-binding")]]);
    expect(runtimeScalarDiagnostics({ ...baseInput(compiled, errors), bindingIssueDiagnostics: marks }))
      .toMatchObject([{ bindingId: valid, code: "poisoned-binding", navigationTarget: { kind: "binding" } }]);
    expect(runtimeScalarDiagnostics({
      ...baseInput(compiled, new Map([[broken, errorEvaluation("evaluation-divide-by-zero")]])),
      bindingIssueDiagnostics: marks
    })).toMatchObject([{ bindingId: broken, code: "evaluation-divide-by-zero" }]);
  });

  it("does not remove the runtime error if the compiler diagnostic lacks its current exact span", () => {
    const compiled = compile(source);
    const broken = bindingIdFor(compiled, "broken");
    const input = baseInput(compiled, new Map([[broken, errorEvaluation("poisoned-binding")]]));
    const mark = compiled.bindingIssueDiagnostics![0]!;
    const span = mark.physicalSpan!;
    for (const bindingIssueDiagnostics of [
      undefined, [],
      [{ ...mark, physicalSpan: undefined }],
      [{ ...mark, physicalSpan: { ...span, sourceRevision: span.sourceRevision + 1 } }],
      [{ ...mark, physicalSpan: { ...span, segments: [{ from: 12, to: 18 }] } }]
    ]) {
      expect(runtimeScalarDiagnostics({ ...input, bindingIssueDiagnostics }))
        .toMatchObject([{ bindingId: broken, code: "poisoned-binding" }]);
    }
  });

  it("keeps the same-code runtime failure at a live numeric consumer", () => {
    const src = source + "\npoint P = coordinate(x: broken, y: 0)";
    const compiled = compile(src);
    const broken = bindingIdFor(compiled, "broken");
    // The real compiler prunes this invalid numeric consumer. Exercise the
    // projection boundary with a live occurrence from a same-length healthy
    // compile at the same statement and token span, plus the invalid binding's
    // compiler proof. The runtime diagnostic must still use the consumer.
    const healthy = compile(src.replace("missing", "2000000"));
    const consumers = healthy.numericConsumerReferencesByBindingId;
    expect(consumers?.get(broken)).toHaveLength(1);
    const runtime = runtimeScalarDiagnostics({
      ...baseInput(compiled, new Map([[broken, errorEvaluation("poisoned-binding")]])),
      numericConsumerReferencesByBindingId: consumers,
      bindingIssueDiagnostics: compiled.bindingIssueDiagnostics
    });
    expect(runtime).toMatchObject([{ bindingId: broken, code: "poisoned-binding", navigationTarget: { kind: "property" } }]);
    const segment = runtime[0]!.physicalSpan!.segments[0]!;
    expect(segment.from).toBe(src.lastIndexOf("broken"));
  });
});
