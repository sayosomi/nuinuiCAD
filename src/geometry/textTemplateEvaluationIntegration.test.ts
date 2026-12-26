// End-to-end coverage for compileDslDocument -> the shared evaluation builders
// used by production routing. Covers escapes, typed holes, geometry graph
// prerequisites, TypeScript reference evaluation, and Rust payload projection.
import { describe, expect, inject, it } from "vitest";
import {
  compileDslDocument,
  geometryPropertiesIn,
  parseScalarExpression,
  parseDslSnapshot,
  resolveGeometryPropertyMetadata,
  typecheckScalarExpression
} from "@nuinuicad/nui-language";
import { compileFreshCanonicalText } from "@nuinuicad/nui-language/document";
import { evaluateWithRustOptions } from "../../test/evaluationParitySupport";
import { evaluationPayloadToResult } from "./evaluationPayload";
import { buildEvaluationOptions } from "./productionEvaluationContext";
import { canUseRustEvaluationForElements } from "./rustEvaluationEligibility";
import { evaluateElements, type EvaluateElementsOptions } from "./evaluate";
import { buildPropertyBindingRuntimeEntries } from "./propertyBindingRuntime";
import { buildTextPropertyBindingRuntimeEntries, buildTextTemplateEntriesByElementId, toRustTextTemplateSegments } from "./textTemplateRuntime";

const evaluateWithProvidedRust = (
  elements: Parameters<typeof evaluateWithRustOptions>[1],
  options: Parameters<typeof evaluateWithRustOptions>[2]
) => {
  const prebuiltBinaryPath = inject("rustFixtureParityBinaryPath" as never) as unknown;
  if (typeof prebuiltBinaryPath !== "string" || prebuiltBinaryPath.trim().length === 0) {
    throw new Error("rustFixtureParityBinaryPath was not provided as a non-empty path");
  }
  return evaluateWithRustOptions(process.cwd(), elements, options, { prebuiltBinaryPath });
};

/** Mirrors the production evaluation-options wiring exactly - the same entry
 * builders and conditional spreads - so this test exercises the real shared
 * evaluation shape, not a hand-rolled substitute. */
const productionEvaluationOptions = (compiled: ReturnType<typeof compileDslDocument>): EvaluateElementsOptions => {
  const elementIdByStatementIndex = compiled.statementMap?.elementIdByStatementIndex ?? new Map();
  const textTemplateEntriesByElementId = compiled.textTemplates
    ? buildTextTemplateEntriesByElementId({ textTemplates: compiled.textTemplates, elementIdByStatementIndex })
    : undefined;
  const propertyBindingEntries =
    compiled.scalarProgram && compiled.propertyBindings
      ? buildPropertyBindingRuntimeEntries(
          { propertyBindings: compiled.propertyBindings, elementIdByStatementIndex },
          compiled.document?.elements ?? []
        )
      : undefined;
  const textPropertyBindingEntries =
    compiled.scalarProgram && compiled.propertyBindings
      ? buildTextPropertyBindingRuntimeEntries(
          { propertyBindings: compiled.propertyBindings, elementIdByStatementIndex },
          compiled.document?.elements ?? []
        )
      : undefined;
  return {
    ...(compiled.scalarProgram ? { scalarProgram: compiled.scalarProgram } : {}),
    ...(propertyBindingEntries?.length ? { propertyBindingEntries } : {}),
    ...(textTemplateEntriesByElementId?.size ? { textTemplateEntriesByElementId } : {}),
    ...(textPropertyBindingEntries?.length ? { textPropertyBindingEntries } : {})
  };
};

const evaluateSource = (source: string, assignedStatementIds?: Map<number, string>) => {
  const compiled = compileDslDocument(source, { assignedStatementIds, stagedRootScalarReferenceRoles: true });
  expect(compiled.diagnostics).toEqual([]);
  expect(compiled.document).not.toBeNull();
  const elements = compiled.document!.elements;
  const options = productionEvaluationOptions(compiled);
  // Element ids are auto-generated unless assignedStatementIds supplies one
  // for that statement - look the text element up by type/name instead of
  // guessing its id, mirroring how the app itself never assumes a fixed id.
  const textElementId = elements.find((element) => element.type === "text" && element.name === "T")?.id;
  return { compiled, elements, options, textElementId, result: evaluateElements(elements, options) };
};

it.each(["Edge#length", "Outer.Edge#length"])(
  "does not rescue an authored template from an incompatible lexical owner: %s",
  expression => {
    const source = [
      "nui 1",
      "namespace Outer {",
      "  line Edge = segment(start: (0, 0), end: (12, 0))",
      "  namespace Inner {",
      `    text T = label(text: "\${${expression}}", anchor: (0, 10), size: 3)`,
      "    const Edge: number = 7",
      "  }",
      "}"
    ].join("\n");
    const compiled = compileDslDocument(source, { stagedRootScalarReferenceRoles: true });
    expect(compiled.diagnostics).toContainEqual(expect.objectContaining({
      severity: "error", line: 5, code: "text-template-hole-invalid"
    }));
  }
);

