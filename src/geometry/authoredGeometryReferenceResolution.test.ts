import { describe, expect, inject, it } from "vitest";
import {
  buildSourceLexicalNamespaceIndex,
  compileDslDocument,
  geometryPropertiesIn,
  moduleScalarBindingIdFor,
  parseDsl,
  parseDslSnapshot,
  parseDslReferenceToken,
  parseScalarExpression,
  propertyBindingOccurrenceKey,
  resolveGeometryPropertyMetadata,
  resolveSourceLexicalPath,
  resolveSourceGeneratedPart,
  serializeDocumentToDsl,
  typecheckScalarExpression
} from "@nuinuicad/nui-language";
import { isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { referencePickAuthoredText } from "../vscode/referencePickProtocol";
import { evaluateTypedExpression } from "../scalars/expressionEvaluator";
import { evaluateElements } from "./evaluate";
import { evaluationPayloadToResult } from "./evaluationPayload";
import { evaluateWithRustOptions } from "../../test/evaluationParitySupport";
import { buildEvaluationOptions } from "./productionEvaluationContext";
import { evaluateOutputPlan } from "../output/outputCore";
import { resolveDocumentGeometryProperty } from "./scalarProgramEvaluation";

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

const fixture = [
  "nui 1",
  "point A = coordinate(x: 2, y: 3)",
  "point B = coordinate(x: 9, y: 3)",
  "line L = segment(start: A, end: B)",
  "namespace G {",
  "  point P = coordinate(x: 10, y: 20)",
  "  point Q = coordinate(x: 40, y: 20)",
  "  line L = segment(start: P, end: Q)",
  "}",
  "extract E(source: L, parts: [whole: start..end])",
  "transformCopy C(startPoint: (2, 3), parts: [copy: L])",
  "module Marker() {",
  "  line Edge = segment(start: (0, 0), end: (11, 0))",
  "  line Hidden = segment(start: (0, 0), end: (13, 0))",
  "  export { Edge: Edge }",
  "}",
  "module Other() {",
  "  line Edge = segment(start: (0, 0), end: (17, 0))",
  "  export { Edge: Edge }",
  "}",
  "instance Item = Marker()",
  "namespace Holder {",
  "  instance Item = Other()",
  "}",
  "point Use = coordinate(x: 0, y: 0)"
].join("\n");

const compileAccess = (access: string) => {
  const compiled = compileDslDocument(fixture);
  expect(compiled.diagnostics).toEqual([]);
  if (!compiled.document) throw new Error("Fixture must compile");
  const index = buildSourceLexicalNamespaceIndex(compiled.statements, new Map(compiled.statements.map((_, i) => [i, `test-${i}`])));
  const use = compiled.statements.findIndex(item => item.name === "Use");
  const byOrder = new Map([...compiled.sourceElementsByStatementIndex].map(([i, element]) => [element.id, i]));
  for (const row of compiled.moduleMaterialization?.executionStatements ?? []) {
    if (row.origin?.kind === "moduleBody") byOrder.set(row.runtimeElementId, row.executionUnitStatementIndex);
  }
  const parsed = parseScalarExpression(access, { start: 0, end: access.length }, { rolePostfix: true });
  expect(parsed.diagnostics).toEqual([]);
  if (!parsed.ast) throw new Error("Access must parse");
  const result = resolveGeometryPropertyMetadata(parsed.ast, compiled.document.elements, byOrder, {
    currentSourceOrder: use,
    resolveAuthoredGeometryReceiver: (receiver, member) => {
      const resolved = resolveSourceLexicalPath(index, use, parseDslReferenceToken(receiver.name), { authoredRolePath: true });
      if (member && resolved.kind === "resolved" && resolved.declaration.kind === "moduleInstance") {
        return compiled.moduleGeometryRuntime?.resolveRootAuthoredDrawableMember?.(
          use, parseDslReferenceToken(receiver.name), member.name
        ) ?? null;
      }
      const selected = member && resolved.kind === "resolved"
        ? resolveSourceGeneratedPart(index, resolved.declaration, member.name)
        : resolved;
      return selected.kind === "resolved" && selected.declaration.kind === "geometry"
        ? compiled.sourceElementsByStatementIndex.get(selected.declaration.statementIndex)?.id ?? null
        : null;
    }
  });
  const typed = typecheckScalarExpression(parsed.ast, {
    expectedType: null,
    references: [],
    geometryPropertyReferences: result.geometryPropertyReferences
  });
  return { result, typed, compiled, use };
};

describe("#2320 numeric access on real authored geometry receivers", () => {
  it("retains exact lexical identity, endpoint key, and authored span", () => {
    const { result, typed, compiled } = compileAccess("G::L#start#x + L#length");
    expect(result.issues).toEqual([]);
    expect(typed.diagnostics).toEqual([]);
    const grouped = compiled.sourceElementsByStatementIndex.get(7)?.id;
    const root = compiled.sourceElementsByStatementIndex.get(3)?.id;
    expect(grouped).toBeDefined();
    expect(root).toBeDefined();
    expect(grouped).not.toBe(root);
    expect(geometryPropertiesIn(typed.typed)).toMatchObject([
      { elementId: grouped, property: "startPoint.x", targetSourceOrder: 7, stagePath: ["final"],
        elementNameSpan: { start: 0, end: 4 }, propertySpan: { start: 5, end: 12 } },
      { elementId: root, property: "length", targetSourceOrder: 3, stagePath: ["final"] }
    ]);
  });

  it("keeps the member span and compiler-owned generated identity", () => {
    const { result, typed, compiled } = compileAccess("E.whole#length");
    expect(result.issues).toEqual([]);
    expect(typed.diagnostics).toEqual([]);
    const part = compiled.statements.findIndex(item => item.kind === "element" && item.extractPart?.declaration === "extract");
    expect(part).toBeGreaterThan(0);
    const id = compiled.sourceElementsByStatementIndex.get(part)?.id;
    expect(id).toBeDefined();
    expect(geometryPropertiesIn(typed.typed)).toMatchObject([
      { elementId: id, elementNameSpan: { start: 0, end: 7 }, propertySpan: { start: 8, end: 14 } }
    ]);
  });

  it.each([
    ["G::L#length", 30], ["L#length", 7], ["G::L#start#x + L#length", 17],
    ["E.whole#length", 7], ["C.copy#length", 7],
    ["Item.Edge#length", 11], ["::Item.Edge#length", 11], ["Holder::Item.Edge#length", 17]
  ])("evaluates %s to %s through the existing geometry runtime", (expression, expected) => {
    const { result, typed, compiled, use } = compileAccess(expression);
    expect(result.issues).toEqual([]);
    expect(typed.diagnostics).toEqual([]);
    if (!isLastGoodDslDocument(compiled)) throw new Error("Expected complete compile");
    const elements = compiled.document.elements;
    const evaluated = evaluateElements(elements, buildEvaluationOptions({
      compiledDocument: compiled, evaluationLimitIndex: undefined
    }));
    expect(evaluated.errors).toEqual([]);
    const geometry = {
      computedGeometry: evaluated.computedGeometry,
      elementsById: new Map(elements.map(element => [element.id, element])),
      activities: new Map()
    };
    expect(evaluateTypedExpression(typed.typed, {
      lookupBinding: () => { throw new Error("Fixture must not look up a scalar binding"); },
      lookupGeometryProperty: reference => resolveDocumentGeometryProperty(geometry, reference, use)
    })).toEqual({ status: "ok", type: { kind: "number" }, value: { kind: "number", value: expected } });
  });

  it.each(["G.L#length", "G::L.length", "G::L#startPoint#x", "G::P#length", "G::L?#length", "Missing#x",
    "E::whole#length", "C::copy#length", "E.copy#length", "C.whole#length", "E?.whole#length", "E#length", "Item.Hidden#length", "Item::Edge#length",
    "Holder.Item#length", "Marker.Edge#length", "Item?.Edge#length"])(
    "refuses %s rather than reinterpreting its marker or receiver", access => {
      const { result, typed } = compileAccess(access);
      expect(result.issues).toHaveLength(1);
      expect(typed.type).toBeNull();
      expect(geometryPropertiesIn(typed.typed)).toEqual([]);
    }
  );
});

const compileRootAuthoredScalar = (expression: string) => {
  const text = [
    "nui 1",
    "point A = coordinate(x: 2, y: 3)",
    "point B = coordinate(x: 9, y: 3)",
    "line L = segment(start: A, end: B)",
    "namespace G {",
    "  point P = coordinate(x: 10, y: 20)",
    "  point Q = coordinate(x: 40, y: 20)",
    "  line L = segment(start: P, end: Q)",
    "}",
    `const result: number = ${expression}`
  ].join("\n");
  const preparsed = parseDsl(text);
  return { text, compiled: compileDslDocument(text, {
    preparsed,
    assignedStatementIds: new Map(preparsed.statements.map((_, i) => [i, `authored-root-${i}`])),
    stagedRootScalarReferenceRoles: true
  }) };
};

describe("#2320 staged canonical root scalar compiler", () => {
  it("binds authored source through the actual document compiler and evaluator", () => {
    const { compiled } = compileRootAuthoredScalar("G::L#start#x + L#length");
    expect(compiled.diagnostics).toEqual([]);
    if (!isLastGoodDslDocument(compiled)) throw new Error("Expected a canonical compiled document");
    const binding = compiled.bindingAnalysis?.catalog.bindings.find(candidate => candidate.name === "result");
    expect(binding).toBeDefined();
    const node = compiled.scalarProgram?.statements.find(statement => statement.bindingId === binding?.id);
    expect(node).toBeDefined();
    const properties = geometryPropertiesIn(node!.declaration.initializer);
    expect(properties).toMatchObject([
      { elementId: compiled.sourceElementsByStatementIndex.get(7)?.id, property: "startPoint.x" },
      { elementId: compiled.sourceElementsByStatementIndex.get(3)?.id, property: "length" }
    ]);
    const result = evaluateElements(compiled.document.elements, buildEvaluationOptions({
      compiledDocument: compiled, evaluationLimitIndex: undefined
    }));
    expect(result.errors).toEqual([]);
    expect(result.computedScalarBindings?.get(binding!.id)).toMatchObject({
      status: "ok", value: { kind: "number", value: 17 }
    });
  });

  it("recompiles text written for a scoped numeric Pick against the selected line", () => {
    const source = referencePickAuthoredText({ base: "G::L" }, "endPoint.x", true);
    const { compiled } = compileRootAuthoredScalar(source);
    expect(compiled.diagnostics).toEqual([]);
    if (!isLastGoodDslDocument(compiled)) throw new Error("Expected a canonical compiled document");
    const binding = compiled.bindingAnalysis?.catalog.bindings.find(candidate => candidate.name === "result");
    expect(binding).toBeDefined();
    const result = evaluateElements(compiled.document.elements, buildEvaluationOptions({
      compiledDocument: compiled, evaluationLimitIndex: undefined
    }));
    expect(result.errors).toEqual([]);
    expect(result.computedScalarBindings?.get(binding!.id)).toMatchObject({
      status: "ok", value: { kind: "number", value: 40 }
    });
  });

  it.each([
    ["G::L.length", "."], ["G.L#length", "L"], ["L#startPoint#x", "startPoint#x"],
    ["G::P#length", "length"], ["Missing#x", "Missing"]
  ])("rejects %s with a physical source span", (expression, expectedSpan) => {
    const { text, compiled } = compileRootAuthoredScalar(expression);
    expect(compiled.document).toBeNull();
    const spans = compiled.diagnostics.flatMap(item =>
      item.physicalSpan?.segments.map(segment => text.slice(segment.from, segment.to)) ?? []);
    expect(spans).toContain(expectedSpan);
  });
});

const compileAuthoredDrawable = (expression: string) => {
  const text = [
    "nui 1",
    "line Edge = segment(start: (2, 3), end: (9, 3))",
    `point Use = coordinate(x: ${expression}, y: 0)`
  ].join("\n");
  const preparsed = parseDsl(text);
  const compiled = compileDslDocument(text, {
    preparsed, stagedRootScalarReferenceRoles: true,
    assignedStatementIds: new Map(preparsed.statements.map((_, i) => [i, `authored-drawable-${i}`]))
  });
  return { text, compiled };
};

it.each([
  ["Edge#length", 7], ["Edge#length + 1", 8], ["1 + Edge#length", 8], ["(1 + Edge#length) * 2", 16]
])("#2320 evaluates a drawable numeric field %s through the typed owner", (expression, expected) => {
  const { compiled } = compileAuthoredDrawable(expression);
  expect(compiled.diagnostics).toEqual([]);
  if (!isLastGoodDslDocument(compiled)) throw new Error("Expected complete compile");
  const target = compiled.sourceElementsByStatementIndex.get(1)?.id;
  const use = compiled.sourceElementsByStatementIndex.get(2)?.id;
  expect(target).toBeDefined();
  expect(use).toBeDefined();
  const numeric = compiled.numericBindings?.get(propertyBindingOccurrenceKey(2, "x"));
  expect(numeric?.typedExpression).toBeDefined();
  expect(geometryPropertiesIn(numeric!.typedExpression!)).toMatchObject([
    { kind: "geometryProperty", elementId: target, property: "length" }
  ]);
  const result = evaluateElements(compiled.document.elements, buildEvaluationOptions({
    compiledDocument: compiled, evaluationLimitIndex: undefined
  }));
  expect(result.errors).toEqual([]);
  expect(result.computedGeometry.get(use!)).toMatchObject({ kind: "point", x: expected, y: 0 });
});

it.each([
  ["Edge.length", "."], ["Edge#startPoint#x", "startPoint#x"], ["Unknown#length", "Unknown"]
])("#2320 rejects the authored drawable numeric field %s at its physical span", (expression, expectedSpan) => {
  const { text, compiled } = compileAuthoredDrawable(expression);
  expect(compiled.document).toBeNull();
  expect(compiled.diagnostics.flatMap(diagnostic =>
    diagnostic.physicalSpan?.segments.map(span => text.slice(span.from, span.to)) ?? []
  )).toContain(expectedSpan);
});

const compileAuthoredModuleScalar = (expression: string, qualified = false) => {
  const text = [
    "nui 1",
    "line Edge = segment(start: (0, 0), end: (90, 0))",
    "module Marker() {",
    "  line Edge = segment(start: (0, 0), end: (13, 0))",
    ...(qualified ? [
      "  namespace Panel {",
      "    line Edge = segment(start: (0, 0), end: (29, 0))",
      "  }"
    ] : []),
    `  const Measured: number = ${expression}`,
    "  export { Measured: Measured }",
    "}",
    "instance Use = Marker()"
  ].join("\n");
  const preparsed = parseDsl(text);
  return { text, compiled: compileDslDocument(text, {
    preparsed, stagedRootScalarReferenceRoles: true,
    assignedStatementIds: new Map(preparsed.statements.map((_, i) => [i, `authored-module-${i}`]))
  }) };
};

it.each([
  ["Edge#length + 2", false, 15, 3], ["::Edge#length + 2", false, 15, 3],
  ["(Panel::Edge#length) + 2", true, 31, 5]
] as const)("#2320 binds the Module body geometry read %s to its exact lexical declaration and instance", (expression, qualified, expected, ownerIndex) => {
  const { compiled } = compileAuthoredModuleScalar(expression, qualified);
  expect(compiled.diagnostics).toEqual([]);
  if (!isLastGoodDslDocument(compiled)) throw new Error("Expected complete compile");
  const instance = compiled.moduleSemanticAnalysis!.instances[0]!;
  const definition = compiled.moduleSemanticAnalysis!.definitionsByStatementId.get(instance.callee!.definitionStatementId)!;
  const member = definition.localScalars.find(entry => entry.name === "Measured")!;
  const binding = moduleScalarBindingIdFor([instance.statementId], definition.statementId, member.statementId);
  const program = compiled.scalarProgram?.statements.find(statement => statement.bindingId === binding);
  expect(program).toBeDefined();
  const properties = geometryPropertiesIn(program!.declaration.initializer);
  expect(properties).toHaveLength(1);
  const owner = properties[0]!.elementId;
  expect(owner).toBeTruthy();
  expect(compiled.moduleMaterialization?.originByRuntimeElementId.get(owner!)?.instancePath).toEqual([instance.statementId]);
  expect(owner).not.toBe(compiled.sourceElementsByStatementIndex.get(1)?.id);
  expect(member.initializer?.geometryProperties).toMatchObject([
    { target: { statementId: `authored-module-${ownerIndex}`, statementIndex: ownerIndex, property: "length" } }
  ]);
  const elements = compiled.document.elements;
  const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined });
  for (const result of [evaluateElements(elements, options), evaluationPayloadToResult(evaluateWithProvidedRust(elements, options))]) {
    expect(result.errors).toEqual([]);
    expect(result.computedScalarBindings?.get(binding)).toMatchObject({ status: "ok", value: { kind: "number", value: expected } });
  }
});

