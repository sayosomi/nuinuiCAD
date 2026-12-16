import { describe, expect, it } from "vitest";
import { compileCanonicalText, regenerateCanonicalFromModel } from "@nuinuicad/nui-language/document";
import { emptyDocument } from "@nuinuicad/nui-language";
import { sampleElements } from "../test/fixtures/sampleData";
import { evaluateElements } from "./evaluate";
import {
  ScalarOutputDecodeError,
  evaluationPayloadToResult,
  evaluationResultToPayload
} from "./evaluationPayload";
import type { EvaluationPayload } from "./evaluationPayload";

describe("evaluation payload conversion", () => {
  it("round-trips computed geometry, errors, warnings, and id sets", () => {
    const evaluation = evaluateElements(sampleElements, { evaluationLimitIndex: 3 });
    const payload = evaluationResultToPayload(evaluation);
    const roundTrip = evaluationPayloadToResult(payload);

    expect(Array.from(roundTrip.computedGeometry.values())).toEqual(
      Array.from(evaluation.computedGeometry.values())
    );
    expect(roundTrip.preMutationGeometry).toEqual(evaluation.preMutationGeometry);
    expect(roundTrip.geometryMutationExecutions).toEqual(evaluation.geometryMutationExecutions);
    expect(roundTrip.errors).toEqual(evaluation.errors);
    expect(roundTrip.warnings).toEqual(evaluation.warnings);
    expect(roundTrip.evaluatedElementIds).toEqual(evaluation.evaluatedElementIds);
    expect(roundTrip.effectiveVisibleElementIds).toEqual(evaluation.effectiveVisibleElementIds);
    expect(roundTrip.effectiveEnabledElementIds).toEqual(evaluation.effectiveEnabledElementIds);
    expect(roundTrip.effectiveDrawingModifierStrokes).toEqual(evaluation.effectiveDrawingModifierStrokes);
  });

  it("round-trips generated occurrence paths unchanged", () => {
    const evaluation = evaluateElements([
      {
        id: "loop",
        name: "Loop",
        type: "forGroup",
        activity: "visible",
        variableName: "i",
        min: 0,
        max: 1,
        step: 1,
        showGenerated: false
      },
      {
        id: "point",
        name: "Point",
        type: "freePoint",
        activity: "visible",
        parentGroupId: "loop",
        x: 0,
        y: 0
      }
    ]);
    const payload = evaluationResultToPayload(evaluation);

    expect(payload.forGroupGeneratedRows?.map((row) => row.occurrencePath)).toEqual([
      [{ templateForGroupId: "loop", iterationIndex: 0 }],
      [{ templateForGroupId: "loop", iterationIndex: 1 }]
    ]);
    expect(evaluationPayloadToResult(payload).forGroupGeneratedRows).toEqual(
      evaluation.forGroupGeneratedRows
    );
  });

  it("round-trips occurrence-owned geometry value errors without drawable identity", () => {
    const occurrence = { sourceStatementId: "statement:value", instancePath: ["instance:one", "instance:two"] };
    const baseline = evaluationResultToPayload(evaluateElements(sampleElements, { evaluationLimitIndex: 3 }));
    const payload: EvaluationPayload = {
      ...baseline,
      geometryValueErrors: [{
        occurrence,
        message: "Geometry value construction is incompatible with its declared interface type."
      }]
    };

    const result = evaluationPayloadToResult(payload);
    expect(result.geometryValueErrors).toEqual(payload.geometryValueErrors);
    expect(result.geometryValueErrors?.[0]).not.toHaveProperty("elementId");
    expect(evaluationResultToPayload(result).geometryValueErrors).toEqual(payload.geometryValueErrors);
  });

  it("omits an empty geometry value error channel from the JSON payload", () => {
    const payload = evaluationResultToPayload(evaluateElements(sampleElements, { evaluationLimitIndex: 3 }));
    expect(payload.geometryValueErrors).toBeUndefined();
    expect(evaluationPayloadToResult(payload).geometryValueErrors).toEqual([]);
  });

  it("round-trips ordered successful geometry mutation executions", () => {
    const evaluation = evaluateElements([
      { id: "a", name: "A", type: "freePoint", activity: "visible", x: 0, y: 0 },
      { id: "b", name: "B", type: "freePoint", activity: "visible", x: 10, y: 0 },
      {
        id: "line", name: "Line", type: "line", activity: "visible",
        startPoint: { mode: "reference", pointId: "a" },
        endPoint: { mode: "reference", pointId: "b" }
      },
      { id: "reverse", name: "", type: "pathReverse", activity: "visible", targetLineId: "line" }
    ]);
    const payload = evaluationResultToPayload(evaluation);

    expect(payload.geometryMutationExecutions).toEqual([
      { mutationElementId: "reverse", targetElementIds: ["line"] }
    ]);
    expect(evaluationPayloadToResult(payload).geometryMutationExecutions).toEqual(
      evaluation.geometryMutationExecutions
    );
  });

  it("omits an empty effective stroke map from the JSON payload", () => {
    const payload = evaluationResultToPayload(evaluateElements(sampleElements, { evaluationLimitIndex: 3 }));
    expect(payload.effectiveDrawingModifierStrokes).toBeUndefined();
  });

  it("round-trips semantic fixed and theme-role stroke colors", () => {
    const evaluation = evaluateElements([
      { id: "fixed", name: "Fixed", type: "freePoint", activity: "visible", modifierNames: ["Fixed"], x: 0, y: 0 },
      { id: "role", name: "Role", type: "freePoint", activity: "visible", modifierNames: ["Role"], x: 1, y: 0 }
    ], {
      drawingModifiers: [
        { name: "Fixed", widthPx: 2, lineType: "solid", color: { kind: "fixed", hex: "#123456" } },
        { name: "Role", widthPx: 3, lineType: "dotted", color: { kind: "themeRole", role: "warning" } }
      ]
    });
    const payload = evaluationResultToPayload(evaluation);
    expect(payload.effectiveDrawingModifierStrokes).toEqual([
      { elementId: "fixed", stroke: { widthPx: 2, style: "solid", color: { kind: "fixed", hex: "#123456" } } },
      { elementId: "role", stroke: { widthPx: 3, style: "dotted", color: { kind: "themeRole", role: "warning" } } }
    ]);
    expect(evaluationPayloadToResult(payload).effectiveDrawingModifierStrokes).toEqual(
      evaluation.effectiveDrawingModifierStrokes
    );
  });

  it("is absent from the payload when there is no scalarProgram", () => {
    const evaluation = evaluateElements(sampleElements, { evaluationLimitIndex: 3 });
    const payload = evaluationResultToPayload(evaluation);
    expect(payload.computedScalarBindings).toBeUndefined();
    expect(evaluationPayloadToResult(payload).computedScalarBindings).toBeUndefined();
  });

  it("round-trips ok and error computedScalarBindings entries (Task 20)", () => {
    const baseline = regenerateCanonicalFromModel(emptyDocument(), 1, true);
    const compiled = compileCanonicalText(baseline, [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 3, y: 4)",
      "line AB = segment(start: A, end: B, enabled: false)",
      "const dist: number = AB#length",
      "const label: string = \"seam\""
    ].join("\n")).doc;

    const evaluation = evaluateElements(compiled.document!.elements, { scalarProgram: compiled.scalarProgram });
    expect(evaluation.computedScalarBindings?.size).toBe(2);

    const scalar = (name: string) => {
      const binding = compiled.bindingAnalysis?.catalog.bindings.find(candidate => candidate.name === name);
      return binding && evaluation.computedScalarBindings?.get(binding.id);
    };
    expect(scalar("dist")).toMatchObject({ status: "error" });
    expect(scalar("label")).toMatchObject({ status: "ok", value: { kind: "string", value: "seam" } });

    const payload = evaluationResultToPayload(evaluation);
    expect(payload.computedScalarBindings).toHaveLength(2);
    const roundTrip = evaluationPayloadToResult(payload);
    expect(roundTrip.computedScalarBindings).toEqual(evaluation.computedScalarBindings);
  });

  it("fails closed on malformed or duplicate computedScalarBindings output", () => {
    const baseline = evaluationResultToPayload(evaluateElements(sampleElements, { evaluationLimitIndex: 3 }));
    const validEvaluation = {
      status: "ok",
      type: { kind: "number" },
      value: { kind: "number", value: 1 }
    };
    const malformedOutputs: unknown[] = [
      { bindingId: "binding:a", evaluation: validEvaluation },
      [{ bindingId: "", evaluation: validEvaluation }],
      [{ bindingId: "binding:a" }],
      [{ bindingId: "binding:a", evaluation: { status: "ok", type: { kind: "number" }, value: null } }],
      [
        { bindingId: "binding:a", evaluation: validEvaluation },
        { bindingId: "binding:a", evaluation: validEvaluation }
      ]
    ];

    for (const computedScalarBindings of malformedOutputs) {
      expect(() => evaluationPayloadToResult({
        ...baseline,
        computedScalarBindings
      } as unknown as typeof baseline)).toThrow(ScalarOutputDecodeError);
    }
  });

  it("round-trips ordered mutation history and rejects malformed version output", () => {
    const baseline = evaluationResultToPayload(evaluateElements(sampleElements, { evaluationLimitIndex: 3 }));
    const evaluation = {
      status: "ok",
      type: { kind: "number" },
      value: { kind: "number", value: 2 }
    } as const;
    const computedScalarBindingVersions: NonNullable<EvaluationPayload["computedScalarBindingVersions"]> = [
      { versionId: "decl:x", statementId: "decl:x", bindingId: "binding:x", status: "executed", evaluation },
      { versionId: "set:x", statementId: "set:x", bindingId: "binding:x", status: "poisoned", evaluation: { status: "error", type: { kind: "number" }, issueCode: "poisoned-binding", bindingId: "binding:x" } }
    ];
    const payload: EvaluationPayload = {
      ...baseline,
      computedScalarBindingVersions
    };
    const result = evaluationPayloadToResult(payload);
    expect(Array.from(result.computedScalarBindingVersions?.keys() ?? [])).toEqual(["decl:x", "set:x"]);
    expect(() => evaluationPayloadToResult({
      ...payload,
      computedScalarBindingVersions: [computedScalarBindingVersions[0], computedScalarBindingVersions[0]]
    })).toThrow(ScalarOutputDecodeError);
  });
});

