import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { compileDslDocument, createModuleRuntimeContext } from "@nuinuicad/nui-language";
import {
  analyzeMultiDocumentModuleSemantics, buildMultiDocumentImportGraph, documentIdFromHost,
  moduleDeclarationContributor, savedSourceFingerprintFromHost
} from "@nuinuicad/nui-language/workspace";
import { expect, inject, it } from "vitest";
import { compileFreshCanonicalText, type LastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import type { EvaluationPayload } from "../src/geometry/evaluationPayload";
import { buildOutputPlan } from "../src/output/outputCore";
import { buildEvaluationOptions } from "../src/geometry/productionEvaluationContext";
import { evaluatePreparedRust, prepareRustEvaluation } from "../src/geometry/rustEvaluationRunner";
import { RustEvaluationProcess } from "../src/node/rustEvaluationProcess";

const capturedSource = `nui 1
module M(dx: number, flip: boolean = false) {
  point A = coordinate(x: dx, y: 0)
  point B = coordinate(x: dx, y: 10)
  line L = segment(start: (dx + 5, 0), end: (dx + 5, 8))
  const Original: line = L
  if (flip) {
    mirrorMove L(axis1: A, axis2: B)
  }
  const Captured: line = L
  move L(from: (0, 0), to: (7, 0))
  line Read = from(source: Captured)
  line Before = from(source: Original)
}
instance Off = M(dx: 0)
instance On = M(dx: 100, flip: true)
`;
const repeatedSource = `nui 1
module M(dx: number, flip: boolean = false) {
  for i in range(min: 1, max: 2, step: 1) {
    line L = segment(start: (dx + 20 * i, 0), end: (dx + 20 * i, 8))
    if (flip && i == 2) {
      reverse L()
    }
  }
}
instance Off = M(dx: 0)
instance On = M(dx: 100, flip: true)
`;

const withProductionEvaluation = async (
  source: string | LastGoodDslDocument,
  verify: (result: Awaited<ReturnType<typeof evaluatePreparedRust>>, backend: string) => void
) => {
  const revision = typeof source === "string" ? compileFreshCanonicalText(source, true) : { doc: source, diagnostics: source.diagnostics };
  expect(revision.diagnostics).toEqual([]);
  if (!revision.doc) throw new Error("Missing Module graph");
  const elements = revision.doc.document.elements;
  const options = buildEvaluationOptions({ compiledDocument: revision.doc, evaluationLimitIndex: undefined });
  const prepared = prepareRustEvaluation(elements, options);
  expect(prepared.rustEligible).toBe(true);
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string") throw new Error("Missing immutable Rust executable");
  const rust = new RustEvaluationProcess(binary);
  try {
    const reference = await evaluatePreparedRust(prepared, async () => evaluateElementsReferencePayload(elements, options));
    const native = await evaluatePreparedRust(prepared, bytes => rust.request(bytes) as Promise<EvaluationPayload>);
    verify(reference, "TypeScript");
    verify(native, "Rust");
  } finally {
    await rust.dispose();
  }
};

it("publishes the intra-Module prefix unchanged for Off and transformed for On", async () => {
  await withProductionEvaluation(capturedSource, (result, backend) => {
    expect(result.errors, backend).toEqual([]);
    expect(result.geometryValueErrors, backend).toEqual([]);
    const lines = [...result.computedGeometry.values()].filter(row => row.kind === "line");
    const byName = (name: string) => lines.filter(line => line.name === name).map(line => [
      line.start.x, line.start.y, line.end.x, line.end.y
    ]);
    expect(byName("Before"), backend).toEqual([[5, 0, 5, 8], [105, 0, 105, 8]]);
    expect(byName("Read"), backend).toEqual([[5, 0, 5, 8], [95, 0, 95, 8]]);
    expect(byName("L"), backend).toEqual([[12, 0, 12, 8], [102, 0, 102, 8]]);
  });
});

it("does not wait for an inactive branch's unavailable axis", async () => {
  const source = capturedSource.replace("  point B = coordinate(x: dx, y: 10)\n", "")
    .replace("  if (flip) {", "  if (flip) {\n    point B = coordinate(x: dx / 0, y: 10)")
    .replace(/instance On[^\n]*\n/, "");
  await withProductionEvaluation(source, (result, backend) => {
    expect(result.errors, backend).toEqual([]);
    expect(result.geometryValueErrors, backend).toEqual([]);
    const lines = [...result.computedGeometry.values()].flatMap(row => row.kind === "line"
      ? [[row.name, row.start.x, row.end.x]] : []);
    expect(lines, backend).toEqual(expect.arrayContaining([["Before", 5, 5], ["Read", 5, 5], ["L", 12, 12]]));
    expect(lines, backend).toHaveLength(3);
  });
});

it("keeps a selected branch's unavailable axis an evaluation failure", async () => {
  const source = capturedSource.replace("  point B = coordinate(x: dx, y: 10)\n", "")
    .replace("  if (flip) {", "  if (flip) {\n    point B = coordinate(x: dx / 0, y: 10)")
    .replace(/instance Off[^\n]*\n/, "");
  await withProductionEvaluation(source, (result, backend) => {
    expect(result.errors.some(error => error.elementName === "Read"), backend).toBe(true);
    expect([...result.computedGeometry.values()].some(row => row.name === "Read"), backend).toBe(false);
  });
});

it("reverses only the second occurrence of the On instance", async () => {
  await withProductionEvaluation(repeatedSource, (result, backend) => {
    expect(result.errors, backend).toEqual([]);
    const positions = [...result.computedGeometry.values()].flatMap(row => row.kind === "line"
      ? [[row.start.x, row.start.y, row.end.y]] : []);
    expect(positions, backend).toEqual([[20, 0, 8], [40, 0, 8], [120, 0, 8], [140, 8, 0]]);
  });
});


const optionalColorSource = `nui 1
module Bang(dx: number, color: string?) {
  line Outside = segment(start: (dx, 0), end: (dx + 5, 0))
  line Rim = segment(start: (dx + 8, 2), end: (dx + 8, -2))
  const colored_on: boolean = match color { none => false some ink => true }
  if (colored_on) {
    namespace colored {
      edge [Outside#end, Rim#start](index: 0)
      line Joined = join(paths: [Outside, Rim], closed: false)
    }
  }
}
instance Omitted = Bang(dx: 0)
instance Present = Bang(dx: 100, color: "#000000")
`;

const verifyOptionalColor = (result: Awaited<ReturnType<typeof evaluatePreparedRust>>, backend: string) => {
  expect(result.errors, backend).toEqual([]);
  expect(result.geometryValueErrors, backend).toEqual([]);
  const geometry = [...result.computedGeometry.values()];
  expect(geometry.flatMap(row => row.kind === "line" && row.name === "Outside" ? [row.end.x] : []), backend).toEqual([5, 108]);
  expect(geometry.flatMap(row => row.kind === "line" && row.name === "Rim" ? [row.start.y] : []), backend).toEqual([2, 0]);
  expect(geometry.filter(row => row.name === "Joined"), backend).toHaveLength(1);
};

it("omitting colors skips a nested group's edge and join but keeps outside geometry", async () => {
  await withProductionEvaluation(optionalColorSource, verifyOptionalColor);
});

it("places a directly imported optional-color Module in formal output without reinstating the inactive group", async () => {
  const tmp = mkdtempSync(join(tmpdir(), "nui-conditional-recipe-"));
  try {
    const boundary = optionalColorSource.indexOf("instance Omitted");
    writeFileSync(join(tmp, "parts.nui"), optionalColorSource.slice(0, boundary).replace("module Bang", "export module Bang"));
    const root = join(tmp, "root.nui");
    writeFileSync(root, [
      "nui 1", 'import "./parts.nui" as parts', "namespace SheetGeometry {",
      ...optionalColorSource.slice(boundary).trim().split("\n").map(line => "  " + line.replace("= Bang(", "= parts::Bang(")),
      "}", "group SheetSet = SheetGeometry::*", "layout Sheet {", "  place SheetSet(at: (0, 0))", "}",
      "svg Vector(layout: Sheet, layers: [default], margin: 0)"
    ].join("\n"));
    const normalizedSource = readFileSync(root, "utf8");
    const documentId = documentIdFromHost(pathToFileURL(root).href);
    const graph = await buildMultiDocumentImportGraph({
      root: { kind: "root-current", documentId, normalizedSource, sourceRevision: 1 },
      stagedAuthoredEndpoint: true,
      declarationContributors: [moduleDeclarationContributor],
      loader: { loadSavedDependency: (_importer, path) => {
        if (path !== "./parts.nui") return Promise.resolve({ status: "failed", reason: "missing" });
        const file = join(tmp, "parts.nui");
        return Promise.resolve({ status: "loaded", snapshot: {
          kind: "dependency-saved",
          documentId: documentIdFromHost(pathToFileURL(file).href),
          savedSourceFingerprint: savedSourceFingerprintFromHost("saved-parts-1"),
          normalizedSource: readFileSync(file, "utf8")
        } });
      } }
    });
    const rootArtifact = graph.nodes.get(documentId)!.artifact;
    const compiled = compileDslDocument(normalizedSource, {
      sourcePurpose: "formal-output", preparsed: rootArtifact.parsed, sourceRevision: 1,
      assignedStatementIds: rootArtifact.statementIdByStatementIndex, stagedRootScalarReferenceRoles: true,
      moduleRuntimeContext: createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph, { stagedRootScalarReferenceRoles: true }))
    });
    expect(compiled.diagnostics).toEqual([]);
    if (!compiled.document || !compiled.statementMap || compiled.majorVersion === null) throw new Error("Missing saved Module graph");
    const document = { ...compiled, document: compiled.document, statementMap: compiled.statementMap, majorVersion: compiled.majorVersion };
    await withProductionEvaluation(document, (result, backend) => {
      verifyOptionalColor(result, backend);
      const output = document.document.svgOutputs[0]!;
      const plan = buildOutputPlan({ compiledDocument: document, output, evaluation: result });
      expect(plan.empty, backend).toBe(false);
      expect(plan.drawables, backend).toHaveLength(5);
      expect(plan.drawables.flatMap(row => row.name === "Outside" && row.kind === "line"
        ? [row.end.x - row.start.x] : []), backend).toEqual([5, 8]);
      expect(plan.drawables.filter(row => row.name === "Joined"), backend).toHaveLength(1);
    });
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});