it.each([
  "Edge.length", "Edge#startPoint#x", "Panel.Edge#length", "Panel::Missing#length", "::Missing#length"
])("#2320 rejects a wrong Module body property spelling or owner %s", expression => {
  const { compiled } = compileAuthoredModuleScalar(expression, true);
  expect(compiled.document).toBeNull();
  expect(compiled.diagnostics.some(item => item.severity === "error")).toBe(true);
});

const compileAuthoredModuleMember = (expression: string, value = false, scalar = false) => {
  const text = [
    "nui 1",
    "module Part() {",
    "  line Edge = segment(start: (2, 0), end: (18, 0))",
    "  line Hidden = segment(start: (0, 0), end: (91, 0))",
    ...(value ? ["  const Outline: path = if (true) { Edge } else { Hidden }"] : []),
    ...(scalar ? ["  const Width: number = 19", "  const Private: number = 91"] : []),
    `  export { Edge: Edge${value ? ", Outline: Outline" : ""}${scalar ? ", Width: Width" : ""} }`,
    "}",
    "module Owner() {",
    "  instance Child = Part()",
    `  const Measured: number = ${expression}`,
    "  export { Measured: Measured }",
    "}",
    "instance Use = Owner()"
  ].join("\n");
  const preparsed = parseDsl(text);
  return compileDslDocument(text, {
    preparsed, stagedRootScalarReferenceRoles: true,
    assignedStatementIds: new Map(preparsed.statements.map((_, i) => [i, `authored-export-${i}`]))
  });
};

it.each([
  ["Child.Edge#length + 1", false, "Edge", 7],
  ["Child.Outline#length + 1", true, "Outline", 8]
] as const)("#2320 reads public geometry %s of a lexically selected child instance", (expression, value, exportName, instanceIndex) => {
  const compiled = compileAuthoredModuleMember(expression, value);
  expect(compiled.diagnostics).toEqual([]);
  if (!isLastGoodDslDocument(compiled)) throw new Error("Expected complete compile");
  const instance = compiled.moduleSemanticAnalysis!.instances.find(entry => entry.name === "Use")!;
  const definition = compiled.moduleSemanticAnalysis!.definitionsByStatementId.get(instance.callee!.definitionStatementId)!;
  const member = definition.localScalars.find(entry => entry.name === "Measured")!;
  expect(member.initializer?.geometryProperties).toMatchObject([{
    target: { kind: "deferredModuleExportProperty", instanceStatementId: `authored-export-${instanceIndex}`, exportName, property: "length" }
  }]);
  const binding = moduleScalarBindingIdFor([instance.statementId], definition.statementId, member.statementId);
  if (value) {
    const initializer = compiled.scalarProgram?.statements.find(statement => statement.bindingId === binding)?.declaration.initializer;
    expect(initializer).toBeDefined();
    expect(geometryPropertiesIn(initializer!)).toMatchObject([{
      elementId: null, property: "length",
      geometryValueOccurrence: { sourceStatementId: "authored-export-4", instancePath: [instance.statementId, `authored-export-${instanceIndex}`] }
    }]);
  }
  const elements = compiled.document.elements;
  const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined });
  for (const result of [evaluateElements(elements, options), evaluationPayloadToResult(evaluateWithProvidedRust(elements, options))]) {
    expect(result.errors).toEqual([]);
    expect(result.computedScalarBindings?.get(binding)).toMatchObject({ status: "ok", value: { kind: "number", value: 17 } });
  }
});

it.each(["Child.Hidden#length", "Child::Edge#length", "Child.Missing#length", "Child.Edge.length"])(
  "#2320 rejects a wrong child-instance member %s", reference => {
    const compiled = compileAuthoredModuleMember(reference);
    expect(compiled.document).toBeNull();
    expect(compiled.diagnostics.some(item => item.severity === "error")).toBe(true);
  }
);

