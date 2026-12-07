import { describe, expect, it } from "vitest";
import { queryDslEvaluationResult, type ScalarInspectionSelector } from "@nuinuicad/nui-language";
import { evaluateElementsReference } from "../geometry/evaluationEngine";
import { evaluationResultToPayload } from "../geometry/evaluationPayload";
import { isScalarInspectionSelector, parseScalarInspectionResult } from "./scalarInspection";
import { fixtureFromSource, optionsFor } from "../../test/evaluationParitySupport";

const sourceFor = (ordered: boolean) => [
  "nui 1",
  "const a: number = 100",
  "const b: number = 125",
  ...(ordered ? [
    "for i in range(min: 0, max: 0, step: 1) carry total: number = 0 {",
    "  next total = total + 1",
    "}"
  ] : []),
  "const result: number = abs(a - b)"
].join("\n");

describe("#1939 actual selected scalar evaluation", () => {
  it.each([false, true])("publishes only values produced by the selected subtree (ordered=%s)", ordered => {
    const source = sourceFor(ordered);
    const fixture = fixtureFromSource(source);
    const compiled = fixture.compiled!.doc;
    expect(fixture.compiled!.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
    const options = optionsFor(fixture);
    expect(Boolean(options.bindingVersions?.requiresExecutionOrdering)).toBe(ordered);
    const known = queryDslEvaluationResult(compiled, { line: source.split("\n").length - 1, character: 7 });
    expect(known).not.toBeNull();
    const proof = known!.owner;
    const version = compiled.bindingVersions!.versionsById.get(proof.versionId);
    expect(version?.kind).toBe("declare");
    if (!version || version.kind !== "declare" || !version.initializer) throw new Error("No compiled initializer");
    const canonical = evaluateElementsReference(fixture.elements, options);
    const expectedRoot = { kind: "number", value: 25 };
    expect(canonical.computedScalarBindings?.get(proof.bindingId)).toMatchObject({
      status: "ok", value: expectedRoot
    });
    if (ordered) expect(canonical.computedScalarBindingVersions?.get(proof.versionId)).toMatchObject({
      status: "executed", statementId: proof.statementId, bindingId: proof.bindingId,
      evaluation: { status: "ok", value: expectedRoot }
    });
    expect(evaluationResultToPayload(canonical)).not.toHaveProperty("inspectionResult");

    const rootSpan = { start: 23, end: 33 };
    const address = {
      bindingId: proof.bindingId, sourceOrder: version.sourceOrder, rootSpan,
      targetPath: [], targetSpan: rootSpan
    };
    const selector: ScalarInspectionSelector = ordered
      ? { ...address, mode: "ordered", versionId: proof.versionId, statementId: proof.statementId }
      : { ...address, mode: "ordinary" };
    const inspected = evaluateElementsReference(fixture.elements, { ...options, inspectionSelector: selector });
    const { inspectionResult, ...ordinary } = evaluationResultToPayload(inspected);
    expect(ordinary).toEqual(evaluationResultToPayload(canonical));
    expect(inspectionResult).toMatchObject({
      status: "ok", selector, ownerRoot: expectedRoot, nodes: [
        { path: [], span: { start: 23, end: 33 }, value: expectedRoot },
        { path: [{ role: "argument", index: 0 }], span: { start: 27, end: 32 }, value: { kind: "number", value: -25 } },
        { path: [{ role: "argument", index: 0 }, { role: "left" }], span: { start: 27, end: 28 }, value: { kind: "number", value: 100 } },
        { path: [{ role: "argument", index: 0 }, { role: "right" }], span: { start: 31, end: 32 }, value: { kind: "number", value: 125 } }
      ]
    });

    const argument = { role: "argument", index: 0 } as const;
    const leftOperand = {
      ...selector, targetPath: [argument, { role: "left" as const }], targetSpan: { start: 27, end: 28 }
    };
    const left = evaluateElementsReference(fixture.elements, { ...options, inspectionSelector: leftOperand });
    expect(left.inspectionResult).toMatchObject({
      status: "ok", ownerRoot: expectedRoot, nodes: [
        { path: [], span: { start: 27, end: 28 }, value: { kind: "number", value: 100 } }
      ]
    });
    const stale = { ...leftOperand, targetSpan: { start: 31, end: 32 } };
    const refused = evaluateElementsReference(fixture.elements, { ...options, inspectionSelector: stale });
    expect(refused.inspectionResult).toEqual({ selector: stale, status: "unavailable", reason: "not-provable" });
  });

  it("does not record the unexecuted side of a short circuit", () => {
    const source = "nui 1\nconst left: boolean = false\nconst result: boolean = left and (2 < 3)";
    const fixture = fixtureFromSource(source);
    const compiled = fixture.compiled!.doc;
    expect(fixture.compiled!.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
    const proof = queryDslEvaluationResult(compiled, { line: 2, character: 7 })!.owner;
    const version = compiled.bindingVersions!.versionsById.get(proof.versionId)!;
    const rootSpan = { start: 24, end: 40 };
    const selector: ScalarInspectionSelector = {
      mode: "ordinary", bindingId: proof.bindingId, sourceOrder: version.sourceOrder,
      rootSpan, targetPath: [], targetSpan: rootSpan
    };
    const inspected = evaluateElementsReference(fixture.elements, { ...optionsFor(fixture), inspectionSelector: selector });
    expect(inspected.inspectionResult).toMatchObject({
      status: "ok", nodes: [
        { path: [], span: rootSpan, value: { kind: "boolean", value: false } },
        { path: [{ role: "left" }], span: { start: 24, end: 28 }, value: { kind: "boolean", value: false } }
      ]
    });
  });
});

it("#1939 fails closed for noncanonical selectors or malformed and over-budget results", () => {
  const selector: ScalarInspectionSelector = {
    mode: "ordinary", bindingId: "owner", sourceOrder: 0, rootSpan: { start: 1, end: 4 },
    targetPath: [], targetSpan: { start: 1, end: 4 }
  };
  const node = { path: [], span: selector.targetSpan, value: { kind: "number", value: 0 } };
  const result = { selector, status: "ok", ownerRoot: node.value, nodes: [node] };
  expect(isScalarInspectionSelector(selector)).toBe(true);
  expect(parseScalarInspectionResult(result)).toEqual(result);
  for (const rejected of [
    { ...selector, extra: true },
    { ...selector, rootSpan: { start: -1, end: 4 } },
    { ...selector, targetPath: [{ role: "argument", index: -1 }] },
    { ...selector, targetPath: [{ role: "left", index: 0 }] },
    { ...selector, bindingId: "系".repeat(200_000) }
  ]) expect(isScalarInspectionSelector(rejected)).toBe(false);
  for (const rejected of [
    { ...result, nodes: [] },
    { ...result, nodes: [node, node] },
    { ...result, nodes: [{ ...node, span: { start: 2, end: 4 } }] },
    { ...result, nodes: [{ ...node, value: { kind: "number", value: Infinity } }] },
    { ...result, nodes: [{ ...node, value: { kind: "string", value: "系".repeat(200_000) } }] },
    { ...result, status: "unavailable", reason: "not-provable" }
  ]) expect(parseScalarInspectionResult(rejected)).toBeUndefined();
});
