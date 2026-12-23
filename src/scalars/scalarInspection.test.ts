import { describe, expect, it, vi } from "vitest";
import { queryDslTransformationNumericEvaluationResult, queryDslDrawableNumericLiteralEvaluationResult, queryDslDrawableNumericEvaluationResult, queryDslEvaluationResult, type ScalarInspectionSelector } from "@nuinuicad/nui-language";
import { evaluateElementsReference } from "../geometry/evaluationEngine";
import { evaluationResultToPayload } from "../geometry/evaluationPayload";
import { createLazyScalarProgramEvaluator } from "./declarationEvaluator";
import * as inspection from "./scalarInspection";
import { isScalarInspectionSelector, parseScalarInspectionResult, sameScalarInspectionSelector } from "./scalarInspection";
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

it("#1943 TypeScript move uses the assigned value and retained stage, without changing normal evaluation", () => {
  const rows = ["nui 1", "const factor: number = 2", "line L = segment(start: (0, 0), end: (2, 0))",
    "move L (from: (0, 0), to: (3, 0), scale: factor + 1)",
    "move L (from: (0, 0), to: (20, 0), scale: factor)"];
  const fixture = fixtureFromSource(rows.join("\n"), true);
  const query = (selected: string) => queryDslTransformationNumericEvaluationResult(fixture.compiled!.doc,
    { line: 3, character: rows[3]!.indexOf(selected) })!.selector;
  const options = optionsFor(fixture);
  const noSelector = evaluateElementsReference(fixture.elements, options);
  expect(noSelector.errors).toEqual([]);
  expect(noSelector.inspectionResult).toBeUndefined();
  for (const [selected, expected] of [["factor", 2], ["+", 3], ["1", 1]] as const) {
    const selector = query(selected);
    const { inspectionResult, ...normal } = evaluateElementsReference(fixture.elements, { ...options, inspectionSelector: selector });
    expect(inspectionResult).toMatchObject({ selector, status: "ok", ownerRoot: { kind: "number", value: 3 },
      nodes: expect.arrayContaining([{ path: [], span: selector.targetSpan, value: { kind: "number", value: expected } }]) });
    expect(normal).toEqual(noSelector);
  }
  const selector = query("+");
  const wrongOwner = { ...selector, targets: [{ ownerId: "another-line", stagePath: [] }] } as const;
  const mismatched = evaluateElementsReference(fixture.elements, { ...options, inspectionSelector: wrongOwner });
  expect(mismatched.inspectionResult?.status).toBe("unavailable");
});

it.each([
  ["failed materialized scale", "const n: number = 0", "move L (from: (0, 0), to: (2, 0), scale: n)", []],
  ["later failure removes the target", "const n: number = 2", "move L (from: (0, 0), to: (2, 0), scale: n)",
    ["move L (from: (0, 0), to: (10, 0), scale: 0)"]]
] as const)("#1943 withholds a syntactically selected move when %s", (_name, declaration, clause, after) => {
  const fixture = fixtureFromSource(["nui 1", declaration, "line L = segment(start: (0, 0), end: (2, 0))", clause, ...after].join("\n"), true);
  const selector = queryDslTransformationNumericEvaluationResult(fixture.compiled!.doc,
    { line: 3, character: clause.lastIndexOf("n") })!.selector;
  const options = optionsFor(fixture);
  const producer = vi.spyOn(inspection, "createScalarInspectionCapture");
  try {
    expect(evaluateElementsReference(fixture.elements, options).inspectionResult).toBeUndefined();
    expect(producer).not.toHaveBeenCalled();
    const result = evaluateElementsReference(fixture.elements, { ...options, inspectionSelector: selector }).inspectionResult;
    expect(result).toMatchObject({ selector, status: "unavailable" });
    expect(producer).toHaveBeenCalledTimes(1);
  } finally {
    producer.mockRestore();
  }
});

it("#1943 distinguishes a written numeric identity from a skipped invocation", () => {
  const clause = "move L (from: (0, 0), to: (0, 0), scale: n)";
  const fixture = fixtureFromSource(["nui 1", "const n: number = 1", "line L = segment(start: (0, 0), end: (2, 0))", clause].join("\n"), true);
  const selector = queryDslTransformationNumericEvaluationResult(fixture.compiled!.doc,
    { line: 3, character: clause.lastIndexOf("n") })!.selector;
  const options = optionsFor(fixture);
  const active = evaluateElementsReference(fixture.elements, { ...options, inspectionSelector: selector });
  expect(active.inspectionResult).toMatchObject({ selector, status: "ok", ownerRoot: { kind: "number", value: 1 } });
  const disabled = options.transformationRecipes!.map(recipe => ({ ...recipe, enabled: false }));
  const skipped = evaluateElementsReference(fixture.elements, { ...options, transformationRecipes: disabled, inspectionSelector: selector });
  expect(skipped.inspectionResult).toMatchObject({ selector, status: "unavailable" });
});

