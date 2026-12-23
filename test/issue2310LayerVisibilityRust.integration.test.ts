import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { expect, inject, it } from "vitest";
import { compileFreshCanonicalText } from "@nuinuicad/nui-language/document";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { evaluationPayloadToResult, type EvaluationPayload } from "../src/geometry/evaluationPayload";
import { canvasPresentationEligibleElementIds } from "../src/geometry/canvasDrawingBounds";
import { buildRustEvaluationInput } from "../src/geometry/rustEvaluationInput";
import { canvasLayerVisibleElementIds, projectCanvasLayerPresentation } from "../src/model/canvasLayerPresentation";
import { buildOutputPlan } from "../src/output/outputCore";
import { fixtureFromSource, isRustEligibleFixture, optionsFor } from "./evaluationParitySupport";
import { parsePdf } from "./pdfArtifactInspector";

it.each([["#2310", false], ["#2403", true]] as const)(
  "%s applies Layer-only view settings to Canvas not actual Rust evaluation, SVG or PDF", (issue, byName) => {
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) {
    throw new Error(`${issue} requires its selection-aware immutable prebuilt evaluation_stdio`);
  }
  const temp = mkdtempSync(join(tmpdir(), `nui-${issue.slice(1)}-export-`));
  const exchange = (frame: Record<string, unknown>) => {
    const result = JSON.parse(execFileSync(binary, [], {
      input: JSON.stringify({ id: 1, ...frame }) + "\n", encoding: "utf8", timeout: 10_000,
      maxBuffer: 8 * 1024 * 1024
    })) as { id: number; error?: string; payload?: unknown };
    expect(result).toMatchObject({ id: 1 });
    expect(result.error).toBeUndefined();
    return result.payload;
  };
  const sourceFor = (show: boolean, removed = false) => [
    "nui 1", `const Show: boolean = ${byName || (show && !removed)}`, "layer Ink", "layer Guide","layer GeometryExcluded", "namespace Pattern {",
    "  line Main in Ink = segment(start: (10, 10), end: (40, 10))",
    "  line HiddenOnCanvas in Guide = segment(start: (10, 20), end: (30, 20))",
    "  line GeometryHidden in GeometryExcluded = segment(start: (10, 22), end: (30, 22))", "}",
    "group Selected = Pattern::*", "layout Sheet {", "  place Selected(at: (0, 0))", "}",
    "svg Outline(layout: Sheet, layers: [Guide], margin: 0)",
    "print Page(layout: Sheet, layers: [Guide], paper: a4, overlap: 10)"
  ].join("\n");
  try {
    const artifacts = [{show:false,removed:false},{show:true,removed:false},{show:true,removed:true}].map(({show,removed}, index) => {
      const fixture = fixtureFromSource(sourceFor(show, removed), true);
      const doc = fixture.compiled!.doc;
      expect(doc.diagnostics).toEqual([]);
      expect(isRustEligibleFixture(fixture)).toBe(true);
      const { elements } = fixture;
      const ids = ["Main", "HiddenOnCanvas"].map(name => elements.find(element => element.name?.split("::").at(-1) === name)!.id);
      const options = optionsFor(fixture);
      const wire = buildRustEvaluationInput(elements, options);
      const authoredBinding = doc.bindingAnalysis!.catalog.bindings.find(binding => binding.name === "Show")!;
      const payloads = [evaluateElementsReferencePayload(elements, options), exchange({ input: wire }) as EvaluationPayload];
      const evaluations = payloads.map(payload => evaluationPayloadToResult(payload));
      for (const evaluated of evaluations) {
        expect(evaluated.errors).toEqual([]);
        expect(evaluated.computedScalarBindings?.get(authoredBinding.id)).toMatchObject({
          status: "ok", value: { kind: "boolean", value: byName || (show && !removed) }
        });
        expect(ids.map(id => evaluated.computedGeometry.get(id))).toMatchObject([
          { kind: "line", start: { x: 10, y: 10 }, end: { x: 40, y: 10 } },
          { kind: "line", start: { x: 10, y: 20 }, end: { x: 30, y: 20 } }
        ]);
        expect(ids.every(id => evaluated.effectiveVisibleElementIds?.has(id))).toBe(true);
        const base = projectCanvasLayerPresentation({compiledDocument:doc,elements,evaluation:evaluated,sourceVisibility:true});
        const guideId=base.layers.find(row=>row.name==="Guide")!.id;
        const excludedId=base.layers.find(row=>row.name==="GeometryExcluded")!.id;
        const hidden=(visible:boolean)=>new Map([excludedId,...(!visible?[guideId]:[])].map(rowId=>[rowId,{rowId,sourceVisible:true,visible:false}]));
        const presentation=projectCanvasLayerPresentation({compiledDocument:doc,elements,evaluation:evaluated,sourceVisibility:true,viewOverrides:hidden(show)});
        expect([...canvasLayerVisibleElementIds(new Set(ids), presentation)]).toEqual(show ? ids : ids.slice(0, 1));
        const guide = presentation.layers.find(row => row.name === "Guide")!;
        const flipped = projectCanvasLayerPresentation({
          compiledDocument: doc, elements, evaluation: evaluated, sourceVisibility: true,
          viewOverrides:hidden(!show)
        });
        const eligible = canvasPresentationEligibleElementIds({ elements, evaluation: evaluated, canvasLayerPresentation: flipped, showCanvasPoints: true });
        expect(eligible).toEqual(new Set(show ? ids.slice(0, 1) : ids));
        expect(evaluated.computedScalarBindings?.get(authoredBinding.id)?.value).toEqual({ kind: "boolean", value: byName || (show && !removed) });
      }
      const [ts, rust] = evaluations;
      const output = (index: number, evaluation: typeof rust) =>
        buildOutputPlan({ compiledDocument: doc, output: [doc.document!.svgOutputs[0]!, doc.document!.printOutputs[0]!][index]!, evaluation: evaluation! });
      const [svg, print] = [output(0, rust), output(1, rust)];
      expect(svg.drawables).toEqual(output(0, ts).drawables);
      expect(print.drawables).toEqual(output(1, ts).drawables);
      expect(svg.drawables).toMatchObject([{ name: "HiddenOnCanvas", start: { x: 10, y: 20 }, end: { x: 30, y: 20 } }]);
      expect(print.drawables).toMatchObject([{ name: "HiddenOnCanvas", start: { x: 10, y: 20 }, end: { x: 30, y: 20 } }]);
      const svgPath = join(temp, `${index}.svg`);
      const pdfPath = join(temp, `${index}.pdf`);
      expect(exchange({ exportOutput: { path: svgPath, payload: svg.rustPayload } })).toEqual({ exported: true });
      expect(exchange({ exportOutput: { path: pdfPath, payload: print.rustPayload } })).toEqual({ exported: true });
      const svgText = readFileSync(svgPath, "utf8");
      const pdf = parsePdf(readFileSync(pdfPath));
      expect(pdf.pages).toHaveLength(1);
      const page = pdf.pages[0]!;
      expect(page.box).toEqual([0, 0, 595.276, 841.89]);
      const clip = page.ops.findIndex(op => op.op === "W");
      const restore = page.ops.findIndex((op, i) => i > clip && op.op === "Q");
      expect(clip).toBeGreaterThan(0);
      expect(restore).toBeGreaterThan(clip);
      const painted = page.ops.slice(clip + 1, restore).filter(op => ["m", "l", "S"].includes(op.op));
      expect(painted.map(op => op.op)).toEqual(["m", "l", "S"]);
      // A4 with overlap 10 starts at (-10,-10) mm. Only the selected
      // Guide line, not the always-visible Ink decoy or page guides, is clipped.
      const pt = 72 / 25.4;
      for (const [actual, world] of [[painted[0]!.args, [10, 20]], [painted[1]!.args, [30, 20]]] as const) {
        expect(Number(actual[0])).toBeCloseTo((world[0]! + 10) * pt, 3);
        expect(Number(actual[1])).toBeCloseTo((world[1]! + 10) * pt, 3);
      }
      const svgDom = new DOMParser().parseFromString(svgText, "image/svg+xml");
      expect(svgDom.querySelector("parsererror")).toBeNull();
      expect(svgDom.documentElement.getAttribute("viewBox")).toBe("0 0 20.265 0.265");
      expect(svgDom.documentElement.getAttribute("width")).toBe("20.265mm");
      expect(svgDom.documentElement.getAttribute("height")).toBe("0.265mm");
      expect([...svgDom.querySelectorAll("path")].map(path => path.getAttribute("d"))).toEqual([
        "M 0.132 0.132 L 20.132 0.132"
      ]);
      const halfStroke = 25.4 / 192;
      for (const bounds of [svg.renderedBounds, print.renderedBounds]) {
        expect(bounds.minX).toBeCloseTo(10 - halfStroke, 8);
        expect(bounds.minY).toBeCloseTo(20 - halfStroke, 8);
        expect(bounds.maxX).toBeCloseTo(30 + halfStroke, 8);
        expect(bounds.maxY).toBeCloseTo(20 + halfStroke, 8);
      }
      return { svgText, svgBounds: svg.renderedBounds, printBounds: print.renderedBounds, pdfPages: pdf.pages };
    });
    expect(artifacts[1]).toEqual(artifacts[0]);
    // #2969: the legacy false gate and exact removal preserve formal
    // SVG/PDF content even though the Canvas selection changes.
    expect(artifacts[2]).toEqual(artifacts[0]);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}, 140_000);

