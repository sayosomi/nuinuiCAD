import { isAbsolute } from "node:path";
import { describe, expect, inject, it } from "vitest";
import { queryDslEvaluationResult, readDslScalarInspectionRows, type ScalarInspectionSelector, type ScalarInspectionResult, propertyBindingOccurrenceKey } from "@nuinuicad/nui-language";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { evaluationPayloadToResult, type EvaluationPayload } from "../src/geometry/evaluationPayload";
import { buildRustEvaluationInput } from "../src/geometry/rustEvaluationInput";
import { createRustStdioParityClient, fixtureFromSource, isRustEligibleFixture, optionsFor } from "./evaluationParitySupport";

describe("#1939 selected scalar inspection through production Rust stdio", () => {
  it.each([false, true])("captures reached typed nodes without changing canonical output (ordered=%s)", async ordered => {
    const lines = [
      "nui 1", "const a: number = 100", "const b: number = 125",
      ...(ordered ? [
        "for i in range(min: 0, max: 0, step: 1) carry total: number = 0 {",
        "  next total = total + 1", "}"
      ] : []),
      "const result: number = abs(a - b)"
    ];
    const ownerLine = lines.length - 1;
    // Geometry demands the scalar before normal scalar finalization. This
    // reaches the existing persistent ordinary resolver's suspend/resume path.
    if (!ordered) lines.push("point P = coordinate(x: result, y: 0)");
    const fixture = fixtureFromSource(lines.join("\n"));
    expect(fixture.compiled!.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
    const doc = fixture.compiled!.doc;
    const target = queryDslEvaluationResult(doc, { line: ownerLine, character: 7 })!;
    expect(target.requiresExecutionOrdering).toBe(ordered);
    const proof = target.owner;
    const version = doc.bindingVersions!.versionsById.get(proof.versionId)!;
    const address = {
      bindingId: proof.bindingId, sourceOrder: version.sourceOrder, rootSpan: { start: 23, end: 33 },
      targetPath: [], targetSpan: { start: 23, end: 33 }
    };
    const selector: ScalarInspectionSelector = ordered
      ? { ...address, mode: "ordered", versionId: proof.versionId, statementId: proof.statementId }
      : { ...address, mode: "ordinary" };
    const options = optionsFor(fixture);
    const input = buildRustEvaluationInput(fixture.elements, { ...options, inspectionSelector: selector });
    expect(Boolean(input.bindingVersions)).toBe(ordered);
    expect(Boolean(input.scalarProgram)).toBe(!ordered);
    expect(input.inspectionSelector).toEqual(selector);

    const provided = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof provided !== "string" || !isAbsolute(provided)) {
      throw new Error("The selected suite requires its immutable prebuilt evaluation_stdio");
    }
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: provided });
    try {
      const baseline = await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, options));
      expect(baseline).not.toHaveProperty("inspectionResult");
      for (const malformed of [null, { ...selector, extra: true }, { ...selector, targetPath: [{ role: "argument", index: -1 }] }]) {
        const response = await rust.evaluateInput({ ...input, inspectionSelector: malformed as unknown as ScalarInspectionSelector });
        expect(response).not.toHaveProperty("inspectionResult");
        expect(response).toEqual(baseline);
      }
      if (!ordered) expect(baseline.computedGeometry).toContainEqual(expect.objectContaining({
        kind: "point", name: "P", x: 25, y: 0
      }));
      const inspected = await rust.evaluateInput(input);
      const { inspectionResult, ...canonical } = inspected;
      expect(canonical).toEqual(baseline);
      const expected: Extract<ScalarInspectionResult, { status: "ok" }> = {
        status: "ok", selector, ownerRoot: { kind: "number", value: 25 },
        nodes: [
          { path: [], span: { start: 23, end: 33 }, value: { kind: "number", value: 25 } },
          { path: [{ role: "argument", index: 0 }], span: { start: 27, end: 32 }, value: { kind: "number", value: -25 } },
          { path: [{ role: "argument", index: 0 }, { role: "left" }], span: { start: 27, end: 28 }, value: { kind: "number", value: 100 } },
          { path: [{ role: "argument", index: 0 }, { role: "right" }], span: { start: 31, end: 32 }, value: { kind: "number", value: 125 } }
        ]
      };
      expect(inspectionResult).toEqual(expected);
      expect(evaluationPayloadToResult(inspected).inspectionResult).toEqual(expected);
      const corrupted = { ...expected, status: "ok" as const, nodes: [...expected.nodes, expected.nodes[0]!] };
      expect(evaluationPayloadToResult({ ...inspected, inspectionResult: corrupted }).inspectionResult).toBeUndefined();
      expect(evaluateElementsReferencePayload(fixture.elements, { ...options, inspectionSelector: selector }).inspectionResult)
        .toEqual(expected);
      const operand = {
        ...selector,
        targetPath: [{ role: "argument", index: 0 }, { role: "left" }],
        targetSpan: { start: 27, end: 28 }
      };
      const actualOperand = (await rust.evaluateInput({ ...input, inspectionSelector: operand as ScalarInspectionSelector })).inspectionResult;
      expect(actualOperand?.status).toBe("ok");
      if (actualOperand?.status === "ok") expect(actualOperand.nodes.map(row => row.value.value)).toEqual([100]);
      for (const extra of [{ extra: true }, { "\n": '"\\\n'.repeat(67_000) }]) {
        const malformedRole = {
          ...operand, targetPath: [{ role: "argument", index: 0 }, { role: "left", ...extra }]
        };
        const rejectedRole = await rust.evaluateInput({
          ...input, inspectionSelector: malformedRole as unknown as ScalarInspectionSelector
        });
        expect.soft(rejectedRole).not.toHaveProperty("inspectionResult");
        expect.soft(rejectedRole).toEqual(baseline);
      }
      const wrongMode: ScalarInspectionSelector = ordered
        ? { ...address, mode: "ordinary" }
        : { ...address, mode: "ordered", versionId: proof.versionId, statementId: proof.statementId };
      const rejected = await rust.evaluateInput({ ...input, inspectionSelector: wrongMode });
      expect(rejected.inspectionResult).toEqual({ selector: wrongMode, status: "unavailable", reason: "not-provable" });
    } finally {
      rust.dispose();
    }
  }, 90_000);
});

