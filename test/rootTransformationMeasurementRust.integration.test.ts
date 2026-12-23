import { canvasIdentityOwnerPathsFor } from "../src/model/referencePickPresentationPath";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { compileDslDocument, parseDslSnapshot } from "@nuinuicad/nui-language";
import { buildRustEvaluationInput } from "../src/geometry/rustEvaluationInput";
import { evaluateElementsReference } from "../src/geometry/evaluationEngine";
import { evaluationPayloadToResult } from "../src/geometry/evaluationPayload";
import { createRustStdioParityClient, fixtureFromSource, isRustEligibleFixture, optionsFor } from "./evaluationParitySupport";

const header = ["nui 1", "const dx: number = 3"];
const p = "point P = coordinate(x: 7, y: 2)";
const q = "point Q = coordinate(x: 0, y: 0)";
const line = "line L = segment(start: (0, 0), end: (20, 0))";
const move = (x: string, y = "dx") => `move L(from: (0, 0), to: (${x}, ${y}))`;
const drawable = (ownerId: string, stagePath: string[] = ["final"]) => ({ ownerId, stagePath });

describe("#2470 root transformation measurement operands", () => {
  let rust: ReturnType<typeof createRustStdioParityClient>;

  beforeAll(() => {
    const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof binary !== "string" || !binary) throw new Error("Missing prebuilt Rust evaluation binary");
    rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  }, 30000);

  afterAll(() => rust?.dispose());

  const compile = (rows: readonly string[]) => {
    const fixture = fixtureFromSource([...header, ...rows].join("\n"), true);
    expect(isRustEligibleFixture(fixture)).toBe(true);
    if (!fixture.compiled) throw new Error("Missing canonical document");
    const compiled = fixture.compiled.doc;
    const opts = optionsFor(fixture);
    const input = buildRustEvaluationInput(fixture.elements, opts);
    const paths=canvasIdentityOwnerPathsFor(compiled);
    const id = (name: string, namespace?: string) => {
      const owner = fixture.elements.find(el => el.name === name && (!namespace || paths?.get(el.id) === namespace));
      if (!owner) throw new Error(`Missing owner ${name}`);
      return owner.id;
    };
    const recipe = compiled.runtimeTransformationRecipes?.at(-1);
    if (!recipe) throw new Error("Missing selected recipe");
    const plan = compiled.typedDependencyGraph?.transformationPlans.find(row => row.recipeId === recipe.id);
    const xBindings = compiled.transformationNumericBindings?.filter(row => row.recipeId === recipe.id && row.parameterPath === "endPoint.x") ?? [];
    const verifyLine = async (startX: number, y = 3, endX = startX + 20) => {
      for (const result of [
        evaluateElementsReference(fixture.elements, opts),
        evaluationPayloadToResult(await rust.evaluateInput(input))
      ]) {
        expect(result.errors).toEqual([]);
        const geometry = result.computedGeometry.get(id("L"));
        if (geometry?.kind !== "line") throw new Error("Missing evaluated L");
        expect(geometry.start.x).toBeCloseTo(startX, 10);
        expect(geometry.start.y).toBeCloseTo(y, 10);
        expect(geometry.end.x).toBeCloseTo(endX, 10);
        expect(geometry.end.y).toBeCloseTo(y, 10);
      }
    };
    const checkMeasurement = (name: string, operands: object[], dependencies: ReturnType<typeof drawable>[]) => {
      expect(xBindings).toHaveLength(1);
      expect(xBindings[0]!.binding.references).toEqual([]);
      const expression = xBindings[0]!.binding.typedExpression;
      expect(expression).toMatchObject({ kind: "call", target: { kind: "builtin", name }, type: { kind: "number" }, args: operands });
      expect(plan?.argumentDependencies).toEqual(dependencies);
      expect(compiled.typedDependencyGraph?.cycles).toEqual([]);
      const stageEdges = compiled.typedDependencyGraph?.edges.filter(edge =>
        edge.from.kind === "transformation-recipe" && edge.from.id === `recipe:${recipe.id}` && edge.to.kind === "geometry-stage");
      for (const dependency of dependencies) {
        expect(stageEdges).toContainEqual(expect.objectContaining({
          requiredness: "required", to: expect.objectContaining(dependency)
        }));
      }
      expect(stageEdges?.some(edge => edge.to.kind === "geometry-stage" && edge.to.ownerId === id("L") &&
        edge.to.stagePath.includes("final"))).toBe(false);
      const wire = input.transformationRecipes;
      if (!wire || Array.isArray(wire) || !("numericBindings" in wire)) throw new Error("Missing recipe wire bundle");
      expect(wire.dependencyPlans.find(row => row.recipeId === recipe.id)?.argumentDependencies).toEqual(dependencies);
      expect(wire.numericBindings.filter(row => row.recipeId === recipe.id && row.parameterPath === "endPoint.x")).toEqual([
        expect.objectContaining({ typedExpression: expression, references: [] })
      ]);
    };
    return { compiled, id, plan, xBindings, checkMeasurement, verifyLine };
  };

  const point = (statementId: string, stagePath = ["final"], pointKey?: string) => ({
    kind: "geometryReference", expectedGeometryType: "point", target: { statementId, stagePath, ...(pointKey ? { pointKey } : {}) }
  });

  it("types bare points instead of using the legacy numeric fallback", async () => {
    const result = compile([p, q, line, move("distance(P,Q)")]);
    const P = result.id("P"), Q = result.id("Q");
    result.checkMeasurement("distance", [point(P), point(Q)], [drawable(P), drawable(Q)]);
    await result.verifyLine(Math.sqrt(53));
  });

  it.each([
    { prior: false, stage: "base", startX: Math.sqrt(53) },
    { prior: true, stage: "$prefix:5", startX: 3 + Math.sqrt(20) }
  ])("reads L immediately before the selected move (prior=$prior)", async ({ prior, stage, startX }) => {
    const result = compile([p, q, line, ...(prior ? [move("3", "0")] : []), move("distance(P,L#start)")]);
    const P = result.id("P"), L = result.id("L");
    result.checkMeasurement("distance", [point(P), point(L, [stage], "start")], [drawable(P), drawable(L, [stage])]);
    expect(result.plan?.predecessorRecipeIndices).toEqual(prior ? [0] : []);
    if (prior) expect(result.compiled.runtimeTransformationRecipes?.[0]?.stageName).toBe(stage);
    await result.verifyLine(startX);
  });

  it("schedules a forward point and the actual base of the target", async () => {
    const result = compile([line, move("distance(P,L#start)"), p]);
    const P = result.id("P"), L = result.id("L");
    result.checkMeasurement("distance", [point(P), point(L, ["base"], "start")], [drawable(P), drawable(L, ["base"])]);
    await result.verifyLine(Math.sqrt(53));
  });

  it("preserves geometryEndpoint operands and endpoint keys for lineAngle", async () => {
    const result = compile([line, "line Vertical = segment(start: (0, 0), end: (0, 10))", move("lineAngle(Vertical#start,L#end)")]);
    const V = result.id("Vertical"), L = result.id("L");
    result.checkMeasurement("lineAngle", [
      { kind: "geometryEndpoint", endpointKey: "start", target: { statementId: V, stagePath: ["final"] } },
      { kind: "geometryEndpoint", endpointKey: "end", target: { statementId: L, stagePath: ["base"] } }
    ], [drawable(V), drawable(L, ["base"])]);
    await result.verifyLine(90);
  });

  it("retains the exact Group-local point even when the outer point has equal coordinates", async () => {
    const result = compile([p, "namespace Panel {", `  ${p}`, `  ${q}`, `  ${line}`, `  ${move("distance(P,Q)")}`, "}"]);
    const P = result.id("P", "Panel"), Q = result.id("Q", "Panel");
    expect(P).not.toBe(result.id("P"));
    result.checkMeasurement("distance", [point(P), point(Q)], [drawable(P), drawable(Q)]);
    await result.verifyLine(Math.sqrt(53));
  });

  it.each([
    ["dx", 3], ["::dx", 3], ["P#x", 7], ["dx+P#x", 10], ["5", 5]
  ] as const)("preserves the scalar, property and literal slot for %s", async (expression, x) => {
    const result = compile([p, line, move(expression)]);
    expect(result.xBindings).toHaveLength(expression === "5" ? 0 : 1);
    expect(result.plan?.argumentDependencies).toEqual(expression.includes("P#x") ? [drawable(result.id("P"))] : []);
    await result.verifyLine(x);
  });

  it("does not promote an unsupported guarded forward operand into an eager recipe prerequisite", () => {
    const result = compile([line, move("if(true) { distance(P,L#start) } else { 5 }"), p]);
    expect(result.xBindings).toEqual([]);
    expect(result.plan?.argumentDependencies).toEqual([]);
  });

  it("rejects an unresolved operand without publishing a valid x slot", () => {
    const source = [...header, line, move("distance(Missing,L#start)")].join("\n");
    const preparsed = parseDslSnapshot({ normalizedSource: source, sourceRevision: 0 }, true);
    const result = compileDslDocument(source, {
      stagedRootScalarReferenceRoles: true, preparsed,
      assignedStatementIds: new Map(preparsed.statements.map((_, index) => [index, `unresolved-measurement:${index}`]))
    });
    expect(result.diagnostics).toContainEqual(expect.objectContaining({
      severity: "error", code: "builtin-geometry-argument-invalid", presentation: expect.objectContaining({ parameters: { reference: "Missing" } })
    }));
    expect(result.transformationNumericBindings?.some(row => row.parameterPath === "endPoint.x") ?? false).toBe(false);
  });
});