it.each([
  "distance(I.P#start, A)",
  "distance(I.P#end, A)",
  "lineAngle(I.P#start, I.Edge#end)",
  "lineDistance(A, I.Edge#start)"
])("rejects an incompatible public selector in a label geometry builtin: %s", expression => {
  const source = [
    "nui 1",
    "module M() {",
    "  point P = coordinate(x: 3, y: 4)",
    "  line Edge = segment(start: (0, 0), end: (0, 17))",
    "  export { P: P, Edge: Edge }",
    "}",
    "instance I = M()",
    "point A = coordinate(x: 0, y: 0)",
    `text T = label(text: "\${${expression}}", anchor: A, size: 3)`
  ].join("\n");
  const parsed = parseDslSnapshot({ normalizedSource: source, sourceRevision: 0 }, true);
  const compiled = compileDslDocument(source, { preparsed: parsed,
    assignedStatementIds: new Map(parsed.statements.map((_, index) => [index, `invalid-point-selector-${index}`])) });
  expect(compiled.document).toBeNull();
  expect(compiled.diagnostics).toContainEqual(expect.objectContaining({
    severity: "error", code: "text-template-hole-invalid", line: 9
  }));
});

it.each([
  ["distance(Edge#start, Edge#end)", "5"],
  ["lineAngle(Horizontal#start, Vertical#end)", "90"],
  ["distance(A, B)", "5"],
  ["distance(A, Edge#end)", "5"],
  ["distance(G::Edge#start, G::Edge#end)", "13"],
  ["distance(Parts.Bit#start, Parts.Bit#end)", "5"],
  ["distance(Saved#start, Saved#end)", "15"],
  ["distance(m.P, A)", "5"],
  ["distance(m.Edge#start, A)", "0"],
  ["distance(m.Edge#end, A)", "17"],
  ["distance(m.Edge#start, m.Edge#end)", "17"],
  ["lineAngle(m.Edge#start, Vertical#end)", "0"],
  ["lineDistance(B, m.Edge)", "3"]
])("evaluates authored geometry builtin %s in a root label", (expression, expected) => {
  const source = [
    "nui 1",
    "point A = coordinate(x: 0, y: 0)",
    "point B = coordinate(x: 3, y: 4)",
    "line Edge = segment(start: A, end: B)",
    ...(expression.includes("Parts.") ? ["extract Parts(source: Edge, parts: [Bit: start..end])"] : []),
    "line Horizontal = segment(start: (0, 0), end: (5, 0))",
    "line Vertical = segment(start: (0, 0), end: (0, 6))",
    "namespace G {",
    "  line Edge = segment(start: (0, 0), end: (5, 12))",
    "}",
    ...(expression.includes("Saved#") ? ["const Saved: line = segment(start: (0, 0), end: (9, 12))"] : []),
    ...(expression.includes("m.") ? [
      "module M() {", "  point P = coordinate(x: 3, y: 4)",
      "  line Edge = segment(start: (0, 0), end: (0, 17))",
      "  export { P: P, Edge: Edge }", "}", "instance m = M()"
    ] : []),
    `text T = label(text: "value=\${${expression}}", anchor: (0, 10), size: 3)`
  ].join("\n");
  const parsed = parseDslSnapshot({ normalizedSource: source, sourceRevision: 0 }, true);
  const compiled = compileDslDocument(source, { preparsed: parsed, stagedRootScalarReferenceRoles: true,
    assignedStatementIds: new Map(parsed.statements.map((_, index) => [index, `label-builtin-${index}`])) });
  expect(compiled.diagnostics).toEqual([]);
  if (!compiled.document || !compiled.statementMap || !compiled.majorVersion) throw new Error("Expected a compiled document");
  const elements = compiled.document.elements;
  const options = buildEvaluationOptions({ compiledDocument: { ...compiled, document: compiled.document,
    statementMap: compiled.statementMap, majorVersion: compiled.majorVersion }, evaluationLimitIndex: undefined });
  const label = elements.find(element => element.name === "T")!;
  for (const result of [evaluateElements(elements, options), evaluationPayloadToResult(evaluateWithProvidedRust(elements, options))]) {
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.get(label.id)).toMatchObject({ kind: "text", text: `value=${expected}` });
  }
  if (expression.includes("m.Edge")) {
    for (const invalid of ["m::Edge", "m.Private", "m.Missing"]) {
      const wrong = source.replace("  line Edge", "  line Private = segment(start: (0, 0), end: (0, 90))\n  line Edge")
        .replace("m.Edge", invalid);
      const invalidParsed = parseDslSnapshot({ normalizedSource: wrong, sourceRevision: 0 }, true);
      const rejected = compileDslDocument(wrong, { preparsed: invalidParsed, stagedRootScalarReferenceRoles: true,
        assignedStatementIds: new Map(invalidParsed.statements.map((_, index) => [index, `invalid-label-builtin-${index}`])) });
      expect(rejected.document).toBeNull();
      expect(rejected.diagnostics).toContainEqual(expect.objectContaining({ code: "text-template-hole-invalid", severity: "error" }));
    }
  }
});

const indexedLabelSource = (expression: string) => [
  "nui 1",
  "point A = coordinate(x: 0, y: 0)",
  "point P = coordinate(x: 3, y: 4)",
  "line First = segment(start: A, end: P)",
  "line Second = segment(start: (0, 5), end: (0, 17))",
  "const Ps: point[] = [A, P]",
  "const Edges: line[] = [First, Second]",
  "const i: number = 1",
  "const Derived: point[] = [Second#start, Second#end]",
  "const Alias: line[] = Edges",
  `text T = label(text: "value=\${${expression}}", anchor: A, size: 3)`
].join("\n");

const compileIndexedLabel = (expression: string) => {
  const source = indexedLabelSource(expression);
  const preparsed = parseDslSnapshot({ normalizedSource: source, sourceRevision: 0 }, true);
  return compileDslDocument(source, { preparsed, stagedRootScalarReferenceRoles: true,
    assignedStatementIds: new Map(preparsed.statements.map((_, index) => [index, `indexed-label-${index}`])) });
};