it("official Layer example uses Canvas-only visibility, including a public Layer", () => {
  const example=compileFreshCanonicalText(readFileSync("examples/layer-visibility.nui","utf8"),true,true);
  expect(example.status).not.toBe("fatal");
  if(example.status==="fatal")throw Error("invalid Layer example");
  const compiled=example.doc;
  expect(compiled.diagnostics).toEqual([]);
  expect(compiled.document.sourcePublicLayerVisibilityConfigurations).toBeUndefined();
  expect(compiled.document.sourceLayerBindingControls).toBeUndefined();
  const {elements,evaluationLimitIndex}=compiled.document;
  const evaluation=evaluationPayloadToResult(evaluateElementsReferencePayload(elements,optionsFor({elements,evaluationLimitIndex,compiled:example})));
  const options={compiledDocument:compiled,moduleMaterialization:compiled.moduleMaterialization,elements,evaluation,sourceVisibility:true};
  const initial=projectCanvasLayerPresentation(options);
  const line=elements.find(e=>e.name==="GuideLine")!;
  const guide=initial.layers.find(row=>row.id===initial.layerIdByElementId.get(line.id))!;
  expect(guide).toMatchObject({name:"Guide",viewVisible:true});
  const next=projectCanvasLayerPresentation({...options,viewOverrides:new Map([[guide.id,{rowId:guide.id,sourceVisible:true,visible:false}]])});
  expect(next.hiddenLayerIds.has(guide.id)).toBe(true);
  expect(canvasLayerVisibleElementIds(new Set(evaluation.computedGeometry.keys()),next).has(line.id)).toBe(false);
  expect(evaluation.computedGeometry.has(line.id)).toBe(true);
});