it("#1943 closes transformation selector shape, stage, ordered target and exact wire echo", () => {
  const selector = {
    mode: "transformation", ownerKind: "transformationNumeric", recipeId: "move-id", sourceStatementId: "move-id",
    sourceStatementIndex: 3, sourceOrder: 3, construction: "move", stageName: "$prefix:3",
    targets: [{ ownerId: "authored-line-id", stagePath: [] }],
    parameterPath: "startPoint.x", parameterKey: "startPoint:x",
    rootSpan: { start: 0, end: 4 }, targetSpan: { start: 0, end: 4 }, targetPath: []
  } as const;
  expect(isScalarInspectionSelector(selector)).toBe(true);
  for (const wrong of [
    { recipeId: "different" }, { sourceOrder: 4 }, { stageName: "$prefix:4" },
    { parameterKey: "startPoint:y" }, { construction: "extend" },
    { targets: [...selector.targets, ...selector.targets] },
    { targets: [{ ownerId: "authored-line-id", stagePath: ["base"] }] },
    { targets: [{ ownerId: "authored-line-id", stagePath: [], endpointKey: "start" }] },
    { targetPath: [{ role: "index" }] }
  ]) expect(isScalarInspectionSelector({ ...selector, ...wrong })).toBe(false);
  if (!isScalarInspectionSelector(selector)) throw new Error("missing wire owner");
  const echoed = JSON.parse(JSON.stringify(selector)) as unknown;
  if (!isScalarInspectionSelector(echoed)) throw new Error("echo did not retain the owner");
  expect(sameScalarInspectionSelector(selector, echoed)).toBe(true);
  const forged = { ...selector, targets: [{ ownerId: "other-line", stagePath: [] }] } as const;
  expect(isScalarInspectionSelector(forged)).toBe(true);
  if (!isScalarInspectionSelector(forged)) throw new Error("expected a structurally valid alternate owner");
  expect(sameScalarInspectionSelector(selector, forged)).toBe(false);
});

it("#2155 closes the declaration-only index role and rejects malformed or duplicate rows", () => {
  const rootSpan = { start: 0, end: 8 }, indexSpan = { start: 6, end: 7 };
  const selector = {
    mode: "ordered", bindingId: "binding", statementId: "stmt", versionId: "version", sourceOrder: 3,
    rootSpan, targetSpan: indexSpan, targetPath: [{ role: "index" }]
  } as const;
  expect(isScalarInspectionSelector(selector)).toBe(true);
  expect(isScalarInspectionSelector({ ...selector, targetPath: [{ role: "index", index: 0 }] })).toBe(false);
  expect(isScalarInspectionSelector({ ...selector, targetPath: [{ role: "index", extra: true }] })).toBe(false);
  expect(isScalarInspectionSelector({
    mode: "ordinary", bindingId: "binding", sourceOrder: 3, rootSpan,
    targetSpan: indexSpan, targetPath: selector.targetPath
  })).toBe(false);
  expect(isScalarInspectionSelector({
    mode: "ordered", ownerKind: "drawableNumeric", elementId: "shape", parameterKey: "x",
    rootSpan, targetSpan: indexSpan, targetPath: selector.targetPath
  })).toBe(false);
  const addressed = { ...selector, targetPath: [], targetSpan: rootSpan };
  const value = { kind: "number" as const, value: 7 };
  const rows = [{ path: [], span: rootSpan, value }, { path: [{ role: "index" }], span: indexSpan, value }];
  const capture = { selector: addressed, status: "ok", ownerRoot: value, nodes: rows };
  expect(parseScalarInspectionResult(capture)).toBeDefined();
  expect(parseScalarInspectionResult({ ...capture, nodes: [...rows, rows[1]] })).toBeUndefined();
  expect(parseScalarInspectionResult({
    ...capture, nodes: [rows[0], { ...rows[1], path: [{ role: "index", index: 0 }] }]
  })).toBeUndefined();
});