it("#2320 reads a public scalar through its child instance, not a lexical namespace", () => {
  const compiled = compileAuthoredModuleMember("Child.Width + 2", false, true);
  expect(compiled.diagnostics).toEqual([]);
  if (!isLastGoodDslDocument(compiled)) throw new Error("Expected complete compile");
  const instance = compiled.moduleSemanticAnalysis!.instances.find(entry => entry.name === "Use")!;
  const definition = compiled.moduleSemanticAnalysis!.definitionsByStatementId.get(instance.callee!.definitionStatementId)!;
  const member = definition.localScalars.find(entry => entry.name === "Measured")!;
  expect(member.initializer?.references).toMatchObject([{
    name: "Child.Width", target: { kind: "deferredModuleScalarExport",
      instanceStatementId: "authored-export-9", exportedStatementId: "authored-export-4", exportName: "Width" }
  }]);
  const binding = moduleScalarBindingIdFor([instance.statementId], definition.statementId, member.statementId);
  const elements = compiled.document.elements;
  const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined });
  for (const result of [evaluateElements(elements, options), evaluationPayloadToResult(evaluateWithProvidedRust(elements, options))]) {
    expect(result.errors).toEqual([]);
    expect(result.computedScalarBindings?.get(binding)).toMatchObject({ status: "ok", value: { kind: "number", value: 21 } });
  }
});

it.each(["Child.Private", "Child::Width", "Child#Width", "Child.Edge"])(
  "#2320 refuses the wrong public scalar %s", expression => {
    const compiled = compileAuthoredModuleMember(expression, false, true);
    expect(compiled.document).toBeNull();
    expect(compiled.diagnostics.some(item => item.severity === "error")).toBe(true);
  }
);

const compileAuthoredRootModuleMember = (expression: string, drawable: boolean) => {
  const text = [
    "nui 1",
    "namespace Panel {",
    "  line Edge = segment(start: (0, 0), end: (7, 0))",
    "}",
    "module Part() {",
    "  line Edge = segment(start: (2, 0), end: (18, 0))",
    "  line Hidden = segment(start: (0, 0), end: (91, 0))",
    ...(expression.includes("Width") ? ["  const Width: number = 19"] : []),
    `  export { Edge: Edge${expression.includes("Width") ? ", Width: Width" : ""} }`,
    "}",
    "instance Child = Part()",
    drawable ? `point Use = coordinate(x: ${expression}, y: 0)` : `const measured: number = ${expression}`
  ].join("\n");
  const preparsed = parseDsl(text);
  return compileDslDocument(text, {
    preparsed, stagedRootScalarReferenceRoles: true,
    assignedStatementIds: new Map(preparsed.statements.map((_, i) => [i, `authored-root-export-${i}`]))
  });
};

it.each([
  [false, "Child.Edge#length", 16], [true, "Child.Edge#length", 16],
  [false, "Child.Edge#length + Panel::Edge#length", 23], [true, "Child.Edge#length + Panel::Edge#length", 23]
] as const)("#2320 reads a Module export from root source (drawable=%s, %s)", (drawable, expression, expected) => {
  const compiled = compileAuthoredRootModuleMember(expression, drawable);
  expect(compiled.diagnostics).toEqual([]);
  if (!isLastGoodDslDocument(compiled)) throw new Error("Expected complete compile");
  const id = compiled.sourceElementsByStatementIndex.get(10)?.id;
  const binding = compiled.bindingAnalysis?.catalog.bindings.find(entry => entry.name === "measured");
  const instance = compiled.moduleSemanticAnalysis!.instances.find(entry => entry.name === "Child")!;
  const childElement = compiled.moduleGeometryRuntime!.resolveRootAuthoredDrawableMember!(10, parseDslReferenceToken("Child"), "Edge");
  expect(childElement).toBeTruthy();
  expect(compiled.moduleMaterialization?.originByRuntimeElementId.get(childElement!)?.instancePath).toEqual([instance.statementId]);
  expect(childElement).not.toBe(compiled.sourceElementsByStatementIndex.get(2)?.id);
  const numeric = drawable
    ? (compiled.materializedNumericBindings?.find(entry => entry.elementId === id && entry.binding.parameterKey === "x")?.binding ??
        compiled.numericBindings?.get(propertyBindingOccurrenceKey(10, "x")))?.typedExpression
    : compiled.scalarProgram?.statements.find(statement => statement.bindingId === binding?.id)?.declaration.initializer;
  expect(numeric && geometryPropertiesIn(numeric)).toMatchObject([
    { elementId: childElement, property: "length" },
    ...(expected === 23 ? [{ elementId: compiled.sourceElementsByStatementIndex.get(2)?.id, property: "length" }] : [])
  ]);
  const elements = compiled.document.elements;
  const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined });
  for (const result of [evaluateElements(elements, options), evaluationPayloadToResult(evaluateWithProvidedRust(elements, options))]) {
    expect(result.errors).toEqual([]);
    if (drawable) expect(result.computedGeometry.get(id!)).toMatchObject({ kind: "point", x: expected, y: 0 });
    else expect(result.computedScalarBindings?.get(binding!.id)).toMatchObject({ status: "ok", value: { kind: "number", value: expected } });
  }
});

it.each(["Panel.Edge#length", "Child::Edge#length", "Child.Hidden#length", "Child.Edge.length"])(
  "#2320 refuses the wrong root public-member path %s", expression => {
    for (const drawable of [false, true]) {
      const compiled = compileAuthoredRootModuleMember(expression, drawable);
      expect(compiled.document).toBeNull();
      expect(compiled.diagnostics.some(item => item.severity === "error")).toBe(true);
    }
  }
);

it.each([false, true])("#2320 reads a public scalar in root Source (drawable=%s)", drawable => {
  const compiled = compileAuthoredRootModuleMember("Child.Width + 2", drawable);
  expect(compiled.diagnostics).toEqual([]);
  if (!isLastGoodDslDocument(compiled)) throw new Error("Expected complete compile");
  const binding = compiled.bindingAnalysis?.catalog.bindings.find(entry => entry.name === "measured");
  const id = compiled.document.elements.find(entry => entry.name === "Use")?.id;
  const instance = compiled.moduleSemanticAnalysis!.instances.find(entry => entry.name === "Child")!;
  const definition = compiled.moduleSemanticAnalysis!.definitionsByStatementId.get(instance.callee!.definitionStatementId)!;
  const exported = definition.localScalars.find(entry => entry.name === "Width")!;
  const expectedId = moduleScalarBindingIdFor([instance.statementId], definition.statementId, exported.statementId);
  const expectedReference = { kind: "binary", left: { kind: "reference", bindingId: expectedId } };
  if (drawable) {
    const numeric = compiled.materializedNumericBindings?.find(entry => entry.elementId === id && entry.binding.parameterKey === "x")?.binding;
    expect(numeric?.typedExpression).toMatchObject(expectedReference);
    expect(numeric?.references).toMatchObject([{ bindingId: expectedId, name: "Child.Width", expressionStart: null, expressionEnd: null }]);
  } else {
    expect(compiled.scalarProgram?.statements.find(statement => statement.bindingId === binding?.id)?.declaration.initializer)
      .toMatchObject(expectedReference);
  }
  const elements = compiled.document.elements;
  const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined });
  for (const result of [evaluateElements(elements, options), evaluationPayloadToResult(evaluateWithProvidedRust(elements, options))]) {
    expect(result.errors).toEqual([]);
    if (drawable) expect(result.computedGeometry.get(id!)).toMatchObject({ kind: "point", x: 21, y: 0 });
    else expect(result.computedScalarBindings?.get(binding!.id)).toMatchObject({ status: "ok", value: { kind: "number", value: 21 } });
  }
});

it.each([false, true])("#2320 rejects the old lexical delimiter for a public scalar at root (drawable=%s)", drawable => {
  const compiled = compileAuthoredRootModuleMember("Child::Width", drawable);
  expect(compiled.document).toBeNull();
  expect(compiled.diagnostics.some(item => item.code === "module-instance-member-requires-dot")).toBe(true);
});

const compileAuthoredModuleOptional = (expression: string, present: boolean, optional = true, outlinePresent = true) => {
  const text = [
    "nui 1",
    "record Shape(width: number, outline: path?)",
    "module Marker() {",
    "  line Edge = segment(start: (3, 0), end: (11, 0))",
    `  const Outline: path${optional ? "?" : ""} = ${present ? "Edge" : "none"}`,
    `  const Info: Shape? = ${present ? `Shape(width: 27, outline: ${outlinePresent ? "Edge" : "none"})` : "none"}`,
    `  const Items: number[]? = ${present ? "[1, 2, 3]" : "none"}`,
    `  const Measured: number = ${expression} ?? 17`,
    "  export { Measured: Measured }",
    "}",
    "instance Use = Marker()"
  ].join("\n");
  const preparsed = parseDsl(text);
  return { text, compiled: compileDslDocument(text, {
    preparsed, stagedRootScalarReferenceRoles: true,
    assignedStatementIds: new Map(preparsed.statements.map((_, i) => [i, `authored-optional-${i}`]))
  }) };
};

it.each([
  ["Outline?#length", true, 8, "geometryProperty"],
  ["Outline?#length", false, 17, "geometryProperty"],
  ["Outline?#start?#x", true, 3, "geometryProperty"],
  ["Outline?#end?#x", true, 11, "geometryProperty"],
  ["Outline?#start?#x", false, 17, "geometryProperty"],
  ["Info?.width", true, 27, "recordField"],
  ["Info?.width", false, 17, "recordField"],
  ["Items?.length", true, 3, "collectionLength"],
  ["Items?.length", false, 17, "collectionLength"]
] as const)("#2320 evaluates authored guarded access %s (present=%s) through a real Module", (expression, present, expected, kind) => {
  const { compiled } = compileAuthoredModuleOptional(expression, present);
  expect(compiled.diagnostics).toEqual([]);
  if (!isLastGoodDslDocument(compiled)) throw new Error("Expected complete compile");
  const instance = compiled.moduleSemanticAnalysis!.instances[0]!;
  const definition = compiled.moduleSemanticAnalysis!.definitionsByStatementId.get(instance.callee!.definitionStatementId)!;
  const member = definition.localScalars.find(entry => entry.name === "Measured")!;
  const binding = moduleScalarBindingIdFor([instance.statementId], definition.statementId, member.statementId);
  const initializer = compiled.scalarProgram?.statements.find(statement => statement.bindingId === binding)?.declaration.initializer;
  expect(initializer).toMatchObject({ kind: "binary", left: { kind: "optionalMember", target: { kind } } });
  if (initializer?.kind !== "binary" || initializer.left.kind !== "optionalMember") throw new Error("Expected typed guarded operand");
  const { start, end } = initializer.left.operatorSpan;
  const expressionStart = initializer.left.span.start;
  expect(expression.slice(start - expressionStart, end - expressionStart)).toBe(expression.includes("?#") ? "?#" : "?.");
  if (expression.includes("?#start?#") || expression.includes("?#end?#")) {
    const pointKey = expression.includes("?#start?#") ? "start" : "end";
    expect(initializer.left.target).toMatchObject({ kind: "geometryProperty", reference: { pointKey, property: "x" } });
    expect(member.initializer?.ast).toMatchObject({ kind: "binary", left: {
      kind: "referenceAccess", postfix: [
        { kind: "geometry", optional: true, name: pointKey },
        { kind: "geometry", optional: true, name: "x" }
      ]
    } });
  }
  const elements = compiled.document.elements;
  const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined });
  for (const result of [evaluateElements(elements, options), evaluationPayloadToResult(evaluateWithProvidedRust(elements, options))]) {
    expect(result.errors).toEqual([]);
    expect(result.computedScalarBindings?.get(binding)).toMatchObject({ status: "ok", value: { kind: "number", value: expected } });
  }
});

