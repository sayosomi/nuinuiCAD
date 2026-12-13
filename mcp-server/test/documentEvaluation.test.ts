import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, inject, it, vi } from "vitest";
import type { EvaluationPayload } from "../../src/geometry/evaluationPayload";
import type { EvaluateDocumentInput } from "../../src/geometry/rustEvaluationInput";
import { loadFreshNuiDocumentSnapshot } from "../src/documentSnapshot";
import { evaluateNuiDocument } from "../src/documentEvaluation";
import { createRustStdioParityClient } from "../../test/evaluationParitySupport";

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) =>
    rm(directory, { recursive: true, force: true })
  ));
});

const writeFixture = async (source: string): Promise<string> => {
  const directory = await mkdtemp(path.join(tmpdir(), "nuinuicad-mcp-evaluate-"));
  temporaryDirectories.push(directory);
  const filePath = path.join(directory, "sample.nui");
  await writeFile(filePath, source, "utf8");
  return filePath;
};

const payloadFor = (
  input: EvaluateDocumentInput,
  overrides: Partial<EvaluationPayload> = {}
): EvaluationPayload => ({
  computedGeometry: input.elements.map((element, index) => ({
    kind: "point",
    elementId: element.id,
    name: element.name,
    x: index + 1,
    y: index + 2
  })),
  errors: [],
  warnings: [],
  evaluatedElementIds: input.elements.map((element) => element.id),
  evaluationLimitIndex: input.evaluationLimitIndex ?? input.elements.length,
  effectiveVisibleElementIds: input.elements.map((element) => element.id),
  effectiveEnabledElementIds: input.elements.map((element) => element.id),
  ...overrides
});

const twoPointSource = [
  "nui 1",
  "point A = coordinate(x: 1, y: 2)",
  "point B = offset(from: A, dx: 3, dy: 4)"
].join("\n");

