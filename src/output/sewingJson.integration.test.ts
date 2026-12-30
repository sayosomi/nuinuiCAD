import { readFileSync } from "node:fs";
import { afterAll, beforeAll, expect, inject, it } from "vitest";
import { queryDslFormatting } from "@nuinuicad/nui-language";
import { compileFreshCanonicalText, isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { effectiveCanvasVisibleElementIds } from "../geometry/canvasDrawingBounds";
import { projectCanvasLayerPresentation } from "../model/canvasLayerPresentation";
import { evaluateElementsReference } from "../geometry/evaluationEngine";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";
import { evaluationPayloadToResult } from "../geometry/evaluationPayload";
import { createRustStdioParityClient } from "../../test/evaluationParitySupport";
import { planSewingJson } from "./sewingJson";
import { inspectSeamLengths } from "./sewingMeasurements";

let rust: ReturnType<typeof createRustStdioParityClient>;
beforeAll(() => {
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string") throw Error("Missing native evaluator");
  rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
});
afterAll(() => rust?.dispose());

const pouch = `nui 1
const Radius:number = 20
const Pressure:number = 2 * 75
fabric Knit(weftDeg:0, weftStiffness:40, warpStiffness:56, shearStiffness:25, bend:0.00003, densityKgM2:0.3, roughness:0.7)
panel Bag(outline:[base:Base, top:Rim])
line Base=segment(start:(-Radius,0),end:(Radius,0))
arc Rim=arc(center:(0,0),radius:Radius,start:0,end:180)
assembly Test(fabric:Knit, front:Face) {
  piece Face(panel:Bag)
  piece Back(panel:Bag)
  sew Bottom(a:[Face.base],b:[Back.base],bend:0)
  sew RimSeam(a:[Face.top],b:[Back.top])
  color Ink(targets:[Face],linearRGB:(0.2,0.3,0.4))
  chamber Body(parts:[Face,Back],pressurePa:Pressure)
}`;

async function evaluate(text: string) {
  const doc = compileFreshCanonicalText(text).currentCompiled;
  if (!isLastGoodDslDocument(doc)) throw Error(JSON.stringify(doc.diagnostics));
  const options = buildEvaluationOptions({ compiledDocument: doc, evaluationLimitIndex: doc.document.evaluationLimitIndex });
  const payload = await rust.evaluate(doc.document.elements, options);
  return { doc, options, evaluation: evaluationPayloadToResult(payload) };
}

async function plan(text: string, checkParity = false) {
  const { doc, evaluation, options } = await evaluate(text);
  const exported = planSewingJson(doc, evaluation);
  if (checkParity) {
    const reference = evaluateElementsReference(doc.document.elements, options);
    expect(exported).toEqual(planSewingJson(doc, reference));
  }
  return exported;
}

it("preserves a tangent straight cubic in either winding and at the closing join", async () => {
  const top = `curve TopA = bezier(start: (0, 0), end: (20, 0), startAngle: 0, startLength: 5, endAngle: 26.56505117707799, endLength: 4.47213595499958)
curve TopB = bezier(start: (20, 0), end: (21, 0.5), startAngle: 26.56505117707799, startLength: 0.37267799624996495, endAngle: 26.56505117707799, endLength: 0.37267799624996495)`;
  const ids = ["TopA", "TopB", "Right", "Bottom", "Left"];
  const input = (order: string[]) => `nui 1
fabric Cotton(weftDeg: 0, weftStiffness: 550, warpStiffness: 780, shearStiffness: 250, bend: 0.0001, densityKgM2: 3, roughness: 0.84)
${top}
line Right = segment(start: (21, 0.5), end: (21, -10))
line Bottom = segment(start: (21, -10), end: (0, -10))
line Left = segment(start: (0, -10), end: (0, 0))
panel Rim(outline: [${order.map(s => s + ": " + s).join(", ")}])
assembly Test(fabric: Cotton, front: Face, pitchMm: 2) {
  piece Face(panel: Rim)
  piece Rear(panel: Rim)
${ids.map(s => `  sew Match${s}(a: [Face.${s}], b: [Rear.${s}])`).join("\n")}
  chamber Fill(parts: [Face, Rear], pressurePa: 300)
}`;
  for (const order of [ids, [...ids.slice(1), ids[0]], [...ids].reverse()]) {
    const data = await plan(input(order));
    const outline = data.pieces.Face.outline;
    expect(outline.map(p => p.id)).toEqual(order);
    for (const name of ["TopA", "TopB"]) {
      const section = outline.find(p => p.id === name)!;
      expect(section.segments).toMatchObject([{ kind: "cubic" }]);
      expect(data.seams["Match" + name].a.sections[0].id).toBe(name);
      if (section.segments[0].kind !== "cubic") throw Error(name);
      expect([section.start, section.segments[0].to]).toContainEqual([20, 0]);
    }
  }
  const line = input(ids).replace(/curve TopB = .*/, "line TopB = segment(start: (20, 0), end: (21, 0.5))");
  expect((await plan(line)).pieces.Face.outline[1].segments[0].kind).toBe("line");
  await expect(plan(input(ids).replace("end: (21, -10)", "end: (-2, -10)").replace("start: (21, -10)", "start: (-2, -10)")))
    .rejects.toThrow(/自己交差/);
});

it("exports the same section identities on both cuts, preserving arc geometry and explicit zero bend", async () => {
  const json = await plan(pouch, true);
  expect(json).toMatchObject({
    format: "nuinuiCAD.sewing", version: "0.3", name: "Test", front: "Face",
    units: { length: "mm", angle: "deg", pressure: "Pa", yAxis: "up" },
    simulation: { profile: "newton-style3d-2", pitchMm: 4 },
    fabrics: { Knit: { weftStiffness: 40, warpStiffness: 56, roughness: 0.7 } },
    seams: {
      Bottom: { bend: 0 },
      RimSeam: {
        a: { piece: "Face", sections: [{ id: "top", reverse: false }] },
        b: { piece: "Back", sections: [{ id: "top", reverse: false }] },
        bend: 0.00003, toleranceMm: 0.2, ease: "none", matchMm: []
      }
    },
    chambers: { Body: { pieces: ["Face", "Back"], pressurePa: 150, fill: "afterSewing" } }
  });
  expect(json.pieces.Face.linearRGB).toEqual([0.2, 0.3, 0.4]);
  expect(json.pieces.Back.linearRGB).toEqual([1, 1, 1]);
  expect(json.pieces.Face.outline).toEqual([
    { id: "base", start: [-20, 0], lengthMm: 40, segments: [{ kind: "line", to: [20, 0] }] },
    { id: "top", start: [20, 0], lengthMm: expect.closeTo(20 * Math.PI, 8),
      segments: [{ kind: "arc", center: [0, 0], sweepDeg: 180 }] }
  ]);
  expect(json.pieces.Back.outline).toEqual(json.pieces.Face.outline);
  expect(JSON.stringify(await plan(pouch))).toBe(JSON.stringify(json));
});

it("keeps the arc in the sewing output when its Canvas layer is hidden", async () => {
  const source = pouch.replace("arc Rim=", "layer Curves\narc Rim in Curves =");
  const { doc, evaluation } = await evaluate(source);
  const input = { compiledDocument: doc, elements: doc.document.elements, evaluation };
  const shown = projectCanvasLayerPresentation(input);
  const layer = shown.layers.find(row => row.name === "Curves")!;
  const rim = input.elements.find(element => element.name === "Rim")!;
  expect(effectiveCanvasVisibleElementIds({ ...input, canvasLayerPresentation: shown }).has(rim.id)).toBe(true);
  const before = planSewingJson(doc, evaluation);
  const hidden = projectCanvasLayerPresentation({ ...input, hiddenLayerIds: new Set([layer.id]) });
  expect(effectiveCanvasVisibleElementIds({ ...input, canvasLayerPresentation: hidden }).has(rim.id)).toBe(false);
  expect(before.pieces.Face.outline[1].lengthMm).toBeCloseTo(20 * Math.PI, 8);
  expect(planSewingJson(doc, evaluation)).toEqual(before);
});

it("follows edited constants, pitch and reverse without changing IDs", async () => {
  const json = await plan(pouch.replace("= 20", "= 30").replace("2 * 75", "3 * 80")
    .replace("front:Face", "front:Face, pitchMm:3").replace("[Back.top]", "[reverse(Back.top)]"));
  expect(json.pieces.Face.outline[1].lengthMm).toBeCloseTo(30 * Math.PI, 8);
  expect(json.chambers.Body.pressurePa).toBe(240);
  expect(json.simulation.pitchMm).toBe(3);
  expect(json.seams.RimSeam.a.sections).toEqual([{ id: "top", reverse: true }]);
  expect(json.seams.RimSeam.b.sections).toEqual(json.seams.RimSeam.a.sections);
});

it("encodes names without conflating a Japanese name with its ASCII escape", async () => {
  const json = await plan(pouch.replaceAll("Face", "表").replaceAll("Back", "_u_8868"));
  const names = Object.keys(json.pieces);
  expect(names).toHaveLength(2);
  expect(names.every(name => /^[A-Za-z_][A-Za-z0-9._-]*$/.test(name))).toBe(true);
  expect(json.front).toBe(json.seams.Bottom.a.piece);
  expect(json.chambers.Body.pieces).toEqual(names);
});

it.each([
  ["end:180", "end:175", /始点/],
  ["top:Rim", "top:Missing", /Missing/],
  ["2 * 75", "0", /pressurePa/],
  ["0.2,0.3", "1.2,0.3", /linearRGB/],
  ["roughness:0.7", "roughness:2", /roughness/],
  ["front:Face", "front:Face, pitchMm:0.09", /pitchMm/],
  ["bend:0)", "bend:-1)", /bend/],
  ["color Ink", "texture Art(target:Face,source:Base,layers:[all color])\n  color Ink", /模様/]
] as const)("refuses to serialize invalid or unsupported %s", async (before, after, message) => {
  await expect(plan(pouch.replace(before, after))).rejects.toThrow(message);
});

it("exports artwork on the instance-local layer selected by Pick", async () => {
  const text = pouch.replace("assembly Test", `module Picture() {
  layer LocalInk
  line Stroke in LocalInk = segment(start: (0,1), end: (8,1))
}
instance Drawing = Picture()
assembly Test`).replace("  color Ink", "  texture Art(target:Face,source:Drawing,layers:[all LocalInk])\n  color Ink");
  const { doc, evaluation } = await evaluate(text);
  let svg = "";
  const json = planSewingJson(doc, evaluation, undefined, (value) => { svg = value; return "image"; });
  expect(svg).toContain("M 0 1 L 8 1");
  expect(json.pieces.Face.texture?.image).toBe("Art");
});

it("keeps a clockwise semicircle and a qualified namespace reference", async () => {
  const text = pouch.replace("top:Rim", "top:Guide::Rim")
    .replace("arc Rim=arc(center:(0,0),radius:Radius,start:0,end:180)",
      "namespace Guide {\n  arc Rim=arc(center:(0,0),radius:Radius,start:0,end:180,direction:@clockwise)\n}");
  const json = await plan(text);
  expect(json.pieces.Face.outline[1].segments).toEqual([{ kind: "arc", center: [0, 0], sweepDeg: -180 }]);
});

it("rejects a degenerate two-line outline and an undersampled pouch", async () => {
  await expect(plan(pouch.replace("arc Rim=arc(center:(0,0),radius:Radius,start:0,end:180)",
    "line Rim=segment(start:(Radius,0),end:(-Radius,0))"))).rejects.toThrow(/凸形状/);
  await expect(plan(pouch.replace("front:Face", "front:Face,pitchMm:100"))).rejects.toThrow(/分割数/);
});

it("uses the transformation prefix selected at the panel, even after a later move", async () => {
  const move = "move [Base,Rim](from:(0,0),scale:2)\n";
  const before = await plan(pouch + "\n" + move);
  expect(before.pieces.Face.outline[0].lengthMm).toBe(40);
  const between = await plan(pouch.replace("panel Bag", move + "panel Bag") + "\n" + move);
  expect(between.pieces.Face.outline[0].lengthMm).toBe(80);
  expect(between.pieces.Face.outline[1].lengthMm).toBeCloseTo(40 * Math.PI, 8);
});

it("rejects a sampled semicircle with only collinear vertices", async () => {
  const small = pouch.replace("= 20", "= 1").replace("base:Base", "base:Base, rest:Rest")
    .replace("end:(Radius,0)", "end:(0,0))\nline Rest=segment(start:(0,0),end:(Radius,0)")
    .replace("  sew Bottom", "  sew Mid(a:[Face.rest],b:[Back.rest])\n  sew Bottom");
  await expect(plan(small)).rejects.toThrow(/pitchMm/);
});

it.each([-135, -45])("uses only extrema on the clockwise arc starting at %i degrees", async start => {
  const arc = pouch.replace("= 20", "= 1000").replace("front:Face", "front:Face,pitchMm:1")
    .replace("(-Radius,0),end:(Radius,0)", "Rim#end,end:Rim#start")
    .replace("start:0,end:180", `start:${start},end:${start - 10},direction:@clockwise`);
  const json = await plan(arc);
  expect(json.pieces.Face.outline[1].lengthMm).toBeCloseTo(1000 * Math.PI / 18, 8);
});

it("identifies the physical line of an invalid pressure in a multiline chamber", async () => {
  const text = pouch.replace("pressurePa:Pressure", "\n    pressurePa:0");
  const line = text.slice(0, text.indexOf("pressurePa")).split("\n").length;
  await expect(plan(text)).rejects.toThrow(line + " 行目 Body の pressurePa");
});

it.each(["Missing", "Base"])("locates a bad pressure reference to %s at the operand", async value => {
  const text = pouch.replace("pressurePa:Pressure", "\n    pressurePa:" + value);
  const line = text.slice(0, text.indexOf("pressurePa")).split("\n").length;
  await expect(plan(text)).rejects.toThrow(line + " 行目 Body");
});
it("reports the source of a failed Rust calculation", async () => {
  await expect(plan(pouch.replace("2 * 75", "1 / 0"))).rejects.toThrow(/3 行目 Pressure/);
  await expect(plan(pouch.replace("= 20", "= -1"))).rejects.toThrow(/7 行目 Rim/);
});

it("reports mismatched section identities at the seam instead of guessing an orientation", async () => {
  const text = pouch.replace("[Back.base]", "[Back.top]").replace("Face.top],b:[Back.top]", "Face.top],b:[Back.base]");
  await expect(plan(text)).rejects.toThrow("11 行目 Bottom");
});

// Each mouth is 6 mm wide. The two 5 mm legs disappear from the
// sewing ring, leaving the same 30 mm at different split stations.
const cut = (name: string, x: number) => `
line ${name}A = segment(start:(0,0),end:(${x},0))
line ${name}In = segment(start:(${x},0),end:(${x+3},-4))
line ${name}Out = segment(start:(${x+3},-4),end:(${x+6},0))
line ${name}B = segment(start:(${x+6},0),end:(36,0))
line ${name}C = segment(start:(36,0),end:(36,-20))
line ${name}D = segment(start:(36,-20),end:(0,-20))
line ${name}E = segment(start:(0,-20),end:(0,0))
point ${name}Mark = coordinate(x:${x},y:0)
panel ${name}Cut(outline:[A:${name}A,L:${name}In,R:${name}Out,B:${name}B,C:${name}C,D:${name}D,E:${name}E], marks:[notch:${name}Mark])`;
const knit = pouch.split("\n").find(line => line.startsWith("fabric "))!;
const dartBag = `nui 1
${knit}
${cut("One",10)}
${cut("Two",12)}
assembly Toy(fabric:Knit,front:Front) {
  piece Front(panel:OneCut)
  piece Back(panel:TwoCut)
  dart First(left:Front.L,right:Front.R)
  dart Second(left:Back.L,right:Back.R)
  sew Top(a:[Front.A,Front.B],b:[Back.A,Back.B])
  sew Bottom(a:[Front.C,Front.D,Front.E],b:[Back.C,Back.D,Back.E])
  chamber Body(parts:[Front,Back],pressurePa:140)
}`;

it("closes darts before comparing accumulated lengths and only matches authored notches", async () => {
  const plain = await plan(dartBag);
  expect(plain.seams.Top.matchMm).toEqual([]);
  expect(plain.darts.First).toMatchObject({piece:"Front",legs:["L","R"],toleranceMm:0.001});
  const marked = dartBag.replace("sew Top(", "sew Top(match:[(Front.notch,Back.notch)],");
  await expect(plan(marked)).rejects.toThrow(/Top.*長さ/);
  const eased = await plan(marked.replace("sew Top(","sew Top(ease:@stretchShorter,"));
  expect(eased.seams.Top).toMatchObject({ease:"stretchShorter",matchMm:[[10,12]]});
  expect(eased.pieces).toEqual(plain.pieces);
  // The dart legs are excluded. After the notch the front has 20 mm and the back has 18 mm.
  await expect(plan(marked.replace("sew Top(", "sew Top(ease:@bIntoA,")))
    .rejects.toThrow(/Top.*第2区間.*20\.0000 mm.*18\.0000 mm.*@bIntoA/);
});

const tail = readFileSync("examples/sewing-dart-tail.nui", "utf8");
const halfFold = readFileSync("examples/sewing-half-fold.nui", "utf8");
const boundarySlit = readFileSync("examples/sewing-boundary-slit.nui", "utf8");

it("joins the two dart mouths in material order on one free-ended cut", async () => {
  const data = await plan(tail, true);
  expect(Object.keys(data.pieces)).toEqual(["Front", "Back", "Tail"]);
  expect(Object.keys(data.seams)).toHaveLength(5);
  expect(Object.keys(data.chambers)).toEqual(["Body"]);
  expect(data.pieces.Tail.outline.map(p => p.lengthMm)).toEqual([10, 12, 30, 22, 30]);
  expect(data.inserts).toEqual({
    First: { root: { piece: "Tail", section: "E0", reverse: true }, into: { dart: "FoldFront" },
      rangeMm: [0, 10], insetMm: 0, ease: "none" },
    Second: { root: { piece: "Tail", section: "E1", reverse: false }, into: { dart: "FoldBack" },
      rangeMm: [0, 12], insetMm: 0, ease: "none" }
  });
  const across = tail.replace("Front.E2], b: [Back.E2]", "Front.E2, Front.E5], b: [Back.E2, Back.E5]")
    .replace(/sew Seam5.*/, "");
  expect((await plan(across)).inserts).toEqual(data.inserts);
  // The second mouth is 2 mm further along a seam with identical total length.
  const other = across.slice(across.indexOf("line Head0"), across.indexOf("line Tab0"))
    .replaceAll("Head", "Other").replaceAll("42.770329", "44.770329")
    .replaceAll("21.229670", "23.229670").replaceAll("(32, 37)", "(34, 37)");
  const apart = across.replace("line Tab0", other + "line Tab0").replace("Back(panel: HeadCut)", "Back(panel: OtherCut)");
  await expect(plan(apart)).rejects.toThrow(/First|Second/);
  const swapped = tail.replace(/( {2}insert First.*)\n( {2}insert Second.*)/, "$2\n$1");
  expect((await plan(swapped.replace("reverse(Tail.E0)", "Tail.E0"))).inserts).toEqual(data.inserts);
  const centered = await plan(tail.replace("rangeMm: [0, 10]", "center: Front.Center"));
  expect(centered.inserts.First).toMatchObject({ center: "Center", root: { reverse: true } });
  const [x, y] = centered.pieces.Front.marks!.Center;
  expect(Math.hypot(x - 32, y - 37)).toBeCloseTo(25, 8);
});

it.each([
  ["into: FoldBack", "into: Seam0", /別々の外周ダーツ/],
  ["into: FoldBack", "into: FoldFront", /Second.*重なり/],
  ["[0, 12]", "[1, 13]", /Second.*0 mm/],
  ["[0, 12]", "[20, 32]", /Second.*範囲外/],
  ["Tail.E1,", "reverse(Tail.E1),", /Second.*reverse/],
  ["ease: @none", "ease: @stretchShorter", /First.*@none/],
  ["into: FoldBack", "into: FoldBack, insetMm: 1", /Second.*insetMm/]
] as const)("rejects invalid two-dart attachment %s → %s", async (from, to, reason) => {
  await expect(plan(tail.replace(from, to))).rejects.toThrow(reason);
});

it("keeps both 48 mm grain-bearing cuts and folds only their shared root", async () => {
  const data = await plan(halfFold, true);
  expect(data.unfilled.Ear).toEqual({ pieces: ["Outer", "Inner"] });
  expect(data.tucks).toEqual({});
  expect(data.pieces.Outer.outline[0].lengthMm).toBe(48);
  expect(data.pieces.Inner.outline).toEqual(data.pieces.Outer.outline);
  expect([data.pieces.Outer.weftDeg, data.pieces.Inner.weftDeg]).toEqual([15, 70]);
  expect(data.inserts).toEqual({
    Mount: { root: { seam: "Rim0", halfFold: { over: "start" }, reverse: false },
      into: "S0", rangeMm: [4, 28], insetMm: 0, ease: "none" }
  });
  const reversed = await plan(halfFold.replace("root: Rim0", "root: reverse(Rim0)").replace("@start", "@end"));
  expect(reversed.inserts.Mount).toEqual({ ...data.inserts.Mount,
    root: { seam: "Rim0", halfFold: { over: "end" }, reverse: true } });
  await expect(plan(halfFold.replace("[4, 28]", "[4, 52]"))).rejects.toThrow(/Mount.*幅/);
  await expect(plan(halfFold.replace("@start", "@both"))).rejects.toThrow(/halfFold/);
  await expect(plan(halfFold.replace("  insert Mount", "  insert Extra(root: Rim1, into: S1, rangeMm: [0, 36])\n  insert Mount")))
    .rejects.toThrow(/halfFold/);
  await expect(plan(tail.replace("root: Tail.E1,", "root: Tail.E1, halfFold: @end,"))).rejects.toThrow(/halfFold/);
});

it("keeps the original rim for a selected open-ended slit", async () => {
  const data = await plan(boundarySlit, true);
  expect(data.pieces.Front.outline).toEqual(data.pieces.Back.outline);
  expect(data.pieces.Front.outline.map(p => p.lengthMm)).toEqual([60, 40, 60, 40]);
  expect(Object.keys(data.seams)).toHaveLength(4);
  expect(data.inserts.Wing).toMatchObject({
    into: { piece: "Front", slit: "Slot", boundaryStart: true, start: [0, 20], end: [24, 20] },
    root: { piece: "Tail", section: "E0", reverse: false }, rangeMm: [3, 21]
  });
  const full = boundarySlit.replaceAll("(18,", "(24,").replace("[3, 21]", "[0, 24]").replace("root: Tail.E0", "root: reverse(Tail.E0)");
  expect((await plan(full)).inserts.Wing).toMatchObject({ root: { reverse: true }, rangeMm: [0, 24] });
  const oblique = boundarySlit.replaceAll("(0, 40)", "(0.2, 40)").replace("(0, 20)", "(0.1, 20)");
  expect((await plan(oblique)).inserts.Wing.into).toMatchObject({ start: [0.1, 20] });
});

it.each([
  ["slitStart: @boundary, ", "", /Wing.*外周/],
  ["@boundary", "@end", /slitStart/],
  ["(0, 20)", "(1, 20)", /Wing.*外周/],
  ["(24, 20)", "(60, 20)", /Wing.*外周/],
  ["(24, 20)", "(61, 20)", /Wing.*外周/],
  ["(24, 20)", "(0, 35)", /Wing.*外周/],
  ["(24, 20)", "(0, 20)", /長さ|同じ|一致/]
] as const)("requires just the mouth on the boundary %s → %s", async (from, to, reason) => {
  await expect(plan(boundarySlit.replace(from, to))).rejects.toThrow(reason);
});

const slit = readFileSync("examples/sewing-slit.nui", "utf8");
const splitBag = readFileSync("examples/sewing-split-bag.nui", "utf8");

it("uses only the selected interior line, measured from its authored start", async () => {
  const data = await plan(slit, true);
  expect(data.pieces.Face).toEqual(data.pieces.Back);
  expect(Object.keys(data.pieces)).toEqual(["Face", "Back", "Tab"]);
  expect(Object.keys(data.seams)).toEqual(["East", "West", "Rest"]);
  expect(data.darts).toEqual({});
  expect(data.inserts).toEqual({
    Center: {
      root: { piece: "Tab", section: "root", reverse: false },
      into: { piece: "Face", slit: "Slot", start: [10, 10], end: [26, 22] },
      rangeMm: [5, 15], insetMm: 0, ease: "none"
    }
  });
  const reversed = await plan(slit.replace("root: Tab.root", "root: reverse(Tab.root)"));
  expect(reversed.inserts.Center).toEqual({ ...data.inserts.Center, root: { ...data.inserts.Center.root, reverse: true } });
  const horizontal = await plan(slit.replace("(26, 22)", "(30, 10)")
    .replace("[5, 15], ease: @none", "[4, 16], ease: @stretchShorter"));
  expect(horizontal.inserts.Center).toMatchObject({
    into: { start: [10, 10], end: [30, 10] }, rangeMm: [4, 16], ease: "stretchShorter"
  });
});

it("keeps slit order on a symmetric host and reflects the repeated insert without reorienting its root", async () => {
  const both = slit.replace("panel FrontCut(outline: [b: B, c: C, d: D, e: E, a: A]", `point StartAxis = coordinate(x: 0, y: 0)
point EndAxis = coordinate(x: 0, y: 40)
panel FrontCut(symmetry: [StartAxis, EndAxis], outline: [a: A, b: B, c: C, d: D]`)
    .replace("  sew East", "  bothSides {\n  sew East")
    .replaceAll("Face.d, Face.e", "Face.d").replaceAll("Back.d, Back.e", "Back.d")
    .replace("  chamber Main", "  }\n  chamber Main");
  const data = await plan(both, true);
  for (const side of ["L", "R"]) {
    const sign = side === "R" ? -1 : 1;
    expect(data.inserts["Center." + side]).toMatchObject({
      into: { piece: "Face", slit: "Slot." + side, start: [10 * sign, 10], end: [26 * sign, 22] },
      root: { piece: "Tab." + side, reverse: false }, rangeMm: [5, 15]
    });
  }
});

it.each([
  ["(26, 22)", "(10, 10)", /Center.*Slot.*長さ|Cut.*(長さ|同じ|一致)/],
  ["(26, 22)", "(50, 22)", /Center.*Slot.*外周/],
  ["(26, 22)", "(55, 22)", /Center.*Slot.*外周/],
  ["[5, 15]", "[11, 21]", /Center.*範囲外/],
  ["[5, 15]", "[5, 16]", /Center.*長さ/],
  ["ease: @none", "insetMm: 1", /Center.*insetMm/],
  ["rangeMm: [5, 15]", "center: Face.mark", /Center.*rangeMm/],
  ["  chamber Main", "  dart Duplicate(diamond: Face.Slot)\n  chamber Main", /Face.Slot.*二重/],
  ["into: Face.Slot", "into: Tab.Slot", /Center.*internal/]
] as const)("rejects invalid slit assignment %s → %s", async (from, to, message) => {
  await expect(plan(slit.replace(from, to))).rejects.toThrow(message);
});

it("rejects reuse by name and overlapping slits under distinct names", async () => {
  const input = slit.replace("  chamber Main", `  piece Another(panel: TabCut)
  free [Another.s, Another.t]
  insert Second(root: Another.root, into: Face.Slot, rangeMm: [5, 15])
  chamber Main`);
  await expect(plan(input)).rejects.toThrow(/Second.*Face.Slot.*二重/);
  const alias = input.replace("Slot: Cut", "Slot: Cut, Also: Cut").replace("Another.root, into: Face.Slot", "Another.root, into: Face.Also");
  await expect(plan(alias)).rejects.toThrow(/Second.*重複/);
});

it("exports a single prefilled bag with two explicit straight or angled root intervals", async () => {
  const straight = splitBag.replace("x: 3,", "x: 5,").replaceAll("8.6, 4.2", "10, 0")
    .replaceAll("(3, 12)", "(5, 12)").replace("[22, 25]", "[20, 25]").replace("[0, 7]", "[0, 5]");
  for (const [text, x, tip] of [[straight, 5, [10, 0]], [splitBag, 3, [8.6, 4.2]]] as const) {
    const data = await plan(text, true);
    expect(Object.keys(data.chambers)).toEqual(["Main", "Bag"]);
    expect(data.chambers.Bag).toEqual({ pieces: ["Top", "Bottom"], pressurePa: 80, fill: "beforeInsert" });
    for (const piece of ["Top", "Bottom"]) {
      expect(data.pieces[piece].outline.slice(0, 3).map(s => s.start)).toEqual([[0, 0], [x, 0], tip]);
      expect(data.pieces[piece].marks).toEqual({ joint: [x, 0] });
    }
    for (const [name, host, range, section] of [["A", "West", [25 - x, 25], "a"], ["B", "East", [0, 10 - x], "b"]] as const) {
      expect(data.inserts["Place" + name]).toEqual({
        root: { seam: "Root" + name, reverse: false }, into: host, rangeMm: range, insetMm: 0, ease: "none"
      });
      for (const [bank, piece] of [["a", "Top"], ["b", "Bottom"]] as const)
        expect(data.seams["Root" + name][bank]).toEqual({ piece, sections: [{ id: section, reverse: false }] });
    }
  }
});

it("resolves bag orientation at the shared station even when banks and traversal swap", async () => {
  const swapped = splitBag.replace("a: [Top.b], b: [Bottom.b]", "a: [reverse(Bottom.b)], b: [reverse(Top.b)]");
  const data = await plan(swapped);
  expect(data.seams.RootB.a).toEqual({ piece: "Bottom", sections: [{ id: "b", reverse: true }] });
  expect(data.inserts.PlaceB.root).toEqual({ seam: "RootB", reverse: true });
  expect(data.inserts.PlaceA.root).toEqual({ seam: "RootA", reverse: false });
});

it.each([
  ["[0, 7]", "[1, 8]", /PlaceB.*つなぎ目/],
  ["root: RootB", "root: reverse(RootB)", /PlaceB.*つなぎ目/],
  ["root: RootA", "root: RootB", /PlaceA.*異なる2区間/],
  ["root: RootA", "root: ReturnSide", /PlaceA.*隣り合う/],
  ["into: East", "into: West", /PlaceA.*別々の sew/],
  ["into: East", "into: RootA", /主室の布/],
  ["[0, 7]", "[0, 7], insetMm: 1", /PlaceB.*insetMm/],
  ["  chamber Bag", "  insert Third(root: OuterSide, into: Rest, rangeMm: [0, 5])\n  chamber Bag", /異なる2区間/]
] as const)("rejects invalid split bag %s → %s", async (from, to, message) => {
  await expect(plan(splitBag.replace(from, to))).rejects.toThrow(message);
});

const dartInsert = readFileSync("examples/sewing-dart-insert.nui", "utf8");
const dartEase = readFileSync("examples/sewing-dart-ease.nui", "utf8");

it("keeps the authored legs and original dimensions for each dart easing mode", async () => {
  const none = dartEase.replaceAll(", ease: @leftIntoRight", "");
  await expect(plan(none)).rejects.toThrow(/FoldFront.*等長/);
  await expect(plan(dartEase.replaceAll("leftIntoRight", "rightIntoLeft"))).rejects.toThrow(/FoldFront.*rightIntoLeft.*32.*30/);
  await expect(plan(dartEase.replaceAll("leftIntoRight", "aIntoB"))).rejects.toThrow(/ease|aIntoB/);
  const eased = await plan(dartEase, true);
  const stretch = await plan(dartEase.replaceAll("leftIntoRight", "stretchShorter"));
  expect(eased.pieces).toEqual(stretch.pieces);
  expect(eased.darts.FoldFront).toMatchObject({ legs: ["E3", "E4"], ease: "leftIntoRight" });
  expect(stretch.darts.FoldFront).toMatchObject({ ease: "stretchShorter" });
  const lengths = eased.pieces.Front.outline.map(p => p.lengthMm);
  expect(lengths[3]).toBeCloseTo(32, 8);
  expect(lengths[4]).toBeCloseTo(30, 8);
  const swapped = dartEase.replace("Front.E3, right: Front.E4", "Front.E4, right: Front.E3");
  await expect(plan(swapped)).rejects.toThrow(/FoldFront.*leftIntoRight/);
  expect((await plan(swapped.replace("leftIntoRight", "rightIntoLeft"))).darts.FoldFront)
    .toMatchObject({ legs: ["E4", "E3"], ease: "rightIntoLeft" });
  const distance = (n: number) => none.replaceAll("47.491933384829665", String(32 + Math.sqrt(n * n - 28 * 28)));
  await expect(plan(distance(30.001))).resolves.toBeDefined();
  await expect(plan(distance(30.0011))).rejects.toThrow(/等長/);
  await expect(plan(none.replaceAll(".E4)", ".E4, toleranceMm: 2)"))).resolves.toBeDefined();
});

it("mounts one flat root on either lip from the mouth without consuming a seam", async () => {
  const left = await plan(dartInsert, true);
  const right = await plan(dartInsert.replace("38.103186781419105", "25.896813218580895"));
  expect(Object.keys(left.seams)).toHaveLength(5);
  expect(left.inserts.Mount).toMatchObject({ into: { dart: "FoldFront" }, center: "Center", root: { reverse: false } });
  expect(left.inserts.Mount).toEqual(right.inserts.Mount);
  for (const data of [left, right]) {
    const [x,y] = data.pieces.Front.marks!.Center;
    expect(30 - Math.hypot(x - 32, y - 37)).toBeCloseTo(13, 7);
  }
  const range = dartInsert.replace("center: Front.Center", "rangeMm: [4, 22]");
  expect((await plan(range.replace("root: Ear.E0", "root: reverse(Ear.E0)"))).inserts.Mount)
    .toMatchObject({ rangeMm: [4, 22], root: { reverse: true } });
  await expect(plan(range.replace("[4, 22]", "[13, 31]"))).rejects.toThrow(/Mount.*範囲外/);
  await expect(plan(dartInsert.replace("38.103186781419105", "32"))).rejects.toThrow(/Mount.*合印/);
  await expect(plan(dartInsert.replace("Front.Center", "Front.unknown"))).rejects.toThrow(/unknown/);
  await expect(plan(dartInsert.replace("center:", "rangeMm: [4,22], center:"))).rejects.toThrow(/rangeMm/);
  await expect(plan(dartInsert.replace("Front.E0]", "Front.E3]"))).rejects.toThrow(/二重/);
  const both = dartInsert.replace("point Notch", "point Other = coordinate(x: 25.896813218580895, y: 52.86666666666667)\npoint Notch")
    .replace("Center: Notch", "Center: Notch, Also: Other")
    .replace(/ {2}piece Ear[^}]+/, block => block + block.replaceAll("Ear", "Twin").replace("Mount", "Pin").replace("Front.Center", "Front.Also"));
  await expect(plan(both)).rejects.toThrow(/Pin.*重なり/);
});

