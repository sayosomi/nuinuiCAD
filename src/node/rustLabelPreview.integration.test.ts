import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { expect, inject, it } from "vitest";
import { compileFreshCanonicalText } from "@nuinuicad/nui-language/document";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";
import { prepareRustEvaluation } from "../geometry/rustEvaluationRunner";
import type { EvaluationPayload } from "../geometry/evaluationPayload";
import type { LabelPresentation } from "../geometry/labelFontPresentation";
import { labelReceiptForText } from "../geometry/labelFontPresentation";
import { RustEvaluationProcess } from "./rustEvaluationProcess";

const raw = " A 日本 \r\n\r\ne\u0301 \r", unsupported = "\u0378";
const firstTexts = [raw, raw, "", "A", unsupported];
const secondTexts = [raw, "", "A"];
const noQualifiedFace = "No installed, licensed Japanese fixed-cell label font is available. Labels cannot be rendered consistently.";

function ordinaryInput() {
  const source = [
    "nui 1", "point Anchor = coordinate(x: 10, y: -5)",
    ...firstTexts.map((text, index) => `text T${index} = label(text: ${JSON.stringify(text)}, anchor: Anchor, size: 4)`)
  ].join("\n");
  const result = compileFreshCanonicalText(source);
  if (result.status !== "valid") throw new Error(JSON.stringify(result.diagnostics));
  const doc = result.doc;
  const prepared = prepareRustEvaluation(doc.document.elements,
    buildEvaluationOptions({compiledDocument: doc, evaluationLimitIndex: doc.document.evaluationLimitIndex}));
  if (!prepared.rustEligible) throw new Error("Fixture is not native eligible");
  return prepared.input;
}

const expectedFor = (presentation: LabelPresentation, texts: readonly string[]): LabelPresentation => ({
  ...presentation,
  texts: presentation.texts.filter(receipt => texts.includes(receipt.text)),
  unsupported: presentation.unsupported.filter(text => texts.includes(text))
});

it("explicit native label mode is disjoint from ordinary stdio and uses the actual process-qualified face or its canonical diagnostic", async () => {
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("Missing immutable Rust stdio binary");
  const input = ordinaryInput();
  const dir = mkdtempSync(join(tmpdir(), "nui-native-label-preview-"));
  const path = join(dir, "must-not-write.svg");
  // A valid ordinary export request, not a malformed payload that could fail
  // even after entering the wrong dispatcher.
  const exportOutput = { path, payload: {
    version: 1, kind: "svg", bounds: { minX: 0, minY: 0, maxX: 10, maxY: 10, width: 10, height: 10 },
    drawables: [{ kind: "line", elementId: "line", name: "line", start: {x:0,y:0}, end:{x:10,y:10},
      stroke: {widthMm:0.18,style:"solid",colorHex:"#31322f"} }],
    widthMm: 10, heightMm: 10, contentOrigin: { x: 0, y: 0 }
  }};
  const invoke = (args: string[], frame: unknown) => spawnSync(binary, args, {
    input: JSON.stringify(frame)+"\n", encoding: "utf8", timeout: 30_000, maxBuffer: 2*1024*1024
  });
  const ordinary = new RustEvaluationProcess(binary, {localLabelPresentation:true});
  let retired = 0;
  const preview = new RustEvaluationProcess(binary, {labelPreviewSession:true, onTerminated:()=>retired++});
  let refreshed: RustEvaluationProcess | undefined;
  try {
    // Exact ordinary/private envelope discriminants at the real binary,
    // independently of the TypeScript client's mode guards.
    for (const frame of [{id:1,input},{id:1,exportOutput}]) {
      const rejected = invoke(["--label-presentation-v1"], frame);
      expect(rejected.error).toBeUndefined();
      expect(rejected.status).not.toBe(0);
      expect(rejected.stdout).toBe("");
      expect(rejected.stderr).toContain("label presentation session:");
    }
    expect(existsSync(path)).toBe(false);
    const legacyRejected = invoke([], {id:1,labelPresentation:{kind:"preview-text-v1",texts:["A"]}});
    expect(legacyRejected.error).toBeUndefined();
    expect(legacyRejected.status).toBe(0);
    expect(legacyRejected.stdout).toBe("");
    expect(legacyRejected.stderr).toContain("evaluation stdio request error:");

    // The independent actual ordinary label receipt selects the branch.
    // Never infer no-font from the new transport's failure and never skip
    // the suite or fabricate an installed face on platforms without one.
    const old = (await ordinary.request(input) as EvaluationPayload).labelPresentation;
    expect(old).toBeDefined();
    if (!old) throw new Error("Missing canonical ordinary label presentation");
    await expect(preview.request(input)).rejects.toThrow(/Ordinary evaluation/);
    await expect(preview.exportOutput(exportOutput)).rejects.toThrow(/Output export/);
    await expect(ordinary.requestLabelPreview(["A"],{})).rejects.toThrow(/not available/);
    if (!old.face) {
      expect(old.error).toBe(noQualifiedFace);
      expect(old.texts).toEqual([]);
      expect(new Set(old.unsupported)).toEqual(new Set(firstTexts));
      await expect(preview.requestLabelPreview(firstTexts,{})).rejects.toThrow(noQualifiedFace);
      expect(retired).toBe(1);
      await expect(preview.requestLabelPreview(["A"],{})).rejects.toThrow(/not available/);
      refreshed = new RustEvaluationProcess(binary,{labelPreviewSession:true});
      await expect(refreshed.requestLabelPreview(["A"],{})).rejects.toThrow(noQualifiedFace);
    } else {
      expect(old.error).toBeNull();
      const invocation = {}, first = await preview.requestLabelPreview(firstTexts, invocation);
      expect(first.requestId).toBe(1);
      expect(first.payload.qualification).toBe("session-pinned");
      expect(first.payload.presentation).toEqual(old);
      expect(first.payload.presentation.unsupported).toContain(unsupported);
      expect(labelReceiptForText(first.payload.presentation,"A")).toBeDefined();
      expect(preview.verifyLabelPreviewWireReceipt(first,firstTexts,invocation).status).toBe("correlated-native-response");
      const secondInvocation = {}, next = await preview.requestLabelPreview(secondTexts, secondInvocation);
      expect(next.requestId).toBe(2);
      expect(next.payload.presentation).toEqual(expectedFor(old,secondTexts));
      expect(preview.verifyLabelPreviewWireReceipt(next,secondTexts,secondInvocation).status).toBe("correlated-native-response");
      expect(preview.reusableEvaluationWireReceipt(input)).toBeUndefined();
      preview.dispose();
      expect(preview.verifyLabelPreviewWireReceipt(next,secondTexts,secondInvocation).status).toBe("retired-process");
      refreshed = new RustEvaluationProcess(binary,{labelPreviewSession:true});
      expect(refreshed.verifyLabelPreviewWireReceipt(next,secondTexts,secondInvocation).status).toBe("unknown-receipt");
      const fresh = await refreshed.requestLabelPreview(["A"],{});
      expect(fresh.requestId).toBe(1);
      expect(fresh.payload.presentation).toEqual(expectedFor(old,["A"]));
    }
    expect(existsSync(path)).toBe(false);
  } finally {
    preview.dispose();
    ordinary.dispose();
    refreshed?.dispose();
    rmSync(dir,{recursive:true,force:true});
  }
}, 120_000);