it("#2171 rejects malformed or duplicate selected terminal entries without changing normal decoding", () => {
  const baseline = evaluationResultToPayload(evaluateElements(sampleElements));
  const entry = { instanceId: "A", geometry: [] };
  const other = { instanceId: "B", geometry: [] };
  expect(evaluationPayloadToResult({ ...baseline, instanceBaseGeometry: [entry, other, other] }, ["A"])
    .instanceBaseGeometry?.get("A")).toEqual([]);
  expect(evaluationPayloadToResult({ ...baseline, instanceBaseGeometry: [entry, entry] })
    .instanceBaseGeometry?.get("A")).toEqual([]);
  for (const instanceBaseGeometry of [
    undefined, [other], [entry, entry], [{ ...entry, geometry: null }],
    [{ ...entry, geometry: [null] }], [{ ...entry, geometry: [{ kind: "point", elementId: "P", name: "P" }] }],
    [{ ...entry, geometry: [{ kind: "odd", elementId: "P", name: "P", x: 1, y: 2 }] }]
  ]) {
    expect(() => evaluationPayloadToResult({ ...baseline,
      instanceBaseGeometry: instanceBaseGeometry as EvaluationPayload["instanceBaseGeometry"]
    }, ["A"])).toThrow(/selected Module/);
  }
});