it("binds forward dart targets and preserves the declared side on both mirrored cuts", async () => {
  const paired = dartInsert.slice(0, dartInsert.indexOf("assembly Box")) + `assembly Twin(fabric: Cloth, front: Head.L) {
  bothSides {
    insert Mount(root: Ear.E0, into: Fold, center: Head.Center, width: 18, ease: @none)
    piece Head(panel: HeadCut)
    piece Ear(panel: TabCut)
    free [Ear.E1, Ear.E2, Ear.E3, Ear.E4]
    dart Fold(left: Head.E4, right: Head.E3)
  }
${[0,1,2,5,6].map(i => `  sew Seam${i}(a: [Head.L.E${i}], b: [Head.R.E${i}])`).join("\n")}
  chamber Body(parts: [Head], pressurePa: 170)
}`;
  const json = await plan(paired);
  for (const side of ["L", "R"]) {
    expect(json.darts["Fold." + side]).toMatchObject({ piece: "Head." + side, legs: ["E4", "E3"] });
    expect(json.inserts["Mount." + side]).toMatchObject({ into: { dart: "Fold." + side }, widthMm: 18 });
  }
  await expect(plan(paired.replace("left: Head.E4, right: Head.E3", "diamond: Head.Hidden"))).rejects.toThrow(/外周ダーツ/);
  await expect(plan(paired.replace("left: Head.E4, right: Head.E3", "diamond: Head.Hidden, ease: @none"))).rejects.toThrow(/ひし形.*ease/);
});

