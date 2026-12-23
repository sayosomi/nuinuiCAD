// @vitest-environment node
import { canonicalRegressionSource } from "../../test/canonicalRegressionSource";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { describe, expect, it, beforeAll, afterAll, vi } from "vitest";
import { compileFreshCanonicalText } from "@nuinuicad/nui-language/document";
import { evaluateElementsReference } from "../geometry/evaluationEngine";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";
import { prepareRustEvaluation } from "../geometry/rustEvaluationRunner";
import { evaluationPayloadToResult, type EvaluationPayload } from "../geometry/evaluationPayload";
import { buildOutputPlan, evaluateOutputPlan, outputDrawableBounds, type OutputJoiningLabel, type OutputPlan } from "./outputCore";

const root = "test/fixtures/issue-1456/";

type Frozen = { id: string; variant: string; source: string; elementIds?: Record<string, string>; evaluatedIds?: string[]; drawableIds?: string[]; expected: Record<string, unknown> };
const cases: Frozen[] = JSON.parse(readFileSync(`${root}cases.json`, "utf8"));
const unitOrder = (id: string) => createHash("sha256").update(`1456:${id}`).digest("hex");
const executionCases = [...cases].sort((a, b) => unitOrder(a.id).localeCompare(unitOrder(b.id)));
const rust = process.env.ISSUE1456_RUST === "1";
const evidence = process.env.ISSUE1456_EVIDENCE;
const compile = (c: Frozen) => {
  const canonical = canonicalRegressionSource(c.source);
  const endpoint = (c.id === "O5" || c.id === "R1") && c.variant === "forward" ? "Later.start"
    : c.id === "R2" && c.variant === "generated-order" ? "First.end"
    : null;
  const source = endpoint ? canonical.replace(`start: ${endpoint},`, `start: ${endpoint.replace(".", "#")},`) : canonical;
  if (endpoint) expect(source).not.toBe(canonical);
  const result = compileFreshCanonicalText(source, endpoint ? true : undefined);
  if (result.status === "fatal") throw new Error(JSON.stringify(result.diagnostics));
  expect(result.doc.diagnostics.filter(d => d.severity === "error"), `${c.id}/${c.variant} compiler`).toEqual([]);
  return result.doc;
};
// Compare independent frozen numeric values, never outputDrawableBounds or planner-derived expectations.
const agrees = (actual: unknown, expected: unknown, path = "root"): void => {
  if (typeof expected === "number") {
    expect(typeof actual, path).toBe("number");
    expect(Math.abs((actual as number) - expected), path).toBeLessThan(1e-8);
  } else if (Array.isArray(expected)) {
    expect(Array.isArray(actual), path).toBe(true);
    expect((actual as unknown[]).length, path).toBe(expected.length);
    expected.forEach((x, i) => agrees((actual as unknown[])[i], x, `${path}[${i}]`));
  } else if (expected && typeof expected === "object") {
    for (const [key, value] of Object.entries(expected)) agrees((actual as Record<string, unknown>)?.[key], value, `${path}.${key}`);
  } else expect(actual, path).toEqual(expected);
};
const projected = (plan: OutputPlan) => ({
  drawables: plan.drawables,
  placements: plan.placements.map(p => ({ ...p, target: undefined })),
  renderedBounds: plan.renderedBounds, bounds: plan.bounds, svg: plan.svg,
  contentOrigin: plan.rustPayload.kind === "svg" ? plan.rustPayload.contentOrigin : undefined,
  print: plan.print && { ...plan.print, pages: plan.print.pages.map(p => ({ ...p, guides: p.guides.map(g => ({ ...g, label: g.label ?? null })) })) }
});
const archivedIdentity = new Map<Frozen,Map<string,string>>();
const archiveId=(c:Frozen,id:string)=>archivedIdentity.get(c)?.get(id)??id;
const archiveValue=(c:Frozen,value:unknown):unknown=>typeof value==="string"?archiveId(c,value):
  Array.isArray(value)?value.map(v=>archiveValue(c,v)):value&&typeof value==="object"?
  Object.fromEntries(Object.entries(value).map(([key,v])=>[key,archiveValue(c,v)])):value;