it("executes exactly one nested then/else transformation chain for each instance", async () => {
  const source = `nui 1
module Chain(dx: number, use_end: boolean = false, extend_more: boolean = true) {
  line L = segment(start: (dx, 0), end: (dx + 5, 0))
  if (use_end) {
    if (extend_more) {
      extend L#end(to: (dx + 9, 0))
    }
  } else {
    move L(from: (0, 0), to: (3, 0))
  }
}
instance Omitted = Chain(dx: 0)
instance Then = Chain(dx: 20, use_end: true)
instance Neither = Chain(dx: 40, use_end: true, extend_more: false)
`;
  await withProductionEvaluation(source, (result, backend) => {
    expect(result.errors, backend).toEqual([]);
    expect(result.geometryValueErrors, backend).toEqual([]);
    const endpoints = [...result.computedGeometry.values()].flatMap(row => row.kind === "line"
      ? [[row.start.x, row.end.x]] : []);
    expect(endpoints, backend).toEqual([[3, 8], [20, 29], [40, 45]]);
  });
});

it("does not publish a successful stage when the condition itself fails", async () => {
  const source = `nui 1
module M(d: number = 0) {
  line L = segment(start: (5, 0), end: (5, 8))
  if (d / d > 0) {
    reverse L()
  } else {
    reverse L()
  }
  const Captured: line = L
  line Read = from(source: Captured)
}
instance Off = M()
`;
  await withProductionEvaluation(source, (result, backend) => {
    expect([...result.computedGeometry.values()].some(row => row.name === "Read"), backend).toBe(false);
    expect(result.errors.some(error => error.elementName === "Read"), backend).toBe(true);
    expect([...result.conditionEvaluationTraces?.values() ?? []].map(trace => trace.finalEvaluation), backend)
      .toMatchObject([{ status: "error", issueCode: "evaluation-divide-by-zero" }]);
  });
});

