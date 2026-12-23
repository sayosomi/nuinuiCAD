import { describe, expect, it, vi } from "vitest";
import {
  authoredDrawableGroupMoveOfferAt,
  compileDslDocument,
  createModuleRuntimeContext,
  parseDslSnapshot,
  planMoveElementReferenceProof,
  queryMoveElementDestinations,
  queryMoveElementSource
} from "@nuinuicad/nui-language";
import {
  analyzeMultiDocumentModuleSemantics, buildMultiDocumentImportGraph, documentIdFromHost, moduleDeclarationContributor
} from "@nuinuicad/nui-language/workspace";
import { applyLineSplices, type LastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { evaluateElements } from "../geometry/evaluate";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";

const original = [
  "nui 1",
  "point Shoulder = coordinate(x: 40, y: 50)",
  "namespace Front {",
  "  point Origin = coordinate(x: 3, y: 4)",
  "  point Shoulder = offset(from: Origin, dx: 0, dy: 0) // keep body",
  "}",
  "namespace Back {",
  "  point Origin = coordinate(x: 103, y: 104)",
  "  point Check = offset(from: Shoulder, dx: 0, dy: 0)",
  "}",
  "line Use = segment(start: Front::Shoulder, end: Shoulder)",
  "const Measure: number = Front::Shoulder#x",
  ""
].join("\n");

const before = (normalizedSource: string) => {
  const source = { normalizedSource, sourceRevision: 31 };
  const preparsed = parseDslSnapshot(source, true);
  const compiled = compileDslDocument(normalizedSource, {
    preparsed, stagedRootScalarReferenceRoles: true, sourceRevision: source.sourceRevision,
    assignedStatementIds: new Map(preparsed.statements.map((_, index) => [index, `move-proof:${index}`]))
  });
  expect(compiled.diagnostics).toEqual([]);
  return { source, compiled };
};

describe("Source Move to Another Group proof", () => {
  it("#2638 is not root from or generated-part Move admission", () => {
    const text = [
      "nui 1",
      "point Base = coordinate(x: (10 - 3), y: 9)",
      "point RootCopy = from(source: Base)",
      "transformCopy Build(startPoint: Base, parts: [Output: Base])",
      "namespace Destination {", "  point Other = coordinate(x: 0, y: 0)", "}", ""
    ].join("\n");
    const { source, compiled } = before(text);
    const authoredRoot = text.indexOf("RootCopy");
    const generatedPart = text.indexOf("Output");
    expect(authoredDrawableGroupMoveOfferAt(source, compiled, authoredRoot)).toBe(false);
    expect(queryMoveElementSource(source, compiled, authoredRoot)).toBeNull();
    expect(authoredDrawableGroupMoveOfferAt(source, compiled, generatedPart)).toBeNull();
    expect(queryMoveElementSource(source, compiled, generatedPart)).toBeNull();
  });

  it("holds the moved declaration, both reference directions and previously shadow-free destination", () => {
    const { source, compiled } = before(original);
    const target = queryMoveElementSource(source, compiled, original.indexOf("Shoulder = offset") + 2)!;
    expect(target.statementId).toBe("move-proof:4");
    expect(queryMoveElementDestinations(compiled, target)).toEqual([
      { id: null, path: [] }, { id: "move-proof:6", path: ["Back"] }
    ]);

    const plan = planMoveElementReferenceProof(source, compiled, target, "move-proof:6")!;
    expect(plan).not.toBeNull();
    const expected = [
      "nui 1",
      "point Shoulder = coordinate(x: 40, y: 50)",
      "namespace Front {",
      "  point Origin = coordinate(x: 3, y: 4)",
      "}",
      "namespace Back {",
      "  point Origin = coordinate(x: 103, y: 104)",
      "  point Check = offset(from: ::Shoulder, dx: 0, dy: 0)",
      "  point Shoulder = offset(from: ::Front::Origin, dx: 0, dy: 0) // keep body",
      "}",
      "line Use = segment(start: ::Back::Shoulder, end: Shoulder)",
      "const Measure: number = ::Back::Shoulder#x",
      ""
    ].join("\n");
    expect(plan.candidateSource.normalizedSource).toBe(expected);
    expect(applyLineSplices(original.replaceAll("\n", "\r\n"), plan.splices)).toBe(expected.replaceAll("\n", "\r\n"));
    expect(plan.candidate.statementMap?.elementIdByStatementIndex.get(8)).toBe(target.elementId);
    for (const document of [compiled, plan.candidate]) {
      expect(document.document).not.toBeNull();
      const evaluated = evaluateElements(document.document!.elements, buildEvaluationOptions({ compiledDocument: document as LastGoodDslDocument, evaluationLimitIndex: undefined }));
      const map = document.statementMap;
      if (!map?.statementIndexByStatementId) throw new Error("expected exact statement provenance");
      const find = (index: number) => map.elementIdByStatementIndex.get(
        map.statementIndexByStatementId!.get(`move-proof:${index}`)!
      )!;
      expect(evaluated.computedGeometry.get(find(4))).toMatchObject({ kind: "point", x: 3, y: 4 });
      expect(evaluated.computedGeometry.get(find(8))).toMatchObject({ kind: "point", x: 40, y: 50 });
    }
  });

  it("moves a multiline nested declaration to root and keeps numeric input, template and anchor consumers", () => {
    const input = [
      "nui 1",
      "namespace A {",
      "  namespace Inner {",
      "    point Origin = coordinate(x: 3, y: 4)",
      "    point Tip = offset(",
      "      from: Origin, // authored origin",
      "      dx: 2,",
      "      dy: 3,",
      "    )",
      "  }",
      "}",
      "const X: number = A::Inner::Tip#x",
      "const DX: number = A::Inner::Tip#input#dx",
      'text Readout = label(text: "x=${A::Inner::Tip#x}", anchor: A::Inner::Tip)',
      ""
    ].join("\n");
    const { source, compiled } = before(input);
    const target = queryMoveElementSource(source, compiled, input.indexOf("point Tip") + 8)!;
    const rejection = vi.fn();
    const plan = planMoveElementReferenceProof(source, compiled, target, null, rejection);
    expect(rejection.mock.calls).toEqual([]);
    expect(plan?.candidateSource.normalizedSource).toBe([
      "nui 1",
      "namespace A {",
      "  namespace Inner {",
      "    point Origin = coordinate(x: 3, y: 4)",
      "  }",
      "}",
      "point Tip = offset(",
      "  from: ::A::Inner::Origin, // authored origin",
      "  dx: 2,",
      "  dy: 3,",
      ")",
      "const X: number = ::Tip#x",
      "const DX: number = ::Tip#input#dx",
      'text Readout = label(text: "x=${::Tip#x}", anchor: ::Tip)',
      ""
    ].join("\n"));
  });

  it("rewrites a line endpoint without removing the endpoint role", () => {
    const input = [
      "nui 1",
      "namespace A {",
      "  line L = segment(start: (3, 4), end: (7, 9))",
      "}",
      "namespace B {",
      "}",
      "point Read = offset(from: A::L#end, dx: 0, dy: 0)",
      ""
    ].join("\n");
    const { source, compiled } = before(input);
    const target = queryMoveElementSource(source, compiled, input.indexOf("line L") + 5)!;
    const plan = planMoveElementReferenceProof(source, compiled, target, "move-proof:4");
    expect(plan?.candidateSource.normalizedSource).toContain("point Read = offset(from: ::B::L#end, dx: 0, dy: 0)");
  });

  it("refuses a move that changes wildcard membership and a generated declaration", () => {
    const withSet = original + "group FrontGeometry = Front::*\n";
    const { source, compiled } = before(withSet);
    const target = queryMoveElementSource(source, compiled, withSet.indexOf("Shoulder = offset") + 1);
    expect(target).not.toBeNull();
    const reject = vi.fn();
    expect(planMoveElementReferenceProof(source, compiled, target!, "move-proof:6", reject)).toBeNull();
    expect(reject).toHaveBeenCalledWith("dependent-operation");

    const generated = ["nui 1", "for i in range(min: 1, max: 2, step: 1) {", "  point Generated = coordinate(x: 3, y: 4)", "}", ""].join("\n");
    const frame = before(generated);
    expect(queryMoveElementSource(frame.source, frame.compiled, generated.indexOf("Generated") + 1)).toBeNull();
  });

  it("refuses to change the drawing membership of a wildcard-based Style application", () => {
    const { source, compiled } = before([
      "nui 1", "style Ink {", "  color: #aa4455,", "}",
      "namespace A {", "  point Tip = coordinate(x: 3, y: 4)", "}", "namespace B {", "}",
      "group Shapes = A::*", "apply Shapes(style: Ink)", ""
    ].join("\n"));
    const target = queryMoveElementSource(source, compiled, source.normalizedSource.indexOf("point Tip") + 7);
    expect(target).not.toBeNull();
    const reject = vi.fn();
    const destination = queryMoveElementDestinations(compiled, target!).find(group => group.path.join(" ") === "B")!;
    expect(planMoveElementReferenceProof(source, compiled, target!, destination.id, reject)).toBeNull();
    expect(reject).toHaveBeenCalled();
  });

  it.each(["same", "fixed", "dynamic"] as const)(
    "#2834 checks reachable stroke suppliers when a Module point is lifted (%s)",
    async prior => {
      const normalizedSource = [
        "nui 1",
        "module M(color: string?, prior: string?) {",
        ...(prior === "same" ? [] : ["  style Prior {", `    color: ${prior === "fixed" ? "#aa4455" : "prior"},`, "  }"]),
        "  style Optional {", "    color: color,", "  }",
        "  namespace A {",
        `    point X[${prior === "same" ? "" : "Prior, "}Optional] = coordinate(x: 0, y: 0)`,
        "  }", "}",
        "style Outer {", "  color: #aa4455,", "}",
        "namespace Wrap {", '  instance I[Outer] = M(prior: "#aa4455")', "}", ""
      ].join("\n");
      const source = { normalizedSource, sourceRevision: 1 };
      const documentId = documentIdFromHost("file:///workspace/style-move.nui");
      const graph = await buildMultiDocumentImportGraph({
        root: { kind: "root-current", documentId, ...source },
        stagedAuthoredEndpoint: true,
        declarationContributors: [moduleDeclarationContributor],
        loader: { loadSavedDependency: async () => ({ status: "failed", reason: "missing" }) }
      });
      const artifact = graph.nodes.get(documentId)?.artifact;
      if (!artifact) throw new Error("Missing current graph artifact");
      const compiled = compileDslDocument(normalizedSource, {
        sourceRevision: source.sourceRevision, preparsed: artifact.parsed,
        assignedStatementIds: artifact.statementIdByStatementIndex, stagedRootScalarReferenceRoles: true,
        moduleRuntimeContext: createModuleRuntimeContext(graph,
          analyzeMultiDocumentModuleSemantics(graph, { stagedRootScalarReferenceRoles: true }))
      });
      expect(compiled.diagnostics).toEqual([]);
      const target = queryMoveElementSource(source, compiled, normalizedSource.indexOf("point X") + "point ".length);
      if (!target) throw new Error("Expected the Module point to be a valid Source target");
      const reject = vi.fn();
      const plan = planMoveElementReferenceProof(source, compiled, target, null, reject);
      expect(plan?.candidateSource.normalizedSource).toContain(prior === "same" ? "  point X[Optional]" : "  point X[Prior, Optional]");
      expect(reject).not.toHaveBeenCalled();
    }
  );

  it("preserves compiled Print and SVG Layer identities while remapping physical Source spans", () => {
    const { source, compiled } = before(original.replace("nui 1\n", "nui 1\nlayer Shared\n") + [
      "group FrontGeometry = [Front::Origin, Front::Shoulder]",
      "group BackGeometry = [Back::Origin, Back::Check]",
      "layout L {",
      "  place FrontGeometry(at: (0, 0))",
      "  place BackGeometry(at: (100, 0))",
      "}",
      "print P(layout: L, layers: [Shared], paper: a4, orientation: portrait, overlap: 0)",
      "svg S(layout: L, layers: [Shared], margin: 0)",
      ""
    ].join("\n"));
    const target = queryMoveElementSource(source, compiled, source.normalizedSource.indexOf("Shoulder = offset") + 1)!;
    const destination = queryMoveElementDestinations(compiled, target).find(group => group.path.join(" ") === "Back")!;
    const planned = planMoveElementReferenceProof(source, compiled, target, destination.id);
    expect(planned).not.toBeNull();
    for (const key of ["printOutputs", "svgOutputs"] as const) {
      const oldLayer = compiled.document?.[key][0]?.layers[0];
      const newLayer = planned?.candidate.document?.[key][0]?.layers[0];
      expect(newLayer?.identity).toBe(oldLayer?.identity);
      expect(newLayer?.name).toBe("Shared");
      expect(newLayer?.sourceSpan.start).toBeGreaterThan(oldLayer?.sourceSpan.start ?? 0);
      expect(planned?.candidateSource.normalizedSource.slice(newLayer?.sourceSpan.start, newLayer?.sourceSpan.end)).toBe("Shared");
    }
    expect(planned?.candidate.document?.layouts).toEqual(compiled.document?.layouts);
  });

  it("rejects an exact-scope collision and an out-of-date text snapshot", () => {
    const collision = original.replace("  point Check", "  point Shoulder = coordinate(x: 12, y: 13)\n  point Check");
    const { source, compiled } = before(collision);
    const target = queryMoveElementSource(source, compiled, collision.indexOf("Shoulder = offset") + 1)!;
    expect(target).not.toBeNull();
    expect(planMoveElementReferenceProof(source, compiled, target, "move-proof:6")).toBeNull();
    expect(queryMoveElementSource({ ...source, sourceRevision: 32 }, compiled, collision.indexOf("Shoulder = offset"))).toBeNull();
  });
});

it.each(["WrappedGeometry(at: (0, 0))", "Wrapped::A(origin: Wrapped::A.base, at: (0, 0))"])(
  "keeps the existing module execution guard for place %s", placement => {
    const { source, compiled } = before(original + [
      "module Part() {", "  point Base = coordinate(x: 2, y: 4)", "  export { base: Base }", "}",
      "namespace Wrapped {", "  instance A = Part()", "}", "group WrappedGeometry = Wrapped::*", "layout Sheet {", "  place " + placement, "}", ""
    ].join("\n"));
    const target = queryMoveElementSource(source, compiled, source.normalizedSource.indexOf("Shoulder = offset") + 1)!;
    const destination = queryMoveElementDestinations(compiled, target).find(group => group.path.join(" ") === "Back")!;
    const reject = vi.fn();
    expect(planMoveElementReferenceProof(source, compiled, target, destination.id, reject)).toBeNull();
    expect(reject).toHaveBeenCalledWith("dependent-operation");
  }
);
