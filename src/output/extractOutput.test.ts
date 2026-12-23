import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { compileFreshCanonicalText } from "@nuinuicad/nui-language/document";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";
import { evaluateElementsReference } from "../geometry/evaluationEngine";
import { buildOutputPlan, PX_TO_MM } from "./outputCore";
import { canvasLayerVisibleElementIds, projectCanvasLayerPresentation } from "../model/canvasLayerPresentation";

const compile = (source: string) => {
  const c = compileFreshCanonicalText(source);
  if (c.status === "fatal") throw new Error(JSON.stringify(c.diagnostics));
  const doc = c.doc;
  const evaluation = evaluateElementsReference(doc.document.elements, buildEvaluationOptions({ compiledDocument: doc, evaluationLimitIndex: undefined }));
  const plan = (name: string) => {
    const output = [...doc.document.svgOutputs, ...doc.document.printOutputs].find(o => o.name === name)!;
    return buildOutputPlan({ compiledDocument: doc, output, evaluation });
  };
  return { doc, evaluation, plan };
};

const crossGroup = (place: string, layers: string, bad = "Parent::B::Cut", upperLayer = "finished") => `nui 1
layer draft
layer finished
namespace Parent {
  namespace A {
    line L in draft = segment(start: (0,0), end: (100,0))
  }
  namespace B {
    point Cut = coordinate(x: 40, y: 0)
    extract E in finished(source: Parent::A::L, parts: [lower: start..Parent::B::Cut, upper in ${upperLayer}: ${bad}..end])
  }
  group ASet = A::*
  group BSet = B::*
}
group ParentSet = Parent::*
layout Layout {
  ${place}
}
svg S(layout: Layout, layers: [${layers}], margin: 0)
print P(layout: Layout, layers: [${layers}], paper: a4, overlap: 0)`;

const cases = [
  ["Parent::ASet", "draft", ["L"]], ["Parent::ASet", "finished", []],
  ["Parent::BSet", "draft", []], ["Parent::BSet", "finished", ["lower", "upper"]],
  ["ParentSet", "draft", ["L"]], ["ParentSet", "finished", ["lower", "upper"]],
  ["ParentSet", "draft, finished", ["L", "lower", "upper"]]
] as const;