it.each(["1", "i"].flatMap(index => ["start", "end"].map(endpoint => [index, endpoint])))(
  "refuses an indexed point endpoint in a label: [%s]#%s",
  (index, endpoint) => {
    const expression = `distance(Ps[${index}]#${endpoint}, A)`;
    const compiled = compileIndexedLabel(expression);
    expect(compiled.document).toBeNull();
    expect(compiled.diagnostics).toContainEqual(expect.objectContaining({
      severity: "error", code: "text-template-hole-invalid", line: 11
    }));
  }
);

it.each([
  "distance(Derived[1]#start, A)", "distance(Derived[i]#end, A)",
  "lineAngle(Ps[1]#start, Edges[0]#end)", "lineAngle(Ps[i]#end, Edges[0]#end)",
  "distance(Edges[i]#end, A)", "distance(Edges[2]#start, A)"
])("refuses a nonrepresentable indexed label target: %s", expression => {
  const compiled = compileIndexedLabel(expression);
  expect(compiled.document).toBeNull();
  expect(compiled.diagnostics).toContainEqual(expect.objectContaining({
    severity: "error", code: "text-template-hole-invalid", line: 11
  }));
});

it.each([
  ["distance(Ps[1], A)", "5"],
  ["distance(Ps[i], A)", "5"],
  ["distance(Edges[1]#start, A)", "5"],
  ["distance(Derived[1], A)", "17"],
  ["distance(Derived[i], A)", "17"],
  ["distance(Alias[1]#end, A)", "17"],
  ["distance(Edges[1]#start, Edges[1]#end)", "12"],
  ["lineAngle(Edges[0]#start, Edges[i]#end)", "36.87"]
])("evaluates the exact indexed label operand %s", (expression, expected) => {
  const compiled = compileIndexedLabel(expression);
  expect(compiled.diagnostics).toEqual([]);
  if (!compiled.document || !compiled.statementMap || !compiled.majorVersion) throw new Error("Expected a compiled document");
  const elements = compiled.document.elements;
  const options = buildEvaluationOptions({ compiledDocument: { ...compiled, document: compiled.document,
    statementMap: compiled.statementMap, majorVersion: compiled.majorVersion }, evaluationLimitIndex: undefined });
  const label = elements.find(element => element.name === "T")!;
  for (const result of [evaluateElements(elements, options), evaluationPayloadToResult(evaluateWithProvidedRust(elements, options))]) {
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.get(label.id)).toMatchObject({ kind: "text", text: `value=${expected}` });
  }
});

it("keeps authored label measurements on their selected stage and rejects legacy endpoint spellings", () => {
  const source = [
    "nui 1",
    'text Before = label(text: "${distance(Edge#start, Edge#end)}", anchor: (0, 10), size: 3)',
    "line Edge = segment(start: (0, 0), end: (3, 4))",
    "move Edge(from: (0, 0), to: (10, 0), scale: 2)",
    'text After = label(text: "${distance(Edge#start, Edge#end)}", anchor: (0, 20), size: 3)'
  ].join("\n");
  const optionsForTest = { stagedRootScalarReferenceRoles: true } as const;
  const compiled = compileDslDocument(source, optionsForTest);
  expect(compiled.diagnostics).toEqual([]);
  if (!compiled.document || !compiled.statementMap || !compiled.majorVersion) throw new Error("Expected a compiled document");
  const elements = compiled.document.elements;
  const owner = elements.find(element => element.name === "Edge")!.id;
  for (const name of ["Before", "After"]) {
    const id = elements.find(element => element.name === name)!.id;
    expect(compiled.typedDependencyGraph?.edges).toContainEqual(expect.objectContaining({
      from: expect.objectContaining({ kind: "element", id }),
      to: expect.objectContaining({ kind: "geometry-stage", ownerId: owner }),
      requiredness: "required"
    }));
  }
  const options = buildEvaluationOptions({ compiledDocument: { ...compiled, document: compiled.document,
    statementMap: compiled.statementMap, majorVersion: compiled.majorVersion }, evaluationLimitIndex: undefined });
  for (const result of [evaluateElements(elements, options), evaluationPayloadToResult(evaluateWithProvidedRust(elements, options))]) {
    expect(result.errors).toEqual([]);
    for (const [name, text] of [["Before", "5"], ["After", "10"]]) {
      expect(result.computedGeometry.get(elements.find(element => element.name === name)!.id)).toMatchObject({ kind: "text", text });
    }
  }
  for (const spelling of ["Edge:start", "Edge.start", "Edge#length"]) {
    expect(compileDslDocument(source.replace("Edge#start", spelling), optionsForTest).document).toBeNull();
  }
});

