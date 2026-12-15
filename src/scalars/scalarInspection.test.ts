import { describe, expect, it, vi } from "vitest";
import { queryDslDrawableNumericLiteralEvaluationResult, queryDslDrawableNumericEvaluationResult, queryDslEvaluationResult, queryDslLoopEvaluationResult, type ScalarInspectionSelector } from "@nuinuicad/nui-language";
import { evaluateElements } from "../geometry/evaluate";
import { evaluateElementsReference } from "../geometry/evaluationEngine";
import { evaluationResultToPayload } from "../geometry/evaluationPayload";
import { createLazyScalarProgramEvaluator } from "./declarationEvaluator";
import * as inspection from "./scalarInspection";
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
        startedOwners.push("bindingId" in owner ? owner.bindingId : owner.elementId);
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
    "group G {",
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

describe("#1946 initial local direct-body loop wire", () => {
  const binder = {
    kind: "loop-binder", mode: "ordinary", route: "generic", ownerStatementId: "for-id",
    ownerElementId: "for-element", scopeId: "body", iterationBindingId: "loop-i", bindingId: "loop-i"
  } as const;
  const ownerSpan = { start: 9, end: 14 };
  const constant = {
    ...binder, kind: "loop-const-name", bindingId: "body-value", statementId: "const-id", sourceOrder: 2,
    rootSpan: ownerSpan, targetSpan: ownerSpan, targetPath: []
  } as const;
  const selectedExpression = {
    ...constant, kind: "loop-const-expression", mode: "ordered", route: "ordered",
    versionId: "executed-version", targetPath: [{ role: "right" }], targetSpan: { start: 13, end: 14 },
    templateSequence: [{ elementId: "line-element", sourceOrder: 3 }], exitSourceOrder: 4
  } as const;

  it.each([
    binder, { ...binder, mode: "ordered" }, constant, selectedExpression,
    { ...binder, mode: "ordered", route: "ordered", templateSequence: [], exitSourceOrder: 1 }
  ])("accepts the closed selector for $kind ($mode/$route)", (selector) => {
    expect(inspection.isLoopScalarInspectionSelector(selector)).toBe(true);
  });

  it.each([
    { ...binder, route: "ordered", templateSequence: [], exitSourceOrder: 1 },
    { ...binder, rootSpan: ownerSpan },
    { ...binder, bindingId: "" },
    { ...constant, versionId: "invented" },
    { ...constant, targetPath: [{ role: "right" }] },
    { ...selectedExpression, templateSequence: [{ elementId: "line-element", sourceOrder: 4 }] },
    { ...selectedExpression, templateSequence: [{ elementId: "line-element", sourceOrder: 3, extra: true }] },
    { ...selectedExpression, templateSequence: [
      { elementId: "line-element", sourceOrder: 2 }, { elementId: "line-element", sourceOrder: 3 }
    ] }
  ])("refuses an invalid route or noncanonical key/sequence", (selector) => {
    expect(inspection.isLoopScalarInspectionSelector(selector)).toBe(false);
  });

  it("keeps the generic binder result distinct from a const tree or an incomplete attempt", () => {
    const witness = {
      route: "generic", ownerElementId: "for-element", instanceElementId: "for-element",
      scopeId: "body", iterationBindingId: "loop-i", iterationIndex: 0,
      rootInvocations: 1, iterationStarts: 1, terminal: "completed"
    } as const;
    const value = { kind: "number", value: 7 } as const;
    const result = { selector: binder, status: "ok", witness, value } as const;
    expect(inspection.parseLoopScalarInspectionResult(result)).toEqual(result);
    const unavailable = { selector: binder, status: "unavailable", reason: "not-provable" };
    expect(inspection.parseLoopScalarInspectionResult(unavailable)).toEqual(unavailable);
    expect(inspection.parseLoopScalarInspectionResult({ ...result, ownerRoot: value, nodes: [] })).toBeUndefined();
    expect(inspection.parseLoopScalarInspectionResult({ ...result, witness: { ...witness, terminal: "stopped" } })).toBeUndefined();
    expect(inspection.parseLoopScalarInspectionResult({ ...result, witness: { ...witness, iterationStarts: 2 } })).toBeUndefined();
    expect(inspection.parseLoopScalarInspectionResult({ ...result, witness: { ...witness, instanceElementId: "other" } })).toBeUndefined();
    expect(inspection.parseLoopScalarInspectionResult({ ...result, value: { kind: "boolean", value: true } })).toBeUndefined();
  });

  it("checks the closed collection identity, terminal and primitive wire value independently", () => {
    const collection = { valueId: "entries", sourceOrder: 1, elementType: "string" } as const;
    const selector = { ...binder, collection };
    const witness = {
      route: "generic", ownerElementId: "for-element", instanceElementId: "for-element",
      scopeId: "body", iterationBindingId: "loop-i", iterationIndex: 0,
      rootInvocations: 1, iterationStarts: 1, terminal: "completed", collection
    } as const;
    const result = { selector, status: "ok", witness, value: { kind: "string", value: "" } } as const;
    expect(inspection.isLoopScalarInspectionSelector(selector)).toBe(true);
    expect(inspection.sameLoopScalarInspectionSelector(binder, selector)).toBe(false);
    expect(inspection.parseLoopScalarInspectionResult(result)).toEqual(result);
    expect(inspection.isLoopScalarInspectionSelector({ ...selector, collection: { ...collection, extra: true } })).toBe(false);
    expect(inspection.isLoopScalarInspectionSelector({ ...selector, collection: { ...collection, elementType: "record" } })).toBe(false);
    expect(inspection.parseLoopScalarInspectionResult({
      ...result, witness: { ...witness, collection: { ...collection, sourceOrder: 2 } }
    })).toBeUndefined();
    expect(inspection.parseLoopScalarInspectionResult({
      ...result, witness: { ...witness, terminal: "stopped" }
    })).toBeUndefined();
    expect(inspection.parseLoopScalarInspectionResult({
      ...result, value: { kind: "number", value: 0 }
    })).toBeUndefined();
    expect(inspection.parseLoopScalarInspectionResult({
      ...result, value: { kind: "string", value: "界".repeat(300_000) }
    })).toBeUndefined();
  });

  it("requires an ordered const echo to retain the exact producer and selected subtree", () => {
    const witness = {
      route: "ordered", ownerElementId: "for-element", instanceElementId: "for-element",
      scopeId: "body", iterationBindingId: "loop-i", iterationIndex: 0,
      rootInvocations: 1, iterationStarts: 1, terminal: "completed",
      producer: {
        bindingId: "body-value", scopeId: "body", sourceOrder: 2, statementId: "const-id",
        versionId: "executed-version", starts: 1, outcome: "committed"
      }
    } as const;
    const value = { kind: "number", value: 7 } as const;
    const result = {
      selector: selectedExpression, status: "ok", witness,
      ownerRoot: { kind: "number", value: 15 },
      nodes: [{ path: [], span: selectedExpression.targetSpan, value }]
    } as const;
    expect(inspection.parseLoopScalarInspectionResult(result)).toEqual(result);
    expect(inspection.sameLoopScalarInspectionSelector(selectedExpression, { ...selectedExpression })).toBe(true);
    expect(inspection.sameLoopScalarInspectionSelector(selectedExpression, {
      ...selectedExpression, templateSequence: [{ elementId: "different", sourceOrder: 3 }]
    })).toBe(false);
    expect(inspection.parseLoopScalarInspectionResult({
      ...result, witness: { ...witness, producer: { ...witness.producer, starts: 2 } }
    })).toBeUndefined();
    expect(inspection.parseLoopScalarInspectionResult({
      ...result, witness: { ...witness, producer: { ...witness.producer, versionId: "different" } }
    })).toBeUndefined();
    expect(inspection.parseLoopScalarInspectionResult({ ...result, nodes: [...result.nodes, result.nodes[0]] })).toBeUndefined();
    expect(inspection.parseLoopScalarInspectionResult({
      ...result, nodes: [{ ...result.nodes[0], span: ownerSpan }]
    })).toBeUndefined();
    expect(inspection.isLoopScalarInspectionSelector({
      ...selectedExpression, sourceOrder: selectedExpression.exitSourceOrder
    })).toBe(false);
  });
});

