import { describe, expect, it } from "vitest";
import {
  buildNumericBindingRuntimeEntries,
  buildTransformationNumericBindingRuntimeEntries
} from "../geometry/numericBindingRuntime";
import { buildPropertyBindingRuntimeEntries } from "../geometry/propertyBindingRuntime";
import { evaluateElements } from "../geometry/evaluate";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";
import type { LastGoodDslDocument } from "@nuinuicad/nui-language/document";
import {
  geometryValueOccurrenceKey,
  resolveTypedDependencyGraphRuntime,
  sourceOwnerForRuntimeElementId
} from "@nuinuicad/nui-language";
import { compileDslDocument } from "@nuinuicad/nui-language";
import { parseDsl, parseDslSnapshot } from "@nuinuicad/nui-language";
import type { GeometryInputTarget } from "../types/geometry";
import { buildForGroupExecutionOwners, forGroupMutationOwnerByElementId } from "../scalars/forGroupMutationControl";

const compileWithIds = (source: string, prefix = "task7", authored?: true) => {
  const parsed = authored
    ? parseDslSnapshot({ normalizedSource: source.replace(/\r\n/g, "\n"), sourceRevision: 0 }, true)
    : parseDsl(source);
  return compileDslDocument(source, {
    preparsed: parsed,
    ...(authored ? { stagedRootScalarReferenceRoles: authored } : {}),
    assignedStatementIds: new Map(parsed.statements.map((_, index) => [index, `${prefix}:${index}`] as const))
  });
};

const errorsOf = (compiled: ReturnType<typeof compileWithIds>) =>
  compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error");

const evaluateCompiled = (compiled: ReturnType<typeof compileWithIds>) => {
  if (!compiled.document || !compiled.statementMap) throw new Error("expected a compiled document");
  const elements = compiled.document.elements;
  return evaluateElements(elements, {
    evaluationLimitIndex: compiled.document.evaluationLimitIndex,
    typedDependencyGraph: compiled.typedDependencyGraph,
    evaluationOrder: compiled.typedDependencyGraph?.evaluationOrder,
    scalarProgram: compiled.scalarProgram,
    geometryValueProgram: compiled.geometryValueProgram,
    geometryInputTargetsByElementId: new Map([
      ...(compiled.geometryInputTargetsByElementId ?? []),
      ...(compiled.moduleGeometryRuntime?.geometryInputTargetsByRuntimeElementId ?? [])
    ]),
    geometryCollectionNodesByValueId: compiled.moduleGeometryRuntime?.geometryCollectionNodesByValueId,
    bindingVersions: compiled.bindingVersions,
    statementInfoByElementId: compiled.statementMap.byElementId,
    statementIdByStatementIndex: compiled.statementMap.statementIdByStatementIndex,
    sourceExecutionPositionByElementId: compiled.moduleMaterialization?.sourceExecutionPositionByRuntimeElementId,
    scalarExecutionPositionByElementId: compiled.scalarExecutionPositionByRuntimeElementId,
    transformationRecipes: compiled.runtimeTransformationRecipes,
    transformationDependencyPlans: compiled.typedDependencyGraph?.transformationPlans,
    moduleMaterialization: compiled.moduleMaterialization,
    transformationNumericBindingEntries: compiled.scalarProgram && compiled.transformationNumericBindings?.length
      ? buildTransformationNumericBindingRuntimeEntries(compiled.transformationNumericBindings)
      : undefined,
    forGroupMutationOwnerByElementId: compiled.bindingVersions
      ? new Map([
          ...forGroupMutationOwnerByElementId(buildForGroupExecutionOwners(
            compiled.bindingVersions,
            elements,
            compiled.statementMap.byElementId,
            compiled.statementMap.statementIdByStatementIndex,
            new Set(compiled.moduleForGroupExecutionOwnerByElementId
              ? [...compiled.moduleForGroupExecutionOwnerByElementId.values()].map((owner) => owner.ownerStatementId)
              : [])
          )),
          ...(compiled.moduleForGroupExecutionOwnerByElementId ? [...compiled.moduleForGroupExecutionOwnerByElementId] : [])
        ])
      : undefined,
    moduleForGroupExecutionOwnerByElementId: compiled.moduleForGroupExecutionOwnerByElementId,
    propertyBindingEntries: compiled.scalarProgram && compiled.propertyBindings
      ? buildPropertyBindingRuntimeEntries({
          propertyBindings: compiled.propertyBindings,
          elementIdByStatementIndex: compiled.statementMap.elementIdByStatementIndex,
          materializedPropertyBindings: compiled.materializedPropertyBindings
        }, elements)
      : undefined,
    numericBindingEntries: compiled.scalarProgram
      ? buildNumericBindingRuntimeEntries({
          numericBindings: compiled.numericBindings ?? new Map(),
          elementIdByStatementIndex: compiled.statementMap.elementIdByStatementIndex,
          materializedNumericBindings: compiled.materializedNumericBindings
        }, elements)
      : undefined
  });
};

const named = (compiled: ReturnType<typeof compileWithIds>, name: string) => {
  const element = compiled.document?.elements.find((candidate) => candidate.name === name);
  if (!element) throw new Error(`missing element ${name}`);
  return element;
};

const geometryInputTargetsFor = (compiled: ReturnType<typeof compileWithIds>, elementId: string): GeometryInputTarget[] => {
  const targets = compiled.moduleGeometryRuntime?.geometryInputTargetsByRuntimeElementId.get(elementId)
    ?? compiled.geometryInputTargetsByElementId?.get(elementId);
  return [...(targets?.values() ?? [])].flatMap((target) => Array.isArray(target)
    ? target as GeometryInputTarget[]
    : [target as GeometryInputTarget]);
};

const geometryValueTargetsFor = (compiled: ReturnType<typeof compileWithIds>, elementId: string) =>
  geometryInputTargetsFor(compiled, elementId).filter((target): target is Extract<GeometryInputTarget, { kind: "geometryValue" }> => target.kind === "geometryValue");

const expectGeometryValueDependency = (
  compiled: ReturnType<typeof compileWithIds>,
  elementId: string,
  occurrence: Extract<GeometryInputTarget, { kind: "geometryValue" }>["occurrence"]
) => {
  expect(compiled.typedDependencyGraph?.edges).toEqual(expect.arrayContaining([
    expect.objectContaining({
      kind: "geometry",
      from: expect.objectContaining({ kind: "element", id: elementId }),
      to: expect.objectContaining({
        kind: "geometry-value",
        id: geometryValueOccurrenceKey(occurrence)
      })
    })
  ]));
};

const expectValid = (compiled: ReturnType<typeof compileWithIds>) => {
  expect(errorsOf(compiled)).toEqual([]);
  expect(compiled.document).not.toBeNull();
};

