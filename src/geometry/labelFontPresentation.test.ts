import { describe, expect, it } from "vitest";
import { labelReceiptForNumericProjection, type LabelPresentation, type LabelTextReceipt } from "./labelFontPresentation";

const text = "長さ=100 Cafe\u0301\n合計=100";
const receipt: LabelTextReceipt = {
  text,
  lines: [
    [{text:"長",advancesEm:[1]}, {text:"さ",advancesEm:[1]}, ...[..."=100 Caf"].map(text=>({text,advancesEm:[0.5]})), {text:"e\u0301",advancesEm:[0.5,0]}],
    [...[..."合計"].map(text=>({text,advancesEm:[1]})), ...[..."=100"].map(text=>({text,advancesEm:[0.5]}))]
  ]
};
const presentation: LabelPresentation = {face:{family:"fixture",postScriptName:"Fixture-Regular",fingerprint:"fixture"}, texts:[receipt], unsupported:[],error:null,numericProjectionSafe:true};

describe("native decimal projection certificate", () => {
  it("retains original static clusters and replaces certified decimal cells only", () => {
    const projected = "長さ=104.383 Cafe\u0301\n合計=104.383";
    const result=labelReceiptForNumericProjection(presentation,text,projected)!;
    expect(result.text).toBe(projected);
    expect(result.lines.map(line=>line.map(c=>c.text).join(""))).toEqual(projected.split("\n"));
    expect(result.lines[0]?.slice(-1)[0]).toBe(receipt.lines[0]?.slice(-1)[0]);
    expect(result.lines[0]?.[0]).toBe(receipt.lines[0]?.[0]);
    expect(result.lines[0]?.filter(c=>/^[0-9.]$/.test(c.text)).every(c=>c.advancesEm[0]===0.5)).toBe(true);
  });
  it("does not invent receipt for unknown face, changed static text, cluster or known unsupported text", () => {
    const projected="長さ=104.383 Cafe\u0301\n合計=104.383";
    expect(labelReceiptForNumericProjection({...presentation,numericProjectionSafe:false},text,projected)).toBeUndefined();
    expect(labelReceiptForNumericProjection({...presentation,face:null},text,projected)).toBeUndefined();
    expect(labelReceiptForNumericProjection({...presentation,unsupported:[projected]},text,projected)).toBeUndefined();
    expect(labelReceiptForNumericProjection(presentation,text,projected.replace("Cafe\u0301","Café"))).toBeUndefined();
    const boundary={text:"1\u0301",lines:[[{text:"1\u0301",advancesEm:[0.5,0]}]]};
    expect(labelReceiptForNumericProjection({...presentation,texts:[boundary]},boundary.text,"12\u0301")).toBeUndefined();
  });
});
