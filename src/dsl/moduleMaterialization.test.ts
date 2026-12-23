import type { LastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";
import { describe, expect, inject, it } from "vitest";
import { reconcileStatements } from "@nuinuicad/nui-language/document";
import { evaluateElements } from "../geometry/evaluate";
import { evaluationPayloadToResult } from "../geometry/evaluationPayload";
import { evaluateWithRustOptions } from "../../test/evaluationParitySupport";
import { compileDslDocument } from "@nuinuicad/nui-language";
import { parseDslSnapshot } from "@nuinuicad/nui-language";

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

const parseDsl = (normalizedSource: string) => parseDslSnapshot({ normalizedSource, sourceRevision: 0 }, true);

const stableIdsFor = (source: string, prefix = "statement") =>
  new Map(parseDsl(source).statements.map((_, index) => [index, `${prefix}:${index}`] as const));

const compileWithStableIds = (source: string, prefix = "statement") =>
  compileDslDocument(source, { assignedStatementIds: stableIdsFor(source, prefix), stagedRootScalarReferenceRoles: true });

const runtimeNames = (source: string) => {
  const compiled = compileWithStableIds(source);
  expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
  expect(compiled.document).not.toBeNull();
  return compiled;
};

const evaluateCompiled = (compiled: ReturnType<typeof runtimeNames>) =>
  evaluateElements(compiled.document!.elements, buildEvaluationOptions({ compiledDocument: compiled as LastGoodDslDocument, evaluationLimitIndex: undefined }));

describe("module materialization", () => {
  it("mutates only the exact public geometry instance and named generated part", () => {
    const source = `nui 1
module Shape() {
  line Edge = segment(start: (1, 2), end: (8, 2))
  line Private = segment(start: (2, 5), end: (9, 5))
  export { Edge: Edge }
}
instance First = Shape()
instance Second = Shape()
line Original = segment(start: (0, 0), end: (16, 0))
extract Pieces(source: Original, parts: [Whole: start..end])
reverse Second.Edge()
move Pieces.Whole(from: (0, 0), to: (0, 5))
extend Second.Edge#end(to: (-4, 2))`;
    const compiled = runtimeNames(source);
    const elements = compiled.document!.elements;
    const firstId = elements.find((element) => element.name === "First")!.id;
    const secondId = elements.find((element) => element.name === "Second")!.id;
    const first = elements.find((element) => element.name === "Edge" && element.parentGroupId === firstId)!;
    const second = elements.find((element) => element.name === "Edge" && element.parentGroupId === secondId)!;
    const whole = elements.find((element) => element.name === "Whole")!;
    const original = elements.find((element) => element.name === "Original")!;
    expect(compiled.runtimeTransformationRecipes?.map((recipe) => recipe.targets.map(({ ownerId, canonical }) => [ownerId, canonical])))
      .toEqual([[[second.id, "Second.Edge"]], [[whole.id, "Pieces.Whole"]], [[second.id, "Second.Edge#end"]]]);
    expect(compiled.runtimeTransformationRecipes?.at(-1)?.targets[0]?.endpointKey).toBe("end");
    const rust = evaluationPayloadToResult(evaluateWithProvidedRust(elements,
      buildEvaluationOptions({ compiledDocument: compiled as LastGoodDslDocument, evaluationLimitIndex: undefined })));
    for (const result of [evaluateCompiled(compiled), rust]) {
      expect(result.errors).toEqual([]);
      for (const [element, kind, start, end] of [
        [first, "line", { x: 1, y: 2 }, { x: 8, y: 2 }],
        [second, "line", { x: 8, y: 2 }, { x: -4, y: 2 }],
        [original, "line", { x: 0, y: 0 }, { x: 16, y: 0 }],
        [whole, "joinedPath", { x: 0, y: 5 }, { x: 16, y: 5 }]
      ] as const) {
        expect(result.computedGeometry.get(element.id)).toMatchObject({ kind, start, end });
      }
    }
    for (const invalid of ["Second.Private", "Second.Missing", "Pieces.Missing", "Original.Whole"]) {
      const rejected = compileWithStableIds(source.replaceAll("Second.Edge", invalid));
      expect(rejected.diagnostics).toEqual(expect.arrayContaining([
        expect.objectContaining({ severity: "error", code: "unresolved-transformation-target", presentation: expect.objectContaining({
          parameters: { target: invalid }
        }) })
      ]));
    }
  });

  it("keeps a module definition inert without an instance", () => {
    const compiled = runtimeNames([
      "nui 1",
      "module M() {",
      "  point P = coordinate(x: 10, y: 20)",
      "}"
    ].join("\n"));

    expect(compiled.document!.elements).toEqual([]);
    expect(compiled.moduleMaterialization?.executionStatements).toEqual([]);
  });

  it("warns when a materialized source block child supplies parent and keeps block ownership", () => {
    const compiled = runtimeNames([
      "nui 1",
      "module M() {",
      "  if (true) {",
      "    point P = coordinate(x: 10, y: 20, parent: IgnoredParent)",
      "  }",
      "}",
      "instance A = M()"
    ].join("\n"));
    const instance = compiled.document!.elements.find((element) => element.name === "A")!;
    const conditional = compiled.document!.elements.find((element) => element.type === "conditionalGroup" && element.parentGroupId === instance.id)!;
    const child = compiled.document!.elements.find((element) => element.name === "P")!;
    const diagnostic = compiled.diagnostics.find((item) => item.code === "ignored-parent-in-block");

    expect(diagnostic).toMatchObject({
      severity: "warning",
      code: "ignored-parent-in-block",
      presentation: { key: "diagnostic.ignored-parent-in-block" },
      message: "ブロック内の parent= 属性は無視されます。"
    });
    expect(conditional.parentGroupId).toBe(instance.id);
    expect(child).toMatchObject({ parentGroupId: conditional.id, conditionalBranch: "then" });
    expect(child.parentGroupId).not.toBe("IgnoredParent");
  });

  it("emits a container and body in source execution order with private name resolution", () => {
    const compiled = runtimeNames([
      "nui 1",
      "module M() {",
      "  point P = coordinate(x: 10, y: 20)",
      "  point Q = offset(from: P, dx: 1, dy: 2)",
      "}",
      "point Before = coordinate(x: 0, y: 0)",
      "instance A = M()",
      "point After = coordinate(x: 30, y: 40)"
    ].join("\n"));

    const elements = compiled.document!.elements;
    expect(elements.map((element) => element.name)).toEqual(["Before", "A", "P", "Q", "After"]);
    const container = elements[1];
    expect(container.type).toBe("moduleInstance");
    expect(elements[2].parentGroupId).toBe(container.id);
    expect(elements[3].parentGroupId).toBe(container.id);
    expect(elements[3]).toMatchObject({
      type: "offsetPoint",
      fromPoint: { mode: "reference", pointId: elements[2].id }
    });
  });

  it("derives non-colliding IDs and origin mappings for repeated and nested instances", () => {
    const source = [
      "nui 1",
      "module Inner() {",
      "  point P = coordinate(x: 1, y: 2)",
      "}",
      "module Outer() {",
      "  instance Nested = Inner()",
      "  point Q = coordinate(x: 3, y: 4)",
      "}",
      "instance First = Outer()",
      "instance Second = Outer()"
    ].join("\n");
    const compiled = runtimeNames(source);
    const elements = compiled.document!.elements;
    const first = elements.find((element) => element.name === "First")!;
    const second = elements.find((element) => element.name === "Second")!;
    const firstNested = elements.find((element) => element.name === "Nested" && element.parentGroupId === first.id)!;
    const secondNested = elements.find((element) => element.name === "Nested" && element.parentGroupId === second.id)!;

    expect(new Set(elements.map((element) => element.id)).size).toBe(elements.length);
    expect(first.id).not.toBe(second.id);
    expect(firstNested.id).not.toBe(secondNested.id);
    expect(firstNested.parentGroupId).toBe(first.id);
    expect(compiled.moduleMaterialization?.originByRuntimeElementId.get(first.id)).toMatchObject({
      kind: "moduleInstance",
      sourceStatementIndex: 8
    });
    const firstBody = elements.find((element) => element.name === "Q" && element.parentGroupId === first.id)!;
    expect(compiled.moduleMaterialization?.originByRuntimeElementId.get(firstBody.id)).toMatchObject({
      kind: "moduleBody",
      sourceStatementIndex: 6
    });
    const materialization = compiled.moduleMaterialization!;
    for (const element of elements) {
      expect(
        compiled.statementMap!.byElementId.has(element.id) ||
          materialization.sourceExecutionPositionByRuntimeElementId.has(element.id)
      ).toBe(true);
    }
    expect(materialization.sourceExecutionPositionByRuntimeElementId.get(firstNested.id)).toBe(8);
    expect(materialization.sourceExecutionPositionByRuntimeElementId.get(firstBody.id)).toBe(8);
    expect(materialization.sourceExecutionPositionByRuntimeElementId.get(secondNested.id)).toBe(9);
  });

  it("preserves a materialized subtree when reconciliation carries statement identities", () => {
    const beforeSource = [
      "nui 1",
      "module M() {",
      "  point P = coordinate(x: 10, y: 20)",
      "}",
      "instance A = M()"
    ].join("\n");
    const afterSource = beforeSource.replace("x: 10", "x: 11");
    const beforeParsed = parseDsl(beforeSource);
    const before = compileDslDocument(beforeSource, {
      preparsed: beforeParsed,
      assignedStatementIds: stableIdsFor(beforeSource, "reconciled")
    });
    const afterParsed = parseDsl(afterSource);
    const reconciled = reconcileStatements({
      oldStatements: before.statements,
      oldLines: before.sourceLines,
      oldElementIds: before.statementMap!.elementIdByStatementIndex,
      oldStatementIds: before.statementMap!.statementIdByStatementIndex,
      newStatements: afterParsed.statements,
      newLines: afterSource.split("\n")
    });
    const after = compileDslDocument(afterSource, {
      preparsed: afterParsed,
      assignedStatementIds: reconciled.assignedIds
    });

    expect(after.document!.elements.map((element) => element.id)).toEqual(
      before.document!.elements.map((element) => element.id)
    );
  });

  it("materializes module calls regardless of unrelated declaration position", () => {
    const callBefore = runtimeNames([
      "nui 1",
      "module M() {",
      "  point P = coordinate(x: 1, y: 2)",
      "}",
      "instance A = M()",
      "point After = coordinate(x: 3, y: 4)"
    ].join("\n"));
    expect(callBefore.document!.evaluationLimitIndex).toBeUndefined();
    expect(callBefore.document!.elements.map((element) => element.name)).toEqual(["A", "P", "After"]);

    const callAfter = runtimeNames([
      "nui 1",
      "module M() {",
      "  point P = coordinate(x: 1, y: 2)",
      "}",
      "instance A = M()",
      "point After = coordinate(x: 3, y: 4)"
    ].join("\n"));
    expect(callAfter.document!.evaluationLimitIndex).toBeUndefined();
    expect(callAfter.document!.elements.map((element) => element.name)).toEqual(["A", "P", "After"]);
  });

  it("maps outer and inner source containers to runtime parents without changing group semantics", () => {
    const compiled = runtimeNames([
      "nui 1",
      "module M() {",
      "  namespace Inner {",
      "    point P = coordinate(x: 1, y: 2)",
      "  }",
      "}",
      "namespace Outer {",
      "  instance A = M()",
      "}"
    ].join("\n"));
    const elements = compiled.document!.elements;
    const outer = elements.find((element) => element.name === "Outer")!;
    const instance = elements.find((element) => element.name === "A")!;
    const inner = elements.find((element) => element.name === "Inner")!;
    const point = elements.find((element) => element.name === "P")!;

    expect(instance.parentGroupId).toBe(outer.id);
    expect(inner.parentGroupId).toBe(instance.id);
    expect(point.parentGroupId).toBe(inner.id);
    expect(outer.type).toBe("group");
    expect(instance.type).toBe("moduleInstance");
  });

  it("inherits hidden and disabled module instance activity through the generic container path", () => {
    const compiled = runtimeNames([
      "nui 1",
      "module M(state: boolean = true) {",
      "  point P = coordinate(x: 1, y: 2)",
      "}",
      "instance Hidden(visible: false) = M()",
      "instance Disabled(enabled: false) = M()"
    ].join("\n"));
    const elements = compiled.document!.elements;
    const hidden = elements.find((element) => element.name === "Hidden")!;
    const hiddenPoint = elements.find((element) => element.name === "P" && element.parentGroupId === hidden.id)!;
    const disabled = elements.find((element) => element.name === "Disabled")!;
    const disabledPoint = elements.find((element) => element.name === "P" && element.parentGroupId === disabled.id)!;
    expect(hidden.visible).toBe(false);
    expect(disabled.enabled).toBe(false);
    const result = evaluateCompiled(compiled);
    expect(result.computedGeometry.has(hiddenPoint.id)).toBe(true);
    expect(result.effectiveVisibleElementIds).not.toContain(hiddenPoint.id);
    expect(result.effectiveEnabledElementIds).toContain(hiddenPoint.id);
    expect(result.computedGeometry.has(disabledPoint.id)).toBe(false);
    expect(result.effectiveEnabledElementIds).not.toContain(disabledPoint.id);
  });

  it("captures a dependency-reordered Module Base after terminal descendants", () => {
    const compiled = runtimeNames([
      "nui 1",
      "module M() {",
      "  line Later = segment(start: First#start, end: (20, 0))",
      "  line First = segment(start: (0, 0), end: (10, 0))",
      "  line Disabled = segment(start: (0, 0), end: (5, 0), enabled: false)",
      "}",
      "instance A = M()"
    ].join("\n"));
    const result = evaluateCompiled(compiled);
    const instance = compiled.document!.elements.find((element) => element.name === "A")!;
    const snapshot = result.instanceBaseGeometry?.get(instance.id);
    expect(result.errors).toEqual([]);
    expect(snapshot).toHaveLength(2);
    expect(snapshot?.map((geometry) => geometry.name).sort()).toEqual(["First", "Later"]);
    expect(snapshot?.find((geometry) => geometry.name === "Later")).toMatchObject({
      kind: "line",
      start: { x: 0, y: 0 },
      end: { x: 20, y: 0 }
    });
  });

  it("withholds Module Base when an evaluated descendant fails", () => {
    const compiled = runtimeNames([
      "nui 1",
      "module M() {",
      "  if (false) {",
      "    line Inactive = segment(start: (0, 0), end: (1, 0))",
      "  }",
      "  arc Error = arc(center: (0, 0), radius: 0, start: 0, end: 90)",
      "  line Disabled = segment(start: (0, 0), end: (5, 0), enabled: false)",
      "  line Good = segment(start: (0, 0), end: (10, 0))",
      "}",
      "instance A = M()"
    ].join("\n"));
    const result = evaluateCompiled(compiled);
    const instance = compiled.document!.elements.find((element) => element.name === "A")!;
    const good = compiled.document!.elements.find((element) => element.name === "Good")!;
    expect(result.instanceBaseGeometry?.has(instance.id)).toBe(false);
    expect(result.computedGeometry.has(good.id)).toBe(false);
    expect(result.errors).toEqual(expect.arrayContaining([
      expect.objectContaining({ elementName: "Error" })
    ]));
  });

  it("lowers Module-local move anchors through body materialization identities", () => {
    const sourceFor = ({
      targetName,
      anchorName,
      padded,
      anchorAfterMove
    }: {
      targetName: string;
      anchorName: string;
      padded: boolean;
      anchorAfterMove: boolean;
    }) => [
      "nui 1",
      "module M() {",
      `  line ${targetName} = segment(start: (11, 23), end: (20, 35))`,
      ...(padded ? ["  // unrelated local source padding", "  const Padding: number = 17", ""] : []),
      ...(anchorAfterMove
        ? [
            `  move ${targetName} (from: ${anchorName}#start, to: ${anchorName}#end)`,
            `  line ${anchorName} = segment(start: (-31, 47), end: (-26, 59))`
          ]
        : [
            `  line ${anchorName} = segment(start: (-31, 47), end: (-26, 59))`,
            `  move ${targetName} (from: ${anchorName}#start, to: ${anchorName}#end)`
          ]),
      "}",
      "instance I = M()"
    ].join("\n");

    for (const variant of [
      { targetName: "L", anchorName: "P", padded: false, anchorAfterMove: false },
      { targetName: "Target", anchorName: "Anchor", padded: true, anchorAfterMove: true }
    ]) {
      const source = sourceFor(variant);
      const parsedStatements = parseDsl(source).statements;
      const targetStatementIndex = parsedStatements.findIndex((statement) =>
        statement.kind === "element" && statement.name === variant.targetName
      );
      const anchorStatementIndex = parsedStatements.findIndex((statement) =>
        statement.kind === "element" && statement.name === variant.anchorName
      );
      const moveStatementIndex = parsedStatements.findIndex((statement) =>
        statement.kind === "transformation" && statement.construction === "move"
      );
      const compiled = runtimeNames(source);
      const sourceTargetId = stableIdsFor(source).get(targetStatementIndex)!;
      const sourceAnchorId = stableIdsFor(source).get(anchorStatementIndex)!;
      const sourceRecipe = compiled.transformationRecipes!.find((recipe) =>
        recipe.sourceStatementIndex === moveStatementIndex
      )!;
      const runtimeRecipe = compiled.runtimeTransformationRecipes!.find((recipe) =>
        recipe.sourceStatementIndex === moveStatementIndex
      )!;
      const target = compiled.document!.elements.find((element) => element.name === variant.targetName)!;
      const anchor = compiled.document!.elements.find((element) => element.name === variant.anchorName)!;
      const anchorRuntimeId = compiled.moduleMaterialization!.executionStatements.find((entry) =>
        entry.origin?.kind === "moduleBody" && entry.sourceStatementIndex === anchorStatementIndex
      )!.runtimeElementId;

      expect(sourceRecipe.targets[0]?.ownerId).toBe(sourceTargetId);
      expect(sourceRecipe.operation).toMatchObject({
        kind: "move",
        startPoint: { mode: "derived", elementId: sourceAnchorId, pointKey: "start" },
        endPoint: { mode: "derived", elementId: sourceAnchorId, pointKey: "end" }
      });
      expect(runtimeRecipe.targets[0]?.ownerId).toBe(target.id);
      expect(anchorRuntimeId).toBe(anchor.id);
      expect(runtimeRecipe.operation).toMatchObject({
        kind: "move",
        startPoint: { mode: "derived", elementId: anchorRuntimeId, pointKey: "start" },
        endPoint: { mode: "derived", elementId: anchorRuntimeId, pointKey: "end" }
      });
      if (runtimeRecipe.operation.kind !== "move") throw new Error("expected a runtime move recipe");
      const runtimeAnchorIdentities = [runtimeRecipe.operation.startPoint, runtimeRecipe.operation.endPoint].map((anchor) =>
        anchor?.mode === "reference" ? anchor.pointId : anchor?.mode === "derived" ? anchor.elementId : "coordinate"
      );
      expect(runtimeAnchorIdentities).not.toContain(variant.anchorName);
      expect(runtimeAnchorIdentities.every((identity) => !identity.startsWith("@"))).toBe(true);

      const result = evaluateCompiled(compiled);
      expect(result.errors).toEqual([]);
      expect(result.computedGeometry.get(target.id)).toMatchObject({
        kind: "line",
        start: { x: 16, y: 35 },
        end: { x: 25, y: 47 }
      });
    }
  });

  it("preserves Module-local point-anchor stages while lowering their geometry identities", () => {
    const source = [
      "nui 1",
      "module M() {",
      "  line P = segment(start: (-31, 47), end: (-26, 59))",
      "const P_base: line = P",
      "  line L = segment(start: (11, 23), end: (20, 35))",
      "  move P(from: (0, 0), to: (3, 4))",
      "const P_shifted: line = P",
      "  move L (from: P_base#start, to: P_shifted#start)",
      "}",
      "instance I = M()"
    ].join("\n");
    const parsedStatements = parseDsl(source).statements;
    const pStatementIndex = parsedStatements.findIndex((statement) => statement.kind === "element" && statement.name === "P");
    const targetStatementIndex = parsedStatements.findIndex((statement) => statement.kind === "element" && statement.name === "L");
    const stageMoveStatementIndex = parsedStatements.findIndex((statement) =>
      statement.kind === "transformation" && statement.construction === "move" && statement.targets[0]?.source === "L"
    );
    const compiled = runtimeNames(source);
    const sourceRecipe = compiled.transformationRecipes!.find((recipe) =>
      recipe.sourceStatementIndex === stageMoveStatementIndex
    )!;
    const runtimeRecipe = compiled.runtimeTransformationRecipes!.find((recipe) =>
      recipe.sourceStatementIndex === stageMoveStatementIndex
    )!;
    const target = compiled.document!.elements.find((element) => element.name === "L")!;
    const anchor = compiled.document!.elements.find(element => element.name === "P")!;
    const anchorPrefix = compiled.runtimeTransformationRecipes!.find(recipe => recipe.targets.some(target => target.ownerId === anchor.id))!.stageName;

    expect(sourceRecipe.targets[0]?.ownerId).toBe(stableIdsFor(source).get(targetStatementIndex));
    expect(sourceRecipe.operation).toMatchObject({
      kind: "move",
      startPoint: { mode: "geometryValue", pointKey: "start", occurrence: { sourceStatementId: stableIdsFor(source).get(pStatementIndex + 1), instancePath: [] } },
      endPoint: { mode: "geometryValue", pointKey: "start", occurrence: { sourceStatementId: stableIdsFor(source).get(stageMoveStatementIndex - 1), instancePath: [] } }
    });
    expect(runtimeRecipe.targets[0]?.ownerId).toBe(target.id);
    expect(runtimeRecipe.operation).toMatchObject({
      kind: "move",
      startPoint: { mode: "derived", elementId: anchor.id, pointKey: "start", stagePath: ["base"] },
      endPoint: { mode: "derived", elementId: anchor.id, pointKey: "start", stagePath: [anchorPrefix] }
    });
    const rust = evaluationPayloadToResult(evaluateWithProvidedRust(compiled.document!.elements,
      buildEvaluationOptions({ compiledDocument: compiled as LastGoodDslDocument, evaluationLimitIndex: undefined })));
    for (const result of [evaluateCompiled(compiled), rust]) {
      expect(result.errors).toEqual([]);
      expect(result.computedGeometry.get(target.id)).toMatchObject({
        kind: "line",
        start: { x: 14, y: 27 },
        end: { x: 23, y: 39 }
      });
    }
  });

  it("lowers extend and mirrorMove point anchors without changing other recipe fields", () => {
    const source = [
      "nui 1",
      "module M() {",
      "  line P = segment(start: (-31, 47), end: (-26, 59))",
      "  line L = segment(start: (11, 23), end: (20, 35))",
      "  extend L#end(to: P#end)",
      "line L_extended = from(source: L)",
      "  mirrorMove [L] (axis1: P#start, axis2: P#end)",
      "}",
      "instance I = M()"
    ].join("\n");
    const parsedStatements = parseDsl(source).statements;
    const anchorStatementIndex = parsedStatements.findIndex((statement) => statement.kind === "element" && statement.name === "P");
    const compiled = runtimeNames(source);
    const anchor = compiled.document!.elements.find((element) => element.name === "P")!;
    const recipesByConstruction = (recipes: typeof compiled.transformationRecipes) => new Map(
      recipes!.map((recipe) => [recipe.construction, recipe])
    );
    const sourceRecipes = recipesByConstruction(compiled.transformationRecipes);
    const runtimeRecipes = recipesByConstruction(compiled.runtimeTransformationRecipes);
    const sourceAnchorId = stableIdsFor(source).get(anchorStatementIndex)!;

    expect(sourceRecipes.get("extend")?.operation).toMatchObject({
      kind: "extend",
      point: { mode: "derived", elementId: sourceAnchorId, pointKey: "end" }
    });
    expect(runtimeRecipes.get("extend")?.operation).toMatchObject({
      kind: "extend",
      point: { mode: "derived", elementId: anchor.id, pointKey: "end" }
    });
    expect(sourceRecipes.get("mirrorMove")?.operation).toMatchObject({
      kind: "mirrorMove",
      axisPoint1: { mode: "derived", elementId: sourceAnchorId, pointKey: "start" },
      axisPoint2: { mode: "derived", elementId: sourceAnchorId, pointKey: "end" }
    });
    expect(runtimeRecipes.get("mirrorMove")?.operation).toMatchObject({
      kind: "mirrorMove",
      axisPoint1: { mode: "derived", elementId: anchor.id, pointKey: "start" },
      axisPoint2: { mode: "derived", elementId: anchor.id, pointKey: "end" }
    });
  });

  it("preserves literal Module and root-scope transformation arguments", () => {
    const source = [
      "nui 1",
      "module M() {",
      "  line Local = segment(start: (1, 2), end: (4, 6))",
      "  move Local (from: (10, 20), to: (15, 26))",
      "}",
      "instance I = M()",
      "line Root = segment(start: (0, 0), end: (1, 2))",
      "move Root (from: (1, 2), to: (7, 9))"
    ].join("\n");
    const compiled = runtimeNames(source);
    const moveStatementIndexes = parseDsl(source).statements.flatMap((statement, statementIndex) =>
      statement.kind === "transformation" && statement.construction === "move"
        ? [statementIndex]
        : []
    );
    const localMoveStatementIndex = moveStatementIndexes[0]!;
    const rootMoveStatementIndex = moveStatementIndexes[1]!;
    const localSource = compiled.transformationRecipes!.find((recipe) =>
      recipe.sourceStatementIndex === localMoveStatementIndex
    )!;
    const localRuntime = compiled.runtimeTransformationRecipes!.find((recipe) =>
      recipe.sourceStatementIndex === localMoveStatementIndex
    )!;
    const rootSource = compiled.transformationRecipes!.find((recipe) =>
      recipe.sourceStatementIndex === rootMoveStatementIndex
    )!;
    const rootRuntime = compiled.runtimeTransformationRecipes!.find((recipe) =>
      recipe.sourceStatementIndex === rootSource.sourceStatementIndex
    )!;
    const local = compiled.document!.elements.find((element) => element.name === "Local")!;
    const root = compiled.document!.elements.find((element) => element.name === "Root")!;

    if (localSource.operation.kind !== "move" || localRuntime.operation.kind !== "move" ||
      rootSource.operation.kind !== "move" || rootRuntime.operation.kind !== "move") {
      throw new Error("expected move recipes for literal and root-scope controls");
    }
    expect(localRuntime.targets[0]?.ownerId).toBe(local.id);
    expect(localRuntime.operation.startPoint).toEqual(localSource.operation.startPoint);
    expect(localRuntime.operation.endPoint).toEqual(localSource.operation.endPoint);
    expect(rootRuntime.targets[0]?.ownerId).toBe(root.id);
    expect(rootRuntime.operation).toEqual(rootSource.operation);

    const result = evaluateCompiled(compiled);
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.get(local.id)).toMatchObject({
      kind: "line",
      start: { x: 6, y: 8 },
      end: { x: 9, y: 12 }
    });
    expect(result.computedGeometry.get(root.id)).toMatchObject({
      kind: "line",
      start: { x: 6, y: 7 },
      end: { x: 7, y: 9 }
    });
  });

  it("keeps invalid Module transformation anchors as compiler diagnostics", () => {
    const compiled = compileWithStableIds([
      "nui 1",
      "module M() {",
      "  line L = segment(start: (11, 23), end: (20, 35))",
      "  move L (from: Missing#start, to: Missing#end)",
      "}",
      "instance I = M()"
    ].join("\n"));

    expect(compiled.document).toBeNull();
    expect(compiled.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({
        code: "module-undefined-geometry-reference",
        severity: "error",
        physicalSpan: expect.objectContaining({ segments: expect.any(Array) }),
        message: expect.stringContaining("Missing")
      })
    ]));
  });

  it("preserves ordinary declaration order when no module is present", () => {
    const compiled = runtimeNames([
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 1, y: 1)",
      "point C = coordinate(x: 2, y: 2)"
    ].join("\n"));

    expect(compiled.document!.elements.map((element) => element.name)).toEqual(["A", "B", "C"]);
    expect(compiled.document!.evaluationLimitIndex).toBeUndefined();
    expect(compiled.moduleMaterialization).toBeUndefined();
  });
});

