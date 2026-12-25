import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  buildTypedDependencyGraph,
  compileDslDocument,
  parseDslSnapshot,
  type TypedDependencyGraph,
  type TypedDependencyGraphInput,
  typedDependencyEndpointId
} from "@nuinuicad/nui-language";
import { canonicalRegressionSource } from "../../test/canonicalRegressionSource";
import { moduleRuntimeAggregateSource } from "../dsl/__fixtures__/moduleRuntimeAggregate";

const SOURCE_REVISION_BASE = 31;

const fixtureSources = [
  ["S-P-0", "S-P", "test/fixtures/issue-1515/S-P-0.nui", SOURCE_REVISION_BASE],
  ["S-P-1", "S-P", "test/fixtures/issue-1515/S-P-1.nui", SOURCE_REVISION_BASE + 1],
  ["M-P-0", "M-P", "test/fixtures/issue-1515/M-P-0.nui", SOURCE_REVISION_BASE],
  ["M-P-1", "M-P", "test/fixtures/issue-1515/M-P-1.nui", SOURCE_REVISION_BASE + 1],
  ["L-P-0", "L-P", "test/fixtures/issue-1515/L-P-0.nui", SOURCE_REVISION_BASE],
  ["L-P-1", "L-P", "test/fixtures/issue-1515/L-P-1.nui", SOURCE_REVISION_BASE + 1]
] as const;

// Canonical source ranges change these digests. The ordered graph and plans
// were compared with the fixed Base after excluding only source spans.
const GRAPH_SHA256_BY_CASE: Readonly<Record<string, string>> = {
  "S-P-0": "501b9e004a3bc2c4a0e74a7909560ec1b89f479dc7311f8fdb0877deeb0432d2",
  "S-P-1": "501b9e004a3bc2c4a0e74a7909560ec1b89f479dc7311f8fdb0877deeb0432d2",
  "M-P-0": "35ed0dbe6f78ecc1eefb1a4f82fe613c2d2b00d1024a3d38c82e20d9e82ddf1a",
  "M-P-1": "35ed0dbe6f78ecc1eefb1a4f82fe613c2d2b00d1024a3d38c82e20d9e82ddf1a",
  "L-P-0": "b9c00f80c58570cd35dea3634d8fe4a5429d091edf95db2131ef3f86e3c64cf3",
  "L-P-1": "b9c00f80c58570cd35dea3634d8fe4a5429d091edf95db2131ef3f86e3c64cf3",
  aggregate: "094244513ff40fc213e7995dc93f0370a20134a8f3b07d154d1cc233648544a2",
  conditional: "aaadc7654b7f471b26850089515339a5eaa7bef6827e2cc89022fcef178847d0"
};

const PATH_CASE_SHA256 = "e5989af17cbf6e999e6cd7287b487d1285f6571e932e84a241fe2c3d1c78d871";

const authored1515Source = (source: string) => canonicalRegressionSource(source)
  .replace(/\b(Curve|Seam|ControlCurve|ControlSeam)\.length\b/g, "$1#length");

const conditionalModuleSource = () => {
  const source = authored1515Source(readFileSync("test/fixtures/issue-1515/S-P-0.nui", "utf8"));
  const close = source.indexOf("\n}");
  if (close < 0) throw new Error("expected Panel module body in S-P-0 fixture");
  return `${source.slice(0, close)}\n  const chooseCurve: boolean = true\n  const selectedLength: number = if (chooseCurve) { Curve#length } else { Seam#length }\n  reverse Edge()${source.slice(close)}`;
};

const compileStable = (identity: string, source: string, sourceRevision: number) => {
  const parsed = parseDslSnapshot({ normalizedSource: source, sourceRevision }, true);
  const assignedStatementIds = new Map(parsed.statements.map((_, index) => [
    index,
    `module-snapshot-index:${identity}:statement:${index}`
  ] as const));
  const compiled = compileDslDocument(source, {
    sourceRevision,
    assignedStatementIds,
    stagedRootScalarReferenceRoles: true,
    preparsed: parsed
  });
  const diagnostics = compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error");
  if (diagnostics.length) throw new Error(`${identity} did not compile: ${JSON.stringify(diagnostics)}`);
  if (!compiled.typedDependencyGraph) throw new Error(`${identity} did not produce a typed dependency graph`);
  if (!compiled.document || !compiled.statementMap) throw new Error(`${identity} did not produce graph inputs`);
  return compiled;
};