it("#2155 checks exact length provenance and excludes collection roots from ordinary and drawable capture", () => {
  const fixture = fixtureFromSource([
    "nui 1", "const items: number[] = [2, 7]", "const count: number = items.length",
    "const read: number = items[1]", "point Guide = coordinate(x: 1, y: 0)"
  ].join("\n"), true);
  const doc = fixture.compiled!.doc;
  const count = queryDslEvaluationResult(doc, { line: 2, character: 28 })!;
  const read = queryDslEvaluationResult(doc, { line: 3, character: 21 })!;
  const length = count.authored!.node;
  const index = read.authored!.node;
  if (length.kind !== "geometryProperty" || index.kind !== "collectionIndex") throw new Error("missing actual array nodes");
  const elements = new Map(fixture.elements.map(element => [element.id, element]));
  const id = fixture.elements.find(element => element.name === "Guide")!.id;
  for (const [target, root] of [[count, length], [read, index]] as const) {
    const ordered = target.selector!;
    expect(ordered).toMatchObject({ mode: "ordered", targetPath: [] });
    expect(inspection.createScalarInspectionCapture(ordered, elements).frame(ordered, root)).toBeDefined();
    const address = { rootSpan: root.span, targetSpan: root.span, targetPath: [] };
    const ordinary = { ...address, mode: "ordinary", bindingId: ordered.bindingId,
      sourceOrder: ordered.sourceOrder } as const;
    expect(inspection.createScalarInspectionCapture(ordinary, elements).frame(ordinary, root)).toBeUndefined();
    const drawable = { ...address, ownerKind: "drawableNumeric", mode: "ordered", elementId: id, parameterKey: "y" } as const;
    const capture = inspection.createScalarInspectionCapture(drawable, elements);
    expect(capture.beginDrawableAttempt(id)).toBe(true);
    expect(capture.frame(drawable, root)).toBeUndefined();
    const clean = inspection.createScalarInspectionCapture(drawable, elements);
    expect(clean.beginDrawableAttempt(id)).toBe(true);
    expect(clean.frame(drawable, { kind: "numberLiteral", type: { kind: "number" }, value: 2, span: root.span }))
      .toBeDefined();
  }
  const selector = count.selector!;
  for (const patch of [{ collectionValueId: "" }, { elementId: id }, { stagePath: [] },
    { geometryValueBinderId: "binder" }, { collectionLength: -1 }, { targetSourceOrder: -1 },
    { property: "x" }]) {
    expect(inspection.createScalarInspectionCapture(selector, elements).frame(selector, { ...length, ...patch })).toBeUndefined();
  }
});

it("#2158 requires the enclosing actual absent witness before reporting a selected fallback", () => {
  const source = ["nui 1", "const items: number[]? = none", "const result: number = items?.length ?? 17"];
  const fixture = fixtureFromSource(source.join("\n"), true);
  const doc = fixture.compiled!.doc;
  const selected = queryDslEvaluationResult(doc, { line: 2, character: source[2]!.lastIndexOf("17") })!;
  const selector = selected.selector!;
  if (selector.mode !== "ordered") throw new Error("missing exact ordered capture");
  const root = doc.bindingVersions!.versionsById.get(selector.versionId)!.initializer!;
  if (root.kind !== "binary" || root.left.kind !== "optionalMember") throw new Error("missing coalesce witness");
  const optional = { kind: "optional", valueType: { kind: "number" } } as const;
  const number = { kind: "number" } as const;
  const absent = { status: "ok", type: optional, value: { kind: "none" } } as const;
  const present = { status: "ok", type: optional, value: { kind: "number", value: 17 } } as const;
  const result = { status: "ok", type: number, value: { kind: "number", value: 17 } } as const;
  const wrong = { ...result, type: { kind: "optional", valueType: { kind: "boolean" } }, value: { kind: "boolean", value: false } } as const;
  const failed = { status: "error", type: optional, issueCode: "evaluation-collection-index-unavailable" } as const;
  for (const [observations, ok] of [
    [[absent], true], [[], false], [[present], false], [[absent, absent], false], [[wrong], false], [[failed], false]
  ] as const) {
    const frame = inspection.createScalarInspectionCapture(selector).frame(selector, root);
    expect(frame).toBeDefined();
    for (const observation of observations) frame!.observe(root.left, observation);
    frame!.observe(root.right, result);
    frame!.observe(root, result);
    const captured = frame!.finish(result);
    expect(captured?.status === "ok" ? captured.nodes : null).toEqual(ok
      ? [{ path: [], span: root.right.span, value: result.value }] : null);
  }
  const wrongOwner = { ...selector, bindingId: "module-binding:local" };
  expect(inspection.createScalarInspectionCapture(wrongOwner).frame(wrongOwner, root)).toBeUndefined();
  for (const left of [
    { ...root.left, target: null }, { ...root.left, operatorSpan: root.left.memberSpan },
    { ...root.left, target: { kind: "collectionLength" as const, collectionValueId: "",
      collectionLength: 2, targetSourceOrder: 0 } }
  ]) expect(inspection.createScalarInspectionCapture(selector).frame(selector, { ...root, left })).toBeUndefined();
});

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