it.each(["root", "group", "example"] as const)("#2833 compares omitted colors in value and statement if (%s)", async owner => {
  const instances = [
    "instance Neither = Bang(dx: 0)",
    'instance BangOnly = Bang(dx: 10, color_bang: "#000000")',
    'instance RimOnly = Bang(dx: 20, color_rim: "#FFFFFF")',
    'instance Both = Bang(dx: 30, color_bang: "#000000", color_rim: "#FFFFFF")'
  ];
  const placement = owner === "root" ? instances : [
    owner === "group" ? "namespace Sheet {" : "example {", ...instances, "}"
  ];
  const typed = `nui 1
module Bang(dx: number, color_bang: string?, color_rim: string?) {
  const absent: string? = none
  const preferred: number = if (color_bang != absent) { 1 } else {
    if (absent == color_rim) { 0 } else { 2 }
  }
  point Choice = coordinate(x: dx, y: preferred)
  if (color_bang != absent || color_rim != absent) {
    namespace colored {
      point Painted = coordinate(x: dx, y: preferred)
    }
  }
}
${placement.join("\n")}
`;
  const direct = typed.replace("  const absent: string? = none\n", "").replaceAll("absent", "(none)");
  for (const source of [direct, typed]) {
    await withProductionEvaluation(source, (result, backend) => {
      expect(result.errors, backend).toEqual([]);
      expect(result.geometryValueErrors, backend).toEqual([]);
      const points = (name: string) => [...result.computedGeometry.values()].flatMap(row =>
        row.kind === "point" && row.name === name ? [[row.x, row.y]] : []);
      expect(points("Choice"), backend).toEqual([[0, 0], [10, 1], [20, 2], [30, 1]]);
      expect(points("Painted"), backend).toEqual([[10, 1], [20, 2], [30, 1]]);
    });
  }
});