describe("extract Canvas and output ownership", () => {
  it.each(["missing", "Off"])("blocks a selected dependency of invalid excluded part %s", bound => {
    const source = `nui 1\nlayer draft\nlayer finished\nnamespace G {\n  line L in draft = segment(start: (0,0), end: (100,0))\n  point Off = coordinate(x: 40, y: 9)\n  extract E(source: L, parts: [bad in draft: ${bound}..end, good in finished: start..end])\n  path Dependent in finished = from(source: E::bad)\n}\ngroup GSet = G::*\nlayout Layout {\n  place GSet(at: (0,0))\n}\nsvg S(layout: Layout, layers: [finished])`;
    expect(() => compile(source).plan("S")).toThrow();
    expect(compile(source.replace("  path Dependent in finished = from(source: E::bad)\n", "")).plan("S").drawables.map(d => d.name)).toEqual(["good"]);
  });
  it("isolates invalid Module parts per layer while retaining two runtime owners", () => {
    const { plan } = compile(`nui 1
module M() {
  layer draft
  line L in draft = segment(start: (0,0), end: (100,0))
  extract E(source: L, parts: [bad in draft: missing..end, good: start..end])
}
namespace G {
  instance One = M()
  instance Two = M()
}
group GSet = G::*
layout Layout {
  place GSet(at: (0,0))
}
svg S(layout: Layout, layers: [default])`);
    expect(plan("S").drawables.map(d => d.name)).toEqual(["good", "good"]);
  });
  it.each(cases)("keeps placement %s and layers %s independent", (group, layers, expected) => {
    const { plan } = compile(crossGroup(`place ${group}(at: (0,0))`, layers));
    for (const format of ["S", "P"]) expect(plan(format).drawables.map(d => d.name).sort()).toEqual([...expected].sort());
  });
  it("retains source and parts in separate placements without suppression", () => {
    const { plan } = compile(crossGroup("place Parent::ASet(at: (0,0))\nplace Parent::BSet(at: (200,0))", "draft, finished"));
    const shapes = plan("S").drawables;
    expect(shapes.map(d => d.name).sort()).toEqual(["L", "lower", "upper"]);
    expect(shapes.find(d => d.name === "L")).toMatchObject({ start: { x: 0, y: 0 } });
    expect(shapes.find(d => d.name === "lower")).toMatchObject({ segments: [{ start: { x: 200, y: 0 } }] });
  });
  it.each([[false,false,["L","lower","upper"]], [true,false,["lower","upper"]], [false,true,["L"]], [true,true,[]]] as const)("applies Canvas draft/finished hiding %s/%s", (hideDraft, hideFinished, expected) => {
    const { doc, evaluation, plan } = compile(crossGroup("place ParentSet(at: (0,0))", "draft, finished"));
    const projection = projectCanvasLayerPresentation({ compiledDocument: doc, elements: doc.document.elements, evaluation });
    const hidden = new Set(projection.layers.filter(l => l.name === "draft" ? hideDraft : l.name === "finished" && hideFinished).map(l => l.id));
    const ids = canvasLayerVisibleElementIds(evaluation.effectiveVisibleElementIds!, { ...projection, hiddenLayerIds: hidden });
    expect(doc.document.elements.filter(e => ids.has(e.id) && ["L","lower","upper"].includes(e.name)).map(e => e.name).sort()).toEqual([...expected].sort());
    expect(plan("S").drawables).toHaveLength(3);
  });
  it.each([["", "", "default"], [" in finished", "", "finished"], ["", " in draft", "draft"], [" in finished", " in draft", "draft"]])("resolves head/part layer precedence %s / %s", (head, part, expected) => {
    const { doc } = compile(`nui 1
layer draft
layer finished
namespace G {
  line L in draft = segment(start: (0,0), end: (100,0))
  extract E${head}(source: L, parts: [whole${part}: start..end])
}
group GSet = G::*
layout Layout {
  place GSet(at: (0,0))
}
svg S(layout: Layout, layers: [default, draft, finished])`);
    const id = doc.document.elements.find(e => e.name === "whole")!.id;
    expect(doc.document.sourceLayerMembershipsByElementId?.get(id)?.layerName).toBe(expected);
  });
  it("composes head/part and group apply Style without inheriting source Style or Layer", () => {
    const { doc, evaluation, plan } = compile(`nui 1
style Parent {
  color: #123456,
  width: 2px,
}
style Source {
  color: #ff0000,
  width: 9px,
}
style Shared {
  color: #abcdef,
}
style Local {
  width: 4px,
}
layer hidden
namespace G {
  line L[Source] in hidden = segment(start: (0,0), end: (100,0))
  point Cut = coordinate(x: 40, y: 0)
  extract E[Shared](source: L, parts: [lower: start..Cut, upper[Local]: Cut..end])
}
group Parts = [G::E.lower, G::E.upper]
apply Parts(style: Parent)
apply Parts(style: Shared)
group Upper = [G::E.upper]
apply Upper(style: Local)
group GSet = G::*
layout Layout {
  place GSet(at: (0,0))
}
svg S(layout: Layout, layers: [default])`);
    const source = doc.document.elements.find(e => e.name === "L")!;
    expect(evaluation.effectiveVisibleElementIds?.has(source.id)).toBe(true);
    expect(doc.document.sourceLayerMembershipsByElementId?.get(source.id)?.layerName).toBe("hidden");
    const shapes = plan("S").drawables;
    expect(shapes.map(d => d.name).sort()).toEqual(["lower", "upper"]);
    const lower = shapes.find(d => d.name === "lower")!, upper = shapes.find(d => d.name === "upper")!;
    expect("stroke" in lower ? lower.stroke : undefined).toMatchObject({ colorHex: "#abcdef", widthMm: 2*PX_TO_MM });
    expect("stroke" in upper ? upper.stroke : undefined).toMatchObject({ colorHex: "#abcdef", widthMm: 4*PX_TO_MM });
  });
  it("retains a proven apply assignment when an unrelated extract member is invalid", () => {
    const source = `nui 1
layer draft
layer finished
namespace G {
  line L in draft = segment(start: (0,0), end: (100,0))
  extract E(source: L, parts: [bad in draft: missing..end, good: start..end])
}
group Selected = [G::E.good]
apply Selected(layer: finished)
group Placed = G::*
layout Layout {
  place Placed(at: (0,0))
}
svg S(layout: Layout, layers: [finished])`;
    const {doc, plan} = compile(source);
    expect(doc.diagnostics.some(d => d.severity === "error" && d.isolatedExtractPart)).toBe(true);
    expect(plan("S").drawables.map(d => d.name)).toEqual(["good"]);
    expect(() => compile(source.replace("layers: [finished]", "layers: [draft]")).plan("S")).toThrow();
  });
  it.each(["missing", "Parent::B::Off"])("scopes invalid part %s to selected layer and placement", bad => {
    let source = crossGroup("place ParentSet(at: (0,0))", "finished", bad, "draft");
    if (bad.endsWith("Off")) source = source.replace("point Cut =", "point Off = coordinate(x: 50, y: 10)\n    point Cut =");
    const healthy = compile(source);
    for (const format of ["S", "P"]) expect(healthy.plan(format).drawables.map(d => d.name)).toEqual(["lower"]);
    const selected = compile(source.replaceAll("layers: [finished]", "layers: [draft]"));
    for (const format of ["S", "P"]) expect(() => selected.plan(format)).toThrow();
    const excluded = compile(source.replace("place ParentSet(at:", "place Parent::ASet(at:"));
    expect(excluded.plan("S").drawables).toEqual([]);
  });
});

