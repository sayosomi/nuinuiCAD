import { afterAll, beforeAll, expect, inject, it } from "vitest";
import { compileDslDocument, createModuleRuntimeContext } from "@nuinuicad/nui-language";
import { compileFreshCanonicalText, isLastGoodDslDocument, type LastGoodDslDocument } from "@nuinuicad/nui-language/document";
import {
  analyzeMultiDocumentModuleSemantics, buildMultiDocumentImportGraph, documentIdFromHost,
  moduleDeclarationContributor, savedSourceFingerprintFromHost
} from "@nuinuicad/nui-language/workspace";
import { evaluateElementsReference } from "../src/geometry/evaluationEngine";
import { evaluationPayloadToResult } from "../src/geometry/evaluationPayload";
import { buildEvaluationOptions } from "../src/geometry/productionEvaluationContext";
import { prepareRustEvaluation } from "../src/geometry/rustEvaluationRunner";
import { createRustStdioParityClient } from "./evaluationParitySupport";

let rust: ReturnType<typeof createRustStdioParityClient>;
beforeAll(() => {
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !binary) throw new Error("Missing immutable Rust evaluator");
  rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
});
afterAll(() => rust?.dispose());

const compile = (source: string, missingReference = false) => {
  const { doc, diagnostics } = compileFreshCanonicalText(source, true);
  expect(diagnostics.map(diagnostic => diagnostic.code)).toEqual(
    missingReference ? ["undefined-geometry-reference"] : []
  );
  if (!doc) throw new Error("Missing canonical document");
  return doc;
};

type Expected = readonly [name: string, startX: number, startY: number, endX: number, endY: number];
const verify = async (document: LastGoodDslDocument, expected: readonly Expected[]) => {
  const elements = document.document.elements;
  const options = buildEvaluationOptions({ compiledDocument: document, evaluationLimitIndex: undefined });
  const prepared = prepareRustEvaluation(elements, options);
  expect(prepared.rustEligible).toBe(true);
  for (const [backend, result] of [
    ["TypeScript", evaluateElementsReference(elements, options)],
    ["Rust", evaluationPayloadToResult(await rust.evaluateInput(prepared.input))]
  ] as const) {
    expect(result.errors, backend).toEqual([]);
    expect(result.geometryValueErrors, backend).toEqual([]);
    const lines = [...result.computedGeometry.values()].flatMap(row => row.kind === "line"
      ? [[row.name, row.start.x, row.start.y, row.end.x, row.end.y] as const] : [])
      .sort((a, b) => a[0].localeCompare(b[0]) || a[1] - b[1]);
    expect(lines, backend).toHaveLength(expected.length);
    expected.forEach(([name, ...coordinates], index) => {
      expect(lines[index]![0], backend).toBe(name);
      coordinates.forEach((value, i) => expect(lines[index]![i + 1], backend).toBeCloseTo(value, 10));
    });
  }
};

const base = `nui 1
point P = coordinate(x: 10, y: 0)
line L = segment(start: (10, 0), end: (20, 0))
`;

it.each([
  { title: "rotate about a named point", from: "P", modifier: ", angleDeg: 90", expected: ["L", 10, 0, 10, 10] },
  { title: "scale and mirror about a coordinate", from: "(P#x, 0)", modifier: ", scale: 2, mirrorX: true", expected: ["L", 10, 0, -10, 0] },
  { title: "identity rather than implicitly disabled", from: "P", modifier: "", expected: ["L", 10, 0, 20, 0] },
  { title: "skip an inactive guarded rotation", from: "P", modifier: ", angleDeg: 90, enabled: false", expected: ["L", 20, 0, 10, 0] }
] satisfies Array<{ title: string; from: string; modifier: string; expected: Expected }>)("$title", async ({ from, modifier, expected }) => {
  for (const destination of ["", `, to: ${from}`]) {
    const disabled = modifier.includes("enabled: false");
    const move = `move L(from: ${from}${destination}${modifier.replace(", enabled: false", "")})`;
    const doc = compile(`${base}${disabled ? `if (false) {\n${move}\n}\nreverse L()` : move}\n`);
    const recipe = doc.runtimeTransformationRecipes?.[0];
    expect(recipe?.operation.kind).toBe("move");
    if (!destination) {
      expect(recipe?.operation).not.toHaveProperty("endPoint");
      expect(doc.transformationNumericBindings?.some(entry => entry.parameterPath.startsWith("endPoint."))).not.toBe(true);
    }
    expect(recipe?.enabled).toBe(true);
    await verify(doc, [expected]);
  }
});