it.each([
  [true, true, 8], [true, false, 17], [false, true, 17]
] as const)("#2320 lifts guarded record geometry once (record=%s, field=%s)", (present, outlinePresent, expected) => {
  const { compiled } = compileAuthoredModuleOptional("Info?.outline?#length", present, true, outlinePresent);
  expect(compiled.diagnostics).toEqual([]);
  if (!isLastGoodDslDocument(compiled)) throw new Error("Expected complete compile");
  const instance = compiled.moduleSemanticAnalysis!.instances[0]!;
  const definition = compiled.moduleSemanticAnalysis!.definitionsByStatementId.get(instance.callee!.definitionStatementId)!;
  const member = definition.localScalars.find(entry => entry.name === "Measured")!;
  const binding = moduleScalarBindingIdFor([instance.statementId], definition.statementId, member.statementId);
  expect(member.initializer?.optionalMembers).toMatchObject([{ target: { kind: "recordField", fieldName: "outline", property: "length" } }]);
  const program = compiled.scalarProgram?.statements.find(statement => statement.bindingId === binding);
  expect(program?.declaration.initializer).toMatchObject({
    kind: "binary", left: { kind: "optionalMember", target: { kind: "geometryProperty" },
      type: { kind: "optional", valueType: { kind: "number" } } }
  });
  const elements = compiled.document.elements;
  const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined });
  for (const result of [evaluateElements(elements, options), evaluationPayloadToResult(evaluateWithProvidedRust(elements, options))]) {
    expect(result.errors).toEqual([]);
    expect(result.computedScalarBindings?.get(binding)).toMatchObject({ status: "ok", value: { kind: "number", value: expected } });
  }
});

it.each([
  ["Outline?.length", true], ["Info?#width", true], ["Items?#length", true],
  ["Outline#length", true], ["Outline?#length", false], ["Outline?#unknown", true],
  ["Outline?#start#x", true], ["Outline#start?#x", true], ["Outline?#start?.x", true],
  ["Outline?#startPoint?#x", true], ["Outline?#start?#length", true],
  ["Info.outline?#length", true], ["Info?.outline#length", true], ["Info?.outline?.length", true],
  ["Info?.width?#length", true]
])("#2320 refuses a wrong guarded operator or receiver %s (optional=%s)", (expression, optional) => {
  const { text, compiled } = compileAuthoredModuleOptional(expression, true, optional);
  expect(compiled.document).toBeNull();
  expect(compiled.diagnostics.some(item => item.severity === "error")).toBe(true);
  if (expression === "Outline?.length" || expression === "Info?#width" || expression === "Items?#length") {
    const diagnostic = compiled.diagnostics.find(item => item.code === "module-optional-member-reference");
    expect(diagnostic?.physicalSpan?.segments.map(segment => text.slice(segment.from, segment.to)))
      .toEqual([expression.includes("?#") ? "?#" : "?."]);
  }
});

const compileAuthoredRootGuarded = (expression: string, drawable = false) => {
  const text = [
    "nui 1",
    "line Edge = segment(start: (3, 0), end: (11, 0))",
    "record Shape(outline: path?)",
    "const Outline: path? = Edge",
    "const Info: Shape? = Shape(outline: Edge)",
    "const Missing: Shape? = none",
    drawable ? `point Use = coordinate(x: ${expression} ?? 17, y: 0)` : `const measured: number = ${expression} ?? 17`
  ].join("\n");
  const preparsed = parseDsl(text);
  const compiled = compileDslDocument(text, {
    preparsed, stagedRootScalarReferenceRoles: true,
    assignedStatementIds: new Map(preparsed.statements.map((_, i) => [i, `authored-root-guarded-${i}`]))
  });
  return { compiled, text };
};

it.each([
  ["Outline?#start?#x", 3], ["Info?.outline?#length", 8], ["Missing?.outline?#length", 17]
] as const)("#2320 evaluates the guarded root scalar %s on the actual compiler path", (expression, expected) => {
  const { compiled } = compileAuthoredRootGuarded(expression);
  expect(compiled.diagnostics).toEqual([]);
  if (!isLastGoodDslDocument(compiled)) throw new Error("Expected complete compile");
  const binding = compiled.bindingAnalysis?.catalog.bindings.find(entry => entry.name === "measured");
  expect(binding).toBeDefined();
  const program = compiled.scalarProgram?.statements.find(statement => statement.bindingId === binding?.id);
  expect(program?.declaration.initializer).toMatchObject({
    kind: "binary", left: { kind: "optionalMember", target: { kind: "geometryProperty" } }
  });
  const elements = compiled.document.elements;
  const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined });
  for (const result of [evaluateElements(elements, options), evaluationPayloadToResult(evaluateWithProvidedRust(elements, options))]) {
    expect(result.errors).toEqual([]);
    expect(result.computedScalarBindings?.get(binding!.id)).toMatchObject({ status: "ok", value: { kind: "number", value: expected } });
  }
});

it.each([
  ["Outline?#start?#x", 3], ["Info?.outline?#length", 8], ["Missing?.outline?#length", 17]
] as const)("#2320 evaluates the guarded drawable field %s through the canonical materialized overlay", (expression, expected) => {
  const { compiled } = compileAuthoredRootGuarded(expression, true);
  expect(compiled.diagnostics).toEqual([]);
  if (!isLastGoodDslDocument(compiled)) throw new Error("Expected complete compile");
  const id = compiled.sourceElementsByStatementIndex.get(6)?.id;
  expect(id).toBeDefined();
  expect(compiled.materializedNumericBindings?.find(entry => entry.elementId === id && entry.binding.parameterKey === "x")?.binding.typedExpression)
    .toMatchObject({ kind: "binary", left: { kind: "optionalMember", target: { kind: "geometryProperty" } } });
  const elements = compiled.document.elements;
  const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined });
  for (const result of [evaluateElements(elements, options), evaluationPayloadToResult(evaluateWithProvidedRust(elements, options))]) {
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.get(id!)).toMatchObject({ kind: "point", x: expected, y: 0 });
  }
});

it.each(["Outline?#start.x", "Outline?.length", "Info?.outline#length", "Info?.missing?#length"])(
  "#2320 refuses the malformed root guard %s rather than silently selecting its fallback", expression => {
    for (const drawable of [false, true]) {
      const { compiled } = compileAuthoredRootGuarded(expression, drawable);
      expect(compiled.document).toBeNull();
      expect(compiled.diagnostics.some(item => item.severity === "error")).toBe(true);
    }
  }
);

const compileAuthoredInputs = (suffix: string) => {
  const text = [
    "nui 1",
    "point Seed = coordinate(x: 5, y: 0)",
    "line Guide = segment(start: (0, 0), end: (100, 0))",
    "point Ratio = onLine(from: Guide#end, ratio: 0.5)",
    suffix
  ].join("\n");
  const preparsed = parseDsl(text);
  return compileDslDocument(text, {
    preparsed, stagedRootScalarReferenceRoles: true,
    assignedStatementIds: new Map(preparsed.statements.map((_, i) => [i, `authored-slots-${i}`]))
  });
};

it("#2320 binds authored construction input reads to the original constructor's scalar slot", () => {
  const compiled = compileAuthoredInputs([
    "const Chosen: number = Seed#input#x",
    "point Use = coordinate(x: Seed#input#x + 1, y: Chosen)"
  ].join("\n"));
  expect(compiled.diagnostics).toEqual([]);
  if (!isLastGoodDslDocument(compiled)) throw new Error("Expected valid construction input read");
  const binding = compiled.bindingAnalysis?.catalog.bindings.find(candidate => candidate.name === "Chosen");
  const node = compiled.scalarProgram?.statements.find(item => item.bindingId === binding?.id)?.declaration.initializer;
  expect(node).toMatchObject({ kind: "reference", bindingId: expect.stringContaining("binding:numeric-construction-input:") });
  const use = compiled.sourceElementsByStatementIndex.get(5)?.id;
  const elements = compiled.document.elements;
  const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined });
  for (const result of [evaluateElements(elements, options), evaluationPayloadToResult(evaluateWithProvidedRust(elements, options))]) {
    expect(result.errors).toEqual([]);
    expect(result.computedScalarBindings?.get(binding!.id)).toMatchObject({ status: "ok", value: { kind: "number", value: 5 } });
    expect(result.computedGeometry.get(use!)).toMatchObject({ kind: "point", x: 6, y: 5 });
  }
});

it.each([
  ["Seed#input#absent", "construction-input-unknown"],
  ["Ratio#input#distance", "construction-input-omitted"],
  ["Seed.input.x", null],
  ["Seed#input", null]
])("#2320 refuses unsupported, omitted or incorrectly authored input %s", (reference, code) => {
  const compiled = compileAuthoredInputs(`const Chosen: number = ${reference}`);
  expect(compiled.document).toBeNull();
  if (code) expect(compiled.diagnostics.map(item => item.code)).toContain(code);
});

const compileIndexedAuthoredInput = (access: string) => {
  const text = [
    "nui 1",
    "point Origin = coordinate(x: 0, y: 0)",
    "for n in range(min: 0, max: 1, step: 1) {",
    "  point Mark = offset(from: Origin, dx: n + 5, dy: 0)",
    "}",
    "const which: number = 1",
    `point Use = coordinate(x: ${access} + 1, y: 0)`
  ].join("\n");
  const preparsed = parseDsl(text);
  const compiled = compileDslDocument(text, {
    preparsed, stagedRootScalarReferenceRoles: true,
    assignedStatementIds: new Map(preparsed.statements.map((_, i) => [i, `authored-indexed-slots-${i}`]))
  });
  return compiled;
};