const check = (plan: OutputPlan, c: Frozen) => {
  const expectedOutput = fixedOriginExpected(c);
  const { critical: _critical, criticalLineBaselines: _criticalLineBaselines, placements, error: _error, ...expected } = expectedOutput;
  void _critical; void _criticalLineBaselines; void _error;
  agrees(archiveValue(c,projected(plan)), expected);
  if (c.id === "O7") {
    const lineCorners = expectedOutput.critical as { x: number; y: number }[];
    const lineBaselines = expectedOutput.criticalLineBaselines as { x: number; y: number }[];
    const expectedText = (expectedOutput.drawables as Record<string, unknown>[])[0]!;
    const expectedWidths = expectedText.lineWidthsMm as number[];
    const expectedAdvances = expectedText.lineAdvancesMm as number[][];
    const expectedLines = (expectedText.text as string).replace(/\r\n?/g, "\n").split("\n");
    const minX = Math.min(...lineCorners.map(({ x }) => x));
    const minY = Math.min(...lineCorners.map(({ y }) => y));
    const maxX = Math.max(...lineCorners.map(({ x }) => x));
    const maxY = Math.max(...lineCorners.map(({ y }) => y));
    const text = plan.drawables[0];
    expect(text?.kind).toBe("text");
    if (text?.kind === "text") {
      agrees(outputDrawableBounds(text), {
        minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY
      }, "O7 independently transformed rendered bounds");
      for (const [lineIndex, line] of expectedLines.entries()) {
        const corners = lineCorners.slice(lineIndex * 4, lineIndex * 4 + 4);
        const lineMinX = Math.min(...corners.map(({ x }) => x));
        const lineMinY = Math.min(...corners.map(({ y }) => y));
        const lineMaxX = Math.max(...corners.map(({ x }) => x));
        const lineMaxY = Math.max(...corners.map(({ y }) => y));
        agrees(outputDrawableBounds({
          ...text,
          text: line,
          anchor: lineBaselines[lineIndex]!,
          widthMm: expectedWidths[lineIndex]!,
          lineWidthsMm: [expectedWidths[lineIndex]!],
          lineAdvancesMm: [expectedAdvances[lineIndex]!]
        }), {
          minX: lineMinX,
          minY: lineMinY,
          maxX: lineMaxX,
          maxY: lineMaxY,
          width: lineMaxX - lineMinX,
          height: lineMaxY - lineMinY
        }, `O7 independently transformed line ${lineIndex} region bounds`);
      }
    }
  }
  for (const [i, p] of (placements as Record<string, unknown>[]).entries()) {
    const { target, ...transform } = p;
    agrees(archiveValue(c,plan.placements[i]), transform);
    const placed=plan.placements[i];
    expect(placed.geometrySetTarget?.reference ?? archiveId(c,placed.groupId!)).toBe(
      placed.geometrySetTarget?String(target).replace(/([^:]+)$/,"$1_geometry"):c.elementIds![String(target).split("::").at(-1)!]
    );
    expect(plan.placements[i].drawables.map(d => archiveId(c,d.elementId))).toEqual(
      c.drawableIds!.slice(i * plan.placements[i].drawables.length, (i + 1) * plan.placements[i].drawables.length)
    );
  }
  expect(new Set(plan.placements.map(p => p.id)).size).toBe(plan.placements.length);
  agrees(plan.rustPayload.bounds, expectedOutput.renderedBounds);
  expect(plan.rustPayload.drawables).toEqual(plan.drawables);
  if (plan.rustPayload.kind === "svg") agrees(plan.rustPayload, { widthMm: plan.svg!.widthMm, heightMm: plan.svg!.heightMm, contentOrigin: expectedOutput.contentOrigin });
  else {
    agrees(plan.rustPayload.paper, { widthMm: plan.print!.paperWidthMm, heightMm: plan.print!.paperHeightMm });
    agrees(plan.rustPayload.stride, { x: plan.print!.strideXmm, y: plan.print!.strideYmm });
    expect(plan.rustPayload.pages).toEqual(plan.print!.pages);
  }
};
type FrozenPrintExpectation = {
  paperWidthMm: number;
  paperHeightMm: number;
  overlapMm: number;
  strideXmm: number;
  strideYmm: number;
  columns: number;
  rows: number;
  pages: {
    index: number;
    column: number;
    row: number;
    origin: { x: number; y: number };
    guides: { axis: "vertical" | "horizontal"; positionMm: number; label: OutputJoiningLabel | null }[];
  }[];
};
const fixedOriginExpected = (c: Frozen): Record<string, unknown> => {
  const expected = structuredClone(c.expected);
  if (c.id === "O7") {
    const label = c.source.match(/text Label = label\(text: ("(?:\\.|[^"])*"), anchor: \(([-\d.]+), ([-\d.]+)\), size: ([\d.]+)\)/);
    const originSource = c.source.match(/point Origin = coordinate\(x: ([-\d.]+), y: ([-\d.]+)\)/);
    const place = c.source.match(/place @G\(origin: @G::Origin, at: \(([-\d.]+), ([-\d.]+)\), scale: ([\d.]+), angle: ([-\d.]+), mirror: (true|false)\)/);
    if (!label || !originSource || !place) throw new Error("O7 authored text/place inputs are missing from the frozen fixture");
    const text = JSON.parse(label[1]!) as string;
    const authoredAnchor = { x: Number(label[2]), y: Number(label[3]) };
    const authoredSize = Number(label[4]);
    const origin = { x: Number(originSource[1]), y: Number(originSource[2]) };
    const at = { x: Number(place[1]), y: Number(place[2]) };
    const scale = Number(place[3]);
    const angleDeg = Number(place[4]);
    const mirror = place[5] === "true";
    const rotateLocal = (point: { x: number; y: number }, anchor: { x: number; y: number }) => {
      const radians = angleDeg * Math.PI / 180;
      const localX = point.x * (mirror ? -1 : 1);
      return {
        x: anchor.x + localX * Math.cos(radians) - point.y * Math.sin(radians),
        y: anchor.y + localX * Math.sin(radians) + point.y * Math.cos(radians)
      };
    };
    const transformPlace = (point: { x: number; y: number }) => {
      const localX = (point.x - origin.x) * scale * (mirror ? -1 : 1);
      const localY = (point.y - origin.y) * scale;
      const radians = angleDeg * Math.PI / 180;
      return {
        x: at.x + localX * Math.cos(radians) - localY * Math.sin(radians),
        y: at.y + localX * Math.sin(radians) + localY * Math.cos(radians)
      };
    };
    const fontSizeMm = authoredSize * scale;
    const firstBaseline = transformPlace({ x: authoredAnchor.x, y: authoredAnchor.y - authoredSize * 0.8 });
    const lines = text.replace(/\r\n?/g, "\n").split("\n");
    const lineAdvancesMm = lines.map((line) => [...line].map((character) => {
      if (/\p{Mark}/u.test(character)) return 0;
      return (character.codePointAt(0)! > 0x2e80 ? 1 : 0.62) * fontSizeMm;
    }));
    const lineWidthsMm = lineAdvancesMm.map((advances) => advances.reduce((sum, advance) => sum + advance, 0));
    const lineHeightMm = fontSizeMm * 1.2;
    const lineBaselines = lines.map((_, index) => rotateLocal({ x: 0, y: -index * lineHeightMm }, firstBaseline));
    const lineCorners = lineWidthsMm.flatMap((width, index) => {
      const baselineOffsetY = -index * lineHeightMm;
      return [
        { x: 0, y: baselineOffsetY - fontSizeMm * 0.2 },
        { x: width, y: baselineOffsetY - fontSizeMm * 0.2 },
        { x: 0, y: baselineOffsetY + fontSizeMm * 0.8 },
        { x: width, y: baselineOffsetY + fontSizeMm * 0.8 }
      ].map((point) => rotateLocal(point, firstBaseline));
    });
    // O7 has two nonempty two-character rows. Their SVG-only width is
    // 2em even for ASCII AB; the old logical widths above remain the
    // oracle for each drawable. Transform the SVG guard before union.
    expect(lines).toEqual(["AB", "日本"]);
    const svgCorners = lineCorners.concat(lines.flatMap((_, row) => {
      const y = -row * lineHeightMm;
      return [-0.25 * fontSizeMm, 2.25 * fontSizeMm].flatMap(x =>
        [y - 0.45 * fontSizeMm, y + 1.05 * fontSizeMm].map(localY =>
          rotateLocal({ x, y: localY }, firstBaseline)));
    }));
    const minX = Math.min(...svgCorners.map((point) => point.x));
    const minY = Math.min(...svgCorners.map((point) => point.y));
    const maxX = Math.max(...svgCorners.map((point) => point.x));
    const maxY = Math.max(...svgCorners.map((point) => point.y));
    const bounds = { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY };
    const drawable = (expected.drawables as Record<string, unknown>[])[0]!;
    Object.assign(drawable, {
      anchor: firstBaseline,
      fontSizeMm,
      widthMm: Math.max(...lineWidthsMm),
      lineWidthsMm,
      lineAdvancesMm,
      lineHeightMm
    });
    expected.renderedBounds = bounds;
    expected.bounds = bounds;
    expected.svg = {
      widthMm: bounds.width,
      heightMm: bounds.height,
      viewBox: { x: 0, y: 0, width: bounds.width, height: bounds.height }
    };
    expected.contentOrigin = { x: minX, y: minY };
    expected.critical = lineCorners;
    expected.criticalLineBaselines = lineBaselines;
  }
  const frozenPrint = expected.print as FrozenPrintExpectation | null | undefined;
  if (!frozenPrint) return expected;
  const bounds = expected.renderedBounds as { maxX: number; maxY: number };
  const strideXmm = frozenPrint.paperWidthMm - 2 * frozenPrint.overlapMm;
  const strideYmm = frozenPrint.paperHeightMm - 2 * frozenPrint.overlapMm;
  const columns = Math.max(1, Math.ceil(bounds.maxX / strideXmm));
  const rows = Math.max(1, Math.ceil(bounds.maxY / strideYmm));
  // Every frozen print case in this matrix has a single page under the
  // fixed-origin rule. Its local guide positions stay fixed and no neighbor
  // exists to receive a joining label.
  expect(columns, `${c.id}/${c.variant} independent fixed-origin columns`).toBe(1);
  expect(rows, `${c.id}/${c.variant} independent fixed-origin rows`).toBe(1);
  const guides = frozenPrint.pages[0]!.guides.map(guide => ({ ...guide, label: null }));
  expected.print = {
    ...frozenPrint,
    strideXmm,
    strideYmm,
    columns,
    rows,
    pages: [{ index: 0, column: 0, row: 0, origin: { x: -frozenPrint.overlapMm, y: -frozenPrint.overlapMm }, guides }]
  } satisfies FrozenPrintExpectation;
  return expected;
};
// Deliberately corrupt copies of observed plans: each listed contract must reject a plausible fault.
const sensitivities = (plan: OutputPlan, c: Frozen) => {
  const detected: string[] = [];
  const reject = (name: string, fault: (copy: OutputPlan) => void) => {
    const copy = structuredClone(plan);
    fault(copy);
    expect(() => check(copy, c), name).toThrow();
    detected.push(name);
  };
  if (c.id === "O1") {
    reject("rotation before mirror", p => { if (p.drawables[0].kind === "line") p.drawables[0].start = { x: 53, y: -19 }; });
    reject("omitted half-stroke", p => { p.renderedBounds.minX += 25.4 / 96; });
  }
  if (c.id === "O2" && c.variant === "positive") reject("missing swept arc cardinal", p => {
    const [arc] = c.expected.drawables as { center: { y: number }; radius: number; startAngleDeg: number; sweepAngleDeg: number }[];
    const endpoints = [arc.startAngleDeg, arc.startAngleDeg + arc.sweepAngleDeg];
    p.renderedBounds.maxY = arc.center.y + arc.radius * Math.max(...endpoints.map(a => Math.sin(a * Math.PI / 180))) + 25.4 / 96;
  });
  if (c.id === "O4") reject("reversed joined segments", p => { if (p.drawables[0].kind === "joinedPath") p.drawables[0].segments.reverse(); });
  if (c.id === "O7") reject("lost text reflection", p => { if (p.drawables[0].kind === "text") p.drawables[0].mirrorX = false; });
  if (c.id === "O3") reject("endpoint-only cubic bounds", p => {
    const d = c.expected.drawables as { start: { x: number; y: number }; end: { x: number; y: number } }[];
    p.renderedBounds.maxY = Math.max(d[0].start.y, d[0].end.y) + 25.4 / 96;
  });
  if (c.id === "O6") {
    reject("excluded layer drawable leakage", p => { p.drawables.push(structuredClone(p.drawables[0])); });
    reject("physical stroke scaled twice", p => { const d = p.drawables[0]; if (d.kind !== "text") d.stroke.widthMm *= 3; });
  }
  if (c.id === "O8") {
    reject("margin omitted from dimensions", p => { p.svg!.widthMm -= 14; });
    reject("margin omitted from content origin", p => { if (p.rustPayload.kind === "svg") p.rustPayload.contentOrigin.x += 7; });
  }
  if (c.id === "O9" && c.variant.endsWith("crossing")) reject("extra fixed-origin page", p => {
    p.print!.columns += 1;
    p.print!.pages.push(structuredClone(p.print!.pages[0]!));
  });
  if (c.id === "O10" && c.variant.endsWith("overlap10")) {
    reject("shifted fixed first-page origin", p => { p.print!.pages[0].origin.x += 1; });
    reject("single-inset overlap stride", p => { p.print!.strideXmm += 10; });
    reject("orphaned joining label", p => {
      const previousNeighborLabel = (c.expected.print as FrozenPrintExpectation).pages[0]!.guides[1]!.label;
      if (!previousNeighborLabel || typeof previousNeighborLabel !== "object") throw new Error("missing frozen label sensitivity");
      p.print!.pages[0]!.guides[1]!.label = structuredClone(previousNeighborLabel);
    });
    reject("misplaced inset guide", p => { p.print!.pages[0].guides[1].positionMm += 1; });
    const pr = plan.print!;
    expect(pr.pages).toHaveLength(1);
    expect(pr.pages[0]!.guides.map(guide => guide.label ?? null)).toEqual([null, null, null, null]);
    for (const page of pr.pages) {
      if (page.column < pr.columns - 1) {
        const neighbor = pr.pages[page.index + 1];
        expect(page.origin.x + page.guides[1].positionMm).toBeCloseTo(neighbor.origin.x + neighbor.guides[0].positionMm, 10);
        expect(page.guides[1].label!.text).toBe(neighbor.guides[0].label!.text);
      }
      if (page.row < pr.rows - 1) {
        const neighbor = pr.pages[page.index + pr.columns];
        expect(page.origin.y + page.guides[3].positionMm).toBeCloseTo(neighbor.origin.y + neighbor.guides[2].positionMm, 10);
        expect(page.guides[3].label!.text).toBe(neighbor.guides[2].label!.text);
      }
    }
  }
  return detected;
};
const date = vi.spyOn(Date, "now").mockReturnValue(1792886400000);
afterAll(() => date.mockRestore());
const compiled = new Map<Frozen, ReturnType<typeof compile>>();
beforeAll(() => {
  // Compile the entire frozen matrix before any observation, so identities also
  // remain deterministic when a single regression is selected with -t.
  for (const c of cases) {
    const doc = compile(c);
    const elements=doc.document.elements;
    const actualNames=new Set(elements.map(e=>e.name));
    const archivedNames=Object.entries(c.elementIds??{});
    const lost=archivedNames.filter(([name])=>!actualNames.has(name));
    expect(lost.every(([,id])=>id.startsWith("group-"))).toBe(true);
    expect([...actualNames].sort()).toEqual(archivedNames.filter(([name])=>actualNames.has(name)).map(([name])=>name).sort());
    archivedIdentity.set(c,new Map(elements.map(e=>[e.id,c.elementIds![e.name]!])));

    compiled.set(c, doc);
  }
  if (rust) execFileSync("cargo", ["build", "--quiet", "--manifest-path", "rust-evaluator/Cargo.toml", "--example", "evaluate_fixture"], { timeout: 120000, stdio: "inherit" });
}, 125000);

describe("Issue 1456 frozen compound physical output matrix", () => {
  for (const c of executionCases) it(`${c.id}/${c.variant}`, async () => {
    const doc = compiled.get(c)!;
    const output = doc.document.svgOutputs[0] ?? doc.document.printOutputs[0];
    const opts = buildEvaluationOptions({ compiledDocument: doc, evaluationLimitIndex: doc.document.evaluationLimitIndex });
    const ts = evaluateElementsReference(doc.document.elements, opts);
    expect(ts.errors).toEqual([]);
    const identities=archivedIdentity.get(c)!;
    for(const row of ts.forGroupGeneratedRows??[]){
      const template=identities.get(row.templateElementId);
      expect(template).toBeDefined();
      const path=row.occurrencePath.map(step=>{
        const owner=identities.get(step.templateForGroupId);
        expect(owner).toBeDefined();
        return `${owner}:${step.iterationIndex}`;
      }).join("@");
      const archived=`${template}@${path}`;
      expect(c.evaluatedIds).toContain(archived);
      expect([...identities.values()]).not.toContain(archived);
      identities.set(row.generatedElementId,archived);
    }
    expect([...ts.computedGeometry.keys()].map(id=>archiveId(c,id)).sort()).toEqual([...c.evaluatedIds!].sort());
    const prepared = prepareRustEvaluation(doc.document.elements, opts);
    const observations: Record<string, unknown>[] = [];
    const failures: string[] = [];
    for (const engine of rust && prepared.rustEligible ? ["TS", "Rust"] : ["TS"]) {
      const evaluation = engine === "TS" ? ts : evaluationPayloadToResult(JSON.parse(execFileSync(
        "rust-evaluator/target/debug/examples/evaluate_fixture", [],
        { input: JSON.stringify(prepared.input), encoding: "utf8", timeout: 30000, maxBuffer: 8 * 1024 * 1024 }
      )) as EvaluationPayload);
      expect(evaluation.errors).toEqual([]);
      if (c.id === "O6") {
        const commonOptions = buildEvaluationOptions({ compiledDocument: doc, evaluationLimitIndex: doc.document.evaluationLimitIndex });
        const commonPrepared = prepareRustEvaluation(doc.document.elements, commonOptions);
        expect(commonPrepared.rustEligible).toBe(true);
        const common = engine === "TS" ? evaluateElementsReference(doc.document.elements, commonOptions) : evaluationPayloadToResult(JSON.parse(execFileSync(
          "rust-evaluator/target/debug/examples/evaluate_fixture", [],
          { input: JSON.stringify(commonPrepared.input), encoding: "utf8", timeout: 30000, maxBuffer: 8 * 1024 * 1024 }
        )) as EvaluationPayload);
        expect(common.errors).toEqual([]);
        expect(common.computedGeometry).toEqual(evaluation.computedGeometry);
        const hiddenId = doc.document.elements.find(e=>e.name==="HiddenEdge")!.id;
        expect(evaluation.computedGeometry.get(hiddenId)).toMatchObject({ kind: "line", start: { x: -1000, y: -1000 }, end: { x: 1000, y: 1000 } });
        expect(common.effectiveVisibleElementIds!.has(hiddenId)).toBe(true);
        expect(evaluation.effectiveVisibleElementIds!.has(hiddenId)).toBe(true);
      }
      expect([...evaluation.computedGeometry.keys()].map(id=>archiveId(c,id)).sort()).toEqual([...c.evaluatedIds!].sort());
      let plan: OutputPlan | undefined; let error: string | undefined;
      try { plan = await evaluateOutputPlan({ compiledDocument: doc, output, evaluate: () => evaluation }); }
      catch (e) { error = String(e); }
      observations.push({ engine, rustEligible: prepared.rustEligible, sourceGeometry: [...evaluation.computedGeometry], plan, error });
      try {
        if (c.expected.error) expect(error).toContain(String(c.expected.error));
        else {
          expect(error).toBeUndefined();
          check(plan!, c);
          observations.at(-1)!.sensitivity = sensitivities(plan!, c);
          expect(buildOutputPlan({ compiledDocument: doc, output, evaluation })).toEqual(plan);
          if (["O5", "R1", "R2"].includes(c.id)) {
            const reordered = { ...evaluation, computedGeometry: new Map([...evaluation.computedGeometry].reverse()) };
            expect(buildOutputPlan({ compiledDocument: doc, output, evaluation: reordered })).toEqual(plan);
          }
        }
      } catch (e) { failures.push(`${engine}: ${String(e)}`); }
    }
    if (evidence) writeFileSync(`${evidence}/${c.id}-${c.variant}.json`, JSON.stringify({ id: c.id, variant: c.variant, observations, failures }, null, 2) + "\n");
    expect(failures).toEqual([]);
  }, 65000);
});