it.each([false, true])("#1939 only executes one selected TypeScript observer, with no ordinary no-selector capture (%s)", ordered => {
  const fixture = fixtureFromSource(sourceFor(ordered));
  const options = optionsFor(fixture);
  const compiled = fixture.compiled!.doc;
  const proof = queryDslEvaluationResult(compiled, { line: sourceFor(ordered).split("\n").length - 1, character: 7 })!.owner;
  const version = compiled.bindingVersions!.versionsById.get(proof.versionId)!;
  const address = {
    bindingId: proof.bindingId, sourceOrder: version.sourceOrder, rootSpan: { start: 23, end: 33 },
    targetPath: [], targetSpan: { start: 23, end: 33 }
  };
  const selector: ScalarInspectionSelector = ordered
    ? { ...address, mode: "ordered", versionId: proof.versionId, statementId: proof.statementId }
    : { ...address, mode: "ordinary" };
  const create = inspection.createScalarInspectionCapture;
  const observed: number[] = [];
  const startedOwners: string[] = [];
  const promotions: boolean[] = [];
  const spy = vi.spyOn(inspection, "createScalarInspectionCapture").mockImplementation(input => {
    const producer = create(input);
    return {
      ...producer,
      frame: (owner, node) => {
        const frame = producer.frame(owner, node);
        if (!frame) return undefined;
        startedOwners.push("bindingId" in owner ? owner.bindingId : "elementId" in owner ? owner.elementId : owner.recipeId);
        return {
          ...frame, observe: (actual, evaluation) => {
            observed.push(actual.span.start);
            frame.observe(actual, evaluation);
          }
        };
      },
      accept: (frame, stable) => {
        promotions.push(stable);
        producer.accept(frame, stable);
      },
      result: producer.result
    };
  });
  try {
    expect(evaluateElementsReference(fixture.elements, options).inspectionResult).toBeUndefined();
    expect(spy).not.toHaveBeenCalled();
    const result = evaluateElementsReference(fixture.elements, { ...options, inspectionSelector: selector }).inspectionResult;
    expect(result?.status).toBe("ok");
    expect(startedOwners).toEqual([proof.bindingId]);
    expect(observed).toEqual([27, 31, 27, 23]);
    expect(promotions).toEqual([true]);
  } finally {
    spy.mockRestore();
  }
});

it("#1939 TypeScript discards transient frames before retrying the same selected owner", () => {
  const source = [
    "nui 1", "point P = coordinate(x: 17, y: 0)",
    "const input: number = P#x", "const result: number = input"
  ].join("\n");
  const fixture = fixtureFromSource(source, true);
  expect(fixture.compiled!.diagnostics.filter(d => d.severity === "error")).toEqual([]);
  const compiled = fixture.compiled!.doc;
  const proof = queryDslEvaluationResult(compiled, { line: 3, character: 7 })!.owner;
  const version = compiled.bindingVersions!.versionsById.get(proof.versionId)!;
  const rootSpan = { start: 23, end: 28 };
  const selector: ScalarInspectionSelector = {
    mode: "ordinary", bindingId: proof.bindingId, sourceOrder: version.sourceOrder,
    rootSpan, targetPath: [], targetSpan: rootSpan
  };
  const capture = inspection.createScalarInspectionCapture(selector);
  const promote = vi.spyOn(capture, "accept");
  const now = vi.fn().mockReturnValueOnce({
    status: "error", type: { kind: "number" }, issueCode: "evaluation-geometry-property-unavailable"
  }).mockReturnValue({ status: "ok", type: { kind: "number" }, value: { kind: "number", value: 17 } });
  const resolver = createLazyScalarProgramEvaluator(compiled.scalarProgram!, now, undefined, undefined, undefined, undefined, capture);
  const first = resolver.resolve(proof.bindingId);
  expect(first.status).toBe("error");
  expect(capture.result(first)?.status).toBe("unavailable");
  expect(promote.mock.calls.map(call => call[1])).toEqual([false]);
  const next = resolver.resolve(proof.bindingId);
  const result = capture.result(next);
  expect(result?.status).toBe("ok");
  if (result?.status === "ok") expect(result.nodes.map(row => row.value.value)).toEqual([17]);
  expect(promote.mock.calls.map(call => call[1])).toEqual([false, true]);
  resolver.resolve(proof.bindingId);
  expect(now).toHaveBeenCalledTimes(2);
  expect(promote).toHaveBeenCalledTimes(2);
});

it("#1939 a deep but valid binary chain is evaluated canonically even when full inspection exceeds its byte budget", () => {
  const source = "nui 1\nconst result: number = " + Array.from({ length: 300 }, () => "1").join(" + ");
  const fixture = fixtureFromSource(source);
  expect(fixture.compiled!.diagnostics.filter(d => d.severity === "error")).toEqual([]);
  const compiled = fixture.compiled!.doc;
  const proof = queryDslEvaluationResult(compiled, { line: 1, character: 7 })!.owner;
  const version = compiled.bindingVersions!.versionsById.get(proof.versionId)!;
  const rootSpan = { start: 23, end: 23 + 4 * 300 - 3 };
  const selector: ScalarInspectionSelector = {
    mode: "ordinary", bindingId: proof.bindingId, sourceOrder: version.sourceOrder,
    rootSpan, targetPath: [], targetSpan: rootSpan
  };
  const result = evaluateElementsReference(fixture.elements, { ...optionsFor(fixture), inspectionSelector: selector });
  expect(result.computedScalarBindings?.get(proof.bindingId)).toMatchObject({ status: "ok", value: { value: 300 } });
  expect(result.inspectionResult).toEqual({ selector, status: "unavailable", reason: "not-provable" });
});

