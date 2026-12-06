import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { evaluationPayloadToResult } from "../src/geometry/evaluationPayload";
import { createRustStdioParityClient, fixtureFromSource, optionsFor } from "./evaluationParitySupport";

describe("numeric construction inputs", () => {
  let rust: ReturnType<typeof createRustStdioParityClient>;

  beforeAll(() => {
    const prebuiltBinaryPath = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof prebuiltBinaryPath !== "string" || !prebuiltBinaryPath) throw new Error("Missing Rust stdio prebuild");
    rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath });
  });
  afterAll(() => rust?.dispose());

  const evaluate = async (authoredLower: string, authoredUpper: string, optionsForSource: {
    prefix?: string; producerOptions?: string; forward?: boolean
  } = {}) => {
    const producer = "point Lower = onLine(from: Center.end, distance: " + authoredLower + (optionsForSource.producerOptions ?? "") + ")";
    const consumer = "point Upper = onLine(from: Center.end, distance: " + authoredUpper + ")";
    const fixture = fixtureFromSource([
      "nui 1",
      "line Center = segment(start: (0, 0), end: (100, 0))",
      optionsForSource.prefix ?? "",
      ...(optionsForSource.forward ? [consumer, producer] : [producer, consumer]),
      ""
    ].join("\n"));
    expect(fixture.compiled?.diagnostics.filter(d => d.severity === "error")).toEqual([]);
    const options = optionsFor(fixture);
    const id = fixture.elements.find(element => element.name === "Upper")?.id;
    if (!id) throw new Error("Missing Upper declaration");
    const ts = evaluationPayloadToResult(evaluateElementsReferencePayload(fixture.elements, options));
    const native = evaluationPayloadToResult(await rust.evaluate(fixture.elements, options));
    return {
      points: [ts.computedGeometry.get(id), native.computedGeometry.get(id)],
      errors: [ts.errors, native.errors]
    };
  };

  it.each([[5, 67], [10, 62]])("reads the authored %s mm input through both evaluators", async (lower, x) => {
    const expected = [{ kind: "point", x, y: 0 }, { kind: "point", x, y: 0 }];
    const literalControl = await evaluate(String(lower), lower + " + 28");
    expect(literalControl.errors).toEqual([[], []]);
    expect(literalControl.points).toMatchObject(expected);

    const inputAlias = await evaluate(String(lower), "Lower.input.distance + 28");
    expect(inputAlias.points).toMatchObject(expected);
    expect(inputAlias.errors).toEqual([[], []]);
  });

  it("binds producer expressions in their source context and does not read resulting geometry", async () => {
    const result = await evaluate("Width / 4", "Lower.input.distance + Lower.input.distance + 23", {
      prefix: "const Width: number = 20", producerOptions: ", enabled: false, visible: false"
    });
    expect(result.errors).toEqual([[], []]);
    expect(result.points).toMatchObject([{ kind: "point", x: 67, y: 0 }, { kind: "point", x: 67, y: 0 }]);
  });

  it("reads a later authored root input without requiring its geometry", async () => {
    const result = await evaluate("5", "Lower.input.distance + 28", { forward: true });
    expect(result.errors).toEqual([[], []]);
    expect(result.points).toMatchObject([{ kind: "point", x: 67, y: 0 }, { kind: "point", x: 67, y: 0 }]);
  });
});