describe("module geometry runtime", () => {
  it("keeps direct Module parameter and local scalar transformation inputs isolated per instance", () => {
    const compiled = compileWithIds([
      "nui 1",
      "module M(dx: number) {",
      "  const local: number = dx + 1",
      "  line L = segment(start: (0, 0), end: (20, 0))",
      "  move L(from: (0, 0), to: (dx, 0))",
      "line L_direct = from(source: L)",
      "  move L_direct(from: (0, 0), to: (local, 10))",
      "line L_localMove = from(source: L)",
      "}",
      "instance First = M(dx: 3)",
      "instance Second = M(dx: 8)"
    ].join("\n"), "say459-module-transform-numeric");
    expectValid(compiled);

    const options = buildEvaluationOptions({
      compiledDocument: compiled as LastGoodDslDocument,
      evaluationLimitIndex: undefined
    });
    const result = evaluateElements(compiled.document!.elements, options);
    expect(result.errors).toEqual([]);
    const directRecipeIds = new Set((compiled.runtimeTransformationRecipes ?? [])
      .filter((recipe) => recipe.sourceStatementIndex === 4)
      .map((recipe) => recipe.id));
    const directEntries = options.transformationNumericBindingEntries?.filter((entry) =>
      directRecipeIds.has(entry.recipeId) && entry.parameterPath === "endPoint.x"
    ) ?? [];
    expect(directEntries).toHaveLength(2);
    expect(directEntries[0]?.references[0]?.bindingId).not.toBe(directEntries[1]?.references[0]?.bindingId);

    const recipeByStage = new Map((compiled.runtimeTransformationRecipes ?? [])
      .filter((recipe) => recipe.sourceStatementIndex === 6)
      .map((recipe) => [recipe.runtimeInstancePath?.[0], recipe]));
    const byInstance = (instanceName: string) => {
      const instance = compiled.moduleSemanticAnalysis?.instances.find((candidate) => candidate.name === instanceName);
      if (!instance) throw new Error(`missing Module instance ${instanceName}`);
      const recipe = recipeByStage.get(instance.statementId);
      const target = recipe?.targets[0];
      const targetId = target?.ownerId;
      const stagePath = recipe?.stageName && target ? [...target.stagePath, recipe.stageName].join(".") : "";
      const stage = targetId && stagePath
        ? result.transformationStageGeometry?.get(`${targetId}\u0000*\u0000${stagePath}`)
        : undefined;
      return stage;
    };
    expect(byInstance("First")).toMatchObject({ start: { x: 7, y: 10 }, end: { x: 27, y: 10 } });
    expect(byInstance("Second")).toMatchObject({ start: { x: 17, y: 10 }, end: { x: 37, y: 10 } });
  });

  it("evaluates a Module geometry value from its source-owned named checkpoint", () => {
    const compiled = compileWithIds([
      "nui 1",
      "module M() {",
      "  line L = segment(start: (11, 23), end: (20, 35))",
      "  move L(from: (0, 0), to: (7, -3))",
      "const L_shifted: line = L",
      "  const Out: line = L_shifted",
      "}",
      "instance I = M()"
    ].join("\n"), "say447-module-named-stage");
    expectValid(compiled);

    const definition = compiled.moduleSemanticAnalysis!.definitions.find((candidate) => candidate.name === "M")!;
    const output = definition.localGeometryValues.find((candidate) => candidate.name === "Out")!;
    const instance = compiled.moduleSemanticAnalysis!.instances.find((candidate) => candidate.name === "I")!;
    expect(output.initializer?.target).toMatchObject({
      kind: "geometryValue",
      statementId: "say447-module-named-stage:4",
      backingTarget: { kind: "sourceGeometry", statementId: "say447-module-named-stage:2", stagePath: ["$prefix:3"] }
    });

    const evaluation = evaluateElements(compiled.document!.elements, buildEvaluationOptions({
      compiledDocument: compiled as LastGoodDslDocument,
      evaluationLimitIndex: undefined
    }));
    expect(evaluation.errors).toEqual([]);
    expect(evaluation.geometryValueErrors ?? []).toEqual([]);
    const evaluatedOutput = [...(evaluation.computedGeometryValues?.values() ?? [])].find((entry) =>
      entry.occurrence.sourceStatementId === output.statementId &&
      entry.occurrence.instancePath.length === 1 &&
      entry.occurrence.instancePath[0] === instance.statementId
    );
    expect(evaluatedOutput?.value).toMatchObject({
      kind: "line",
      start: { x: 18, y: 20 },
      end: { x: 27, y: 32 }
    });
  });

  it("preserves selected stages for immutable line and path values consumed by from(source:)", () => {
    const source = [
      "nui 1",
      "line A = segment(start: (11, 23), end: (20, 35))",
      "const A_base: line = A",
      "move A(from: (11, 23), to: (31, 45))",
      "const A_moved: line = A",
      "curve C = bezier(start: (2, 7), end: (12, 7), startAngle: 45, startLength: 3, endAngle: 135, endLength: 3)",
      "const C_base: path = C",
      "move C(from: (2, 7), to: (22, 27))",
      "const C_moved: path = C",
      "module M(g: line, p: path) {",
      "  line Material = from(source: g)",
      "  path PathMaterial = from(source: p)",
      "}",
      "instance First = M(g: A_base, p: C_base)",
      "instance Second = M(g: A_moved, p: C_moved)",
      "const RootBase: line = A_base",
      "line RootMaterial = from(source: RootBase)"
    ].join("\n");
    const compiled = compileWithIds(source, "say446-module-stage");
    expectValid(compiled);

    const productionOptions = {
      geometryInputTargetsByElementId: new Map([
        ...(compiled.geometryInputTargetsByElementId ?? []),
        ...(compiled.moduleGeometryRuntime?.geometryInputTargetsByRuntimeElementId ?? [])
      ])
    };
    const targetsFor = (name: string) => {
      return compiled.document!.elements.filter((element) => element.name === name)
        .flatMap((element) => [...(productionOptions.geometryInputTargetsByElementId.get(element.id)?.values() ?? [])])
        .flatMap((target) => Array.isArray(target) ? target : [target]);
    };
    expect(targetsFor("Material").map((target) => target.stagePath)).toEqual(expect.arrayContaining([["base"], [compiled.transformationRecipes![0]!.stageName]]));
    expect(targetsFor("PathMaterial").map((target) => target.stagePath)).toEqual(expect.arrayContaining([["base"], [compiled.transformationRecipes![1]!.stageName]]));
    expect(targetsFor("RootMaterial")).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: "drawable", elementId: named(compiled, "A").id, stagePath: ["base"] })
    ]));

    const evaluation = evaluateElements(compiled.document!.elements, buildEvaluationOptions({
      compiledDocument: compiled as LastGoodDslDocument,
      evaluationLimitIndex: undefined
    }));
    expect(evaluation.errors).toEqual([]);
    expect(evaluation.computedGeometry.get(named(compiled, "Material").id)).toMatchObject({
      start: { x: 11, y: 23 }, end: { x: 20, y: 35 }
    });
    expect(evaluation.computedGeometry.get(named(compiled, "PathMaterial").id)).toMatchObject({
      kind: "bezierCurve", segments: [{ start: { x: 2, y: 7 }, end: { x: 12, y: 7 } }]
    });
    expect(evaluation.computedGeometry.get(named(compiled, "RootMaterial").id)).toMatchObject({
      start: { x: 11, y: 23 }, end: { x: 20, y: 35 }
    });

    const reordered = compileWithIds(source.replace(
      "instance First = M(g: A_base, p: C_base)\ninstance Second = M(g: A_moved, p: C_moved)",
      "instance Second = M(g: A_moved, p: C_moved)\ninstance First = M(g: A_base, p: C_base)"
    ), "say446-module-stage-reordered");
    expectValid(reordered);
    const reorderedEvaluation = evaluateElements(reordered.document!.elements, buildEvaluationOptions({
      compiledDocument: reordered as LastGoodDslDocument,
      evaluationLimitIndex: undefined
    }));
    expect(reorderedEvaluation.errors).toEqual([]);
    const geometriesNamed = (result: typeof reorderedEvaluation, name: string) => reordered.document!.elements
      .filter((element) => element.name === name)
      .map((element) => result.computedGeometry.get(element.id));
    expect(geometriesNamed(reorderedEvaluation, "Material")).toEqual(expect.arrayContaining([
      expect.objectContaining({ start: expect.objectContaining({ x: 11, y: 23 }), end: expect.objectContaining({ x: 20, y: 35 }) }),
      expect.objectContaining({ start: expect.objectContaining({ x: 31, y: 45 }), end: expect.objectContaining({ x: 40, y: 57 }) })
    ]));
    expect(geometriesNamed(reorderedEvaluation, "PathMaterial")).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: "bezierCurve", segments: [expect.objectContaining({ start: expect.objectContaining({ x: 2, y: 7 }), end: expect.objectContaining({ x: 12, y: 7 }) })] }),
      expect.objectContaining({ kind: "bezierCurve", segments: [expect.objectContaining({ start: expect.objectContaining({ x: 22, y: 27 }), end: expect.objectContaining({ x: 32, y: 27 }) })] })
    ]));
  });

  it("lowers Module-local whole-geometry stages into offset line-list inputs", () => {
    const compiled = compileWithIds([
      "nui 1",
      "line Root = segment(start: (0, 0), end: (20, 0))",
      "const Root_base: line = Root",
      "move Root(from: (0, 0), to: (7, 0))",
      "const Root_rootShifted: line = Root",
      "line RootBaseOffset = offset(sources: [Root_base], distance: 2, side: @left)",
      "module M() {",
      "  line L = segment(start: (0, 0), end: (20, 0))",
      "const L_base: line = L",
      "  move L(from: (0, 0), to: (5, 0))",
      "const L_shifted: line = L",
      "  line BaseOffset = offset(sources: [L_base], distance: 2, side: @left)",
      "  line NamedOffset = offset(sources: [L_shifted], distance: 2, side: @left)",
      "  const Selected: line = L_base",
      "  line AliasOffset = offset(sources: [Selected], distance: 2, side: @left)",
      "  line UnselectedOffset = offset(sources: [L], distance: 2, side: @left)",
      "  point Start = offset(from: L#start, dx: 0, dy: 0)",
      "}",
      "instance I = M()"
    ].join("\n"), "say454-module-offset-stages", true);
    expectValid(compiled);

    const lineId = named(compiled, "L").id;
    expect(geometryInputTargetsFor(compiled, named(compiled, "BaseOffset").id)).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: "drawable", elementId: lineId, geometryType: "line", stagePath: ["base"] })
    ]));
    expect(geometryInputTargetsFor(compiled, named(compiled, "NamedOffset").id)).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: "drawable", elementId: lineId, geometryType: "line", stagePath: [compiled.transformationRecipes!.find(recipe => recipe.targets.some(target => target.ownerId === "say454-module-offset-stages:7"))!.stageName] })
    ]));
    expect(geometryInputTargetsFor(compiled, named(compiled, "RootBaseOffset").id)).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: "drawable", elementId: named(compiled, "Root").id, geometryType: "line", stagePath: ["base"] })
    ]));
    expect(geometryInputTargetsFor(compiled, named(compiled, "AliasOffset").id)).toEqual(expect.arrayContaining([
      expect.objectContaining({ stagePath: ["base"] })
    ]));

    const result = evaluateElements(compiled.document!.elements, buildEvaluationOptions({
      compiledDocument: compiled as LastGoodDslDocument,
      evaluationLimitIndex: compiled.document!.evaluationLimitIndex
    }));
    expect(result.errors).toEqual([]);
    expect(result.geometryValueErrors ?? []).toEqual([]);
    const expectOffset = (name: string, startX: number, endX: number) => {
      const offset = result.computedGeometry.get(named(compiled, name).id);
      expect(offset).toMatchObject({ kind: "offsetLine", length: 20 });
      if (offset?.kind !== "offsetLine") throw new Error(`expected offset geometry for ${name}`);
      expect(offset.segments).toHaveLength(1);
      expect(offset.segments[0]).toMatchObject({
        start: { x: startX, y: 2 },
        end: { x: endX, y: 2 }
      });
    };
    expectOffset("RootBaseOffset", 0, 20);
    expectOffset("BaseOffset", 0, 20);
    expectOffset("NamedOffset", 5, 25);
    expectOffset("AliasOffset", 0, 20);
    expectOffset("UnselectedOffset", 5, 25);
    expect(result.computedGeometry.get(named(compiled, "Start").id)).toMatchObject({ kind: "point", x: 5, y: 0 });
  });

  it("projects Module-local pure point inputs into the canonical geometry dependency graph", () => {
    const compiled = compileWithIds([
      "nui 1",
      "module M() {",
      "  const v: point = coordinate(x: 3, y: 4)",
      "  point Probe = offset(from: v, dx: 1, dy: 2)",
      "}",
      "instance i = M()"
    ].join("\n"), "module-pure-point-target");
    expectValid(compiled);

    const probe = named(compiled, "Probe");
    const targets = compiled.moduleGeometryRuntime?.geometryInputTargetsByRuntimeElementId.get(probe.id);
    const geometryValueTarget = [...(targets?.values() ?? [])]
      .flatMap((target) => Array.isArray(target) ? target : [target])
      .find((target) => target.kind === "geometryValue");
    expect(geometryValueTarget).toMatchObject({
      kind: "geometryValue",
      occurrence: { sourceStatementId: "module-pure-point-target:2", instancePath: ["module-pure-point-target:5"] },
      geometryType: "point"
    });
    if (!geometryValueTarget || geometryValueTarget.kind !== "geometryValue") throw new Error("expected a structured pure point target");

    const graph = compiled.typedDependencyGraph;
    expect(graph?.edges).toEqual(expect.arrayContaining([
      expect.objectContaining({
        kind: "geometry",
        from: expect.objectContaining({ kind: "element", id: probe.id }),
        to: expect.objectContaining({
          kind: "geometry-value",
          id: geometryValueOccurrenceKey(geometryValueTarget.occurrence)
        })
      })
    ]));

    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.get(probe.id)).toMatchObject({ kind: "point", x: 4, y: 6 });
  });

  it("keeps pure point consumer results stable across source order, aliases, and Module renames", () => {
    const sourceFor = ({
      moduleName,
      consumerFirst,
      alias
    }: {
      moduleName: string;
      consumerFirst: boolean;
      alias: boolean;
    }) => {
      const producer = "  const v: point = coordinate(x: 3, y: 4)";
      const localAlias = "  const localAlias: point = v";
      const consumer = `  point Probe = offset(from: ${alias ? "localAlias" : "v"}, dx: 1, dy: 2)`;
      return [
        "nui 1",
        `module ${moduleName}() {`,
        ...(consumerFirst ? [consumer, ...(alias ? [localAlias] : []), producer] : [producer, ...(alias ? [localAlias] : []), consumer]),
        "}",
        `instance i = ${moduleName}()`
      ].join("\n");
    };
    const variants = [
      { moduleName: "M", consumerFirst: false, alias: false },
      { moduleName: "M", consumerFirst: true, alias: false },
      { moduleName: "M", consumerFirst: false, alias: true },
      { moduleName: "Renamed", consumerFirst: false, alias: false }
    ] as const;

    for (const [index, variant] of variants.entries()) {
      const compiled = compileWithIds(sourceFor(variant), `module-pure-point-variant-${index}`);
      expectValid(compiled);
      const probe = named(compiled, "Probe");
      const target = geometryValueTargetsFor(compiled, probe.id)[0];
      expect(target).toBeDefined();
      if (!target) throw new Error("expected a resolved immutable point target");
      expect(compiled.geometryValueProgram?.some((entry) =>
        geometryValueOccurrenceKey(entry.occurrence) === geometryValueOccurrenceKey(target.occurrence)
      )).toBe(true);
      expectGeometryValueDependency(compiled, probe.id, target.occurrence);

      const result = evaluateCompiled(compiled);
      expect(result.errors).toEqual([]);
      expect(result.computedGeometry.get(probe.id)).toMatchObject({ kind: "point", x: 4, y: 6 });
    }
  });

  it("projects pure line and path inputs through the existing list target path", () => {
    const compiled = compileWithIds([
      "nui 1",
      "module M() {",
      "  const LineValue: line = segment(start: (0, 0), end: (10, 0))",
      "  const PathValue: path = polyline(points: [(0, 0), (10, 0)], closed: false)",
      "  line LineUse = offset(sources: [LineValue], distance: 1, side: @left, closed: false, suppressTrimWarnings: false)",
      "  line PathUse = offset(sources: [PathValue], distance: 1, side: @left, closed: false, suppressTrimWarnings: false)",
      "}",
      "instance i = M()"
    ].join("\n"), "module-pure-line-path-targets");
    expectValid(compiled);

    for (const name of ["LineUse", "PathUse"]) {
      const consumer = named(compiled, name);
      const target = geometryValueTargetsFor(compiled, consumer.id)[0];
      expect(target).toBeDefined();
      if (!target) throw new Error(`expected a pure geometry target for ${name}`);
      expectGeometryValueDependency(compiled, consumer.id, target.occurrence);
    }

    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.get(named(compiled, "LineUse").id)).toMatchObject({ kind: "offsetLine" });
    expect(result.computedGeometry.get(named(compiled, "PathUse").id)).toMatchObject({ kind: "offsetLine" });
  });

  it("schedules pure Module geometry arguments before empty carry initializers", () => {
    const cases = [
      {
        name: "line",
        declaration: "const seed: line = segment(start: (0, 0), end: (3, 4))",
        geometryType: "line",
        property: "length",
        expected: 5
      },
      {
        name: "line start angle",
        declaration: "const seed: line = segment(start: (0, 0), end: (3, 4))",
        geometryType: "line",
        property: "startAngleDeg",
        expected: 53.13010235415595
      },
      {
        name: "line end angle",
        declaration: "const seed: line = segment(start: (0, 0), end: (3, 4))",
        geometryType: "line",
        property: "endAngleDeg",
        expected: 233.13010235415595
      },
      {
        name: "point",
        declaration: "const seed: point = coordinate(x: 3, y: 4)",
        geometryType: "point",
        property: "x",
        expected: 3
      }
    ] as const;

    for (const testCase of cases) {
      const compiled = compileWithIds([
        "nui 1",
        testCase.declaration,
        `module M(input: ${testCase.geometryType}) {`,
        "  const empty: number[] = []",
        `  for i in empty carry p: ${testCase.geometryType} = input {`,
        "    next p = p",
        "  }",
        `  const output: number = p#${testCase.property}`,
        "  export { output: output }",
        "}",
        "instance A = M(input: seed)",
        "const result: number = A.output"
      ].join("\n"), `module-pure-carry-${testCase.name}`, true);
      expectValid(compiled);

      const loop = compiled.document!.elements.find((element) => element.type === "forGroup");
      if (!loop || loop.type !== "forGroup") throw new Error(`missing ${testCase.name} Module carry loop`);
      const owner = compiled.moduleForGroupExecutionOwnerByElementId?.get(loop.id);
      if (!owner) throw new Error(`missing ${testCase.name} Module carry owner`);
      const carry = compiled.bindingVersions?.immutableForGroups?.get(owner.ownerStatementId)?.geometryCarries?.[0];
      if (carry?.initializerTarget.kind !== "geometryValue") {
        throw new Error(`expected a pure geometry initializer target for the ${testCase.name} carry`);
      }

      const graph = compiled.typedDependencyGraph;
      if (!graph) throw new Error("missing compiled dependency graph");
      const occurrenceId = geometryValueOccurrenceKey(carry.initializerTarget.occurrence);
      expect(graph.edges).toContainEqual(expect.objectContaining({
        kind: "geometry",
        from: expect.objectContaining({ kind: "element", id: loop.id }),
        to: expect.objectContaining({ kind: "geometry-value", id: occurrenceId })
      }));
      const dependencyOrder = resolveTypedDependencyGraphRuntime(graph, new Map()).dependencyOrder;
      expect(dependencyOrder.indexOf(`geometry-value:${occurrenceId}`)).toBeLessThan(
        dependencyOrder.indexOf(`element:${loop.id}`)
      );

      const evaluation = evaluateCompiled(compiled);
      expect(evaluation.errors).toEqual([]);
      expect(evaluation.geometryValueErrors ?? []).toEqual([]);
      const resultBinding = compiled.bindingAnalysis?.catalog.bindings.find(
        (binding) => binding.kind === "typed" && binding.name === "result"
      );
      if (!resultBinding) throw new Error("missing Module carry result binding");
      expect(evaluation.computedScalarBindings?.get(resultBinding.id)).toMatchObject({
        status: "ok",
        value: { kind: "number", value: testCase.expected }
      });
    }
  });

  it("projects immutable line and path endpoints to point-shaped geometry-value targets", () => {
    const runEndpointCase = (
      name: string,
      geometryType: "line" | "path",
      producerFirst: boolean
    ) => {
      const producer = geometryType === "line"
        ? "  const L: line = segment(start: (11, 23), end: (41, 63))"
        : "  const L: path = polyline(points: [(11, 23), (41, 63)], closed: false)";
      const consumer = "  line Use = segment(start: L#start, end: L#end)";
      const body = producerFirst ? [producer, consumer] : [consumer, producer];
      const compiled = compileWithIds([
        "nui 1",
        "module M() {",
        ...body,
        "}",
        "instance I = M()"
      ].join("\n"), name, true);
      expectValid(compiled);
      expect(compiled.diagnostics.filter((diagnostic) => diagnostic.code === "undefined-geometry-reference")).toEqual([]);

      const use = named(compiled, "Use");
      const targets = geometryInputTargetsFor(compiled, use.id);
      expect(targets.every((target) => target.kind === "geometryValue")).toBe(true);
      const endpointTargets = targets.filter((target): target is Extract<GeometryInputTarget, { kind: "geometryValue" }> =>
        target.kind === "geometryValue"
      );
      expect(endpointTargets).toHaveLength(2);
      expect(endpointTargets.map((target) => ({ geometryType: target.geometryType, pointKey: target.pointKey })))
        .toEqual([
          { geometryType: "point", pointKey: "start" },
          { geometryType: "point", pointKey: "end" }
        ]);

      const occurrence = endpointTargets[0]!.occurrence;
      expect(endpointTargets[1]!.occurrence).toEqual(occurrence);
      expect(occurrence.sourceStatementId).toBe(`${name}:${producerFirst ? 2 : 3}`);
      expect(occurrence.instancePath).toEqual([`${name}:5`]);
      expect(compiled.geometryValueProgram?.some((entry) =>
        geometryValueOccurrenceKey(entry.occurrence) === geometryValueOccurrenceKey(occurrence)
      )).toBe(true);
      expectGeometryValueDependency(compiled, use.id, occurrence);

      const result = evaluateCompiled(compiled);
      expect(result.errors).toEqual([]);
      expect(result.computedGeometry.get(use.id)).toMatchObject({
        kind: "line",
        start: { x: 11, y: 23 },
        end: { x: 41, y: 63 },
        length: 50
      });
    };

    runEndpointCase("module-immutable-line-endpoint-forward", "line", false);
    runEndpointCase("module-immutable-line-endpoint-reverse", "line", true);
    runEndpointCase("module-immutable-path-endpoint-forward", "path", false);

    const drawable = compileWithIds([
      "nui 1",
      "module M() {",
      "  line L = segment(start: (11, 23), end: (41, 63))",
      "  line Use = segment(start: L#start, end: L#end)",
      "}",
      "instance I = M()"
    ].join("\n"), "module-drawable-line-endpoint-control", true);
    expectValid(drawable);
    const drawableUse = named(drawable, "Use");
    const drawableLine = named(drawable, "L");
    expect(drawableUse).toMatchObject({
      startPoint: { mode: "derived", elementId: drawableLine.id, pointKey: "start" },
      endPoint: { mode: "derived", elementId: drawableLine.id, pointKey: "end" }
    });
    expect(geometryInputTargetsFor(drawable, drawableUse.id)).toEqual([]);
    const drawableResult = evaluateCompiled(drawable);
    expect(drawableResult.errors).toEqual([]);
    expect(drawableResult.computedGeometry.get(drawableUse.id)).toMatchObject({
      kind: "line",
      start: { x: 11, y: 23 },
      end: { x: 41, y: 63 },
      length: 50
    });
  });

  it("preserves local, exported, and parameter-backed occurrences across isolated Module instances", () => {
    const compiled = compileWithIds([
      "nui 1",
      "const Seed: point = coordinate(x: 2, y: 3)",
      "module Producer() {",
      "  const Published: point = coordinate(x: 7, y: 8)",
      "  export { Published: Published }",
      "}",
      "module M(anchor: point, x: number) {",
      "  const Local: point = coordinate(x: x, y: 4)",
      "  instance Source = Producer()",
      "  point LocalUse = offset(from: Local, dx: 1, dy: 2)",
      "  point ParameterUse = offset(from: anchor, dx: 1, dy: 2)",
      "  point ExportUse = offset(from: Source.Published, dx: 1, dy: 2)",
      "}",
      "instance First = M(anchor: Seed, x: 3)",
      "instance Second = M(anchor: Seed, x: 10)"
    ].join("\n"), "module-pure-value-routes", true);
    expectValid(compiled);

    const instance = (name: string) => named(compiled, name);
    const child = (parentName: string, childName: string) => {
      const parent = instance(parentName);
      const element = compiled.document!.elements.find((candidate) =>
        candidate.name === childName && candidate.parentGroupId === parent.id
      );
      if (!element) throw new Error(`missing ${parentName}::${childName}`);
      return element;
    };
    const targetsFor = (parentName: string, childName: string) => {
      const consumer = child(parentName, childName);
      const target = geometryValueTargetsFor(compiled, consumer.id)[0];
      expect(target).toBeDefined();
      if (!target) throw new Error(`missing geometry value target for ${parentName}::${childName}`);
      expect(compiled.geometryValueProgram?.some((entry) =>
        geometryValueOccurrenceKey(entry.occurrence) === geometryValueOccurrenceKey(target.occurrence)
      )).toBe(true);
      expectGeometryValueDependency(compiled, consumer.id, target.occurrence);
      return { consumer, target };
    };

    const firstLocal = targetsFor("First", "LocalUse");
    const secondLocal = targetsFor("Second", "LocalUse");
    expect(firstLocal.target.occurrence.sourceStatementId).toBe(secondLocal.target.occurrence.sourceStatementId);
    expect(firstLocal.target.occurrence.instancePath).not.toEqual(secondLocal.target.occurrence.instancePath);
    expect(geometryValueOccurrenceKey(firstLocal.target.occurrence)).not.toBe(geometryValueOccurrenceKey(secondLocal.target.occurrence));

    const firstParameter = targetsFor("First", "ParameterUse");
    const secondParameter = targetsFor("Second", "ParameterUse");
    expect(firstParameter.target.occurrence).toMatchObject({ sourceStatementId: "module-pure-value-routes:1", instancePath: [] });
    expect(secondParameter.target.occurrence).toEqual(firstParameter.target.occurrence);

    const firstExport = targetsFor("First", "ExportUse");
    const secondExport = targetsFor("Second", "ExportUse");
    expect(firstExport.target.occurrence.sourceStatementId).toBe(secondExport.target.occurrence.sourceStatementId);
    expect(firstExport.target.occurrence.instancePath).not.toEqual(secondExport.target.occurrence.instancePath);

    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.get(firstLocal.consumer.id)).toMatchObject({ kind: "point", x: 4, y: 6 });
    expect(result.computedGeometry.get(secondLocal.consumer.id)).toMatchObject({ kind: "point", x: 11, y: 6 });
    expect(result.computedGeometry.get(firstParameter.consumer.id)).toMatchObject({ kind: "point", x: 3, y: 5 });
    expect(result.computedGeometry.get(secondParameter.consumer.id)).toMatchObject({ kind: "point", x: 3, y: 5 });
    expect(result.computedGeometry.get(firstExport.consumer.id)).toMatchObject({ kind: "point", x: 8, y: 10 });
    expect(result.computedGeometry.get(secondExport.consumer.id)).toMatchObject({ kind: "point", x: 8, y: 10 });
  });

  it("keeps drawable-point consumers and root pure-value consumers on their existing paths", () => {
    const moduleDrawable = compileWithIds([
      "nui 1",
      "module M() {",
      "  point Base = coordinate(x: 3, y: 4)",
      "  point Probe = offset(from: Base, dx: 1, dy: 2)",
      "}",
      "instance i = M()"
    ].join("\n"), "module-drawable-point-baseline");
    expectValid(moduleDrawable);
    const drawableProbe = named(moduleDrawable, "Probe");
    expect(evaluateCompiled(moduleDrawable).computedGeometry.get(drawableProbe.id)).toMatchObject({ kind: "point", x: 4, y: 6 });

    const rootPureValue = compileWithIds([
      "nui 1",
      "const v: point = coordinate(x: 3, y: 4)",
      "point Probe = offset(from: v, dx: 1, dy: 2)"
    ].join("\n"), "root-pure-point-baseline");
    expectValid(rootPureValue);
    const rootProbe = named(rootPureValue, "Probe");
    const rootTarget = geometryValueTargetsFor(rootPureValue, rootProbe.id)[0];
    expect(rootTarget).toBeDefined();
    if (!rootTarget) throw new Error("expected the existing root pure-value target");
    expectGeometryValueDependency(rootPureValue, rootProbe.id, rootTarget.occurrence);
    const rootResult = evaluateCompiled(rootPureValue);
    expect(rootResult.errors).toEqual([]);
    expect(rootResult.computedGeometry.get(rootProbe.id)).toMatchObject({ kind: "point", x: 4, y: 6 });
  });

  it("preserves geometry collection identity and exact element type in a Module loop", () => {
    const compiled = compileWithIds([
      "nui 1",
      "module M() {",
      "  point A = coordinate(x: 0, y: 0)",
      "  point B = coordinate(x: 2, y: 0)",
      "  const items: point[] = [A, B]",
      "  for item in items {",
      "    point Mark = coordinate(x: 0, y: 0)",
      "  }",
      "}",
      "instance Use = M()"
    ].join("\n"), "module-geometry-collection-for-group");
    expectValid(compiled);
    const loop = compiled.document!.elements.find((element) => element.type === "forGroup");
    expect(loop).toMatchObject({
      iterationSourceValueId: expect.any(String),
      iterationSourceOrder: expect.any(Number),
      iterationElementValueType: { kind: "point" }
    });
    if (!loop || loop.type !== "forGroup") throw new Error("expected a materialized Module collection loop");
    expect(loop).not.toHaveProperty("iterationElementType");
    expect(compiled.moduleGeometryRuntime?.geometryCollectionNodesByValueId?.has(loop.iterationSourceValueId!)).toBe(true);

    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    expect(result.forGroupGeneratedRows?.filter((row) => row.forGroupId === loop.id)).toHaveLength(2);
  });

  it("resolves a direct geometry collection parameter as a Module loop source", () => {
    const source = [
      "nui 1",
      "const points: point[] = [(1, 2), (3, 4)]",
      "module M(items: point[]) {",
      "  for item in items {",
      "    point Mark = coordinate(x: item#x, y: item#y)",
      "  }",
      "}",
      "instance Use = M(items: points)"
    ].join("\n");
    const compiled = compileWithIds(source, "module-geometry-parameter-collection-for-group", true);
    expectValid(compiled);
    const loop = compiled.document!.elements.find((element) => element.type === "forGroup");
    expect(loop).toMatchObject({
      iterationSourceValueId: expect.stringMatching(/^module-collection:/),
      iterationElementValueType: { kind: "point" }
    });
    if (!loop || loop.type !== "forGroup") throw new Error("expected a materialized Module geometry collection loop");
    expect(loop).not.toHaveProperty("iterationElementType");
    expect(compiled.moduleGeometryRuntime?.geometryCollectionNodesByValueId?.has(loop.iterationSourceValueId!)).toBe(true);

    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    expect(result.forGroupGeneratedRows?.filter((row) => row.forGroupId === loop.id)).toHaveLength(2);
    expect([...result.computedGeometry.values()].filter((geometry) => geometry.kind === "point")
      .map((geometry) => [geometry.x, geometry.y])).toEqual([[1, 2], [3, 4]]);
    for (const invalid of [
      source.replace("item#x", "item.x"),
      source.replace("item#x", "item#length"),
      source.replace("item#x", "::item#x"),
      source.replace("  }\n}", "  }\n  point Outside = coordinate(x: item#x, y: 0)\n}")
    ]) {
      const rejected = compileWithIds(invalid, "module-geometry-iteration-invalid", true);
      expect(rejected.document).toBeNull();
      expect(errorsOf(rejected).length).toBeGreaterThan(0);
    }
  });

  it("selects conditional geometry collections for length, indexed, and whole-list consumers", () => {
    const compiled = compileWithIds([
      "nui 1",
      "point A = coordinate(x: 1, y: 2)",
      "point B = coordinate(x: 3, y: 4)",
      "const n: number = 1",
      "const selected: point[] = if (n > 0) { [B, A] } else { [A] }",
      "const count: number = selected.length",
      "line Use = segment(start: selected[0], end: selected[0])",
      "line Outline = polyline(points: selected, closed: false)"
    ].join("\n"), "conditional-geometry-consumers", true);
    expectValid(compiled);
    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    const countBinding = compiled.bindingAnalysis?.catalog.bindings.find((candidate) => candidate.name === "count");
    expect(countBinding ? result.computedScalarBindings?.get(countBinding.id) : undefined).toMatchObject({
      status: "ok",
      value: { kind: "number", value: 2 }
    });
    expect(result.computedGeometry.get(named(compiled, "Use").id)).toMatchObject({
      kind: "line",
      start: { x: 3, y: 4 },
      end: { x: 3, y: 4 }
    });
    expect(result.computedGeometry.get(named(compiled, "Outline").id)).toMatchObject({
      kind: "polyline",
      segments: [{ start: { x: 3, y: 4 }, end: { x: 1, y: 2 } }]
    });
  });

  it("selects a conditional point collection before geometry consumers use it", () => {
    const compiled = compileWithIds([
      "nui 1",
      "point A = coordinate(x: 1, y: 2)",
      "point B = coordinate(x: 3, y: 4)",
      "const chooseA: boolean = true",
      "const selected: point[] = if (chooseA) { [A] } else { [B, A] }",
      "line Use = segment(start: selected[0], end: selected[0])"
    ].join("\n"), "conditional-geometry-array");
    expectValid(compiled);
    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.get(named(compiled, "Use").id)).toMatchObject({
      kind: "line",
      start: { x: 1, y: 2 },
      end: { x: 1, y: 2 }
    });
  });

  it("lowers actual, derived, coordinate, forwarded, and repeated point aliases", () => {
    const compiled = compileWithIds([
      "nui 1",
      "point Base = coordinate(x: 10, y: 20)",
      "line Guide = segment(start: (0, 0), end: (20, 0))",
      "module Inner(p: point) {",
      "  point P = offset(from: p, dx: 1, dy: 2)",
      "}",
      "module Outer(p: point) {",
      "  instance Nested = Inner(p: p)",
      "}",
      "instance Actual = Outer(p: Base)",
      "instance Derived = Inner(p: Guide#start)",
      "instance Coordinate = Inner(p: (7, 8))"
    ].join("\n"), "task7", true);
    expectValid(compiled);

    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    expect([...result.computedGeometry.values()]
      .filter((geometry): geometry is Extract<typeof geometry, { kind: "point" }> => geometry.kind === "point" && geometry.elementId !== named(compiled, "Base").id)
      .map((geometry) => [geometry.x, geometry.y]))
      .toEqual([[11, 22], [1, 2], [8, 10]]);
  });

  it("preserves selected stages and endpoint identity for Module-forwarded onLine inputs", () => {
    const compiled = compileWithIds([
      "nui 1",
      "line L = segment(start: (0, 0), end: (20, 0))",
      "const L_base: line = L",
      "move L(from: (0, 0), to: (0, 10))",
      "line U = segment(start: (2, 0), end: (22, 0))",
      "const U_base: line = U",
      "module M(g: line) {",
      "  point P = onLine(from: g#start, ratio: 0.5)",
      "  point EndP = onLine(from: g#end, ratio: 0.25)",
      "  const V: point = onLine(from: g#start, ratio: 0.5)",
      "  point ValueUse = offset(from: V, dx: 0, dy: 0)",
      "  line Material = from(source: g)",
      "}",
      "instance Base = M(g: L_base)",
      "instance Final = M(g: L)",
      "instance UnmovedBase = M(g: U_base)",
      "instance UnmovedFinal = M(g: U)",
      "point RootBase = onLine(from: L_base#start, ratio: 0.5)",
      "point RootFinal = onLine(from: L#start, ratio: 0.5)"
    ].join("\n"), "say455-online-endpoint-stage", true);
    expectValid(compiled);

    const result = evaluateElements(compiled.document!.elements, buildEvaluationOptions({
      compiledDocument: compiled as LastGoodDslDocument,
      evaluationLimitIndex: undefined
    }));
    expect(result.errors).toEqual([]);

    const child = (instanceName: string, name: string) => {
      const parent = named(compiled, instanceName);
      const element = compiled.document!.elements.find((candidate) =>
        candidate.name === name && candidate.parentGroupId === parent.id
      );
      if (!element) throw new Error(`missing ${instanceName}::${name}`);
      return element;
    };
    const expectPoint = (element: { id: string }, x: number, y: number) => {
      expect(result.computedGeometry.get(element.id)).toMatchObject({ kind: "point", x, y });
    };
    const basePoint = child("Base", "P");
    const baseEndpointTargets = geometryInputTargetsFor(compiled, basePoint.id);
    expect(baseEndpointTargets).toEqual(expect.arrayContaining([
      expect.objectContaining({
        kind: "drawable",
        elementId: named(compiled, "L").id,
        geometryType: "line",
        pointKey: "start",
        stagePath: ["base"]
      })
    ]));
    expect(geometryInputTargetsFor(compiled, child("Base", "EndP").id)).toEqual(expect.arrayContaining([
      expect.objectContaining({
        kind: "drawable",
        elementId: named(compiled, "L").id,
        geometryType: "line",
        pointKey: "end",
        stagePath: ["base"]
      })
    ]));
    expect(geometryInputTargetsFor(compiled, child("Final", "P").id)).toEqual(expect.arrayContaining([
      expect.objectContaining({
        kind: "drawable",
        elementId: named(compiled, "L").id,
        geometryType: "line",
        pointKey: "start",
        stagePath: [compiled.transformationRecipes![0]!.stageName]
      })
    ]));

    expectPoint(basePoint, 10, 0);
    expectPoint(child("Base", "EndP"), 15, 0);
    expectPoint(child("Base", "ValueUse"), 10, 0);
    expect(result.computedGeometry.get(child("Base", "Material").id)).toMatchObject({
      kind: "line",
      start: { x: 0, y: 0 },
      end: { x: 20, y: 0 }
    });

    expectPoint(child("Final", "P"), 10, 10);
    expectPoint(child("Final", "EndP"), 15, 10);
    expectPoint(child("Final", "ValueUse"), 10, 10);
    expect(result.computedGeometry.get(child("Final", "Material").id)).toMatchObject({
      kind: "line",
      start: { x: 0, y: 10 },
      end: { x: 20, y: 10 }
    });

    expectPoint(child("UnmovedBase", "P"), 12, 0);
    expectPoint(child("UnmovedFinal", "P"), 12, 0);
    expectPoint(named(compiled, "RootBase"), 10, 0);
    expectPoint(named(compiled, "RootFinal"), 10, 10);
  });

  it("keeps path aliases broad and lowers endpoint/list references", () => {
    const compiled = compileWithIds([
      "nui 1",
      "line Base = segment(start: (0, 0), end: (10, 0))",
      "arc A = arc(center: (0, 0), radius: 5, start: 0, end: 90)",
      "module M(path: path) {",
      "  point P = onLine(from: path#end, ratio: 0.5)",
      "  line Copy = offset(sources: [path], distance: 1, side: @left, closed: false, suppressTrimWarnings: false)",
      "}",
      "instance BaseInstance = M(path: Base)",
      "instance ArcInstance = M(path: A)"
    ].join("\n"), "task7", true);
    expectValid(compiled);

    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    expect([...result.computedGeometry.values()].filter((geometry) => geometry.kind === "point")).toHaveLength(2);
    const base = named(compiled, "Base");
    const arc = named(compiled, "A");
    const baseCopy = compiled.document!.elements.find((element) => element.name === "Copy" && element.parentGroupId === named(compiled, "BaseInstance").id)!;
    const arcCopy = compiled.document!.elements.find((element) => element.name === "Copy" && element.parentGroupId === named(compiled, "ArcInstance").id)!;
    expect((baseCopy as Extract<typeof baseCopy, { type: "offsetLine" }>).baseLineIds).toEqual([base.id]);
    expect((arcCopy as Extract<typeof arcCopy, { type: "offsetLine" }>).baseLineIds).toEqual([arc.id]);
  });

  it("checks strict line and broad path interfaces at direct Module argument boundaries", () => {
    const compiled = compileWithIds([
      "nui 1",
      "line Straight = segment(start: (0, 0), end: (10, 0))",
      "line Polar = polar(start: (0, 0), angle: 0, length: 10)",
      "curve Bezier = bezier(start: (0, 0), end: (10, 0))",
      "arc Arc = arc(center: (0, 0), radius: 5, start: 0, end: 90)",
      "module Strict(input: line) {",
      "}",
      "module Broad(input: path) {",
      "}",
      "instance StraightCall = Strict(input: Straight)",
      "instance PolarCall = Strict(input: Polar)",
      "instance ArcCall = Strict(input: Arc)",
      "instance BezierCall = Strict(input: Bezier)",
      "instance ArcPathCall = Broad(input: Arc)",
      "instance BezierPathCall = Broad(input: Bezier)"
    ].join("\n"));

    expect(errorsOf(compiled)).toHaveLength(2);
    expect(errorsOf(compiled)).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "module-geometry-type-mismatch" })
    ]));
  });

  it("uses the public geometry interface in direct Module argument diagnostics", () => {
    const compiled = compileWithIds([
      "nui 1",
      "point Point = coordinate(x: 0, y: 0)",
      "module Broad(input: path) {",
      "}",
      "module Strict(input: line) {",
      "}",
      "instance BroadCall = Broad(input: Point)",
      "instance StrictCall = Strict(input: Point)"
    ].join("\n"));
    const mismatches = errorsOf(compiled).filter((diagnostic) => diagnostic.code === "module-geometry-type-mismatch");

    expect(mismatches).toHaveLength(2);
    expect(mismatches.find((diagnostic) => diagnostic.message.includes("期待: path"))?.message).toBe(
      "geometry reference「Point」の型が一致しません(期待: path)。"
    );
    expect(mismatches.find((diagnostic) => diagnostic.message.includes("期待: line"))?.message).toBe(
      "geometry reference「Point」の型が一致しません(期待: line)。"
    );
  });

  it("checks line-to-path and path-to-line parameter forwarding directionally", () => {
    const compiled = compileWithIds([
      "nui 1",
      "line Straight = segment(start: (0, 0), end: (10, 0))",
      "module AcceptPath(input: path) {",
      "}",
      "module AcceptLine(input: line) {",
      "}",
      "module ForwardLine(input: line) {",
      "  instance Nested = AcceptPath(input: input)",
      "}",
      "module ForwardPath(input: path) {",
      "  instance Nested = AcceptLine(input: input)",
      "}",
      "instance LineCall = ForwardLine(input: Straight)",
      "instance PathCall = ForwardPath(input: Straight)"
    ].join("\n"));

    expect(errorsOf(compiled)).toHaveLength(1);
    expect(errorsOf(compiled)[0]).toMatchObject({ code: "module-geometry-type-mismatch" });
  });

  it("applies the same interface check to qualified exported geometry", () => {
    const compiled = compileWithIds([
      "nui 1",
      "module Producer() {",
      "  line Straight = segment(start: (0, 0), end: (10, 0))",
      "  curve Bezier = bezier(start: (0, 0), end: (10, 0))",
      "  arc Arc = arc(center: (0, 0), radius: 5, start: 0, end: 90)",
      "  export { Straight: Straight, Bezier: Bezier, Arc: Arc }",
      "}",
      "module Strict(input: line) {",
      "}",
      "module Broad(input: path) {",
      "}",
      "instance Source = Producer()",
      "instance StraightLine = Strict(input: Source.Straight)",
      "instance StraightPath = Broad(input: Source.Straight)",
      "instance ArcPath = Broad(input: Source.Arc)",
      "instance BezierPath = Broad(input: Source.Bezier)",
      "instance ArcLine = Strict(input: Source.Arc)",
      "instance BezierLine = Strict(input: Source.Bezier)"
    ].join("\n"), "task7", true);

    expect(errorsOf(compiled)).toHaveLength(2);
    expect(errorsOf(compiled)).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "module-geometry-type-mismatch" })
    ]));
  });

  it("resolves exported root and nested geometry through instance-local namespaces", () => {
    const compiled = compileWithIds([
      "nui 1",
      "module Inner() {",
      "  point P = coordinate(x: 3, y: 4)",
      "  export { P: P }",
      "}",
      "module Outer() {",
      "  instance Child = Inner()",
      "  line L = segment(start: Child.P, end: (10, 4))",
      "  export { L: L }",
      "}",
      "instance First = Outer()",
      "instance Second = Outer()",
      "point Root = offset(from: First.L#start, dx: 1, dy: 1)"
    ].join("\n"), "task7", true);
    expectValid(compiled);

    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    const root = result.computedGeometry.get(named(compiled, "Root").id);
    expect(root).toMatchObject({ kind: "point", x: 4, y: 5 });
    const firstLine = compiled.document!.elements.find((element) => element.name === "L" && element.parentGroupId === named(compiled, "First").id)!;
    const secondLine = compiled.document!.elements.find((element) => element.name === "L" && element.parentGroupId === named(compiled, "Second").id)!;
    expect(firstLine.id).not.toBe(secondLine.id);
    expect((firstLine as Extract<typeof firstLine, { type: "line" }>).startPoint).not.toEqual((secondLine as Extract<typeof secondLine, { type: "line" }>).startPoint);
  });

  it("lowers line and point geometry properties to stable targets", () => {
    const compiled = compileWithIds([
      "nui 1",
      "point Base = coordinate(x: 10, y: 20)",
      "line Guide = segment(start: (0, 0), end: (12, 0))",
      "module M(p: point, path: line) {",
      "  const px: number = p#x",
      "  const py: number = p#y",
      "  const length: number = path#length",
      "  point Result = coordinate(x: px + length, y: py)",
      "}",
      "instance Actual = M(p: Base, path: Guide)",
      "instance Derived = M(p: Guide#start, path: Guide)"
    ].join("\n"), "task7", true);
    expectValid(compiled);

    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    const points = compiled.document!.elements
      .filter((element) => element.name === "Result")
      .map((element) => result.computedGeometry.get(element.id));
    expect(points).toEqual([
      expect.objectContaining({ x: 22, y: 20 }),
      expect.objectContaining({ x: 12, y: 0 })
    ]);
  });

  it("lowers nested export properties through the same runtime target path", () => {
    const compiled = compileWithIds([
      "nui 1",
      "module Inner() {",
      "  line L = segment(start: (0, 0), end: (9, 0))",
      "  export { L: L }",
      "}",
      "module Outer() {",
      "  instance Child = Inner()",
      "  const length: number = Child.L#length",
      "  point Result = coordinate(x: length, y: 0)",
      "}",
      "instance X = Outer()"
    ].join("\n"), "task7", true);
    expectValid(compiled);

    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.get(named(compiled, "Result").id)).toMatchObject({ kind: "point", x: 9 });
  });

  it("validates exported point properties and category-aware derived points", () => {
    const compiled = compileWithIds([
      "nui 1",
      "module Inner() {",
      "  point P = coordinate(x: 3, y: 4)",
      "  line L = segment(start: (0, 0), end: (10, 0))",
      "  arc A = arc(center: (5, 6), radius: 2, start: 0, end: 90)",
      "  export { P: P, L: L, A: A }",
      "}",
      "module Outer() {",
      "  instance Child = Inner()",
      "  const px: number = Child.P#x",
      "  const py: number = Child.P#y",
      "  point PointProperty = coordinate(x: px, y: py)",
      "  point LineStart = offset(from: Child.L#start, dx: 0, dy: 0)",
      "  point LineEnd = offset(from: Child.L#end, dx: 0, dy: 0)",
      "  point ArcCenter = offset(from: Child.A#center, dx: 0, dy: 0)",
      "}",
      "instance X = Outer()"
    ].join("\n"), "task7", true);
    expectValid(compiled);

    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.get(named(compiled, "PointProperty").id)).toMatchObject({ kind: "point", x: 3, y: 4 });
    expect(result.computedGeometry.get(named(compiled, "LineStart").id)).toMatchObject({ kind: "point", x: 0, y: 0 });
    expect(result.computedGeometry.get(named(compiled, "LineEnd").id)).toMatchObject({ kind: "point", x: 10, y: 0 });
    expect(result.computedGeometry.get(named(compiled, "ArcCenter").id)).toMatchObject({ kind: "point", x: 5, y: 6 });
  });

  it.each([
    ["ordinary line center", "L", "line L = segment(start: (0, 0), end: (10, 0))", "X.L#center"],
    ["curve center", "C", "curve C = bezier(start: (0, 0), end: (10, 0), startAngle: 0, startLength: 2, endAngle: 180, endLength: 2)", "X.C#center"],
    ["point start", "P", "point P = coordinate(x: 3, y: 4)", "X.P#start"]
  ])("rejects invalid exported derived point accessor: %s", (_label, publicName, declaration, reference) => {
    const compiled = compileWithIds([
      "nui 1",
      "module M() {",
      `  ${declaration}`,
      `  export { ${publicName}: ${publicName} }`,
      "}",
      "instance X = M()",
      `point Root = offset(from: ${reference}, dx: 1, dy: 1)`
    ].join("\n"), "task7", true);

    expect(compiled.document).toBeNull();
    expect(errorsOf(compiled)).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "module-geometry-type-mismatch" })
    ]));
  });

  it("lowers caller-qualified Module export line and path stages to their selected snapshots", () => {
    const compiled = compileWithIds([
      "nui 1",
      "line Root = segment(start: (0, 0), end: (9, 12))",
      "const Root_base: line = Root",
      "move Root(from: (0, 0), to: (2, 3))",
      "const Root_rootShifted: line = Root",
      "line RootBase = from(source: Root_base)",
      "line RootNamed = from(source: Root_rootShifted)",
      "module Producer() {",
      "  line L = segment(start: (0, 0), end: (9, 12))",
      "  const L_base: line = L",
      "  move L(from: (0, 0), to: (5, 7))",
      "const L_shifted: line = L",
      "  move L(from: (5, 7), to: (8, 11))",
      "const L_finish: line = L",
      "  curve P = bezier(start: (1, 2), end: (7, 2), startAngle: 45, startLength: 2, endAngle: 135, endLength: 2)",
      "  const P_base: path = P",
      "  move P(from: (1, 2), to: (3, 4))",
      "const P_pathShifted: path = P",
      "  move P(from: (3, 4), to: (6, 8))",
      "const P_pathFinish: path = P",
      "  const Selected: line = L_shifted",
      "  export { L: L, L_base: L_base, L_shifted: L_shifted, L_finish: L_finish, P: P, P_base: P_base, P_pathShifted: P_pathShifted, P_pathFinish: P_pathFinish, Selected: Selected }",
      "}",
      "instance I = Producer()",
      "line PlainLine = from(source: I.L)",
      "line BaseLine = from(source: I.L_base)",
      "line FinalLine = from(source: I.L)",
      "line NamedLine = from(source: I.L_shifted)",
      "path BasePath = from(source: I.P_base)",
      "path FinalPath = from(source: I.P)",
      "path NamedPath = from(source: I.P_pathShifted)",
      "line SelectedLine = from(source: I.Selected)",
      "point Start = offset(from: I.L#start, dx: 0, dy: 0)",
      "point End = offset(from: I.L#end, dx: 0, dy: 0)",
      "point SelectedStart = offset(from: I.Selected#start, dx: 0, dy: 0)",
      "point SelectedEnd = offset(from: I.Selected#end, dx: 0, dy: 0)",
      "line Caller = segment(start: (0, 0), end: (9, 12))",
      "move Caller(from: I.L#start, to: I.L#end)",
      "const Caller_viaExport: line = Caller"
    ].join("\n"), "say453-qualified-stage", true);
    expectValid(compiled);

    const analysis = compiled.moduleSemanticAnalysis!;
    const rootReferences = [...analysis.rootGeometryReferencesByStatementId.values()].flat().map((site) => site.reference);
    const referenceFor = (source: string) => rootReferences.find((reference) => reference.source === source);
    for (const member of ["L_base", "L", "L_shifted", "P_base", "P", "P_pathShifted"]) {
      expect(referenceFor(`I.${member}`)?.target).toMatchObject({ kind: "deferredModuleExport", exportName: member });
      expect(referenceFor(`I.${member}`)?.target).not.toHaveProperty("pointKey");
    }
    expect(referenceFor("I.L#start")).toMatchObject({ role: "derivedPoint", target: { pointKey: "start" } });
    expect(referenceFor("I.L#start")?.target).not.toHaveProperty("stagePath");
    expect(referenceFor("I.L#end")).toMatchObject({ role: "derivedPoint", target: { pointKey: "end" } });
    expect(referenceFor("I.L#end")?.target).not.toHaveProperty("stagePath");
    expect(referenceFor("I.Selected#start")).toMatchObject({ role: "derivedPoint", target: { pointKey: "start" } });
    expect(referenceFor("I.Selected#start")?.target).not.toHaveProperty("stagePath");
    expect(referenceFor("I.Selected#end")).toMatchObject({ role: "derivedPoint", target: { pointKey: "end" } });
    expect(referenceFor("I.Selected#end")?.target).not.toHaveProperty("stagePath");

    const result = evaluateElements(compiled.document!.elements, buildEvaluationOptions({
      compiledDocument: compiled as LastGoodDslDocument,
      evaluationLimitIndex: undefined
    }));
    expect(result.errors).toEqual([]);
    expect(result.geometryValueErrors ?? []).toEqual([]);
    expect(result.computedGeometry.get(named(compiled, "BaseLine").id)).toMatchObject({ kind: "line", start: { x: 0, y: 0 }, end: { x: 9, y: 12 } });
    expect(Math.hypot(9, 12)).toBe(15);
    expect(result.computedGeometry.get(named(compiled, "FinalLine").id)).toMatchObject({ start: { x: 8, y: 11 }, end: { x: 17, y: 23 } });
    expect(result.computedGeometry.get(named(compiled, "NamedLine").id)).toMatchObject({ start: { x: 5, y: 7 }, end: { x: 14, y: 19 } });
    expect(result.computedGeometry.get(named(compiled, "PlainLine").id)).toMatchObject({ start: { x: 8, y: 11 }, end: { x: 17, y: 23 } });
    expect(result.computedGeometry.get(named(compiled, "SelectedLine").id)).toMatchObject({ start: { x: 5, y: 7 }, end: { x: 14, y: 19 } });
    expect(result.computedGeometry.get(named(compiled, "RootBase").id)).toMatchObject({ start: { x: 0, y: 0 }, end: { x: 9, y: 12 } });
    expect(result.computedGeometry.get(named(compiled, "RootNamed").id)).toMatchObject({ start: { x: 2, y: 3 }, end: { x: 11, y: 15 } });
    expect(result.computedGeometry.get(named(compiled, "BasePath").id)).toMatchObject({
      kind: "bezierCurve",
      segments: [expect.objectContaining({
        start: expect.objectContaining({ x: 1, y: 2 }),
        end: expect.objectContaining({ x: 7, y: 2 })
      })]
    });
    expect(result.computedGeometry.get(named(compiled, "NamedPath").id)).toMatchObject({
      kind: "bezierCurve",
      segments: [expect.objectContaining({
        start: expect.objectContaining({ x: 3, y: 4 }),
        end: expect.objectContaining({ x: 9, y: 4 })
      })]
    });
    expect(result.computedGeometry.get(named(compiled, "FinalPath").id)).toMatchObject({
      kind: "bezierCurve",
      segments: [expect.objectContaining({
        start: expect.objectContaining({ x: 6, y: 8 }),
        end: expect.objectContaining({ x: 12, y: 8 })
      })]
    });
    expect(result.computedGeometry.get(named(compiled, "Start").id)).toMatchObject({ kind: "point", x: 8, y: 11 });
    expect(result.computedGeometry.get(named(compiled, "End").id)).toMatchObject({ kind: "point", x: 17, y: 23 });
    expect(result.computedGeometry.get(named(compiled, "SelectedStart").id)).toMatchObject({ kind: "point", x: 5, y: 7 });
    expect(result.computedGeometry.get(named(compiled, "SelectedEnd").id)).toMatchObject({ kind: "point", x: 14, y: 19 });
  });

  it("keeps module coordinate aliases on the existing numeric binding path", () => {
    const compiled = compileWithIds([
      "nui 1",
      "const x: number = 6",
      "module M(p: point) {",
      "  point Result = offset(from: p, dx: 1, dy: 2)",
      "}",
      "instance X = M(p: (x, 4))"
    ].join("\n"));
    expectValid(compiled);

    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.get(named(compiled, "Result").id)).toMatchObject({ x: 7, y: 6 });
  });

  it("resolves direct numeric properties from qualified immutable Module exports and caller aliases", () => {
    const sourceFor = ({
      moduleName,
      instanceName,
      padded,
      aliasFirst
    }: {
      moduleName: string;
      instanceName: string;
      padded: boolean;
      aliasFirst: boolean;
    }) => [
      "nui 1",
      `module ${moduleName}() {`,
      "  const Published: point = coordinate(x: 11, y: 23)",
      "  export { Published: Published }",
      "}",
      ...(padded ? ["", "// SAY-445 padding", "const Padding: number = 5", ""] : []),
      `instance ${instanceName} = ${moduleName}()`,
      ...(aliasFirst
        ? [
            `const Alias: point = ${instanceName}.Published`,
            `point Qualified = coordinate(x: ${instanceName}.Published#x, y: ${instanceName}.Published#y)`,
            "point Aliased = coordinate(x: Alias#x, y: Alias#y)"
          ]
        : [
            `point Qualified = coordinate(x: ${instanceName}.Published#x, y: ${instanceName}.Published#y)`,
            `const Alias: point = ${instanceName}.Published`,
            "point Aliased = coordinate(x: Alias#x, y: Alias#y)"
          ])
    ].join("\n");
    const variants = [
      { moduleName: "Provider", instanceName: "Source", padded: false, aliasFirst: false },
      { moduleName: "RenamedProvider", instanceName: "RenamedSource", padded: true, aliasFirst: true }
    ] as const;

    for (const [index, variant] of variants.entries()) {
      const compiled = compileWithIds(sourceFor(variant), `say445-module-${index}`, true);
      expectValid(compiled);
      const qualified = named(compiled, "Qualified");
      const qualifiedIndex = [...(compiled.statementMap?.elementIdByStatementIndex ?? [])]
        .find(([, elementId]) => elementId === qualified.id)?.[0] ?? -1;
      expect(qualifiedIndex).toBeGreaterThanOrEqual(0);
      for (const property of ["x", "y"] as const) {
        const matching = compiled.materializedNumericBindings?.filter(({ elementId, binding }) =>
          elementId === qualified.id && binding.parameterKey === property);
        expect(matching).toHaveLength(1);
        const binding = matching?.[0]?.binding;
        expect(binding, JSON.stringify({ qualifiedIndex, numericBindingKeys: [...(compiled.numericBindings?.keys() ?? [])] })).toBeDefined();
        expect(binding?.references).toEqual([]);
        expect(binding?.typedExpression).toMatchObject({
          kind: "geometryProperty",
          property,
          geometryValueOccurrence: { sourceStatementId: expect.any(String), instancePath: expect.any(Array) }
        });
        const expression = binding?.typedExpression;
        if (expression?.kind !== "geometryProperty" || !expression.geometryValueOccurrence) {
          throw new Error(`expected resolved qualified Module ${property} property`);
        }
        expect(expression.geometryValueOccurrence.instancePath.length).toBeGreaterThan(0);
        const occurrenceId = geometryValueOccurrenceKey(expression.geometryValueOccurrence);
        expect(compiled.typedDependencyGraph?.edges).toContainEqual(expect.objectContaining({
          kind: "geometry-property",
          from: expect.objectContaining({ kind: "element", id: qualified.id }),
          to: expect.objectContaining({ kind: "geometry-value", id: occurrenceId }),
          requiredness: "required"
        }));
        expect(compiled.geometryValueProgram?.some((entry) =>
          geometryValueOccurrenceKey(entry.occurrence) === occurrenceId
        )).toBe(true);
      }

      const result = evaluateCompiled(compiled);
      expect(result.errors).toEqual([]);
      expect(result.computedGeometry.get(qualified.id)).toMatchObject({ kind: "point", x: 11, y: 23 });
      expect(result.computedGeometry.get(named(compiled, "Aliased").id)).toMatchObject({ kind: "point", x: 11, y: 23 });
    }
  });

  it("lowers SAY-451 caller-qualified exported line length reads to canonical runtime targets", () => {
    const compiled = compileWithIds([
      "nui 1",
      "module M() {",
      "  line B = segment(start: (0, 0), end: (9, 12))",
      "  export { B: B }",
      "}",
      "instance I = M()",
      "point P = coordinate(x: I.B#length, y: 0)"
    ].join("\n"), "say451-qualified-length", true);
    expectValid(compiled);

    const caller = named(compiled, "P");
    const callerIndex = [...(compiled.statementMap?.elementIdByStatementIndex ?? [])]
      .find(([, elementId]) => elementId === caller.id)?.[0];
    if (callerIndex === undefined) throw new Error("missing SAY-451 caller statement index");
    const matching = compiled.materializedNumericBindings?.filter(({ elementId, binding }) =>
      elementId === caller.id && binding.parameterKey === "x");
    expect(matching).toHaveLength(1);
    const binding = matching?.[0]?.binding;
    const callerStatementId = compiled.statementMap?.statementIdByStatementIndex?.get(callerIndex);
    const callerSites = callerStatementId
      ? compiled.moduleSemanticAnalysis?.rootElementScalarExpressionsByStatementId.get(callerStatementId)
      : undefined;
    const candidateTarget = callerSites?.flatMap((site) => site.expression.geometryProperties)
      .find((property) => property.property === "length")?.target;
    const runtimeTarget = candidateTarget?.kind === "deferredModuleExportProperty"
      ? compiled.moduleGeometryRuntime?.resolvePropertyTarget(
          candidateTarget,
          [],
          new Map(compiled.document?.elements.map((element) => [element.id, element] as const) ?? [])
        )
      : undefined;
    expect(runtimeTarget).toMatchObject({ kind: "runtime", property: "length", elementId: expect.any(String) });
    if (runtimeTarget?.kind !== "runtime") throw new Error("expected a canonical Module runtime element target");
    expect(binding?.typedExpression).toMatchObject({
      kind: "geometryProperty",
      property: "length",
      elementId: runtimeTarget.elementId
    });
    expect(compiled.document?.elements.some((element) => element.id === runtimeTarget?.elementId)).toBe(true);
    expect(runtimeTarget?.elementId).not.toBe(compiled.moduleSemanticAnalysis?.instances.find((instance) => instance.name === "I")?.statementId);

    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.get(caller.id)).toMatchObject({ kind: "point", x: 15, y: 0 });
  });

  it("captures distinct pre-mutation Bezier snapshots for materialized Module occurrences", () => {
    const compiled = compileWithIds([
      "nui 1",
      "module M(origin: point) {",
      "  curve Curve = bezier(start: origin, end: (100, 0), startAngle: 0, startLength: 20, endAngle: 180, endLength: 30)",
      "}",
      "instance First = M(origin: (0, 0))",
      "instance Second = M(origin: (40, 20))"
    ].join("\n"));
    expectValid(compiled);
    if (!compiled.document || !compiled.statementMap) throw new Error("expected a compiled document");

    const result = evaluateCompiled(compiled);
    const elements = compiled.document.elements;
    const first = named(compiled, "First");
    const second = named(compiled, "Second");
    const firstCurve = elements.find((element) => element.name === "Curve" && element.parentGroupId === first.id);
    const secondCurve = elements.find((element) => element.name === "Curve" && element.parentGroupId === second.id);
    if (!firstCurve || !secondCurve) throw new Error("expected materialized Bezier occurrences");

    const firstSnapshot = result.preMutationGeometry?.get(firstCurve.id);
    const secondSnapshot = result.preMutationGeometry?.get(secondCurve.id);
    expect(firstCurve.id).not.toBe(secondCurve.id);
    expect(result.errors).toEqual([]);
    expect(firstSnapshot).toMatchObject({
      elementId: firstCurve.id,
      segments: [{ start: { x: 0, y: 0 }, control1: { x: 20, y: 0 } }]
    });
    expect(secondSnapshot).toMatchObject({
      elementId: secondCurve.id,
      segments: [{ start: { x: 40, y: 20 }, control1: { x: 60, y: 20 } }]
    });
    expect(firstSnapshot).not.toEqual(secondSnapshot);
    expect([...result.preMutationGeometry?.keys() ?? []]).toEqual([firstCurve.id, secondCurve.id]);

    const ownershipDocument = { ...compiled, statementMap: compiled.statementMap };
    expect(sourceOwnerForRuntimeElementId(ownershipDocument, firstCurve.id)).toMatchObject({
      kind: "moduleBody",
      sourceStatementId: "task7:2",
      sourceStatementIndex: 2
    });
    expect(sourceOwnerForRuntimeElementId(ownershipDocument, secondCurve.id)).toMatchObject({
      kind: "moduleBody",
      sourceStatementId: "task7:2",
      sourceStatementIndex: 2
    });
  });

  it("reports private, undefined, and geometry-kind export diagnostics", () => {
    const privateMember = compileWithIds([
      "nui 1",
      "module M() {",
      "  point Private = coordinate(x: 1, y: 2)",
      "}",
      "instance X = M()",
      "point Root = offset(from: X.Private, dx: 1, dy: 1)"
    ].join("\n"), "task7", true);
    expect(privateMember.document).toBeNull();
    expect(errorsOf(privateMember).some((diagnostic) => diagnostic.code === "module-private-member")).toBe(true);

    const undefinedMember = compileWithIds([
      "nui 1",
      "module M() {",
      "  point Public = coordinate(x: 1, y: 2)",
      "  export { Public: Public }",
      "}",
      "instance X = M()",
      "point Root = offset(from: X.Missing, dx: 1, dy: 1)"
    ].join("\n"), "task7", true);
    expect(errorsOf(undefinedMember).some((diagnostic) => diagnostic.code === "module-undefined-export")).toBe(true);

    const mismatch = compileWithIds([
      "nui 1",
      "module M() {",
      "  line Public = segment(start: (0, 0), end: (1, 0))",
      "  export { Public: Public }",
      "}",
      "instance X = M()",
      "point Root = offset(from: X.Public, dx: 1, dy: 1)"
    ].join("\n"), "task7", true);
    expect(errorsOf(mismatch).some((diagnostic) => diagnostic.code === "module-geometry-type-mismatch")).toBe(true);
  });

  it("allows module-local recipes without making geometry parameters mutable owners", () => {
    const uninstantiated = compileWithIds([
      "nui 1",
      "module DefinitionOnly(path: line) {",
      "  reverse path ()",
      "}"
    ].join("\n"), "task7", true);
    expect(errorsOf(uninstantiated).some((diagnostic) => diagnostic.code === "module-geometry-parameter-mutation")).toBe(true);

    for (const mutation of [
      "edge [path#start, path#end] ()",
      "extend path#start (to: input)",
      "move path (from: input, to: input)",
      "mirrorMove path (axis1: input, axis2: input)",
      "reverse path ()"
    ]) {
      const compiled = compileWithIds([
        "nui 1",
        "point Input = coordinate(x: 0, y: 0)",
        "module M(path: line, input: point) {",
        `  ${mutation}`,
        "}",
        "line Base = segment(start: (0, 0), end: (10, 0))",
        "instance X = M(path: Base, input: Input)"
      ].join("\n"), "task7", true);
      expect(errorsOf(compiled).some((diagnostic) => diagnostic.code === "module-geometry-parameter-mutation")).toBe(true);
    }

    const allowed = compileWithIds([
      "nui 1",
      "module M(path: line) {",
      "  transformCopy Copies_Copy(startPoint: path#start, endPoint: path#end, scale: 1, angleDeg: 0, mirrorX: false, parts: [Copy: path])",
      "}",
      "line Base = segment(start: (0, 0), end: (10, 0))",
      "instance X = M(path: Base)"
    ].join("\n"), "task7", true);
    expect(errorsOf(allowed)).toEqual([]);
  });
});