it("#2171 enforces the declared shape of every selected geometry kind without tightening ordinary decoding", () => {
  const baseline = evaluationResultToPayload(evaluateElements(sampleElements));
  const identity = { elementId: "P", name: "P" };
  const point = { ...identity, kind: "point" as const, x: 0, y: 0 };
  const endpoints = { start: point, end: point };
  const tangents = { startTangentAngleDeg: null, endTangentAngleDeg: null };
  const center = { center: point, radius: 5, startAngleDeg: 0, sweepAngleDeg: 90 };
  const lineSegment = { kind: "line" as const, ...endpoints, length: 0 };
  const path = { ...identity, ...tangents, start: null, end: null, length: 0, closed: true,
    segments: [lineSegment] };
  const choice = [
    [point, "x"],
    [{ ...identity, ...endpoints, ...tangents, kind: "line", length: 0,
      startPointId: null, endPointId: null, startAngleDeg: null, endAngleDeg: null }, "startAngleDeg"],
    [{ ...identity, ...endpoints, ...center, kind: "arcLine", centerPointId: null, endAngleDeg: 90,
      startTangentAngleDeg: 90, endTangentAngleDeg: 180, length: 8 }, "centerPointId"],
    [{ ...identity, ...tangents, kind: "bezierCurve", startPointId: null, endPointId: null,
      intermediatePointIds: [], intermediateSlotIds: [], length: 0, startHandleAngleDeg: 0, endHandleAngleDeg: 0,
      startHandleLength: 0, endHandleLength: 0, segments: [{ ...endpoints, startPointId: null, endPointId: null,
        control1: { x: 0, y: 0 }, control2: { x: 0, y: 0 } }] }, "intermediateSlotIds"],
    [{ ...path, ...endpoints, kind: "polyline" }, "startTangentAngleDeg"],
    [{ ...path, kind: "offsetLine", baseLineIds: ["P"] }, "baseLineIds"],
    [{ ...path, kind: "joinedPath", pathIds: ["P"],
      extractionStations: { left: { segmentIndex: 0, t: 0 }, right: { segmentIndex: 0, t: 1 } }
    }, "extractionStations"],
    [{ ...identity, kind: "text", text: "one", anchor: null, fontSize: 5, angleDeg: 0 }, "angleDeg"],
    [{ ...identity, kind: "image", sourcePath: "pattern.png", origin: point, naturalWidthPx: 100,
      naturalHeightPx: 100, sourceDpi: 72, targetPixelsPerMm: 11, scale: 1, angleDeg: 0, mirrorX: false,
      widthMm: 100, heightMm: 100 }, "mirrorX"]
  ] as const satisfies readonly (readonly [import("./evaluationTypes").ComputedGeometry, string])[];
  for (const [geometry, key] of choice) {
    const valid: EvaluationPayload = { ...baseline, instanceBaseGeometry: [{ instanceId: "Chosen", geometry: [geometry] }] };
    expect(evaluationPayloadToResult(valid, ["Chosen"]).instanceBaseGeometry?.get("Chosen")).toEqual([geometry]);
    const malformed: EvaluationPayload = {
      ...valid,
      instanceBaseGeometry: [{ instanceId: "Chosen", geometry: [{ ...geometry, [key]: { invalid: true } }] }]
    };
    expect(() => evaluationPayloadToResult(malformed, ["Chosen"])).toThrow(/selected Module/);
    expect(evaluationPayloadToResult(malformed).instanceBaseGeometry?.get("Chosen")).toHaveLength(1);
    expect(evaluationPayloadToResult({ ...malformed, instanceBaseGeometry: [
      ...malformed.instanceBaseGeometry ?? [], { instanceId: "Other", geometry: [] }
    ] }, ["Other"]).instanceBaseGeometry?.get("Other")).toEqual([]);
  }
});