it("#1939 applies the conservative UTF-16 JSON bound to argument paths, selector echo, and escaped values", () => {
  const budget = (item: unknown): number => {
    if (typeof item === "string") return 2 + 6 * item.length;
    if (typeof item === "number") return 32;
    if (item === true) return 4;
    if (item === false) return 5;
    if (item === null) return 4;
    if (Array.isArray(item)) return 2 + Math.max(0, item.length - 1) + item.reduce((size, child) => size + budget(child), 0);
    const entries = Object.entries(item as object);
    return 2 + Math.max(0, entries.length - 1) +
      entries.reduce((size, [key, child]) => size + budget(key) + 1 + budget(child), 0);
  };
  const cap = 1_048_576;
  const span = { start: 1, end: 4 };
  const address: ScalarInspectionSelector = {
    mode: "ordinary", bindingId: "owner", sourceOrder: 1, rootSpan: span, targetPath: [], targetSpan: span
  };
  const role = { role: "argument", index: 0 } as const;
  expect(budget(role)).toBe(145);
  const depth = Math.floor((cap - budget(address) + 1) / (budget(role) + 1));
  const roles = (count: number) => ({ ...address, targetPath: Array(count).fill(role) });
  expect(budget(roles(depth))).toBeLessThanOrEqual(cap);
  expect(budget(roles(depth + 1))).toBeGreaterThan(cap);
  expect(isScalarInspectionSelector(roles(depth))).toBe(true);
  expect(isScalarInspectionSelector(roles(depth + 1))).toBe(false);

  // Include a long, escaped ID to distinguish conservative echo accounting
  // from counting the actual serialized selector length.
  const selector = { ...address, bindingId: 'e"\\'.repeat(4_000) };
  const resultFor = (text: string) => {
    const value = { kind: "string", value: text } as const;
    return { selector, status: "ok", ownerRoot: value, nodes: [{ path: [], span, value }] };
  };
  const max = Math.floor((cap - budget(resultFor(""))) / 12);
  for (const count of [max, max + 1]) {
    const text = "\n".repeat(count);
    const envelope = resultFor(text);
    expect(budget(envelope) <= cap).toBe(count === max);
    expect(new TextEncoder().encode(JSON.stringify(envelope)).length).toBeLessThan(cap);
    const captured = inspection.createScalarInspectionCapture(selector);
    const node = { kind: "stringLiteral", span, type: { kind: "string" }, value: text } as const;
    const evaluated = { status: "ok", type: { kind: "string" }, value: envelope.ownerRoot } as const;
    const frame = captured.frame(selector, node)!;
    frame.observe(node, evaluated);
    captured.accept(frame, true);
    if (count === max) {
      expect(captured.result(evaluated)).toEqual(envelope);
      expect(parseScalarInspectionResult(envelope)).toEqual(envelope);
    } else {
      expect(captured.result(evaluated)?.status).toBe("unavailable");
      expect(parseScalarInspectionResult(envelope)).toBeUndefined();
    }
  }
});

it("#2149 admits the exact immutable occurrence only and never indexes it as a scalar child", () => {
  const lines = [
    "nui 1",
    "const xform: point = coordinate(x: 3, y: 4)",
    "point Base = coordinate(x: 0, y: 0)",
    "const value: number = distance(Base, xform)"
  ];
  const fixture = fixtureFromSource(lines.join("\n"));
  const target = queryDslEvaluationResult(fixture.compiled!.doc, { line: 3, character: 25 })!;
  const selector = target.selector!;
  const root = target.authored?.node;
  if (root?.kind !== "call") throw new Error("Expected authored geometry call");
  const [first, second] = root.args;
  if (!first || second?.kind !== "geometryReference" || second.target?.kind !== "geometryValue") {
    throw new Error("Expected compiler-resolved immutable geometry");
  }
  const owner = { ...target.owner, sourceOrder: selector.sourceOrder };
  const elements = new Map(fixture.elements.map(element => [element.id, element]));
  const capture = () => inspection.createScalarInspectionCapture(selector, elements);
  expect(capture().frame(owner, root)).toBeDefined();
  const wrongChild: ScalarInspectionSelector = { ...selector, targetPath: [{ role: "argument", index: 1 }] };
  expect(inspection.createScalarInspectionCapture(wrongChild, elements).frame(owner, root)).toBeUndefined();
  const actual = second.target;
  for (const occurrence of [
    { ...actual.occurrence, sourceStatementId: "different-owner" },
    { ...actual.occurrence, instancePath: ["module"] },
    { ...actual.occurrence, mappedMemberIndex: 0 },
    { ...actual.occurrence, runtimeGeneration: 1 }
  ]) {
    expect(capture().frame(owner, { ...root, args: [first, { ...second, target: { ...actual, occurrence } }] }))
      .toBeUndefined();
  }
  expect(capture().frame(owner, { ...root, args: [first, { ...second, target: { ...actual, stagePath: ["base"] } }] }))
    .toBeUndefined();
  expect(capture().frame(owner, { ...root, args: [first, { ...second, target: null }] })).toBeUndefined();
  expect(capture().frame({ ...owner, sourceOrder: owner.sourceOrder + 1 }, root)).toBeUndefined();
});