it("#2320 retains the authored per-occurrence input slot and zero-based index", () => {
  const compiled = compileIndexedAuthoredInput("Mark[which]#input#dx");
  expect(compiled.diagnostics).toEqual([]);
  if (!isLastGoodDslDocument(compiled)) throw new Error("Expected valid indexed input read");
  const useIndex = compiled.statements.findIndex(statement => statement.name === "Use");
  const binding = compiled.numericBindings?.get(propertyBindingOccurrenceKey(useIndex, "x"));
  const properties = geometryPropertiesIn(binding!.typedExpression!);
  const which = compiled.bindingAnalysis?.catalog.bindings.find(candidate => candidate.name === "which");
  expect(properties).toMatchObject([{
    forGroupInputBindingId: expect.stringContaining("binding:numeric-construction-input:"),
    forGroupOccurrenceIndex: { kind: "reference", bindingId: which?.id }
  }]);
  const elements = compiled.document.elements;
  const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined });
  for (const result of [evaluateElements(elements, options), evaluationPayloadToResult(evaluateWithProvidedRust(elements, options))]) {
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.get(compiled.sourceElementsByStatementIndex.get(useIndex)!.id))
      .toMatchObject({ kind: "point", x: 7, y: 0 });
  }
});

it("#2320 diagnoses a wrong indexed construction marker without losing its index reference", () => {
  const compiled = compileIndexedAuthoredInput("Mark[which].input.dx");
  expect(compiled.document).toBeNull();
  expect(compiled.diagnostics.some(item => item.severity === "error")).toBe(true);
});

const compileOrdinaryAuthoredMembers = (expression: string, root: false | "scalar" | "drawable" = false) => {
  const body = [
    "const shape: Size = Size(width: 8)",
    "const items: number[] = [1, 2, 3]",
    "line Edge = segment(start: (0, 0), end: (17, 0))"
  ];
  const text = [
    "nui 1",
    "record Size(width: number)",
    ...(root
      ? [...body, root === "scalar" ? `const measured: number = ${expression}` : `point Use = coordinate(x: ${expression}, y: 0)`]
      : ["module Test() {", ...body.map(line => `  ${line}`), `  const measured: number = ${expression}`, "  export { measured: measured }", "}", "instance Use = Test()"])
  ].join("\n");
  const preparsed = parseDsl(text);
  return compileDslDocument(text, {
    preparsed, stagedRootScalarReferenceRoles: true,
    assignedStatementIds: new Map(preparsed.statements.map((_, i) => [i, `authored-ordinary-members-${i}`]))
  });
};

it("#2320 reads ordinary record and collection members inside Module Source", () => {
  const compiled = compileOrdinaryAuthoredMembers("shape.width + items.length + Edge#length");
  expect(compiled.diagnostics).toEqual([]);
  if (!isLastGoodDslDocument(compiled)) throw new Error("Expected complete compile");
  const instance = compiled.moduleSemanticAnalysis!.instances.find(entry => entry.name === "Use")!;
  const definition = compiled.moduleSemanticAnalysis!.definitionsByStatementId.get(instance.callee!.definitionStatementId)!;
  const member = definition.localScalars.find(entry => entry.name === "measured")!;
  expect(member.initializer?.geometryProperties.map(ref => ref.target?.kind))
    .toEqual(["recordField", "collectionValueLength", "sourceGeometryProperty"]);
  const binding = moduleScalarBindingIdFor([instance.statementId], definition.statementId, member.statementId);
  const elements = compiled.document.elements;
  const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined });
  for (const result of [evaluateElements(elements, options), evaluationPayloadToResult(evaluateWithProvidedRust(elements, options))]) {
    expect(result.errors).toEqual([]);
    expect(result.computedScalarBindings?.get(binding)).toMatchObject({ status: "ok", value: { kind: "number", value: 28 } });
  }
});

it.each(["shape#width", "items#length", "Edge.length", "shape.missing", "items.missing", "shape[0]", 'items["bad"]'])(
  "#2320 refuses an invalid ordinary member role %s", expression => {
    for (const site of [false, "scalar", "drawable"] as const) {
      const compiled = compileOrdinaryAuthoredMembers(expression, site);
      expect(compiled.document).toBeNull();
      expect(compiled.diagnostics.some(item => item.severity === "error")).toBe(true);
    }
  }
);


it.each(["scalar", "drawable"] as const)("#2320 reads ordinary record and collection members from root %s Source", root => {
  const compiled = compileOrdinaryAuthoredMembers("shape.width + items.length + Edge#length", root);
  expect(compiled.diagnostics).toEqual([]);
  if (!isLastGoodDslDocument(compiled)) throw new Error("Expected complete compile");
  const binding = compiled.bindingAnalysis?.catalog.bindings.find(entry => entry.name === "measured");
  const elements = compiled.document.elements;
  const useId = elements.find(element => element.name === "Use")?.id;
  const expression = root === "drawable"
    ? compiled.materializedNumericBindings?.find(entry => entry.elementId === useId && entry.binding.parameterKey === "x")?.binding.typedExpression
    : compiled.scalarProgram?.statements.find(entry => entry.bindingId === binding?.id)?.declaration.initializer;
  expect(expression).toMatchObject({ kind: "binary", left: {
    kind: "binary", left: { kind: "reference", name: "shape.width" },
    right: { kind: "geometryProperty", property: "length", collectionLength: 3 }
  } });
  const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined });
  for (const result of [evaluateElements(elements, options), evaluationPayloadToResult(evaluateWithProvidedRust(elements, options))]) {
    expect(result.errors).toEqual([]);
    if (root === "drawable") expect(result.computedGeometry.get(useId!)).toMatchObject({ kind: "point", x: 28, y: 0 });
    else expect(result.computedScalarBindings?.get(binding!.id)).toMatchObject({ status: "ok", value: { kind: "number", value: 28 } });
  }
});

it.each([false, "scalar", "drawable"] as const)("#2320 uses the declared collection owner for nested authored indexes (%s)", site => {
  const compiled = compileOrdinaryAuthoredMembers("items[items[0]] + Edge#length", site);
  expect(compiled.diagnostics).toEqual([]);
  if (!isLastGoodDslDocument(compiled)) throw new Error("Expected complete compile");
  const elements = compiled.document.elements;
  const useId = elements.find(element => element.name === "Use")?.id;
  const binding = compiled.bindingAnalysis?.catalog.bindings.find(entry => entry.name === "measured" || entry.name === "Use::measured");
  const program = site === "drawable"
    ? compiled.materializedNumericBindings?.find(entry => entry.elementId === useId && entry.binding.parameterKey === "x")?.binding.typedExpression
    : compiled.scalarProgram?.statements.find(entry => entry.bindingId === binding?.id)?.declaration.initializer;
  expect(program).toMatchObject({ kind: "binary", left: { kind: "collectionIndex", index: { kind: "collectionIndex" } } });
  if (program?.kind !== "binary" || program.left.kind !== "collectionIndex" || program.left.index.kind !== "collectionIndex") {
    throw new Error("Expected nested typed collection indexes");
  }
  expect(program.left.collectionValueId).toBeTruthy();
  expect(program.left.index.collectionValueId).toBe(program.left.collectionValueId);
  const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined });
  for (const result of [evaluateElements(elements, options), evaluationPayloadToResult(evaluateWithProvidedRust(elements, options))]) {
    expect(result.errors).toEqual([]);
    if (site === "drawable") expect(result.computedGeometry.get(useId!)).toMatchObject({ kind: "point", x: 19, y: 0 });
    else expect(result.computedScalarBindings?.get(binding!.id)).toMatchObject({ status: "ok", value: { kind: "number", value: 19 } });
  }
});

it.each([false, true])("#2320 materializes authored path endpoints as ordinary point operands (Module=%s)", inModule => {
  const body = [
    "line Edge = segment(start: (3, 5), end: (11, 7))",
    "line Join = segment(start: Edge#end, end: Edge#start)"
  ];
  const text = [
    "nui 1",
    ...(inModule ? ["module Test() {", ...body.map(line => `  ${line}`), "}", "instance Use = Test()"] : body)
  ].join("\n");
  const preparsed = parseDsl(text);
  const compiled = compileDslDocument(text, {
    preparsed, stagedRootScalarReferenceRoles: true,
    assignedStatementIds: new Map(preparsed.statements.map((_, i) => [i, `authored-operand-${i}`]))
  });
  expect(compiled.diagnostics).toEqual([]);
  if (!isLastGoodDslDocument(compiled)) throw new Error("Expected complete compile");
  const elements = compiled.document.elements;
  const join = elements.find(element => element.name === "Join");
  expect(join).toBeDefined();
  const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined });
  for (const result of [evaluateElements(elements, options), evaluationPayloadToResult(evaluateWithProvidedRust(elements, options))]) {
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.get(join!.id)).toMatchObject({ kind: "line", start: { x: 11, y: 7 }, end: { x: 3, y: 5 } });
  }
});

it.each([false, true])("#2320 does not accept an endpoint operand on a point (Module=%s)", inModule => {
  const body = [
    "point Edge = coordinate(x: 3, y: 5)",
    "line Join = segment(start: Edge#end, end: (11, 7))"
  ];
  const text = [
    "nui 1",
    ...(inModule ? ["module Test() {", ...body.map(line => `  ${line}`), "}", "instance Use = Test()"] : body)
  ].join("\n");
  const preparsed = parseDsl(text);
  const compiled = compileDslDocument(text, {
    preparsed, stagedRootScalarReferenceRoles: true,
    assignedStatementIds: new Map(preparsed.statements.map((_, i) => [i, `authored-operand-negative-${i}`]))
  });
  expect(compiled.document).toBeNull();
  expect(compiled.diagnostics.some(item => item.severity === "error")).toBe(true);
});

