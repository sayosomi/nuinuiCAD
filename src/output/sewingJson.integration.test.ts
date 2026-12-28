import { afterAll, beforeAll, expect, inject, it } from "vitest";
import { compileFreshCanonicalText, isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";
import { evaluationPayloadToResult } from "../geometry/evaluationPayload";
import { createRustStdioParityClient } from "../../test/evaluationParitySupport";
import { planSewingJson } from "./sewingJson";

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

async function plan(text: string) {
  const doc = compileFreshCanonicalText(text).currentCompiled;
  if (!isLastGoodDslDocument(doc)) throw Error(JSON.stringify(doc.diagnostics));
  const options = buildEvaluationOptions({ compiledDocument: doc, evaluationLimitIndex: doc.document.evaluationLimitIndex });
  const payload = await rust.evaluate(doc.document.elements, options);
  return planSewingJson(doc, evaluationPayloadToResult(payload));
}

it("exports the same section identities on both cuts, preserving arc geometry and explicit zero bend", async () => {
  const json = await plan(pouch);
  expect(json).toMatchObject({
    format: "nuinuiCAD.sewing", version: "0.1", name: "Test", front: "Face",
    units: { length: "mm", angle: "deg", pressure: "Pa", yAxis: "up" },
    simulation: { profile: "newton-style3d-1", pitchMm: 4 },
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