it("locates a mark by arc length on either curved leg and accepts a separate prefilled bag", async () => {
  // At t=1/2 this centrally symmetric cubic has half the total length on
  // each side. The arc is longer than its chord. An exact half-width of
  // 15.03 mm therefore fits here, but would exceed the straight dart.
  const wide = dartInsert.replace("ease: @none", "width: 30.06");
  await expect(plan(wide)).rejects.toThrow(/範囲外/);
  const curved = wide.replace(/line Head3 = .*/, "curve Head3 = bezier(start: (42.77032961426901, 65), end: (32, 37), startAngle: -90, startLength: 10, endAngle: -90, endLength: 10)")
    .replace(/line Head4 = .*/, "curve Head4 = bezier(start: (32, 37), end: (21.22967038573099, 65), startAngle: 90, startLength: 10, endAngle: 90, endLength: 10)");
  for (const x of [32 + Math.sqrt(29), 32 - Math.sqrt(29)]) {
    const data = await plan(curved.replace(/point Notch = .*/, `point Notch = coordinate(x: ${x}, y: 51)`));
    expect(data.pieces.Front.outline[3].lengthMm).toBeGreaterThan(30.06);
    expect(data.inserts.Mount).toMatchObject({ center: "Center", widthMm: 30.06 });
  }
  const bag = dartInsert.replace("  free [Ear.E1, Ear.E2, Ear.E3, Ear.E4]", `  piece Lining(panel: TabCut)
  chamber Filling(parts: [Ear, Lining], pressurePa: 240)
${[0,1,2,3,4].map(i => `  sew Root${i}(a: [Ear.E${i}], b: [Lining.E${i}])`).join("\n")}`)
    .replace("root: Ear.E0", "root: Root0");
  const data = await plan(bag);
  await expect(plan(bag.replace("root: Root0", "root: forward(Root0)"))).rejects.toThrow(/Mount.*forward/);
  expect(data.chambers.Filling.fill).toBe("beforeInsert");
  expect(data.inserts.Mount.root).toEqual({ seam: "Root0", reverse: false });
  await expect(plan(bag.replace("into: FoldFront", "into: Bad").replace("  sew Root1", "  dart Bad(left: Ear.E1, right: Ear.E2)\n  sew Root1")))
    .rejects.toThrow(/Mount.*主室/);
});

const easePouch = readFileSync("examples/sewing-ease.nui", "utf8");
const swapRim = (text: string) => text
  .replace("a: [Front.inner, Front.outer], b: [Back.top]", "a: [Back.top], b: [Front.inner, Front.outer]")
  .replace("(Front.h, Back.h)", "(Back.h, Front.h)")
  .replace("@aIntoB", "@bIntoA");

it("keeps natural lengths and one match across a split, a reflection and a swap of the banks", async () => {
  const first = await plan(easePouch, true);
  const swapped = await plan(swapRim(easePouch));
  expect(swapped.pieces).toEqual(first.pieces);
  for (const side of ["L", "R"]) {
    const seam = first.seams["Rim." + side];
    expect(seam).toMatchObject({ ease: "aIntoB", matchMm: [[34, 30]] });
    expect(seam.a.sections).toEqual(["inner", "outer"].map(name => ({ id: name + "." + side, reverse: side === "R" })));
    expect(swapped.seams["Rim." + side]).toEqual({ ...seam, a: seam.b, b: seam.a, ease: "bIntoA", matchMm: [[30, 34]] });
    const length = (bank: typeof seam.a) => bank.sections.reduce((n, section) =>
      n + first.pieces[bank.piece].outline.find(s => s.id === section.id)!.lengthMm, 0);
    expect(length(seam.a)).toBeCloseTo(55, 8);
    expect(length(seam.b)).toBeCloseTo(50, 8);
  }
});

it("reverses the arc-length stations without exchanging which bank is eased", async () => {
  const reversed = easePouch
    .replace("[Front.inner, Front.outer]", "[reverse(Front.outer), reverse(Front.inner)]")
    .replace("[Back.top]", "[reverse(Back.top)]");
  const { seams } = await plan(reversed);
  for (const side of ["L", "R"]) {
    const seam = seams["Rim." + side];
    expect(seam.ease).toBe("aIntoB");
    expect(seam.matchMm).toEqual([[expect.closeTo(21, 8), expect.closeTo(20, 8)]]);
    expect(seam.b.sections).toEqual([{ id: "top." + side, reverse: side === "L" }]);
  }
});

it("uses the arc length of a curved bank, including a match away from section endpoints", async () => {
  const curved = pouch
    .replace("panel Bag(outline:[base:Base, top:Rim])", `panel Bag(outline:[base:Base, top:Rim],marks:[h:Peak])
point Peak=coordinate(x:0,y:20)
point Apex=coordinate(x:0,y:15)
line West=segment(start:(20,0),end:Apex)
line East=segment(start:Apex,end:(-20,0))
panel Short(outline:[base:Base,west:West,east:East],marks:[h:Apex])`)
    .replace("piece Back(panel:Bag)", "piece Back(panel:Short)")
    .replace("a:[Face.base],b:[Back.base]", "a:[reverse(Face.base)],b:[reverse(Back.base)]")
    .replace("b:[Back.top]", "b:[Back.west,Back.east],match:[(Face.h,Back.h)],ease:@aIntoB");
  const json = await plan(curved, true);
  expect(json.seams.RimSeam.matchMm).toEqual([[expect.closeTo(10 * Math.PI, 7), 25]]);
  expect(json.pieces.Face.outline[1].segments[0].kind).toBe("arc");
});

it("reports the offending span in travel order even when the full seam is long enough", async () => {
  const local = easePouch.replace("= 55", "= 52").replace("= 34", "= 33");
  await expect(plan(local)).rejects.toThrow(/Rim.*第2区間.*a: 19\.0000 mm.*b: 20\.0000 mm.*@aIntoB/);
  await expect(plan(swapRim(local))).rejects.toThrow(/Rim.*第2区間.*a: 20\.0000 mm.*b: 19\.0000 mm.*@bIntoA/);
  await expect(plan(easePouch.replace("@aIntoB", "@bIntoA"))).rejects.toThrow(/Rim.*第1区間.*@bIntoA/);
  await expect(plan(local.replace("@aIntoB", "@stretchShorter"))).resolves.toBeDefined();
});

it("accepts an equal or within-tolerance span on either bank, without relaxing ordinary total length checks", async () => {
  const equal = easePouch.replace("= 55", "= 50").replace("= 34", "= 30");
  for (const mode of ["none", "aIntoB", "bIntoA"]) {
    const source = equal.replace("@aIntoB", "@" + mode);
    expect((await plan(source)).seams["Rim.L"].ease).toBe(mode);
    const limit = source.replace("FrontMark: number = 30", "FrontMark: number = 29.8");
    await expect(plan(limit)).resolves.toBeDefined();
    await expect(plan(limit.replace("29.8", "29.799"))).rejects.toThrow(/Rim/);
  }
  // Two 0.15 mm differences individually fit, but 0.30 mm exceeds the total tolerance.
  const longer = equal.replace("= 50", "= 50.3").replace("= 30", "= 30.15");
  await expect(plan(longer.replace("ease: @aIntoB,", ""))).rejects.toThrow(/Rim.*全長/);
  await expect(plan(longer)).resolves.toBeDefined();
});

it("measures both curved dart legs before closing the mouth", async () => {
  // Reflect the two handles about x=13 and reverse the second leg.
  // A longer handle on one side changes the length without moving either endpoint.
  const curved = dartBag
    .replace("line OneIn = segment(start:(10,0),end:(13,-4))",
      "curve OneIn = bezier(start:(10,0),end:(13,-4),startAngle:-90,startLength:2,endAngle:0,endLength:1)")
    .replace("line OneOut = segment(start:(13,-4),end:(16,0))",
      "curve OneOut = bezier(start:(13,-4),end:(16,0),startAngle:0,startLength:1,endAngle:90,endLength:2)");
  const result = await plan(curved, true);
  const [, left, right] = result.pieces.Front.outline;
  expect(left.segments[0].kind).toBe("cubic");
  expect(right.segments[0].kind).toBe("cubic");
  expect(left.lengthMm).toBeGreaterThan(5);
  expect(right.lengthMm).toBeCloseTo(left.lengthMm, 9);
  expect(result.darts.First).toMatchObject({ legs: ["L", "R"] });
  expect(result.seams.Top.a.sections.map(section => section.id)).toEqual(["A", "B"]);
  await expect(plan(curved.replace("endLength:2", "endLength:3"))).rejects.toThrow(/First.*等長/);
});

it("requires a direction or an asymmetric notch when both orientations are possible", async () => {
  const source = pouch.replace("assembly Test", `point Offset = coordinate(x:-12,y:0)
panel Other(outline:[base:Base,top:Rim],marks:[offset:Offset])
assembly Test`).replace("Back(panel:Bag)", "Back(panel:Other)")
    .replace("top:Rim])", "top:Rim],marks:[offset:Offset])");
  await expect(plan(source)).rejects.toThrow(/Bottom.*reverse/);
  const marked = await plan(source.replace("sew Bottom(", "sew Bottom(match:[(Face.offset,Back.offset)],"));
  expect(marked.seams.Bottom.matchMm).toEqual([[8, 8]]);
  const explicit = await plan(source.replace("[Face.base],b:[Back.base]", "[reverse(Face.base)],b:[reverse(Back.base)]"));
  expect(explicit.seams.Bottom.a.sections[0].reverse).toBe(true);
  expect(explicit.seams.Bottom.b.sections[0].reverse).toBe(true);
  expect(explicit.seams.RimSeam).toEqual(marked.seams.RimSeam);
});

const symmetrical = `nui 1
${knit}
point Top=coordinate(x:0,y:20)
point Low=coordinate(x:0,y:0)
point Mark=coordinate(x:-10,y:15)
line Upper=segment(start:Top,end:(-20,10))
line Lower=segment(start:(-20,10),end:Low)
line Center=segment(start:Low,end:Top)
panel FrontCut(symmetry:[Top,Low],outline:[A:Upper,B:Lower],marks:[slot:Mark])
panel BackCut(outline:[A:Upper,B:Lower,C:Center])
module Tab() {
  line Base=segment(start:(0,0),end:(8,0))
  arc Rim=arc(center:(4,0),radius:4,start:0,end:180)
  panel Shape(outline:[base:Base,rim:Rim])
  export { shape:Shape }
}
instance flap=Tab()
assembly Toy(fabric:Knit,front:Face) {
  piece Face(panel:FrontCut)
  bothSides {
    piece Head(panel:BackCut)
    piece One(panel:flap.shape)
    piece Two(panel:flap.shape)
    sew Edge(a:[Face.A,Face.B],b:[Head.A,Head.B])
    sew Root(a:[One.base],b:[Two.base])
    sew Around(a:[One.rim],b:[Two.rim])
    insert Joint(root:Root,into:Edge,center:Face.slot)
  }
  sew Spine(a:[Head.L.C],b:[Head.R.C])
  chamber Body(parts:[Face,Head],pressurePa:165)
  chamber Left(parts:[One.L,Two.L],pressurePa:65)
  chamber Right(parts:[One.R,Two.R],pressurePa:85)
}`;
it.each(["aIntoB", "bIntoA"])("rejects sew-only ease @%s on an insert", async mode => {
  const source = symmetrical.replace("insert Joint(", "insert Joint(ease:@" + mode + ",");
  await expect(plan(source)).rejects.toThrow(/Joint.*ease/);
});

it("exports one symmetric front, two backs and independent paired inserts with center marks",async () => {
  const json = await plan(symmetrical, true);
  expect(Object.keys(json.pieces)).toHaveLength(7);
  expect(json.pieces.Face.marks).toEqual({"slot.L":[-10,15],"slot.R":[10,15]});
  expect(json.pieces["One.R"].outline[1].segments).toEqual([{kind:"arc",center:[-4,0],sweepDeg:-180}]);
  expect(json.seams.Spine.a.piece).toBe("Head.L");
  expect(json.seams["Around.L"].bend).toBe(0);
  expect(json.inserts["Joint.R"]).toMatchObject({center:"slot.R",insetMm:0,ease:"stretchShorter"});
  expect(json.inserts["Joint.R"]).not.toHaveProperty("rangeMm");
  expect(json.chambers.Right).toMatchObject({fill:"beforeInsert",pressurePa:85});
  const changed = await plan(symmetrical.replace("pressurePa:65","pressurePa:70").replace("center:Face.slot","center:Face.slot,insetMm:1,width:7"));
  expect(json.inserts["Joint.R"].root.reverse).toBe(true);
  expect(changed.chambers.Left.pressurePa).toBe(70);
  expect(changed.chambers.Right).toEqual(json.chambers.Right);
  expect(changed.inserts["Joint.L"]).toMatchObject({center:"slot.L",widthMm:7,insetMm:1});
  await expect(plan(symmetrical.replace("x:-10,y:15","x:-10,y:16"))).rejects.toThrow(/合印/);
  await expect(plan(symmetrical.replace("x:-10,y:15","x:0,y:20"))).rejects.toThrow(/範囲外/);
});

const rootDirection = readFileSync("examples/sewing-root-direction.nui", "utf8");

it("attaches both banks of an asymmetric bag from the resolved endpoint on a range or center", async () => {
  for (const centered of [false, true]) {
    const text = centered ? rootDirection.replace("rangeMm: [5, 25]", "center: Front.slot, width: 20") : rootDirection;
    const direct = await plan(text, true);
    const reversed = await plan(text.replace("forward(Base)", "reverse(Base)"));
    const automatic = await plan(text.replace("forward(Base)", "Base"));
    expect(automatic).toEqual(reversed);
    expect(direct.inserts.Mount).toMatchObject({
      root: { seam: "Base", reverse: false },
      ...(centered ? { center: "slot", widthMm: 20 } : { rangeMm: [5, 25] })
    });
    expect(reversed).toEqual({ ...direct, inserts: {
      Mount: { ...direct.inserts.Mount, root: { seam: "Base", reverse: true } }
    } });
    for (const reverse of [false, true]) {
      const mount = (await inspect(reverse ? text.replace("forward(Base)", "reverse(Base)") : text))("Host").inserts[0];
      expect(mount).toMatchObject({ before: 5, width: 20, after: 15 });
      const root = reverse ? [[-20, 0], [0, 0]] : [[0, 0], [-20, 0]];
      const host = [[5, 10], [25, 10]];
      expect(mount.traces!.map(t => t.paths)).toEqual([[root], [root], [host], [host]]);
    }
  }
});

it("keeps explicit root directions through rotations, translations and changes of sew travel", async () => {
  const turn = (x: number, y: number) => rootDirection.replace(
    /^line Bag.*$/gm, line => line.replace(/\((-?\d+), (-?\d+)\)/g, (_, a, b) =>
      "(" + (80 + a * x - b * y) + ", " + (60 + a * y + b * x) + ")"));
  for (const [x, y] of [[1, 0], [-1, 0], [0, 1]]) {
    for (const [flipRoot, flipHost] of [[false, false], [true, false], [false, true]]) {
      let text = turn(x, y);
      if (flipRoot) text = text.replace("[Top.a], b: [Under.a]", "[reverse(Top.a)], b: [reverse(Under.a)]");
      if (flipHost) text = text.replace("[Front.a], b: [Back.a]", "[reverse(Front.a)], b: [reverse(Back.a)]");
      for (const value of ["Base", "forward(Base)", "reverse(Base)"]) {
        const source = text.replace("forward(Base)", value);
        const { doc, evaluation } = await evaluate(source);
        const host = inspectSeamLengths(doc, evaluation, doc.sewingAssemblies![0]).find(row => row.name === "Host")!;
        const mount = host.inserts[0];
        if (value === "Base" && x === 0) {
          expect(() => planSewingJson(doc, evaluation)).toThrow(/直交/);
          expect(mount).toMatchObject({ issue: expect.stringMatching(/直交/), traces: undefined });
          continue;
        }
        const json = planSewingJson(doc, evaluation);
        const reverse = value === "Base" ? (x > 0) !== (flipHost !== flipRoot) : value === "reverse(Base)";
        expect(json.inserts.Mount.root).toEqual({ seam: "Base", reverse });
        const root = [[80, 60], [80 - 20 * x, 60 - 20 * y]];
        if (flipRoot !== reverse) root.reverse();
        const rim = flipHost ? [[35, 10], [15, 10]] : [[5, 10], [25, 10]];
        expect(mount.traces!.map(t => t.paths)).toEqual([[root], [root], [rim], [rim]]);
      }
    }
  }
});

