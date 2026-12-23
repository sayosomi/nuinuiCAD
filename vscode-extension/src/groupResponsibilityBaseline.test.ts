import { describe, expect, inject, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { setupNative } from "./extensionReferencePickNativeFixture";
import { sourceReferenceText } from "../../src/model/moduleSemanticCandidateBoundary";
import { buildEvaluationOptions } from "../../src/geometry/productionEvaluationContext";
import { evaluateElementsReference } from "../../src/geometry/evaluationEngine";
import { evaluationPayloadToResult } from "../../src/geometry/evaluationPayload";
import { buildOutputPlan } from "../../src/output/outputCore";
import { projectCanvasLayerPresentation } from "../../src/model/canvasLayerPresentation";
import { effectiveCanvasVisibleElementIds } from "../../src/geometry/canvasDrawingBounds";
import { queryRuntimeDeclarationFacts } from "@nuinuicad/nui-language/workspace";
import { runtimeTemplateIdsByGeneratedId } from "../../src/model/runtimeOccurrence";
import { runtimeDescendantIds, queryDslCanvasSourceDefinitionQualified } from "@nuinuicad/nui-language";
import { RustEvaluationProcess } from "../../src/node/rustEvaluationProcess";
import { parsePdf } from "../../test/pdfArtifactInspector";

const root = readFileSync("test/fixtures/group-responsibility-baseline/root.nui", "utf8");
const library = readFileSync("test/fixtures/group-responsibility-baseline/lib.nui", "utf8");
const position = root.indexOf("start: P") + "start: ".length;
const expected = [
  { name: "RootLine", x: 51, y: 52, depth: 0 },
  { name: "One", x: 1, y: 2, depth: 1 },
  { name: "Two", x: 2, y: 4, depth: 2 },
  { name: "Three", x: 3, y: 6, depth: 3 },
  { name: "Four", x: 4, y: 8, depth: 4 },
  { name: "Edge", x: 5, y: 12, depth: 2 },
  { name: "Edge", x: 5, y: 14, depth: 2 }
];

describe("#2963 existing Group behavior across Source and drawing owners", () => {
  it("matches a hand-authored declaration and coordinate oracle through registered Host, real Rust, Canvas and formal outputs", async () => {
    await setupNative(root, position, "P", async ({ currentCompleted, rust, run, replies, emit, pickListenerCount, waitForPickRetirement, patches, doc, savedPath }) => {
      const compiled = await currentCompleted(root);
      expect(compiled.diagnostics.filter(item => item.severity === "error")).toEqual([]);
      const elements = compiled.document.elements;
      const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined });
      const ts = evaluateElementsReference(elements, options);
      const actual = evaluationPayloadToResult(await rust.evaluate(elements, options));
      for (const evaluation of [ts, actual]) {
        expect(evaluation.errors).toEqual([]);
        const lines = [...evaluation.computedGeometry.values()].filter(geometry => geometry.kind === "line" && geometry.name !== "Hidden");
        expect(lines).toHaveLength(expected.length);
        for (const item of expected) {
          const geometry = lines.find(line => line.name === item.name && line.kind === "line" && line.start.y === item.y);
          expect(geometry).toMatchObject({
            kind: "line", start: { x: item.x, y: item.y }, end: { x: item.x + 10, y: item.y }
          });
        }
        const hidden = elements.find(element => element.name === "Hidden")!;
        const disabled = elements.find(element => element.name === "Disabled")!;
        expect(evaluation.computedGeometry.has(hidden.id)).toBe(true);
        expect(evaluation.effectiveVisibleElementIds?.has(hidden.id)).toBe(false);
        expect(evaluation.computedGeometry.has(disabled.id)).toBe(false);
        expect(evaluation.effectiveEnabledElementIds?.has(disabled.id)).toBe(false);
      }
      for (const item of expected.filter(item => item.name !== "Edge")) {
        const element = elements.find(element => element.name === item.name)!;
        const result = queryRuntimeDeclarationFacts(compiled, element.id);
        expect(result.status).toBe("ready");
        if (result.status !== "ready") throw Error("Missing declaration facts");
        expect(result.facts.lexicalScopes.filter(scope => scope.kind === "group")).toHaveLength(item.depth);
        expect(result.facts.owner.range.from).toEqual(root.indexOf(item.name + " ="));
        expect(queryDslCanvasSourceDefinitionQualified({
          source: compiled.moduleRuntimeContext!.graph.rootSource, compiled, runtimeElementId: element.id
        })).toEqual({
          source: result.facts.owner.source, sourceStatementIndex: result.facts.owner.statementIndex,
          range: { from: root.indexOf(item.name + " ="), to: root.indexOf(item.name + " =") + item.name.length }
        });
      }
      const edgeElements = elements.filter(element => element.name === "Edge");
      expect(edgeElements).toHaveLength(2);
      const edgeFacts = edgeElements.map(element => queryRuntimeDeclarationFacts(compiled, element.id));
      expect(edgeFacts.every(result => result.status === "ready")).toBe(true);
      if (edgeFacts[0]?.status !== "ready" || edgeFacts[1]?.status !== "ready") throw Error("Missing saved ownership");
      expect(edgeFacts[0].facts.owner.statement).toEqual(edgeFacts[1].facts.owner.statement);
      expect(edgeFacts[0].facts.owner.source.kind).toBe("dependency-saved");
      expect(edgeFacts[0].facts.owner.range.from).toBe(library.indexOf("Edge ="));
      expect(edgeFacts[0].facts.lexicalScopes.map(scope => scope.kind)).toEqual(["group", "group", "module", "root"]);
      expect(edgeElements[0]!.id).not.toEqual(edgeElements[1]!.id);
      const pattern = elements.find(element => element.name === "Pattern")!;
      const members = runtimeDescendantIds(elements, pattern.id);
      expect(members).toHaveLength(elements.length - 3); // root point, root line, Pattern itself
      const layer = projectCanvasLayerPresentation({ compiledDocument: compiled, elements, evaluation: actual });
      const visible = effectiveCanvasVisibleElementIds({ elements, evaluation: actual, canvasLayerPresentation: layer });
      expect(elements.filter(element => element.type === "line" && visible.has(element.id)).map(element => element.name))
        .toEqual(expected.map(item => item.name));
      const drafting = layer.layers.find(item => item.name === "drafting")!;
      const off = projectCanvasLayerPresentation({ compiledDocument: compiled, elements, evaluation: actual, hiddenLayerIds: new Set([drafting.id]) });
      expect(elements.filter(element => element.type === "line" && effectiveCanvasVisibleElementIds({
        elements, evaluation: actual, canvasLayerPresentation: off
      }).has(element.id)).map(element => element.name)).toEqual(["RootLine"]);

      const expectedPlaced = expected.slice(1).map(item => ({
        kind: "line", name: item.name, start: { x: item.x + 19, y: item.y + 28 },
        end: { x: item.x + 29, y: item.y + 28 }
      }));
      const svg = buildOutputPlan({ compiledDocument: compiled, output: compiled.document.svgOutputs[0]!, evaluation: actual });
      const pdf = buildOutputPlan({ compiledDocument: compiled, output: compiled.document.printOutputs[0]!, evaluation: actual });
      for (const evaluation of [ts, actual]) {
        for (const output of [...compiled.document.svgOutputs, ...compiled.document.printOutputs]) {
          const plan = buildOutputPlan({ compiledDocument: compiled, output, evaluation });
          expect(plan.drawables).toHaveLength(expectedPlaced.length);
          expect(plan.drawables).toMatchObject(expectedPlaced);
          expect(plan.drawables.map(item => item.kind === "text" ? null : item.stroke.colorHex)).toEqual(Array(6).fill("#123456"));
        }
      }
      const process = new RustEvaluationProcess(inject("rustStdioParityBinaryPath" as never) as string);
      try {
        const svgPath = join(savedPath, "..", "baseline.svg");
        const pdfPath = join(savedPath, "..", "baseline.pdf");
        expect(await process.exportOutput({ path: svgPath, payload: svg.rustPayload })).toEqual({ exported: true });
        expect(await process.exportOutput({ path: pdfPath, payload: pdf.rustPayload })).toEqual({ exported: true });
        const paths = [...new DOMParser().parseFromString(readFileSync(svgPath, "utf8"), "image/svg+xml").querySelectorAll("path")];
        expect(paths).toHaveLength(6);
        const round = (value: number) => Math.round(value * 1000) / 1000;
        const marginAndHalfStroke = 1 + 25.4 / 96;
        for (const [index, path] of paths.entries()) {
          const placed = expectedPlaced[index]!;
          const coords = path.getAttribute("d")!.match(/[-+]?(?:\d*\.\d+|\d+)/g)!.map(Number);
          expect(coords).toEqual([
            round(placed.start.x - 20 + marginAndHalfStroke), round(42 - placed.start.y + marginAndHalfStroke),
            round(placed.end.x - 20 + marginAndHalfStroke), round(42 - placed.end.y + marginAndHalfStroke)
          ]);
          expect(path.getAttribute("stroke")).toBe("#123456");
        }
        const pages = parsePdf(readFileSync(pdfPath)).pages;
        expect(pages).toHaveLength(1);
        const geometry = pages[0]!.ops.filter(op => ["m", "l", "S"].includes(op.op));
        expect(geometry.map(op => op.op)).toEqual(Array.from({ length: 6 }, () => ["m", "l", "S"]).flat());
        expect(pdf.print?.pages[0]?.origin).toEqual({ x: 0, y: 0 });
        for (let index = 0; index < 6; index++) {
          const start = geometry[index * 3]!.args as number[];
          const end = geometry[index * 3 + 1]!.args as number[];
          const placed = expectedPlaced[index]!;
          // The native PDF writer serializes points to 3 decimal places.
          expect(start).toEqual([round(placed.start.x * 72 / 25.4), round(placed.start.y * 72 / 25.4)]);
          expect(end).toEqual([round(placed.end.x * 72 / 25.4), round(placed.end.y * 72 / 25.4)]);
        }
      } finally { process.dispose(); }
      // A registered existing operation at a supported ordinary root slot.
      const idle = pickListenerCount();
      await run();
      const pick = await vi.waitFor(() => {
        const result = replies().findLast(message => message.type === "referencePickStartRequest")?.graphSnapshot?.result;
        if (result?.status !== "started") throw Error("Missing registered Pick");
        return result;
      });
      expect(pick.candidateReferences.some(reference => sourceReferenceText(reference, true) === "P")).toBe(true);
      const retired = waitForPickRetirement(idle);
      await emit(pick);
      await emit({ ...pick, status: "canceled" });
      await retired;
      expect(patches).toEqual([]);
      expect(doc.getText()).toBe(root);
    }, undefined, undefined, library);
  }, 30000);
  it("keeps if/for execution and generated template membership separate from declaration facts", async () => {
    const source = [
      "nui 1", "layer Draft", "point Root = coordinate(x: 0, y: 0)",
      "group Outer in Draft {", " group Inner {",
      "  if (true) {", "   for i in range(min: 1, max: 2, step: 1) {",
      "    point P = coordinate(x: i, y: 10 * i)", "   }",
      "  } else {", "   point Inactive = coordinate(x: 99, y: 99)", "  }", " }", "}"
    ].join("\n");
    await setupNative(source, source.indexOf("Root"), "Root", async ({ currentCompleted, rust }) => {
      const compiled = await currentCompleted(source);
      const elements = compiled.document.elements;
      const template = elements.find(element => element.name === "P")!;
      const inactive = elements.find(element => element.name === "Inactive")!;
      const group = elements.find(element => element.name === "Outer")!;
      expect(runtimeDescendantIds(elements, group.id)).toContain(template.id);
      expect(runtimeDescendantIds(elements, group.id)).toContain(inactive.id);
      const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined });
      const ts = evaluateElementsReference(elements, options);
      const native = evaluationPayloadToResult(await rust.evaluate(elements, options));
      for (const result of [ts, native]) {
        expect(result.errors).toEqual([]);
        const rows = result.forGroupGeneratedRows!.filter(row => row.templateElementId === template.id);
        expect(rows.map(row => row.occurrencePath.map(step => step.iterationIndex))).toEqual([[0], [1]]);
        expect(rows.map(row => result.computedGeometry.get(row.generatedElementId))).toMatchObject([
          { kind: "point", x: 1, y: 10 }, { kind: "point", x: 2, y: 20 }
        ]);
        expect(result.computedGeometry.has(inactive.id)).toBe(false);
        const templates = runtimeTemplateIdsByGeneratedId(result.forGroupGeneratedRows);
        expect(rows.map(row => templates.get(row.generatedElementId))).toEqual([template.id, template.id]);
        expect(new Set(rows.map(row => row.generatedElementId)).size).toBe(2);
        const layer = projectCanvasLayerPresentation({ compiledDocument: compiled, elements, evaluation: result });
        const draft = layer.layers.find(item => item.name === "Draft")!;
        const off = projectCanvasLayerPresentation({ compiledDocument: compiled, elements, evaluation: result, hiddenLayerIds: new Set([draft.id]) });
        const visible = effectiveCanvasVisibleElementIds({ elements, evaluation: result, canvasLayerPresentation: off });
        expect(rows.every(row => !visible.has(row.generatedElementId))).toBe(true);
      }
    });
  }, 30000);
});
