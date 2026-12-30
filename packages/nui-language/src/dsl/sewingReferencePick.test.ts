// @vitest-environment node
import { describe, expect, it } from "vitest";
import { compileFreshCanonicalText } from "../document/canonicalDocument";
import { queryDslReferencePickTarget } from "./dslReferencePickQuery";
import { sewingPickDrawing, sewingPickOptions, sewingPickSpellings } from "./sewingReferencePick";

const program = `nui 1
const Pressure: number = 180
const Flag: boolean = true
layer Ink
namespace Helpers {
  line Stroke in Ink = segment(start: (0,0), end: (20,0))
}
group Art = [Helpers::Stroke]
point Tip = coordinate(x: 0,y: 0)
line Rim = segment(start: Tip,end: (10,0))
fabric Soft(weftDeg:0,weftStiffness:40,warpStiffness:55,shearStiffness:20,bend:0.0001,densityKgM2:0.3,roughness:0.9)
panel Cut(
  outline: [upper: Rim, lower: Helpers::Stroke],
  marks: [corner: Tip],
)
assembly Test(fabric: Soft, front: Front) {
  piece Front(panel: Cut)
  piece Back(panel: Cut)
  sew Join(
    a: [reverse(<?>)], // <?>
    b: [Back.upper],
    match: [(Front.corner, Back.corner)],
  )
  chamber Main(parts: [Front, Back], pressurePa: Pressure)
  EXTRA
}`;

function input(text: string) {
  const authored = compileFreshCanonicalText(text).currentCompiled;
  const compiled = sewingPickDrawing(authored);
  const sourceRevision = compiled.spans.sourceMap.sourceRevision;
  const query = (position: number, revision = sourceRevision) =>
    queryDslReferencePickTarget({
      source: { normalizedSource: text, sourceRevision: revision },
      position,
      semantic: { compiled, sourceRevision },
    });
  return { authored, compiled, query };
}