it("keeps forward local to the single, sewn root of a prefilled bag", async () => {
  for (const [source, old, value] of [
    [splitBag, "RootA", "forward(RootA)"],
    [splitBag, "RootB", "forward(RootB)"],
    [toy, "[YFold, EFold]", "forward([YFold, EFold])"],
    [halfFold, "Rim0", "forward(Rim0)"],
    [halfFold.replace("halfFold: @start, ", ""), "Rim0", "forward(Rim0)"],
    [dartInsert, "Ear.E0", "forward(Ear.E0)"],
    [highlight, "Ear.root", "forward(Ear.root)"],
    ...["forward()", "forward(Missing)", "forward(Base, Base)", "forward(reverse(Base))", "reverse(forward(Base))",
      "forward(forward(Base))"].map(value => [rootDirection, "forward(Base)", value]),
  ]) {
    const text = source.replace("root: " + old, "root: " + value);
    const doc = compileFreshCanonicalText(text).currentCompiled;
    const err = doc.diagnostics.find(d => d.message.includes("の root:"));
    expect(err?.physicalSpan?.segments[0]?.from, value).toBe(text.indexOf("root: " + value) + 6);
    expect(doc.sewingAssemblies?.length ?? 0).toBe(0);
  }
  await expect(plan(rootDirection.replace("[5, 25]", "[5, 24]"))).rejects.toThrow(/幅/);
  await expect(plan(rootDirection.replace("[Under.a]", "[Under.b]"))).rejects.toThrow(/二重/);
});

it("honors reverse on a sewn root that already follows the host direction", async () => {
  const aligned = symmetrical.replace("Base=segment(start:(0,0),end:(8,0))", "Base=segment(start:(8,0),end:(0,0))");
  const automatic = await plan(aligned);
  const forward = symmetrical.replace("root:Root", "root:forward(Root)");
  const mirrored = await plan(forward);
  const rows = await inspect(forward);
  for (const side of ["L", "R"]) {
    expect(mirrored.inserts["Joint." + side].root).toEqual({ seam: "Root." + side, reverse: false });
    expect(rows("Edge." + side).inserts[0].traces!.slice(0, 2).map(t => t.paths)).toEqual([
      [[[0, 0], [8, 0]]], [[[0, 0], [8, 0]]]
    ]);
  }
  const directed = await plan(aligned.replace("root:Root", "root:reverse(Root)"));
  for (const side of ["L", "R"]) {
    const joint = "Joint." + side;
    expect(automatic.inserts[joint].root.reverse).toBe(false);
    expect(directed.inserts[joint]).toEqual({
      ...automatic.inserts[joint],
      root: { seam: "Root." + side, reverse: true }
    });
  }
});

it("matches individually drawn panels and seams on both sides of the seven-piece assembly", async () => {
  // Use straight-sided tabs so both drawings have exactly representable endpoints.
  const repeated = symmetrical.replace("arc Rim=arc(center:(4,0),radius:4,start:0,end:180)",
    "line Rim=polyline(points:[(8,0),(4,6),(0,0)])");
  const leftAndRight = `line UpperR=segment(start:Top,end:(20,10))
line LowerR=segment(start:(20,10),end:Low)
panel BackR(outline:[A:UpperR,B:LowerR,C:Center])
line BaseR=segment(start:(0,0),end:(-8,0))
line RimR=polyline(points:[(-8,0),(-4,6),(0,0)])
panel TabR(outline:[base:BaseR,rim:RimR])
assembly Toy(fabric:Knit,front:Face) {
  piece Face(panel:FrontCut)
  piece HeadL(panel:BackCut)
  piece OneL(panel:flap.shape)
  piece TwoL(panel:flap.shape)
  sew EdgeL(a:[Face.L.A,Face.L.B],b:[HeadL.A,HeadL.B])
  sew RootL(a:[OneL.base],b:[TwoL.base])
  sew AroundL(a:[OneL.rim],b:[TwoL.rim])
  insert JointL(root:RootL,into:EdgeL,center:Face.L.slot)
  piece HeadR(panel:BackR)
  piece OneR(panel:TabR)
  piece TwoR(panel:TabR)
  sew EdgeR(a:[Face.R.A,Face.R.B],b:[HeadR.A,HeadR.B])
  sew RootR(a:[OneR.base],b:[TwoR.base])
  sew AroundR(a:[OneR.rim],b:[TwoR.rim])
  insert JointR(root:RootR,into:EdgeR,center:Face.R.slot)
  sew Spine(a:[HeadL.C],b:[HeadR.C])
  chamber Body(parts:[Face,HeadL,HeadR],pressurePa:165)
  chamber Left(parts:[OneL,TwoL],pressurePa:65)
  chamber Right(parts:[OneR,TwoR],pressurePa:85)
}`;
  const separate = await plan(repeated.split("assembly Toy")[0] + leftAndRight);
  // Only rename the seven repeated declarations, keeping section and mark IDs intact.
  const expanded = JSON.stringify(await plan(repeated)).replace(/"(Head|One|Two|Edge|Root|Around|Joint)\.([LR])"/g, '"$1$2"');
  expect(JSON.parse(expanded)).toEqual(JSON.parse(JSON.stringify(separate)));
});

it("shares axis marks once, mirrors the grain, and rejects a missing center", async () => {
  const source = symmetrical.replace("slot:Mark", "slot:Mark,pole:Top").replace("weftDeg:0", "weftDeg:17");
  const json = await plan(source);
  expect(json.pieces.Face.marks).toEqual({ "slot.L": [-10, 15], "slot.R": [10, 15], pole: [0, 20] });
  expect(json.pieces["Head.L"].weftDeg).toBe(17);
  expect(json.pieces["Head.R"].weftDeg).toBe(-17);
  expect(Object.keys(json.chambers)).toEqual(["Body", "Left", "Right"]);
  await expect(plan(source.replace("Face.slot", "Face.unknown"))).rejects.toThrow(/Joint.L.*unknown/);
});

it("retains the side of a symmetric section when sewing opposite halves of identical panels", async () => {
  const source =
    symmetrical.split("  bothSides")[0] +
    `  piece Back(panel:FrontCut)
  sew First(a:[Face.L.A,Face.L.B],b:[Back.R.A,Back.R.B])
  sew Last(a:[Face.R.A,Face.R.B],b:[Back.L.A,Back.L.B])
  chamber Main(parts:[Face,Back],pressurePa:90)
}`;
  const { seams } = await plan(source);
  expect(seams.First.a.sections).toEqual([
    { id: "A.L", reverse: false },
    { id: "B.L", reverse: false }
  ]);
  expect(seams.First.b.sections).toEqual([
    { id: "A.R", reverse: true },
    { id: "B.R", reverse: true }
  ]);
});

it("checks the physical root left by inset and requires a matching interval without easing", async () => {
  const joint = (args: string) => plan(symmetrical.replace("center:Face.slot", "center:Face.slot," + args));
  await expect(joint("width:7,ease:@none")).rejects.toThrow(/Joint.*根元/);
  await expect(joint("insetMm:5")).rejects.toThrow(/Joint.*根元/);
  await expect(joint("insetMm:2,ease:@none")).rejects.toThrow(/Joint.*根元/);
  // The chord at height 2 of a radius 4 circle is 2 sqrt(12).
  const clipped = await joint("insetMm:2,width:6.92820323,ease:@none");
  expect(clipped.inserts["Joint.R"]).toMatchObject({ widthMm: expect.closeTo(2 * Math.sqrt(12), 7) });
});

it("rejects mismatched stations on bag layers even if the root seam allows easing", async () => {
  const source = symmetrical
    .replace(
      "  panel Shape(outline:[base:Base,rim:Rim])",
      `  point A=coordinate(x:2,y:0)
  point B=coordinate(x:6,y:0)
  panel Shape(outline:[base:Base,rim:Rim],marks:[p:A,q:B])`
    )
    .replace("sew Root(", "sew Root(match:[(One.p,Two.q)],ease:@stretchShorter,");
  await expect(plan(source)).rejects.toThrow(/Root.*先詰め/);
});

const flap = pouch.replace("assembly Test", cut("Tab", 10) + "\nassembly Test").replace(
  "  chamber Body",
  `  piece Flap(panel:TabCut)
  dart Fold(left:Flap.L,right:Flap.R)
  insert Pin(root:Flap.D,into:Bottom,rangeMm:[2,38])
  free [Flap.A,Flap.B,Flap.C,Flap.E]
  chamber Body`
);

it("closes a dart or a self-seam on an unpressurized cut with one root", async () => {
  const dart = await plan(flap);
  expect(dart.darts.Fold).toMatchObject({ piece: "Flap", legs: ["L", "R"] });
  expect(dart.inserts.Pin).toMatchObject({ root: { piece: "Flap", section: "D" }, insetMm: 0 });
  const sewn = await plan(flap.replace("dart Fold(left:Flap.L,right:Flap.R)", "sew Fold(a:[Flap.L],b:[reverse(Flap.R)])"));
  expect(sewn.seams.Fold).toMatchObject({
    a: { piece: "Flap", sections: [{ id: "L", reverse: false }] },
    b: { piece: "Flap", sections: [{ id: "R", reverse: true }] }
  });
});

it("checks both ends of each root after closing a dart on a single host seam", async () => {
  const joined = flap.replace("Flap.D,into:Bottom,rangeMm:[2,38]", "Flap.A,into:Bottom,rangeMm:[0,10]")
    .replace("free [Flap.A,Flap.B,", "insert Next(root:Flap.B,into:Bottom,rangeMm:[10,30])\n  free [Flap.D,");
  expect((await plan(joined)).inserts.Next).toMatchObject({ rangeMm: [10, 30] });
  const backwards = await plan(joined.replace("[0,10]", "[30,40]"));
  expect(backwards.inserts.Pin.root.reverse).toBe(true);
  expect(backwards.inserts.Next.root.reverse).toBe(true);
  // The receiver collapses partition cuts within 1e-8 mm. It still
  // checks the authored ranges for overlap before partitioning.
  const near = await plan(joined.replace("[10,30]", "[10.000000005,30]"));
  expect(near.inserts.Next).toMatchObject({ rangeMm: [10.000000005, 30] });
  await expect(plan(joined.replace("[10,30]", "[10.00000002,30]"))).rejects.toThrow(/Next.*つなぎ目/);
  await expect(plan(joined.replace("[10,30]", "[9.999999995,30]"))).rejects.toThrow(/Next.*重なり/);
  // Covering both the diameter and the semicircle would close the host run.
  const closed = joined.replace("[0,10]", "[0,40]").replace("Bottom,rangeMm:[10,30]", "RimSeam,rangeMm:[0,62.83185307179586]");
  await expect(plan(closed)).rejects.toThrow(/Next.*閉じる/);
  await expect(plan(joined.replace("[10,30]", "[11,31]"))).rejects.toThrow(/Next.*つなぎ目/);
  await expect(plan(joined.replace("[10,30]", "[9,29]"))).rejects.toThrow(/Next.*重なり/);
  await expect(plan(joined.replace("[10,30]", "[10,41]"))).rejects.toThrow(/Next.*範囲外/);
});

it("rejects malformed folds, a closed root and positive inset only on shaped inserts", async () => {
  await expect(plan(flap.replaceAll("(13,-4)", "(14,-4)"))).rejects.toThrow(/Fold.*等長/);
  await expect(plan(flap.replace("Flap.L,right:Flap.R", "Flap.C,right:Flap.E")
    .replace("Flap.B,Flap.C,Flap.E", "Flap.B,Flap.L,Flap.R"))).rejects.toThrow(/Fold.*隣り合う/);
  await expect(plan(flap.replace("dart Fold(left:Flap.L,right:Flap.R)",
    "sew Fold(a:[reverse(Flap.L)],b:[reverse(Flap.R)])"))).rejects.toThrow(/Fold.*縫い方向/);
  await expect(plan(flap.replace("Flap.C,Flap.E]", "Flap.L,Flap.R]")
    .replace("dart Fold(left:Flap.L,right:Flap.R)", "sew Tube(a:[Flap.C],b:[Flap.E])"))).rejects.toThrow(/Pin.*開いた線/);
  await expect(plan(flap.replace("insert Pin(", "insert Pin(insetMm:1,"))).rejects.toThrow(/Pin.*insetMm/);
});

const hair = readFileSync("examples/sewing-back-hair.nui", "utf8");

it("identifies the same crown after projection or round-off at a seam endpoint", async () => {
  // Translating the circle changes the last bit of the measured radius.
  const decimal = hair.replace("Radius: number = 30", "Radius: number = 30.1");
  const translated = await plan(decimal);
  expect(translated.inserts).toEqual((await plan(decimal.replace("-3.5 * Radius", "0"))).inserts);
  expect(translated.inserts.RightRoot).toMatchObject({ rangeMm: [0, 30.1 * Math.PI / 2] });

  // One continuous head seam. A mark at 45 degrees places the first
  // root's end at 90 degrees, the same station as the explicit second root.
  const centred = hair.replace("panel Head(outline:", `const Both: number = 2 * Root
point Notch = coordinate(x: -3.5 * Radius + Radius / sqrt(2), y: Radius / sqrt(2))
panel Head(marks: [mid: Notch], outline:`)
    .replace("sew Right(a: [Face.right], b: [Back.right])", "sew Right(a: [Face.right, Face.left], b: [Back.right, Back.left])")
    .replace("sew Left(a: [Face.left], b: [Back.left])", "")
    .replace("into: Right, rangeMm: [0, Root]", "into: Right, center: Face.mid, width: Root")
    .replace("into: Left, rangeMm: [0, Root]", "into: Right, rangeMm: [Root, Both]");
  const { inserts } = await plan(centred);
  expect(inserts.RightRoot).toMatchObject({ center: "mid", root: { reverse: false } });
  expect(inserts.LeftRoot).toMatchObject({ rangeMm: [15 * Math.PI, 30 * Math.PI], root: { reverse: false } });
});

it("rejects a loop even when the last root stops a rounding error short of the first temple", async () => {
  const loop = hair.replace("Hair.t1, ", "").replace("  sew CenterHair", `  free [Hair.R.t1]
  insert Return(root: Hair.L.t1, into: Jaw, rangeMm: [0, 94.24777960769377])
  sew CenterHair`);
  await expect(plan(loop)).rejects.toThrow(/Return.*閉じる/);
  expect((await plan(loop.replace("94.24777960769377", "90"))).inserts.Return).toMatchObject({ rangeMm: [0, 90] });
});

it.each(["a", "b", "match"])("requires a surviving host interval after a cut from %s", async source => {
  // 15π, 47.12388981 and 47.123889815 collapse to the first station.
  // Only the last distance is more than 1e-8 mm beyond that retained cut.
  const a = source === "a" ? "Face.right, Face.left" : "Face.top";
  const b = source === "b" ? "Back.right, Back.left" : "Back.top";
  const match = source === "match" ? ", match: [(Face.mid, Back.mid)]" : "";
  const split = hair.replace("assembly BackHair", `arc Upper = arc(center: Center, radius: Radius, start: 0, end: 180)
point Crown = coordinate(x: -3.5 * Radius, y: Radius)
panel Smooth(outline: [top: Upper, jaw: Lower], marks: [mid: Crown])
assembly BackHair`)
    .replace("Face(panel: Head)", `Face(panel: ${source === "a" ? "Head" : "Smooth"})`)
    .replace("Back(panel: Head)", `Back(panel: ${source === "b" ? "Head" : "Smooth"})`)
    .replace(/sew Right.*\n +sew Left.*/, `sew Up(a: [${a}], b: [${b}]${match})`)
    .replace("a: [Face.jaw], b: [Back.jaw]", "a: [reverse(Face.jaw)], b: [reverse(Back.jaw)]")
    .replace("into: Right, rangeMm: [0, Root]", "into: Up, rangeMm: [0, 47.12388981]")
    .replace("into: Left, rangeMm: [0, Root]", "into: Up, rangeMm: [47.123889815, 94.24777960769379]");
  await expect(plan(split)).rejects.toThrow(/LeftRoot.*取付区間.*残りません/);
  const control = await plan(split.replace("47.123889815", "47.12388981"));
  expect(control.inserts.LeftRoot).toMatchObject({ rangeMm: [47.12388981, 94.24777960769379] });
});

it("sews one symmetric cut from temple to crown to temple without pressurizing its free tips", async () => {
  const result = await plan(hair, true);
  const json = JSON.parse(JSON.stringify(result)) as typeof result;
  expect(Object.keys(json.pieces).sort()).toEqual(["Back", "Face", "Hair"]);
  expect(Object.keys(json.chambers)).toEqual(["Body"]);
  expect(json.chambers.Body.pieces).toEqual(["Face", "Back"]);
  expect(Object.keys(json.darts).sort()).toEqual(["Fold.L", "Fold.R"]);
  expect(json.darts["Fold.L"]).toMatchObject({ piece: "Hair", legs: ["inner.L", "outer.L"] });
  expect(json.darts["Fold.R"]).toMatchObject({ piece: "Hair", legs: ["inner.R", "outer.R"] });
  expect(Object.keys(json.seams).sort()).toEqual(["CenterHair", "Jaw", "Left", "Right"]);
  expect(json.seams.CenterHair).toMatchObject({
    a: { piece: "Hair", sections: [{ id: "back.R", reverse: true }] },
    b: { piece: "Hair", sections: [{ id: "back.L", reverse: false }] }
  });
  // Two quarter circles of radius 30. The end of Right and start of Left
  // meet at the crown, as do the two outer ends of the centre seam.
  const length = 15 * Math.PI;
  expect(Object.keys(json.inserts).sort()).toEqual(["LeftRoot", "RightRoot"]);
  for (const [side, host] of [["L", "Left"], ["R", "Right"]]) {
    const section = (name: string) => json.pieces.Hair.outline.find(s => s.id === name + "." + side)!;
    expect(section("base").lengthMm).toBeCloseTo(length, 8);
    expect(section("back").lengthMm).toBeCloseTo(0.44 * length, 8);
    for (const leg of ["inner", "outer"])
      expect(section(leg).lengthMm).toBeCloseTo(Math.hypot(0.11, 0.58) * length, 8);
    expect(json.inserts[host + "Root"]).toMatchObject({
      root: { piece: "Hair", section: "base." + side, reverse: false }, into: host,
      rangeMm: [0, expect.closeTo(length, 8)], insetMm: 0
    });
    expect(json.seams[host].a).toEqual({ piece: "Face", sections: [{ id: host.toLowerCase(), reverse: false }] });
  }
  const tips = ["L", "R"].flatMap(side =>
    Array.from({ length: 9 }, (_, i) => ({ piece: "Hair", section: `t${i + 1}.${side}` }))
  );
  expect(json.free).toHaveLength(18);
  expect(json.free).toEqual(expect.arrayContaining(tips));
});

