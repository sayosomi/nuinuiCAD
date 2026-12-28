// @vitest-environment node
import { describe, expect, it } from "vitest";
import { compileFreshCanonicalText } from "../document/canonicalDocument";
import { queryDslReferencePickTarget } from "./dslReferencePickQuery";
import { sewingPickDrawing, sewingPickOptions, sewingPickSpellings } from "./sewingReferencePick";

const program = `nui 1
const Pressure: number = 180
const Flag: boolean = true
layer Ink
namespace Art {
  line Stroke in Ink = segment(start: (0,0), end: (20,0))
}
point Tip = coordinate(x: 0,y: 0)
line Rim = segment(start: Tip,end: (10,0))
fabric Soft(weftDeg:0,weftStiffness:40,warpStiffness:55,shearStiffness:20,bend:0.0001,densityKgM2:0.3,roughness:0.9)
panel Cut(
  outline: [upper: Rim, lower: Art::Stroke],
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
      expect(select("Art::Stroke")).toEqual(["Front.lower", "Back.lower"]);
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
    expect(query(text.indexOf("Art::Stroke]"))?.sewing?.geometry).toBe("path");
    expect(query(text.indexOf("corner: Tip") + 8)?.sewing?.geometry).toBe("point");
  });

  it.each([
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
    ["texture Paint(target: Front, source: Art, layers: [Ink], order: [<?>])", "order", ["Art::Stroke", "Rim"]],
    ["sew Side(a: [Front.lower], b: [Back.lower], ease: <?>)", "ease", ["@none", "@stretchShorter"]],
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