describe("sewing operand pick", () => {
  it("addresses a single physical leaf with terminal caret and no neighboring fallback", () => {
    const text = program.replace("EXTRA", "");
    const { query, authored, compiled } = input(text);
    expect(authored.document).toBeNull();
    expect(authored.sewingAssemblies).toBeUndefined();
    expect(compiled.document).not.toBeNull();
    const from = text.indexOf("<?>");
    for (const pos of [from, from + 1, from + 3]) {
      const target = query(pos)!;
      expect(target.range).toEqual({ from, to: from + 3 });
      const select = sewingPickSpellings(compiled, target);
      expect(select("Rim")).toEqual(["Front.upper", "Back.upper"]);
      expect(select("Helpers::Stroke")).toEqual(["Front.lower", "Back.lower"]);
      expect(select("Tip")).toEqual([]);
    }
    for (const pos of [
      from - 1,
      from + 4,
      text.indexOf("//") + 4,
      text.indexOf("upper:"),
      text.indexOf("reverse"),
      text.indexOf("Join("),
      text.indexOf("match:"),
    ])
      expect(query(pos)).toBeNull();
    expect(query(from, compiled.spans.sourceMap.sourceRevision + 1)).toBeNull();
    const pair = text.indexOf("Back.corner");
    expect(query(pair + 11)?.range).toEqual({ from: pair, to: pair + 11 });
    expect(query(text.lastIndexOf("Helpers::Stroke]"))?.sewing?.geometry).toBe("path");
    expect(query(text.indexOf("corner: Tip") + 8)?.sewing?.geometry).toBe("point");
  });

  it.each([
    ["insert Tab(root: forward /* seam */ ( <?> ), into: Join, rangeMm: [0, 5])", "root", ["Join"]],
    ["piece Other(panel: <?>)", "panel", ["Cut"]],
    ["piece Other(panel: Cut, fabric: <?>)", "fabric", ["Soft"]],
    ["piece Other(panel: Cut, facing: <?>)", "facing", ["@front", "@back"]],
    ["dart Fold(left: <?>, right: Front.lower)", "left", ["Front.upper", "Front.lower"]],
    ["free [Front.upper, <?>]", "sections", ["Front.upper", "Front.lower", "Back.upper", "Back.lower"]],
    [
      "insert Tab(root: <?>, into: Join, center: Front.corner)",
      "root",
      ["Front.upper", "Front.lower", "Back.upper", "Back.lower", "Join"],
    ],
    ["dart Fold(left:Front.upper,right:Front.lower,ease: <?>)", "ease", ["@none", "@stretchShorter", "@leftIntoRight", "@rightIntoLeft"]],
    ["dart Fold(left:Front.upper,right:Front.lower)\n  dart Inner(diamond:Front.hidden)\n  insert Tab(root: Back.lower, into: <?>, center: Front.corner)", "into", ["Join", "Fold"]],
    ["dart Fold(left:Front.upper,right:Front.lower)\n  insert Tab(root: Back.lower, into: Fold, center: <?>)", "center", ["Front.corner"]],
    ["insert Tab(root: Front.lower, into: <?>, center: Front.corner)", "into", ["Join"]],
    ["insert Tab(root: Front.lower, into: Join, rangeMm: [0, <?>])", "rangeMm", ["Pressure"]],
    ["insert Tab(root: Front.lower, into: Join, center: <?>)", "center", ["Front.corner", "Back.corner"]],
    [
      "attach Tab(part: <?>, to: Back.corner, join: @surfacePoint, side: @outside, direction: @down, rootAngleDeg: 0, bendLengthMm: 2, endAngleDeg: 0, bendProfile: @circular)",
      "part",
      ["Front.corner", "Back.corner"],
    ],
    ["chamber Other(parts: [<?>], pressurePa: 20)", "parts", ["Front", "Back"]],
    ["color Shade(targets: [<?>], linearRGB: (1,0,0))", "targets", ["Front", "Back"]],
    ["color Shade(targets: [Front], linearRGB: (1,<?>,0))", "linearRGB", ["Pressure"]],
    ["texture Paint(target: <?>, source: Art, layers: [Ink])", "target", ["Front", "Back"]],
    ["texture Paint(target: Front, source: <?>, layers: [Ink])", "source", ["Art"]],
    ["texture Paint(target: Front, source: Art, layers: [all <?>])", "layers", ["Ink"]],
    ["texture Paint(target: Front, source: Art, layers: [Ink], order: [<?>])", "order", ["Helpers::Stroke"]],
    ["sew Side(a: [Front.lower], b: [Back.lower], ease: <?>)", "ease", ["@none", "@stretchShorter", "@aIntoB", "@bIntoA"]],
    ["insert Tab(root: Front.lower, into: Join, rangeMm: [0, 5], ease: <?>)", "ease", ["@none", "@stretchShorter"]],
  ] as const)("offers only field-compatible names in %s", (extra, key, expected) => {
    const text = program.replace("EXTRA", extra);
    const { compiled, query } = input(text);
    const pos = text.lastIndexOf("<?>");
    const target = query(pos + 3)!;
    expect(target?.sewing?.key).toBe(key);
    expect(target.range).toEqual({ from: pos, to: pos + 3 });
    expect(
      sewingPickOptions(compiled, target)
        .map((o) => o.text)
        .sort()
    ).toEqual([...expected].sort());
  });

  it("offers internal lines as insert targets only with an explicit interval", () => {
    const text = program.replace("marks:", "internal: [slot: Rim], marks:")
      .replace("EXTRA", "insert Tab(root: Back.lower, into: <?>, rangeMm: [1, 5])");
    const { compiled, query } = input(text);
    const target = query(text.lastIndexOf("<?>"))!;
    expect(sewingPickOptions(compiled, target).map(o => o.text).sort()).toEqual(["Back.slot", "Front.slot", "Join"]);
    expect(sewingPickSpellings(compiled, target)("Rim").sort()).toEqual(["Back.slot", "Front.slot"]);
  });

  it("restricts texture order to the source and selected layers for both keyboard and Canvas", () => {
    const text = program
      .replace("group Art = [Helpers::Stroke]", "group Art = [Helpers::Stroke, Rim]")
      .replace("EXTRA", "texture Picture(target: Front, source: Art, layers: [Ink], order: [<?>])");
    const { compiled, query } = input(text);
    const select = sewingPickSpellings(compiled, query(text.lastIndexOf("<?>"))!);
    expect(select("Rim")).toEqual([]);
    expect(select("Helpers::Stroke")).toEqual(["Helpers::Stroke"]);
  });

  it.each(["all ", ""])("picks the internal layer of the selected instance (%s)", (prefix) => {
    const text = program
      .replace(
        "assembly Test",
        `module Picture() {
  layer LocalInk
  line Stroke in LocalInk = segment(start: (0,0), end: (20,0))
}
instance Drawing = Picture()
assembly Test`
      )
      .replace("EXTRA", "texture Paint(target: Front, source: Drawing, layers: [" + prefix + "<?>])");
    const { compiled, query } = input(text);
    expect(sewingPickOptions(compiled, query(text.lastIndexOf("<?>"))!).map((o) => o.text)).toEqual([
      prefix ? "LocalInk" : "all LocalInk",
    ]);
  });

  it("excludes calculation-only artwork instances", () => {
    const text = program
      .replace(
        "assembly Test",
        `module Drawing() {
  layer LocalInk
  line Stroke in LocalInk = segment(start: (0,0), end: (20,0))
}
const instance Ghost = Drawing()
instance Actual = Drawing()
assembly Test`
      )
      .replace("EXTRA", "texture Paint(target: Front, source: <?>, layers: [all LocalInk])");
    const { compiled, query } = input(text);
    expect(
      sewingPickOptions(compiled, query(text.lastIndexOf("<?>"))!)
        .map((o) => o.text)
        .sort()
    ).toEqual(["Actual", "Art"]);
  });

  it("rejects non-endpoint selectors in marks and any selector in outlines", () => {
    const text = program.replace("EXTRA", "");
    const { compiled, query } = input(text);
    const point = sewingPickSpellings(compiled, query(text.indexOf("corner: Tip") + 8)!);
    const path = sewingPickSpellings(compiled, query(text.indexOf("upper: Rim") + 7)!);
    expect(point("Rim#center")).toEqual([]);
    expect(point("Drawing.rim#center")).toEqual([]);
    expect(point("Rim#start")).toEqual(["Rim#start"]);
    expect(point("Rim#end")).toEqual(["Rim#end"]);
    expect(path("Rim#end")).toEqual([]);
    expect(path("Rim")).toEqual(["Rim"]);
  });

  it("projects a seam side into each match position and the insertion center", () => {
    const text = program
      .replace("reverse(<?>)", "reverse(Front.upper)")
      .replace("EXTRA", "insert Tab(root: Back.lower,into: Join,center: <?>)");
    const { compiled, query } = input(text);
    for (const [pos, name] of [
      [text.indexOf("Front.corner"), "Front.corner"],
      [text.indexOf("Back.corner"), "Back.corner"],
      [text.lastIndexOf("<?>"), "Front.corner"],
    ] as const) {
      expect(sewingPickSpellings(compiled, query(pos)!)("Tip")).toEqual([name]);
    }
  });

  it.each(["<?>", "Front.upper"])("targets compact free[%s] lists", (value) => {
    const text = program.replace("EXTRA", "free[" + value + "]");
    const { query } = input(text);
    const from = text.indexOf("free[") + 5;
    expect(query(from + value.length)?.range).toEqual({ from, to: from + value.length });
    expect(query(from - 1)).toBeNull();
  });

  it("keeps a repeated seam's cut for each iteration and for a specific insert", () => {
    const text = program
      .replace("// <?>", "")
      .replace("  piece Front", "  bothSides {\n  piece Front")
      .replace("reverse(<?>)", "Front.upper")
      .replace("Front.corner", "<?>")
      .replace("  chamber", "  }\n  chamber")
      .replace("EXTRA", "insert Mount(root: Back.L.lower, into: Join.L, center: <?>)");
    const { compiled, query } = input(text);
    const marks = (offset: number) => sewingPickSpellings(compiled, query(offset)!)("Tip");
    expect(marks(text.indexOf("<?>"))).toEqual(["Front.corner"]);
    expect(marks(text.lastIndexOf("<?>"))).toEqual(["Front.L.corner"]);
  });

  it("binds each public line to the panel exported by the same instance", () => {
    const text = `nui 1
module Shape() {
  line Hidden = segment(start: (0,0),end: (8,0))
  line Visible = segment(start: (0,0),end: (0,8))
  panel Inside(outline: [base: Hidden, rim: Visible], marks: [tip: Visible#start])
  export { cut: Inside, side: Visible }
}
instance Left = Shape()
instance Right = Shape()
assembly Toy(fabric: Cloth,front: Front) {
  piece Front(panel: Left.cut)
  piece Back(panel: Right.cut)
  sew Side(a: [<?>], b:[Back.rim], match: [(<?>, Back.tip)])
}`;
    const { compiled, query } = input(text);
    const sections = sewingPickSpellings(compiled, query(text.indexOf("<?>"))!);
    expect(sections("Left.side")).toEqual(["Front.rim"]);
    expect(sections("Right.side")).toEqual(["Back.rim"]);
    expect(sections("Left.Hidden")).toEqual([]);
    const marks = sewingPickSpellings(compiled, query(text.lastIndexOf("<?>"))!);
    expect(marks("Left.side#start")).toEqual(["Front.tip"]);
    expect(marks("Left.side#end")).toEqual([]);
  });

  it("preserves side disambiguation and never guesses another assembly", () => {
    const text =
      program
        .replace("  piece Back(panel: Cut)", "  bothSides {\n    piece Back(panel: Cut)\n  }")
        .replace("EXTRA", "bothSides {\n    free [<?>]\n  }") +
      "\nassembly Another(fabric: Soft, front: Elsewhere) {\n  piece Elsewhere(panel: Cut)\n}";
    const { compiled, query } = input(text);
    const options = (pos: number) => sewingPickSpellings(compiled, query(pos)!)("Rim");
    expect(options(text.indexOf("<?>"))).toEqual(["Front.upper", "Back.L.upper", "Back.R.upper"]);
    expect(options(text.lastIndexOf("<?>"))).toEqual([
      "Front.upper",
      "Back.upper",
      "Back.L.upper",
      "Back.R.upper",
    ]);
  });
});

it("picks a path in internal and only internal member names in diamond", () => {
  const text = program.replace("  marks:", "  internal: [waist: Rim],\n  marks:")
    .replace("EXTRA", "dart Fold(diamond: <?>)");
  const { compiled, query } = input(text);
  const slot = query(text.lastIndexOf("<?>"))!;
  expect(sewingPickOptions(compiled, slot).map(option => option.text).sort()).toEqual(["Back.waist", "Front.waist"]);
  expect(sewingPickSpellings(compiled, slot)("Rim")).toEqual(["Front.waist", "Back.waist"]);
  const path = sewingPickSpellings(compiled, query(text.indexOf("waist: Rim") + 7)!);
  expect(path("Rim")).toEqual(["Rim"]);
  expect(query(text.indexOf("waist: Rim") + 7)?.expectedGeometryInterface).toBe("path");
  expect(path("Rim#start")).toEqual([]);
});