it("#2833 evaluates only the reached logical RHS and selected Group", async () => {
  const source = (active: boolean) => `nui 1
const Absent: number? = none
const Present: number? = 4
point Or = coordinate(x: if (${active ? "Absent != none or" : "Present != none ||"} 1 / 0 > 0) { 101 } else { 102 }, y: 0)
point And = coordinate(x: if (${active ? "none != Present and" : "none != Absent &&"} 1 / 0 > 0) { 201 } else { 202 }, y: 0)
if (${active ? "Present" : "Absent"} != none) {
  namespace Conditional {
    point GroupFailure = coordinate(x: 1 / 0, y: 0)
  }
}
`;
  for (const active of [false, true]) {
    await withProductionEvaluation(source(active), (result, backend) => {
      const points = [...result.computedGeometry.values()].flatMap(row =>
        row.kind === "point" ? [[row.name, row.x]] : []);
      expect(points, backend).toEqual(active ? [] : [["Or", 101], ["And", 202]]);
      expect(result.errors.map(item => item.elementName).sort(), backend)
        .toEqual(active ? ["And", "GroupFailure", "Or"] : []);
    });
  }
});

const generatedMirrorAxisSource = (axis1: string, axis2: string) => `nui 1
module M(dx: number, apply: boolean) {
  for i in range(min: 1, max: 2, step: 1) {
    point A = coordinate(x: dx + 20 * i, y: 0)
    point B = coordinate(x: dx + 20 * i, y: 10)
    line L = segment(start: (dx + 20 * i + 5, 0), end: (dx + 20 * i + 5, 8))
    if (apply) {
      mirrorMove L(axis1: ${axis1}, axis2: ${axis2})
    }
    reverse L()
  }
}
instance First = M(dx: 0, apply: true)
instance Second = M(dx: 100, apply: true)
instance Skipped = M(dx: 200, apply: false)
`;

