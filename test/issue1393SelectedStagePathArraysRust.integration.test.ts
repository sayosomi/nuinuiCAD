import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { emptyDocument, moduleScalarBindingIdFor } from "@nuinuicad/nui-language";
import { compileCanonicalText, regenerateCanonicalFromModel } from "@nuinuicad/nui-language/document";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { evaluationPayloadToResult, type EvaluationPayload } from "../src/geometry/evaluationPayload";
import { buildRustEvaluationInput } from "../src/geometry/rustEvaluationInput";
import {
  capturedReferenceTarget,
  createRustStdioParityClient,
  fixtureFromSource,
  isRustEligibleFixture,
  normalizeParityPayload,
  optionsFor
} from "./evaluationParitySupport";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const rustTargetDirectory = join(repoRoot, "rust-evaluator", "target", "issue1393-selected-stage-path-arrays");
type Fixture = ReturnType<typeof fixtureFromSource>;

const rootBindingId = (fixture: Fixture, name: string): string => {
  const binding = fixture.compiled?.doc.bindingAnalysis?.catalog.bindings.find(
    (candidate) => candidate.kind === "typed" && candidate.name === name
  );
  if (!binding) throw new Error(`missing root binding ${name}`);
  return binding.id;
};

const moduleBindingId = (fixture: Fixture, instanceName: string, outputName: string): string => {
  const semantic = fixture.compiled?.doc.moduleSemanticAnalysis;
  const instance = semantic?.instances.find((candidate) => candidate.name === instanceName);
  if (!instance?.callee) throw new Error(`missing instance ${instanceName}`);
  const definition = semantic?.definitionsByStatementId.get(instance.callee.definitionStatementId);
  const scalar = definition?.localScalars.find((candidate) => candidate.name === outputName);
  if (!definition || !scalar) throw new Error(`missing Module output ${instanceName}::${outputName}`);
  return moduleScalarBindingIdFor([instance.statementId], definition.statementId, scalar.statementId);
};

const lineAngleCall = (fixture: Fixture, bindingId: string) => {
  const initializer = fixture.compiled?.doc.scalarProgram?.statements.find(
    (statement) => statement.bindingId === bindingId
  )?.declaration.initializer;
  if (initializer?.kind !== "call" || initializer.name !== "lineAngle") {
    throw new Error(`missing lineAngle call for ${bindingId}`);
  }
  return initializer;
};

const endpointArgumentsIn = (value: unknown): unknown[] => {
  if (Array.isArray(value)) return value.flatMap(endpointArgumentsIn);
  if (!value || typeof value !== "object") return [];
  const record = value as Record<string, unknown>;
  return [
    ...(record.kind === "geometryEndpoint" ? [record] : []),
    ...Object.values(record).flatMap(endpointArgumentsIn)
  ];
};

const expectNumber = (payload: EvaluationPayload, bindingId: string, expected: number) => {
  const result = evaluationPayloadToResult(payload).computedScalarBindings?.get(bindingId);
  expect(result, bindingId).toMatchObject({ status: "ok", value: { kind: "number" } });
  if (result?.status !== "ok" || result.value.kind !== "number") throw new Error(`invalid scalar ${bindingId}`);
  expect(result.value.value, bindingId).toBeCloseTo(expected, 7);
};

const polylineVertices = (payload: EvaluationPayload, elementId: string) => {
  const geometry = evaluationPayloadToResult(payload).computedGeometry.get(elementId);
  expect(geometry?.kind).toBe("polyline");
  if (geometry?.kind !== "polyline") throw new Error(`missing polyline geometry ${elementId}`);
  const vertices = geometry.segments.length === 0
    ? []
    : [geometry.segments[0]!.start, ...geometry.segments.map((segment) => segment.end)];
  return vertices.map(({ x, y }) => ({ x, y }));
};

const captureId = (fixture: ReturnType<typeof fixtureFromSource>, name: string) => optionsFor(fixture).geometryValueProgram!.find(entry => entry.sourceStatementIndex === fixture.compiled!.doc.bindingAnalysis!.catalog.bindings.find(binding => binding.name === name)!.statementIndex)!.sourceStatementId;