describe("#2468 local-range inspection transport", () => {
  const selector = {
    ownerElementId: "loop", ownerStatementId: "loop", scopeId: "for:loop", iterationBindingId: "binding:iteration:loop",
    requiresExecutionOrdering: false, selected: { kind: "binder" as const }
  };
  const row = (ordinal: number) => ({
    route: "generic" as const, terminal: "retired" as const, ordinal, binder: ordinal + 5, nodes: 2,
    value: { kind: "number" as const, value: ordinal + 5 }
  });
  const inspection = { selector, status: "complete" as const, unreached: false, failed: false, nodeCount: 4, rows: [row(0), row(1)] };
  const ordinary = () => evaluationResultToPayload(evaluateElements([]));

  it("round-trips observed rows without adding an inspection field to ordinary evaluations", () => {
    const payload = ordinary();
    expect(evaluationPayloadToResult(payload)).not.toHaveProperty("localLoopInspectionResult");
    const parsed = evaluationPayloadToResult(JSON.parse(JSON.stringify({ ...payload, localLoopInspectionResult: inspection })));
    expect(parsed.localLoopInspectionResult).toEqual(inspection);
    expect(evaluationResultToPayload(parsed).localLoopInspectionResult).toEqual(inspection);
  });

  it.each([
    { ...inspection, extra: true },
    { ...inspection, selector: { ...selector, scopeId: "for:other" } },
    { ...inspection, selector: { ...selector, selected: { kind: "binder", bindingId: "elsewhere" } } },
    { ...inspection, failed: true },
    { ...inspection, rows: [row(0), row(0)] },
    { ...inspection, rows: [{ ...row(0), nodes: 1 }] },
    { ...inspection, nodeCount: 20001 },
    { ...inspection, nodeCount: 3 },
    { ...inspection, rows: [row(1)] },
    { ...inspection, rows: [{ ...row(0), terminal: "committed" }] },
    { ...inspection, rows: [{ ...row(0), route: "ordered", terminal: "committed" }] },
    { ...inspection, rows: [{ ...row(0), value: { kind: "number", value: 99 } }] },
    { ...inspection, rows: Array.from({ length: 1001 }, (_, index) => row(index)) },
    {
      ...inspection,
      selector: { ...selector, selected: {
        kind: "const-name", bindingId: "binding:v", statementId: "v", valueType: "string", sourceOrder: 3,
        rootSpan: { start: 0, end: 4 }, targetSpan: { start: 0, end: 4 }, targetPath: []
      } },
      rows: [{ ...row(0), value: { kind: "string", value: "縫".repeat(350_000) } }]
    }
  ])("withholds bad inspection evidence without changing ordinary evaluation (%#)", localLoopInspectionResult => {
    const payload = ordinary();
    const decoded = evaluationPayloadToResult({ ...payload, localLoopInspectionResult } as EvaluationPayload);
    expect(decoded).toEqual(evaluationPayloadToResult(payload));
  });
});