describe("Task 27 production routing: compileDslDocument -> evaluateElements/canUseRustEvaluationForElements", () => {
  it("前身頃を2枚カット: a typed string hole evaluates via the AST path", () => {
    const { result, textElementId } = evaluateSource(
      ["nui 1", 'const ラベル: string = "前身頃"', 'text T = label(text: "${ラベル}を2枚カット", anchor: none, size: 3)'].join("\n"),
      new Map([[1, "test:label"]])
    );
    expect(result.errors).toHaveLength(0);
    expect(result.computedGeometry.get(textElementId!)).toMatchObject({ kind: "text", text: "前身頃を2枚カット" });
  });

  it("nui 1 numeric interpolation: a typed number hole formats to max 3 decimals", () => {
    const { result, textElementId } = evaluateSource(
      ["nui 1", "const 寸法: number = 12.3456", 'text T = label(text: "寸法=${寸法}mm", anchor: none, size: 3)'].join("\n"),
      new Map([[1, "test:size"]])
    );
    expect(result.errors).toHaveLength(0);
    expect(result.computedGeometry.get(textElementId!)).toMatchObject({ kind: "text", text: "寸法=12.346mm" });
  });

  it("keeps ordinary Record fields and authored geometry properties distinct in the same label", () => {
    const source = [
      "nui 1",
      "record SeamSettings(width: number)",
      "const settings: SeamSettings = SeamSettings(width: 5)",
      "line Seam = segment(start: (0, 0), end: (settings.width, 0))",
      'text T = label(text: "${settings.width} / ${Seam#length}", anchor: none, size: 3)'
    ].join("\n");
    const options = { stagedRootScalarReferenceRoles: true as const, assignedStatementIds: new Map([
      [1, "test:record"], [2, "test:settings"], [3, "test:seam"], [4, "test:label"]
    ]) };
    const compiled = compileDslDocument(source, options);
    expect(compiled.diagnostics).toEqual([]);
    const elements = compiled.document!.elements;
    const label = elements.find(element => element.name === "T")!;
    const line = elements.find(element => element.name === "Seam")!;
    const template = compiled.textTemplates?.values().next().value;
    const binding = compiled.bindingAnalysis?.catalog.bindings.find(entry => entry.name === "settings.width");
    expect(binding).toBeDefined();
    expect(template?.dependencies).toEqual([expect.objectContaining({ bindingId: binding!.id, name: "settings.width" })]);
    expect(template?.segments).toEqual(expect.arrayContaining([
      expect.objectContaining({ expression: expect.objectContaining({ kind: "reference", bindingId: binding!.id }) }),
      expect.objectContaining({ expression: expect.objectContaining({ kind: "geometryProperty", elementId: line.id, property: "length" }) })
    ]));
    const runtimeOptions = buildEvaluationOptions({
      compiledDocument: { ...compiled, document: compiled.document!, statementMap: compiled.statementMap!, majorVersion: 1 },
      evaluationLimitIndex: undefined
    });
    const ts = evaluateElements(elements, runtimeOptions);
    const rust = evaluationPayloadToResult(evaluateWithProvidedRust(elements, runtimeOptions));
    for (const result of [ts, rust]) {
      expect(result.errors).toEqual([]);
      expect(result.computedGeometry.get(label.id)).toMatchObject({ kind: "text", text: "5 / 5" });
    }

    for (const invalid of ["settings#width", "Seam.length", "settings.missing"]) {
      const rejected = compileDslDocument(source.replace("settings.width}", invalid + "}"), options);
      expect(rejected.diagnostics).toEqual(expect.arrayContaining([expect.objectContaining({ severity: "error" })]));
    }
  });

  it("resolves a group-qualified geometry property into the text hole, graph edge, and Rust payload", () => {
    const source = [
      "nui 1",
      "namespace G {",
      "  line L = segment(start: (0, 0), end: (10, 0))",
      "}",
      'text T = label(text: "${G::L#length}", anchor: (0, 10), size: 3)'
    ].join("\n");
    const { compiled, elements, options, result, textElementId } = evaluateSource(source);
    const line = elements.find((element) => element.type === "line" && element.name === "L");
    const textElement = elements.find((element) => element.id === textElementId);
    const template = compiled.textTemplates?.values().next().value;
    const hole = template?.segments.find((segment) => segment.kind === "hole");
    if (!line || !textElement || !textElementId || !template || !hole) {
      throw new Error("Expected the fixture to compile a line, text element, and text-template hole.");
    }

    const elementIdByStatementIndex = compiled.statementMap?.elementIdByStatementIndex ?? new Map<number, string>();
    const sourceOrderByElementId = new Map([...elementIdByStatementIndex].map(([index, elementId]) => [elementId, index]));
    const textSourceOrder = sourceOrderByElementId.get(textElement.id);
    const lineSourceOrder = sourceOrderByElementId.get(line.id);
    if (textSourceOrder === undefined || lineSourceOrder === undefined) {
      throw new Error("Expected source-order positions for both the line and text element.");
    }
    const expressionText = "G::L#length";
    const parsed = parseScalarExpression(expressionText, { start: 0, end: expressionText.length }, { rolePostfix: true });
    if (!parsed.ast) throw new Error("Expected the geometry property expression to parse.");
    const resolution = resolveGeometryPropertyMetadata(parsed.ast, elements, sourceOrderByElementId, {
      currentElement: textElement,
      currentSourceOrder: textSourceOrder,
      // The low-level resolver takes lexical proof as input. The separately
      // compiled template and graph below must obtain the same ID themselves.
      resolveAuthoredGeometryReceiver: (receiver, member) =>
        receiver.name === "G::L" && member === undefined ? line.id : null
    });
    const typed = typecheckScalarExpression(parsed.ast, {
      expectedType: null,
      references: [],
      geometryPropertyReferences: resolution.geometryPropertyReferences
    });
    const canonicalProperty = {
      elementId: line.id,
      property: "length",
      stagePath: ["final"],
      targetSourceOrder: lineSourceOrder,
      type: { kind: "number" }
    };
    const typedProperties = geometryPropertiesIn(typed.typed);
    const targetEdges = compiled.typedDependencyGraph?.edges.filter((edge) =>
      edge.from.kind === "element" &&
      edge.from.id === textElement.id &&
      ((edge.to.kind === "element" && edge.to.id === line.id) ||
        (edge.to.kind === "geometry-stage" && edge.to.ownerId === line.id))
    ) ?? [];
    const rustPayload = toRustTextTemplateSegments(template);

    expect.soft(resolution.issues).toEqual([]);
    expect.soft(resolution.geometryPropertyReferences.get(parsed.ast.span.start)).toMatchObject(canonicalProperty);
    expect.soft(typed.diagnostics).toEqual([]);
    expect.soft(typedProperties).toEqual([expect.objectContaining(canonicalProperty)]);
    expect.soft(hole).toMatchObject({
      kind: "hole",
      holeKind: "number",
      expression: expect.objectContaining({ kind: "geometryProperty", ...canonicalProperty })
    });
    expect.soft(targetEdges).toEqual(expect.arrayContaining([
      expect.objectContaining({
        kind: "geometry-property",
        from: expect.objectContaining({ kind: "element", id: textElement.id }),
        to: expect.objectContaining({ kind: "geometry-stage", ownerId: line.id, stagePath: ["final"] }),
        requiredness: "required"
      })
    ]));
    expect.soft(rustPayload).toEqual([
      expect.objectContaining({
        kind: "hole",
        holeKind: "number",
        expression: expect.objectContaining({ kind: "geometryProperty", ...canonicalProperty })
      })
    ]);
    expect.soft(result.errors.filter((error) => error.elementId === textElement.id)).toEqual([]);
    expect.soft(result.computedGeometry.get(textElement.id)).toMatchObject({ kind: "text", text: "10" });
    const rust = evaluationPayloadToResult(evaluateWithProvidedRust(elements, options));
    expect(rust.errors).toEqual([]);
    expect(rust.computedGeometry.get(textElement.id)).toMatchObject({ kind: "text", text: "10" });
  });

  it("evaluates same-group, root, and cross-group geometry properties to 10", () => {
    const { compiled, elements, result } = evaluateSource([
      "nui 1",
      "namespace G {",
      "  line L = segment(start: (0, 0), end: (10, 0))",
      '  text Same = label(text: "${L#length}", anchor: (0, 10), size: 3)',
      "}",
      'text Root = label(text: "${G::L#length}", anchor: (0, 20), size: 3)',
      "namespace Test {",
      '  text Cross = label(text: "${G::L#length}", anchor: (0, 30), size: 3)',
      "}"
    ].join("\n"));
    const line = elements.find((element) => element.type === "line" && element.name === "L");
    if (!line) throw new Error("Expected the source group to compile its line.");

    for (const name of ["Same", "Root", "Cross"]) {
      const textElement = elements.find((element) => element.type === "text" && element.name === name);
      if (!textElement) throw new Error(`Expected text element ${name}.`);
      expect(result.errors.filter((error) => error.elementId === textElement.id)).toEqual([]);
      expect(result.computedGeometry.get(textElement.id)).toMatchObject({ kind: "text", text: "10" });
      expect(compiled.typedDependencyGraph?.edges).toContainEqual(expect.objectContaining({
          kind: "geometry-property",
          from: expect.objectContaining({ kind: "element", id: textElement.id }),
          to: expect.objectContaining({ kind: "geometry-stage", ownerId: line.id, stagePath: ["final"] }),
          requiredness: "required"
        }));
    }
  });

  it("escaped braces are literal, not holes, even though the cooked element.text would fool the old regex evaluator", () => {
    const { result, textElementId } = evaluateSource(["nui 1", 'text T = label(text: "cost \\{5\\} yen", anchor: none, size: 3)'].join("\n"));
    expect(result.errors).toHaveLength(0);
    expect(result.computedGeometry.get(textElementId!)).toMatchObject({ kind: "text", text: "cost {5} yen" });
  });

  it("\\n escape produces a real newline in the evaluated text", () => {
    const { result, textElementId } = evaluateSource(["nui 1", 'text T = label(text: "line1\\nline2", anchor: none, size: 3)'].join("\n"));
    expect(result.errors).toHaveLength(0);
    expect(result.computedGeometry.get(textElementId!)).toMatchObject({ kind: "text", text: "line1\nline2" });
  });

  it("poison: a hole referencing a binding whose initializer fails evaluates to a fail-closed error, no computed geometry", () => {
    const { result, textElementId } = evaluateSource(
      ["nui 1", "const 割り算: number = 1 / 0", 'text T = label(text: "${割り算}", anchor: none, size: 3)'].join("\n"),
      new Map([[1, "test:divide"]])
    );
    expect(result.computedGeometry.get(textElementId!)).toBeUndefined();
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0].elementId).toBe(textElementId);
  });

  it("multi-hole order: the first failing hole in source order is the one reported", () => {
    const { result, textElementId } = evaluateSource(
      [
        "nui 1",
        "const 割り算: number = 1 / 0",
        "const 有効: number = 5",
        'text T = label(text: "first=${割り算} second=${有効}", anchor: none, size: 3)'
      ].join("\n"),
      new Map([
        [1, "test:divide"],
        [2, "test:valid"]
      ])
    );
    expect(result.computedGeometry.get(textElementId!)).toBeUndefined();
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0].message).toContain("評価できません");
  });

  it("bare binding text.text materializes the bound string, evaluated through the (holeless) AST path", () => {
    const { result, textElementId } = evaluateSource(
      ["nui 1", 'const ラベル: string = "前身頃"', "text T = label(text: ラベル, anchor: none, size: 3)"].join("\n"),
      new Map([[1, "test:label"]])
    );
    expect(result.errors).toHaveLength(0);
    expect(result.computedGeometry.get(textElementId!)).toMatchObject({ kind: "text", text: "前身頃" });
  });

  it("evaluates the declarations/templates fixture while retaining typed template dependencies", () => {
    const { compiled, elements, options, result } = evaluateSource([
      "nui 1",
      "const length: number = 12.3456",
      'const label: string = "前身頃"',
      "const printed: boolean = true",
      "const side: choice(right, left) = left",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: length, y: 0)",
      "line AB = segment(start: A, end: B)",
      'text Label = label(text: "\\{draft\\} ${label} ${length}\\n", anchor: none, size: 3)',
      "text Bare = label(text: label, anchor: none, size: 3)"
    ].join("\n"), new Map([
      [1, "fixture:length"],
      [2, "fixture:label"],
      [3, "fixture:printed"],
      [4, "fixture:side"]
    ]));
    const label = elements.find((element) => element.type === "text" && element.name === "Label")!;
    const bare = elements.find((element) => element.type === "text" && element.name === "Bare")!;
    const templateEdges = compiled.typedDependencyGraph?.edges.filter((edge) =>
      edge.kind === "template-hole" && edge.from.kind === "element" && edge.from.id === label.id
    ) ?? [];
    const templateBindingNames = templateEdges.map((edge) => {
      if (edge.to.kind !== "binding") {
        throw new Error(`Expected template dependency to target a binding, received ${edge.to.kind}.`);
      }
      return edge.to.name;
    });

    expect(result.errors.filter((error) => error.elementId === label.id || error.elementId === bare.id)).toEqual([]);
    expect(result.computedGeometry.get(label.id)).toMatchObject({ kind: "text", text: "{draft} 前身頃 12.346\n" });
    expect(result.computedGeometry.get(bare.id)).toMatchObject({ kind: "text", text: "前身頃" });
    expect(templateBindingNames.sort()).toEqual(["label", "length"]);
    expect(canUseRustEvaluationForElements(elements, options)).toBe(true);
  });

  it("makes a nui 1 document with a typed text hole Rust-eligible", () => {
    const { elements, options } = evaluateSource(
      ["nui 1", 'const ラベル: string = "前身頃"', 'text T = label(text: "${ラベル}を2枚カット", anchor: none, size: 3)'].join("\n"),
      new Map([[1, "test:label"]])
    );
    expect(canUseRustEvaluationForElements(elements, options)).toBe(true);
  });

  it("makes a nui 1 document with a bare binding text.text property Rust-eligible", () => {
    const { elements, options } = evaluateSource(
      ["nui 1", 'const ラベル: string = "前身頃"', "text T = label(text: ラベル, anchor: none, size: 3)"].join("\n"),
      new Map([[1, "test:label"]])
    );
    expect(canUseRustEvaluationForElements(elements, options)).toBe(true);
  });

  it("makes literal-only nui 1 text Rust-eligible without a scalar program", () => {
    const { elements, options } = evaluateSource(["nui 1", 'text T = label(text: "plain text", anchor: none, size: 3)'].join("\n"));
    expect(options.scalarProgram).toBeUndefined();
    expect(canUseRustEvaluationForElements(elements, options)).toBe(true);
  });
});

