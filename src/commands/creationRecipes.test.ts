import { describe, expect, it } from "vitest";
import { elementTypesWithoutOwnDrawableGeometry } from "@nuinuicad/nui-language";
import { createCadElement } from "@nuinuicad/nui-language";
import { referenceAnchor } from "../model/pointAnchors";
import { getParameterDefinitions } from "@nuinuicad/nui-language";
import { compileDslToElements } from "@nuinuicad/nui-language";
import { normalizeForComparison } from "@nuinuicad/nui-language";
import { parseDsl } from "@nuinuicad/nui-language";
import { documentDslRefs, serializeElementsToDsl } from "@nuinuicad/nui-language";
import { serializeElementStatementLogical } from "@nuinuicad/nui-language";
import { elementTypeLabels, type CadElementType } from "../types/geometry";
import { creationCommandDefinitions } from "./creationCommandDefinitions";
import {
  blankCreationRecipeStepKeys,
  creationRecipeExcludedTypes,
  creationRecipeForType,
  creationRecipes,
  emitCreationRecipe,
  fallbackCreationRecipe,
  materializeCreationRecipeDraft,
  type CreationArgs,
  type CreationRecipe
} from "./creationRecipes";
import {
  creationRecipeForLegacyCommand,
  legacyCreationCatalogExclusions,
  legacyCreationCommandRecipeMap
} from "./legacyCreationRecipes";

const sourceElements = () => {
  const result = compileDslToElements(
    [
      "point A = coordinate(x: 0, y: 0, id: point-a)",
      "point B = coordinate(x: 100, y: 0, id: point-b)",
      "line AB = segment(start: A, end: B, id: line-ab)"
    ].join("\n"),
    { elements: [] }
  );
  expect(result.diagnostics).toEqual([]);
  return result.elements;
};

const contextFor = () => {
  const elements = sourceElements();
  return {
    elements,
    referenceElements: elements,
    createId: () => "recipe-created-id"
  };
};

const argsFor = (recipe: CreationRecipe, includeName = true): CreationArgs => {
  // A bare mutation-statement recipe (see elementTypesWithoutOwnDrawableGeometry)
  // has no name step to fill in, so there is no "named" variant to simulate -
  // this mirrors the real command-line session, which only ever populates
  // `name` by prompting a recipe's own nameStep.
  const hasNameStep = recipe.steps.some((step) => step.kind === "name");
  const args: CreationArgs = includeName && hasNameStep ? { name: `作成${recipe.type}` } : {};
  for (const step of recipe.steps) {
    if (step.kind === "point") args[step.key] = referenceAnchor("point-a");
    if (step.kind === "endpoint") args[step.key] = { lineId: "line-ab", endpointKey: "start" };
    if (step.kind === "line") args[step.key] = "line-ab";
    if (step.kind === "lineList") args[step.key] = ["line-ab"];
    if (step.kind === "pointList") args[step.key] = [referenceAnchor("point-a")];
    if (step.kind === "number") args[step.key] = 12;
  }
  return args;
};

const emittedFor = (recipe: CreationRecipe, includeName = true) => {
  const context = contextFor();
  return { context, element: emitCreationRecipe(recipe, argsFor(recipe, includeName), context) };
};

const stepKindForParameterKind = {
  reference: "point",
  lineEndpointReference: "endpoint",
  lineReference: "line",
  lineReferenceList: "lineList",
  pointReferenceList: "pointList",
  number: "number"
} as const;

const legacyCommandRecipes = () =>
  Object.entries(legacyCreationCommandRecipeMap).map(([commandId, entry]) => {
    const recipe = creationRecipeForLegacyCommand(commandId);
    if (!recipe) throw new Error(`旧作成commandにレシピがありません: ${commandId}`);
    if (recipe.type !== entry.type) throw new Error(`旧作成commandの型が不一致です: ${commandId}`);
    return recipe;
  });