it("#2320 reads geometry-valued construction inputs in the exact original owner scope", () => {
  const source = `nui 1
point Root = coordinate(x: 4, y: 7)
point Holder = offset(from: Root, dx: 20, dy: 0)
point Read = offset(from: Holder#input#from, dx: 2, dy: 3)
module M(Base: point) {
  point Holder = offset(from: Base, dx: 50, dy: 0)
  point Read = offset(from: Holder#input#from, dx: 1, dy: 2)
  export { Read: Read }
}
instance Use = M(Base: Root)`;
  const compiled = runtimeNames(source);
  const elements = compiled.document!.elements;
  const references = [...(compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis)!.rootGeometryReferencesByStatementId.values()].flat();
  const read = references.find(site => site.reference.source === "Holder#input#from");
  expect(read?.reference.target).toMatchObject({ kind: "constructionInput",
    ownerStatementId: stableIdsFor(source).get(2), argument: "from", interfaceType: "point" });
  const rust = evaluationPayloadToResult(evaluateWithProvidedRust(elements,
    buildEvaluationOptions({ compiledDocument: compiled as LastGoodDslDocument, evaluationLimitIndex: undefined })));
  for (const result of [evaluateCompiled(compiled), rust]) {
    expect(result.errors).toEqual([]);
    const instanceId = elements.find(element => element.name === "Use")?.id;
    const local = elements.find(element => element.name === "Read" && element.parentGroupId === instanceId);
    const root = elements.find(element => element.name === "Read" && !element.parentGroupId);
    expect(result.computedGeometry.get(root!.id)).toMatchObject({ kind: "point", x: 6, y: 10 });
    expect(result.computedGeometry.get(local!.id)).toMatchObject({ kind: "point", x: 5, y: 9 });
  }
  for (const [selector, code] of [
    ["Holder#input#missing", "module-unknown-construction-input"],
    ["Holder#input#dx", "module-unsupported-construction-input"],
    ["Holder#input", "module-incomplete-construction-input"],
    ["Holder.input.from", "invalid-source-reference"]
  ] as const) {
    const query = compileWithStableIds(source.replace("Holder#input#from", selector));
    expect(query.document).toBeNull();
    expect(query.diagnostics).toContainEqual(expect.objectContaining({ severity: "error", code }));
  }
});