describe("#2240 root typed label holes use canonical values without a const consumer", () => {
  const collection = ["const numbers: number[] = [10, 20, 30]", "const i: number = 0"];
  const records = ["record Inner(x: number)", "record Box(inner: Inner?)"];
  const present = [...records, "const inner: Inner = Inner(x: 7)", "const aliased: Box = Box(inner: inner)"];
  const absent = [...records, "const aliased: Box = Box(inner: none)"];
  const point = ["point A = coordinate(x: 12, y: 4)", "const p: point = A"];
  const label = (value: string) => `text T = label(text: "${value}", anchor: none, size: 3)`;
  it.each([
    ["array relative", collection, "${numbers[i + 1]} ${numbers.length}", "20 3"],
    ["array absolute", collection, "${::numbers[::i + 1]} ${::numbers.length}", "20 3"],
    ["optional present relative", present, "${aliased.inner?.x ?? 0}", "7"],
    ["optional present absolute", present, "${::aliased.inner?.x ?? 0}", "7"],
    ["optional none relative", absent, "${aliased.inner?.x ?? 0}", "0"],
    ["optional none absolute", absent, "${::aliased.inner?.x ?? 0}", "0"],
    ["immutable point", point, "${p#x} ${::p#x}", "12 12"],
    ["immutable line hash", ["line L = segment(start: (0, 0), end: (5, 0))", "const saved: line = L"], "${saved#length}", "5"],
    ["const control", [...collection, "const selected: number = numbers[i + 1]", "const count: number = numbers.length"],
      "${selected} ${count}", "20 3"],
    ["ordinary drawable control", ["point A = coordinate(x: 12, y: 4)"], "${A#x}", "12"]
  ] as const)("%s", (_name, declarations, hole, expected) => {
    const source = ["nui 1", ...declarations, label(hole)].join("\n");
    const snapshot = compileFreshCanonicalText(source);
    expect(snapshot.diagnostics).toEqual([]);
    expect(snapshot.doc).not.toBeNull();
    const { doc } = snapshot;
    const options = buildEvaluationOptions({ compiledDocument: doc, evaluationLimitIndex: doc.document.evaluationLimitIndex });
    const result = evaluateElements(doc.document.elements, options);
    expect(result.errors).toEqual([]);
    const id = doc.document.elements.find(element => element.type === "text" && element.name === "T")?.id;
    expect(id).toBeDefined();
    expect(result.computedGeometry.get(id!)).toMatchObject({ kind: "text", text: expected });
  });
  it.each([
    ["immutable point dot", point, "${p.x}", "dot"],
    ["absolute immutable point dot", point, "${::p.x}", "dot"],
    ["immutable line dot", ["line L = segment(start: (0, 0), end: (5, 0))", "const saved: line = L"], "${saved.length}", "dot"],
    ["retired Module qualifier", [
      "module M() {\n  const Values: number[] = [10, 20]\n  export { Values: Values }\n}", "instance I = M()"
    ], "${I::Values.length}", "dot"],
    ["unknown name", collection, "${unavailable[i]}", undefined],
    ["nominal field does not exist", present, "${aliased.inner?.noSuchField ?? 0}", undefined],
    ["a record is not a label scalar", present, "${aliased}", undefined],
    ["an array is not a label scalar", collection, "${numbers}", undefined]
  ] as const)("rejects %s without publishing a typed template", (_name, declarations, hole, rejectedRole) => {
    const source = ["nui 1", ...declarations, label(hole)].join("\n");
    const snapshot = compileFreshCanonicalText(source);
    expect(snapshot.status).toBe("fatal");
    expect(snapshot.diagnostics.some(diagnostic => diagnostic.severity === "error" &&
      diagnostic.line === source.split("\n").length && diagnostic.exactSpanOnly && diagnostic.physicalSpan)).toBe(true);
    if (rejectedRole === "dot") {
      const marker = source.lastIndexOf(hole) + hole.lastIndexOf(".");
      expect(snapshot.diagnostics).toEqual([expect.objectContaining({
        code: "text-template-hole-invalid",
        severity: "error",
        exactSpanOnly: true,
        physicalSpan: expect.objectContaining({ segments: [{ from: marker, to: marker + 1 }] })
      })]);
    }
  });

});