const graphEvidence = (graph: TypedDependencyGraph) => ({
  edges: graph.edges.map((edge) => ({
    kind: edge.kind,
    from: edge.from,
    to: edge.to,
    span: edge.span,
    reason: edge.reason ?? null,
    requiredness: edge.requiredness ?? null,
    activation: edge.activation ?? null
  })),
  evaluationOrder: [...graph.evaluationOrder],
  cycles: [...graph.cycles],
  transformationPlans: [...graph.transformationPlans],
  geometryValueExecutionPositionByOccurrence: [...graph.geometryValueExecutionPositionByOccurrence]
});

const graphDigest = (graph: TypedDependencyGraph) => createHash("sha256")
  .update(JSON.stringify(graphEvidence(graph)))
  .digest("hex");

const endpointKinds = (graph: TypedDependencyGraph) => new Set(
  graph.edges.flatMap((edge) => [edge.from.kind, edge.to.kind])
);

const graphFromCompiled = (
  compiled: ReturnType<typeof compileStable>,
  moduleMaterialization: NonNullable<ReturnType<typeof compileStable>["moduleMaterialization"]>
) => {
  const document = compiled.document!;
  const moduleExportedGeometryValueStatementIds = new Set(
    compiled.moduleSemanticAnalysis?.geometryValues
      .filter((value) => value.exported)
      .map((value) => value.statementId) ?? []
  );
  const input: TypedDependencyGraphInput = {
    elements: document.elements,
    drawingModifiers: document.modifiers,
    elementIdByStatementIndex: compiled.statementMap!.elementIdByStatementIndex,
    statementIdByStatementIndex: compiled.statementMap!.statementIdByStatementIndex,
    bindingAnalysis: compiled.bindingAnalysis,
    bindingVersions: compiled.bindingVersions,
    propertyBindings: compiled.propertyBindings,
    numericBindings: compiled.numericBindings,
    materializedNumericBindings: compiled.materializedNumericBindings,
    transformationNumericBindings: compiled.transformationNumericBindings,
    textTemplates: compiled.textTemplates,
    scalarProgram: compiled.scalarProgram,
    geometryCollectionNodesByValueId: compiled.moduleGeometryRuntime?.geometryCollectionNodesByValueId,
    geometryInputTargets: document.geometryInputTargetsByElementId,
    transformationRecipes: compiled.runtimeTransformationRecipes ?? compiled.transformationRecipes ?? document.transformationRecipes,
    geometryValueProgram: compiled.geometryValueProgram,
    moduleExportedGeometryValueStatementIds,
    moduleMaterialization,
    conditionalGroupConditions: compiled.conditionalGroupConditions
  };
  const graph = buildTypedDependencyGraph(input);
  if (!graph) throw new Error("direct graph construction returned no graph");
  return graph;
};