describe("document_evaluate", () => {
  it("prepares the exact-current compiled document for Rust and stays compact by default", async () => {
    const filePath = await writeFixture("nui 1\npoint A = coordinate(x: 1, y: 2)");
    let captured: EvaluateDocumentInput | null = null;
    const result = await evaluateNuiDocument(filePath, {}, {
      transport: async (input) => {
        captured = input;
        return payloadFor(input);
      }
    });

    expect(result).toMatchObject({ status: "evaluated", rustEligible: true, compileStatus: "valid" });
    expect(captured?.elements).toHaveLength(1);
    expect(captured?.elements[0]).toMatchObject({ name: "A", type: "freePoint" });
    expect(result.evaluation?.errors).toEqual([]);
    expect(result.evaluation?.warnings).toEqual([]);
    expect(result.evaluation).not.toHaveProperty("computedGeometry");
    expect(result.evaluation).not.toHaveProperty("evaluatedElementIds");
  });

  it("reports Rust ineligibility without calling the transport", async () => {
    const filePath = await writeFixture("nui 1\npoint A = coordinate(x: 1, y: 2)");
    const transport = vi.fn(async (input: EvaluateDocumentInput) => payloadFor(input));
    const result = await evaluateNuiDocument(filePath, {}, {
      transport,
      prepareEvaluation: (elements) => ({ rustEligible: false, input: { elements } })
    });

    expect(result).toMatchObject({ status: "ineligible", rustEligible: false });
    expect(transport).not.toHaveBeenCalled();
  });

  it("distinguishes an unavailable process from a transport failure", async () => {
    const filePath = await writeFixture("nui 1\npoint A = coordinate(x: 1, y: 2)");
    const unavailableTransport = vi.fn(async (input: EvaluateDocumentInput) => payloadFor(input));
    const unavailable = await evaluateNuiDocument(filePath, {}, {
      transport: unavailableTransport,
      transportAvailable: () => false
    });
    expect(unavailable).toMatchObject({ status: "process-unavailable", rustEligible: true });
    expect(unavailableTransport).not.toHaveBeenCalled();

    const failed = await evaluateNuiDocument(filePath, {}, {
      transport: async () => { throw new Error("transport exploded"); }
    });
    expect(failed).toMatchObject({ status: "failed", rustEligible: true, message: "transport exploded" });
  });

  it("returns stale when source identity changes during asynchronous Rust work", async () => {
    const filePath = await writeFixture("nui 1\npoint A = coordinate(x: 1, y: 2)");
    const result = await evaluateNuiDocument(filePath, {}, {
      transport: async (input) => {
        await writeFile(filePath, "nui 1\npoint A = coordinate(x: 9, y: 9)", "utf8");
        return payloadFor(input);
      }
    });

    expect(result).toMatchObject({ status: "stale", rustEligible: true });
    expect(result.evaluation).toBeUndefined();
  });

  it("evaluates an exact file-backed Module endpoint with the production default in Rust", async () => {
    const source = [
      "nui 1",
      "module Panel(width: number) {",
      "  line Edge = segment(start: (0, 0), end: (width, 4))",
      "  export { Edge: Edge }",
      "}",
      "instance First = Panel(width: 3)",
      "instance Second = Panel(width: 12)",
      "point A = coordinate(x: First.Edge#length, y: First.Edge#end#y)",
      "point B = coordinate(x: Second.Edge#end#x, y: Second.Edge#length)"
    ].join("\r\n");
    const filePath = await writeFixture(source);
    const snapshot = await loadFreshNuiDocumentSnapshot(filePath, "document_evaluate");
    expect(snapshot.compileStatus).toBe("valid");
    const desiredIds = ["A", "B"].map(name => {
      const element = snapshot.currentCompiled.document!.elements.find(element => element.name === name);
      if (!element) throw new Error(`missing current authored geometry ${name}`);
      return element.id;
    });
    const prebuiltBinaryPath = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof prebuiltBinaryPath !== "string" || prebuiltBinaryPath.trim().length === 0) {
      throw new Error("rustStdioParityBinaryPath was not provided as a non-empty path");
    }
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath });
    try {
      const transport = vi.fn(rust.evaluateInput);
      const result = await evaluateNuiDocument(filePath, { requestedElementIds: desiredIds }, {
        transport
      });
      expect(result).toMatchObject({ status: "evaluated", compileStatus: "valid", rustEligible: true, sourceIdentity: snapshot.sourceIdentity });
      expect(result.evaluation?.errors).toEqual([]);
      const geometry = result.evaluation?.computedGeometry;
      expect(geometry).toHaveLength(2);
      expect(geometry?.[0]).toMatchObject({ kind: "point", elementId: desiredIds[0], x: 5, y: 4 });
      expect(geometry?.[1]).toMatchObject({ kind: "point", elementId: desiredIds[1], x: 12 });
      expect(geometry?.[1]?.kind === "point" && geometry[1].y).toBeCloseTo(Math.hypot(12, 4), 10);
      expect(transport).toHaveBeenCalledOnce();
      // The default file-backed route must refuse the old spelling before
      // handing anything to the evaluation transport.
      for (const old of ["First::Edge#length", "First.Edge.length"]) {
        const legacyPath = await writeFixture(source.replace("First.Edge#length", old));
        const refused = await evaluateNuiDocument(legacyPath, {}, { transport });
        expect(refused, old).toMatchObject({ compileStatus: "fatal" });
        expect(refused.evaluation, old).toBeUndefined();
      }
      expect(transport).toHaveBeenCalledOnce();
    } finally { rust.dispose(); }
  });

  it("rejects an authored result when same-length Source bytes change during evaluation", async () => {
    const source = "nui 1\nline Edge = segment(start: (0, 0), end: (10, 0))\nconst metric: number = Edge#length";
    const filePath = await writeFixture(source);
    const load = vi.fn(loadFreshNuiDocumentSnapshot);
    const transport = vi.fn(async (input: EvaluateDocumentInput) => {
      await writeFile(filePath, source.replace("(10, 0)", "(20, 0)"), "utf8");
      return payloadFor(input);
    });
    const result = await evaluateNuiDocument(filePath, { includeEvaluatedElementIds: true }, {
      loadSnapshot: load, transport, stagedRootScalarReferenceRoles: true
    });

    expect(result).toMatchObject({ status: "stale", compileStatus: "valid", rustEligible: true });
    expect(result.evaluation).toBeUndefined();
    expect(transport).toHaveBeenCalledOnce();
    expect(load.mock.calls.map(call => call.slice(1))).toEqual([["document_evaluate", true], ["document_evaluate", true]]);
  });

  it("filters requested geometry while preserving structured errors and warnings", async () => {
    const filePath = await writeFixture(twoPointSource);
    const snapshot = await loadFreshNuiDocumentSnapshot(filePath);
    const elements = snapshot.currentCompiled.document?.elements;
    if (!elements || elements.length !== 2) throw new Error("Expected two compiled fixture elements.");
    const [first, second] = elements;

    const result = await evaluateNuiDocument(filePath, {
      requestedElementIds: [second!.id],
      includeEvaluatedElementIds: true
    }, {
      transport: async (input) => payloadFor(input, {
        errors: [{
          elementId: first!.id,
          elementName: first!.name,
          missingDependencyId: second!.id,
          missingDependencyName: second!.name,
          message: "structured error"
        }],
        warnings: [{
          elementId: second!.id,
          elementName: second!.name,
          message: "structured warning"
        }]
      })
    });

    expect(result.status).toBe("evaluated");
    expect(result.evaluation?.computedGeometry).toEqual([
      expect.objectContaining({ elementId: second!.id, name: second!.name })
    ]);
    expect(result.evaluation?.errors).toEqual([
      expect.objectContaining({ elementId: first!.id, message: "structured error" })
    ]);
    expect(result.evaluation?.warnings).toEqual([
      expect.objectContaining({ elementId: second!.id, message: "structured warning" })
    ]);
    expect(result.evaluation?.evaluatedElementIds).toEqual([first!.id, second!.id]);
  });
});