it("keeps the same stitches for explicit halves and reordered roots before the folds", async () => {
  const [prefix, block] = hair.split("  bothSides {");
  const [body, rest] = block.split("\n  }");
  const halves = ["R", "L"].map(side =>
    body.replaceAll("Hair.", "Hair." + side + ".").replace("Fold(", "Fold" + side + "(")
  );
  const roots = rest.split("\n").filter(line => line.includes("insert ")).reverse();
  const explicit = [prefix, ...roots, ...halves, rest.replace(/^ +insert .*/gm, "")].join("\n");
  const result = await plan(explicit);
  const original = await plan(hair);
  expect(result.darts).toEqual({ FoldL: original.darts["Fold.L"], FoldR: original.darts["Fold.R"] });
  expect(result.inserts).toEqual(original.inserts);
  expect(result.seams).toEqual(original.seams);
  expect(result.free).toEqual(expect.arrayContaining(original.free));
  // The second a-side can be on the other cut. Its crown is the same
  // physical vertex only after the host seams have been sewn.
  const swapped = await plan(hair.replace("a: [Face.left], b: [Back.left]", "a: [Back.left], b: [Face.left]"));
  expect(swapped.inserts).toEqual(original.inserts);
});

it("rejects disconnected hair, reversed crown alignment and inconsistent host stations", async () => {
  await expect(plan(hair.replace(/sew CenterHair.*/, "free [Hair.R.back, Hair.L.back]"))).rejects.toThrow(/根元.*開いた線/);
  await expect(plan(hair.replace("root: Hair.L.base", "root: reverse(Hair.L.base)"))).rejects.toThrow(/LeftRoot.*reverse/);
  await expect(plan(hair.replace("into: Left, rangeMm: [0", "into: Left, rangeMm: [1"))).rejects.toThrow(/LeftRoot.*つなぎ目/);
});

const fringe = readFileSync("examples/sewing-fringe.nui", "utf8");
const toy = readFileSync("examples/sewing-folded-arm.nui", "utf8");
const withoutDart = (paths: string) => fringe
  .replace(/arc RightRoot[^]*?line Tips/, paths + "\nline Tips")
  .replace("a: In, b: Out, ", "")
  .replace("  dart D(left: Bang.a, right: Bang.b)\n", "");

// The handle is the solution of 2 ∫|B'(t)|dt = 15π for two 45° cubics,
// evaluated independently by quadrature. Their straight chords are shorter.
const cubicFringe = withoutDart(`const H: number = 7.956064063672596
const Q: number = 30 / sqrt(2)
curve R1 = bezier(start: (30,0), end: (Q,Q), startAngle: 90, startLength: H, endAngle: 135, endLength: H)
curve R2 = bezier(start: (Q,Q), end: (0,30), startAngle: 135, startLength: H, endAngle: 180, endLength: H)
curve L1 = bezier(start: (0,30), end: (-Q,Q), startAngle: 180, startLength: H, endAngle: 225, endLength: H)
curve L2 = bezier(start: (-Q,Q), end: (-30,0), startAngle: 225, startLength: H, endAngle: 270, endLength: H)
line RightRoot = join(paths: [R1,R2], closed: false)
line LeftRoot = join(paths: [L1,L2], closed: false)`);

it("centres two roots by path length and keeps the crown, matched stations and loose tips", async () => {
  for (const [text, kinds] of [[fringe, ["arc"]], [cubicFringe, ["cubic", "cubic"]]] as const) {
    const json = await plan(text);
    expect(json.pieces.Bang.facing).toBe("front");
    expect(json.pieces.Face).not.toHaveProperty("facing");
    expect(json.chambers.Body.pieces).toEqual(["Face", "Back"]);
    expect(json.free).toEqual([{ piece: "Bang", section: "ends" }]);
    expect(Object.keys(json.darts)).toEqual(text === fringe ? ["D"] : []);
    expect(Object.keys(json.seams)).toEqual(["Right", "Left", "Jaw"]);
    for (const [key, section, host] of [["X", "r", "Right"], ["Y", "l", "Left"]]) {
      const path = json.pieces.Bang.outline.find(p => p.id === section)!;
      expect(path.segments.map(s => s.kind)).toEqual(kinds);
      expect(path.lengthMm).toBeCloseTo(15 * Math.PI, 5);
      expect(json.inserts[key]).toEqual({
        root: { piece: "Bang", section, reverse: false }, into: host, center: section + "m", insetMm: 0, ease: "none"
      });
      expect(json.seams[host].matchMm[0][0]).toBeCloseTo(7.5 * Math.PI, 6);
    }
    await expect(plan(text.replace("center: Face.rm", "center: Face.rm, width: 42.42640687"))).rejects.toThrow(/X.*長さ/);
  }
  const back = await plan(cubicFringe.replace("@front", "@back"));
  expect(back.pieces.Bang.facing).toBe("back");
  expect(back.front).toBe("Face");
  expect(back.inserts).toEqual((await plan(cubicFringe)).inserts);
});

it("measures a line, quarter circle and cubic in a single root and rejects a positive inset", async () => {
  // The collinear cubic contributes exactly 2 mm to the 2 + 14π + 2 mm path.
  const mixed = withoutDart(`line P = segment(start:(30,0), end:(30,2))
arc Q = arc(center:(2,2), radius:28, start:0, end:90)
curve R = bezier(start:(2,30), end:(0,30), startAngle:180, startLength:0.7, endAngle:180, endLength:0.7)
line RightRoot = join(paths:[P,Q,R],closed:false)
curve S = bezier(start:(0,30),end:(-2,30),startAngle:180,startLength:0.7,endAngle:180,endLength:0.7)
arc T = arc(center:(-2,2),radius:28,start:90,end:180)
line U = segment(start:(-30,2),end:(-30,0))
line LeftRoot = join(paths:[S,T,U],closed:false)`).replace("Radius: number = 30", "Radius: number = 28 + 8 / pi");
  const json = await plan(mixed);
  const [right, left] = json.pieces.Bang.outline;
  expect(right.segments.map(s => s.kind)).toEqual(["line", "arc", "cubic"]);
  expect(left.segments.map(s => s.kind)).toEqual(["cubic", "arc", "line"]);
  for (const path of [right, left]) expect(path.lengthMm).toBeCloseTo(4 + 14 * Math.PI, 7);
  await expect(plan(mixed.replace("insert X(", "insert X(insetMm:1,"))).rejects.toThrow(/X.*insetMm/);
});

it.each([7, 9])("joins the two ear roots at the three-piece seam junction after %i mm", async top => {
  const json = await plan(toy.replace("EarTop: number = 7", "EarTop: number = " + top));
  const end = 15 * Math.PI;
  expect(json.pieces.Ear.marks).toEqual({ split: [40 + top, 0] });
  expect(json.pieces.Ear.outline[1].start).toEqual([40 + top, 0]);
  expect(json.inserts.Above).toMatchObject({
    root: { piece: "Ear", section: "u", reverse: false }, into: "Left", rangeMm: [end - top, end]
  });
  expect(json.inserts.Below).toMatchObject({
    root: { piece: "Ear", section: "v", reverse: false }, into: "Jaw", rangeMm: [0, 18 - top]
  });
  expect(json.free).toContainEqual({ piece: "Ear", section: "edge" });
  expect(json.chambers.Body.pieces).toEqual(["Face", "Back", "Chin"]);
  expect(json.seams.Left.b.piece).toBe("Back");
  expect(json.seams.Jaw.b.piece).toBe("Chin");
});

it("exports separate cut geometry and explicit shoulder correspondence in either mount direction", async () => {
  const json = await plan(toy);
  const { Top, Under } = json.pieces;
  expect(Top.marks).toMatchObject({ tip: [0, -14], a: [-9, -20], d: [9, -20] });
  expect(Under.marks).toMatchObject({ tip: [45, -26], a: [36, -20], d: [54, -20] });
  expect(Top.outline[2].segments.map(s => s.kind)).toEqual(["arc"]);
  expect(Under.outline[2].segments.map(s => s.kind)).toEqual(["line", "line"]);
  const thumb = Math.sqrt(20.5) * Math.PI / 2;
  for (const cut of [Top, Under]) expect(cut.outline[2].lengthMm).toBeCloseTo(thumb, 7);
  for (const d of json.seams.Outside.matchMm[0]) expect(d).toBeCloseTo(29 + thumb, 7);
  expect(json.seams.YFold).toMatchObject({
    a: { piece: "Top", sections: [{ id: "ya", reverse: false }] },
    b: { piece: "Top", sections: [{ id: "dy", reverse: true }] }
  });
  expect(json.seams.EFold).toMatchObject({
    a: { piece: "Under", sections: [{ id: "ea", reverse: true }] },
    b: { piece: "Under", sections: [{ id: "de", reverse: false }] }
  });
  expect(json.inserts.Shoulder).toMatchObject({
    root: { fold: ["YFold", "EFold"], reverse: false }, into: "Jaw", rangeMm: [25, 25 + 2 * Math.sqrt(117)]
  });
  expect(json.chambers.Arm).toEqual({ pieces: ["Top", "Under"], pressurePa: 150, fill: "beforeInsert" });
  const flipped = await plan(toy.replace("[YFold, EFold]", "reverse([YFold, EFold])"));
  expect(flipped.inserts.Shoulder.root).toEqual({ fold: ["YFold", "EFold"], reverse: true });
  expect(flipped.seams).toEqual(json.seams);
});

it.each([
  ["Ear.v, into: Jaw, rangeMm: [0, EarBottom]", "Ear.v, into: Jaw, rangeMm: [1, 12]", /Below.*つなぎ目/],
  ["root: Ear.u", "root: reverse(Ear.u)", /Above.*reverse/],
  ["root: Ear.v", "insetMm: 1, root: Ear.v", /Below.*insetMm/],
  ["[0, EarBottom]", "[0, 100]", /Below.*範囲外/],
  ["[YFold, EFold]", "[EFold, YFold]", /EFold.*折り位置/],
  ["[reverse(Under.ea)], b: [Under.de]", "[Under.de], b: [reverse(Under.ea)]", /EFold.*合印/],
  ["insert Shoulder(", "insert Shoulder(insetMm: 1, ", /Shoulder.*insetMm/],
  ["sew Outside(", "sew Outside(ease: @stretchShorter,", /Outside.*等長/],
  ["(45,-26)", "(44,-26)", /EFold.*全長/],
  ["(33.5 - 4 * Rise", "(32.5 - 4 * Rise", /Outside.*全長/],
  ["(40 + EarTop,0)", "(60,0)", /EarCut.*自己交差/]
] as const)("diagnoses an invalid split or fold at %s → %s", async (from, to, issue) => {
  await expect(plan(toy.replace(from, to))).rejects.toThrow(issue);
});

it("checks internal junctions of the bag perimeter even between equal-length seams", async () => {
  let split = toy;
  for (const [suffix, start, x] of [["A", "YA", -9], ["B", "EA", 36]] as const) {
    const side = "Side" + suffix;
    const lines = ["First", "Second", "Third", "Side"].map((name, i, names) => {
      const prev = i === 0 ? start : names[i - 1] + suffix;
      return `line ${name}${suffix} = segment(start: ${prev}#end, end: (${x},${[-27,-34,-41,-49][i]}))`;
    });
    split = split.replace(new RegExp("line " + side + " = .*"), lines.join("\n"))
      .replace("side: " + side, `one: First${suffix}, two: Second${suffix}, three: Third${suffix}, side: ${side}`);
  }
  split = split.replace("  sew Outside(", `  sew Start(a: [reverse(Top.one)], b: [reverse(Under.one)])
  sew Middle(a: [reverse(Top.two)], b: [reverse(Under.two)])
  sew Last(a: [reverse(Top.three)], b: [reverse(Under.three)])
  sew Outside(`);
  const control = await plan(split);
  expect(control.seams.Middle.b.sections).toEqual([{ id: "two", reverse: true }]);
  const twisted = split.replace(/Under\.(two|three)/g, (_, id) => id === "two" ? "Under.three" : "Under.two");
  await expect(plan(twisted)).rejects.toThrow(/Middle.*外周/);
});

it("matches the opposite ear and retains unequal shoulder widths", async () => {
  const opposite = toy.replace("Crown - EarTop", "2 * Crown - (18 - EarTop)\nconst JawEnd: number = 2 * Crown")
    .replace("Left, rangeMm: [EarStart, Crown]", "Right, rangeMm: [0, EarTop]")
    .replace("Jaw, rangeMm: [0, EarBottom]", "Jaw, rangeMm: [EarStart, JawEnd]")
    .replace("(45,-26)", "(45,-24)").replace("2 * sqrt(117)", "sqrt(117) + sqrt(97)");
  const json = await plan(opposite);
  expect(json.inserts.Above).toMatchObject({ into: "Right", root: { reverse: true } });
  expect(json.inserts.Below).toMatchObject({ into: "Jaw", root: { reverse: true } });
  expect(json.inserts.Shoulder).toMatchObject({ rangeMm: [25, 25 + Math.sqrt(117) + Math.sqrt(97)] });
});

it("keeps a single curved root open on a closed host seam", async () => {
  const source = (width: number) => pouch.slice(0, pouch.indexOf("panel Bag")) + `
line Base = polyline(points:[(0,0),(20,0),(20,20),(0,20)],closed:true)
panel Head(outline:[edge:Base])
arc Fringe = arc(center:(0,0),radius:${width} / pi,start:0,end:180)
line Tip = segment(start:Fringe#end,end:Fringe#start)
panel Hair(outline:[root:Fringe,tips:Tip])
assembly Test(fabric:Knit,front:Face) {
  piece Face(panel:Head)
  piece Back(panel:Head)
  sew Rim(a:[Face.edge], b:[Back.edge])
  chamber Body(parts:[Face,Back],pressurePa:180)
  piece Bang(panel:Hair,facing:@front)
  insert Pin(root:reverse(Bang.root),into:Rim,rangeMm:[0,${width}],ease:@none)
  free [Bang.tips]
}`;
  expect((await plan(source(60))).inserts.Pin.root).toEqual({ piece: "Bang", section: "root", reverse: true });
  await expect(plan(source(80))).rejects.toThrow(/Pin.*閉じる/);
});

const accessory = pouch
  .replace(
    "panel Bag(outline:[base:Base, top:Rim])",
    `point Mount=coordinate(x:0,y:10)
point Root=coordinate(x:20,y:0)
panel Bag(outline:[base:Base, top:Rim],marks:[spot:Mount,tip:Root])`
  )
  .replace(
    "  chamber Body",
    `  piece One(panel:Bag)
  piece Two(panel:Bag)
  sew Flat(a:[One.base],b:[Two.base])
  sew Round(a:[One.top],b:[Two.top])
  chamber Extra(parts:[One,Two],pressurePa:240)
  attach Pin(part:One.tip,to:Back.spot,join:@surfacePoint,side:@outside,direction:@down,rootAngleDeg:36,bendLengthMm:19,endAngleDeg:0,bendProfile:@circular)
  chamber Body`
  );
function formatSewingSource(source: string) {
  const options = { insertSpaces: true, tabSize: 2 };
  const edits = queryDslFormatting({ normalizedSource: source, options });
  const formatted = edits.reduceRight((text, { range, newText }) =>
    text.slice(0, range.from) + newText + text.slice(range.to), source);
  expect(queryDslFormatting({ normalizedSource: formatted, options })).toEqual([]);
  return formatted;
}

it.each([
  ["arc and color", pouch, "linearRGB: (0.2, 0.3, 0.4)"],
  ["darts and easing", dartBag.replace("sew Top(", "sew Top(match:[(Front.notch,Back.notch)],ease:@stretchShorter,"), "match: [(Front.notch, Back.notch)]"],
  ["mirrored inserts", symmetrical, "marks: [slot: Mark]"],
  ["surface attachment", accessory, "marks: [spot: Mount, tip: Root]"],
])("preserves the complete sewing JSON after formatting %s", async (_, source, formattedFragment) => {
  const formatted = formatSewingSource(source);
  expect(formatted).toContain(formattedFragment);
  expect(JSON.stringify(await plan(formatted))).toBe(JSON.stringify(await plan(source)));
});

it.each([
  ["Body", "afterSewing", pouch],
  ["Right", "beforeInsert", symmetrical],
  ["Extra", "beforeAttach", accessory]
] as const)("infers the same fill for %s as an explicit @%s", async (name, timing, source) => {
  const withTiming = (fill: string) => source.replace("chamber " + name + "(", "chamber " + name + "(fill:@" + fill + ",");
  const inferred = await plan(source);
  expect(inferred.chambers[name].fill).toBe(timing);
  expect(await plan(formatSewingSource(withTiming(timing)))).toEqual(inferred);
  await expect(plan(withTiming(timing === "afterSewing" ? "beforeAttach" : "afterSewing")))
    .rejects.toThrow(/invalid-sewing-fill/);
});