describe("Module snapshot dependency seed selection", () => {
  beforeAll(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-10-31T03:00:00.000Z"));
  });

  afterAll(() => vi.useRealTimers());

  it("matches frozen graphs for the legal Issue #1515 scale and source-revision fixtures", () => {
    const compiledByCase = new Map<string, ReturnType<typeof compileStable>>();
    for (const [name, identity, path, sourceRevision] of fixtureSources) {
      const source = authored1515Source(readFileSync(path, "utf8"));
      const compiled = compileStable(identity, source, sourceRevision);
      const digest = graphDigest(compiled.typedDependencyGraph!);
      expect(digest, name).toBe(GRAPH_SHA256_BY_CASE[name]);
      expect(compiled.statementMap!.sourceRevision, `${name} source revision`).toBe(sourceRevision);
      expect(compiled.moduleMaterialization?.instanceBaseGeometrySnapshots.length, `${name} sibling snapshots`).toBeGreaterThan(1);
      compiledByCase.set(name, compiled);
    }

    for (const prefix of ["S-P", "M-P", "L-P"]) {
      const before = compiledByCase.get(`${prefix}-0`)!;
      const after = compiledByCase.get(`${prefix}-1`)!;
      expect(readFileSync(`test/fixtures/issue-1515/${prefix}-0.nui`, "utf8")).not.toBe(
        readFileSync(`test/fixtures/issue-1515/${prefix}-1.nui`, "utf8")
      );
      expect(after.statementMap!.sourceRevision).toBeGreaterThan(before.statementMap!.sourceRevision);
      expect(graphDigest(after.typedDependencyGraph!)).toBe(GRAPH_SHA256_BY_CASE[`${prefix}-1`]);
    }

    const smallGraph = compiledByCase.get("S-P-0")!.typedDependencyGraph!;
    const kinds = endpointKinds(smallGraph);
    for (const kind of ["binding", "element", "geometry-stage", "module-occurrence"] as const) {
      expect(kinds.has(kind), `Issue #1515 fixture endpoint kind ${kind}`).toBe(true);
    }
    expect(smallGraph.edges.some((edge) =>
      [edge.from, edge.to].some((endpoint) => endpoint.kind === "binding" && endpoint.id.startsWith("module-binding:"))
    ), "canonical Module-local binding identity").toBe(true);
    expect(smallGraph.edges.some((edge) =>
      [edge.from, edge.to].some((endpoint) => endpoint.kind === "binding" && endpoint.id.startsWith("binding:"))
    ), "root binding dependency").toBe(true);
  });

  it("matches the nested aggregate graph and covers geometry-value endpoints", () => {
    const compiled = compileStable("aggregate", moduleRuntimeAggregateSource, SOURCE_REVISION_BASE);
    const graph = compiled.typedDependencyGraph!;
    expect(graphDigest(graph)).toBe(GRAPH_SHA256_BY_CASE.aggregate);
    expect(endpointKinds(graph).has("geometry-value")).toBe(true);
    expect(graph.edges.some((edge) =>
      edge.from.kind === "element" && edge.from.name === "PreviewPoint" &&
      edge.to.kind === "geometry-stage" && edge.to.name === "RootA.final"
    ), "Module dependency on external/root geometry").toBe(true);
    const snapshots = compiled.moduleMaterialization?.instanceBaseGeometrySnapshots ?? [];
    expect(snapshots.length).toBeGreaterThan(1);
    const snapshotPaths = snapshots.map((snapshot) => ({
      instanceId: snapshot.instanceId,
      path: snapshot.instancePath ?? []
    }));
    const instancesByParentPath = new Map<string, Set<string>>();
    for (const snapshot of snapshotPaths) {
      if (snapshot.path.length === 0) continue;
      const parentPath = JSON.stringify(snapshot.path.slice(0, -1));
      const siblings = instancesByParentPath.get(parentPath) ?? new Set<string>();
      siblings.add(snapshot.instanceId);
      instancesByParentPath.set(parentPath, siblings);
    }
    expect([...instancesByParentPath.values()].some((siblings) => siblings.size > 1), "sibling Module instances").toBe(true);
    expect(snapshotPaths.some(({ path }) => path.length > 1), "nested Module instance").toBe(true);
  });

  it("#2941 distinguishes full-instance completion from resolved member reads", () => {
    const compiled = compileStable("member-demand", [
      "nui 1",
      "module Producer(used: number, unused: number) {",
      "  point Tip = coordinate(x: used, y: 0)",
      "  point Other = coordinate(x: unused, y: 1)",
      "  const PublicEdge: line = segment(start: Tip, end: (10, 5))",
      "  const Amount: number = used + 2",
      "  export { Tip, Other, PublicEdge, Amount }",
      "}",
      "instance A = Producer(used: 2, unused: 9)",
      "instance B = Producer(used: 3, unused: 8)",
      "point ARead = offset(from: A.Tip, dx: 1, dy: 0)",
      "point BRead = offset(from: B.PublicEdge#end, dx: 1, dy: 0)",
      "point ScalarRead = coordinate(x: B.Amount, y: 0)",
      "const choose: boolean = A.Amount > 3",
      "const selected: number = if (choose) { A.Amount } else { B.Amount }",
      "point ConditionalRead = coordinate(x: selected, y: 0)"
    ].join("\n"), SOURCE_REVISION_BASE);
    const graph = compiled.typedDependencyGraph!;
    const elements = compiled.document!.elements;
    const byName = (name: string) => elements.find(element => element.name === name)!.id;
    const a = byName("A"), b = byName("B");
    const snapshots = compiled.moduleMaterialization!.instanceBaseGeometrySnapshots;
    const members = (id: string) => snapshots.find(snapshot => snapshot.instanceId === id)!.descendantIds;
    const member = (id: string, name: string) =>
      elements.find(element => members(id).includes(element.id) && element.name === name)!.id;
    const dataFor = (name: string) => graph.directByEndpointId.get(`element:${byName(name)}`)!
      .filter(edge => !edge.moduleCompletion);
    const completionFor = (name: string) => graph.directByEndpointId.get(`element:${byName(name)}`)!
      .filter(edge => edge.moduleCompletion === "snapshot-reader").map(edge => edge.to.id);
    expect(completionFor("ARead")).toEqual([`module-occurrence:${a}`]);
    expect(completionFor("BRead")).toEqual([`module-occurrence:${b}`]);
    expect(completionFor("ScalarRead")).toEqual([`module-occurrence:${b}`]);
    // The two identical source member names are distinct runtime identities.
    expect(dataFor("ARead")).toEqual(expect.arrayContaining([expect.objectContaining({
      to: expect.objectContaining({kind: "geometry-stage", ownerId: member(a,"Tip"), stagePath: ["final"]})
    })]));
    expect(dataFor("ARead").some(edge => edge.to.kind === "geometry-stage" &&
      [member(a,"Other"), member(b,"Tip"), member(b,"Other")].includes(edge.to.ownerId))).toBe(false);
    const aExport = graph.directByEndpointId.get(`element:${a}`)!.find(edge => edge.moduleCompletion === "eager-export")!;
    const bExport = graph.directByEndpointId.get(`element:${b}`)!.find(edge => edge.moduleCompletion === "eager-export")!;
    expect(aExport.to.kind).toBe("geometry-value");
    expect(bExport.to.kind).toBe("geometry-value");
    // The current native evaluation input is deliberately unchanged.
    // Compiler consumers may read provenance without changing existing graph JSON.
    expect(JSON.parse(JSON.stringify(aExport))).not.toHaveProperty("moduleCompletion");
    expect(aExport.moduleCompletion).toBe("eager-export");
    expect(typedDependencyEndpointId(aExport.to)).not.toBe(typedDependencyEndpointId(bExport.to));
    expect(dataFor("BRead").map(edge => typedDependencyEndpointId(edge.to))).toContain(typedDependencyEndpointId(bExport.to));
    expect(dataFor("BRead").map(edge => typedDependencyEndpointId(edge.to))).not.toContain(typedDependencyEndpointId(aExport.to));
    expect(dataFor("ScalarRead")).toEqual(expect.arrayContaining([expect.objectContaining({
      to: expect.objectContaining({kind: "binding", name: "B::Amount"})
    })]));
    for (const id of [a,b]) {
      const completion = graph.directByEndpointId.get(`module-occurrence:module-occurrence:${id}`)!;
      expect(completion.every(edge => edge.moduleCompletion === "snapshot-member")).toBe(true);
      expect(completion.filter(edge => edge.to.kind === "element").map(edge => edge.to.id))
        .toEqual(expect.arrayContaining([member(id,"Tip"), member(id,"Other")]));
      expect(completion.some(edge => edge.to.kind === "geometry-value")).toBe(true);
    }
    // Dynamic control remains part of the same compiler edge. A completion
    // prerequisite may be branch-specific; the real scalar read is retained.
    const conditional = graph.directByEndpointId.get(`element:${byName("ConditionalRead")}`)!
      .filter(edge => edge.moduleCompletion === "snapshot-reader");
    expect(conditional.some(edge => edge.to.id === `module-occurrence:${b}` &&
      edge.requiredness === "conditional" && edge.activation?.guards.some(guard => guard.branch === "else"))).toBe(true);
    // Ordinary instance evaluation still includes both sets of members.
    expect(graph.evaluationOrder).toEqual(expect.arrayContaining([
      member(a,"Tip"), member(a,"Other"), member(b,"Tip"), member(b,"Other")
    ]));
    expect(graph.cycles).toEqual([]);
  });

  it("#2941 preserves exact nested and instance-view member demand", () => {
    const compiled = compileStable("view-demand", [
      "nui 1",
      "module Producer(x: number) {",
      "  point Tip = coordinate(x: x, y: 0)",
      "  point Unused = coordinate(x: x, y: 99)",
      "  export { Tip, Unused }",
      "}",
      "module Wrapper(x: number) {",
      "  instance Nested = Producer(x: x)",
      "  point NestedRead = offset(from: Nested.Tip, dx: 1, dy: 0)",
      "  export { NestedRead }",
      "}",
      "module Consumer(shape: instance Producer) {",
      "  point ThroughView = offset(from: shape.Tip, dx: 2, dy: 0)",
      "}",
      "instance A = Producer(x: 2)",
      "instance B = Producer(x: 9)",
      "instance View = Consumer(shape: A)",
      "instance W = Wrapper(x: 3)",
      "point ReadWrapper = offset(from: W.NestedRead, dx: 3, dy: 0)"
    ].join("\n"), SOURCE_REVISION_BASE);
    const graph = compiled.typedDependencyGraph!;
    const elements = compiled.document!.elements;
    const byName = (name: string) => elements.find(element => element.name === name)!.id;
    const snapshots = compiled.moduleMaterialization!.instanceBaseGeometrySnapshots;
    const a = byName("A"), b = byName("B"), nested = byName("Nested"), wrapper = byName("W");
    const member = (id: string, name: string) => elements.find(element => element.name === name &&
      snapshots.find(snapshot => snapshot.instanceId === id)!.descendantIds.includes(element.id))!.id;
    const inspectReader = (name: string, owner: string, expectedTarget: string, unrelatedTarget: string) => {
      const readEdges = graph.directByEndpointId.get(`element:${byName(name)}`)!;
      expect(readEdges.some(edge => edge.moduleCompletion === "snapshot-reader" &&
        edge.to.id === `module-occurrence:${owner}`)).toBe(true);
      expect(readEdges.some(edge => !edge.moduleCompletion && edge.to.kind === "geometry-stage" &&
        edge.to.ownerId === expectedTarget)).toBe(true);
      expect(readEdges.some(edge => !edge.moduleCompletion && edge.to.kind === "geometry-stage" &&
        edge.to.ownerId === unrelatedTarget)).toBe(false);
    };
    inspectReader("ThroughView", a, member(a,"Tip"), member(b,"Tip"));
    inspectReader("NestedRead", nested, member(nested,"Tip"), member(nested,"Unused"));
    inspectReader("ReadWrapper", wrapper, member(wrapper,"NestedRead"), member(nested,"Unused"));
  });

  it("matches the conditional dependency graph including ordered activation guards", () => {
    const compiled = compileStable("conditional", conditionalModuleSource(), SOURCE_REVISION_BASE);
    const graph = compiled.typedDependencyGraph!;
    expect(graphDigest(graph)).toBe(GRAPH_SHA256_BY_CASE.conditional);
    expect(endpointKinds(graph).has("transformation-recipe")).toBe(true);
    const conditionalEdges = graph.edges.filter((edge) => edge.requiredness === "conditional");
    expect(conditionalEdges.length).toBeGreaterThan(0);
    expect(conditionalEdges.every((edge) => (edge.activation?.guards.length ?? 0) > 0)).toBe(true);
  });

  it("matches frozen graphs for empty and otherwise unclassifiable instance paths", () => {
    const source = authored1515Source(readFileSync("test/fixtures/issue-1515/S-P-0.nui", "utf8"));
    const compiled = compileStable("path-cases", source, SOURCE_REVISION_BASE);
    const materialization = compiled.moduleMaterialization;
    if (!materialization) throw new Error("S-P fixture did not materialize Module snapshots");

    const emptyPathMaterialization = {
      ...materialization,
      instanceBaseGeometrySnapshots: materialization.instanceBaseGeometrySnapshots.map((snapshot, index) =>
        index === 0 ? { ...snapshot, instancePath: [] } : snapshot
      )
    };
    const emptyPathGraph = graphFromCompiled(compiled, emptyPathMaterialization);
    expect(graphDigest(emptyPathGraph), "empty instance path").toBe(PATH_CASE_SHA256);

    const firstSnapshot = materialization.instanceBaseGeometrySnapshots[0];
    const pathOwnedDescendant = materialization.executionStatements.find((entry) =>
      firstSnapshot?.descendantIds.includes(entry.runtimeElementId) &&
      entry.runtimeIdentity?.kind === "moduleBody" &&
      entry.type !== "moduleInstance"
    );
    expect(pathOwnedDescendant, "fixture descendant with a resolved Module instance path").toBeDefined();
    expect(firstSnapshot?.descendantIds).toContain(pathOwnedDescendant?.runtimeElementId);
    const unclassifiableMaterialization = {
      ...materialization,
      executionStatements: materialization.executionStatements.filter((entry) => entry !== pathOwnedDescendant)
    };
    const unclassifiableGraph = graphFromCompiled(compiled, unclassifiableMaterialization);
    expect(graphDigest(unclassifiableGraph), "descendant endpoint without an instance-path entry").toBe(PATH_CASE_SHA256);
  });
});
