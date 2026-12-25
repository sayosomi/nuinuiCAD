import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  buildTypedDependencyGraph,
  compileDslDocument,
  parseDslSnapshot,
  type TypedDependencyGraph,
  type TypedDependencyGraphInput,
  typedDependencyEndpointId,
  typedDependencyControllerCandidates,
  projectModuleDemand,
  stylePropertyDependencyId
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
    const sparse = new Set([a,b]);
    const project = (names: string[], branches = new Map<string,string>()) => {
      const result = projectModuleDemand(graph,snapshots,sparse,names.map(name=>`element:${byName(name)}`),branches);
      if(result.status!=="projected")throw Error(JSON.stringify(result));
      return result;
    };
    const combined = project(["ARead","BRead","ScalarRead"]);
    for (const [id,name] of [[a,"Tip"],[b,"Tip"]] as const)
      expect(combined.endpointIds.has(`element:${member(id,name)}`)).toBe(true);
    for (const id of [a,b]) expect(combined.endpointIds.has(`element:${member(id,"Other")}`)).toBe(false);
    expect(combined.completionWaits.map(edge=>edge.to.id)).toEqual(expect.arrayContaining([
      `module-occurrence:${a}`,`module-occurrence:${b}`
    ]));
    const ordinary = projectModuleDemand(graph,snapshots,new Set([b]),[`element:${byName("ARead")}`]);
    expect(ordinary.status==="projected"&&ordinary.endpointIds.has(`element:${member(a,"Other")}`)).toBe(true);
    const waiting = project(["ConditionalRead"]);
    expect(waiting.pendingControllerIds.size).toBe(1);
    const controller = [...waiting.pendingControllerIds][0]!;
    const bAmount = dataFor("ScalarRead").find(edge=>edge.to.kind==="binding"&&edge.to.name==="B::Amount")!.to;
    expect(waiting.endpointIds.has(typedDependencyEndpointId(bAmount))).toBe(false);
    expect(project(["ConditionalRead"],new Map([[controller,"then"]])).endpointIds.has(typedDependencyEndpointId(bAmount))).toBe(false);
    expect(project(["ConditionalRead"],new Map([[controller,"else"]])).endpointIds.has(typedDependencyEndpointId(bAmount))).toBe(true);
    expect(projectModuleDemand(graph,snapshots,new Set(["not-a-runtime-instance"]),[`element:${byName("ARead")}`]))
      .toEqual({status:"unproved-scope"});
    expect(projectModuleDemand(graph,snapshots,sparse,["element:forged"]))
      .toEqual({status:"unproved-seed",endpointId:"element:forged"});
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
    // A normal parent is still evaluated normally, but its completion wait
    // must not turn the nested calculation-only child back into an eager call.
    const demand=projectModuleDemand(graph,snapshots,new Set([nested]),[`element:${byName("ReadWrapper")}`]);
    if(demand.status!=="projected")throw Error(JSON.stringify(demand));
    expect(demand.endpointIds.has(`element:${member(wrapper,"NestedRead")}`)).toBe(true);
    expect(demand.endpointIds.has(`element:${member(nested,"Tip")}`)).toBe(true);
    expect(demand.endpointIds.has(`element:${member(nested,"Unused")}`)).toBe(false);
  });

  it("#2941 records the lowered parameter and local binding owners per runtime call", () => {
    const compiled = compileStable("scalar-owners", [
      "nui 1",
      "const width: number = 4",
      "module Inner(used: number, unused: number = 99) {",
      "  const Local: number = used + 1",
      "  point Tip = coordinate(x: Local, y: 0)",
      "  point Unused = coordinate(x: unused, y: 0)",
      "  export { Local, Tip }",
      "}",
      "module Outer(value: number) {",
      "  instance Child = Inner(used: value)",
      "  const Result: number = Child.Local",
      "  export { Result }",
      "}",
      "instance A = Outer(value: width)",
      "instance B = Outer(value: 7)",
      "point Read = coordinate(x: A.Result, y: 0)"
    ].join("\n"), SOURCE_REVISION_BASE);
    const graph = compiled.typedDependencyGraph!;
    const ownerByBinding = graph.moduleBindingOwnerById!;
    const elements = compiled.document!.elements;
    const byName = (name: string) => elements.find(element => element.name === name)!.id;
    const snapshots = compiled.moduleMaterialization!.instanceBaseGeometrySnapshots;
    const a = byName("A"), b = byName("B");
    const childOf = (owner: string) => {
      const path = snapshots.find(snapshot => snapshot.instanceId === owner)!.instancePath!;
      return snapshots.find(snapshot => snapshot.instancePath?.length === path.length + 1 &&
        path.every((part,index) => snapshot.instancePath![index] === part))!.instanceId;
    };
    const aChild = childOf(a), bChild = childOf(b);
    expect(aChild).not.toBe(bChild);
    const catalog = compiled.bindingAnalysis!.catalog.bindings;
    const binding = (owner: string, name: string) => catalog.find(entry =>
      ownerByBinding.get(entry.id) === owner && (entry.name === name || entry.name.endsWith(`::${name}`)))!;
    const rootWidth = catalog.find(entry => entry.name === "width")!;
    expect(ownerByBinding.has(rootWidth.id)).toBe(false);
    expect(binding(a,"value")).toBeDefined();
    expect(binding(b,"value")).toBeDefined();
    expect(binding(aChild,"used")).toBeDefined();
    expect(binding(aChild,"unused")).toBeDefined();
    expect(binding(bChild,"unused")).toBeDefined();
    expect(binding(aChild,"Local").id).not.toBe(binding(bChild,"Local").id);
    // The forwarded value really depends on the outer parameter; ownership
    // of that caller binding is not transferred to the nested call.
    const aUsed = binding(aChild,"used");
    expect(graph.directByEndpointId.get(`binding:${aUsed.id}`)!.some(edge =>
      edge.to.kind === "binding" && edge.to.id === binding(a,"value").id)).toBe(true);
    expect(ownerByBinding.get(binding(a,"value").id)).toBe(a);
    const demand = projectModuleDemand(graph,snapshots,new Set([a]),[`element:${byName("Read")}`]);
    if(demand.status!=="projected")throw Error(JSON.stringify(demand));
    expect(demand.sparseInstanceIds).toEqual(new Set([a,aChild]));
    for(const needed of [rootWidth,binding(a,"value"),aUsed,binding(aChild,"Local"),binding(a,"Result")])
      expect(demand.endpointIds.has(`binding:${needed.id}`),needed.name).toBe(true);
    for(const unused of [binding(aChild,"unused"),binding(bChild,"Local"),binding(bChild,"unused")])
      expect(demand.endpointIds.has(`binding:${unused.id}`),unused.name).toBe(false);
  });

  it("#2941 a style-property request preserves the selected public geometry and no unrelated member", () => {
    const compiled=compileStable("style-demand",[
      "nui 1",
      "module Producer(ink: string, span: number) {",
      "  style Guide {", "    color: ink,", "  }",
      "  point Tip = coordinate(x: span, y: 0)",
      "  line Edge[Guide] = segment(start: Tip, end: (10, 0))",
      "  point Other = coordinate(x: span, y: 4)",
      "  export { Public: Edge }",
      "}",
      'instance A = Producer(ink: "#112233", span: 9)',
      "style Read {", "  color: A.Public#style#color,", "}",
      "line Reader[Read] = segment(start: (0, 0), end: (4, 0))"
    ].join("\n"),SOURCE_REVISION_BASE);
    const id=(name:string)=>compiled.document!.elements.find(element=>element.name===name)!.id;
    const graph=compiled.typedDependencyGraph!;
    const demand=projectModuleDemand(graph,compiled.moduleMaterialization!.instanceBaseGeometrySnapshots,
      new Set([id("A")]),[`style-property:${stylePropertyDependencyId(id("Reader"),"color")}`]);
    if(demand.status!=="projected")throw Error(JSON.stringify(demand));
    // Existing property semantics require the selected public geometry to be
    // valid. The style read should not demand the unrelated sibling geometry.
    expect(demand.endpointIds.has(`element:${id("Edge")}`)).toBe(true);
    expect(demand.endpointIds.has(`element:${id("Tip")}`)).toBe(true);
    expect(demand.endpointIds.has(`element:${id("Other")}`)).toBe(false);
  });

  it("#2941 geometry-value branch selection does not demand dormant constructor arguments", () => {
    const compiled=compileStable("geometry-branch-demand",[
      "nui 1",
      "point Control = coordinate(x: 1, y: 0)",
      "const choose: boolean = Control#x > 0",
      "module Producer(flag: boolean, first: number, second: number) {",
      "  const Selected: line = if (flag) { segment(start: (0, 0), end: (first, 0)) } else { segment(start: (0, 0), end: (second, 0)) }",
      "  export { Selected }",
      "}",
      "instance A = Producer(flag: choose, first: 5, second: 1 / 0)",
      "point Read = offset(from: A.Selected#end, dx: 1, dy: 0)"
    ].join("\n"),SOURCE_REVISION_BASE);
    const id=(name:string)=>compiled.document!.elements.find(element=>element.name===name)!.id;
    const graph=compiled.typedDependencyGraph!;
    const snapshots=compiled.moduleMaterialization!.instanceBaseGeometrySnapshots;
    const seed=[`element:${id("Read")}`];
    const sparse=new Set([id("A")]);
    const aBinding=(name:string)=>compiled.bindingAnalysis!.catalog.bindings.find(binding=>
      graph.moduleBindingOwnerById?.get(binding.id)===id("A")&&binding.name===name)!.id;
    const first=`binding:${aBinding("first")}`,second=`binding:${aBinding("second")}`;
    const unresolved=projectModuleDemand(graph,snapshots,sparse,seed);
    if(unresolved.status!=="projected")throw Error(JSON.stringify(unresolved));
    expect(unresolved.endpointIds.has(`element:${id("Control")}`)).toBe(true);
    expect(unresolved.endpointIds.has(first)).toBe(false);
    expect(unresolved.endpointIds.has(second)).toBe(false);
    expect(unresolved.pendingControllerIds.size).toBe(1);
    const controller=[...unresolved.pendingControllerIds][0]!;
    for(const [branch,needed,unused] of [["then",first,second],["else",second,first]] as const){
      const demand=projectModuleDemand(graph,snapshots,sparse,seed,new Map([[controller,branch]]));
      if(demand.status!=="projected")throw Error(JSON.stringify(demand));
      expect(demand.endpointIds.has(needed)).toBe(true);
      expect(demand.endpointIds.has(unused)).toBe(false);
    }
  });

  it("#2941 selects only the exact runtime indexed collection member, including a separate direct read",()=>{
    const source=(independent:boolean)=>[
      "nui 1",
      "point Ctrl=coordinate(x:1,y:0)",
      "const Choose:boolean=Ctrl#x>0",
      "module M(flag:boolean, good:number, bad:number){",
      "  line A=segment(start:(0,0),end:(good,0))",
      "  line B=segment(start:(0,0),end:(bad,0))",
      "  const Selected:path[]=[A,B]",
      "  const idx:number=if(flag){0}else{1}",
      `  const Len:number=Selected[idx]#length${independent?"+B#length":""}`,
      "  export { Len }",
      "}",
      "instance I=M(flag:Choose,good:3,bad:1/0)",
      "point Read=coordinate(x:I.Len,y:0)"
    ].join("\n");
    for(const independent of [false,true]){
      const compiled=compileStable("indexed-demand-"+independent,source(independent),SOURCE_REVISION_BASE);
      const graph=compiled.typedDependencyGraph!;
      const id=(name:string)=>compiled.document!.elements.find(e=>e.name===name)!.id;
      const snapshots=compiled.moduleMaterialization!.instanceBaseGeometrySnapshots;
      const sparse=new Set([id("I")]),seeds=[`element:${id("Read")}`];
      const unresolved=projectModuleDemand(graph,snapshots,sparse,seeds);
      if(unresolved.status!=="projected")throw Error(JSON.stringify(unresolved));
      expect(unresolved.pendingIndices.size).toBe(1);
      expect(unresolved.endpointIds.has(`element:${id("A")}`)).toBe(false);
      expect(unresolved.endpointIds.has(`element:${id("B")}`)).toBe(independent);
      const selector=[...unresolved.pendingIndices.values()][0]!;
      expect(selector.expression.kind).toBe("reference");
      for(const n of [0,1]){
        const selected=projectModuleDemand(graph,snapshots,sparse,seeds,new Map(),new Map([[selector.id,n]]));
        if(selected.status!=="projected")throw Error(JSON.stringify(selected));
        expect(selected.pendingIndices.size).toBe(0);
        expect(selected.endpointIds.has(`element:${id("A")}`)).toBe(n===0);
        expect(selected.endpointIds.has(`element:${id("B")}`)).toBe(n===1||independent);
      }
      expect(projectModuleDemand(graph,snapshots,sparse,seeds,new Map(),new Map([[selector.id,-1]])).status).toBe("unproved-index");
      expect(projectModuleDemand(graph,snapshots,sparse,seeds,new Map(),new Map([["forged",0]])).status).toBe("unproved-index");
      expect(JSON.stringify(graph.edges)).not.toContain("demandIndexAlternatives");
    }
  });

  it("#2941 uses the same indexed demand for drawable and immutable input constructors",()=>{
    for(const [declarations,alias] of [
      ["line","line Alias"],
      ["line","const Alias:path"],
      ["const","const Alias:path"]
    ] as const) {
      const compiled=compileStable("indexed-construct-"+declarations+alias,[
        "nui 1",
        "point Ctrl=coordinate(x:1,y:0)",
        "const Choose:boolean=Ctrl#x>0",
        "module M(flag:boolean, good:number, bad:number){",
        `  ${declarations==="const"?"const A:line":"line A"}=segment(start:(0,0),end:(good,0))`,
        `  ${declarations==="const"?"const B:line":"line B"}=segment(start:(0,0),end:(bad,0))`,
        "  const Selected:path[]=[A,B]",
        "  const idx:number=if(flag){0}else{1}",
        `  ${alias}=from(source:Selected[idx])`,
        "  const Len:number=Alias#length",
        "  export { Len }",
        "}",
        "instance I=M(flag:Choose,good:3,bad:1/0)",
        "point Read=coordinate(x:I.Len,y:0)"
      ].join("\n"),SOURCE_REVISION_BASE);
      const graph=compiled.typedDependencyGraph!;
      const id=(name:string)=>compiled.document!.elements.find(e=>e.name===name)!.id;
      const binding=(name:string)=>compiled.bindingAnalysis!.catalog.bindings.find(b=>
        graph.moduleBindingOwnerById?.get(b.id)===id("I")&&b.name===name)!.id;
      const snapshots=compiled.moduleMaterialization!.instanceBaseGeometrySnapshots;
      const sparse=new Set([id("I")]),seeds=[`element:${id("Read")}`];
      const unresolved=projectModuleDemand(graph,snapshots,sparse,seeds);
      if(unresolved.status!=="projected")throw Error(JSON.stringify(unresolved));
      expect(unresolved.pendingIndices.size).toBe(1);
      expect(unresolved.endpointIds.has(`binding:${binding("idx")}`)).toBe(true);
      expect(unresolved.endpointIds.has(`binding:${binding("good")}`)).toBe(false);
      expect(unresolved.endpointIds.has(`binding:${binding("bad")}`)).toBe(false);
      const selector=[...unresolved.pendingIndices.keys()][0]!;
      for(const ordinal of [0,1]){
        const selected=projectModuleDemand(graph,snapshots,sparse,seeds,new Map(),new Map([[selector,ordinal]]));
        if(selected.status!=="projected")throw Error(JSON.stringify(selected));
        expect(selected.pendingIndices.size).toBe(0);
        expect(selected.endpointIds.has(`binding:${binding("good")}`)).toBe(ordinal===0);
        expect(selected.endpointIds.has(`binding:${binding("bad")}`)).toBe(ordinal===1);
      }
    }
  });

  it("#2941 combines runtime branch and member selectors in geometry inputs",()=>{
    const compiled=compileStable("branch-index-input",[
      "nui 1",
      "point Ctrl=coordinate(x:1,y:0)",
      "const Choose:boolean=Ctrl#x>0",
      "module M(flag:boolean, good:number, bad:number){",
      "  line A=segment(start:(0,0),end:(good,0))",
      "  line B=segment(start:(0,0),end:(bad,0))",
      "  const Selected:path[]=if(flag){[A]}else{[B]}",
      "  const idx:number=0",
      "  const Alias:path=from(source:Selected[idx])",
      "  const Len:number=Alias#length",
      "  export { Len }",
      "}",
      "instance I=M(flag:Choose,good:3,bad:1/0)",
      "point Read=coordinate(x:I.Len,y:0)"
    ].join("\n"),SOURCE_REVISION_BASE);
    const graph=compiled.typedDependencyGraph!;
    const id=(name:string)=>compiled.document!.elements.find(e=>e.name===name)!.id;
    const snapshots=compiled.moduleMaterialization!.instanceBaseGeometrySnapshots;
    const sparse=new Set([id("I")]),seeds=[`element:${id("Read")}`];
    const initial=projectModuleDemand(graph,snapshots,sparse,seeds);
    if(initial.status!=="projected")throw Error(JSON.stringify(initial));
    expect(initial.pendingControllerIds.size).toBe(1);
    expect(initial.endpointIds.has(`element:${id("A")}`)).toBe(false);
    expect(initial.endpointIds.has(`element:${id("B")}`)).toBe(false);
    const controller=[...initial.pendingControllerIds][0]!;
    for(const branch of ["then","else"]){
      const choices=new Map([[controller,branch]]);
      const branchDemand=projectModuleDemand(graph,snapshots,sparse,seeds,choices);
      if(branchDemand.status!=="projected")throw Error(JSON.stringify(branchDemand));
      expect(branchDemand.pendingIndices.size).toBe(1);
      const selector=[...branchDemand.pendingIndices.keys()][0]!;
      const demand=projectModuleDemand(graph,snapshots,sparse,seeds,choices,new Map([[selector,0]]));
      if(demand.status!=="projected")throw Error(JSON.stringify(demand));
      expect(demand.endpointIds.has(`element:${id("A")}`)).toBe(branch==="then");
      expect(demand.endpointIds.has(`element:${id("B")}`)).toBe(branch==="else");
    }
  });

  it("#2941 does not request a nested collection controller in the unselected outer branch",()=>{
    const compiled=compileStable("nested-index",[
      "nui 1",
      "point Ctrl=coordinate(x:1,y:0)",
      "const Choose:boolean=Ctrl#x>0",
      "module M(flag:boolean, nested:boolean, good:number, bad:number){",
      "  line A=segment(start:(0,0),end:(good,0))",
      "  line B=segment(start:(0,0),end:(bad,0))",
      "  line C=segment(start:(0,0),end:(4,0))",
      "  const Selected:path[]=if(flag){[A]}else{if(nested){[B]}else{[C]}}",
      "  const idx:number=0",
      "  const Len:number=Selected[idx]#length",
      "  export { Len }",
      "}",
      "instance I=M(flag:Choose,nested:1/0>0,good:3,bad:1/0)",
      "point Read=coordinate(x:I.Len,y:0)"
    ].join("\n"),SOURCE_REVISION_BASE);
    const graph=compiled.typedDependencyGraph!;
    const id=(name:string)=>compiled.document!.elements.find(e=>e.name===name)!.id;
    const nested=compiled.bindingAnalysis!.catalog.bindings.find(b=>
      graph.moduleBindingOwnerById?.get(b.id)===id("I")&&b.name==="nested")!.id;
    const snapshots=compiled.moduleMaterialization!.instanceBaseGeometrySnapshots;
    const sparse=new Set([id("I")]),seeds=[`element:${id("Read")}`];
    const initial=projectModuleDemand(graph,snapshots,sparse,seeds);
    if(initial.status!=="projected")throw Error(JSON.stringify(initial));
    expect(initial.pendingControllerIds.size).toBe(1);
    expect(initial.endpointIds.has(`binding:${nested}`)).toBe(false);
    const outer=[...initial.pendingControllerIds][0]!;
    const then=new Map([[outer,"then"]]);
    const outerThen=projectModuleDemand(graph,snapshots,sparse,seeds,then);
    if(outerThen.status!=="projected")throw Error(JSON.stringify(outerThen));
    expect(outerThen.pendingControllerIds.size).toBe(0);
    expect(outerThen.endpointIds.has(`binding:${nested}`)).toBe(false);
    const selected=projectModuleDemand(graph,snapshots,sparse,seeds,then,
      new Map([[[...outerThen.pendingIndices.keys()][0]!,0]]));
    if(selected.status!=="projected")throw Error(JSON.stringify(selected));
    expect(selected.endpointIds.has(`element:${id("A")}`)).toBe(true);
    expect(selected.endpointIds.has(`element:${id("B")}`)).toBe(false);
    expect(selected.endpointIds.has(`binding:${nested}`)).toBe(false);
    const outerElse=projectModuleDemand(graph,snapshots,sparse,seeds,new Map([[outer,"else"]]));
    if(outerElse.status!=="projected")throw Error(JSON.stringify(outerElse));
    expect(outerElse.pendingControllerIds.size).toBe(1);
    expect(outerElse.endpointIds.has(`binding:${nested}`)).toBe(true);
  });

  it("#2941 value-for controllers are scoped to each selected frame and wait for a dynamic ordinal",()=>{
    for(const dynamic of [false,true]){
      const compiled=compileStable("mapped-demand-"+dynamic,[
        "nui 1",
        "module M(good:number,bad:number){",
        "  const Points:point[]=for i in range(min:0,max:1,step:1){ coordinate(x:if(i==0){good}else{bad},y:0) }",
        "  const idx:number=0",
        `  const Len:number=${dynamic?"Points[idx]#x":"Points[0]#x+Points[1]#x"}`,
        "  export { Len }",
        "}",
        "instance I=M(good:3,bad:1/0)",
        "point Read=coordinate(x:I.Len,y:0)"
      ].join("\n"),SOURCE_REVISION_BASE);
      const graph=compiled.typedDependencyGraph!;
      const id=(name:string)=>compiled.document!.elements.find(e=>e.name===name)!.id;
      const binding=(name:string)=>compiled.bindingAnalysis!.catalog.bindings.find(b=>
        graph.moduleBindingOwnerById?.get(b.id)===id("I")&&b.name===name)!.id;
      const snapshots=compiled.moduleMaterialization!.instanceBaseGeometrySnapshots;
      const sparse=new Set([id("I")]),seeds=[`element:${id("Read")}`];
      const initial=projectModuleDemand(graph,snapshots,sparse,seeds);
      if(initial.status!=="projected")throw Error(JSON.stringify(initial));
      expect(initial.pendingControllerIds.size).toBe(dynamic?0:2);
      expect(initial.pendingIndices.size).toBe(dynamic?1:0);
      expect(initial.endpointIds.has(`binding:${binding("good")}`)).toBe(false);
      expect(initial.endpointIds.has(`binding:${binding("bad")}`)).toBe(false);
      const indices=dynamic?new Map([[[...initial.pendingIndices.keys()][0]!,0]]):new Map<string,number>();
      const framed=projectModuleDemand(graph,snapshots,sparse,seeds,new Map(),indices);
      if(framed.status!=="projected")throw Error(JSON.stringify(framed));
      expect(framed.pendingControllerIds.size).toBe(dynamic?1:2);
      const candidates=typedDependencyControllerCandidates(graph,new Map()).filter(c=>framed.pendingControllerIds.has(c.controllerId));
      const branches=new Map<string,string>();
      for(const candidate of candidates){
        const expression=candidate.expression;
        if(expression?.kind!=="binary"||expression.left.kind!=="collectionIndex")throw Error("unbound map controller");
        const memberIndex=expression.left.index;
        if(dynamic)expect(memberIndex.kind).toBe("reference");
        else expect(memberIndex.kind).toBe("numberLiteral");
        branches.set(candidate.controllerId,memberIndex.kind==="numberLiteral"&&memberIndex.value===1?"else":"then");
      }
      const chosen=projectModuleDemand(graph,snapshots,sparse,seeds,branches,indices);
      if(chosen.status!=="projected")throw Error(JSON.stringify(chosen));
      expect(chosen.endpointIds.has(`binding:${binding("good")}`)).toBe(true);
      expect(chosen.endpointIds.has(`binding:${binding("bad")}`)).toBe(!dynamic);
      expect(chosen.pendingControllerIds.size).toBe(0);
    }
  });

  it("#2941 coalesce demands a fallback only when the left collection is absent",()=>{
    for(const empty of [false,true]){
      const compiled=compileStable("coalesce-demand-"+empty,[
        "nui 1",
        "point Ctrl=coordinate(x:1,y:0)",
        "const Choose:boolean=Ctrl#x>0",
        "module M(flag:boolean,good:number,bad:number){",
        "  line A=segment(start:(0,0),end:(good,0))",
        "  line B=segment(start:(0,0),end:(bad,0))",
        `  const Maybe:path[]?=if(flag){${empty?"[]":"[A]"}}`,
        "  const Selected:path[]=Maybe??[B]",
        "  const idx:number=0",
        "  const Len:number=Selected[idx]#length",
        "  export { Len }",
        "}",
        "instance I=M(flag:Choose,good:3,bad:1/0)",
        "point Read=coordinate(x:I.Len,y:0)"
      ].join("\n"),SOURCE_REVISION_BASE);
      const graph=compiled.typedDependencyGraph!;
      const id=(name:string)=>compiled.document!.elements.find(e=>e.name===name)!.id;
      const snapshots=compiled.moduleMaterialization!.instanceBaseGeometrySnapshots;
      const sparse=new Set([id("I")]),seeds=[`element:${id("Read")}`];
      const initial=projectModuleDemand(graph,snapshots,sparse,seeds);
      if(initial.status!=="projected")throw Error(JSON.stringify(initial));
      expect(initial.pendingControllerIds.size).toBe(1);
      expect(initial.endpointIds.has(`element:${id("B")}`)).toBe(false);
      for(const branch of ["then","else"]){
        const branches=new Map([[[...initial.pendingControllerIds][0]!,branch]]);
        const selected=projectModuleDemand(graph,snapshots,sparse,seeds,branches);
        if(selected.status!=="projected")throw Error(JSON.stringify(selected));
        const indices=new Map([...selected.pendingIndices.keys()].map(id=>[id,0]));
        const member=projectModuleDemand(graph,snapshots,sparse,seeds,branches,indices);
        if(member.status!=="projected")throw Error(JSON.stringify(member));
        expect(member.endpointIds.has(`element:${id("A")}`)).toBe(branch==="then"&&!empty);
        expect(member.endpointIds.has(`element:${id("B")}`)).toBe(branch==="else");
      }
    }
  });

  it("#2941 requests the selected generated template and ordinal instead of its unused sibling",()=>{
    for(const dynamic of [false,true]){
      const compiled=compileStable("generated-demand-"+dynamic,[
        "nui 1",
        "point Ctrl=coordinate(x:1,y:0)",
        "const Choose:boolean=Ctrl#x>0",
        "module M(flag:boolean, good:number, bad:number){",
        "  for i in range(min:0,max:good,step:1) {",
        "    point P=coordinate(x:i,y:0)",
        "    point Unused=coordinate(x:bad,y:i)",
        "  }",
        "  const idx:number=if(flag){0}else{1}",
        `  const Len:number=P[${dynamic?"idx":"0"}]#x`,
        "  export { Len }",
        "}",
        "instance I=M(flag:Choose,good:3,bad:1/0)",
        "point Read=coordinate(x:I.Len,y:0)"
      ].join("\n"),SOURCE_REVISION_BASE);
      const graph=compiled.typedDependencyGraph!;
      const id=(name:string)=>compiled.document!.elements.find(e=>e.name===name)!.id;
      const snapshots=compiled.moduleMaterialization!.instanceBaseGeometrySnapshots;
      const sparse=new Set([id("I")]),seeds=[`element:${id("Read")}`];
      const unresolved=projectModuleDemand(graph,snapshots,sparse,seeds);
      if(unresolved.status!=="projected")throw Error(JSON.stringify(unresolved));
      expect(unresolved.pendingIndices.size).toBe(dynamic?1:0);
      if(dynamic)expect(unresolved.endpointIds.has(`element:${id("P")}`)).toBe(false);
      const selected=dynamic?projectModuleDemand(graph,snapshots,sparse,seeds,new Map(),
        new Map([[[...unresolved.pendingIndices.keys()][0]!,1]])):unresolved;
      if(selected.status!=="projected")throw Error(JSON.stringify(selected));
      expect(selected.generatedOccurrenceDemands).toHaveLength(1);
      expect(selected.generatedOccurrenceDemands[0]).toMatchObject({templateElementId:id("P"),selectedIndex:dynamic?1:0,stagePath:["final"]});
      expect(selected.endpointIds.has(`element:${id("P")}`)).toBe(true);
      expect(selected.endpointIds.has(`element:${id("Unused")}`)).toBe(false);
      expect(JSON.stringify(graph.edges)).not.toContain("generatedOccurrenceDemands");
    }
  });

  it("#2941 indexed drawable input defers its generated stage until the actual ordinal is selected",()=>{
    const compiled=compileStable("generated-drawable-input",[
      "nui 1",
      "module M(idx:number,good:number,bad:number){",
      "  for i in range(min:0,max:1,step:1){",
      "    point P=coordinate(x:i*good,y:0)",
      "    point Unused=coordinate(x:bad,y:i)",
      "  }",
      "  point Selected=offset(from:P[idx],dx:2,dy:3)",
      "  export { Selected }",
      "}",
      "instance I=M(idx:1,good:10,bad:1/0)",
      "point Read=offset(from:I.Selected,dx:1,dy:1)"
    ].join("\n"),SOURCE_REVISION_BASE);
    const graph=compiled.typedDependencyGraph!;
    const id=(name:string)=>compiled.document!.elements.find(e=>e.name===name)!.id;
    const snapshots=compiled.moduleMaterialization!.instanceBaseGeometrySnapshots;
    const sparse=new Set([id("I")]),seeds=[`element:${id("Read")}`];
    const initial=projectModuleDemand(graph,snapshots,sparse,seeds);
    if(initial.status!=="projected")throw Error(JSON.stringify(initial));
    expect(initial.pendingIndices.size).toBe(1);
    expect(initial.generatedOccurrenceDemands).toEqual([]);
    expect(initial.endpointIds.has(`element:${id("P")}`)).toBe(false);
    const selector=[...initial.pendingIndices.keys()][0]!;
    const selected=projectModuleDemand(graph,snapshots,sparse,seeds,new Map(),new Map([[selector,1]]));
    if(selected.status!=="projected")throw Error(JSON.stringify(selected));
    expect(selected.generatedOccurrenceDemands).toHaveLength(1);
    expect(selected.generatedOccurrenceDemands[0]).toMatchObject({templateElementId:id("P"),selectedIndex:1});
    expect(selected.endpointIds.has(`element:${id("P")}`)).toBe(true);
    expect(selected.endpointIds.has(`element:${id("Unused")}`)).toBe(false);
    expect(JSON.stringify(graph.edges)).not.toContain("generatedSelectionStage");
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