it("rejects a disconnected cut even when a dart consumes its entire rim", async () => {
  const source = pouch
    .replace("assembly Test", `arc Lower=arc(center:(0,0),radius:Radius,start:180,end:360)
panel Disk(outline:[top:Rim,bottom:Lower])
assembly Test`)
    .replace("  chamber Body(parts:[Face,Back]", `  piece Loose(panel:Disk)
  dart Fold(left:Loose.top,right:Loose.bottom)
  chamber Body(parts:[Face,Back,Loose]`);
  const line = source.split("\n").findIndex(row => row.includes("chamber Body")) + 1;
  await expect(plan(source)).rejects.toThrow(line + " 行目 Body の Loose");
});

it("requires matching filled layers, one perimeter bend and a strictly interior host anchor", async () => {
  expect((await plan(accessory)).attachments.Pin.to.xyMm).toEqual([0, 10]);
  await expect(plan(accessory.replace("x:0,y:10", "x:0,y:21"))).rejects.toThrow(/Pin.*内側/);
  await expect(plan(accessory.replace("x:0,y:10", "x:0,y:0"))).rejects.toThrow(/Pin.*内側/);
  await expect(plan(accessory.replace("One.tip", "Two.tip"))).rejects.toThrow(/Pin.*先頭/);
  await expect(plan(accessory.replace("sew Round(", "sew Round(bend:0,"))).rejects.toThrow(/Extra.*bend/);
  const shifted = accessory
    .replace("assembly Test", knit.replace("Knit", "Bias").replace("weftDeg:0", "weftDeg:45") + "\nassembly Test")
    .replace("piece Two(", "piece Two(fabric:Bias,");
  await expect(plan(shifted)).rejects.toThrow(/Extra.*布目/);
});

it("requires one connected free rim above the inset at the simulation pitch", async () => {
  const deep = symmetrical.replace("center:Face.slot", "center:Face.slot,insetMm:3.6");
  // Three intervals reach only 4 sin(60°); four reach the full height of 4.
  const pitched = (pitch: number) => plan(deep.replace("front:Face", "front:Face,pitchMm:" + pitch));
  await expect(pitched(5)).rejects.toThrow(/Joint.*根元.*pitchMm/);
  expect((await pitched(4)).inserts["Joint.L"].insetMm).toBe(3.6);
});

it("keeps an 8 mm insert centered by arc length after formatting, moving the mark or adding inset", async () => {
  // Flank the tab with two known intervals. A 0.001 mm intrusion from
  // either side must fail, while the same clearance must succeed.
  const quarter = (degrees: number, inset: number, left: number, right: number) => {
    const angle = degrees * Math.PI / 180;
    const center = 20 * angle;
    return formatSewingSource(`nui 1
${knit}
line Bottom=segment(start:(0,0),end:(20,0))
arc Curve=arc(center:(0,0),radius:20,start:0,end:90)
line Side=segment(start:(0,20),end:(0,0))
point Slot=coordinate(x:${20 * Math.cos(angle)},y:${20 * Math.sin(angle)})
panel 1枚目(outline:[base:Bottom,rim:Curve,left:Side],marks:[slot:Slot])
line Root=segment(start:(0,0),end:(8,0))
arc Tip=arc(center:(4,0),radius:4,start:0,end:180)
panel Tab(outline:[foot:Root,top:Tip])
assembly Pouch(fabric:Knit,front:Front){
piece Front(panel:1枚目)
piece Back(panel:1枚目)
piece A(panel:Tab)
piece B(panel:Tab)
piece C(panel:Tab)
sew Sides(a:[Front.left,Front.base],b:[Back.left,Back.base])
sew Rim(a:[Front.rim],b:[Back.rim])
insert Loop(root:B.foot,into:Rim,center:Front.slot,insetMm:${inset})
insert Before(root:A.foot,into:Rim,rangeMm:[0,${center - 4 - left}])
insert After(root:C.foot,into:Rim,rangeMm:[${center + 4 + right},25])
free[A.top,B.top,C.top]
chamber Body(parts:[Front,Back],pressurePa:150)
}`);
  };
  for (const [degrees, inset] of [[45, 0], [45, 1], [30, 0]] as const) {
    const json = await plan(quarter(degrees, inset, 0.001, 0.001));
    expect(json.inserts.Loop).toMatchObject({ center: "slot", insetMm: inset });
    expect(json.inserts.Loop).not.toHaveProperty("rangeMm");
    await expect(plan(quarter(degrees, inset, -0.001, 0.001))).rejects.toThrow(/Before.*重なります/);
    await expect(plan(quarter(degrees, inset, 0.001, -0.001))).rejects.toThrow(/After.*重なります/);
  }
});

it("uses receiver match snapping only on centered inserts when checking occupied intervals", async () => {
  const model = pouch
    .replace("panel Bag(outline:[base:Base, top:Rim])", `point Pair = coordinate(x:-16.000005,y:0)
point At = coordinate(x:-12,y:0)
panel Bag(outline:[base:Base,top:Rim],marks:[pair:Pair,at:At])
line Flat = segment(start:(0,0),end:(8,0))
arc Hat = arc(center:(4,0),radius:4,start:0,end:180)
panel Tab(outline:[bottom:Flat,rim:Hat])`)
    .replace("sew Bottom(", "sew Bottom(match:[(Face.pair,Back.pair)],")
    .replace("  chamber Body", `  piece One(panel:Tab)
  piece Two(panel:Tab)
  insert Left(root:One.bottom,into:Bottom,rangeMm:[0,4])
  insert Right(root:Two.bottom,into:Bottom,center:Face.at)
  free [One.rim,Two.rim]
  chamber Body`);
  await expect(plan(model)).rejects.toThrow(/Right.*重なります/);
  expect((await plan(model.replace("center:Face.at","rangeMm:[4,12]"))).inserts.Right).toMatchObject({rangeMm:[4,12]});
  expect((await plan(model.replace("-16.000005","-16.00002"))).inserts.Right).toMatchObject({center:"at"});
});

const exportedOperand = (published: string, outline: string, mark?: string, laterMove = false) =>
  pouch.replace("panel Bag(outline:[base:Base, top:Rim])", `module Part() {
  line PrivateBase = segment(start:(-20,0),end:(20,0))
  export { Public: ${published} }
${laterMove ? "  move [PrivateBase](from:(0,0),scale:2)\n" : ""}}
instance part = Part()
panel Bag(outline:[base:${outline}, top:Rim]${mark ? ", marks:[tip:" + mark + "]" : ""})`);

it("only exposes the selected endpoint at the Module export stage", async () => {
  const tip = "PrivateBase#start";
  await expect(plan(exportedOperand(tip, "part.Public"))).rejects.toThrow(/Bag の輪郭.*線を指定/);
  await expect(plan(exportedOperand(tip, "part.PrivateBase"))).rejects.toThrow(/part.PrivateBase/);
  await expect(plan(exportedOperand(tip, "Base", "part.Public#end"))).rejects.toThrow(/part.Public#end/);
});

it("projects a public point as a mark, preserving the stage before a later move", async () => {
  const frozen = await plan(exportedOperand("PrivateBase#start", "Base", "part.Public", true));
  expect(frozen.pieces.Face.marks).toEqual({ tip: [-20, 0] });
  const end = await plan(exportedOperand("PrivateBase#end", "Base", "part.Public"));
  expect(end.pieces.Face.marks).toEqual({ tip: [20, 0] });
});

it("keeps the whole line and both endpoints available when the Module exports the line", async () => {
  const published = await plan(exportedOperand("PrivateBase", "part.Public", "part.Public#end"));
  expect(published.pieces.Face.outline).toEqual((await plan(pouch)).pieces.Face.outline);
  expect(published.pieces.Face.marks).toEqual({ tip: [20, 0] });
});

const diamond = readFileSync("examples/sewing-diamond.nui", "utf8");
const waistPath = (definition: string) => diamond.replace(/^line Waist = .*/m, definition);
const bezierWaist = waistPath(`curve A = bezier(start:TipA,end:Inner,startAngle:-85,startLength:9,endAngle:-70,endLength:9)
curve B = bezier(start:Inner,end:TipB,startAngle:-105,startLength:12,endAngle:-95,endLength:12)
curve C = bezier(start:TipB,end:Outer,startAngle:95,startLength:12,endAngle:105,endLength:12)
curve D = bezier(start:Outer,end:TipA,startAngle:70,startLength:9,endAngle:85,endLength:9)
line Waist = join(paths:[A,B,C,D],closed:true)`);
const arcWaist = waistPath(`arc A = arc(center:(34.75,32),radius:63.75,start:180,end:205.05761541830302)
line B = segment(start:Inner,end:TipB)
line C = segment(start:TipB,end:Outer)
arc D = arc(center:(-92.75,32),radius:63.75,start:-25.057615418303023,end:0)
line Waist = join(paths:[A,B,C,D],closed:true)`);

it("exports only the two selected openings, leaving the rim, marks and assembly unchanged", async () => {
  const base = await plan(diamond.replace(/dart Fold.*/, ""));
  const result = await plan(diamond, true);
  expect({ ...result, darts: {} }).toEqual(base);
  const fold = (sign: number) => ({
    piece: "Front", toleranceMm: 0.001, bend: 0.00003,
    diamond: {
      start: [sign * 29, 32],
      segments: [[23, 5], [29, -32], [35, 5], [29, 32]].map(([x,y]) => ({ kind: "line", to: [sign*x, y] }))
    }
  });
  expect(result.darts).toEqual({ "Fold.L": fold(-1), "Fold.R": fold(1) });
  const explicit = diamond.replace(/dart Fold.*/, "").replace("  chamber", `  dart One(diamond: Front.L.waist)
  dart Two(diamond: Front.R.waist)
  chamber`);
  expect((await plan(explicit)).darts).toEqual({ One: fold(-1), Two: fold(1) });
  const edited = await plan(diamond.replace("-23,", "-21,").replace("-35,", "-37,"));
  expect(edited.darts["Fold.R"]).toMatchObject({ diamond: { segments: [
    {to:[21,5]}, {to:[29,-32]}, {to:[37,5]}, {to:[29,32]}
  ] } });
  const formatted = formatSewingSource(diamond);
  expect(formatted).toContain("internal: [waist: Waist]");
  expect(await plan(formatted)).toEqual(result);
});

it("preserves cubic controls and reflects signed circular sweeps without reversing tip order", async () => {
  const cubic = await plan(bezierWaist);
  const circular = await plan(arcWaist);
  for (const [key, sign] of [["Fold.L", -1], ["Fold.R", 1]] as const) {
    const fold = cubic.darts[key];
    if (!("diamond" in fold)) throw Error("missing diamond");
    const parts = fold.diamond.segments;
    expect(parts.map(p => p.kind)).toEqual(["cubic", "cubic", "cubic", "cubic"]);
    expect(parts[0]).toMatchObject({
      c1: [expect.closeTo(sign * 28.215598315, 7), expect.closeTo(23.034247717, 7)],
      c2: [expect.closeTo(sign * 26.07818129, 7), expect.closeTo(13.457233587, 7)],
      to: [sign * 23, 5]
    });
    const sweepDeg = expect.closeTo(-sign * 2 * Math.atan(6 / 27) * 180 / Math.PI, 8);
    expect(circular.darts[key]).toMatchObject({ diamond: {
      start: [expect.closeTo(sign * 29), expect.closeTo(32)],
      segments: [
        { kind: "arc", center: [-sign * 34.75, 32], sweepDeg },
        { kind: "line", to: [sign * 29, -32] },
        { kind: "line", to: [sign * 35, 5] },
        { kind: "arc", center: [sign * 92.75, 32], sweepDeg }
      ]
    } });
  }
  await expect(plan(bezierWaist.replace("startLength:9", "startLength:22"))).rejects.toThrow(/Fold.*先端1/);
});

it("checks each tip independently, including the tolerance boundary and bend override", async () => {
  const shifted = diamond.replace("-35, y: 5", "-35, y: -5");
  const delta = Math.hypot(37, 6) - Math.hypot(27, 6);
  const withGap = (n: number) => shifted.replace("diamond:", "bend:0, toleranceMm:" + n + ", diamond:");
  await expect(plan(shifted)).rejects.toThrow(/Fold.*先端1/);
  await expect(plan(withGap(delta - 0.00001))).rejects.toThrow(/Fold.*先端1/);
  expect((await plan(withGap(delta))).darts["Fold.L"]).toMatchObject({ toleranceMm: delta, bend: 0 });
});

it.each([
  [diamond.replace("closed: true", "closed: false"), /4辺/],
  [diamond.replace("TipB, Outer]", "TipB]"), /4辺/],
  [diamond.replace("TipB, Outer]", "TipB, TipB]"), /長さ/],
  [diamond.replace("Inner, TipB, Outer", "TipB, Inner, Outer"), /凸四角形/],
  [diamond.replace("-23, y: 5", "-29, y: 5"), /凸四角形/],
  [diamond.replaceAll("-72", "-35"), /外周/],
  [diamond.replaceAll("-72", "-34"), /外周/],
  [bezierWaist.replace("join(paths:[A,B,C,D]", "join(paths:[A,C,B,D]"), /接続|連続|join/],
  [bezierWaist.replace("startAngle:-85,startLength:9", "startAngle:180,startLength:20")
    .replace("diamond:", "toleranceMm:100,diamond:"), /自己交差/],
  [bezierWaist.replace("startAngle:-85,startLength:9", "startAngle:90,startLength:90")
    .replace("diamond:", "toleranceMm:100,diamond:"), /外周/]
] as const)("rejects invalid internal path %#", async (source, reason) => {
  await expect(plan(source)).rejects.toThrow(reason);
});

it("rejects touching, crossing and nested diamonds in either order on one cut", async () => {
  for (const points of [
    "(-41,32),(-35,5),(-41,-32),(-47,5)",
    "(-40,32),(-34,5),(-40,-32),(-46,5)",
    "(-29,12),(-28,5),(-29,1),(-30,5)",
    "(-29,40),(-20,5),(-29,-40),(-38,5)"
  ]) {
    const source = diamond.replace("panel Shape", `line Other=polyline(points:[${points}],closed:true)
panel Shape`).replace("waist: Waist", "waist: Waist, next: Other")
      .replace("    sew Side", "    dart Clash(diamond:Front.next)\n    sew Side");
    await expect(plan(source)).rejects.toThrow(/Clash.*重複/);
  }
});

it("keeps a rim dart and an internal dart distinct on the same cut", async () => {
  const text = dartBag.replace("panel OneCut(", `line Pocket=polyline(points:[(24,-4),(26,-9),(24,-16),(22,-9)],closed:true)
panel OneCut(internal:[inner:Pocket],`).replace("  dart First", "  dart Waist(diamond:Front.inner)\n  dart First");
  const data = await plan(text);
  expect(data.darts.Waist).toHaveProperty("diamond");
  expect(data.darts.First).toEqual((await plan(dartBag)).darts.First);
});

it("excludes the entire opening including its boundary from attachment sites", async () => {
  const text = accessory.replace("panel Bag(", `line Fold=polyline(points:[(0,14),(3,10),(0,6),(-3,10)],closed:true)
panel Bag(internal:[cut:Fold],`).replace("  attach Pin", "  dart Waist(diamond:Back.cut)\n  attach Pin");
  const at = (x: number) => plan(text.replace("x:0,y:10", "x:" + x + ",y:10"));
  await expect(at(0)).rejects.toThrow(/Pin.*ひし形/);
  await expect(at(3)).rejects.toThrow(/Pin.*ひし形/);
  expect((await at(4)).attachments.Pin.to.xyMm).toEqual([4, 10]);
});

it("counts all four edges per expanded diamond towards the shared 4096 primitive limit", async () => {
  // 2 pieces × 2 sides × (1020 side segments + 2 end segments) + 2 × 4 = 4096.
  function many(n: number) {
    const points = Array.from({length:n + 1}, (_,i) => `(${i < n && i % 2 ? -71.99 : -72},${49 - 98*i/n})`).join(",");
    return diamond.replace(/^line EdgeSide = .*/m, `line EdgeSide = polyline(points:[${points}],closed:false)`);
  }
  expect(Object.keys((await plan(many(1020))).darts)).toHaveLength(2);
  await expect(plan(many(1021))).rejects.toThrow(/4096/);
});

it("enforces the receiver's cumulative vertex budget across cuts", async () => {
  // Thin panels keep the ordinary area and rim limits satisfied at pitch 1.
  // Each opening contributes 999 + 1000 intervals and one starting vertex.
  const text = diamond.replace("front: Front", "front: Front, pitchMm: 1")
    .replaceAll("51)", "1005)").replaceAll("49)", "1004)").replaceAll("-72", "-6")
    .replaceAll("-29,", "-3,").replaceAll("32)", "999.5)")
    .replace("-23, y: 5", "-2, y: 0.5").replace("-35, y: 5", "-4, y: 0.5")
    .replace("  chamber", "  dart Third(diamond:Back.L.waist)\n  chamber");
  expect(Object.keys((await plan(text)).darts)).toHaveLength(3);
  await expect(plan(text.replace("  chamber", "  dart Fourth(diamond:Back.R.waist)\n  chamber"))).rejects.toThrow(/Fourth.*6000/);
});

it("detects a tangency between sample stations and accepts a clear gap", async () => {
  // D has x controls [-35,-59,-37,-29]. Its leftmost point is at
  // t=1/3, between adjacent 1/2048 stations, at x=-35-294/27.
  const x = -(8*35 + 12*59 + 6*37 + 29) / 27;
  const tangent = bezierWaist
    .replace("startAngle:70,startLength:9,endAngle:85,endLength:9",
      "startAngle:180,startLength:24,endAngle:0,endLength:8")
    .replace("diamond:", "toleranceMm:100,diamond:");
  await expect(plan(tangent.replaceAll("-72", String(x)))).rejects.toThrow(/外周/);
  expect((await plan(tangent.replaceAll("-72", String(x-0.0001)))).darts).toHaveProperty(["Fold.L"]);
});

it("checks for a second crossing inside the two chords meeting at a tip", async () => {
  const tip = (angle: number) => bezierWaist
    .replace("startAngle:-85,startLength:9,endAngle:-70,endLength:9",
      `startAngle:-${angle},startLength:9,endAngle:-150,endLength:40`)
    .replace("startAngle:70,startLength:9,endAngle:85,endLength:9",
      `startAngle:150,startLength:40,endAngle:${angle},endLength:9`);
  // The two legs have identical y(t) from the tip. Their x order changes
  // between t=1/5000 and the first receiver station at t=1/2048.
  expect(Object.keys((await plan(tip(89.89))).darts)).toHaveLength(2);
  expect(Object.keys((await plan(tip(90))).darts)).toHaveLength(2);
  await expect(plan(tip(90.11))).rejects.toThrow(/Fold.*自己交差/);
});

it("rejects attachment points in the circular segment beyond a sampled chord", async () => {
  const text = accessory.replace("Radius:number = 20", "Radius:number = 1000")
    .replace("x:20,y:0", "x:1000,y:0").replace("front:Face", "front:Face,pitchMm:20")
    .replace("panel Bag(", `arc A=arc(center:(0,500),radius:400,start:0,end:90)
arc B=arc(center:(0,500),radius:400,start:90,end:180)
arc C=arc(center:(0,500),radius:400,start:180,end:270)
arc D=arc(center:(0,500),radius:400,start:270,end:360)
line Circle=join(paths:[A,B,C,D],closed:true)
panel Bag(internal:[opening:Circle],`).replace("  attach Pin", "  dart Waist(diamond:Back.opening)\n  attach Pin");
  const angle = Math.PI / 8192;
  const at = (r: number) => plan(text.replace("x:0,y:10", `x:${r*Math.cos(angle)},y:${500+r*Math.sin(angle)}`));
  expect((await at(400.000015)).attachments.Pin.to.piece).toBe("Back");
  await expect(at(400)).rejects.toThrow(/Pin.*ひし形/);
  await expect(at(399.999985)).rejects.toThrow(/Pin.*ひし形/);
});

it("checks the area of the four corners independently of the curved opening", async () => {
  const tiny = (r: number) => waistPath(`curve A=bezier(start:(-29,${r}),end:(${-29+r},0),startAngle:45,startLength:0.0001,endAngle:225,endLength:0.0001)
curve B=bezier(start:(${-29+r},0),end:(-29,-${r}),startAngle:-45,startLength:0.0001,endAngle:135,endLength:0.0001)
curve C=bezier(start:(-29,-${r}),end:(${-29-r},0),startAngle:-135,startLength:0.0001,endAngle:45,endLength:0.0001)
curve D=bezier(start:(${-29-r},0),end:(-29,${r}),startAngle:135,startLength:0.0001,endAngle:-45,endLength:0.0001)
line Waist=join(paths:[A,B,C,D],closed:true)`);
  // The inscribed quadrilateral has area 2*r². Both curved areas exceed 1e-10.
  expect(Object.keys((await plan(tiny(0.00004))).darts)).toHaveLength(2);
  await expect(plan(tiny(0.000004))).rejects.toThrow(/Fold.*凸四角形/);
});

it("checks for a complete cubic loop within one receiver interval", async () => {
  const first = (params: string) => waistPath(`curve A=bezier(start:TipA,end:Inner,${params})
line B=segment(start:Inner,end:TipB)
line C=segment(start:TipB,end:Outer)
line D=segment(start:Outer,end:TipA)
line Waist=join(paths:[A,B,C,D],closed:true)`)
    .replace("-35, y: 5", "-55, y: 5").replace("diamond:", "toleranceMm:100,diamond:");
  // Put m = 400.5/2048 and q = t(t-2m)/(1-2m). Relative to TipA the
  // cubic is (6-40k,-27)q + (40,0)((t-1)(t²-2mt+k)+k). Equal y needs
  // t+s = 2m, then equal x needs ts = k. Only the second has real roots,
  // m ± sqrt(3e-8), both strictly between stations 400 and 401.
  const clear = first("startAngle:50.48796184148159,startLength:7.4933799063145665,endAngle:-62.14836037431057,endLength:26.89679165251343");
  const loop = first("startAngle:50.487978634215025,startLength:7.493378095113336,endAngle:-62.14835501265741,endLength:26.89679298245731");
  expect(Object.keys((await plan(clear)).darts)).toHaveLength(2);
  await expect(plan(loop)).rejects.toThrow(/Fold.*自己交差/);
});

const pointed = (a: number, d: number) => bezierWaist
  .replace("startAngle:-85,startLength:9,endAngle:-70,endLength:9",
    `startAngle:-90,startLength:9,endAngle:0,endLength:${a}`)
  .replace("startAngle:70,startLength:9,endAngle:85,endLength:9",
    `startAngle:0,startLength:${d},endAngle:90,endLength:9`);

it("allows tangents shared only at a tip, up to cubic order of separation", async () => {
  const shape = (length: number) => pointed(length, length);
  // From the tip both y coordinates decrease identically. Relative x is
  // ±t²(3(6-length)(1-t) + 6t). Only length > 6 gives a second root.
  for (const length of [3, 4, 5, 6]) expect(Object.keys((await plan(shape(length))).darts)).toHaveLength(2);
  // Move the dart to x=0, retaining the same distances from the symmetry
  // axis. The horizontal component of the 90° tangent now rounds differently.
  const shifted = shape(6).replaceAll("x: 0, y:", "x: 29, y:")
    .replaceAll("x: -29,", "x: 0,").replace("x: -23,", "x: 6,").replace("x: -35,", "x: -6,");
  expect(Object.keys((await plan(shifted)).darts)).toHaveLength(2);
  for (const length of [6.0005, 7]) await expect(plan(shape(length))).rejects.toThrow(/Fold.*自己交差/);
});

it("allows unequal handles with a common tangent and curvature at the tip", async () => {
  // With a+d=12 the y values match for all t and x differs by 12t³.
  expect(Object.keys((await plan(pointed(5.999, 6.001))).darts)).toHaveLength(2);
  const unequal = (d: number) => pointed(5, d).replace("diamond:", "toleranceMm:2,diamond:");
  expect(Object.keys((await plan(unequal(7))).darts)).toHaveLength(2);
  for (const d of [7.001, 8]) await expect(plan(unequal(d))).rejects.toThrow(/Fold.*自己交差/);
});

it("accepts a line tangent to a cubic only at the tip", async () => {
  // D has x=-29. A stays strictly to its right for t>0.
  const source = pointed(3, 5)
    .replace("x: -29, y: -32", "x: -18.2432, y: -32")
    .replace("x: -35, y: 5", "x: -29, y: 3.72")
    .replace(/^curve [BCD] .*$/gm, line => line.replace("curve", "line")
      .replace("bezier", "segment").replace(/,startAngle:.*/, ")"));
  expect(Object.keys((await plan(source)).darts)).toHaveLength(2);
  // A second intersection with x=-29 is now at t=0.0015/6.0015.
  await expect(plan(source.replace("endLength:3)", "endLength:6.0005)"))).rejects.toThrow(/Fold.*自己交差/);
});

it("accepts an arc and a cubic departing to opposite sides of the tip tangent", async () => {
  const source = pointed(5, 5).replace(/^curve A .*$/m, "arc A = arc(center:(34.75,32),radius:63.75,start:180,end:205.05761541830302)")
    .replace("diamond:", "toleranceMm:2,diamond:");
  expect(Object.keys((await plan(source)).darts)).toHaveLength(2);
  // D(1-t) starts at x+5.718t² to leading order, just beyond the arc
  // (27² / 127.5 ≈ 5.71765). It crosses back before t=1/2048.
  await expect(plan(source.replace("startLength:5,", "startLength:7.906,"))).rejects.toThrow(/Fold.*自己交差/);
});

const shortHandles = (source: string, length: number) => source
  .replace(/(curve A = .*startLength:)9,/, `$1${length},`)
  .replace(/(curve D = .*endLength:)9\)/, `$1${length})`);

