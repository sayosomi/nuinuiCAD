import { describe, expect, it } from "vitest";
import { importedPickFixture, importedPickUri as uri } from "./importedReferencePickFixture";
import { compileDslDocument, queryDslReferencePickTarget } from "@nuinuicad/nui-language";
import {
  analyzeMultiDocumentModuleSemantics,
  buildMultiDocumentImportGraph,
  documentIdFromHost,
  moduleDeclarationContributor,
  savedSourceFingerprintFromHost
} from "@nuinuicad/nui-language/workspace";
import { evaluateElements } from "../geometry/evaluate";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";
import { startVscodeReferencePickCanvasSession } from "./referencePickCanvasSession";
import { projectVscodeMultiDocumentCanvasRuntime } from "./multiDocumentRuntimeTransport";
import { projectReferencePickGraphSnapshot } from "./referencePickGraphSnapshot";
import { createModuleRuntimeContext } from "@nuinuicad/nui-language";
import { referencePickTargetProofFor } from "./referencePickProtocol";

describe("#1623 exact-base authority reproduction", () => {
  it.each(["A", "B", "C"] as const)("%s host versus standalone Webview", async relation => {
    const f = await importedPickFixture(relation);
    expect(f.compiled.diagnostics).toEqual([]);
    const result = startVscodeReferencePickCanvasSession({ ...f, compiled: f.standalone, authoritativeDocumentUri: uri, authoritativeDocumentVersion: 7, evaluationIsCurrent: relation !== "C" });
    expect(result.result.status).toBe(relation === "C" ? "stale" : "started");
    if (relation === "C") {
      expect(f.standalone.document).toBeNull();
      expect(f.standalone.statementMap).toBeNull();
      expect(f.standalone.diagnostics.map(d => d.code)).toContain("module-unresolved-callee");
      expect(projectVscodeMultiDocumentCanvasRuntime({ ...f, graphRevision: 41 })).not.toBeNull();
    }
  });
  it("preserves root A/B for an empty imported Module", async () => {
    const f = await importedPickFixture("F");
    expect(f.evaluation.errors).toEqual([]);
    expect(f.compiled.document!.elements.map(e => e.name)).toEqual(expect.arrayContaining(["A", "B"]));
    expect(projectVscodeMultiDocumentCanvasRuntime({ ...f, graphRevision: 41 })).not.toBeNull();
  });
});