it.each([
  [`nui 1
line A = segment(start: (1, 3), end: (8, 4))
line C = from(source: A)
reverse C()
line Read = from(source: C#input#source)`,
    { kind: "line", start: { x: 1, y: 3 }, end: { x: 8, y: 4 } }],
  [`nui 1
point A = coordinate(x: 4, y: 7)
for i in range(min: 0, max: 1, step: 1) {
  point B = offset(from: A, dx: 10, dy: 0)
}
point Read = offset(from: B[0]#input#from, dx: 3, dy: 0)`, { kind: "point", x: 7, y: 7 }]
] as const)("#2320 preserves the source value of a line or indexed drawable construction input", (source, expected) => {
  const compiled = runtimeNames(source);
  const elements = compiled.document!.elements;
  const output = elements.find(element => element.name === "Read")!;
  const rust = evaluationPayloadToResult(evaluateWithProvidedRust(elements,
    buildEvaluationOptions({ compiledDocument: compiled as LastGoodDslDocument, evaluationLimitIndex: undefined })));
  for (const result of [evaluateCompiled(compiled), rust]) {
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.get(output.id)).toMatchObject(expected);
  }
});

it("#2320 evaluates direct and indexed Module numeric inputs from the exact instance in TS and Rust", () => {
  const source = `nui 1
module M(width: number) {
  point Holder = coordinate(x: width * 2, y: 0)
  for i in range(min: 0, max: 1, step: 1) {
    point Mark = coordinate(x: 0, y: width + i)
  }
  const Index: number = 1
  point Read = coordinate(x: Holder#input#x, y: Mark[Index]#input#y)
  export { Read: Read }
}
instance First = M(width: 5)
instance Second = M(width: 8)`;
  for (const [token, legacy] of [
    ["Holder#input#x", "Holder.input.x"],
    ["Mark[Index]#input#y", "Mark[Index].input.y"]
  ] as const) {
    const rejected = compileWithStableIds(source.replace(token, legacy));
    expect(rejected.document).toBeNull();
    expect(rejected.diagnostics).toContainEqual(expect.objectContaining({
      severity: "error", code: "module-geometry-property-reference"
    }));
  }
  const compiled = runtimeNames(source);
  const elements = compiled.document!.elements;
  const rust = evaluationPayloadToResult(evaluateWithProvidedRust(elements,
    buildEvaluationOptions({ compiledDocument: compiled as LastGoodDslDocument, evaluationLimitIndex: undefined })));
  for (const result of [evaluateCompiled(compiled), rust]) {
    expect(result.errors).toEqual([]);
    for (const [name, x, y] of [["First", 10, 6], ["Second", 16, 9]] as const) {
      const owner = elements.find(element => element.name === name)!;
      const output = elements.find(element => element.name === "Read" && element.parentGroupId === owner.id)!;
      expect(result.computedGeometry.get(output.id)).toMatchObject({ kind: "point", x, y });
    }
  }
});

