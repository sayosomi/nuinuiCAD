import { expect, inject, it } from "vitest";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compileFreshCanonicalText } from "@nuinuicad/nui-language/document";
import { RustEvaluationProcess } from "../node/rustEvaluationProcess";
import { evaluateElementsWithRust } from "../geometry/evaluationEngine";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";
import { labelReceiptForText } from "../geometry/labelFontPresentation";
import { resolveLogicalTextLayout } from "../geometry/textLayout";
import { buildOutputPlan, type OutputText } from "./outputCore";
import { parsePdf } from "../../test/pdfArtifactInspector";

const label = "iMW09ｱあア漢Ａ・\nCafé Cafe\u0301 が か\u3099 ｶﾞ\nÅ A\u030a Ω·";
const sourceFor = (value: string) => {
  const compiled = compileFreshCanonicalText([
    "nui 1", "style Back {", "  background: #ffffff,", "}", "namespace G {",
    "  line Rail = segment(start: (0, 0), end: (240, 0))",
    `  text T[Back] = label(text: ${JSON.stringify(value)}, anchor: (80, 70), size: 4, anchorPosition: @bottomRight, angleDeg: 30)`,
    "}", "group GPrint = G::*", "layout L {", "  place GPrint(at: (0, 0))", "}",
    "print P(layout: L, layers: [default], paper: a4, overlap: 10)",
    "svg S(layout: L, layers: [default], margin: 5)"
  ].join("\n"));
  if (compiled.status === "fatal") throw new Error(JSON.stringify(compiled.diagnostics));
  expect(compiled.diagnostics).toEqual([]);
  return compiled.doc;
};