it.each(["", "::"])("lowers a direct nominal record collection field hole in both evaluators (%s)", prefix => {
  const source = [
    "nui 1",
    "record Pair(x: number)",
    "const pairs: Pair[] = [Pair(x: 7), Pair(x: 9)]",
    "const idx: number = 1",
    `text T = label(text: "\${${prefix}pairs[${prefix}idx].x}", anchor: none, size: 3)`
  ].join("\n");
  const snapshot = compileFreshCanonicalText(source);
  expect(snapshot.diagnostics).toEqual([]);
  expect(snapshot.doc).not.toBeNull();
  const { doc } = snapshot;
  const hole = doc.textTemplates?.values().next().value?.segments[0];
  expect(hole).toMatchObject({
    kind: "hole", holeKind: "number", canonicalRootValue: true,
    expression: { kind: "collectionIndex", type: { kind: "number" },
      index: { kind: "reference", type: { kind: "number" } } }
  });
  if (hole?.kind !== "hole" || hole.holeKind !== "number" || hole.expression.kind !== "collectionIndex")
    throw new Error("missing runtime nominal field projection");
  const projectedId = hole.expression.collectionValueId;
  const descriptor = doc.scalarProgram?.collectionValues?.find(value => value.valueId === projectedId);
  expect(descriptor).toMatchObject({ kind: "recordField",
    sourceValueId: doc.statementMap.statementIdByStatementIndex?.get(2),
    field: { recordStatementId: doc.statementMap.statementIdByStatementIndex?.get(1), fieldIndex: 0 } });
  const elements = doc.document.elements;
  const options = buildEvaluationOptions({ compiledDocument: doc, evaluationLimitIndex: doc.document.evaluationLimitIndex });
  const elementId = elements.find(element => element.name === "T")!.id;
  const ts = evaluateElements(elements, options);
  const rust = evaluationPayloadToResult(evaluateWithProvidedRust(elements, options));
  for (const result of [ts, rust]) {
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.get(elementId)).toMatchObject({ kind: "text", text: "9" });
  }
});