// These explicit type/DSL pairs are independent of the retired launcher registry.
const creationRecipeDslGoldens = {
    freePoint: "point 作成freePoint = coordinate(x: 12, y: 12)",
    text: "text 作成text = label(text: \"テキスト\", anchor: A, size: 12)",
    offsetPoint: "point 作成offsetPoint = offset(from: A, dx: 12, dy: 12)",
    polarOffsetPoint: "point 作成polarOffsetPoint = polar(from: A, angle: 12, distance: 12)",
    divisionPoint: "point 作成divisionPoint = between(start: A, end: A, ratio: 12)",
    lineDivisionPoint: "point 作成lineDivisionPoint = onLine(from: AB.start, ratio: 12)",
    intersectionPoint: "point 作成intersectionPoint = intersection(line1: AB, line2: AB, index: 12, extensions: true)",
    lineTangentOffsetPoint: "point 作成lineTangentOffsetPoint = tangentOffset(line: AB, base: A, angle: 12, distance: 12)",
    bezierBulgePoint: "point 作成bezierBulgePoint = bezierBulgePoint(source: AB, segmentIndex: 12)",
    bezierExtremePoint: "point 作成bezierExtremePoint = bezierExtremePoint(source: AB, segmentIndex: 12, direction: 12)",
    line: "line 作成line = segment(start: A, end: A)",
    polyline: "line 作成polyline = polyline(points: [A], closed: false)",
    joinedPath: "line 作成joinedPath = join(paths: [AB], closed: false)",
    angleLengthLine: "line 作成angleLengthLine = polar(start: A, angle: 12, length: 12)",
    commonTangentLine: "line 作成commonTangentLine = commonTangent(first: AB, second: AB, kind: @external, side: @left)",
    arcLine: "arc 作成arcLine = arc(center: A, radius: 12, start: 12, end: 12, direction: @counterclockwise)",
    threePointArcLine: "arc 作成threePointArcLine = through(point1: A, point2: A, point3: A, start: 12, end: 12)",
    cornerRadiusArcLine: "arc 作成cornerRadiusArcLine = corner(end1: AB.start, end2: AB.start, radius: 12, index: 12)",
    edge: "edge [AB.start, AB.start](index: 12)",
    extendTrim: "extend AB.start(to: A)",
    bezierCurve: "curve 作成bezierCurve = bezier(start: A, end: A, startAngle: 12, startLength: 12, endAngle: 12, endLength: 12)",
    offsetLine: "line 作成offsetLine = offset(sources: [AB], distance: 12, side: @right, closed: false, suppressTrimWarnings: false)",
    copyLine: "transformCopy 作成copyLine(startPoint: A, endPoint: A, scale: 12, angleDeg: 12, mirrorX: false, parts: [part: AB])",
    symmetricCopyLine: "line 作成symmetricCopyLine = mirrorCopy(axis1: A, axis2: A, baseLines: [AB])",
    move: "move [AB](from: A, to: A, scale: 12, angleDeg: 12, mirrorX: false)",
    symmetricMove: "mirrorMove [AB](axis1: A, axis2: A)",
    splitLine: "line 作成splitLine = split(source: AB, at: A)",
    materializedPoint: "point 作成materializedPoint = from(source: A)",
    materializedLine: "line 作成materializedLine = from(source: AB)",
    materializedPath: "path 作成materializedPath = from(source: AB)"
  } satisfies Partial<Record<CadElementType, string>>;
const catalogRecipeTypes = Object.keys(creationRecipeDslGoldens) as Array<keyof typeof creationRecipeDslGoldens>;

const independentCreationRecipes = () => catalogRecipeTypes.map((type) => {
  const recipe = creationRecipeForType(type);
  if (!recipe) throw new Error(`Missing shared recipe for ${type}`);
  return recipe;
});

const nonElementCreationCommandIds = new Set([
  "addBezierIntermediatePoint",
  "deleteBezierIntermediatePoint"
]);