it("#1946 S3a refuses publication without the matching completed parent occurrence", () => {
  const ancestor = {
    ownerStatementId: "outer", ownerElementId: "outer", scopeId: "for:outer",
    iterationBindingId: "binding:iteration:outer"
  } as const;
  const selector = {
    kind: "loop-binder", route: "generic", mode: "ordinary", ownerStatementId: "inner",
    ownerElementId: "inner", scopeId: "for:inner", iterationBindingId: "binding:iteration:inner",
    bindingId: "binding:iteration:inner", ancestor
  } as const;
  const witness = {
    route: "generic", ownerElementId: "inner", instanceElementId: "inner@outer:0", scopeId: "for:inner",
    iterationBindingId: "binding:iteration:inner", rootInvocations: 1, iterationStarts: 1, iterationIndex: 0,
    terminal: "completed", ancestor: {
      ...ancestor, instanceElementId: "outer", invocations: 1, iterationStarts: 1, iterationIndex: 0, terminal: "completed"
    }
  } as const;
  const result = { selector, status: "ok", witness, value: { kind: "number", value: 5 } } as const;
  expect(inspection.isLoopScalarInspectionSelector(selector)).toBe(true);
  expect(inspection.parseLoopScalarInspectionResult(result)).toEqual(result);
  expect(inspection.parseLoopScalarInspectionResult({ ...result, witness: { ...witness, ancestor: undefined } })).toBeUndefined();
  expect(inspection.parseLoopScalarInspectionResult({ ...result, witness: { ...witness, instanceElementId: "inner@outer:1" } }))
    .toBeUndefined();
  for (const parent of [
    { ...witness.ancestor, iterationStarts: 2 }, { ...witness.ancestor, invocations: 2 },
    { ...witness.ancestor, terminal: "stopped" }, { ...witness.ancestor, ownerStatementId: "wrong" }
  ]) {
    expect(inspection.parseLoopScalarInspectionResult({ ...result, witness: { ...witness, ancestor: parent } })).toBeUndefined();
  }
  expect(inspection.isLoopScalarInspectionSelector({ ...selector, ancestor: {
    ...ancestor, ownerElementId: "inner"
  } })).toBe(false);
  expect(inspection.isLoopScalarInspectionSelector({ ...selector, collection: {
    valueId: "list", elementType: "number", sourceOrder: 0
  } })).toBe(false);
});