it.each(["enabled","visible"] as const)("#2969 migration must preserve actual SVG and PDF geometry formerly excluded by %s", gate => {
  const binary=inject("rustStdioParityBinaryPath") as unknown;
  if(typeof binary!=="string"||!isAbsolute(binary)) throw Error("missing native evaluator");
  const temp=mkdtempSync(join(tmpdir(),"nui-2969-"));
  const exchange=(frame:Record<string,unknown>)=>{
    const response=JSON.parse(execFileSync(binary,[],{input:JSON.stringify({id:1,...frame})+"\n",encoding:"utf8",timeout:10000,maxBuffer:8*1024*1024}));
    expect(response.error).toBeUndefined();return response.payload;
  };
  try {
    for(const old of [true,false]) {
      const source=[
        "nui 1","layer ink","layer excluded","namespace Pattern {","line Survivor in ink = segment(start:(10,10),end:(30,10))",
        ...(old&&gate==="enabled"?["if (false) {","line Mark in ink = segment(start:(10,20),end:(30,20))","}"]:[`line Mark in ${old?"excluded":"ink"} = segment(start:(10,20),end:(30,20))`]),"}",
        "group Selected = Pattern::*","layout L {","place Selected(at:(0,0))","}","svg S(layout:L,layers:[ink],margin:0)",
        "print Page(layout:L,layers:[ink],paper:a4,overlap:10)"
      ].join("\n");
      const fixture=fixtureFromSource(source,true);
      expect(isRustEligibleFixture(fixture)).toBe(true);
      const compiled=fixture.compiled!.doc;
      const options=optionsFor(fixture);
      const result=evaluationPayloadToResult(exchange({input:buildRustEvaluationInput(fixture.elements,options)}) as EvaluationPayload);
      expect(result.errors).toEqual([]);
      const [svg,print]=[compiled.document.svgOutputs[0]!,compiled.document.printOutputs[0]!].map(output=>
        buildOutputPlan({compiledDocument:compiled,output,evaluation:result}));
      for(const plan of [svg,print]) expect(plan.drawables.map(d=>d.name)).toEqual(old?["Survivor"]:["Survivor","Mark"]);
      const svgPath=join(temp,`${Number(old)}.svg`),pdfPath=join(temp,`${Number(old)}.pdf`);
      expect(exchange({exportOutput:{path:svgPath,payload:svg.rustPayload}})).toEqual({exported:true});
      expect(exchange({exportOutput:{path:pdfPath,payload:print.rustPayload}})).toEqual({exported:true});
      const svgDom=new DOMParser().parseFromString(readFileSync(svgPath,"utf8"),"image/svg+xml");
      expect(svgDom.querySelector("parsererror")).toBeNull();
      expect(svgDom.querySelectorAll("path")).toHaveLength(old?1:2);
      const pdf=parsePdf(readFileSync(pdfPath));
      const ops=pdf.pages[0]!.ops;
      const clip=ops.findIndex(op=>op.op==="W");
      const restore=ops.findIndex((op,i)=>i>clip&&op.op==="Q");
      expect(clip).toBeGreaterThanOrEqual(0);
      expect(restore).toBeGreaterThan(clip);
      expect(ops.slice(clip+1,restore).filter(op=>op.op==="S")).toHaveLength(old?1:2);
    }
  } finally {rmSync(temp,{recursive:true,force:true});}
});
