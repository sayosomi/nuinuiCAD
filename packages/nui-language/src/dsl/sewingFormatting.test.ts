import { describe, expect, it } from "vitest";
import { compileFreshCanonicalText } from "../document/canonicalDocument";
import { queryDslFormatting, type DslFormattingSourceRange } from "./dslFormattingQuery";
import { scanDslSource } from "./dslTokens";

const edits = (normalizedSource: string, selectionRange?: DslFormattingSourceRange) =>
  queryDslFormatting({ normalizedSource, options: { tabSize: 2, insertSpaces: true }, selectionRange });

const format = (source: string, selection?: DslFormattingSourceRange) =>
  edits(source, selection).reduceRight((text, { range, newText }) =>
    text.slice(0, range.from) + newText + text.slice(range.to), source);

function check(source: string, expected: string) {
  const formatted = format(source);
  expect(formatted).toBe(expected);
  expect(edits(formatted)).toEqual([]);
}

describe("sewing source layout", () => {
  it("formats a forward seam reference without changing the name or comments", () => {
    check("nui 1\ninsert Tab(root:forward( Base ),into:Host,rangeMm:[5,25]) // keep",
      "nui 1\ninsert Tab(\n  root: forward(Base),\n  into: Host,\n  rangeMm: [5, 25],\n) // keep");
  });

  it("uses the authored declaration name, including a leading digit, and preserves qualified paths", () => {
    check(`nui 1
panel   1枚目 ( outline:[ 底:線 ,上:図::カーブ ],marks:[中央:軸#start,端:軸#end],symmetry:[A,B])
panel 裏(outline:[底:底線,上:丸み])`, `nui 1
panel 1枚目(
  outline: [底: 線, 上: 図::カーブ],
  marks: [中央: 軸#start, 端: 軸#end],
  symmetry: [A, B],
)
panel 裏(outline: [底: 底線, 上: 丸み])`);
  });

  it("preserves exported fabric values and qualified references across comments", () => {
    check(`export   fabric   伸びる布 (weftDeg:0,weftStiffness:48,warpStiffness:65,shearStiffness:25,bend:0.00003,densityKgM2:0.3,roughness:0.8)
piece /* name */ 前(panel:本体.表,fabric:共用::伸びる布)`, `export fabric 伸びる布(
  weftDeg: 0,
  weftStiffness: 48,
  warpStiffness: 65,
  shearStiffness: 25,
  bend: 0.00003,
  densityKgM2: 0.3,
  roughness: 0.8,
)
piece /* name */ 前(
  panel: 本体.表,
  fabric: 共用::伸びる布,
)`);
  });

  it("keeps direction, member sides, tuple order, units and authored overrides", () => {
    check(`assembly 袋(fabric:布::綿,front:表){
piece 表( panel:部品.形 )
bothSides{
piece 裏(panel:裏型)
sew 外周(a:[表.上,reverse( 表.底 )],b:[裏.上,裏.底],match:[(表.口,裏.口),(表.角,裏.角)],bend:0)
insert 耳(root:reverse(根元),into:外周,rangeMm:[2,10],ease:@stretchShorter)
free[手.上,手.下]
}
color 色(targets:[裏.L,裏.R],linearRGB:(1,0.5,0))
texture 柄(target:表,source:絵,layers:[all Ink,葉],order:[図::点,図::線])
chamber 本体(parts:[表,裏],pressurePa:2 * 75)
}`, `assembly 袋(
  fabric: 布::綿,
  front: 表,
) {
  piece 表(panel: 部品.形)
  bothSides {
    piece 裏(panel: 裏型)
    sew 外周(
      a: [表.上, reverse(表.底)],
      b: [裏.上, 裏.底],
      match: [(表.口, 裏.口), (表.角, 裏.角)],
      bend: 0,
    )
    insert 耳(
      root: reverse(根元),
      into: 外周,
      rangeMm: [2, 10],
      ease: @stretchShorter,
    )
    free [手.上, 手.下]
  }
  color 色(
    targets: [裏.L, 裏.R],
    linearRGB: (1, 0.5, 0),
  )
  texture 柄(
    target: 表,
    source: 絵,
    layers: [all Ink, 葉],
    order: [図::点, 図::線],
  )
  chamber 本体(
    parts: [表, 裏],
    pressurePa: 2 * 75,
  )
}`);
  });

  it("preserves list comments, blank lines, trailing separators and separate braces", () => {
    check(`panel Shape(outline:[
base:Base, // 底: A,B

rim:/* A,B */Rim,tip:Tip,
])
assembly Bag(fabric:Cloth,front:A)
{
piece A(panel:Shape) // 表
}`, `panel Shape(
  outline: [
    base: Base, // 底: A,B

    rim:/* A,B */Rim, tip: Tip,
  ],
)
assembly Bag(
  fabric: Cloth,
  front: A,
)
{
  piece A(panel: Shape) // 表
}`);
  });

  const geometry = `nui 1
line Base=segment(start:(-20,0),end:(20,0))
arc Rim=arc(center:(0,0),radius:20,start:0,end:180)
point Slot=coordinate(x:0,y:20)
`;

  it.each(["// marks", "/* marks */"])("keeps %s on the same line after a nested blank line", comment => {
    const source = geometry + `panel P(outline:[
base:Base,

rim:Rim], ${comment}
marks:[slot:Slot])`;
    expect(compileFreshCanonicalText(source).status).toBe("valid");
    for (const selection of [undefined, { from: geometry.length, to: source.length }]) {
      const output = format(source, selection);
      expect(output).toContain(`rim: Rim], ${comment}\n  marks: [slot: Slot],`);
      expect(compileFreshCanonicalText(output).status).toBe("valid");
      expect(format(output)).toBe(format(source));
    }
  });

  it.each([
    "panel P(outline:[\nbase:Base,\n\nrim:Rim],\n/* tail */)",
    "panel P(outline:[\nbase:Base,\n\nrim:Rim] // end\n/* tail */)",
    "panel 1枚目(outline:[base:Base,rim:Rim] /* memo */// end\n)",
    "panel 1枚目(outline:[base:Base,rim:Rim] /* x\n y */// end\n)",
    "panel P(outline:[base:Base,rim:Rim] /* one *//* two */// end\n)",
  ])("retains a single valid declaration and exact trailing comments in %s", panel => {
    const before = geometry + panel;
    const comments = (text: string) => scanDslSource(text).lines.flatMap(line => line.comments.map(c => c.text));
    expect(compileFreshCanonicalText(before).status).toBe("valid");
    for (const selection of [undefined, { from: geometry.length, to: before.length }]) {
      const output = format(before, selection);
      expect(comments(output)).toEqual(comments(before));
      expect(compileFreshCanonicalText(output).status).toBe("valid");
      expect(format(output)).toBe(format(before));
    }
  });

  it("does not interpret comment text as a declaration when the closing line contains code", () => {
    const prefix = geometry + "/* memo\n";
    const source = prefix + "note(v,w) */ panel P(outline:[base:Base,rim:Rim])";
    expect(compileFreshCanonicalText(source).status).toBe("valid");
    expect(edits(source, { from: prefix.length, to: source.length })).toEqual([]);
    const output = format(source);
    expect(output).toContain("/* memo\nnote(v,w) */ panel P(outline:[base:Base,rim:Rim])");
    expect(compileFreshCanonicalText(output).status).toBe("valid");
    expect(edits(output)).toEqual([]);
  });

  it.each([
    "sew 1縁(a:[reverse()],b:[B.top])",
    "sew 1縁(a:[A.top],b:[B.top],match:[(A.tip,)])",
    "sew 1縁(a:[A.top],b:[B.top],match:[A.tip])",
    "color Ink(targets:[A],linearRGB:(1,0,))",
    "insert Bad(root:Root,into:Rim,rangeMm:[1,])",
    "panel Bad(outline:[A:Line,B:],marks:[x:X])",
    "sew Bad(a:[Face.A,,Face.B],b:[Back.A])",
    "insert Bad(root:Root,into:Rim,rangeMm:[1,,2])",
    "chamber Bad(parts:[A,B],pressurePa:)",
    "panel Bad(outline:[A:Line,B:Curve],marks:[x:X]",
  ])("does not rewrite incomplete %s or swallow the next declaration", broken => {
    const source = broken + "\npiece Next(panel:Cut)";
    expect(edits(source, { from: 0, to: broken.length })).toEqual([]);
    check(source, broken + "\npiece Next(panel: Cut)");
  });

  it.each([
    [
      "module Palette() {\n", "export {\n/// Tip\nconst Tip: point = coordinate(x:2,y:5)\n}", "\n}",
      "  export {\n    /// Tip\n    const Tip: point = coordinate(\n      x: 2,\n      y: 5,\n    )\n  }",
    ],
    [
      "", "point P=coordinate(x:1, /* first\nsecond */ y:2)", "",
      "point P=coordinate(\n  x: 1,\n  /* first\nsecond */ y: 2,\n)",
    ],
  ])("retains ordinary formatting in %s%s", (prefix, body, suffix, expected) => {
    const start = "nui 1\n" + prefix;
    const source = start + body + suffix;
    const output = start + expected + suffix;
    check(source, output);
    expect(format(source, { from: start.length, to: start.length + body.length })).toBe(output);
    expect(compileFreshCanonicalText(output).status).toBe("valid");
  });

  it("leaves comments inside partially selected declarations alone", () => {
    const source = "panel Shape(outline:[\n    // bottom\nbase:Base,rim:Rim\n])";
    expect(edits(source, { from: source.indexOf("    //"), to: source.indexOf("])") })).toEqual([]);
  });
});