it.each([false, true])("#2148 observes the selected typed coordinate after its real ordinary attempt (ordered=%s)", ordered => {
  const source = [
    "nui 1",
    "const n: number = 2",
    ...(ordered ? ["for i in range(min: 0, max: 0, step: 1) carry total: number = 0 {", "  next total = total + 1", "}"] : []),
    "namespace G {",
    "  point P = coordinate(x: n + 3, y: n * 4)",
    "  point Q = coordinate(x: n + 3, y: n * 4)",
    "}"
  ].join("\n");
  const fixture = fixtureFromSource(source);
  const doc = fixture.compiled!.doc;
  expect(fixture.compiled!.diagnostics.filter(d => d.severity === "error")).toEqual([]);
  const options = optionsFor(fixture);
  const line = source.split("\n").findIndex(text => text.includes("point P"));
  const at = (expression: string, plus: number) =>
    queryDslDrawableNumericEvaluationResult(doc, { line, character: source.split("\n")[line]!.indexOf(expression) + plus })!.selector;
  const x = at("n + 3", 2);
  const y = at("n * 4", 4);
  expect(x.mode).toBe(ordered ? "ordered" : "ordinary");
  const base = evaluateElementsReference(fixture.elements, options);
  expect(base.computedGeometry.get(x.elementId)).toMatchObject({ kind: "point", x: 5, y: 8 });
  expect(base.inspectionResult).toBeUndefined();
  const run = (inspectionSelector: ScalarInspectionSelector) =>
    evaluateElementsReference(fixture.elements, { ...options, inspectionSelector }).inspectionResult;
  expect(run(x)).toMatchObject({ selector: x, status: "ok", ownerRoot: { kind: "number", value: 5 },
    nodes: [{ value: { kind: "number", value: 5 } }, { value: { kind: "number", value: 2 } }, { value: { kind: "number", value: 3 } }] });
  expect(run(y)).toMatchObject({ selector: y, status: "ok", ownerRoot: { kind: "number", value: 8 },
    nodes: [{ path: [], span: { start: 4, end: 5 }, value: { kind: "number", value: 4 } }] });
  expect(run({ ...x, elementId: "retired" })).toMatchObject({ status: "unavailable" });
  expect(run({ ...x, mode: ordered ? "ordinary" : "ordered" })).toMatchObject({ status: "unavailable" });
  expect(run({ ...y, targetSpan: { start: 0, end: 1 } })).toMatchObject({ status: "unavailable" });
  expect(isScalarInspectionSelector({ ...x, bindingId: "invented", sourceOrder: 0 })).toBe(false);
  expect(isScalarInspectionSelector({ ...x, parameterKey: "radius" })).toBe(false);
  expect(isScalarInspectionSelector({ ...x, targetPath: Array.from({ length: 20_000 }, () => ({ role: "left" })) })).toBe(false);
  expect(isScalarInspectionSelector({ ...x, elementId: "🧵".repeat(262_145) })).toBe(false);
});

it("#2148 counts a selected attempt even if it exits before an observer frame is requested", () => {
  const source = "nui 1\nconst n: number = 2\npoint A = coordinate(x: n + 3, y: 7)";
  const fixture = fixtureFromSource(source);
  const target = queryDslDrawableNumericEvaluationResult(fixture.compiled!.doc, {
    line: 2, character: source.split("\n")[2]!.indexOf("+")
  })!;
  const { selector } = target;
  const owner = { elementId: selector.elementId, parameterKey: selector.parameterKey };
  const elements = new Map(fixture.elements.map(element => [element.id, element]));
  const observed = { status: "ok", type: { kind: "number" }, value: { kind: "number", value: 5 } } as const;
  const capture = inspection.createScalarInspectionCapture(selector, elements);
  expect(capture.beginDrawableAttempt("unrelated")).toBe(false);
  expect(capture.beginDrawableAttempt(selector.elementId)).toBe(true);
  const root = target.authored.node;
  if (root.kind !== "binary") throw new Error("expected actual typed x root");
  const frame = capture.frame(owner, root)!;
  expect(frame).toBeDefined();
  frame.observe(root.left, { ...observed, value: { kind: "number", value: 2 } });
  frame.observe(root.right, { ...observed, value: { kind: "number", value: 3 } });
  frame.observe(root, observed);
  capture.accept(frame, true);
  expect(capture.result(observed)).toMatchObject({ status: "ok" });

  // The second visit can fail a prerequisite without producing a second frame.
  expect(capture.beginDrawableAttempt(selector.elementId)).toBe(false);
  expect(capture.result(observed)).toMatchObject({ status: "unavailable" });
  capture.accept(frame, true); // late completion cannot reinstate proof
  expect(capture.result(observed)).toMatchObject({ status: "unavailable" });
});