it.each([false, true])("#1939 Rust short circuit publishes the right side only if executed (%s)", async left => {
  const fixture = fixtureFromSource(`nui 1\nconst left: boolean = ${left}\nconst result: boolean = left and (2 < 3)`);
  expect(fixture.compiled!.diagnostics.filter(item => item.severity === "error")).toEqual([]);
  const doc = fixture.compiled!.doc;
  const queried = queryDslEvaluationResult(doc, { line: 2, character: 29 });
  expect(queried?.selector?.targetPath).toEqual([]);
  const input = buildRustEvaluationInput(fixture.elements, { ...optionsFor(fixture), inspectionSelector: queried!.selector });
  const path = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof path !== "string" || !isAbsolute(path)) throw new Error("Missing selected immutable stdio binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: path });
  try {
    const result = (await rust.evaluateInput(input)).inspectionResult;
    expect(result?.status).toBe("ok");
    if (result?.status !== "ok") throw new Error("No inspected Rust nodes");
    expect(result.nodes.map(row => row.value.value)).toEqual(left ? [true, true, true, true, 2, 3] : [false, false]);
    expect(result.nodes.some(row => row.path[0]?.role === "right")).toBe(left);
  } finally {
    rust.dispose();
  }
});

it.each([true, false])("#1940 value-if preserves the Rust and TS result and only publishes the reached arm (%s)", async condition => {
  const line = `const result: number = if (${condition}) { 2 + 3 } else { 8 + 9 }`;
  const fixture = fixtureFromSource(["nui 1", line].join("\n"));
  const compiled = fixture.compiled!.doc;
  const options = optionsFor(fixture);
  const root = queryDslEvaluationResult(compiled, { line: 1, character: line.indexOf("if") });
  expect(root?.selector?.targetPath).toEqual([]);
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("Missing selected immutable stdio binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    const base = await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, options));
    const selected = await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, { ...options, inspectionSelector: root!.selector }));
    const { inspectionResult, ...canonical } = selected;
    expect(canonical).toEqual(base);
    expect(inspectionResult?.status).toBe("ok");
    if (inspectionResult?.status !== "ok") throw new Error("Missing value-if inspection proof");
    const role = condition ? "then" : "else";
    expect(inspectionResult.nodes.map(x => [x.path[0]?.role, x.value.value])).toEqual(condition
      ? [[undefined, 5], ["condition", true], [role, 5], [role, 2], [role, 3]]
      : [[undefined, 17], ["condition", false], [role, 17], [role, 8], [role, 9]]);
    expect(evaluateElementsReferencePayload(fixture.elements, { ...options, inspectionSelector: root!.selector }).inspectionResult)
      .toEqual(inspectionResult);
    const unreachable = queryDslEvaluationResult(compiled, {
      line: 1, character: condition ? line.lastIndexOf("+") : line.indexOf("+")
    });
    expect(unreachable?.selector?.targetPath).toEqual([{ role: condition ? "else" : "then" }]);
    const noArm = await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, {
      ...options, inspectionSelector: unreachable!.selector
    }));
    expect(noArm.inspectionResult).toMatchObject({ status: "unavailable", reason: "not-provable" });
  } finally {
    await rust.dispose();
  }
}, 90_000);

it.each(["7", "none"])("#1940 coalesce emits no optional row and only observes the fallback when reached (%s)", async optional => {
  const line = "const result: number = inp ?? (30 + 3)";
  const fixture = fixtureFromSource(`nui 1\nconst inp: number? = ${optional}\n${line}`);
  const options = optionsFor(fixture);
  const doc = fixture.compiled!.doc;
  expect(queryDslEvaluationResult(doc, { line: 2, character: line.indexOf("inp") })).toBeNull();
  const target = queryDslEvaluationResult(doc, { line: 2, character: line.indexOf("??") });
  expect(target?.selector?.targetPath).toEqual([]);
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("Missing selected immutable stdio binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    const base = await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, options));
    const inspected = await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, { ...options, inspectionSelector: target!.selector }));
    const { inspectionResult, ...canonical } = inspected;
    expect(canonical).toEqual(base);
    expect(inspectionResult?.status).toBe("ok");
    if (inspectionResult?.status !== "ok") throw new Error("Missing coalesce inspection proof");
    expect(inspectionResult.nodes.map(row => row.value.value)).toEqual(optional === "none" ? [33, 33, 33, 30, 3] : [7]);
    expect(evaluateElementsReferencePayload(fixture.elements, { ...options, inspectionSelector: target!.selector }).inspectionResult)
      .toEqual(inspectionResult);
  } finally {
    await rust.dispose();
  }
}, 90_000);