it("#2320 reads the concrete arc choice through #, without widening the drawable schema", () => {
  const source = `nui 1
arc Arc = arc(center: (0, 0), radius: 40, start: 15, end: 155, direction: @clockwise)
const RootDirection: choice(counterclockwise, clockwise) = Arc#direction
const IsClockwise: boolean = Arc#direction == @clockwise
namespace G {
  arc Arc = arc(center: (30, 0), radius: 10, start: 15, end: 155, direction: @counterclockwise)
}
text ChoiceLabel = label(text: "clockwise=\${IsClockwise}, direct=\${Arc#direction == @clockwise}, radius=\${Arc#length > 0}, group=\${G::Arc#direction == @clockwise}", anchor: none, size: 3)
arc RootRead = arc(center: (0, 0), radius: 20, start: 15, end: 155, direction: RootDirection)
module Maker() {
  arc Exported = arc(center: (0, 0), radius: 40, start: 15, end: 155, direction: @counterclockwise)
  const LocalDirection: choice(counterclockwise, clockwise) = Exported#direction
  arc LocalRead = arc(center: (0, 0), radius: 20, start: 15, end: 155, direction: LocalDirection)
  export { Exported: Exported, LocalRead: LocalRead }
}
instance Use = Maker()
const PublicDirection: choice(counterclockwise, clockwise) = Use.Exported#direction
arc PublicRead = arc(center: (0, 0), radius: 20, start: 15, end: 155, direction: PublicDirection)`;
  const compiled = runtimeNames(source);
  const elements = compiled.document!.elements;
  const rust = evaluationPayloadToResult(evaluateWithProvidedRust(elements,
    buildEvaluationOptions({ compiledDocument: compiled as LastGoodDslDocument, evaluationLimitIndex: undefined })));
  for (const result of [evaluateCompiled(compiled), rust]) {
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.get(elements.find(element => element.name === "ChoiceLabel")!.id))
      .toMatchObject({ kind: "text", text: "clockwise=true, direct=true, radius=true, group=false" });
    for (const [name, sweepAngleDeg] of [["RootRead", -220], ["LocalRead", 140], ["PublicRead", 140]] as const) {
      expect(result.computedGeometry.get(elements.find(element => element.name === name)!.id)).toMatchObject({ sweepAngleDeg });
    }
  }
  const wrongHole = compileWithStableIds(source.replace("G::Arc#direction == @clockwise", "G::Arc#missing == @clockwise"));
  expect(wrongHole.document).toBeNull();
  expect(wrongHole.diagnostics).toContainEqual(expect.objectContaining({ severity: "error", code: "text-template-hole-invalid" }));
  for (const selector of ["Arc#hidden", "Arc#direction#extra", "Use.LocalDirection#direction"]) {
    const rejected = compileWithStableIds(source.replace("Arc#direction", selector));
    expect(rejected.document).toBeNull();
    expect(rejected.diagnostics).toContainEqual(expect.objectContaining({ severity: "error", code: "geometry-property-invalid" }));
  }
});

