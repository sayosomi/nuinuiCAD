// @vitest-environment node
import { afterAll, beforeAll, expect, inject, it } from "vitest";
import { planCoordinateOffsetConversion, type CoordinateOffsetDirection } from "@nuinuicad/nui-language";
import { compileFreshCanonicalText } from "@nuinuicad/nui-language/document";
import { proveCoordinateOffsetConversion } from "../src/geometry/coordinateOffsetConversionProof";
import { buildEvaluationOptions } from "../src/geometry/productionEvaluationContext";
import { evaluatePreparedRust, prepareRustEvaluation } from "../src/geometry/rustEvaluationRunner";
import { createRustStdioParityClient } from "./evaluationParitySupport";

let rust: ReturnType<typeof createRustStdioParityClient>;
beforeAll(() => {
  const path = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof path !== "string" || !path) throw Error("expected exact production Rust stdio");
  rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: path });
});
afterAll(() => rust?.dispose());
const fixture = [
  "nui 1", "const height: number = 8", "point Base = coordinate(x: 10, y: 20)",
  "point Target = coordinate(x: Base.x - 10, y: Base.y + height / 2)",
  "point Dependent = offset(from: Target, dx: 1, dy: 0)", ""
].join("\n");

const plan = (raw: string, direction: CoordinateOffsetDirection) => {
  const document = compileFreshCanonicalText(raw);
  if (document.status === "fatal") throw Error(JSON.stringify(document.diagnostics));
  const caret = raw.indexOf("point Target") + "point ".length;
  const result = planCoordinateOffsetConversion({
    normalizedSource: raw, sourceRevision: document.doc.spans.sourceMap.sourceRevision
  }, document.doc, caret, caret, direction);
  expect(result.status).toBe("planned");
  if (result.status !== "planned") throw Error(JSON.stringify(result));
  return result.plan;
};

it("proves the root point and its downstream geometry, with changing inputs and a reverse conversion", async () => {
  const forward = plan(fixture, "to-offset");
  const rewritten = forward.candidate.spans.sourceMap.source;
  const reverse = plan(rewritten, "to-coordinate");
  for (const change of [forward, reverse]) {
    let count = 0;
    expect(await proveCoordinateOffsetConversion(change, frame => {
      count += 1;
      return rust.evaluateInput(frame);
    }, () => true)).toBe("proven");
    expect(count).toBe(2);
  }
  for (const [text, x, y] of [[rewritten, 0, 24], [rewritten.replace("x: 10, y: 20", "x: 30, y: 40")
    .replace("height: number = 8", "height: number = 12"), 20, 46]] as const) {
    const compiled = compileFreshCanonicalText(text);
    if (compiled.status === "fatal") throw Error(JSON.stringify(compiled.diagnostics));
    const prepared = prepareRustEvaluation(compiled.doc.document.elements, buildEvaluationOptions({ compiledDocument: compiled.doc, evaluationLimitIndex: undefined }));
    expect(prepared.rustEligible).toBe(true);
    const result = await evaluatePreparedRust(prepared, frame => rust.evaluateInput(frame));
    expect([...result!.computedGeometry.values()].find(element => element.name === "Target")).toMatchObject({ x, y });
    expect([...result!.computedGeometry.values()].find(element => element.name === "Dependent")).toMatchObject({ x: x + 1, y });
  }
}, 25_000);

it("cannot authorize a stale plan after the first request", async () => {
  const forward = plan(fixture, "to-offset");
  let count = 0;
  expect(await proveCoordinateOffsetConversion(forward, frame => {
    count++;
    return rust.evaluateInput(frame);
  }, () => count === 0)).toBe("stale");
  expect(count).toBe(1);
});
