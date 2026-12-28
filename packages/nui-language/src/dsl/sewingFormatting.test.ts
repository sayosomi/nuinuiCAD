import { describe, expect, it } from "vitest";
import { queryDslFormatting, type DslFormattingSourceRange } from "./dslFormattingQuery";

const edits = (normalizedSource: string, selectionRange?: DslFormattingSourceRange) =>
  queryDslFormatting({ normalizedSource, options: { tabSize: 2, insertSpaces: true }, selectionRange });

function check(source: string, expected: string) {
  const formatted = edits(source).reduceRight((text, { range, newText }) =>
    text.slice(0, range.from) + newText + text.slice(range.to), source);
  expect(formatted).toBe(expected);
  expect(edits(formatted)).toEqual([]);
}

describe("sewing source layout", () => {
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

  it.each([
    "panel Bad(outline:[A:Line,B:],marks:[x:X])",
    "sew Bad(a:[Face.A,,Face.B],b:[Back.A])",
    "insert Bad(root:Root,into:Rim,rangeMm:[1,,2])",
    "chamber Bad(parts:[A,B],pressurePa:)",
    "panel Bad(outline:[A:Line,B:Curve],marks:[x:X]",
  ])("does not rewrite incomplete %s or swallow the next declaration", broken => {
    check(broken + "\npiece Next(panel:Cut)", broken + "\npiece Next(panel: Cut)");
  });

  it("leaves comments inside partially selected declarations alone", () => {
    const source = "panel Shape(outline:[\n    // bottom\nbase:Base,rim:Rim\n])";
    expect(edits(source, { from: source.indexOf("    //"), to: source.indexOf("])") })).toEqual([]);
  });
});