it("keeps nondegenerate cubics with zero endpoint velocities", async () => {
  const source = bezierWaist.replace(/Length:\d+/g, "Length:0");
  // P(t)=start+(end-start)(3t²-2t³) is a monotone traversal of the segment.
  const zero = await plan(source);
  for (const [name, sign] of [["Fold.L", -1], ["Fold.R", 1]] as const) {
    const points = [[29, 32], [23, 5], [29, -32], [35, 5], [29, 32]].map(([x, y]) => [sign * x, y]);
    expect(zero.darts[name]).toMatchObject({
      diamond: {
        start: points[0],
        segments: points.slice(1).map((to, i) => ({ kind: "cubic", c1: points[i], c2: to, to }))
      }
    });
  }
});

it("separates short and stationary handles, including a cubic departure", async () => {
  for (const length of [0, 0.000001, 0.001, 0.1]) {
    const unequal = pointed(5, 7).replace("diamond:", "toleranceMm:2,diamond:");
    for (const source of [bezierWaist, pointed(6, 6), unequal]) {
      const result = await plan(shortHandles(source, length));
      expect(Object.keys(result.darts)).toHaveLength(2);
    }
    // Shortening the first handles does not remove the second root in x.
    await expect(plan(shortHandles(pointed(6.0005, 6.0005), length))).rejects.toThrow(/Fold.*自己交差/);
  }
});

it.each([0, 96, -32])("keeps an arc and stationary cubic valid after a vertical shift of %s mm", async dy => {
  // cos(180°) is exact, but sin(180°) leaves a residual in the arc's
  // initial y. Translating the shared tip can change how that rounds.
  function at(handle: number, length: number) {
    const source = shortHandles(pointed(5, handle), length)
      .replace(/^curve A .*$/m, "arc A = arc(center:(34.75,32),radius:63.75,start:180,end:205.05761541830302)")
      .replace("diamond:", handle === 2.116 ? "diamond:" : "toleranceMm:2,diamond:");
    return source.replace(/(y: |, ?)(-?\d+)\)/g, (_, prefix, y) => prefix + (Number(y) + dy) + ")");
  }
  // A stays to the right of the tip, D to its left for handles <= 6.
  for (const [handle, length] of [[2.116, 0], [5, 0], [5, 0.000001], [6, 0.001]]) {
    expect(Object.keys((await plan(at(handle, length))).darts)).toHaveLength(2);
  }
  await expect(plan(at(6.0005, 0))).rejects.toThrow(/Fold.*自己交差/);
  await expect(plan(at(7.906, 9))).rejects.toThrow(/Fold.*自己交差/);
});

const tuck = readFileSync("examples/sewing-tuck.nui", "utf8");

const splitRim = tuck
  .replace(/^line FrontArc = .*/m, "line FrontCt = segment(start: FrontYC#end, end: Tip)\nline FrontTA = segment(start: Tip, end: FrontAY#start)")
  .replace(/^line BackArc = .*/m, "line BackCt = segment(start: BackYC#end, end: (44,sqrt(259)))\nline BackTA = segment(start: (44,sqrt(259)), end: BackAY#start)")
  .replace("rim: FrontArc", "ct: FrontCt, ta: FrontTA")
  .replace("rim: BackArc", "ct: BackCt, ta: BackTA");

it("finds the tip across the outline wrap and preserves each perimeter seam's bend", async () => {
  const source = splitRim.replace(/^ {2}sew Outside.*/m,
    "  sew OutsideCt(a: [EarFront.ct], b: [EarBack.ct], bend: 0)\n  sew OutsideTA(a: [EarFront.ta], b: [EarBack.ta], bend: 0.00003)");
  const normal = await plan(source, true);
  const rotated = await plan(source.replace("[ay: FrontAY, yc: FrontYC, ct: FrontCt, ta: FrontTA]",
    "[ta: FrontTA, ay: FrontAY, yc: FrontYC, ct: FrontCt]"), true);
  expect(rotated.tucks).toEqual(normal.tucks);
  expect(rotated.seams).toEqual(normal.seams);
  expect(rotated.seams.OutsideCt.bend).toBe(0);
  expect(rotated.seams.OutsideTA.bend).toBe(0.00003);
});

it("checks cumulative stations as well as individual finished sections", async () => {
  const source = splitRim.replace("EarFront.rim", "EarFront.ct, EarFront.ta")
    .replace("EarBack.rim", "EarBack.ct, EarBack.ta").replace("y: 14)", "y: 14.0009)");
  await expect(plan(source)).rejects.toThrow(/Outside.*unfilled/);
});

it.each([
  ["A: FrontAY#start", "A: Offset", 0, 0.0005, /Pinch.*layTo/],
  ["t: Tip]", "t: Offset]", 12, 13.9995, /Pinch.*tip/]
] as const)("rejects a slightly off-edge mark at %s", async (key, mark, x, y, message) => {
  const source = tuck.replace("panel Before(", `point Offset = coordinate(x: ${x}, y: ${y})\npanel Before(`);
  await expect(plan(source.replace(key, mark))).rejects.toThrow(message);
});

it("excludes the root endpoint from the open rim even when the fold lines are inside", async () => {
  const source = tuck.replace("(24,0)", "(22,6)").replace("sqrt(259)", "12.769799416794436")
    .replace("t: Tip]", "t: FrontYC#end]");
  await expect(plan(source)).rejects.toThrow(/Pinch.*tip/);
});

it("uses q - p for both the finished length and q's station with a rounded middle mark", async () => {
  const source = tuck.replace("x: 7, y: 0", "x: 7.000004, y: 0");
  const matched = source.replace("panel After(outline:", "point Return = coordinate(x: 39, y: 0)\npanel After(marks: [r: Return], outline:")
    .replace("b: [EarBack.ay]", "b: [EarBack.ay], match: [(EarFront.q, EarBack.r)]");
  const json = await plan(matched, true);
  expect(json.seams.Upper.matchMm).toEqual([[4, 4]]);
  expect(json.tucks.Pinch.finishedMm).toBe(8);
  const short = source.replace("end: (43,0)", "end: (42.999992,0)")
    .replace("b: [EarBack.ay]", "b: [EarBack.ay], toleranceMm: 0");
  await expect(plan(short)).rejects.toThrow(/Upper/);
});

it("keeps the original front metric and attaches the finished 8 + 10 mm at Y", async () => {
  const json = await plan(tuck, true);
  expect(json.tucks.Pinch).toEqual({
    piece: "EarFront", section: "ay", stack: ["p", "m", "q"], tip: "t",
    layTo: "A", stayMm: 2, intakeMm: 6, finishedMm: 8
  });
  expect(json.pieces.EarFront.outline.slice(0, 2).map(s => s.lengthMm)).toEqual([14, 10]);
  expect(json.pieces.EarBack.outline.slice(0, 2).map(s => s.lengthMm)).toEqual([8, 10]);
  expect(json.unfilled).toEqual({ Ear: { pieces: ["EarFront", "EarBack"] } });
  expect(json.chambers).toEqual({ Body: { pieces: ["Face", "Back", "Chin"], pressurePa: 150, fill: "afterSewing" } });
  expect(json.inserts.Above).toMatchObject({ into: "Left", rangeMm: [15 * Math.PI - 8, 15 * Math.PI], ease: "none" });
  expect(json.inserts.Below).toMatchObject({ into: "Jaw", rangeMm: [0, 10], ease: "none" });
  const plain = await plan(tuck.replace("panel: Before", "panel: After").replace(/ {2}tuck Pinch[^)]*\)\n/, ""));
  expect(plain.inserts).toEqual(json.inserts);
  expect(plain.tucks).toEqual({});
});

it("applies folding before match distances, independently of travel and stay", async () => {
  const matched = tuck.replace("panel After(outline:", "point Return = coordinate(x: 36, y: 0)\npanel After(marks: [r: Return], outline:")
    .replace("b: [EarBack.ay]", "b: [EarBack.ay], match: [(EarFront.m, EarBack.r)]");
  expect((await plan(matched, true)).seams.Upper.matchMm).toEqual([[1, 1]]);
  const reversed = matched.replace("a: [EarFront.ay]", "a: [reverse(EarFront.ay)]")
    .replace("b: [EarBack.ay]", "b: [reverse(EarBack.ay)]").replace("stayMm: 2", "stayMm: 3");
  const json = await plan(reversed, true);
  expect(json.seams.Upper.matchMm).toEqual([[7, 7]]);
  expect(json.inserts.Above.root).toEqual({ seam: "Upper", reverse: true });
  expect(json.tucks.Pinch).toMatchObject({ layTo: "A", stayMm: 3, finishedMm: 8 });
  const other = matched.replace("x: 36", "x: 42").replace("layTo: EarFront.A", "layTo: EarFront.Y");
  expect((await plan(other, true)).seams.Upper.matchMm).toEqual([[7, 7]]);
});

it.each([
  ["EarFront.p,", "Face.notch,", /Pinch.*stack/],
  ["EarFront.p, EarFront.m", "EarFront.m, EarFront.p", /Pinch.*stack/],
  ["x: 7, y: 0", "x: 7, y: 0.0005", /Pinch.*stack/],
  ["segment(start: (35,0), end: (43,0))", "polyline(points: [(35,0), (39,0.005), (43,0)], closed: false)", /Above.*直線/],
  ["x: 7, y: 0", "x: 7, y: 1", /Pinch.*stack/],
  ["x: 7, y: 0", "x: 6.9, y: 0", /Pinch.*stack/],
  ["layTo: EarFront.A", "layTo: EarFront.p", /Pinch.*layTo/],
  ["tip: EarFront.t", "tip: EarFront.m", /Pinch.*tip|Pinch.*stayMm/],
  ["stayMm: 2", "stayMm: 20", /Pinch.*stayMm/],
  ["stayMm: 2", "stayMm: 0", /Pinch.*stayMm/],
  ["end: (43,0)", "end: (43.01,0)", /Upper.*unfilled/],
  ["[0, 10]", "[1, 11]", /Below.*つなぎ目/],
  ["root: Lower, into: Jaw, rangeMm: [0, 10]", "root: Lower, into: Left, rangeMm: [32, 42]", /Below.*重な/],
  ["[Face, Back, Chin]", "[Face, Back, Chin, EarFront]", /Body.*加圧/],
  ["root: Lower", "root: Upper", /Ear.*根元/],
  ["edge: EarFront.ay", "edge: EarFront.rim", /Pinch.*根元/],
  ["root: Upper", "root: reverse(Upper)", /Above.*reverse/],
] as const)("rejects inconsistent tuck or attachment: %s → %s", async (before, after, error) => {
  expect(tuck).toContain(before);
  await expect(plan(tuck.replace(before, after))).rejects.toThrow(error);
});