it.each([false, true])("#2320 uses authored endpoints on both sides of a transformation recipe (Module=%s)", inModule => {
  const body = [
    "line Edge = segment(start: (0, 0), end: (10, 0))",
    "line Guide = segment(start: (12, 0), end: (20, 0))",
    "const initial: number = Edge#length",
    "extend Edge#end(to: Guide#end)",
    "const extended: number = Edge#length"
  ];
  const text = [
    "nui 1",
    ...(inModule ? ["module Test() {", ...body.map(line => `  ${line}`), "  export { initial: initial, extended: extended }", "}", "instance Use = Test()"] : body)
  ].join("\n");
  const preparsed = parseDslSnapshot({ normalizedSource: text, sourceRevision: 0 }, true);
  expect(preparsed.diagnostics).toEqual([]);
  const sourceStatements = preparsed.statements;
  const compiled = compileDslDocument(text, {
    stagedRootScalarReferenceRoles: true,
    assignedStatementIds: new Map(sourceStatements.map((_, i) => [i, `authored-recipe-operand-${i}`]))
  });
  expect(compiled.diagnostics).toEqual([]);
  if (!isLastGoodDslDocument(compiled)) throw new Error("Expected complete compile");
  const elements = compiled.document.elements;
  const edge = elements.find(element => element.name === "Edge");
  expect(edge).toBeDefined();
  const recipe = compiled.runtimeTransformationRecipes?.find(candidate => candidate.targets.some(target => target.ownerId === edge?.id));
  expect(recipe?.targets).toMatchObject([{ ownerId: edge!.id, endpointKey: "end", stagePath: [] }]);
  const instance = inModule ? compiled.moduleSemanticAnalysis!.instances.find(entry => entry.name === "Use")! : null;
  const definition = instance && compiled.moduleSemanticAnalysis!.definitionsByStatementId.get(instance.callee!.definitionStatementId)!;
  const bindings = ["initial", "extended"].map(name => {
    const member = definition ? definition.localScalars.find(entry => entry.name === name) : null;
    const id = instance && definition && member ? moduleScalarBindingIdFor([instance.statementId], definition.statementId, member.statementId) : null;
    return compiled.bindingAnalysis?.catalog.bindings.find(entry => id ? entry.id === id : entry.name === name);
  });
  expect(bindings.every(Boolean)).toBe(true);
  const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined });
  for (const result of [evaluateElements(elements, options), evaluationPayloadToResult(evaluateWithProvidedRust(elements, options))]) {
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.get(edge!.id)).toMatchObject({ kind: "line", start: { x: 0, y: 0 }, end: { x: 20, y: 0 } });
    expect(result.computedScalarBindings?.get(bindings[0]!.id)).toMatchObject({ status: "ok", value: { kind: "number", value: 10 } });
    expect(result.computedScalarBindings?.get(bindings[1]!.id)).toMatchObject({ status: "ok", value: { kind: "number", value: 20 } });
  }
});

it.each([
  [false, false, false], [true, false, false], [false, false, true], [false, true, false], [true, true, false]
] as const)("#2320 checks indexed endpoint ownership and selection (Module=%s, wrongOwner=%s, branch=%s)", (inModule, wrongOwner, branch) => {
  const body = [
    ...(wrongOwner
      ? ["point Edge = coordinate(x: 1, y: 2)", "point Guide = coordinate(x: 10, y: 6)", "const paths: point[] = [Edge, Guide]"]
      : ["line Edge = segment(start: (1, 2), end: (8, 2))", "line Guide = segment(start: (10, 6), end: (16, 6))",
        branch ? "const paths: path[] = if (true) { [Guide, Edge] } else { [Edge, Guide] }"
          : "const paths: path[] = [Edge, Guide]"]),
    "const selected: number = 1",
    "line Join = segment(start: paths[selected]#end, end: paths[0]#start)"
  ];
  const text = [
    "nui 1",
    ...(inModule ? ["module Test() {", ...body.map(line => `  ${line}`), "}", "instance Use = Test()"] : body)
  ].join("\n");
  const preparsed = parseDsl(text);
  const compiled = compileDslDocument(text, {
    preparsed, stagedRootScalarReferenceRoles: true,
    assignedStatementIds: new Map(preparsed.statements.map((_, i) => [i, `authored-index-endpoint-${i}`]))
  });
  if (wrongOwner) {
    expect(compiled.document).toBeNull();
    expect(compiled.diagnostics.some(item => item.code === "module-geometry-type-mismatch")).toBe(true);
    return;
  }
  expect(compiled.diagnostics).toEqual([]);
  if (!isLastGoodDslDocument(compiled)) throw new Error("Expected complete compile");
  const elements = compiled.document.elements;
  const join = elements.find(element => element.name === "Join");
  expect(join).toBeDefined();
  const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined });
  expect(options.geometryInputTargetsByElementId?.get(join!.id)?.get("startPoint")).toMatchObject({
    kind: "collectionIndex", index: { kind: "reference", name: "selected" }
  });
  for (const result of [evaluateElements(elements, options), evaluationPayloadToResult(evaluateWithProvidedRust(elements, options))]) {
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.get(join!.id)).toMatchObject({ kind: "line",
      start: branch ? { x: 8, y: 2 } : { x: 16, y: 6 },
      end: branch ? { x: 10, y: 6 } : { x: 1, y: 2 }
    });
  }
});

it.each(["Copy.Edge#end", "Copy.Hidden#end", "Copy::Edge#end", "Root.Edge#end"])(
  "#2320 checks the member owner of an authored endpoint %s", reference => {
    const text = [
      "nui 1",
      "namespace Root {",
      "  line Edge = segment(start: (0, 0), end: (7, 0))",
      "}",
      "module Part() {",
      "  line Edge = segment(start: (2, 3), end: (18, 9))",
      "  line Hidden = segment(start: (0, 0), end: (91, 0))",
      "  export { Edge: Edge }",
      "}",
      "instance Copy = Part()",
      `line Join = segment(start: (0, 0), end: ${reference})`
    ].join("\n");
    const preparsed = parseDsl(text);
    const compiled = compileDslDocument(text, {
      preparsed, stagedRootScalarReferenceRoles: true,
      assignedStatementIds: new Map(preparsed.statements.map((_, i) => [i, `authored-public-operand-${i}`]))
    });
    if (reference !== "Copy.Edge#end") {
      expect(compiled.document).toBeNull();
      expect(compiled.diagnostics.some(item => item.severity === "error")).toBe(true);
      return;
    }
    expect(compiled.diagnostics).toEqual([]);
    if (!isLastGoodDslDocument(compiled)) throw new Error("Expected complete compile");
    const elements = compiled.document.elements;
    const join = elements.find(element => element.name === "Join")!;
    const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined });
    for (const result of [evaluateElements(elements, options), evaluationPayloadToResult(evaluateWithProvidedRust(elements, options))]) {
      expect(result.errors).toEqual([]);
      expect(result.computedGeometry.get(join.id)).toMatchObject({ kind: "line", end: { x: 18, y: 9 } });
    }
  }
);

it.each([
  "extract E(source: Edge, parts: [piece: start..end])",
  "transformCopy E(startPoint: (2, 3), parts: [piece: Edge])"
])("#2320 resolves a generated part's own endpoint (%s)", declaration => {
  const text = [
    "nui 1",
    "line Edge = segment(start: (2, 3), end: (9, 3))",
    declaration,
    "line Join = segment(start: (0, 0), end: E.piece#end)"
  ].join("\n");
  const preparsed = parseDsl(text);
  const compiled = compileDslDocument(text, {
    preparsed, stagedRootScalarReferenceRoles: true,
    assignedStatementIds: new Map(preparsed.statements.map((_, i) => [i, `authored-part-operand-${i}`]))
  });
  expect(compiled.diagnostics).toEqual([]);
  if (!isLastGoodDslDocument(compiled)) throw new Error("Expected complete compile");
  const elements = compiled.document.elements;
  const edge = elements.find(element => element.name === "Edge")!;
  const join = elements.find(element => element.name === "Join")!;
  const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined });
  if (join.type !== "line" || join.endPoint.mode !== "derived") throw new Error("Expected a canonical derived endpoint");
  expect(join.endPoint.pointKey).toBe("end");
  const memberId = join.endPoint.elementId;
  expect(memberId).not.toBe(edge.id);
  expect(elements.some(element => element.id === memberId)).toBe(true);
  for (const result of [evaluateElements(elements, options), evaluationPayloadToResult(evaluateWithProvidedRust(elements, options))]) {
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.get(join.id)).toMatchObject({ kind: "line", end: { x: 9, y: 3 } });
  }
});

it("#2320 emits model-owned numeric geometry selectors and round-trips their values", () => {
  const compiled = compileDslDocument([
    "nui 1",
    "line Guide = segment(start: (2, 3), end: (12, 3))",
    "point Result = coordinate(x: Guide#length + 3, y: Guide#end#x)"
  ].join("\n"), { stagedRootScalarReferenceRoles: true });
  expect(compiled.diagnostics).toEqual([]);
  if (!isLastGoodDslDocument(compiled)) throw new Error("Expected a compiled source-backed model");
  const staged = serializeDocumentToDsl(compiled.document, 1, { stagedAuthoredEndpoints: true });
  expect(staged).toContain("x: Guide#length + 3");
  expect(staged).toContain("y: Guide#end#x");
  const roundTrip = compileDslDocument(staged, { stagedRootScalarReferenceRoles: true });
  expect(roundTrip.diagnostics).toEqual([]);
  if (!isLastGoodDslDocument(roundTrip)) throw new Error("Expected a compiled authored round trip");
  const elements = roundTrip.document.elements;
  const point = elements.find(element => element.name === "Result")!;
  const options = buildEvaluationOptions({ compiledDocument: roundTrip, evaluationLimitIndex: undefined });
  for (const result of [evaluateElements(elements, options), evaluationPayloadToResult(evaluateWithProvidedRust(elements, options))]) {
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.get(point.id)).toMatchObject({ kind: "point", x: 13, y: 12 });
  }
});

it("#2320 emits staged endpoint spelling from canonical anchors and recipe targets", () => {
  const source = [
    "nui 1",
    "line Edge = segment(start: (0, 0), end: (10, 0))",
    "line Guide = segment(start: (12, 0), end: (20, 0))",
    "line Join = segment(start: Guide#start, end: Guide#end)",
    "extend Edge#end(to: Guide#end)"
  ].join("\n");
  const compiled = compileDslDocument(source, { stagedRootScalarReferenceRoles: true });
  expect(compiled.diagnostics).toEqual([]);
  if (!isLastGoodDslDocument(compiled)) throw new Error("Expected a complete source-backed model");
  const staged = serializeDocumentToDsl(compiled.document, 1, { stagedAuthoredEndpoints: true });
  expect(staged).toContain("extend Edge#end");
  expect(staged).toContain("to: Guide#end");
  expect(staged).toContain("start: Guide#start");
  expect(staged).toContain("end: Guide#end");
  const roundTrip = compileDslDocument(staged, { stagedRootScalarReferenceRoles: true });
  expect(roundTrip.diagnostics).toEqual([]);
  if (!isLastGoodDslDocument(roundTrip)) throw new Error("Expected valid staged output");
  const elements = roundTrip.document.elements;
  const edge = elements.find(element => element.name === "Edge")!;
  const options = buildEvaluationOptions({ compiledDocument: roundTrip, evaluationLimitIndex: undefined });
  for (const result of [evaluateElements(elements, options), evaluationPayloadToResult(evaluateWithProvidedRust(elements, options))]) {
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.get(edge.id)).toMatchObject({ kind: "line", end: { x: 20, y: 0 } });
  }
});