it("keeps the two independent indexes of a nominal record-field collection in a direct typed hole", () => {
  const source = [
    "nui 1",
    "record Row(xs: number[])",
    "const rows: Row[] = [Row(xs: [7, 8]), Row(xs: [9, 10])]",
    "const outer: number = 1",
    "const inner: number = 1",
    'text T = label(text: "${::rows[::outer].xs[::inner]}", anchor: none, size: 3)'
  ].join("\n");
  const snapshot = compileFreshCanonicalText(source);
  expect(snapshot.diagnostics).toEqual([]);
  expect(snapshot.doc).not.toBeNull();
  const { doc } = snapshot;
  const template = doc.textTemplates?.values().next().value;
  const hole = template?.segments[0];
  if (hole?.kind !== "hole" || hole.holeKind !== "number" || hole.expression.kind !== "collectionIndex")
    throw new Error("missing field collection index");
  expect(hole.canonicalRootValue).toBe(true);
  const fieldProjection = hole.expression.collectionSelection;
  const ids = doc.statementMap.statementIdByStatementIndex;
  expect(hole.expression.index).toMatchObject({ kind: "reference", bindingId: "binding:" + ids?.get(4) });
  expect(hole.expression.collectionValueId).toBeNull();
  expect(fieldProjection?.index).toMatchObject({kind:"reference",bindingId:"binding:"+ids?.get(3)});
  expect(fieldProjection?.candidateValueIds).toHaveLength(2);
  expect(fieldProjection?.candidateValueIds.every(id=>doc.scalarProgram?.collectionValues?.some(value=>value.valueId===id))).toBe(true);
  const elements = doc.document.elements;
  const options = buildEvaluationOptions({ compiledDocument: doc, evaluationLimitIndex: doc.document.evaluationLimitIndex });
  const elementId = elements.find(element => element.name === "T")!.id;
  for (const result of [
    evaluateElements(elements, options),
    evaluationPayloadToResult(evaluateWithProvidedRust(elements, options))
  ]) {
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.get(elementId)).toMatchObject({ kind: "text", text: "10" });
  }
});