it("mirrors the resolved pair, tip and lay endpoint while preserving the two root stations", async () => {
  const both = tuck.replace("  piece EarFront", "  bothSides {\n  piece EarFront")
    .replace("  insert Above(root: Upper,", "  }\n  insert Above(root: Upper.L,")
    .replace("root: Lower,", "root: Lower.L,")
    .replace("  color Pink", `  insert UpperRightEar(root: Upper.R, into: Right, rangeMm: [0, 8])
  insert LowerRightEar(root: Lower.R, into: Jaw, rangeMm: [Far, End])
  color Pink`)
    .replace("assembly PlushToy", "const End: number = 30 * pi\nconst Far: number = End - 10\nassembly PlushToy");
  const json = await plan(both, true);
  expect(json.unfilled["Ear.R"].pieces).toEqual(["EarFront.R", "EarBack.R"]);
  expect(json.tucks["Pinch.R"]).toEqual({ ...json.tucks["Pinch.L"], piece: "EarFront.R" });
  expect(json.inserts.UpperRightEar.root).toEqual({ seam: "Upper.R", reverse: true });
  expect(json.inserts.LowerRightEar.root).toEqual({ seam: "Lower.R", reverse: true });
  for (const mark of ["p", "m", "q", "t", "A"]) {
    const [x, y] = json.pieces["EarFront.L"].marks![mark];
    expect(json.pieces["EarFront.R"].marks![mark]).toEqual([-x, y]);
  }
});

it("compares finished lengths between explicit matches using the exact export solution", async () => {
  const source = easePouch.replace("@aIntoB", "@stretchShorter");
  for (const reverse of [false, true]) {
    const text = reverse ? source
      .replace("[Front.inner, Front.outer]", "[reverse(Front.outer), reverse(Front.inner)]")
      .replace("[Back.top]", "[reverse(Back.top)]") : source;
    const { doc, evaluation } = await evaluate(text);
    const before = planSewingJson(doc, evaluation);
    const rows = inspectSeamLengths(doc, evaluation, doc.sewingAssemblies![0]);
    expect(doc.spans.sourceMap.source).toBe(text);
    expect(planSewingJson(doc, evaluation)).toEqual(before);
    for (const side of ["L", "R"]) {
      const row = rows.find(row => row.name === "Rim." + side)!;
      expect(text.slice(row.span.from, row.span.to)).toBe("Rim");
      expect(row.a).toContain("Front." + side + ".outer");
      expect(row.b).toContain("Back." + side + ".top");
      expect(row.total).toMatchObject({ a: expect.closeTo(55, 8), b: expect.closeTo(50, 8), difference: expect.closeTo(5, 8), longer: "a" });
      expect(row.intervals?.map(i => i.difference)).toEqual((reverse ? [1,4] : [4,1]).map(n => expect.closeTo(n, 8)));
      const first = row.intervals![0];
      expect(before.seams[row.name].matchMm).toEqual([[first.a, first.b]]);
      expect(row.issue).toBeUndefined();
    }
  }
  const curved = await evaluate(pouch);
  const rows = inspectSeamLengths(curved.doc, curved.evaluation, curved.doc.sewingAssemblies![0]);
  expect(rows.some(r => Math.abs(r.total.a! - Math.PI * 20) < 1e-7)).toBe(true);
  const folded = await evaluate(dartBag);
  const top = inspectSeamLengths(folded.doc, folded.evaluation, folded.doc.sewingAssemblies![0]).find(r => r.name === "Top")!;
  expect(top.total.a).toBeCloseTo(top.total.b!, 8);
  expect(top.intervals).toHaveLength(1);
});

it("keeps totals on a bad mark order and exposes unequal plain intervals next to valid rows", async () => {
  const source = easePouch.replace("@aIntoB", "@none")
    .replace("marks: [h: F]", "marks: [h: F, bad: FrontBase#end]")
    .replace("marks: [h: B]", "marks: [h: B, bad: BackBase#end]")
    .replace("sew Base(", "sew Base(match: [(Front.bad, Back.bad), (Front.bad, Back.bad)], ");
  const { doc, evaluation } = await evaluate(source);
  const rows = inspectSeamLengths(doc, evaluation, doc.sewingAssemblies![0]);
  expect(rows.find(r => r.name === "Side.L")).toMatchObject({ issue: undefined, total: { a: expect.closeTo(55), b: expect.closeTo(55) } });
  const mismatch = rows.find(r => r.name === "Rim.R")!;
  expect(mismatch.issue).toMatch(/許容差/);
  expect(mismatch.intervals?.map(i => i.difference)).toEqual([expect.closeTo(4), expect.closeTo(1)]);
  const bad = rows.find(r => r.name === "Base.L")!;
  expect(bad.issue).toMatch(/合印/);
  expect(bad.total.a).toBeCloseTo(Math.hypot(40, 8));
  expect(bad.intervals).toBeUndefined();
  expect(() => planSewingJson(doc, evaluation)).toThrow();
});

it("withholds only the affected finished bank when a tuck mark is missing", async () => {
  const { doc, evaluation } = await evaluate(tuck.replace("m: M,", "m: Missing,"));
  const rows = inspectSeamLengths(doc, evaluation, doc.sewingAssemblies![0]);
  const upper = rows.find(r => r.name === "Upper")!;
  expect(upper.issue).toMatch(/Missing/);
  expect(upper.total.a).toBeUndefined();
  expect(upper.total.b).toBeGreaterThan(0);
  expect(rows.find(r => r.name === "Right")!.issue).toBeUndefined();
  expect(rows.find(r => r.name === "Lower")!.total.a).toBeGreaterThan(0);
  expect(() => planSewingJson(doc, evaluation)).toThrow(/Missing/);
});

const highlight = readFileSync("examples/sewing-highlight.nui", "utf8");

async function inspect(text: string) {
  const { doc, evaluation } = await evaluate(text);
  const rows = inspectSeamLengths(doc, evaluation, doc.sewingAssemblies![0]);
  expect(doc.spans.sourceMap.source).toBe(text);
  return (name: string) => rows.find(r => r.name === name)!;
}

it("shows the two natural dart lengths even when export requires an ease choice", async () => {
  for (const text of [dartEase, dartEase.replaceAll(", ease: @leftIntoRight", "")]) {
    const { doc, evaluation } = await evaluate(text);
    const rows = inspectSeamLengths(doc, evaluation, doc.sewingAssemblies![0]);
    for (const piece of ["Front", "Back"]) {
      const name = "Fold" + piece;
      const row = rows.find(r => r.name === name)!;
      expect(row).toMatchObject({
        a: piece + ".E3", b: piece + ".E4",
        total: { a: expect.closeTo(32, 8), b: expect.closeTo(30, 8), difference: expect.closeTo(2, 8), longer: "a" }
      });
      expect(text.slice(row.span.from, row.span.to)).toBe(name);
    }
    if (text !== dartEase) expect(() => planSewingJson(doc, evaluation)).toThrow(/等長/);
  }
  const equal = (await inspect(dartBag))("First");
  expect(equal.total).toEqual({ a: 5, b: 5, difference: 0, longer: undefined });
});

it("does not report internal diamonds as pairs of exterior legs", async () => {
  const { doc, evaluation } = await evaluate(diamond);
  const rows = inspectSeamLengths(doc, evaluation, doc.sewingAssemblies![0]);
  expect(rows.map(row => row.name)).toEqual(["Side.L", "Side.R"]);
});

it("keeps dart argument order on both halves and omits both legs from the matched seam", async () => {
  const text = `nui 1
${knit}
line Start = segment(start:(0,0),end:(10,0))
arc Round = arc(center:(13,0),radius:3,start:180,end:270)
line Straight = segment(start:(13,-3),end:(17,0))
line End = segment(start:(17,0),end:(37,0))
line Side = segment(start:(37,0),end:(37,-20))
line Base = segment(start:(37,-20),end:(0,-20))
panel Cut(symmetry:[Start#start,Base#end],outline:[a:Start,l:Round,r:Straight,b:End,c:Side,d:Base],marks:[m:Start#end])
assembly Toy(fabric:Knit,front:Front) {
  piece Front(panel:Cut)
  piece Back(panel:Cut)
  bothSides {
    dart Fold(left:Front.l,right:Front.r,ease:@stretchShorter)
    dart Rear(left:Back.l,right:Back.r,ease:@stretchShorter)
    sew Top(a:[Front.a,Front.b],b:[Back.a,Back.b],match:[(Front.m,Back.m)])
    sew Bottom(a:[Front.c,Front.d],b:[Back.c,Back.d])
  }
  chamber Body(parts:[Front,Back],pressurePa:140)
}`;
  const row = await inspect(text);
  for (const side of ["L", "R"]) {
    expect(row("Fold." + side)).toMatchObject({
      a: "Front." + side + ".l", b: "Front." + side + ".r",
      total: { a: expect.closeTo(1.5 * Math.PI, 8), b: 5, difference: expect.closeTo(5 - 1.5 * Math.PI, 8), longer: "b" }
    });
    const top = row("Top." + side);
    expect(top.total).toMatchObject({ a: 30, b: 30, difference: 0 });
    expect(top.intervals?.map(i => [i.a, i.b])).toEqual([[10, 10], [20, 20]]);
  }
});

it("traces 8 mm from the joined end at 22 mm on the reversed bank in the original half", async () => {
  const row = await inspect(highlight);
  const json = await plan(highlight, true);
  for (const side of ["L", "R"]) {
    const name = "Side." + side;
    expect(json.seams[name].matchMm).toEqual([[expect.closeTo(8), expect.closeTo(8)]]);
    expect(row(name).traces).toEqual([
      { role: "a", label: "Front." + side + ".side", paths: [[[40, 30], [40, 0]]], marks: [[40, 22]] },
      { role: "b", label: "Back." + side + ".side", paths: [[[140, 30], [140, 0]]], marks: [[140, 22]] }
    ]);
  }
  const curved = await inspect(pouch);
  const arc = curved("RimSeam").traces![0];
  expect(arc.paths[0][0]).toEqual([20, 0]);
  expect(arc.paths[0].at(-1)).toEqual([-20, expect.closeTo(0)]);
  expect(arc.paths[0]).toContainEqual([expect.closeTo(0), expect.closeTo(20)]);
  const split = (await inspect(easePouch))("Rim.R").traces![0];
  expect(split.paths).toHaveLength(2);
  expect(split.marks).toHaveLength(1);
  expect(split.paths[0].at(-1)).toEqual(split.paths[1][0]);
  expect(split.marks[0]).not.toEqual(split.paths[1][0]);
});

it("clips each host to its mount without counting inserts as seam intervals", async () => {
  const row = await inspect(highlight);
  const centered = await inspect(highlight.replace("rangeMm: [5, 17]", "center: Front.center, width: 12"));
  const reverse = await inspect(highlight.replace("root: Ear.root", "root: reverse(Ear.root)"));
  for (const side of ["L", "R"]) {
    const name = "Top." + side;
    const top = row(name);
    expect(top.total).toMatchObject({ a: 40, b: 40 });
    expect(top.intervals).toHaveLength(1);
    const mount = top.inserts[0];
    expect(mount).toMatchObject({ name: "Place." + side, width: 12, before: 5, after: 23 });
    expect(mount.traces!.map(t => t.paths)).toEqual([
      [[[5, 50], [17, 50]]], [[[5, 30], [17, 30]]], [[[105, 30], [117, 30]]]
    ]);
    expect(centered(name).inserts[0].traces).toEqual(mount.traces);
    const flipped = reverse(name).inserts[0].traces!;
    expect(flipped.slice(1)).toEqual(mount.traces!.slice(1));
    expect(flipped[0].paths).toEqual([[[17, 50], [5, 50]]]);
  }
  const invalid = await inspect(highlight.replace("[5, 17]", "[35, 47]"));
  expect(invalid("Top.L").inserts[0]).toMatchObject({ issue: expect.stringMatching(/範囲外/), traces: undefined, width: undefined });
  expect(invalid("Side.L").traces).toHaveLength(2);
  const bag = await inspect(splitBag);
  const east = bag("East").inserts[0], west = bag("West").inserts[0];
  expect([east.before, east.width, west.before, west.width]).toEqual([0, 7, 22, 3]);
  expect(west.traces![2].paths[0].at(-1)).toEqual([25, 0]);
  expect(east.traces![2].paths[0][0]).toEqual([25, 0]);
  expect(west.traces![0].paths[0].at(-1)).toEqual([3, 0]);
  expect(east.traces![0].paths[0][0]).toEqual([3, 0]);
});

it("maps the named material endpoint independently of cut winding, bank order and mount direction", async () => {
  const drawnBackwards = halfFold.replace("Ear0 = segment(start: (0, 0), end: (48, 0))",
    "Ear0 = segment(start: (48, 0), end: (0, 0))");
  for (const text of [drawnBackwards, drawnBackwards.replace("[Outer.E0], b: [Inner.E0]",
    "[reverse(Inner.E0)], b: [reverse(Outer.E0)]")]) {
    const data = await plan(text, true);
    expect(data.pieces.Outer.outline[0]).toMatchObject({ start: [0, 0], segments: [{ to: [48, 0] }] });
    expect(data.inserts.Mount.root).toEqual({ seam: "Rim0", halfFold: { over: "end" }, reverse: false });
    const otherEnd = await plan(text.replace("@start", "@end").replace("root: Rim0", "root: reverse(Rim0)"));
    expect(otherEnd.inserts.Mount.root).toEqual({ seam: "Rim0", halfFold: { over: "start" }, reverse: true });
  }
  // Only the first cut was drawn backwards. Its bank is b in Rim0.
  const separate = drawnBackwards.replace("panel EarCut(", "line OtherRoot = segment(start: (0, 0), end: (48, 0))\n" +
      "panel OtherCut(outline: [E0: OtherRoot, E1: Ear1, E2: Ear2, E3: Ear3, E4: Ear4, E5: Ear5, E6: Ear6])\npanel EarCut(")
    .replace("Inner(panel: EarCut", "Inner(panel: OtherCut")
    .replace("[Outer.E0], b: [Inner.E0]", "[Inner.E0], b: [reverse(Outer.E0)]");
  expect((await plan(separate)).inserts.Mount.root).toMatchObject({ halfFold: { over: "end" } });
});

it("admits the nominal full boundary slit after translation but rejects real overrun", async () => {
  const translated = boundarySlit.replaceAll("(18,", "(24,").replace("[3, 21]", "[0, 24]")
    .replace(/line (?:Head\d|Cut) = .*/g, line =>
      line.replaceAll("(0,", "(8.3,").replaceAll("(60,", "(68.3,").replaceAll("(24,", "(32.3,"));
  expect((await plan(translated, true)).inserts.Wing).toMatchObject({
    into: { start: [8.3, 20], end: [32.3, 20] }, rangeMm: [0, 24]
  });
  await expect(plan(translated.replace("[0, 24]", "[0, 24.0000001]"))).rejects.toThrow(/Wing.*範囲外/);
});

it.each([
  ["into: Jaw, rangeMm: [0,", "into: Missing, rangeMm: [0,", /Missing/],
  ["Below(root: Ear.v", "Below(root: Ear.Missing", /Missing/],
  ["Below(root: Ear.v", "Below(root: Ear", /Ear\.v/],
  ["Below(root: Ear.v", "Below(root: Missing", /Ear\.v/],
  ["[0, EarBottom]", "[0, 99]", /Below.*範囲外/],
  ["[EarStart, Crown]", "[0, 99]", /Above.*範囲外/],
] as const)("withholds both directions on a shared root after editing %s to %s", async (original, change, reason) => {
  const doc = compileFreshCanonicalText(toy.replace(original, change)).currentCompiled;
  const drawing = doc.unassignedReferenceDraft?.compiled ?? doc;
  if (!isLastGoodDslDocument(drawing)) throw Error(JSON.stringify(doc.diagnostics));
  const options = buildEvaluationOptions({ compiledDocument: drawing, evaluationLimitIndex: undefined });
  const result = evaluationPayloadToResult(await rust.evaluate(drawing.document.elements, options));
  const rows = inspectSeamLengths(drawing, result, (doc.sewingInspection ?? drawing.sewingAssemblies)![0]);
  const left = rows.find(r => r.name === "Left")!;
  const jaw = rows.find(r => r.name === "Jaw")!;
  expect(left.traces).toHaveLength(2);
  const error = { issue: expect.stringMatching(reason), before: undefined, width: undefined, after: undefined, traces: undefined };
  expect(left.inserts.find(i => i.name === "Above")).toMatchObject(error);
  const below = jaw.inserts.find(i => i.name === "Below");
  if (original.startsWith("[")) expect(below).toMatchObject(error);
  else expect(below).toBeUndefined();
  expect(left.inserts.find(i => i.name === "LeftRoot")!.traces).toBeDefined();
  expect(jaw.inserts.find(i => i.name === "Shoulder")!.traces).toBeDefined();

  const normal = (await inspect(toy))("Left").inserts.find(i => i.name === "Above")!;
  expect(normal.width).toBeCloseTo(7);
  expect(normal.traces![0].paths).toEqual([[[40, 0], [47, 0]]]);
});