describe("creationRecipes", () => {
  it("registers every specialized recipe used by shared creation", () => {
    expect(creationRecipes.map((recipe) => recipe.type)).toEqual([
      "freePoint",
      "line",
      "polyline",
      "arcLine",
      "bezierCurve",
      "offsetLine",
      "joinedPath",
      "divisionPoint",
      "lineDivisionPoint",
      "angleLengthLine",
      "copyLine",
      "symmetricCopyLine",
      "move",
      "symmetricMove"
    ]);
  });

  it("keeps every shared catalog recipe step aligned with its parameter definition", () => {
    for (const recipe of independentCreationRecipes()) {
      const { element } = emittedFor(recipe);
      const definitions = getParameterDefinitions(element);
      const nameSteps = recipe.steps.filter((step) => step.kind === "name");
      // A bare mutation-statement type (edge/extendTrim/move/symmetricMove/
      // pathReverse) has no DSL name slot at all, so its recipe omits the
      // name step entirely rather than offering one that would be silently
      // discarded - see creationRecipes.ts's fallbackCreationRecipe.
      if (elementTypesWithoutOwnDrawableGeometry.has(recipe.type)) {
        expect(nameSteps, `${recipe.type} must have no name step`).toEqual([]);
      } else {
        expect(nameSteps, `${recipe.type} must have one name step`).toEqual([{ kind: "name", autoSuggest: true }]);
        expect(recipe.steps[0]?.kind, `${recipe.type} name step must be first`).toBe("name");
      }

      for (const step of recipe.steps) {
        if (step.kind === "name") continue;
        const definition = definitions.find((item) => item.key === step.key);
        expect(definition, `${recipe.type}.${step.key} is missing from parameterDefinitions`).toBeDefined();
        expect(step.kind, `${recipe.type}.${step.key} has the wrong step kind`).toBe(
          stepKindForParameterKind[definition!.kind as keyof typeof stepKindForParameterKind]
        );
        expect(step.prompt.trim(), `${recipe.type}.${step.key} must have a prompt`).not.toBe("");
      }
    }
  });

  it("covers every step kind through the shared catalog recipes", () => {
    const kinds = new Set(independentCreationRecipes().flatMap((recipe) => recipe.steps.map((step) => step.kind)));
    expect(kinds).toEqual(new Set(["point", "endpoint", "line", "lineList", "pointList", "number", "name"]));
  });

  it("serializes every shared catalog recipe to the golden DSL statement", () => {
    const statements = Object.fromEntries(independentCreationRecipes().map((recipe) => {
      const { context, element } = emittedFor(recipe);
      return [recipe.type, serializeElementStatementLogical(element, documentDslRefs([...context.elements, element]))];
    }));

    expect(statements).toEqual(creationRecipeDslGoldens);
  });

  it("round-trips named and unnamed shared creation recipes through the parser and compiler", () => {
    // Declarative transformation clauses are no longer drawable elements, so
    // the legacy CadElement creation flow is intentionally outside this
    // parser/compiler round-trip.  Its semantic coverage lives in
    // transformationRecipes.test.ts.
    const transformationTypes = new Set<CadElementType>(["edge", "extendTrim", "move", "symmetricMove", "pathReverse"]);
    // Materialized drawables keep their live source in the compiler-owned
    // geometry-input sidecar rather than in the persisted element shape.
    const compilerOwnedSourceTypes = new Set<CadElementType>([
      "materializedPoint",
      "materializedLine",
      "materializedPath"
    ]);
    for (const recipe of independentCreationRecipes()) {
      if (transformationTypes.has(recipe.type) || compilerOwnedSourceTypes.has(recipe.type)) continue;
      for (const includeName of [true, false]) {
        const { context, element } = emittedFor(recipe, includeName);
        const source = [
          serializeElementsToDsl(context.elements),
          serializeElementStatementLogical(element, documentDslRefs([...context.elements, element]))
        ].join("\n");
        const parsed = parseDsl(source);
        if (element.type === "copyLine" && !includeName) {
          expect(parsed.diagnostics).toContainEqual(expect.objectContaining({ code: "extract-missing-name" }));
          continue;
        }
        expect(parsed.diagnostics).toEqual([]);
        const compiled = compileDslToElements(source, { elements: [] });
        expect(compiled.diagnostics, `${recipe.type} named=${includeName}`).toEqual([]);
        const reloaded = compiled.elements.at(-1);
        expect(reloaded).toBeDefined();
        if (element.type === "copyLine") {
          const head = parseDsl(source).statements.find(statement => statement.kind === "extract");
          expect(head).toMatchObject({ name: element.name, declaration: "transformCopy", parts: [{ name: "part", kind: "source", source: "AB" }] });
          expect(reloaded).toMatchObject({ name: "part", type: "materializedPath" });
          continue;
        }
        expect(normalizeForComparison([...context.elements, reloaded!])).toEqual(
          normalizeForComparison([...context.elements, element])
        );
      }
    }
  });

  it("keeps omitted names unnamed and clears only factory-provided reference defaults", () => {
    const context = contextFor();
    const line = emitCreationRecipe(creationRecipeForType("line")!, {}, context);
    const offset = emitCreationRecipe(creationRecipeForType("offsetLine")!, {}, context);
    const endpoint = emitCreationRecipe(creationRecipeForType("lineDivisionPoint")!, {}, context);
    const angleLength = emitCreationRecipe(creationRecipeForType("angleLengthLine")!, {}, context);

    expect(line).toMatchObject({
      id: "recipe-created-id",
      name: "",
      startPoint: referenceAnchor(""),
      endPoint: referenceAnchor("")
    });
    expect(offset).toMatchObject({ name: "", baseLineIds: [] });
    expect(endpoint).toMatchObject({ name: "", endpoint: { lineId: "", endpointKey: "start" } });
    expect(angleLength).toMatchObject({ name: "", startPoint: referenceAnchor("") });
  });

  it("keeps angleLengthLine to one start-point prompt and leaves incomplete empty-document previews to Phase 4f", () => {
    const recipe = creationRecipeForType("angleLengthLine")!;
    expect(recipe.steps.map((step) => step.kind === "name" ? "name" : step.key)).toEqual([
      "name",
      "startPoint",
      "angleDeg",
      "length"
    ]);

    const element = emitCreationRecipe(recipe, {}, {
      elements: [],
      referenceElements: [],
      createId: () => "angle-length-empty"
    });
    expect(element).toMatchObject({ startPoint: { mode: "coordinate", x: 0, y: 0 } });
  });

  it("#2212 emits and recompiles an unnamed 45 degree, 120 mm line with its original point reference", () => {
    const context = contextFor();
    const recipe = creationRecipeForType("angleLengthLine")!;
    const element = emitCreationRecipe(recipe, {
      startPoint: referenceAnchor("point-a"), angleDeg: 45, length: 120
    }, context);
    const statement = serializeElementStatementLogical(element, documentDslRefs([...context.elements, element]));
    expect(statement).toBe("line = polar(start: A, angle: 45, length: 120)");
    const source = [
      "nui 1", "point A = coordinate(x: 0, y: 0, id: point-a)", statement
    ].join("\n");
    expect(parseDsl(source).diagnostics).toEqual([]);
    const compiled = compileDslToElements(source, { elements: [] });
    expect(compiled.diagnostics).toEqual([]);
    expect(compiled.elements.at(-1)).toMatchObject({
      type: "angleLengthLine", name: "", startPoint: referenceAnchor("point-a"), angleDeg: 45, length: 120
    });
  });

  it("maps every element-creation command to a resolvable recipe without manual cutover mapping", () => {
    const commandIds = Object.keys(creationCommandDefinitions)
      .filter((commandId) => !nonElementCreationCommandIds.has(commandId));
    expect(Object.keys(legacyCreationCommandRecipeMap)).toEqual(commandIds);
    expect(legacyCommandRecipes().map(recipe => recipe.type)).toEqual(catalogRecipeTypes);

    for (const [commandId, entry] of Object.entries(legacyCreationCommandRecipeMap)) {
      const recipe = creationRecipeForLegacyCommand(commandId);
      expect(recipe, commandId).not.toBeNull();
      expect(recipe!.type, commandId).toBe(entry.type);
      expect(entry.recipeKind, commandId).toBe(
        creationRecipes.some((specialized) => specialized.type === entry.type) ? "specialized" : "fallback"
      );
      if (entry.recipeKind === "fallback") {
        expect(recipe, commandId).toEqual(fallbackCreationRecipe(entry.type));
      }
    }
    expect(creationRecipeForLegacyCommand("addGroup")).toBeNull();
    expect(creationRecipeForLegacyCommand("addConditionalGroup")).toBeNull();
    expect(creationRecipeForLegacyCommand("addForGroup")).toBeNull();
  });

  it("maps all materialization declarations into the Create Geometry catalog", () => {
    expect(Object.fromEntries([
      "addMaterializedPoint",
      "addMaterializedLine",
      "addMaterializedPath"
    ].map((commandId) => [commandId, legacyCreationCommandRecipeMap[commandId as keyof typeof legacyCreationCommandRecipeMap]]))).toEqual({
      addMaterializedPoint: { type: "materializedPoint", recipeKind: "fallback" },
      addMaterializedLine: { type: "materializedLine", recipeKind: "fallback" },
      addMaterializedPath: { type: "materializedPath", recipeKind: "fallback" }
    });
    expect(legacyCreationCatalogExclusions.map(({ type }) => type)).toEqual(["pathReverse"]);
  });

  it("classifies every current element type exactly once for the creation catalog", () => {
    const allElementTypes = new Set(Object.keys(elementTypeLabels) as CadElementType[]);
    const mappedRecipeTypes = new Set<CadElementType>(catalogRecipeTypes);
    expect(catalogRecipeTypes).toHaveLength(30);
    const recipeExcludedTypes = new Set<CadElementType>(["image", "group", "conditionalGroup", "forGroup", "moduleInstance"]);
    expect(new Set(creationRecipeExcludedTypes)).toEqual(recipeExcludedTypes);
    const explicitCatalogExclusionTypes = new Set<CadElementType>(["pathReverse"]);
    const classifications: ReadonlyArray<readonly [string, ReadonlySet<CadElementType>]> = [
      ["mapped recipe", mappedRecipeTypes],
      ["recipe-excluded", recipeExcludedTypes],
      ["explicit catalog exclusion", explicitCatalogExclusionTypes]
    ];

    for (let leftIndex = 0; leftIndex < classifications.length; leftIndex += 1) {
      for (let rightIndex = leftIndex + 1; rightIndex < classifications.length; rightIndex += 1) {
        const [leftName, leftTypes] = classifications[leftIndex]!;
        const [rightName, rightTypes] = classifications[rightIndex]!;
        expect(
          [...leftTypes].filter((type) => rightTypes.has(type)),
          `${leftName} and ${rightName} must not overlap`
        ).toEqual([]);
      }
    }

    const classifiedTypes = new Set(
      classifications.flatMap(([, types]) => [...types])
    );
    expect([...classifiedTypes].sort(), "every labeled CadElementType must be classified").toEqual(
      [...allElementTypes].sort()
    );

    expect(creationRecipeForType("pathReverse")).toMatchObject({ type: "pathReverse" });
  });

  it("tracks blank recipe steps without inventing a value for them", () => {
    const recipe = creationRecipeForType("line")!;
    expect(blankCreationRecipeStepKeys(recipe, {})).toEqual(new Set(["startPoint", "endPoint"]));
    expect(blankCreationRecipeStepKeys(recipe, { startPoint: referenceAnchor("point-a") }))
      .toEqual(new Set(["endPoint"]));
    // name is never tracked as a "blank" recipe step: an omitted name is
    // already handled by the existing name ?? "" convention.
    expect(blankCreationRecipeStepKeys(recipe, { startPoint: referenceAnchor("point-a"), name: "" }))
      .toEqual(new Set(["endPoint"]));
  });

  it("materializes a draft that mixes a filled step, a blank step, and an omitted name", () => {
    const context = contextFor();
    const recipe = creationRecipeForType("line")!;
    const draft = materializeCreationRecipeDraft(recipe, { startPoint: referenceAnchor("point-a") }, context);

    expect(draft.blankParameterKeys).toEqual(new Set(["endPoint"]));
    expect(draft.element).toMatchObject({ name: "", startPoint: referenceAnchor("point-a") });
  });

  it("generates fallbacks for every eligible element type without asking choice, boolean, or text values", () => {
    const excluded = new Set<CadElementType>(creationRecipeExcludedTypes);
    for (const type of Object.keys(elementTypeLabels) as CadElementType[]) {
      const recipe = fallbackCreationRecipe(type);
      const defaultElement = createCadElement(type, [], { createId: () => `${type}-fallback-definition` });
      const definitions = getParameterDefinitions(defaultElement);
      if (type === "text") {
        expect(definitions).toEqual(expect.arrayContaining([expect.objectContaining({ key: "angleDeg", kind: "number" })]));
      }
      const expected = type === "text"
        ? [["anchor", "point"], ["fontSize", "number"]]
        : definitions
          .filter((definition) => definition.kind in stepKindForParameterKind)
          .map((definition) => [definition.key, stepKindForParameterKind[definition.kind as keyof typeof stepKindForParameterKind]]);
      const actual = recipe.steps
        .filter((step) => step.kind !== "name")
        .map((step) => [step.key, step.kind]);

      expect(actual, type).toEqual(expected);
      if (elementTypesWithoutOwnDrawableGeometry.has(type)) {
        expect(recipe.steps.some((step) => step.kind === "name"), `${type} must remain unnamed`).toBe(false);
      } else {
        expect(recipe.steps[0]?.kind, `${type} fallback name step must be first`).toBe("name");
      }
      expect(creationRecipeForType(type) === null, type).toBe(excluded.has(type));
    }
  });
});