describe("#1623 bounded graph Pick matrix", () => {
  for (const relation of ["A", "B", "C", "D", "E", "F"] as const) {
    for (const empty of relation === "B" || relation === "C" || relation === "E" ? [false, true] : [false]) {
      it(`${relation} ${empty ? "empty dependency" : "marker"}: target and Browse survive serialization`, async () => {
        const f = await importedPickFixture(relation, empty);
        const runtime = projectVscodeMultiDocumentCanvasRuntime({ ...f, graphRevision: 41 });
        if (relation === "C" || relation === "F") expect(runtime).not.toBeNull();
        else expect(runtime).toBeNull();
        const semantic = { sourceDocumentUri: uri, rootDocumentId: uri, documentVersion: 7, graphRevision: 41, sourceRevision: 12, sourceText: f.source.normalizedSource, compiled: f.compiled };
        for (const mode of ["target-bound", "browse"] as const) {
          const request = { ...f.request, mode, ...(mode === "browse" ? { targetProof: null, normalizedSourceOffset: f.source.normalizedSource.length } : {}) };
          for (let roundTrip = 0; roundTrip < 2; roundTrip++) {
            const snapshot = projectReferencePickGraphSnapshot({ request, semantic, evaluation: f.evaluation });
            expect(snapshot).not.toBeNull();
            const wire = JSON.parse(JSON.stringify(snapshot));
            expect(wire.result.status).toBe("started");
            expect(wire.result.sessionMode).toBe(mode);
            expect(wire.documentUri).toBe(uri);
            expect(wire.rootDocumentId).toBe(uri);
            expect(wire.session.candidates.flatMap((c: { options: {reference: {base: string}}[] }) => c.options.map(o => o.reference.base))).toContain("A");
            expect(f.evaluation.computedGeometry.size).toBeGreaterThanOrEqual(2);
            expect(wire).not.toHaveProperty("compiled");
            expect(wire).not.toHaveProperty("graph");
          }
        }
      });
    }
  }

  it("#1631 separates the NFC request URI from the NFD canonical graph root", async () => {
    const f = await importedPickFixture("C");
    const sourcePath = "/synthetic/型紙-ず/pick_ascii.nui";
    const sourceUri = `file://${sourcePath}`;
    const canonicalRoot = `file://${sourcePath.normalize("NFD")}`;
    const semantic = { rootDocumentId: canonicalRoot, sourceDocumentUri: sourceUri,
      documentVersion: 7, graphRevision: 41, sourceRevision: 12,
      sourceText: f.source.normalizedSource, compiled: f.compiled };
    const request = { ...f.request, documentUri: sourceUri };

    const snapshot = projectReferencePickGraphSnapshot({ request, semantic, evaluation: f.evaluation });
    expect(snapshot).not.toBeNull();
    expect(JSON.parse(JSON.stringify(snapshot))).toMatchObject({ documentUri: sourceUri, rootDocumentId: canonicalRoot });

    const asciiPath = "/synthetic/ascii-parent/pick_ascii.nui";
    const asciiUri = `file://${asciiPath}`;
    const ascii = projectReferencePickGraphSnapshot({ request: { ...request, documentUri: asciiUri },
      semantic: { ...semantic, rootDocumentId: asciiUri, sourceDocumentUri: asciiUri }, evaluation: f.evaluation });
    expect(ascii).toMatchObject({ documentUri: asciiUri, rootDocumentId: asciiUri });

    expect(projectReferencePickGraphSnapshot({ request: { ...request, documentUri: "file:///foreign/pick_ascii.nui" },
      semantic, evaluation: f.evaluation })).toBeNull();
  });

  it("#1628/#1631 projects Bezier start/end Pick from a synthetic 1,000-line imported Source", async () => {
    const sourcePath = "/synthetic/型紙-ず/pick_large_ascii.nui";
    const sourceUri = `file://${sourcePath}`;
    const canonicalRoot = `file://${sourcePath.normalize("NFD")}`;
    const sourceRevision = 12;
    const filler = Array.from({ length: 990 }, (_, index) => `// synthetic Source line ${index + 1}`).join("\n");
    const source = [
      "nui 1",
      'import "../modules/pick_module.nui" as probe',
      "point side = coordinate(x: 0, y: 0)",
      "point center = coordinate(x: 30, y: 0)",
      filler,
      "curve Curve = bezier(start: side, end: center)",
      "instance N = probe::Probe(x: 50)"
    ].join("\n");
    expect(source.split("\n")).toHaveLength(996);
    const moduleUri = "file:///synthetic/modules/pick_module.nui";
    const moduleSource = "nui 1\nexport module Probe(x: number) {\n  point marker = coordinate(x: x, y: 0)\n}\n";
    const rootDocumentId = documentIdFromHost(canonicalRoot);
    const graph = await buildMultiDocumentImportGraph({
      root: { kind: "root-current", documentId: rootDocumentId, normalizedSource: source, sourceRevision },
      loader: {
        async loadSavedDependency(_importerId, importPath) {
          return importPath === "../modules/pick_module.nui"
            ? { status: "loaded" as const, snapshot: {
                kind: "dependency-saved" as const,
                documentId: documentIdFromHost(moduleUri),
                savedSourceFingerprint: savedSourceFingerprintFromHost("sha256:synthetic-reference-pick-module"),
                normalizedSource: moduleSource
              } }
            : { status: "failed" as const, reason: "missing" as const };
        }
      },
      declarationContributors: [moduleDeclarationContributor]
    });
    expect(graph.valid).toBe(true);
    const context = createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph));
    const rootNode = graph.nodes.get(rootDocumentId)!;
    const compiled = compileDslDocument(source, {
      preparsed: rootNode.artifact.parsed,
      sourceRevision,
      assignedStatementIds: rootNode.artifact.statementIdByStatementIndex,
      moduleRuntimeContext: context
    });
    expect(compiled.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
    const evaluation = evaluateElements(compiled.document!.elements, buildEvaluationOptions({
      compiledDocument: { ...compiled, document: compiled.document!, statementMap: compiled.statementMap!, majorVersion: compiled.majorVersion! },
      evaluationLimitIndex: undefined
    }));
    const semantic = { sourceDocumentUri: sourceUri, rootDocumentId: canonicalRoot,
      documentVersion: 7, graphRevision: 41, sourceRevision, sourceText: source, compiled };

    for (const endpoint of ["side", "center"] as const) {
      const normalizedSourceOffset = source.indexOf(`Curve = bezier(`) + ("side" === endpoint ? "Curve = bezier(start: ".length : "Curve = bezier(start: side, end: ".length);
      const sourceSnapshot = { normalizedSource: source, sourceRevision };
      const target = queryDslReferencePickTarget({ source: sourceSnapshot, position: normalizedSourceOffset,
        semantic: { sourceRevision, sourceText: source, compiled } });
      expect(target).not.toBeNull();
      const request = { type: "referencePickStartRequest" as const, requestId: endpoint === "side" ? 1631 : 1632,
        documentUri: sourceUri, documentVersion: 7, normalizedSourceOffset,
        mode: "target-bound" as const, targetProof: referencePickTargetProofFor(source, target!) };
      const snapshot = projectReferencePickGraphSnapshot({ request, semantic, evaluation });
      expect(snapshot?.result.status).toBe("started");
      expect(snapshot?.result.candidateReferences.map(reference => reference.base)).toContain(endpoint);
    }

    const browseRequest = { type: "referencePickStartRequest" as const, requestId: 1633,
      documentUri: sourceUri, documentVersion: 7, normalizedSourceOffset: source.length,
      mode: "browse" as const, targetProof: null };
    const browse = projectReferencePickGraphSnapshot({ request: browseRequest, semantic, evaluation });
    expect(browse?.result.status).toBe("started");
    expect((browse?.result.browseReferences ?? []).map(reference => reference.base)).toEqual(expect.arrayContaining(["side", "center"]));
  });

  it("rejects wrong URI, version, target proof and Source revision", async () => {
    const f = await importedPickFixture("C");
    const semantic = { sourceDocumentUri: uri, rootDocumentId: uri, documentVersion: 7, graphRevision: 41, sourceRevision: 12, sourceText: f.source.normalizedSource, compiled: f.compiled };
    for (const request of [
      { ...f.request, documentUri: "file:///wrong.nui" },
      { ...f.request, documentVersion: 8 },
      { ...f.request, targetProof: { ...f.request.targetProof!, oldText: "Wrong" } },
      { ...f.request, targetProof: { ...f.request.targetProof!, range: { from: 0, to: 1 } } }
    ]) expect(projectReferencePickGraphSnapshot({ request, semantic, evaluation: f.evaluation })).toBeNull();
    expect(projectReferencePickGraphSnapshot({ request: f.request, semantic: { ...semantic, sourceRevision: 13 }, evaluation: f.evaluation })).toBeNull();
  });
});