it("#2148 installs no capture for ordinary evaluation without an inspection selector", () => {
  const fixture = fixtureFromSource("nui 1\nconst n: number = 2\npoint A = coordinate(x: n + 3, y: n * 4)");
  const capture = vi.spyOn(inspection, "createScalarInspectionCapture");
  try {
    const evaluated = evaluateElementsReference(fixture.elements, optionsFor(fixture));
    expect([...evaluated.computedGeometry.values()]).toContainEqual(expect.objectContaining({ x: 5, y: 8 }));
    expect(evaluated.inspectionResult).toBeUndefined();
    expect(capture).not.toHaveBeenCalled();
  } finally {
    capture.mockRestore();
  }
});

it("#2148 literal observation never accepts another attempt or a fabricated typed axis", () => {
  const text = "nui 1\nconst n: number = 2\npoint A = coordinate(x: 3, y: n * 4)";
  const f = fixtureFromSource(text);
  const doc = f.compiled!.doc;
  const known = queryDslDrawableNumericLiteralEvaluationResult(doc, { line: 2, character: text.split("\n")[2]!.indexOf("3") })!;
  const { selector } = known;
  const run = (candidate: ScalarInspectionSelector, duplicate = false) => {
    const options = optionsFor(f);
    return evaluateElementsReference(f.elements, {
      ...options, inspectionSelector: candidate,
      ...(duplicate ? { evaluationOrder: [...(options.evaluationOrder ?? f.elements.map(e => e.id)), selector.elementId] } : {})
    }).inspectionResult;
  };
  expect(run(selector)).toMatchObject({ status: "ok", ownerRoot: { kind: "number", value: 3 } });
  expect(run(selector, true)).toMatchObject({ status: "unavailable" });
  expect(run({ ...selector, parameterKey: "y" as const })).toMatchObject({ status: "unavailable" });
  expect(run({ ...selector, mode: "ordered" })).toMatchObject({ status: "unavailable" });
  expect(isScalarInspectionSelector({ ...selector, targetPath: [{ role: "left" }] })).toBe(false);
  expect(isScalarInspectionSelector({ ...selector, targetSpan: { start: 0, end: 2 } })).toBe(false);
  expect(isScalarInspectionSelector({ ...selector, elementId: "🧵".repeat(262_145) })).toBe(false);
  const limited = evaluateElementsReference(f.elements, { ...optionsFor(f), inspectionSelector: selector, evaluationLimitIndex: 0 });
  expect(limited.inspectionResult).toMatchObject({ status: "unavailable" });
  const brokenSource = "nui 1\npoint A = coordinate(x: 3, y: 1 / 0)";
  const broken = fixtureFromSource(brokenSource);
  const failedSelector = queryDslDrawableNumericLiteralEvaluationResult(broken.compiled!.doc, {
    line: 1, character: brokenSource.split("\n")[1]!.indexOf("3")
  })!.selector;
  const failed = evaluateElementsReference(broken.elements, { ...optionsFor(broken), inspectionSelector: failedSelector });
  expect(failed.computedGeometry.has(failedSelector.elementId)).toBe(false);
  expect(failed.inspectionResult).toMatchObject({ status: "unavailable" });
});

it("#2148 flat literal keys are closed and cannot address an unrelated owner", () => {
  const f = fixtureFromSource("nui 1\npoint P = coordinate(x: 3, y: 4)");
  const literal = queryDslDrawableNumericLiteralEvaluationResult(f.compiled!.doc, { line: 1, character: 24 })!.selector;
  for (const key of ["angleDeg", "distance", "ratio", "fontSize"] as const) {
    const candidate = { ...literal, parameterKey: key };
    expect(isScalarInspectionSelector(candidate)).toBe(true);
    expect(evaluateElementsReference(f.elements, { ...optionsFor(f), inspectionSelector: candidate }).inspectionResult)
      .toMatchObject({ selector: candidate, status: "unavailable" });
  }
  expect(isScalarInspectionSelector({ ...literal, parameterKey: "dx" })).toBe(false);
});