it.each([
  ["const picked: choice(left, right) = @left", "match picked { @left => 5 @right => 42 }", [5, 5], 0],
  ["const picked: choice(left, right) = @right", "match picked { @left => 5 @right => 42 }", [42, 42], 1],
  ["const picked: number? = 7", "match picked { some value => value + 3 none => 0 }", [10, 10, 7, 3], 0],
  ["const picked: number? = none", "match picked { some value => value + 3 none => 0 }", [0, 0], 1]
] as const)("#1940 match keeps only the evaluated arm, including optional binder (%s)", async (declaration, expression, values, arm) => {
  const line = `const result: number = ${expression}`;
  const fixture = fixtureFromSource(["nui 1", declaration, line].join("\n"));
  const doc = fixture.compiled!.doc;
  const options = optionsFor(fixture);
  const target = queryDslEvaluationResult(doc, { line: 2, character: line.indexOf("match") });
  expect(target?.selector?.targetPath).toEqual([]);
  expect(queryDslEvaluationResult(doc, { line: 2, character: line.indexOf("picked") })).toBeNull();
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("Missing selected immutable stdio binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    const base = await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, options));
    const inspected = await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, { ...options, inspectionSelector: target!.selector }));
    const { inspectionResult, ...canonical } = inspected;
    expect(canonical).toEqual(base);
    expect(inspectionResult?.status).toBe("ok");
    if (inspectionResult?.status !== "ok") throw new Error("Missing match inspection proof");
    expect(inspectionResult.nodes.map(row => row.value.value)).toEqual(values);
    expect(inspectionResult.nodes.slice(1).every(row => row.path[0]?.role === "arm" && row.path[0].index === arm)).toBe(true);
    expect(evaluateElementsReferencePayload(fixture.elements, { ...options, inspectionSelector: target!.selector }).inspectionResult)
      .toEqual(inspectionResult);
  } finally {
    await rust.dispose();
  }
}, 90_000);

it.each([false, true])("#1940 reached optional some binder resolves later geometry without changing canonical output (ordered=%s)", async ordered => {
  const line = "const result: number = match picked { some value => value + AB.length none => 0 }";
  const lines = ["nui 1", "const picked: number? = 7", ...(ordered ? [
    "for i in range(min: 0, max: 0, step: 1) carry total: number = 0 {",
    "  next total = total + 1", "}"
  ] : []), line,
  "point A = coordinate(x: 0, y: 0)", "point B = coordinate(x: 3, y: 4)", "line AB = segment(start: A, end: B)",
  "point Probe = coordinate(x: result, y: 0)"];
  const fixture = fixtureFromSource(lines.join("\n"));
  const doc = fixture.compiled!.doc;
  const options = optionsFor(fixture);
  const target = queryDslEvaluationResult(doc, { line: lines.indexOf(line), character: line.indexOf("+") });
  expect(target?.requiresExecutionOrdering).toBe(ordered);
  expect(target?.selector?.targetPath).toEqual([{ role: "arm", index: 0 }]);
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("Missing selected immutable stdio binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    const base = await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, options));
    const inspected = await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, { ...options, inspectionSelector: target!.selector }));
    const { inspectionResult, ...canonical } = inspected;
    expect(canonical).toEqual(base);
    expect(canonical.computedGeometry).toContainEqual(expect.objectContaining({ kind: "point", name: "Probe", x: 12 }));
    expect(inspectionResult?.status).toBe("ok");
    if (inspectionResult?.status !== "ok") throw new Error("Missing binder inspection proof");
    expect(inspectionResult.nodes.map(row => row.value.value)).toEqual([12, 7, 5]);
    expect(evaluateElementsReferencePayload(fixture.elements, { ...options, inspectionSelector: target!.selector }).inspectionResult)
      .toEqual(inspectionResult);
  } finally {
    await rust.dispose();
  }
}, 90_000);

it("#1940 publishes nested shadowed match arms only after a forward scalar dependency resolves", async () => {
  const line = "const result: number = match outer { some value => value + (match inner { some value => value + later none => 80 }) none => 90 }";
  const fixture = fixtureFromSource([
    "nui 1", "const outer: number? = 7", "const inner: number? = 3", line,
    "const later: number = 5", "point Probe = coordinate(x: result, y: 0)"
  ].join("\n"));
  const options = optionsFor(fixture);
  expect(fixture.compiled!.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
  const target = queryDslEvaluationResult(fixture.compiled!.doc, { line: 3, character: line.indexOf("match") });
  expect(target?.requiresExecutionOrdering).toBe(false);
  expect(target?.selector?.targetPath).toEqual([]);
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("Missing selected immutable stdio binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    const base = await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, options));
    const selected = { ...options, inspectionSelector: target!.selector };
    const { inspectionResult, ...canonical } = await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, selected));
    expect(canonical).toEqual(base);
    expect(canonical.computedGeometry).toContainEqual(expect.objectContaining({ kind: "point", name: "Probe", x: 15 }));
    expect(inspectionResult?.status).toBe("ok");
    if (inspectionResult?.status !== "ok") throw new Error("Missing nested binder inspection proof");
    expect(inspectionResult.nodes.map(row => row.value.value)).toEqual([15, 15, 7, 8, 8, 8, 3, 5]);
    expect(evaluateElementsReferencePayload(fixture.elements, selected).inspectionResult).toEqual(inspectionResult);
  } finally {
    await rust.dispose();
  }
}, 90_000);