it("#2320 preserves nested nominal members and both indices of a Module-local record collection", () => {
  const source = `nui 1
record Metadata(label: string)
record Piece(metadata: Metadata)
const piece: Piece = Piece(metadata: Metadata(label: "front"))
const label: string = piece.metadata.label
text ReadLabel = label(text: label, anchor: none, size: 3)
record Bundle(xs: number[])
const values: Bundle[] = [Bundle(xs: [3, 5]), Bundle(xs: [13, 15])]
module Read(items: Bundle[]) {
  const mapped: Bundle[] = for item in items { item }
  const first: number = mapped[0].xs[1]
  const second: number = mapped[1].xs[0]
  export { first: first, second: second }
}
instance Use = Read(items: values)
point Result = coordinate(x: Use.first, y: Use.second)`;
  const compiled = runtimeNames(source);
  const elements = compiled.document!.elements;
  const rust = evaluationPayloadToResult(evaluateWithProvidedRust(elements,
    buildEvaluationOptions({ compiledDocument: compiled as LastGoodDslDocument, evaluationLimitIndex: undefined })));
  for (const result of [evaluateCompiled(compiled), rust]) {
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.get(elements.find(element => element.name === "ReadLabel")!.id)).toMatchObject({ kind: "text", text: "front" });
    expect(result.computedGeometry.get(elements.find(element => element.name === "Result")!.id)).toMatchObject({ kind: "point", x: 5, y: 13 });
  }
  for (const wrong of [
    source.replace("piece.metadata.label", "piece.metadata#label"),
    source.replace("mapped[0].xs[1]", "mapped[0]#xs[1]"),
    source.replace("mapped[0].xs[1]", "mapped[0].xs[true]")
  ]) expect(compileWithStableIds(wrong).document).toBeNull();
});