it("#2159 discards provisional generated indices on deferral and commits the original replay", () => {
  const lines = ["nui 1", "point Anchor = coordinate(x: 0, y: 0)",
    "for i in range(min: 0, max: 1, step: 1) {",
    "  point P = coordinate(x: i * 20, y: 0)", "}",
    "const answer: number = distance(P[1], Anchor)"];
  const fixture = fixtureFromSource(lines.join("\n"), true);
  const compiled = fixture.compiled!.doc;
  const selection = queryDslEvaluationResult(compiled, { line: 5, character: lines[5]!.indexOf("[") + 1 });
  if (selection?.selector?.mode !== "ordered") throw new Error("missing real generated argument selector");
  const root = compiled.bindingVersions?.versionsById.get(selection.owner.versionId)?.initializer;
  const argument = root?.kind === "call" ? root.args[0] : undefined;
  const target = argument?.kind === "geometryReference" ? argument.target : undefined;
  if (target?.kind !== "forGroupOccurrence" || !target.index || !root) throw new Error("missing borrowed index");
  const borrowed = target.index;
  const frame = inspection.createScalarInspectionCapture(selection.selector,
    new Map(fixture.elements.map(element => [element.id, element]))).frame(selection.selector, root);
  if (!frame?.generatedTargetLookup) throw new Error("missing selected occurrence frame");
  const number = (value: number) => ({ status: "ok", type: { kind: "number" }, value: { kind: "number", value } } as const);
  for (const deferred of ["binding", "geometry"]) {
    const demand = new Error(deferred);
    expect(() => frame.generatedTargetLookup!(target, observe => {
      observe?.(borrowed, number(99));
      throw demand;
    })).toThrowError(demand);
  }
  frame.generatedTargetLookup(target, observe => {
    observe?.(borrowed, number(1));
    return { kind: "point", x: 20, y: 0 };
  });
  frame.observe(root, number(20));
  expect(frame.finish(number(20))).toMatchObject({ status: "ok", ownerRoot: { kind: "number", value: 20 },
    nodes: [{ path: [], span: borrowed.span, value: { kind: "number", value: 1 } }] });
});

it("#2159 charges generated-template proof before the indexed child", () => {
  const line = "const answer: number = H[1]#length";
  const f = fixtureFromSource([
    "nui 1", "for i in range(min: 0, max: 1, step: 1) {",
    "  line H = segment(start: (0, i * 10), end: (10 + 10 * i, i * 10))", "}", line
  ].join("\n"), true);
  const doc = f.compiled!.doc;
  const selection = queryDslEvaluationResult(doc, { line: 4, character: line.indexOf("[") + 1 });
  if (selection?.selector?.mode !== "ordered") throw new Error("missing generated property selector");
  const root = doc.bindingVersions?.versionsById.get(selection.owner.versionId)?.initializer;
  if (!root || root.kind !== "geometryProperty") throw new Error("missing actual property");
  const elements = new Map(f.elements.map(element => [element.id, element]));
  // The property and the index are two AST nodes. The authored template and
  // its owning loop are two more lookups, not an independent allowance.
  for (const [nodes, allowed] of [[3, false], [4, true], [5, true]] as const) {
    const onNode = vi.fn(), onExhausted = vi.fn();
    const capture = inspection.createScalarInspectionCapture(selection.selector, elements, {
      nodes, bytes: 1_048_576, borrowedGeometryRoot: root, onNode, onExhausted
    });
    expect(Boolean(capture.frame(selection.selector, root))).toBe(allowed);
    expect(onNode).toHaveBeenCalledTimes(Math.min(4, nodes));
    expect(onExhausted).toHaveBeenCalledTimes(allowed ? 0 : 1);
  }
});

it("#2159 does not restart the escaped-carry proof allowance for a second operand", () => {
  const line = "const answer: number = Edge#length + Edge#length";
  const f = fixtureFromSource([
    "nui 1", "line Seed = segment(start: (0, 0), end: (10, 0))",
    "line Next = segment(start: (0, 0), end: (20, 0))",
    "const ticks: number[] = [1]",
    "for i in ticks carry Edge: path = Seed {", "  next Edge = Next", "}", line
  ].join("\n"), true);
  const doc = f.compiled!.doc;
  const selection = queryDslEvaluationResult(doc, { line: 7, character: line.indexOf("length") });
  if (selection?.selector?.mode !== "ordered") throw new Error("missing escaped carry selector");
  const root = doc.bindingVersions?.versionsById.get(selection.owner.versionId)?.initializer;
  if (root?.kind !== "binary") throw new Error("missing actual two-operand scalar root");
  const selector = selection.selector;
  const verify = (work: number) => {
    let charged = 0;
    const capture = inspection.createScalarInspectionCapture(selector, undefined, undefined, (_id, _order, charge) => {
      for (let i = 0; i < work; i++) {
        if (!charge()) return false;
        charged++;
      }
      return true;
    });
    return [Boolean(capture.frame(selector, root)), charged];
  };
  expect(verify(9_998)).toEqual([true, 19_996]);
  expect(verify(9_999)).toEqual([false, 19_997]);
});