it.each([
  ["both referenced", "A", "B"],
  ["first referenced", "A", "(dx + 20 * i, 10)"],
  ["second referenced", "(dx + 20 * i, 0)", "B"],
  ["coordinate control", "(dx + 20 * i, 0)", "(dx + 20 * i, 10)"]
])("#2811 mirrors the correct generated line with the %s and preserves the skipped stage", async (_name, axis1, axis2) => {
  await withProductionEvaluation(generatedMirrorAxisSource(axis1, axis2), (result, backend) => {
    expect(result.errors, backend).toEqual([]);
    expect(result.geometryValueErrors, backend).toEqual([]);
    const geometry = [...result.computedGeometry.values()];
    const lines = geometry.filter(g => g.kind === "line");
    expect(lines.map(g => [g.start.x, g.start.y, g.end.x, g.end.y]), backend).toEqual(
      [15, 35, 115, 135, 225, 245].map(x => [x, 8, x, 0])
    );
    expect(new Set(lines.map(g => g.elementId)).size, backend).toBe(6);
    const points = geometry.filter(g => g.kind === "point");
    expect(points.map(g => [g.x, g.y]), backend).toEqual(
      [20, 40, 120, 140, 220, 240].flatMap(x => [[x, 0], [x, 10]])
    );
  });
});

it("#2811 keeps authored axis points outside the generated frame", async () => {
  const localAxes = [
    "    point A = coordinate(x: dx + 20 * i, y: 0)",
    "    point B = coordinate(x: dx + 20 * i, y: 10)"
  ].join("\n");
  const source = generatedMirrorAxisSource("A", "B").replace(`\n${localAxes}`, "").replace(
    "  for i in range",
    "  point A = coordinate(x: dx, y: 0)\n  point B = coordinate(x: dx, y: 10)\n  for i in range"
  );
  await withProductionEvaluation(source, (result, backend) => {
    expect(result.errors, backend).toEqual([]);
    const xs = [...result.computedGeometry.values()].flatMap(g => g.kind === "line" ? [g.start.x] : []);
    expect(xs, backend).toEqual([-25, -45, 75, 55, 225, 245]);
  });
});

it("#2811 still rejects a missing axis declaration in the current lexical scope", () => {
  const result = compileFreshCanonicalText(generatedMirrorAxisSource("Missing", "B"), true);
  expect(result.diagnostics.some(d => d.severity === "error" &&
    d.code === "module-undefined-geometry-reference" && d.message.includes("Missing"))).toBe(true);
});

it("#2811 still diagnoses a collapsed generated axis only in active branches", async () => {
  const source = generatedMirrorAxisSource("A", "B").replace(
    "point B = coordinate(x: dx + 20 * i, y: 10)", "point B = coordinate(x: dx + 20 * i, y: 0)"
  );
  await withProductionEvaluation(source, (result, backend) => {
    expect(result.errors.filter(e => e.elementName === "mirrorMove"), backend).toHaveLength(4);
    const lines = [...result.computedGeometry.values()].filter(g => g.kind === "line");
    expect(lines.map(g => [g.start.x, g.start.y, g.end.y]), backend).toEqual(
      [25, 45, 125, 145, 225, 245].map(x => [x, 8, 0])
    );
  });
});