it("preserves the same authored anchor coordinate in TS and Rust for all label anchor positions", () => {
  const positions = [undefined, "topLeft", "bottomLeft", "topRight", "bottomRight", "topCenter", "bottomCenter"];
  const source = [
    "nui 1",
    ...positions.map((position, index) =>
      `text T${index} = label(text: "AB", anchor: (7, 6), size: 4, angleDeg: 90${position ? `, anchorPosition: @${position}` : ""})`)
  ].join("\n");
  const { elements, options, result } = evaluateSource(source);
  const rust = evaluationPayloadToResult(evaluateWithProvidedRust(elements, options));
  expect(result.errors).toEqual([]);
  expect(rust.errors).toEqual([]);
  for (const [index, position] of positions.entries()) {
    const element = elements.find(row => row.name === `T${index}`)!;
    for (const got of [result, rust]) {
      const geometry = got.computedGeometry.get(element.id);
      expect(geometry).toMatchObject({ kind: "text", anchor: { x: 7, y: 6 }, fontSize: 4, angleDeg: 90 });
      if (position) expect(geometry).toHaveProperty("anchorPosition", position);
      else expect(geometry).not.toHaveProperty("anchorPosition");
    }
  }
});

it("retains a Module Group label anchor position when Example is materialized", () => {
  const source = `nui 1
module Panel() {
  namespace Marks {
    text T = label(text: "AB", anchor: (7, 6), size: 4, angleDeg: 90, anchorPosition: @topCenter)
  }
}
example {
  instance One = Panel()
}
`;
  const compiled = compileFreshCanonicalText(source, true);
  expect(compiled.diagnostics).toEqual([]);
  if (!compiled.doc) throw new Error("Expected materialized Example");
  const elements = compiled.doc.document.elements;
  const options = buildEvaluationOptions({ compiledDocument: compiled.doc, evaluationLimitIndex: undefined });
  const compiledLabel = elements.find(element => element.type === "text" && element.anchorPosition === "topCenter")!;
  expect(compiledLabel).toBeDefined();
  const reference = evaluateElements(elements, options);
  const rust = evaluationPayloadToResult(evaluateWithProvidedRust(elements, options));
  for (const got of [reference, rust]) {
    expect(got.errors).toEqual([]);
    expect(got.computedGeometry.get(compiledLabel.id)).toMatchObject({
      kind: "text", text: "AB", anchorPosition: "topCenter", anchor: { x: 7, y: 6 }, angleDeg: 90
    });
  }
});

it.each([false,true].flatMap(module=>[
  "A + B","\n A\n + B\n","A +\n B", "\n (A\n + B) \n"
].map(expression=>({module,expression}))))("#2924 label interpolation expression whitespace $module $expression",({module,expression})=>{
  const body=["const A:number=7","const B:number=6", 'text T=label(text:"value=${'+expression+'}, other=${A}\\n",anchor:(0,0),size:3)'];
  const source=["nui 1",...(module?["module M() {",...body,"}","instance Obj=M()"]:body),"point Later=coordinate(x:1,y:2)"].join("\n");
  const parsed=parseDslSnapshot({normalizedSource:source,sourceRevision:0},true);
  const compiled=compileDslDocument(source,{preparsed:parsed,stagedRootScalarReferenceRoles:true,assignedStatementIds:new Map(parsed.statements.map((_,index)=>[index,"2924-statement-"+index]))});
  expect(compiled.diagnostics.filter(row=>row.severity==="error")).toEqual([]);
  if(!compiled.document||!compiled.statementMap||!compiled.majorVersion)throw Error("Expected valid multiline template");
  const options=buildEvaluationOptions({compiledDocument:{...compiled,document:compiled.document,statementMap:compiled.statementMap,majorVersion:compiled.majorVersion},evaluationLimitIndex:undefined});
  for(const result of [evaluateElements(compiled.document.elements,options),evaluationPayloadToResult(evaluateWithProvidedRust(compiled.document.elements,options))]){
    expect(result.errors).toEqual([]);
    expect([...result.computedGeometry.values()].filter(row=>row.kind==="text")).toMatchObject([{text:"value=13, other=7\n"}]);
    expect([...result.computedGeometry.values()].find(row=>row.name==="Later")).toMatchObject({x:1,y:2});
  }
});

it("#2924 multiple quoted fragments, empty continuation lines and keyword-like scalar name",()=>{
  const source=["nui 1","const line:number[]= [7]","const point:number=7","const Width:number=6",
    'text T=label(text:"first ${',"line [0] +","","max(","point ,","Width",")",'} " +',
    '"second ${Width +',"  1",'}\\n",anchor:(0,0),size:3)'].join("\n");
  const parsed=parseDslSnapshot({normalizedSource:source,sourceRevision:0},true);
  const compiled=compileDslDocument(source,{preparsed:parsed,stagedRootScalarReferenceRoles:true,
    assignedStatementIds:new Map(parsed.statements.map((_,index)=>[index,"2924-concat-"+index]))});
  expect(compiled.diagnostics.filter(row=>row.severity==="error")).toEqual([]);
  if(!compiled.document||!compiled.statementMap||!compiled.majorVersion)throw Error("Expected valid multiline concat");
  const options=buildEvaluationOptions({compiledDocument:{...compiled,document:compiled.document,statementMap:compiled.statementMap,majorVersion:compiled.majorVersion},evaluationLimitIndex:undefined});
  for(const result of [evaluateElements(compiled.document.elements,options),evaluationPayloadToResult(evaluateWithProvidedRust(compiled.document.elements,options))]){
    expect(result.errors).toEqual([]);
    expect([...result.computedGeometry.values()].filter(row=>row.kind==="text")).toMatchObject([{text:"first 14 second 7\n"}]);
  }
});