describe("Issue #1393 selected stages in geometry path arrays", () => {
  let rustStdio: ReturnType<typeof createRustStdioParityClient> | undefined;

  beforeAll(() => {
    rustStdio = createRustStdioParityClient(repoRoot, { targetDirectory: rustTargetDirectory });
  }, 120_000);

  afterAll(() => rustStdio?.dispose());

  const evaluateBoth = async (source: string, compareNormalizedPayload = true) => {
    const fixture = fixtureFromSource(source, true);
    expect(fixture.compiled?.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    const options = optionsFor(fixture);
    const rustInput = buildRustEvaluationInput(fixture.elements, options);
    const tsPayload = evaluateElementsReferencePayload(fixture.elements, options);
    const rustPayload = await rustStdio!.evaluate(fixture.elements, options);
    if (compareNormalizedPayload) {
      expect(normalizeParityPayload(rustPayload), "production persistent-Rust parity").toEqual(normalizeParityPayload(tsPayload));
    }
    for (const payload of [tsPayload, rustPayload]) expect(evaluationPayloadToResult(payload).errors).toEqual([]);
    return { fixture, rustInput, options, payloads: [tsPayload, rustPayload] };
  };

  it("compiles the retained K2 source and resolves the direct base-stage array endpoint to zero degrees", async () => {
    const { fixture, rustInput, payloads } = await evaluateBoth([
      "nui 1",
      "line Axis = segment(start: (100, 40), end: (110, 40))",
      "line L = segment(start: (0, 0), end: (10, 0))",
      "const L_base: line = L",
      "move L(from: (0, 0), to: (0, 0), angleDeg: 30)",
      "const L_tilted: line = L",
      "const Paths: path[] = [L_base]",
      "const result: number = lineAngle(Paths[0]#start, Axis#start)"
    ].join("\n") + "\n");

    const semantic = fixture.compiled!.doc.sourceLexicalNamespace!.geometryArraySemanticAnalysis!;
    const paths = semantic.values.find((value) => value.name === "Paths")!;
    const lineId = fixture.elements.find((element) => element.name === "L")?.id;
    expect(paths.value).toMatchObject({
      kind: "literal",
      members: [{
        interfaceType: "line",
        target: { kind: "geometryValue", statementId: captureId(fixture, "L_base"), interfaceType: "line" }
      }]
    });

    const endpoint = lineAngleCall(fixture, rootBindingId(fixture, "result")).args[0];
    expect(endpoint).toMatchObject({ kind: "geometryEndpoint", endpointKey: "start" });
    if (endpoint.kind !== "geometryEndpoint" || !endpoint.target) throw new Error("missing captured endpoint");
    expect(endpoint.target).toMatchObject({ kind: "geometryCollectionIndex", index: { kind: "numberLiteral", value: 0 } });
    const captured = optionsFor(fixture).geometryValueProgram!.find(entry => entry.sourceStatementId === captureId(fixture, "L_base"))!;
    expect(captured.construction).toMatchObject({ kind: "reference", target: { statementId: lineId, stagePath: ["base"] } });
    expect(endpointArgumentsIn(rustInput)).toContainEqual(endpoint);
    for (const payload of payloads) expectNumber(payload, rootBindingId(fixture, "result"), 0);
  }, 120_000);

  it("preserves base, named, and final stage identities through ordered arrays, aliases, and Module indexing", async () => {
    const { fixture, rustInput, options, payloads } = await evaluateBoth([
      "nui 1",
      "line Axis = segment(start: (100, 40), end: (110, 40))",
      "line L = segment(start: (0, 0), end: (10, 0))",
      "curve C = bezier(start: (0, 0), end: (80, 25), startAngle: 20, startLength: 40, endAngle: 120, endLength: 30)",
      "const C_base: path = C",
      "move C(from: (0, 0), to: (0, 0), angleDeg: 15)",
      "const C_tilted: path = C",
      "move C(from: (0, 0), to: (0, 0), angleDeg: 20)",
      "const C_turned: path = C",
      "const Direct: path[] = [C_base, C_tilted, C, C_base]",
      "const ImmutableAlias: path[] = Direct",
      "const zero: number = 0",
      "const one: number = 1",
      "const two: number = 2",
      "const directBase: number = lineAngle(Direct[zero]#start, Axis#start)",
      "const directNamed: number = lineAngle(Direct[one]#end, Axis#start)",
      "const directFinal: number = lineAngle(Direct[two]#start, Axis#start)",
      "const aliasBase: number = lineAngle(ImmutableAlias[zero]#start, Axis#start)",
      "const aliasNamed: number = lineAngle(ImmutableAlias[one]#end, Axis#start)",
      "const aliasFinal: number = lineAngle(ImmutableAlias[two]#start, Axis#start)",
      "const endpoints: point[] = [C_base#start, C_tilted#end, C#start]",
      "const Lines: line[] = [L]",
      "const Covariant: path[] = Lines",
      "module Producer() {",
      "  curve Exported = bezier(start: (0, 0), end: (80, 25), startAngle: 20, startLength: 40, endAngle: 120, endLength: 30)",
      "  const Exported_base: path = Exported",
      "  move Exported(from: (0, 0), to: (0, 0), angleDeg: 15)",
      "const Exported_tilted: path = Exported",
      "  move Exported(from: (0, 0), to: (0, 0), angleDeg: 20)",
      "const Exported_turned: path = Exported",
      "  export { Exported: Exported, Exported_base: Exported_base, Exported_tilted: Exported_tilted, Exported_turned: Exported_turned }",
      "}",
      "instance Source = Producer()",
      "module Measure(paths: path[], axis: line) {",
      "  const Local: path[] = paths",
      "  const angle: number = lineAngle(Local[0]#start, axis#start)",
      "  const namedAngle: number = lineAngle(Local[1]#end, axis#start)",
      "  const finalAngle: number = lineAngle(Local[2]#start, axis#start)",
      "  export { angle: angle, namedAngle: namedAngle, finalAngle: finalAngle }",
      "}",
      "instance UseBase = Measure(paths: [C_base, C_tilted, C], axis: Axis)",
      "instance UseQualified = Measure(paths: [Source.Exported_base, Source.Exported_tilted, Source.Exported], axis: Axis)",
      "const moduleBase: number = UseBase.angle",
      "const moduleNamed: number = UseBase.namedAngle",
      "const moduleFinal: number = UseBase.finalAngle",
      "const qualifiedBase: number = UseQualified.angle",
      "const qualifiedNamed: number = UseQualified.namedAngle",
      "const qualifiedFinal: number = UseQualified.finalAngle"
    ].join("\n") + "\n");

    const semantic = fixture.compiled!.doc.sourceLexicalNamespace!.geometryArraySemanticAnalysis!;
    const direct = semantic.values.find((value) => value.name === "Direct")!;
    const immutableAlias = semantic.values.find((value) => value.name === "ImmutableAlias")!;
    const curveId = fixture.elements.find((element) => element.name === "C")?.id;
    expect(direct.value).toMatchObject({
      kind: "literal",
      members: [
        { interfaceType: "path", target: { kind: "geometryValue", statementId: captureId(fixture, "C_base"), interfaceType: "path" } },
        { interfaceType: "path", target: { kind: "geometryValue", statementId: captureId(fixture, "C_tilted"), interfaceType: "path" } },
        { interfaceType: "path", target: { kind: "geometry", statementId: curveId, interfaceType: "path", stagePath: [optionsFor(fixture).transformationRecipes![1]!.stageName!] } },
        { interfaceType: "path", target: { kind: "geometryValue", statementId: captureId(fixture, "C_base"), interfaceType: "path" } }
      ]
    });
    expect(immutableAlias.value).toMatchObject({ kind: "alias", targetValueId: direct.statementId });
    expect(semantic.values.find((value) => value.name === "endpoints")?.value).toMatchObject({
      kind: "literal",
      type: { elementType: "point" },
      members: [
        { interfaceType: "point", target: { kind: "geometryValue", statementId: captureId(fixture, "C_base"), interfaceType: "path", pointKey: "start" } },
        { interfaceType: "point", target: { kind: "geometryValue", statementId: captureId(fixture, "C_tilted"), interfaceType: "path", pointKey: "end" } },
        { interfaceType: "point", target: { kind: "geometry", interfaceType: "path", pointKey: "start", stagePath: [optionsFor(fixture).transformationRecipes![1]!.stageName!] } }
      ]
    });
    expect(semantic.values.find((value) => value.name === "Covariant")?.value).toMatchObject({
      kind: "alias", targetValueId: semantic.values.find((value) => value.name === "Lines")?.statementId
    });

    for (const [name, stagePath, memberIndex] of [
      ["directBase", ["base"], 0], ["directNamed", [optionsFor(fixture).transformationRecipes![0]!.stageName!], 1], ["directFinal", [optionsFor(fixture).transformationRecipes![1]!.stageName!], 2],
      ["aliasBase", ["base"], 0], ["aliasNamed", [optionsFor(fixture).transformationRecipes![0]!.stageName!], 1], ["aliasFinal", [optionsFor(fixture).transformationRecipes![1]!.stageName!], 2]
    ] as const) {
      const endpoint = lineAngleCall(fixture, rootBindingId(fixture, name)).args[0];
      expect(endpoint).toMatchObject({
        kind: "geometryEndpoint",
        target: { kind: "geometryCollectionIndex", collectionValueId: expect.any(String) }
      });
      expect(endpointArgumentsIn(rustInput)).toContainEqual(endpoint);
      const sourceValueId = endpoint.kind === "geometryEndpoint" && endpoint.target?.kind === "geometryCollectionIndex"
        ? endpoint.target.collectionValueId
        : "";
      const node = options.geometryCollectionNodesByValueId?.get(sourceValueId);
      expect(node?.kind).toBe("leaf");
      if (node?.kind !== "leaf") throw new Error(`missing lowered collection node for ${name}`);
      const resolved = node.targets.map(target => target.kind === "geometryValue"
        ? capturedReferenceTarget(fixture, target as unknown as Record<string, unknown>)
        : target.kind === "drawable" ? { ...target, statementId: target.elementId } : target);
      expect(resolved.map(target => "stagePath" in target ? target.stagePath : undefined)).toEqual([
        ["base"], [optionsFor(fixture).transformationRecipes![0]!.stageName!], [optionsFor(fixture).transformationRecipes![1]!.stageName!], ["base"]
      ]);
      expect(resolved[memberIndex]).toMatchObject({ statementId: curveId, geometryType: "path", stagePath });
      expect(rustInput.geometryCollectionNodes).toContainEqual({
        collectionValueId: sourceValueId,
        value: options.geometryCollectionNodesByValueId?.get(sourceValueId)
      });
    }
    const expectModuleCollectionEndpoint = (instanceName: string, outputName: string) => {
      const endpoint = lineAngleCall(fixture, moduleBindingId(fixture, instanceName, outputName)).args[0];
      expect(endpoint).toMatchObject({
        kind: "geometryEndpoint",
        target: { kind: "geometryCollectionIndex", collectionValueId: expect.any(String) }
      });
      expect(endpointArgumentsIn(rustInput)).toContainEqual(endpoint);
      if (endpoint.kind !== "geometryEndpoint" || endpoint.target?.kind !== "geometryCollectionIndex") {
        throw new Error(`missing lowered Module collection endpoint for ${instanceName}::${outputName}`);
      }
      const collection = options.geometryCollectionNodesByValueId?.get(endpoint.target.collectionValueId);
      if (instanceName === "UseBase") expect(collection).toMatchObject({ kind: "leaf", targets: [
        { kind: "geometryValue", geometryType: "path", occurrence: { sourceStatementId: captureId(fixture, "C_base"), instancePath: [] } },
        { kind: "geometryValue", geometryType: "path", occurrence: { sourceStatementId: captureId(fixture, "C_tilted"), instancePath: [] } },
        { kind: "drawable", geometryType: "path", elementId: curveId }
      ] });
      else {
        const owner = fixture.elements.find(element => element.name === "Exported")!;
        const prefixes = options.transformationRecipes!.filter(recipe => recipe.targets.some(target => target.ownerId === owner.id));
        expect(collection).toMatchObject({ kind: "leaf", targets: [
          { kind: "drawable", elementId: owner.id, stagePath: ["base"] },
          { kind: "drawable", elementId: owner.id, stagePath: [prefixes[0]!.stageName] },
          { kind: "drawable", elementId: owner.id, stagePath: [prefixes[1]!.stageName] }
        ] });
      }
      expect(rustInput.geometryCollectionNodes).toContainEqual({
        collectionValueId: endpoint.target.collectionValueId,
        value: collection
      });
    };
    expectModuleCollectionEndpoint("UseBase", "angle");
    expectModuleCollectionEndpoint("UseQualified", "angle");

    for (const payload of payloads) {
      for (const [name, expected] of Object.entries({
        directBase: 20, directNamed: 45, directFinal: 55,
        aliasBase: 20, aliasNamed: 45, aliasFinal: 55
      })) expectNumber(payload, rootBindingId(fixture, name), expected);
      for (const [instanceName, outputName, expected] of [
        ["UseBase", "angle", 20], ["UseBase", "namedAngle", 45], ["UseBase", "finalAngle", 55],
        ["UseQualified", "angle", 20], ["UseQualified", "namedAngle", 45], ["UseQualified", "finalAngle", 55]
      ] as const) expectNumber(payload, moduleBindingId(fixture, instanceName, outputName), expected);
    }
  }, 120_000);

  it("keeps selected endpoint stages on point[] anchors and evaluated root/Module polylines", async () => {
    const { fixture, payloads } = await evaluateBoth([
      "nui 1",
      "line L = segment(start: (0, 0), end: (10, 0))",
      "const L_base: line = L",
      "move L(from: (0, 0), to: (4, 6), angleDeg: 0)",
      "const L_tilted: line = L",
      "move L(from: (4, 6), to: (9, 9), angleDeg: 0)",
      "const L_turned: line = L",
      "const Base: path = L_base",
      "const Tilted: path = L_tilted",
      "const Final: path = L",
      "const DirectPoints: point[] = [L_base#start, L_tilted#end, L#start]",
      "const AliasPoints: point[] = DirectPoints",
      "const ValuePoints: point[] = [Base#start, Tilted#end, Final#start]",
      "line DirectPolyline = polyline(points: DirectPoints, closed: false)",
      "line AliasPolyline = polyline(points: AliasPoints, closed: false)",
      "line ValuePolyline = polyline(points: ValuePoints, closed: false)",
      "module PolylineFromPoints(points: point[]) {",
      "  line Out = polyline(points: points, closed: false)",
      "  export { Out: Out }",
      "}",
      "instance UseInline = PolylineFromPoints(points: [L_base#start, L_tilted#end, L#start])",
      "instance UseAlias = PolylineFromPoints(points: AliasPoints)"
    ].join("\n") + "\n", false);

    const semantic = fixture.compiled!.doc.sourceLexicalNamespace!.geometryArraySemanticAnalysis!;
    const directPoints = semantic.values.find((value) => value.name === "DirectPoints")!;
    const aliasPoints = semantic.values.find((value) => value.name === "AliasPoints")!;
    const valuePoints = semantic.values.find((value) => value.name === "ValuePoints")!;
    const lineId = fixture.elements.find((element) => element.name === "L")?.id;
    if (!lineId) throw new Error("missing source line L");
    const expectedGeometryMembers = [
      { interfaceType: "point", target: { kind: "geometryValue", statementId: captureId(fixture, "L_base"), interfaceType: "line", pointKey: "start" } },
      { interfaceType: "point", target: { kind: "geometryValue", statementId: captureId(fixture, "L_tilted"), interfaceType: "line", pointKey: "end" } },
      { interfaceType: "point", target: { kind: "geometry", statementId: lineId, interfaceType: "line", pointKey: "start", stagePath: [optionsFor(fixture).transformationRecipes![1]!.stageName!] } }
    ];
    expect(directPoints.value).toMatchObject({
      kind: "literal",
      type: { elementType: "point" },
      members: expectedGeometryMembers
    });
    expect(aliasPoints.value).toMatchObject({ kind: "alias", targetValueId: directPoints.statementId });
    expect(valuePoints.value).toMatchObject({
      kind: "literal",
      type: { elementType: "point" },
      members: [
        { interfaceType: "point", target: { kind: "geometryValue", interfaceType: "path", pointKey: "start", stagePath: ["final"] } },
        { interfaceType: "point", target: { kind: "geometryValue", interfaceType: "path", pointKey: "end", stagePath: ["final"] } },
        { interfaceType: "point", target: { kind: "geometryValue", interfaceType: "path", pointKey: "start", stagePath: ["final"] } }
      ]
    });

    const byName = (name: string, parentName?: string) => {
      const parent = parentName ? fixture.elements.find((element) => element.name === parentName) : undefined;
      const element = fixture.elements.find((candidate) => candidate.name === name &&
        (parentName ? candidate.parentGroupId === parent?.id : !candidate.parentGroupId));
      if (!element) throw new Error(`missing ${parentName ? `${parentName}::` : ""}${name}`);
      return element;
    };
    const expectedDerivedAnchors = [
      { mode: "geometryValue", occurrence: { sourceStatementId: captureId(fixture, "L_base"), instancePath: [] }, pointKey: "start" },
      { mode: "geometryValue", occurrence: { sourceStatementId: captureId(fixture, "L_tilted"), instancePath: [] }, pointKey: "end" },
      { mode: "derived", elementId: lineId, pointKey: "start", stagePath: [optionsFor(fixture).transformationRecipes![1]!.stageName] }
    ];
    const expectedGeometryValueAnchors = [
      { mode: "geometryValue", pointKey: "start", stagePath: ["final"] },
      { mode: "geometryValue", pointKey: "end", stagePath: ["final"] },
      { mode: "geometryValue", pointKey: "start", stagePath: ["final"] }
    ];
    const polylines = [
      byName("DirectPolyline"), byName("AliasPolyline"), byName("ValuePolyline"),
      byName("Out", "UseInline"), byName("Out", "UseAlias")
    ];
    const asPolyline = (element: (typeof polylines)[number]) => {
      expect(element.type).toBe("polyline");
      if (element.type !== "polyline") throw new Error("expected a polyline result");
      return element;
    };
    const [direct, alias, values, moduleInline, moduleAlias] = polylines.map(asPolyline);
    if (!direct || !alias || !values || !moduleInline || !moduleAlias) {
      throw new Error("expected root and Module point arrays to lower into polylines");
    }
    expect(direct.points).toMatchObject(expectedDerivedAnchors);
    expect(alias.points).toMatchObject(expectedDerivedAnchors);
    expect(values.points).toMatchObject(expectedGeometryValueAnchors);
    expect(moduleInline.points).toMatchObject(expectedDerivedAnchors);
    expect(moduleAlias.points).toMatchObject(expectedDerivedAnchors);

    const expectedGeometry = {
      kind: "polyline",
      segments: [
        { start: { x: 0, y: 0 }, end: { x: 14, y: 6 } },
        { start: { x: 14, y: 6 }, end: { x: 9, y: 9 } }
      ]
    };
    for (const payload of payloads) {
      const result = evaluationPayloadToResult(payload);
      expect(result.errors).toEqual([]);
      for (const polyline of polylines) {
        expect(result.computedGeometry.get(polyline.id), polyline.name).toMatchObject(expectedGeometry);
      }
    }
    for (const polyline of polylines) {
      const tsVertices = polylineVertices(payloads[0]!, polyline.id);
      const rustVertices = polylineVertices(payloads[1]!, polyline.id);
      expect(rustVertices, `${polyline.name} TypeScript/Rust coordinates`).toEqual(tsVertices);
      expect(rustVertices, `${polyline.name} selected-stage coordinates`).toEqual([
        { x: 0, y: 0 }, { x: 14, y: 6 }, { x: 9, y: 9 }
      ]);
    }
  }, 120_000);

  it("keeps point-only members, invalid-property diagnostics, covariance, and Module visibility rules", () => {
    const compile = (source: string) => compileCanonicalText(regenerateCanonicalFromModel(emptyDocument(), 1, true), source);
    const badPointToPath = compile([
      "nui 1",
      "line L = segment(start: (0, 0), end: (10, 0))",
      "const Bad: path[] = [L#start]"
    ].join("\n"));
    expect(badPointToPath.diagnostics).toContainEqual(expect.objectContaining({
      severity: "error", code: "geometry-array-member-type-mismatch"
    }));

    const badPropertySource = [
      "nui 1",
      "line L = segment(start: (0, 0), end: (10, 0))",
      "move L(from: (0, 0), to: (0, 0), angleDeg: 15)",
      "const L_tilted: line = L",
      "const MissingStage: path[] = [L.unknown]",
      "const MissingProperty: path[] = [L_tilted#width]"
    ].join("\n");
    const badProperty = compile(badPropertySource);
    expect(badProperty.status).toBe("fatal");
    const invalidMembers = badProperty.diagnostics.filter((diagnostic) => diagnostic.code === "geometry-array-invalid-member");
    expect(invalidMembers.map(diagnostic => diagnostic.physicalSpan?.segments.map(({ from, to }) =>
      badPropertySource.slice(from, to)))).toEqual([["L.unknown"], ["L_tilted#width"]]);
    expect(compile(badPropertySource.replace("move L(", "move L as tilted (")).diagnostics).toContainEqual(
      expect.objectContaining({ severity: "error", code: "malformed-transformation-target", line: 3 })
    );

    const modulePrivacy = compile([
      "nui 1",
      "module M() {",
      "  const privateValue: number = 1",
      "  const visibleValue: number = 2",
      "  export { visibleValue: visibleValue }",
      "}",
      "instance Use = M()",
      "const visible: number = Use.visibleValue",
      "const private: number = Use.privateValue"
    ].join("\n"));
    expect(modulePrivacy.diagnostics).toContainEqual(expect.objectContaining({
      severity: "error", code: "module-private-member"
    }));
  });
});