it.each([
  [false, 0, 30, "paths[selected]#length"], [false, 1, 50, "paths[selected]#length"],
  [true, 0, 30, "paths[selected]#length"], [true, 1, 50, "paths[selected]#length"],
  [false, 1, null, "paths[selected].length"], [true, 1, null, "paths[selected].length"],
  [false, 1, null, "paths[selected]#x"], [true, 1, null, "paths[selected]#x"],
  [false, 1, null, "numbers[selected]#length"], [true, 1, null, "numbers[selected]#length"]
] as const)("#2320 resolves numeric properties after a typed geometry collection index (Module=%s, index=%s, expected=%s, expression=%s)", (inModule, ordinal, expected, expression) => {
  const body = [
    "line Short = segment(start: (0, 0), end: (30, 0))",
    "line Long = segment(start: (0, 0), end: (50, 0))",
    "const paths: path[] = [Short, Long]",
    "const numbers: number[] = [8, 9]",
    `const selected: number = ${ordinal}`,
    `const value: number = ${expression}`,
    `point Result = coordinate(x: ${expression}, y: value)`
  ];
  const source = ["nui 1", ...(inModule
    ? ["module Test() {", ...body.map(line => `  ${line}`), "}", "instance Use = Test()"]
    : body)].join("\n");
  const preparsed = parseDsl(source);
  const compiled = compileDslDocument(source, {
    preparsed, stagedRootScalarReferenceRoles: true,
    assignedStatementIds: new Map(preparsed.statements.map((_, index) => [index, `authored-index-prop-${index}`]))
  });
  if (expected === null) {
    expect(compiled.document).toBeNull();
    expect(compiled.diagnostics.some(diagnostic => diagnostic.severity === "error" && diagnostic.physicalSpan)).toBe(true);
    return;
  }
  expect(compiled.diagnostics).toEqual([]);
  if (!isLastGoodDslDocument(compiled)) throw new Error("Expected the indexed property to compile");
  const elements = compiled.document.elements;
  const point = elements.find(element => element.name === "Result")!;
  expect(point).toBeDefined();
  const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined });
  for (const result of [evaluateElements(elements, options), evaluationPayloadToResult(evaluateWithProvidedRust(elements, options))]) {
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.get(point.id)).toMatchObject({ kind: "point", x: expected, y: expected });
  }
});

it.each([
  [false, "paths[selected]#start#x", 10], [true, "paths[selected]#end#y", 12],
  [false, "paths[selected]#startPoint#x", null], [true, "paths[selected]#end.y", null],
  [false, "pts[selected]#start#x", null], [true, "pts[selected]#end#x", null]
] as const)("#2320 checks both markers of an indexed endpoint axis (Module=%s, %s)", (inModule, expression, expected) => {
  const body = [
    "line A = segment(start: (2, 3), end: (5, 7))",
    "line B = segment(start: (10, 9), end: (16, 12))",
    "point P = coordinate(x: 20, y: 20)",
    "const pts: point[] = [P, P]",
    "const paths: path[] = [A, B]",
    "const selected: number = 1",
    `const value: number = ${expression}`,
    `point Result = coordinate(x: ${expression}, y: value)`
  ];
  const source = ["nui 1", ...(inModule
    ? ["module Test() {", ...body.map(line => `  ${line}`), "}", "instance Use = Test()"]
    : body)].join("\n");
  const preparsed = parseDsl(source);
  const compiled = compileDslDocument(source, {
    preparsed, stagedRootScalarReferenceRoles: true,
    assignedStatementIds: new Map(preparsed.statements.map((_, index) => [index, `authored-index-axes-${index}`]))
  });
  if (expected === null) {
    expect(compiled.document).toBeNull();
    expect(compiled.diagnostics.some(diagnostic => diagnostic.severity === "error" && diagnostic.physicalSpan)).toBe(true);
    return;
  }
  expect(compiled.diagnostics).toEqual([]);
  if (!isLastGoodDslDocument(compiled)) throw new Error("Expected an indexed endpoint axis");
  const elements = compiled.document.elements;
  const point = elements.find(element => element.name === "Result")!;
  const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined });
  for (const result of [evaluateElements(elements, options), evaluationPayloadToResult(evaluateWithProvidedRust(elements, options))]) {
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.get(point.id)).toMatchObject({ kind: "point", x: expected, y: expected });
  }
});

it.each([
  [false, "Horizontal#end", true], [true, "Horizontal#end", true],
  [false, "Horizontal.end", false], [true, "Endpoint#end", false]
] as const)("#2320 resolves authored endpoint operands in pathDistance and lineAngle (Module=%s, %s)", (inModule, endpoint, valid) => {
  const body = [
    "line Horizontal = segment(start: (0, 0), end: (10, 0))",
    "line Vertical = segment(start: (10, 0), end: (10, 10))",
    "point Endpoint = coordinate(x: 0, y: 0)",
    "const paths: path[] = [Horizontal, Vertical]",
    "const selected: number = 1",
    `const angleValue: number = lineAngle(${endpoint}, paths[selected]#start)`,
    "const distanceValue: number = pathDistance(path: Horizontal, point1: Horizontal#start, point2: Horizontal#end)",
    "const points: point[] = [Endpoint, (10, 0)]",
    "const indexedDistance: number = distance(points[0], points[selected])",
    "point Result = coordinate(x: angleValue, y: distanceValue + indexedDistance)"
  ];
  const source = ["nui 1", ...(inModule
    ? ["module Test() {", ...body.map(line => `  ${line}`), "}", "instance Use = Test()"]
    : body)].join("\n");
  const preparsed = parseDsl(source);
  const compiled = compileDslDocument(source, { preparsed, stagedRootScalarReferenceRoles: true,
    assignedStatementIds: new Map(preparsed.statements.map((_, index) => [index, `authored-endpoint-builtin-${index}`])) });
  if (!valid) {
    expect(compiled.document).toBeNull();
    expect(compiled.diagnostics.some(diagnostic => diagnostic.severity === "error" && diagnostic.physicalSpan)).toBe(true);
    return;
  }
  expect(compiled.diagnostics).toEqual([]);
  if (!isLastGoodDslDocument(compiled)) throw new Error("Expected compiled endpoint builtin operands");
  const elements = compiled.document.elements;
  const point = elements.find(element => element.name === "Result")!;
  const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined });
  for (const result of [evaluateElements(elements, options), evaluationPayloadToResult(evaluateWithProvidedRust(elements, options))]) {
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.get(point.id)).toMatchObject({ kind: "point", x: 90, y: 20 });
  }
});

it.each([
  ["Axis#length", "Copy.Part#length", true],
  ["Axis.length", "Copy.Part#length", false],
  ["Axis#length", "Copy::Part#length", false],
  ["Axis#length", "Copy.Missing#length", false]
] as const)("#2320 resolves independent Module parameter and generated part owners (%s, %s)", (parameter, member, valid) => {
  const source = [
    "nui 1", "line Input = segment(start: (0, 0), end: (13, 0))",
    "module Make(Axis: path) {",
    "  line Local = segment(start: (0, 0), end: (7, 0))",
    "  transformCopy Copy(startPoint: (0, 0), parts: [Part: Local])",
    `  const parameterLength: number = ${parameter}`,
    `  const partLength: number = ${member}`,
    "  point Result = coordinate(x: parameterLength, y: partLength)",
    "  export { Result: Result }",
    "}", "instance Use = Make(Axis: Input)"
  ].join("\n");
  const preparsed = parseDsl(source);
  const compiled = compileDslDocument(source, { preparsed, stagedRootScalarReferenceRoles: true,
    assignedStatementIds: new Map(preparsed.statements.map((_, index) => [index, `authored-param-part-${index}`])) });
  if (!valid) {
    expect(compiled.document).toBeNull();
    expect(compiled.diagnostics.some(diagnostic => diagnostic.severity === "error" && diagnostic.physicalSpan)).toBe(true);
    return;
  }
  expect(compiled.diagnostics).toEqual([]);
  if (!isLastGoodDslDocument(compiled)) throw new Error("Expected complete compile");
  const elements = compiled.document.elements;
  const point = elements.find(element => element.name === "Result")!;
  const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined });
  for (const result of [evaluateElements(elements, options), evaluationPayloadToResult(evaluateWithProvidedRust(elements, options))]) {
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.get(point.id)).toMatchObject({ kind: "point", x: 13, y: 7 });
  }
});

it.each([
  ["Use.Edge", "Copy.Part", true],
  ["Use.Private", "Copy.Part", false],
  ["Use.Edge", "Copy.Missing", false],
  ["Use::Edge", "Copy.Part", false],
  ["Use.Edge", "Copy::Part", false],
  ["Group.Edge", "Copy.Part", false],
  ["Group::Edge", "Copy.Part", true],
  ["Use.Edge", "::Group::GroupCopy.LocalPart", true],
  ["Use.Edge", "::Group::GroupCopy::LocalPart", false]
] as const)("#2320 resolves bare public and generated geometry operands (%s, %s)", (exported, generated, valid) => {
  const source = [
    "nui 1",
    "module Maker() {",
    "  line Edge = segment(start: (0, 0), end: (13, 0))",
    "  point Start = coordinate(x: 30, y: 40)",
    "  export { Edge: Edge, Start: Start }",
    "  line Private = segment(start: (0, 0), end: (17, 0))",
    "}",
    "instance Use = Maker()",
    "namespace Group {",
    "  line Edge = segment(start: (0, 0), end: (19, 0))",
    "  transformCopy GroupCopy(startPoint: (0, 0), parts: [LocalPart: Edge])",
    "}",
    "line Local = segment(start: (0, 0), end: (7, 0))",
    "transformCopy Copy(startPoint: (0, 0), parts: [Part: Local])",
    `path Imported = from(source: ${exported})`,
    `path Generated = from(source: ${generated})`,
    "line Shifted = offset(sources: [Copy.Part], distance: 2, side: @right, closed: false)",
    "line Connected = segment(start: Use.Start, end: Imported#end)",
    "point Result = coordinate(x: Imported#length, y: Generated#length)"
  ].join("\n");
  const preparsed = parseDsl(source);
  const compiled = compileDslDocument(source, { preparsed, stagedRootScalarReferenceRoles: true,
    assignedStatementIds: new Map(preparsed.statements.map((_, index) => [index, `authored-bare-geometry-${index}`])) });
  if (!valid) {
    if (exported === "Use::Edge" || generated === "Copy::Part" || generated.endsWith("::LocalPart")) {
      const diagnostic = compiled.diagnostics.find(item => item.code === "geometry-member-requires-dot");
      const marker = diagnostic?.physicalSpan?.segments[0];
      expect(marker && source.slice(marker.from, marker.to)).toBe("::");
    }
    expect(compiled.document).toBeNull();
    expect(compiled.diagnostics.some(diagnostic => diagnostic.severity === "error" && diagnostic.physicalSpan)).toBe(true);
    return;
  }
  expect(compiled.diagnostics).toEqual([]);
  if (!isLastGoodDslDocument(compiled)) throw new Error("Expected complete compile");
  const elements = compiled.document.elements;
  const point = elements.find(element => element.name === "Result")!;
  const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined });
  for (const result of [evaluateElements(elements, options), evaluationPayloadToResult(evaluateWithProvidedRust(elements, options))]) {
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.get(point.id)).toMatchObject({ kind: "point", x: exported === "Group::Edge" ? 19 : 13, y: generated.endsWith(".LocalPart") ? 19 : 7 });
    expect(result.computedGeometry.get(elements.find(element => element.name === "Connected")!.id))
      .toMatchObject({ kind: "line", start: { x: 30, y: 40 }, end: { x: exported === "Group::Edge" ? 19 : 13, y: 0 } });
    expect(result.computedGeometry.get(elements.find(element => element.name === "Shifted")!.id)).toBeDefined();
  }
});