it.each(["missing", "invalid"] as const)("#1623 %s imported dependency/instance fails closed", async variant => {
  const f = await importedPickFixture("C", false, { [variant]: true });
  expect(f.compiled.diagnostics.some(d => d.severity === "error") || !f.graph.valid).toBe(true);
  expect(projectVscodeMultiDocumentCanvasRuntime({ ...f, graphRevision: 41 })).toBeNull();
});

const rankPerformance = process.env.NUINUI_PICK_RANK_BENCH === "1";
const rankScenarios = rankPerformance ? [true, false] : [true];

it.each(rankScenarios)("#1839 ranks public Module points by instance Source scope (imported=%s)", async imported => {
  const { hitTestReferencePickPoints } = await import("../model/referencePickHitTest");
  const { rankReferencePickPointHits } = await import("./referencePickPointRanking");
  const { parseDslSnapshot } = await import("@nuinuicad/nui-language");
  const definition = `export module M() {
  export point Out = coordinate(x: 0, y: 0)
}`;
  const geometry = rankPerformance ? Array.from({ length: 1000 }, (_, i) =>
    `point Filler${i} = coordinate(x: ${i < 12 ? 0 : i + 100}, y: ${i < 12 ? 0 : 10})`
  ).join("\n") : "";
  const normalizedSource = `nui 1
${imported ? 'import "./definition.nui" as lib' : definition}
${geometry}
point RootPoint = coordinate(x: 0, y: 0)
group Other {
  instance Placed = ${imported ? "lib::" : ""}M()
}
group Local {
  point Near = coordinate(x: 0, y: 0)
  instance Placed = ${imported ? "lib::" : ""}M()
  point Probe = from(source: Near)
}`;
  const sourceRevision = 12;
  const source = { normalizedSource, sourceRevision };
  const root = { ...source, kind: "root-current" as const, documentId: documentIdFromHost(uri) };
  const graph = await buildMultiDocumentImportGraph({
    root,
    loader: { async loadSavedDependency() {
      return { status: "loaded", snapshot: {
        kind: "dependency-saved", documentId: documentIdFromHost("file:///workspace/patterns/definition.nui"),
        savedSourceFingerprint: savedSourceFingerprintFromHost("sha256:1839-public-rank"),
        normalizedSource: `nui 1\n${definition}\n`
      } };
    } },
    declarationContributors: [moduleDeclarationContributor]
  });
  expect(graph.valid).toBe(true);
  const artifact = graph.nodes.get(root.documentId)!.artifact;
  const compiled = compileDslDocument(normalizedSource, {
    preparsed: artifact.parsed, sourceRevision,
    assignedStatementIds: artifact.statementIdByStatementIndex,
    moduleRuntimeContext: createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph))
  });
  expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
  const evaluation = evaluateElements(compiled.document!.elements, buildEvaluationOptions({
    compiledDocument: { ...compiled, document: compiled.document!, statementMap: compiled.statementMap!, majorVersion: compiled.majorVersion! },
    evaluationLimitIndex: undefined
  }));
  expect(evaluation.errors).toEqual([]);
  const normalizedSourceOffset = normalizedSource.indexOf("source: Near") + "source: ".length;
  const target = queryDslReferencePickTarget({ source, position: normalizedSourceOffset, semantic: { sourceRevision, compiled } })!;
  const request = { type: "referencePickStartRequest" as const, requestId: 1839, documentUri: uri, documentVersion: 7, normalizedSourceOffset,
    targetProof: referencePickTargetProofFor(normalizedSource, target) };
  const graphSnapshot = projectReferencePickGraphSnapshot({ request, evaluation, semantic: {
    sourceDocumentUri: uri, rootDocumentId: uri, documentVersion: 7, graphRevision: 42,
    sourceRevision, sourceText: normalizedSource, compiled
  } });
  expect(graphSnapshot).not.toBeNull();
  const wire: NonNullable<typeof graphSnapshot> = JSON.parse(JSON.stringify(graphSnapshot));
  const preparsed = parseDslSnapshot(source);
  const local = compileDslDocument(normalizedSource, { preparsed, sourceRevision,
    assignedStatementIds: new Map(preparsed.statements.map((_, i) => [i, `rank-local:${i}`])) });
  if (imported) expect(local.document).toBeNull();
  expect(local.sourceLexicalNamespace?.scopeIndex.scopeOfStatement.get(target.sourceAnchor.statementIndex)).not.toBe(target.sourceAnchor.scopeId);
  const expected = ["Near", "Placed::Out", "RootPoint", "Other::Placed::Out"];
  const hits = hitTestReferencePickPoints({
    candidates: wire.session.candidates, screen: { x: 0, y: 0 }, worldToScreen: point => point
  }).filter(hit => expected.includes(hit.option.reference.base));
  expect(hits.map(hit => hit.option.reference.base)).not.toEqual(expected);
  const ranked = rankReferencePickPointHits(hits, { namespace: local.sourceLexicalNamespace!, statementIndex: target.sourceAnchor.statementIndex });
  expect(ranked.map(hit => hit.option.reference.base)).toEqual(expected);
  expect(ranked.every(item => hits.includes(item))).toBe(true);
  if (!rankPerformance) {
    const [{ renderHook, act }, { useVSCodeReferencePickSession }] = await Promise.all([
      import("@testing-library/react"), import("./useVSCodeReferencePickSession")
    ]);
    const context = { source, compiled: local, evaluation, evaluationIsCurrent: false,
      graph: { rootDocumentId: uri, graphRevision: 42, sourceRevision, ready: true } };
    const hook = renderHook(() => useVSCodeReferencePickSession({
      api: { postMessage: () => undefined },
      currentContextFor: () => context,
      currentReferencePickAuthorityFor: () => ({ documentVersion: 7, normalizedSource })
    }));
    try {
      act(() => window.dispatchEvent(new MessageEvent("message", { data: { ...request, graphSnapshot: wire } })));
      const active = hook.result.current.session;
      expect(active?.mode).toBe("target-bound");
      expect(active?.candidates).toBe(wire.session.candidates);
      const ordered = hook.result.current.rankPointHits(hits);
      expect(ordered.map(hit => hit.option.reference.base)).toEqual(expected);
      expect(ordered.every(hit => hits.includes(hit))).toBe(true);
      expect(hook.result.current.session?.candidates).toBe(wire.session.candidates);
      act(() => hook.result.current.cancel());
      expect(hook.result.current.rankPointHits(hits)).toBe(hits);
    } finally {
      hook.unmount();
    }
    return;
  }

  const [{ render, fireEvent }, { createElement }, { VSCodeReferencePickOverlay }, { LEGACY_CANVAS_THEME }] = await Promise.all([
    import("@testing-library/react"), import("react"), import("./VSCodeReferencePickOverlay"), import("../components/canvasTheme")
  ]);
  const viewport = document.createElement("div");
  viewport.tabIndex = 0;
  document.body.append(viewport);
  const noop = () => undefined;
  let rankCalls = 0;
  let rankedHits = 0;
  const overlay = render(createElement(VSCodeReferencePickOverlay, {
    canvasFocusRef: { current: viewport },
    viewportSize: { width: 640, height: 480 },
    canvasViewport: { panX: 0, panY: 0, zoom: 1 },
    canvasTheme: LEGACY_CANVAS_THEME,
    elements: compiled.document!.elements,
    evaluation,
    visibilityProfiles: [],
    activeVisibilityProfileId: null,
    session: { ...wire.session, request },
    onSelect: noop, onHover: noop, onConfirm: noop, onCancel: noop,
    rankPointHits: clickHits => {
      rankCalls++;
      rankedHits += clickHits.length;
      return rankReferencePickPointHits(clickHits, { namespace: local.sourceLexicalNamespace!, statementIndex: target.sourceAnchor.statementIndex });
    }
  }), { container: viewport });
  const startDurations: number[] = [];
  const clickDurations: number[] = [];
  try {
    expect(rankCalls).toBe(0);
    for (let trial = -5; trial < 21; trial++) {
      const start = performance.now();
      if (imported) projectReferencePickGraphSnapshot({ request, evaluation, semantic: {
        sourceDocumentUri: uri, rootDocumentId: uri, documentVersion: 7, graphRevision: 42,
        sourceRevision, sourceText: normalizedSource, compiled
      } });
      else startVscodeReferencePickCanvasSession({
        request, source, compiled, evaluation, evaluationIsCurrent: true,
        authoritativeDocumentUri: uri, authoritativeDocumentVersion: 7
      });
      if (trial >= 0) startDurations.push(performance.now() - start);
      const click = performance.now();
      fireEvent.pointerDown(viewport, { button: 0, clientX: 320, clientY: 240 });
      if (trial >= 0) clickDurations.push(performance.now() - click);
      expect(viewport.querySelector('[role="listbox"]')).toBeTruthy();
      fireEvent.keyDown(window, { key: "Escape" });
    }
    const summary = (values: number[]) => {
      const ordered = [...values].sort((a, b) => a - b);
      return { median: ordered[10], p25: ordered[5], p75: ordered[15] };
    };
    const isBase = process.env.NUINUI_PICK_RANK_BASE === "1";
    expect(rankCalls).toBe(isBase ? 0 : 26);
    if (!isBase) {
      expect(rankedHits / rankCalls).toBeLessThan(30);
      expect(wire.session.candidates.length).toBeGreaterThan(1000);
    }
    const result = JSON.stringify({
      imported, geometry: compiled.document!.elements.length,
      candidates: wire.session.candidates.length, trials: 21, warmup: 5,
      rankCalls, rankedHits, start: summary(startDurations), click: summary(clickDurations)
    });
    const evidencePath = process.env.NUINUI_PICK_RANK_EVIDENCE;
    if (evidencePath) {
      const { appendFileSync } = await import("node:fs");
      appendFileSync(evidencePath, result + "\n");
    } else {
      console.info("POINT_RANK_1839", result);
    }
  } finally {
    overlay.unmount();
    viewport.remove();
  }
}, 60_000);