it("retains a different explicit destination", async () => {
  await verify(compile(`${base}move L(from: P, to: (20, 0))\n`), [["L", 20, 0, 30, 0]]);
});

const recipeBody = (destination: string, offset = "dx") => [
  `line L = segment(start: (${offset}, 0), end: (${offset} + 10, 0))`,
  `line R = segment(start: (${offset} + 5, 2), end: (${offset} + 5, 4))`,
  "move L(from: (0, 0), to: (3, 7))",
  `move [L, R](from: L#start${destination}, angleDeg: 90)`,
  "reverse L()"
];
const groupBody = (rows: string[]) => ["namespace Shell {", ...rows.map(row => `  ${row}`), "}"].join("\n");
const moduleBody = (destination: string) =>
  ["export module Part(dx: number) {", ...groupBody(recipeBody(destination)).split("\n").map(row => `  ${row}`), "}"].join("\n");
const instances = ["instance Left = Part(dx: 0)", "instance Right = Part(dx: 100)"];
const expectedInstance = (x: number): Expected[] => [["L", x + 3, 17, x + 3, 7], ["R", x + 8, 9, x + 6, 9]];
const expectedTwo = [expectedInstance(0)[0]!, expectedInstance(100)[0]!, expectedInstance(0)[1]!, expectedInstance(100)[1]!];

const compileSaved = async (dependencySource: string) => {
  const source = ["nui 1", 'import "./parts.nui" as parts', ...instances.map(row => row.replace("= Part", "= parts::Part"))].join("\n");
  const documentId = documentIdFromHost("file:///move-pivot-fixture/root.nui");
  const graph = await buildMultiDocumentImportGraph({
    root: { kind: "root-current", documentId, normalizedSource: source, sourceRevision: 1 },
    stagedAuthoredEndpoint: true,
    declarationContributors: [moduleDeclarationContributor],
    loader: { loadSavedDependency: async (_importer, path) => path === "./parts.nui" ? {
      status: "loaded",
      snapshot: {
        kind: "dependency-saved",
        documentId: documentIdFromHost("file:///move-pivot-fixture/parts.nui"),
        savedSourceFingerprint: savedSourceFingerprintFromHost(dependencySource),
        normalizedSource: dependencySource
      }
    } : { status: "failed", reason: "missing" } }
  });
  const artifact = graph.nodes.get(documentId)!.artifact;
  const document = compileDslDocument(source, {
    preparsed: artifact.parsed, sourceRevision: 1, assignedStatementIds: artifact.statementIdByStatementIndex,
    stagedRootScalarReferenceRoles: true,
    moduleRuntimeContext: createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph, { stagedRootScalarReferenceRoles: true }))
  });
  expect(document.diagnostics).toEqual([]);
  if (!isLastGoodDslDocument(document)) throw new Error("Missing saved Module graph");
  return document;
};

it("rotates two owners about L's moved prefix, then reverses L inside a static Group", async () => {
  for (const destination of ["", ", to: L#start"]) {
    const doc = compile(`nui 1\n${groupBody(recipeBody(destination, "0"))}\n`);
    const recipes = doc.runtimeTransformationRecipes!;
    const rotation = recipes[1]!;
    expect(rotation.operation).toMatchObject({ startPoint: { mode: "derived", stagePath: [recipes[0]!.stageName] } });
    const dependencyPlan = doc.typedDependencyGraph?.transformationPlans.find(plan => plan.recipeId === rotation.id);
    expect(dependencyPlan?.argumentDependencies).toEqual([
      { ownerId: recipes[0]!.targets[0]!.ownerId, stagePath: [recipes[0]!.stageName] }
    ]);
    await verify(doc, expectedInstance(0));
  }
});

it("resolves prior-prefix pivots for each local and directly imported Module instance", async () => {
  for (const destination of ["", ", to: L#start"]) {
    const declaration = moduleBody(destination);
    await verify(compile(["nui 1", declaration.replace("export module", "module"), ...instances].join("\n")), expectedTwo);
    await verify(await compileSaved(`nui 1\n${declaration}\n`), expectedTwo);
  }
});

it("does not default an unresolved explicit destination", async () => {
  const explicit = compile(`${base}move L(from: P, to: Missing, angleDeg: 90)\n`, true);
  expect(explicit.runtimeTransformationRecipes?.[0]?.operation).toMatchObject({
    kind: "move", endPoint: { mode: "reference", pointId: "Missing" }
  });
  // An unresolved dependency retains the unrotated line; it never selects
  // the omission path (which would rotate the line about P).
  await verify(explicit, [["L", 10, 0, 20, 0]]);

});