describe("#1813 source and member output membership (F)", () => {
  const binary = resolve(process.env.CARGO_TARGET_DIR ?? "rust-evaluator/target", "debug",
    process.platform === "win32" ? "evaluation_stdio.exe" : "evaluation_stdio");

  beforeAll(() => {
    execFileSync("cargo", ["build", "--quiet", "--manifest-path", "rust-evaluator/Cargo.toml", "--bin", "evaluation_stdio"], {
      timeout: 120_000, stdio: "inherit"
    });
  }, 125_000);

  it.each(["extract", "transformCopy"].flatMap(kind => ["L", "CopiedL"].map(part => [kind, part] as const)))(
    "%s / %s", (kind, part) => {
      const head = kind === "extract"
        ? `extract C in finished(source: L, parts: [${part}: start..end])`
        : `transformCopy C in finished(startPoint: (0, 0), endPoint: (20, 0), parts: [${part}: L])`;
      const { doc, evaluation, plan } = compile(`nui 1
layer draft
layer finished
namespace G {
  line L in draft = segment(start: (0, 0), end: (10, 0))
  ${head}
  move C::${part}(from: (0, 0), to: (0, 5))
}
group GSet = G::*
layout Sheet {
  place GSet(at: (0, 0))
}
svg S(layout: Sheet, layers: [draft, finished], margin: 0)
print P(layout: Sheet, layers: [draft, finished], paper: a4, overlap: 0)`);
      expect(doc.diagnostics.filter(d => d.severity === "error")).toEqual([]);
      expect(evaluation.errors).toEqual([]);
      const original = doc.document.elements.find(element => element.type === "line")!;
      const member = doc.document.elements.find(element => element.type === "materializedPath")!;
      expect(original.id).not.toBe(member.id);

      const projection = projectCanvasLayerPresentation({ compiledDocument: doc, elements: doc.document.elements, evaluation });
      const visible = evaluation.effectiveVisibleElementIds!;
      for (const [layerName, hidden, shown] of [["draft", original, member], ["finished", member, original]] as const) {
        const layer = projection.layers.find(layer => layer.name === layerName)!;
        const ids = canvasLayerVisibleElementIds(visible, { ...projection, hiddenLayerIds: new Set([layer.id]) });
        expect(ids.has(shown.id)).toBe(true);
        expect(ids.has(hidden.id)).toBe(false);
      }
      const svg = plan("S");
      const print = plan("P");
      for (const output of [svg, print]) {
        expect(output.drawables.map(drawable => drawable.elementId).sort()).toEqual([original.id, member.id].sort());
        expect(output.drawables.find(d => d.elementId === original.id)).toMatchObject({
          start: { x: 0, y: 0 }, end: { x: 10, y: 0 }
        });
        const x = kind === "extract" ? 0 : 20;
        expect(output.drawables.find(d => d.elementId === member.id)).toMatchObject({
          segments: [{ start: { x, y: 5 }, end: { x: x + 10, y: 5 } }]
        });
      }
      expect(print.print?.pages).toHaveLength(1);
      const directory = mkdtempSync(join(tmpdir(), "nuinui-1813-output-"));
      try {
        const svgPath = join(directory, "draft.svg");
        const pdfPath = join(directory, "draft.pdf");
        const exportRequests = [[svgPath, svg], [pdfPath, print]] as const;
        const response = execFileSync(binary, [], {
          input: exportRequests.map(([path, output], id) =>
            JSON.stringify({ id, exportOutput: { path, payload: output.rustPayload } })
          ).join("\n") + "\n",
          encoding: "utf8", timeout: 15_000, killSignal: "SIGKILL"
        });
        expect(response.trim().split("\n").map(line => JSON.parse(line))).toEqual([
          { id: 0, payload: { exported: true } }, { id: 1, payload: { exported: true } }
        ]);
        const svgText = readFileSync(svgPath, "utf8");
        expect(svgText).toContain("<svg ");
        expect(svgText.match(/<(path|line) /g)).toHaveLength(2);
        const pdf = readFileSync(pdfPath).toString("latin1");
        expect(pdf).toMatch(/^%PDF-/);
        expect(pdf).toContain("/Type /Page");
        expect(pdf).toContain("stream");
      } finally {
        rmSync(directory, { recursive: true, force: true });
      }
    }, 30_000
  );
});