it("#2795 actual native local face receipt, shaped layout, PDF subset and editable SVG", async () => {
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown as string;
  const process = new RustEvaluationProcess(binary, { localLabelPresentation: true });
  const folder = mkdtempSync(join(tmpdir(), "nui-label-font-"));
  const pdf = join(folder, "actual.pdf"), svg = join(folder, "actual.svg");
  const sentinel = "unchanged";
  try {
    const doc = sourceFor(label);
    const evaluation = await evaluateElementsWithRust(doc.document.elements, buildEvaluationOptions({
      compiledDocument: doc, evaluationLimitIndex: doc.document.evaluationLimitIndex
    }), async input => await process.request(input) as never);
    const presentation = evaluation.labelPresentation!;
    expect(presentation).toBeDefined();
    const output = doc.document.svgOutputs[0]!;
    if (!presentation.face) {
      // CI does not install fonts. This is a genuine unavailable face
      // control, and never treats fallback as accepted rendering.
      expect(presentation.error).toMatch(/font/i);
      expect(presentation.unsupported).toContain(label);
      expect(() => buildOutputPlan({compiledDocument:doc, output, evaluation})).toThrow(/font/i);
      if (globalThis.process.env.NUINUICAD_REQUIRE_LOCAL_LABEL_FONT === "1") throw new Error(presentation.error ?? "Expected local font");
      return;
    }
    const receipt = labelReceiptForText(presentation,label);
    if (!receipt) {
      expect(presentation.unsupported).toContain(label);
      expect(() => buildOutputPlan({compiledDocument:doc, output, evaluation})).toThrow(/font/i);
      if (globalThis.process.env.NUINUICAD_REQUIRE_LOCAL_LABEL_FONT === "1") throw new Error("Expected complete fixture coverage");
      return;
    }
    expect(receipt.lines.map(l=>l.map(c=>c.text).join(""))).toEqual(label.split("\n"));
    const layout=resolveLogicalTextLayout(label,4,receipt);
    // Independent BIZ fixture oracle at four physical mm: 8em, 9em,
    // 3.5em. The decomposed accents retain source clusters.
    if (presentation.face.postScriptName === "BIZUDGothic-Regular") {
      expect(layout.lines.map(l=>l.width)).toEqual([32,36,14]);
      expect(receipt.lines[1]?.some(c=>c.text==="e\u0301" && c.advancesEm[1]===0)).toBe(true);
      expect(receipt.lines[1]?.some(c=>c.text==="ｶﾞ" && c.advancesEm.join(",")==="0.5,0.5")).toBe(true);
    }
    const printed=buildOutputPlan({compiledDocument:doc,output:doc.document.printOutputs[0]!,evaluation});
    const vector=buildOutputPlan({compiledDocument:doc,output,evaluation});
    const texts=[printed,vector].map(p=>p.drawables.find((d):d is OutputText=>d.kind==="text")!);
    expect(texts[0]).toEqual(texts[1]);
    expect(texts[0].lineWidthsMm).toEqual(layout.lines.map(l=>l.width));
    expect(texts[0].rotationDeg).toBe(30);
    expect(texts[0].background).toBeDefined();
    expect(printed.print?.pages.length).toBe(2);
    expect(printed.rustPayload.labelFont).toEqual(presentation.face);
    expect(vector.rustPayload.labelFont).toEqual(presentation.face);
    expect(await process.exportOutput({path:pdf,payload:printed.rustPayload})).toEqual({exported:true});
    expect(await process.exportOutput({path:svg,payload:vector.rustPayload})).toEqual({exported:true});
    const xml=readFileSync(svg,"utf8");
    expect(xml).toContain(`font-family="${presentation.face.family}"`);
    expect(xml).toContain("Café Cafe\u0301 が か\u3099 ｶﾞ");
    expect(xml).not.toMatch(/@font-face|data:font|font-file/i);
    const bytes=readFileSync(pdf);
    const actual = parsePdf(bytes);
    const objects = [...actual.objects.values()];
    const font = objects.find(o=>o.includes("/Subtype /CIDFontType2"))!;
    expect(font).toMatch(/\/CIDToGIDMap \d+ 0 R/);
    const descriptor=objects.find(o=>o.includes("/FontFile2"))!;
    const fontObject=actual.objects.get(Number(/\/FontFile2 (\d+) 0 R/.exec(descriptor)?.[1]))!;
    const length=Number(/\/Length1 (\d+)/.exec(fontObject)?.[1]);
    expect(length).toBeGreaterThan(0);
    expect(length).toBeLessThan(100_000);
    const cmap=objects.find(o=>o.includes("beginbfchar"))!;
    expect(cmap).toMatch(/<00650301>/); // original decomposed e + acute
    expect(cmap).toMatch(/<00E9>/); // distinct CID for composed source
    expect(cmap).toMatch(/<304B3099>/);
    expect(cmap).toMatch(/<304C>/);
    expect(objects.some(o=>o.includes("/ActualText <FEFFFF76FF9E>"))).toBe(true);
    expect(actual.pages).toHaveLength(2);

    writeFileSync(pdf,sentinel);
    const missing = {...printed.rustPayload};
    delete missing.labelFont;
    await expect(process.exportOutput({path:pdf,payload:missing})).rejects.toThrow(/local label font/i);
    expect(readFileSync(pdf,"utf8")).toBe(sentinel);
    const forged={...printed.rustPayload,labelFont:{...presentation.face,fingerprint:"0".repeat(64)}};
    await expect(process.exportOutput({path:pdf,payload:forged})).rejects.toThrow(/no longer matches/i);
    expect(readFileSync(pdf,"utf8")).toBe(sentinel);
    const tainted=structuredClone(printed.rustPayload);
    const changed=tainted.drawables.find(d=>d.kind==="text")!;
    changed.lineAdvancesMm[0]![0]!+=1;
    changed.lineWidthsMm[0]!+=1;
    changed.widthMm=Math.max(...changed.lineWidthsMm);
    await expect(process.exportOutput({path:pdf,payload:tainted})).rejects.toThrow();
    expect(readFileSync(pdf,"utf8")).toBe(sentinel);
    const unsupported=sourceFor("\u0378");
    const rejected=await evaluateElementsWithRust(unsupported.document.elements,buildEvaluationOptions({
      compiledDocument:unsupported,evaluationLimitIndex:unsupported.document.evaluationLimitIndex
    }),async input=>await process.request(input) as never);
    expect(rejected.labelPresentation?.unsupported).toContain("\u0378");
    expect(()=>buildOutputPlan({compiledDocument:unsupported,output:unsupported.document.svgOutputs[0]!,evaluation:rejected})).toThrow(/font/i);
  } finally {
    process.dispose();
    rmSync(folder,{recursive:true,force:true});
  }
}, 30_000);