it.each([
  [false, "B.x", "x", [3]],
  [false, "B.y", "y", [4]],
  [false, "AB.length", "length", [5]],
  [false, "distance(A, B)", "distance", [5]],
  [false, "angle(A, Up)", "angle", [90]],
  [false, "distance(AB.start, C)", "distance", [7]],
  [false, "distance(Arc.center, C)", "distance", [7]],
  [false, "lineDistance(E, H)", "lineDistance", [3]],
  [false, "lineAngle(H.start, V.end)", "lineAngle", [90]],
  [false, "pathDistance(point2: Q, path: Long, point1: P)", "pathDistance", [50]],
  [false, "abs(AB.length - 10)", "abs", [5, -5, 5, 10]],
  [true, "loc.x", "x", [3]],
  [true, "edge.length", "length", [5]],
  [true, "fresh.x", "x", [3]],
  [true, "segmentValue.length", "length", [5]],
  [true, "distance(A, fresh)", "distance", [5]]
] as const)("#2149 observes actual geometry expression values (ordered=%s, %s)", async (ordered, expr, token, values) => {
  const line = `const result: number = ${expr}`;
  const lines = [
    "nui 1",
    "point A = coordinate(x: 0, y: 0)",
    "point B = coordinate(x: 3, y: 4)",
    "point Up = coordinate(x: 0, y: 1)",
    "point C = coordinate(x: 0, y: 7)",
    "line AB = segment(start: A, end: B)",
    "line H = segment(start: A, end: (1, 0))",
    "line V = segment(start: A, end: Up)",
    "point E = coordinate(x: 10, y: 3)",
    "line Long = segment(start: A, end: (100, 0))",
    "arc Arc = arc(center: (0, 0), radius: 10, start: 0, end: 90, direction: @counterclockwise)",
    "point P = coordinate(x: 20, y: 0)",
    "point Q = coordinate(x: 70, y: 0)",
    ...(ordered ? [
      "const loc: point = B", "const edge: line = AB",
      "const fresh: point = coordinate(x: 3, y: 4)",
      "const segmentValue: line = segment(start: A, end: B)",
      "for i in range(min: 0, max: 0, step: 1) carry total: number = 0 {",
      "  next total = total + 1", "}"
    ] : []),
    line
  ];
  const fixture = fixtureFromSource(lines.join("\n"));
  expect(fixture.compiled!.diagnostics.filter(item => item.severity === "error")).toEqual([]);
  const options = optionsFor(fixture);
  const plainInput = buildRustEvaluationInput(fixture.elements, options);
  expect(Boolean(plainInput.bindingVersions)).toBe(ordered);
  expect(Boolean(plainInput.scalarProgram)).toBe(!ordered);
  const target = queryDslEvaluationResult(fixture.compiled!.doc, {
    line: lines.length - 1, character: line.lastIndexOf(token)
  });
  expect(target?.requiresExecutionOrdering).toBe(ordered);
  expect(target?.selector?.targetPath).toEqual([]);
  const selector = target!.selector!;
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("Missing selected immutable stdio binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    const baseline = await rust.evaluateInput(plainInput);
    const selected = await rust.evaluateInput({ ...plainInput, inspectionSelector: selector });
    const { inspectionResult, ...canonical } = selected;
    expect(canonical).toEqual(baseline);
    expect(inspectionResult).toMatchObject({ status: "ok", selector, ownerRoot: { kind: "number", value: values[0] } });
    if (inspectionResult?.status !== "ok") throw new Error("Missing geometry inspection proof");
    expect(inspectionResult.nodes.map(row => row.value.value)).toEqual(values);
    const rows = readDslScalarInspectionRows(fixture.compiled!.doc, target!, inspectionResult, {
      kind: "number", value: values[0]
    });
    expect(rows?.map(row => row.expression)).toEqual(values.length === 1 ? [expr] : [expr, "AB.length - 10", "AB.length", "10"]);
    if (expr.startsWith("fresh.") || expr.startsWith("segmentValue.")) {
      expect(target!.authored?.node).toMatchObject({
        kind: "geometryProperty", elementId: null,
        geometryValueOccurrence: { instancePath: [] }
      });
    }
    if (/^(distance|angle|lineDistance|lineAngle|pathDistance)\(/.test(expr)) {
      const child: ScalarInspectionSelector = { ...selector, targetPath: [{ role: "argument", index: 0 }] };
      const result = await rust.evaluateInput({ ...plainInput, inspectionSelector: child });
      expect(result.inspectionResult).toMatchObject({ status: "unavailable", reason: "not-provable" });
    }
    expect(evaluateElementsReferencePayload(fixture.elements, { ...options, inspectionSelector: selector }).inspectionResult)
      .toEqual(inspectionResult);
  } finally {
    await rust.dispose();
  }
}, 90_000);

it.each([
  ["hidden", "line Edge = segment(start: A, end: B, visible: false)", "Edge.length", 5],
  ["disabled", "line Edge = segment(start: A, end: B, enabled: false)", "Edge.length", null],
  ["failed", "line Edge = segment(start: A, end: A)", "lineDistance(B, Edge)", null],
  ["degenerate tangent", "line Edge = segment(start: A, end: A)", "lineAngle(Edge.start, Edge.end)", null],
  ["forward", "", "Later.length", 5],
  ["unrelated failure", "point Broken = coordinate(x: 1 / 0, y: 0)", "distance(A, B)", 5],
  ["unreached", "", "if (false) { distance(A, B) } else { 12 }", null],
  ["reached", "", "if (true) { distance(A, B) } else { 12 }", 5],
  ["off path", "line Edge = segment(start: A, end: (100, 0))", "pathDistance(path: Edge, point1: A, point2: B)", null]
] as const)("#2149 requires a reached successful result (%s)", async (scenario, declaration, expression, value) => {
  const line = `const result: number = ${expression}`;
  const fixture = fixtureFromSource([
    "nui 1", "point A = coordinate(x: 0, y: 0)", "point B = coordinate(x: 3, y: 4)",
    declaration, line, "point Out = coordinate(x: result, y: 0)",
    ...(scenario === "forward" ? ["line Later = segment(start: A, end: B)"] : [])
  ].join("\n"));
  expect(fixture.compiled!.diagnostics.filter(item => item.severity === "error")).toEqual([]);
  const token = scenario === "hidden" || scenario === "disabled" || scenario === "forward" ? "length" :
    scenario === "failed" ? "lineDistance" : scenario === "degenerate tangent" ? "lineAngle" :
      scenario === "off path" ? "pathDistance" : "distance";
  const target = queryDslEvaluationResult(fixture.compiled!.doc, { line: 4, character: line.indexOf(token) });
  const selector = target?.selector;
  expect(selector).toBeDefined();
  const options = optionsFor(fixture);
  const input = buildRustEvaluationInput(fixture.elements, options);
  expect(input.scalarProgram).toBeDefined();
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("Missing selected immutable stdio binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    const base = await rust.evaluateInput(input);
    const { inspectionResult, ...canonical } = await rust.evaluateInput({ ...input, inspectionSelector: selector });
    expect(canonical).toEqual(base);
    expect(evaluateElementsReferencePayload(fixture.elements, { ...options, inspectionSelector: selector }).inspectionResult)
      .toEqual(inspectionResult);
    if (value === null) {
      expect(inspectionResult).toEqual({ selector, status: "unavailable", reason: "not-provable" });
    } else {
      expect(inspectionResult).toMatchObject({
        selector, status: "ok", nodes: [{ value: { kind: "number", value } }]
      });
      expect(base.computedGeometry).toContainEqual(expect.objectContaining({ kind: "point", name: "Out", x: value, y: 0 }));
    }
    if (scenario === "unrelated failure") expect(base.errors).not.toHaveLength(0);
  } finally {
    await rust.dispose();
  }
}, 90_000);

it.each([
  "export point P = coordinate(x: 3, y: 4)",
  "export const P: point = coordinate(x: 3, y: 4)"
])("#2149 excludes same-document Module exports without disabling local geometry (%s)", async declaration => {
  const lines = [
    "nui 1",
    "module M() {", `  ${declaration}`, "}",
    "instance Use = M()",
    "point A = coordinate(x: 0, y: 0)",
    "group G {",
    "  point B = coordinate(x: 3, y: 4)",
    "  const local: number = distance(A, B)",
    "}",
    "const externalCall: number = distance(A, Use::P)",
    "const externalProperty: number = Use::P.x"
  ];
  const fixture = fixtureFromSource(lines.join("\n"));
  expect(fixture.compiled!.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
  const doc = fixture.compiled!.doc;
  expect(doc.moduleRuntimeContext).toBeUndefined();
  const local = queryDslEvaluationResult(doc, { line: 8, character: lines[8]!.indexOf("distance") });
  expect(local?.selector).toBeDefined();
  const options = optionsFor(fixture);
  const input = buildRustEvaluationInput(fixture.elements, options);
  expect(input.bindingVersions).toBeDefined();
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("Missing selected immutable stdio binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    const base = await rust.evaluateInput(input);
    const tsBase = evaluateElementsReferencePayload(fixture.elements, options);
    const selectors = [[10, "distance", 5], [11, ".x", 3]] as const;
    for (const [line, token, value] of selectors) {
      const at = lines[line]!.indexOf(token) + (token === ".x" ? 1 : 0);
      expect(queryDslEvaluationResult(doc, { line, character: at })).toBeNull();
      const proof = queryDslEvaluationResult(doc, { line, character: 7 })!.owner;
      const version = doc.bindingVersions!.versionsById.get(proof.versionId);
      if (version?.kind !== "declare" || !version.initializer) throw new Error("Missing exact compiled owner");
      const selector: ScalarInspectionSelector = {
        mode: "ordered", bindingId: proof.bindingId, statementId: proof.statementId, versionId: proof.versionId,
        sourceOrder: version.sourceOrder, rootSpan: version.initializer.span, targetSpan: version.initializer.span, targetPath: []
      };
      const noInspection = { selector, status: "unavailable", reason: "not-provable" };
      const { inspectionResult: rustProof, ...rustCanon } = await rust.evaluateInput({ ...input, inspectionSelector: selector });
      const { inspectionResult: tsProof, ...tsCanon } = evaluateElementsReferencePayload(fixture.elements, {
        ...options, inspectionSelector: selector
      });
      expect(rustProof).toEqual(noInspection);
      expect(tsProof).toEqual(noInspection);
      expect(rustCanon).toEqual(base);
      expect(tsCanon).toEqual(tsBase);
      for (const payload of [rustCanon, tsCanon]) {
        expect(payload.computedScalarBindings).toContainEqual(expect.objectContaining({
          bindingId: proof.bindingId, evaluation: { status: "ok", type: { kind: "number" }, value: { kind: "number", value } }
        }));
      }
    }
    const selector = local!.selector!;
    const checked = (await rust.evaluateInput({ ...input, inspectionSelector: selector })).inspectionResult;
    expect(checked).toMatchObject({
      selector, status: "ok", nodes: [{ path: [], value: { kind: "number", value: 5 } }]
    });
    expect(evaluateElementsReferencePayload(fixture.elements, { ...options, inspectionSelector: selector }).inspectionResult)
      .toEqual(checked);
  } finally {
    await rust.dispose();
  }
}, 90_000);

describe("#2148 Slice 1 — actual construction parameter carriers (no inspection selector)", () => {
  const carry = [
    "for i in range(min: 0, max: 0, step: 1) carry total: number = 0 {",
    "  next total = total + 1", "}"
  ];
  const axes = [
    "point A = coordinate(x: 0, y: 0)", "point B = coordinate(x: 3, y: 4)",
    "line AB = segment(start: A, end: B)"
  ];
  const gates = ["const on: boolean = true", "const off: boolean = false"];
  const label = (arg: string) => `text T = label(text: ${arg}, anchor: none, size: 3)`;
  const point = (name: string, x: number, y: number) => ({ name, point: [x, y] as const });
  const text = (value: string) => ({ name: "T", text: value });
  const property = (name: string, key: string) => [name, key] as const;

  type Target =
    | ReturnType<typeof point>
    | ReturnType<typeof text>
    | { name: string; line: readonly [readonly [number, number], readonly [number, number]] }
    | { name: string; absent: true };
  type Case = {
    unit: string; lines: readonly string[]; targets: readonly Target[];
    route?: "ordinary" | "ordered";
    numeric?: ReadonlyArray<readonly [string, string, string, string]>;
    props?: ReadonlyArray<readonly [string, string]>;
    activity?: { enabled: boolean; visible: boolean };
    holes?: ReadonlyArray<readonly [number, string, string]>;
  };
  const rows: Case[] = [
    { unit: "N1 literal", lines: ["point P = coordinate(x: 5, y: 7)"], targets: [point("P", 5, 7)] },
    { unit: "N2 ref-free arithmetic", lines: ["point P = coordinate(x: 2 + 3, y: (2 + 3) * 4)"], targets: [point("P", 5, 20)] },
    ...(["n * 4", "n + 3"] as const).map(y => ({
      unit: `N3 typed axes: ${y}`, route: "ordinary" as const, lines: [
        "const n: number = 2", "group G {", `  point P = coordinate(x: n + 3, y: ${y})`, "}"
      ], targets: [point("P", 5, y === "n * 4" ? 8 : 5)],
      numeric: [["P", "x", "x", "n + 3"], ["P", "y", "y", y]] as const
    })),
    {
      unit: "N4 scalar and geometry property", route: "ordinary",
      lines: [...axes, "const offset: number = 2", "point C = coordinate(x: offset + AB.length, y: 0)"],
      targets: [point("C", 7, 0)], numeric: [["C", "x", "x", "offset + AB.length"]]
    },
    {
      unit: "N5 active polar and between slots", route: "ordinary", lines: [
        "const n: number = 2", "point A = coordinate(x: 0, y: 0)", "point B = coordinate(x: 10, y: 0)",
        "point P = polar(from: A, angle: n * 45, distance: n + 3)",
        "point Q = between(start: A, end: B, ratio: n / 4)",
        "point R = between(start: A, end: B, distance: n + 3)"
      ], targets: [point("P", 0, 5), point("Q", 5, 0), point("R", 5, 0)],
      numeric: [["P", "angleDeg", "angle", "n * 45"], ["P", "distance", "distance", "n + 3"],
        ["Q", "ratio", "ratio", "n / 4"], ["R", "distance", "distance", "n + 3"]]
    },
    {
      unit: "N6 compound line positive control", route: "ordinary",
      lines: ["const n: number = 2", "line L = segment(start: (n + 3, n + 5), end: (10, 10))"],
      targets: [{ name: "L", line: [[5, 7], [10, 10]] }],
      numeric: [["L", "startPoint:x", "start", "(n + 3, n + 5)"], ["L", "startPoint:y", "start", "(n + 3, n + 5)"]]
    },
    {
      unit: "N6 offset inline tuple", route: "ordinary",
      lines: ["const n: number = 2", "point P = offset(from: (n + 3, n + 5), dx: 1, dy: 2)"],
      targets: [point("P", 6, 9)]
    },
    {
      unit: "N6 offset literal control", lines: ["point P = offset(from: (5, 7), dx: 1, dy: 2)"],
      targets: [point("P", 6, 9)]
    },
    {
      unit: "N6 offset authored point control", route: "ordinary",
      lines: ["const n: number = 2", "point Seed = coordinate(x: n + 3, y: n + 5)", "point P = offset(from: Seed, dx: 1, dy: 2)"],
      targets: [point("P", 6, 9)], numeric: [["Seed", "x", "x", "n + 3"], ["Seed", "y", "y", "n + 5"]]
    },
    ...(["ordinary", "ordered"] as const).flatMap(route => {
      const prefix = route === "ordered" ? carry : [];
      const unit = route === "ordered" ? "B2" : "B1";
      return [
        { unit: `${unit} bound hidden`, route, lines: [
          ...prefix, ...gates, "point P = coordinate(x: 5, y: 7, enabled: on, visible: off)"
        ], targets: [point("P", 5, 7)], props: [property("P", "enabled"), property("P", "visible")],
        activity: { enabled: true, visible: false } },
        { unit: `${unit} bound disabled`, route, lines: [
          ...prefix, ...gates, "point P = coordinate(x: 5, y: 7, enabled: off, visible: on)"
        ], targets: [{ name: "P", absent: true as const }], props: [property("P", "enabled"), property("P", "visible")],
        activity: { enabled: false, visible: false } },
        { unit: `${unit} comparison`, route, lines: [
          ...prefix, "point P = coordinate(x: 5, y: 7, visible: (1 == 1))"
        ], targets: [point("P", 5, 7)], props: [property("P", "visible")],
        activity: { enabled: true, visible: true } }
      ] as const;
    }),
    {
      unit: "B2 literal hidden control", route: "ordered",
      lines: [...carry, ...gates, "point P = coordinate(x: 5, y: 7, enabled: true, visible: false)"],
      targets: [point("P", 5, 7)], activity: { enabled: true, visible: false }
    },
    { unit: "C1 literal", lines: [label('"AB"')], targets: [text("AB")], holes: [] },
    { unit: "C1 arithmetic", lines: [label('"sum ${2+3}"')], targets: [text("sum 5")], holes: [[1, "numeric", "2+3"]] },
    { unit: "C1 rounding", lines: [label('"raw ${12.3456}"')], targets: [text("raw 12.346")], holes: [[1, "numeric", "12.3456"]] },
    { unit: "C2 bare binding", route: "ordinary", lines: ['const caption: string = "AB"', label("caption")],
      targets: [text("AB")], props: [property("T", "text")] },
    { unit: "C2 compact typed template", route: "ordinary",
      lines: ["const n: number = 2", "const flag: boolean = false", label('"prefix ${n+3} / ${flag}"')],
      targets: [text("prefix 5 / false")], holes: [[1, "number", "n+3"], [3, "boolean", "flag"]] },
    { unit: "C2 spaced typed control", route: "ordinary",
      lines: ["const n: number = 2", "const flag: boolean = false", label('"prefix ${n + 3} / ${flag}"')],
      targets: [text("prefix 5 / false")], holes: [[1, "number", "n + 3"], [3, "boolean", "flag"]] },
    { unit: "C3 concatenation", route: "ordinary",
      lines: ['const title: string = "縫い代"', "const seam: number = 7", label('title + ": ${seam} mm\\n" + "前身頃"')],
      targets: [text("縫い代: 7 mm\n前身頃")], holes: [[0, "string", "title"], [2, "number", "seam"]] },
    { unit: "C3 empty", lines: [label('""')], targets: [text("")], holes: [] },
    { unit: "C4 geometry inside raw text hole", lines: [...axes, label('"length ${AB.length}"')],
      targets: [text("length 5")], holes: [[1, "numeric", "AB.length"]] }
  ];

  it.each(rows)("$unit", async ({ unit, lines, targets, route, numeric = [], props = [], activity, holes }) => {
    const source = ["nui 1", ...lines].join("\n");
    const fixture = fixtureFromSource(source);
    expect(fixture.compiled!.diagnostics.filter(d => d.severity === "error")).toEqual([]);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const doc = fixture.compiled!.doc;
    const options = optionsFor(fixture);
    const wire = buildRustEvaluationInput(fixture.elements, options);
    expect(wire).not.toHaveProperty("inspectionSelector");
    expect(Boolean(wire.scalarProgram)).toBe(route === "ordinary");
    expect(Boolean(wire.bindingVersions)).toBe(route === "ordered");
    const identity = (name: string) => {
      const elements = fixture.elements.filter(e => e.name === name);
      expect(elements).toHaveLength(1);
      const element = elements[0]!;
      const info = doc.statementMap!.byElementId.get(element.id)!;
      expect(doc.sourceElementsByStatementIndex.get(info.statementIndex)?.id).toBe(element.id);
      expect(doc.statementMap!.elementIdByStatementIndex.get(info.statementIndex)).toBe(element.id);
      const statement = doc.statements[info.statementIndex]!;
      const logical = doc.spans.logicalStatementByRangeFrom.get(statement.documentRange.from)!;
      return { element, index: info.statementIndex, statement, logical };
    };
    const numericWire = wire.scalarExpressionPayload?.numericBindings ?? [];
    expect(numericWire).toEqual(options.numericBindingEntries ?? []);
    expect(numericWire).toHaveLength(numeric.length);
    for (const [name, key, sourceKey, authored] of numeric) {
      const { element, index, statement, logical } = identity(name);
      const position = statement.payloadSpans[sourceKey]!;
      expect(logical.logicalText.slice(position.start, position.end)).toBe(authored);
      const entry = doc.numericBindings!.get(propertyBindingOccurrenceKey(index, key));
      expect(entry?.typedExpression?.type?.kind).toBe("number");
      const runtime = numericWire.filter(e => e.elementId === element.id && e.parameterKey === key);
      expect(runtime).toHaveLength(1);
      expect(runtime[0]).toMatchObject({ expression: entry!.expression, typedExpression: entry!.typedExpression });
      if (unit.startsWith("N3")) {
        // The AST is parsed from the argument itself; reference metadata has
        // the statement-relative and physical origins needed by Source.
        const root = entry!.typedExpression!;
        expect(root).toMatchObject({
          kind: "binary", span: { start: 0, end: 5 },
          left: { kind: "reference", name: "n", span: { start: 0, end: 1 }, nameSpan: { start: 0, end: 1 } },
          right: { kind: "numberLiteral", span: { start: 4, end: 5 }, value: authored.endsWith("4") ? 4 : 3 }
        });
        expect(entry!.references).toHaveLength(1);
        const ref = entry!.references[0]!;
        expect(ref).toMatchObject({
          name: "n", nameSpan: { start: position.start, end: position.start + 1 },
          expressionStart: 0, expressionEnd: 1, site: { statementIndex: index }
        });
        expect(root).toMatchObject({ left: { bindingId: ref.bindingId } });
        const physical = ref.physicalNameSpan!;
        expect(physical.sourceRevision).toBe(doc.spans.sourceMap.sourceRevision);
        expect(physical.segments).toHaveLength(1);
        const segment = physical.segments[0]!;
        expect(doc.spans.sourceMap.source.slice(segment.from, segment.to)).toBe("n");
        expect(doc.spans.sourceMap.source.slice(segment.from, segment.from + authored.length)).toBe(authored);
      }
      if (unit.startsWith("N4")) {
        const id = identity("AB").element.id;
        expect(entry!.expression).toBe(`offset + ${id}.length`);
        expect(runtime[0]!.expression).not.toBe(authored);
        const sourceIndex = authored.indexOf("AB");
        expect(entry!.typedExpression).toMatchObject({
          kind: "binary", span: { start: 0, end: authored.length }, right: {
            kind: "geometryProperty", elementId: id, elementName: "AB", property: "length",
            span: { start: sourceIndex, end: authored.length },
            elementNameSpan: { start: sourceIndex, end: sourceIndex + 2 },
            propertySpan: { start: sourceIndex + 3, end: authored.length }
          }
        });
      }
    }
    if (unit.startsWith("N1") || unit.startsWith("N2")) {
      const { element, statement, logical } = identity("P");
      const x = unit.startsWith("N1") ? "5" : "2 + 3";
      const y = unit.startsWith("N1") ? "7" : "(2 + 3) * 4";
      for (const [axis, authored] of [["x", x], ["y", y]] as const) {
        const span = statement.payloadSpans[axis]!;
        expect(logical.logicalText.slice(span.start, span.end)).toBe(authored);
        const carrier = unit.startsWith("N1") ? Number(authored) : { kind: "expression", expression: authored };
        expect(wire.elements?.find(e => e.id === element.id)).toMatchObject({ [axis]: carrier });
      }
    }
    if (unit === "N6 offset inline tuple") {
      const { element, index, statement, logical } = identity("P");
      const span = statement.payloadSpans.from!;
      expect(logical.logicalText.slice(span.start, span.end)).toBe("(n + 3, n + 5)");
      expect([...(doc.numericBindings?.keys() ?? [])].filter(key => key.startsWith(`${index}:`))).toEqual([]);
      expect(options.numericBindingEntries?.filter(entry => entry.elementId === element.id) ?? []).toEqual([]);
      expect(numericWire.filter(entry => entry.elementId === element.id)).toEqual([]);
      expect(wire.elements?.find(e => e.id === element.id)).toMatchObject({
        fromPoint: {
          mode: "coordinate", x: { kind: "expression", expression: "n + 3" },
          y: { kind: "expression", expression: "n + 5" }
        }
      });
    }
    expect(wire.propertyBindings ?? []).toEqual(options.propertyBindingEntries ?? []);
    expect(wire.propertyBindings ?? []).toHaveLength(props.length);
    for (const [name, key] of props) {
      const { element, index, statement } = identity(name);
      const entry = doc.propertyBindings!.get(propertyBindingOccurrenceKey(index, key))!;
      if (entry.kind === "literal") throw new Error("The designated property has no binding sidecar");
      expect(entry.span).toEqual(statement.payloadSpans[key]);
      const binding = wire.propertyBindings?.find(e => e.elementId === element.id && e.parameterKey === key);
      if (entry.kind === "binding") expect(binding).toMatchObject({ bindingId: entry.bindingId, expectedType: entry.type });
      else expect(binding).toMatchObject({ expression: entry.expression, expectedType: entry.type });
    }
    if (holes) {
      const { element, index, logical } = identity("T");
      const authored = doc.textTemplates!.get(propertyBindingOccurrenceKey(index, "text"));
      expect(options.textTemplateEntriesByElementId?.get(element.id)).toEqual(authored);
      const payload = wire.textTemplates?.find(row => row.elementId === element.id);
      expect(payload?.segments).toHaveLength(authored!.segments.length);
      const actual = authored!.segments.flatMap((s, ordinal) => s.kind === "hole" ? [[
        ordinal, s.holeKind, logical.logicalText.slice(s.contentSpan.start, s.contentSpan.end)
      ]] : []);
      expect(actual).toEqual(holes);
      expect(payload?.segments).toEqual(authored!.segments.map(s => {
        if (s.kind === "literal") return { kind: "literal", cooked: s.cooked };
        if (s.holeKind === "numeric") return { kind: "hole", holeKind: s.holeKind, raw: s.raw };
        return { kind: "hole", holeKind: s.holeKind, expression: s.expression };
      }));
      if (unit.startsWith("C4")) {
        // The raw hole retains source spelling across compile and transport;
        // this is not evidence of a typed or source-mapped runtime leaf.
        expect(payload?.segments[1]).toEqual({ kind: "hole", holeKind: "numeric", raw: "AB.length" });
      }
    } else {
      expect(wire.textTemplates ?? []).toHaveLength(0);
    }

    const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("Missing selected immutable stdio binary");
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
    try {
      const actuals: ReadonlyArray<readonly [string, EvaluationPayload]> = [
        ["TS reference", evaluateElementsReferencePayload(fixture.elements, options)],
        ["Rust stdio", await rust.evaluateInput(wire)]
      ];
      for (const [engine, actual] of actuals) {
        expect.soft(actual, engine).not.toHaveProperty("inspectionResult");
        expect.soft(actual.errors, engine).toEqual([]);
        for (const target of targets) {
          const id = identity(target.name).element.id;
          const geometry = actual.computedGeometry.filter(e => e.elementId === id);
          if ("absent" in target) expect.soft(geometry, engine).toHaveLength(0);
          else {
            expect.soft(geometry, engine).toHaveLength(1);
            const g = geometry[0];
            if ("point" in target) {
              expect.soft(g?.kind, engine).toBe("point");
              if (g?.kind === "point") {
                expect.soft(Math.abs(g.x - target.point[0]), engine).toBeLessThanOrEqual(1e-9);
                expect.soft(Math.abs(g.y - target.point[1]), engine).toBeLessThanOrEqual(1e-9);
              }
            } else if ("line" in target) {
              expect.soft(g, engine).toMatchObject({
                kind: "line", start: { x: target.line[0][0], y: target.line[0][1] },
                end: { x: target.line[1][0], y: target.line[1][1] }
              });
            } else expect.soft(g, engine).toMatchObject({ kind: "text", text: target.text });
          }
        }
        if (activity) {
          const id = identity("P").element.id;
          expect.soft(actual.effectiveEnabledElementIds.includes(id), engine).toBe(activity.enabled);
          expect.soft(actual.effectiveVisibleElementIds.includes(id), engine).toBe(activity.visible);
        }
        if (route === "ordered") {
          const total = doc.bindingAnalysis!.catalog.bindings.find(b => b.name === "total");
          expect.soft(actual.computedScalarBindings, engine).toContainEqual(expect.objectContaining({
            bindingId: total!.id, evaluation: { status: "ok", type: { kind: "number" }, value: { kind: "number", value: 1 } }
          }));
        }
      }
    } finally {
      await rust.dispose();
    }
  }, 90_000);
});