it.each([false, true])("#1946 S3a TypeScript observes the actual selected inner frame (ordered=%s)", ordered => {
  for (const scenario of [
    { outerLast: 10, innerLast: 5, value: 15, source: "outer + inner" },
    { outerLast: 11, innerLast: 5, value: undefined, source: "inner + 0" }, // identical values, distinct outer frames
    { outerLast: 10, innerLast: 6, value: undefined, source: "outer + inner" },
    { outerLast: 10, innerLast: 4, value: undefined, source: "outer + inner" }
  ]) {
    const lines = ["nui 1", ...(ordered ? [
      "for j in range(min: 0, max: 0, step: 1) carry unrelated: number = 0 {",
      "  next unrelated = unrelated + 1", "}"
    ] : []),
    `for outer in range(min: 10, max: ${scenario.outerLast}, step: 1) {`,
    `  for inner in range(min: 5, max: ${scenario.innerLast}, step: 1) {`,
    `    const local: number = ${scenario.source}`, "    point P = coordinate(x: local, y: 1)", "  }", "}"];
    const f = fixtureFromSource(lines.join("\n"), true);
    const doc = f.compiled!.doc;
    const options = optionsFor(f);
    const baseline = evaluateElements(f.elements, options);
    expect(baseline.loopInspectionResult).toBeUndefined();
    for (const token of ["inner", "local", "+"]) {
      const line = lines.findIndex(text => text.includes(token === "inner" ? "for inner" : "const local"));
      const target = queryDslLoopEvaluationResult(doc, { line, character: lines[line]!.indexOf(token) });
      if (!target) throw new Error(`Missing actual Source selector for ${token}`);
      expect(target.selector.route).toBe(ordered ? "ordered" : "generic");
      const { loopInspectionResult: result, ...ordinary } =
        evaluateElements(f.elements, { ...options, loopInspectionSelector: target.selector });
      expect(ordinary).toEqual(baseline);
      if (scenario.value === undefined) {
        expect(result).toEqual({ selector: target.selector, status: "unavailable", reason: "not-provable" });
      } else if (token === "inner") {
        expect(result).toMatchObject({ status: "ok", value: { kind: "number", value: 5 } });
      } else {
        expect(result).toMatchObject({ status: "ok", ownerRoot: { kind: "number", value: 15 } });
      }
    }
  }
});