it("#2320 materializes the named part of a Module-local generated path", () => {
  const source = [
    "nui 1",
    "module Maker() {",
    "  line Local = segment(start: (0, 0), end: (17, 0))",
    "  transformCopy Copy(startPoint: (0, 0), parts: [Piece: Local])",
    "  path Outline = from(source: Copy.Piece)",
    "  point Result = coordinate(x: Outline#length, y: 0)",
    "  export { Result: Result }",
    "}",
    "instance Use = Maker()"
  ].join("\n");
  const preparsed = parseDsl(source);
  const compiled = compileDslDocument(source, { preparsed, stagedRootScalarReferenceRoles: true,
    assignedStatementIds: new Map(preparsed.statements.map((_, index) => [index, `authored-local-copy-${index}`])) });
  expect(compiled.diagnostics).toEqual([]);
  if (!isLastGoodDslDocument(compiled)) throw new Error("Expected complete compile");
  const elements = compiled.document.elements;
  const point = elements.find(element => element.name === "Result")!;
  const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined });
  for (const result of [evaluateElements(elements, options), evaluationPayloadToResult(evaluateWithProvidedRust(elements, options))]) {
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.get(point.id)).toMatchObject({ kind: "point", x: 17, y: 0 });
  }
});

it("#2320 emits and evaluates authored layout, placement, print and SVG values", async () => {
  const source = [
    "nui 1",
    "line Guide = segment(start: (2, 3), end: (12, 3))",
    "namespace Pattern {",
    "  line Visible = segment(start: (0, 0), end: (4, 0))",
    "}",
    "group PatternPrint = Pattern::*", "layout Sheet(scale: Guide#length / 5) {",
    "  place PatternPrint(at: (Guide#end#x, 0), scale: Guide#length / 5 + 1)",
    "  place PatternPrint(at: (0, 20))",
    "}",
    "svg Vector(layout: Sheet, layers: [default], margin: Guide#start#x)",
    "print Paper(layout: Sheet, layers: [default], paper: a4, overlap: Guide#start#x)"
  ].join("\n");
  const initial = compileDslDocument(source, { stagedRootScalarReferenceRoles: true });
  expect(initial.diagnostics).toEqual([]);
  if (!isLastGoodDslDocument(initial)) throw new Error("Expected a current source-backed output document");
  const authored = initial.spans.sourceMap.source;
  expect(authored).toBe(source);
  expect(authored).toContain("scale: Guide#length / 5");
  expect(authored).toContain("at: (Guide#end#x, 0)");
  expect(authored).toContain("margin: Guide#start#x");
  expect(authored).toContain("overlap: Guide#start#x");
  for (const invalid of [
    authored.replace("scale: Guide#length / 5", "scale: Guide.length / 5"),
    authored.replace("margin: Guide#start#x", "margin: Guide#startPoint#x")
  ]) {
    const refused = compileDslDocument(invalid, { stagedRootScalarReferenceRoles: true });
    expect(refused.document).toBeNull();
    expect(refused.diagnostics.some(diagnostic => diagnostic.severity === "error" && diagnostic.physicalSpan)).toBe(true);
  }
  const preparsed = parseDslSnapshot({ normalizedSource: authored, sourceRevision: 0 }, true);
  const compiled = compileDslDocument(authored, { preparsed, stagedRootScalarReferenceRoles: true,
    assignedStatementIds: new Map(preparsed.statements.map((_, index) => [index, `authored-output-${index}`])) });
  expect(compiled.diagnostics).toEqual([]);
  if (!isLastGoodDslDocument(compiled)) throw new Error("Expected an authored output document");
  for (const output of [compiled.document.svgOutputs[0]!, compiled.document.printOutputs[0]!]) {
    const fromTs = await evaluateOutputPlan({ compiledDocument: compiled, output });
    const fromRust = await evaluateOutputPlan({ compiledDocument: compiled, output,
      evaluate: (elements, options) => evaluationPayloadToResult(evaluateWithProvidedRust(elements, options)) });
    for (const plan of [fromTs, fromRust]) {
      expect(plan.kind === "svg" ? plan.marginMm : plan.print?.overlapMm).toBe(2);
      expect(plan.placements.map(placement => placement.scale)).toEqual([3, 2]);
      expect(plan.drawables.filter(drawable => drawable.name === "Visible")).toMatchObject([
        { kind: "line", start: { x: 12, y: 0 }, end: { x: 24, y: 0 } },
        { kind: "line", start: { x: 0, y: 20 }, end: { x: 8, y: 20 } }
      ]);
    }
  }
});

it.each([
  ["Curve#center", 9],
  ["Use.Edge#center", 19],
  ["Line#center", null],
  ["Point#center", null]
] as const)("#2320 selects the checked arc center through %s", (reference, expectedX) => {
  const source = [
    "nui 1",
    "point Point = coordinate(x: 7, y: 9)",
    "line Line = segment(start: (0, 0), end: (4, 0))",
    "arc Curve = arc(center: Point, radius: 5, start: 0, end: 120, direction: @counterclockwise)",
    "module Make() {",
    "  arc Edge = arc(center: (17, 9), radius: 5, start: 0, end: 120, direction: @counterclockwise)",
    "  export { Edge: Edge }",
    "}",
    "instance Use = Make()",
    `point Result = offset(from: ${reference}, dx: 2, dy: 3)`
  ].join("\n");
  const preparsed = parseDsl(source);
  const compiled = compileDslDocument(source, { preparsed, stagedRootScalarReferenceRoles: true,
    assignedStatementIds: new Map(preparsed.statements.map((_, index) => [index, `authored-centers-${index}`])) });
  if (expectedX === null) {
    expect(compiled.document).toBeNull();
    expect(compiled.diagnostics.some(diagnostic => diagnostic.severity === "error" && diagnostic.physicalSpan)).toBe(true);
    return;
  }
  expect(compiled.diagnostics).toEqual([]);
  if (reference === "Curve#center") {
    const mutation = compileDslDocument(source + "\nextend Curve#center(to: Point)", { stagedRootScalarReferenceRoles: true });
    expect(mutation.document).toBeNull();
    const ordinary = source.split("\n").filter(line => !line.startsWith("module ") &&
      !line.startsWith("  export ") && line !== "}" && !line.startsWith("instance ")).join("\n");
    const normal = compileDslDocument(ordinary, { stagedRootScalarReferenceRoles: true });
    expect(normal.diagnostics).toEqual([]);
    expect(serializeDocumentToDsl(normal.document!, 1, { stagedAuthoredEndpoints: true })).toContain("from: Curve#center");
  }
  if (!isLastGoodDslDocument(compiled)) throw new Error("Expected an authored arc-center operand");
  const elements = compiled.document.elements;
  const point = elements.find(element => element.name === "Result")!;
  const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined });
  for (const result of [evaluateElements(elements, options), evaluationPayloadToResult(evaluateWithProvidedRust(elements, options))]) {
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.get(point.id)).toMatchObject({ kind: "point", x: expectedX, y: 12 });
  }
});

it("#2320 preserves the exact authored drawable occurrence in output-time expressions", async () => {
  const source = `nui 1
for i in range(min: 0, max: 1, step: 1) {
  line Mark = segment(start: (0, 0), end: (10 + i * 5, 0))
}
namespace Pattern {
  line Visible = segment(start: (0, 0), end: (4, 0))
}
group PatternPrint = Pattern::*
layout Sheet(scale: Mark[1]#length / 5) {
  place PatternPrint(at: (Mark[0]#end#x, 0))
}
svg Vector(layout: Sheet, layers: [default], margin: Mark[0]#length / 5)`;
  const compile = (normalizedSource: string) => {
    const preparsed = parseDsl(normalizedSource);
    return compileDslDocument(normalizedSource, { preparsed, stagedRootScalarReferenceRoles: true,
      assignedStatementIds: new Map(preparsed.statements.map((_, index) => [index, `authored-output-occurrence:${index}`])) });
  };
  const compiled = compile(source);
  expect(compiled.diagnostics).toEqual([]);
  if (!isLastGoodDslDocument(compiled)) throw new Error("Expected an authored occurrence output");
  const output = compiled.document.svgOutputs[0]!;
  for (const plan of [
    await evaluateOutputPlan({ compiledDocument: compiled, output }),
    await evaluateOutputPlan({ compiledDocument: compiled, output,
      evaluate: (elements, options) => evaluationPayloadToResult(evaluateWithProvidedRust(elements, options)) })
  ]) {
    expect(plan.marginMm).toBe(2);
    expect(plan.placements[0]?.scale).toBe(3);
    expect(plan.drawables.find(drawable => drawable.name === "Visible")).toMatchObject({
      kind: "line", start: { x: 10, y: 0 }, end: { x: 22, y: 0 }
    });
  }
  for (const invalid of ["Visible[0]#length", "Mark[true]#length", "Mark[0]#direction"]) {
    expect(compile(source.replace("Mark[1]#length", invalid)).document).toBeNull();
  }
  const outOfRange = compile(source.replace("Mark[1]#length", "Mark[2]#length"));
  if (!isLastGoodDslDocument(outOfRange)) throw new Error("Index availability is checked at evaluation");
  await expect(evaluateOutputPlan({ compiledDocument: outOfRange, output: outOfRange.document.svgOutputs[0]! }))
    .rejects.toThrow("Cannot resolve");
});
