import { expect, it } from "vitest";
import { compileDslDocument, createModuleRuntimeContext, queryDslReferenceSpellingEdits } from "@nuinuicad/nui-language";
import {
  analyzeMultiDocumentModuleSemantics, buildMultiDocumentImportGraph, documentIdFromHost,
  moduleDeclarationContributor, SavedDocumentArtifactCache, savedSourceFingerprintFromHost
} from "@nuinuicad/nui-language/workspace";

const rootId = documentIdFromHost("file:///spell-graph/root.nui");
const libId = documentIdFromHost("file:///spell-graph/lib.nui");
const otherId = documentIdFromHost("file:///spell-graph/other.nui");
const text = (callee: string) => [
  "nui 1", 'import "./lib.nui" as lib', 'import "./other.nui" as other',
  `instance Cut = ${callee}() // keep`,
  "point Probe = offset(from:Cut.P,dx:0,dy:0)"
].join("\n");

const compile = async (
  normalizedSource: string, cache = new SavedDocumentArtifactCache(), missing = false,
  rootStatementIdByStatementIndex?: ReadonlyMap<number, string>,
  importedLibrarySource?: string
) => {
  const source = { sourceRevision: 5, normalizedSource };
  const graph = await buildMultiDocumentImportGraph({
    root: { ...source, kind: "root-current", documentId: rootId }, cache, rootStatementIdByStatementIndex,
    declarationContributors: [moduleDeclarationContributor], stagedAuthoredEndpoint: true,
    loader: {
      async loadSavedDependency(_importer, path) {
        if (missing && path === "./lib.nui") return { status: "failed", reason: "missing" };
        const other = path === "./other.nui";
        return {
          status: "loaded", snapshot: {
            kind: "dependency-saved", documentId: other ? otherId : libId,
            savedSourceFingerprint: savedSourceFingerprintFromHost(other ? "spell-other-1" : "spell-lib-1"),
            normalizedSource: (!other ? importedLibrarySource : undefined) ?? ["nui 1", "export module Piece() {",
              `  point P = coordinate(x:${other ? 90 : 7},y:2)`, "  const Width: number = 7",
              other ? "  const colors: number[] = [98]" : "  const colors: number[] = [3, 20, 9]",
              "  style Ink {", other ? "    width: 9px," : "    width: 4px,",
              "    fill: #ABCDEF,", other ? "    fillOpacity: 0.9," : "    fillOpacity: 0.4,", "  }",
              "  line Stitch[Ink] = segment(start:(0,0),end:(20,0))",
              "  line Paint[Ink] = polyline(points:[(0,0),(20,0),(20,20)],closed:true)",
              "  export { P, Width, Colors: colors, Stroke: Stitch, Filled: Paint }", "}"].join("\n")
          }
        };
      }
    }
  });
  const artifact = graph.nodes.get(rootId)!.artifact;
  const runtime = createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph, { stagedRootScalarReferenceRoles: true }));
  const compiled = compileDslDocument(normalizedSource, {
    preparsed: artifact.parsed, assignedStatementIds: artifact.statementIdByStatementIndex,
    sourceRevision: 5, moduleRuntimeContext: runtime, stagedRootScalarReferenceRoles: true
  });
  return { compiled, source, runtime, query: (position: number) => queryDslReferenceSpellingEdits(source, compiled, position) };
};

it.each([
  { callee: "lib::Piece", direction: "expand", newText: "::lib::Piece" },
  { callee: "::lib::Piece", direction: "shorten", newText: "lib::Piece" }
] as const)("keeps the exact saved callee and authored import: $direction", async ({ callee, direction, newText }) => {
  const input = text(callee);
  const from = input.indexOf(callee);
  const cache = new SavedDocumentArtifactCache();
  const { source, compiled, query } = await compile(input, cache);
  const edit = query(from + 1)[direction];
  expect(edit).toEqual({ from, to: from + callee.length, expectedText: callee, newText });
  const changed = input.slice(0, edit!.from) + edit!.newText + input.slice(edit!.to);
  expect(changed).toBe(text(newText));
  const identity = (candidate: typeof compiled) => {
    expect(candidate.diagnostics).toEqual([]);
    const instance = candidate.moduleSemanticAnalysis?.instances.find(value => value.name === "Cut");
    const imported = instance?.authoredCalleeImport;
    expect(imported).toMatchObject({ statementIndex: 1, memberName: "Piece" });
    expect(candidate.statements[imported!.statementIndex]).toMatchObject({ kind: "import", alias: "lib" });
    const result = instance?.callee?.definitionIdentity;
    expect(result?.documentId).toBe(libId);
    return result;
  };
  expect(identity((await compile(changed, cache)).compiled)).toEqual(identity(compiled));
  const other = await compile(text("other::Piece"), cache);
  expect(other.compiled.moduleSemanticAnalysis?.instances[0]?.callee?.definitionIdentity?.documentId).toBe(otherId);
  expect(queryDslReferenceSpellingEdits(source, { ...compiled, moduleRuntimeContext: other.compiled.moduleRuntimeContext }, from + 1))
    .toEqual({});
});

it("does not offer the edit when the saved dependency is unavailable", async () => {
  const input = text("lib::Piece");
  const { runtime, query } = await compile(input, new SavedDocumentArtifactCache(), true);
  expect(runtime.valid).toBe(false);
  expect(query(input.indexOf("lib::Piece") + 1)).toEqual({});
});

const example = (callee: string, shadow = false) => [
  "nui 1", 'import "./lib.nui" as lib', "example {",
  ...(shadow ? ['  import "./other.nui" as lib'] : []),
  `  instance Cut = ${callee}() // keep`, "  point Trial = offset(from:Cut.P,dx:0,dy:0)", "}"
].join("\n");

it.each([
  ["lib::Piece", "expand", "::lib::Piece"],
  ["::lib::Piece", "shorten", "lib::Piece"]
] as const)("spells an Example's verified root import only: %s", async (form, direction, newText) => {
  const input = example(form);
  const from = input.indexOf(form);
  const cache = new SavedDocumentArtifactCache();
  const { compiled, query } = await compile(input, cache);
  const edit = query(from + 1)[direction];
  expect(edit).toEqual({ from, to: from + form.length, expectedText: form, newText });
  const after = input.slice(0, edit!.from) + edit!.newText + input.slice(edit!.to);
  expect(after).toBe(example(newText));
  const authority = (value: typeof compiled) => {
    expect(value.diagnostics).toEqual([]);
    const instance = value.moduleSemanticAnalysis?.instances.find(i => i.name === "Cut");
    expect(instance?.authoredCalleeImport).toMatchObject({ statementIndex: 1, memberName: "Piece" });
    expect(instance?.callee?.definitionIdentity?.documentId).toBe(libId);
    return instance?.callee?.definitionIdentity;
  };
  expect(authority((await compile(after, cache)).compiled)).toEqual(authority(compiled));
});

it.each([
  ["lib::Piece", otherId],
  ["::lib::Piece", libId]
] as const)("does not change the saved source through an Example import shadow: %s", async (form, definingDocument) => {
  const input = example(form, true);
  const { compiled, query } = await compile(input);
  expect(compiled.diagnostics).toEqual([]);
  const selected = compiled.moduleSemanticAnalysis?.instances.find(i => i.name === "Cut");
  expect(selected?.callee?.definitionIdentity?.documentId).toBe(definingDocument);
  expect(query(input.indexOf(form) + 1)).toEqual({});
});

it.each([
  ["Cut", "expand", "::Cut"], ["::Cut", "shorten", "Cut"],
] as const)("spells the same saved point receiver without touching the public member: %s", async (name, direction, alternate) => {
  const input = text("lib::Piece").replace("from:Cut.P", `from: ${name}.P`);
  const cache = new SavedDocumentArtifactCache();
  const from = input.lastIndexOf(name);
  const { compiled, query } = await compile(input, cache);
  const edit = query(from + 1)[direction];
  expect(edit).toEqual({ from, to: from + name.length, expectedText: name, newText: alternate });
  expect(query(from + name.length + 2)).toEqual({});
  const result = input.slice(0, edit!.from) + edit!.newText + input.slice(edit!.to);
  expect(result).toBe(text("lib::Piece").replace("from:Cut.P", `from: ${alternate}.P`));
  const backing = (candidate: typeof compiled) => {
    expect(candidate.diagnostics).toEqual([]);
    const anchor = candidate.document?.elements.find(e => e.type === "offsetPoint" && e.name === "Probe");
    if (anchor?.type !== "offsetPoint" || anchor.fromPoint?.mode !== "reference") throw new Error("missing lowered anchor");
    const origin = candidate.moduleMaterialization?.originByRuntimeElementId.get(anchor.fromPoint.pointId);
    expect(origin?.sourceDocumentId).toBe(libId);
    expect(origin?.instancePath).toEqual([candidate.moduleSemanticAnalysis?.instances[0]?.statementId]);
    return origin?.sourceStatementId;
  };
  expect(backing((await compile(result, cache)).compiled)).toEqual(backing(compiled));
  const missing = await compile(input, cache, true);
  expect(missing.query(from + 1)).toEqual({});
  if (name === "Cut") {
    const compact = await compile(input.replace("from: Cut.P", "from:Cut.P"), cache);
    expect(compact.query(compact.source.normalizedSource.lastIndexOf("Cut") + 1)).toEqual({});
  }
});

it.each([
  ["Cut", "expand", "::Cut"], ["::Cut", "shorten", "Cut"]
] as const)("spells only the caller receiver of an exact saved public Number: %s", async (name, direction, alternate) => {
  const input = text("lib::Piece").replace("point Probe = offset(from:Cut.P,dx:0,dy:0)",
    `const Read: number = ${name}.Width\npoint Probe = coordinate(x:Read,y:0)`);
  const from = input.lastIndexOf(name);
  const cache = new SavedDocumentArtifactCache();
  const { compiled, query } = await compile(input, cache);
  expect(compiled.diagnostics).toEqual([]);
  const edit = query(from + 1)[direction];
  expect(edit).toEqual({ from, to: from + name.length, expectedText: name, newText: alternate });
  expect(query(input.lastIndexOf("Width") + 1)).toEqual({});
  const changed = input.slice(0, edit!.from) + edit!.newText + input.slice(edit!.to);
  const after = await compile(changed, cache);
  const authority = (candidate: typeof compiled) => {
    expect(candidate.diagnostics).toEqual([]);
    const id = candidate.statementMap?.statementIdByStatementIndex?.get(4);
    const target = id ? candidate.moduleSemanticAnalysis?.rootScalarExpressionsByStatementId.get(id)
      ?.expression.references[0]?.target : undefined;
    expect(target).toMatchObject({ kind: "deferredModuleScalarExport", exportName: "Width", instanceStatementIndex: 3,
      exportedIdentity: { documentId: libId } });
    return target?.kind === "deferredModuleScalarExport" ? target.exportedIdentity : undefined;
  };
  expect(authority(after.compiled)).toEqual(authority(compiled));
  expect((await compile(input, cache, true)).query(from + 1)).toEqual({});
});

it.each([
  ["Cut", "expand", "::Cut"], ["::Cut", "shorten", "Cut"]
] as const)("preserves direct sourceName provenance of a saved public Number: %s", async (name, direction, alternate) => {
  const input = text("lib::Piece").replace("point Probe = offset(from:Cut.P,dx:0,dy:0)",
    `const Read: string? = sourceName(${name}.Width)`);
  const from = input.lastIndexOf(name);
  const { compiled, query } = await compile(input);
  expect(compiled.diagnostics).toEqual([]);
  const edit = query(from + 1)[direction];
  expect(edit).toEqual({ from, to: from + name.length, expectedText: name, newText: alternate });
  expect(query(input.lastIndexOf("Width") + 1)).toEqual({});
});

const collectionFor = (path: string) => [
  "nui 1", 'import "./lib.nui" as lib', "namespace G {", "  const values: number[] = [1, 7]",
  `  for item in ${path} { // keep`, "    const value: number = item",
  "    point Mark = coordinate(x: value, y: 0)", "  }", "}"
].join("\n");

it.each([
  ["values", "expand", "::G::values"], ["::G::values", "shorten", "values"]
] as const)("preserves the graph-root collection for %s without touching the saved import", async (path, direction, replacement) => {
  const input = collectionFor(path);
  const cache = new SavedDocumentArtifactCache();
  const { compiled, source, query, runtime } = await compile(input, cache);
  const from = input.lastIndexOf(path);
  const edit = query(from + 2)[direction];
  expect(edit).toEqual({ from, to: from + path.length, expectedText: path, newText: replacement });
  const changed = input.slice(0, edit!.from) + edit!.newText + input.slice(edit!.to);
  expect(changed).toBe(collectionFor(replacement));
  const ids = runtime.documentFor(rootId)?.statementIdByStatementIndex;
  expect(ids).toBeDefined();
  const after = await compile(changed, cache, false, ids);
  expect(after.runtime.documentFor(libId)?.sourceIdentity).toEqual(runtime.documentFor(libId)?.sourceIdentity);
  const assertSource = (candidate: typeof compiled) => {
    expect(candidate.diagnostics).toEqual([]);
    expect(candidate.sourceElementsByStatementIndex.get(4)).toMatchObject({
      iterationSourceValueId: ids?.get(3), iterationSourceOrder: 3,
      iterationElementValueType: { kind: "number" }, variableName: "item"
    });
  };
  assertSource(compiled);
  assertSource(after.compiled);
  expect(queryDslReferenceSpellingEdits(source, { ...compiled, moduleRuntimeContext: after.runtime }, from + 2)).toEqual({});
  const missing = await compile(input, new SavedDocumentArtifactCache(), true, ids);
  expect(missing.runtime.valid).toBe(false);
  expect(queryDslReferenceSpellingEdits(source, { ...compiled, moduleRuntimeContext: missing.runtime }, from + 2)).toEqual({});
});

it.each([".length", "[1]"] as const)("preserves the saved public collection behind %s", async access => {
  const cache = new SavedDocumentArtifactCache();
  const fixture = (receiver: string) => [
    "nui 1", 'import "./lib.nui" as lib', 'import "./other.nui" as other',
    "instance Cut = lib::Piece()", "instance Decoy = other::Piece()",
    `const Read: number = ${receiver}.Colors${access} // keep`, "point Probe = coordinate(x: Read, y: 0)"
  ].join("\n");
  for (const [receiver, direction, replacement] of [
    ["Cut", "expand", "::Cut"], ["::Cut", "shorten", "Cut"]
  ] as const) {
    const input = fixture(receiver);
    const { compiled, query, runtime, source } = await compile(input, cache);
    const from = input.lastIndexOf(receiver);
    const edit = query(from + 2)[direction];
    expect(edit).toEqual({ from, to: from + receiver.length, expectedText: receiver, newText: replacement });
    const changed = input.slice(0, edit!.from) + edit!.newText + input.slice(edit!.to);
    expect(changed).toBe(fixture(replacement));
    const ids = runtime.documentFor(rootId)?.statementIdByStatementIndex;
    const after = await compile(changed, cache, false, ids);
    const identity = (checked: typeof compiled) => {
      expect(checked.diagnostics).toEqual([]);
      const expression = checked.moduleSemanticAnalysis?.rootScalarExpressionsByStatementId.get(ids!.get(5)!)?.expression;
      const target = access === ".length" ? expression?.geometryProperties[0]?.target : expression?.references[0]?.target;
      expect(target).toMatchObject({
        exportName: "Colors", instanceStatementId: ids?.get(3),
        exportedIdentity: { documentId: libId }
      });
      const binding = checked.bindingVersions?.versionsById.get(ids!.get(5)!);
      const node = binding?.kind === "declare" ? binding.initializer : undefined;
      const value = node?.kind === "collectionIndex" || node?.kind === "geometryProperty" ? node.collectionValueId : undefined;
      expect(value).toBeDefined();
      return value;
    };
    expect(identity(after.compiled)).toBe(identity(compiled));
    expect(after.runtime.documentFor(libId)?.sourceIdentity).toEqual(runtime.documentFor(libId)?.sourceIdentity);
    expect(queryDslReferenceSpellingEdits(source, { ...compiled, moduleRuntimeContext: after.runtime }, from + 2)).toEqual({});
    expect((await compile(input, new SavedDocumentArtifactCache(), true)).query(from + 2)).toEqual({});
  }
});

it.each([
  ["Cut", "expand", "::Cut"], ["::Cut", "shorten", "Cut"]
] as const)("preserves the effective Style width of the saved public drawable %s", async (receiver, direction, replacement) => {
  const cache = new SavedDocumentArtifactCache();
  const fixture = (name: string) => [
    "nui 1", 'import "./lib.nui" as lib', 'import "./other.nui" as other',
    "instance Cut = lib::Piece()", "instance Decoy = other::Piece()",
    `const Read: number = ${name}.Stroke#style#width // keep`, "point Probe = coordinate(x: Read, y: 0)"
  ].join("\n");
  const input = fixture(receiver);
  const { compiled, query, runtime, source } = await compile(input, cache);
  const from = input.lastIndexOf(receiver);
  const edit = query(from + 2)[direction];
  expect(edit).toEqual({ from, to: from + receiver.length, expectedText: receiver, newText: replacement });
  expect(query(input.indexOf("#width") + 2)).toEqual({});
  const changed = input.slice(0, edit!.from) + edit!.newText + input.slice(edit!.to);
  expect(changed).toBe(fixture(replacement));
  const ids = runtime.documentFor(rootId)?.statementIdByStatementIndex;
  const after = await compile(changed, cache, false, ids);
  const identity = (candidate: typeof compiled) => {
    expect(candidate.diagnostics).toEqual([]);
    const version = candidate.bindingVersions?.versionsById.get(ids!.get(5)!);
    const node = version?.kind === "declare" ? version.initializer : undefined;
    expect(node).toMatchObject({ kind: "geometryProperty", property: "style.width" });
    if (node?.kind !== "geometryProperty" || !node.elementId) throw new Error("missing exact drawable");
    const origin = candidate.moduleMaterialization?.originByRuntimeElementId.get(node.elementId);
    expect(origin).toMatchObject({ sourceIdentity: { documentId: libId }, instancePath: [ids?.get(3)] });
    return origin?.sourceIdentity;
  };
  expect(identity(after.compiled)).toEqual(identity(compiled));
  expect(after.runtime.graph.dependencyFingerprints).toEqual(runtime.graph.dependencyFingerprints);
  expect(queryDslReferenceSpellingEdits(source, { ...compiled, moduleRuntimeContext: after.runtime }, from + 2)).toEqual({});
});

it.each([
  ["G::Cut", "expand", "::G::Cut"], ["::G::Cut", "shorten", "G::Cut"]
] as const)("preserves the effective fill opacity of the group-qualified saved public drawable %s", async (receiver, direction, replacement) => {
  const cache = new SavedDocumentArtifactCache();
  const fixture = (name: string) => [
    "nui 1", 'import "./lib.nui" as lib', 'import "./other.nui" as other',
    "namespace G {", "  instance Cut = lib::Piece()", "}", "instance Decoy = other::Piece()",
    `const Read: number = ${name}.Filled#style#fillOpacity // keep`, "point Probe = coordinate(x: Read, y: 0)"
  ].join("\n");
  const input = fixture(receiver);
  const { compiled, query, runtime } = await compile(input, cache);
  const from = input.lastIndexOf(receiver);
  const edit = query(from + 2)[direction];
  expect(edit).toEqual({ from, to: from + receiver.length, expectedText: receiver, newText: replacement });
  expect(query(input.indexOf("#fillOpacity") + 2)).toEqual({});
  const changed = input.slice(0, edit!.from) + edit!.newText + input.slice(edit!.to);
  expect(changed).toBe(fixture(replacement));
  const ids = runtime.documentFor(rootId)?.statementIdByStatementIndex;
  const after = await compile(changed, cache, false, ids);
  const endpoint = (candidate: typeof compiled) => {
    expect(candidate.diagnostics).toEqual([]);
    const statementId = ids!.get(7)!;
    const site = candidate.moduleSemanticAnalysis?.rootScalarExpressionsByStatementId.get(statementId)?.expression.geometryProperties[0];
    expect(site?.target).toMatchObject({ exportName: "Filled", instanceStatementId: ids!.get(4), exportedIdentity: { documentId: libId } });
    const version = candidate.bindingVersions?.versionsById.get(statementId);
    const node = version?.kind === "declare" ? version.initializer : undefined;
    expect(node).toMatchObject({ kind: "geometryProperty", property: "style.fillOpacity" });
    if (node?.kind !== "geometryProperty" || !node.elementId) throw new Error("missing exact drawable");
    return candidate.moduleMaterialization?.originByRuntimeElementId.get(node.elementId)?.sourceIdentity;
  };
  expect(endpoint(compiled)).toBeDefined();
  expect(endpoint(after.compiled)).toEqual(endpoint(compiled));
});

it.each([["Width", "expand", "::Width"], ["::Width", "shorten", "Width"]] as const)(
  "spells only the caller's exact root scalar argument to the saved Module: %s", async (form, direction, replacement) => {
    const library = [
      "nui 1", "export module Piece(p: number, q: number) {",
      "  point P = coordinate(x: p, y: q)", "  export { P }", "}"
    ].join("\n");
    const fixture = (path: string) => [
      "nui 1", 'import "./lib.nui" as lib', "const Width: number = 7",
      `instance Cut = lib::Piece(p: ${path}, q: .p * 2) // keep`
    ].join("\n");
    const cache = new SavedDocumentArtifactCache();
    const text = fixture(form);
    const from = text.lastIndexOf(form);
    const first = await compile(text, cache, false, undefined, library);
    const ids = first.compiled.statementMap!.statementIdByStatementIndex!;
    const second = await compile(fixture(replacement), cache, false, ids, library);
    const snapshot = (candidate: typeof first) => {
      expect(candidate.compiled.diagnostics).toEqual([]);
      const instance = candidate.compiled.moduleSemanticAnalysis?.instancesByStatementId.get(ids.get(3)!);
      const callee = instance?.callee?.definitionIdentity;
      expect(callee?.documentId).toBe(libId);
      const [p, q] = instance!.parameterBindings;
      expect(p).toMatchObject({ argumentIndex: 0, parameterIndex: 0, argumentLabel: "p", state: "supplied" });
      if (p?.value?.kind !== "scalar" || q?.value?.kind !== "scalar") throw new Error("missing scalar call operands");
      const target = p.value.expression.references[0]?.target;
      expect(target).toMatchObject({ kind: "documentBinding", statementId: ids.get(2) });
      const laterReads = [...q.value.expression.localArgumentOccurrences!.values()];
      expect(laterReads).toHaveLength(1);
      expect(laterReads[0]).toMatchObject({
        ast: p.value.expression.ast,
        references: [{ resolution: "resolved", target: { kind: "documentBinding", statementId: ids.get(2) } }]
      });
      return { callee, target };
    };
    expect(snapshot(second)).toEqual(snapshot(first));
    const change = first.query(from + 1)[direction];
    expect(change).toEqual({ from, to: from + form.length, expectedText: form, newText: replacement });
    expect(text.slice(0, change!.from) + change!.newText + text.slice(change!.to)).toBe(fixture(replacement));
    expect(queryDslReferenceSpellingEdits(first.source, {
      ...first.compiled, moduleRuntimeContext: second.runtime
    }, from + 1)).toEqual({});
    const missing = await compile(text, new SavedDocumentArtifactCache(), true, ids, library);
    expect(missing.query(from + 1)).toEqual({});
  }
);

it("proves exact drawable, array, and saved nominal argument slots in the current graph", async () => {
  const library = [
    "nui 1", "export record Packet(tag: number)",
    "export module Piece(p: point, l: line, items: number[], data: Packet) {",
    "  point Mark = coordinate(x: items[0], y: data.tag)", "  export { Mark }", "}"
  ].join("\n");
  const vars = ["Anchor", "Edge", "values", "Value"] as const;
  const fixture = (enabled: number | undefined) => [
    "nui 1", 'import "./lib.nui" as lib', "point Anchor = coordinate(x: 7, y: 2)",
    "line Edge = segment(start: (0, 0), end: (12, 0))", "const values: number[] = [7, 8]",
    "const Value: lib::Packet = lib::Packet(tag: 7)",
    `instance Cut = lib::Piece(${vars.map((name, index) => `${["p", "l", "items", "data"][index]}: ${index === enabled ? "::" : ""}${name}`).join(", ")}) // keep`
  ].join("\n");
  const cache = new SavedDocumentArtifactCache();
  const before = fixture(undefined);
  const first = await compile(before, cache, false, undefined, library);
  const ids = first.compiled.statementMap!.statementIdByStatementIndex!;
  const slots = (candidate: typeof first) => {
    expect(candidate.compiled.diagnostics).toEqual([]);
    const instance = candidate.compiled.moduleSemanticAnalysis?.instancesByStatementId.get(ids.get(6)!);
    expect(instance?.callee?.definitionIdentity?.documentId).toBe(libId);
    const values = instance!.parameterBindings.map(slot => {
      const value = slot.value;
      return {
        ordinal: slot.parameterIndex, argument: slot.argumentIndex, label: slot.argumentLabel,
        target: value?.kind === "geometry" || value?.kind === "record" ? value.reference.target
          : value?.kind === "collection" ? value.targetValueId : null
      };
    });
    expect(values).toMatchObject([
      { ordinal: 0, argument: 0, label: "p", target: { kind: "sourceGeometry", statementId: ids.get(2) } },
      { ordinal: 1, argument: 1, label: "l", target: { kind: "sourceGeometry", statementId: ids.get(3) } },
      { ordinal: 2, argument: 2, label: "items", target: ids.get(4) },
      { ordinal: 3, argument: 3, label: "data", target: { kind: "recordValue", statementId: ids.get(5) } }
    ]);
    return values;
  };
  const expected = slots(first);
  for (const [i, name] of vars.entries()) {
    const qualified = fixture(i);
    const second = await compile(qualified, cache, false, ids, library);
    expect(slots(second)).toEqual(expected);
    const from = before.lastIndexOf(name);
    expect(first.query(from + 1)).toEqual({
      expand: { from, to: from + name.length, expectedText: name, newText: `::${name}` }
    });
    expect(second.query(from + 3)).toEqual({
      shorten: { from, to: from + name.length + 2, expectedText: `::${name}`, newText: name }
    });
  }
});

it.each([
  { form: "p, q: 5", from: "p", to: "p: ::p", direction: "expand" },
  { form: "p: ::p, q: 5", from: "p: ::p", to: "p", direction: "shorten" },
  { form: "p: ::p, q: .p * 2", from: "::p", to: "p", direction: "shorten" }
] as const)("checks the saved formal and later reads before changing shorthand: $form", async ({ form, from, to, direction }) => {
  const library = [
    "nui 1", "export module Piece(p: number, q: number) {",
    "  point Mark = coordinate(x: p, y: q)", "  export { Mark }", "}"
  ].join("\n");
  const text = [
    "nui 1", 'import "./lib.nui" as lib', "const p: number = 7",
    `instance Cut = lib::Piece(${form}) // keep`
  ].join("\n");
  const at = text.indexOf(from, text.indexOf("lib::Piece("));
  const caret = at + from.length - 1;
  const cache = new SavedDocumentArtifactCache();
  const before = await compile(text, cache, false, undefined, library);
  const edit = before.query(caret)[direction];
  expect(edit).toEqual({ from: at, to: at + from.length, expectedText: from, newText: to });
  const changed = text.slice(0, edit!.from) + edit!.newText + text.slice(edit!.to);
  const ids = before.compiled.statementMap!.statementIdByStatementIndex!;
  const after = await compile(changed, cache, false, ids, library);
  for (const candidate of [before, after]) {
    expect(candidate.compiled.diagnostics).toEqual([]);
    const instance = candidate.compiled.moduleSemanticAnalysis?.instancesByStatementId.get(ids.get(3)!);
    expect(instance?.callee?.definitionIdentity?.documentId).toBe(libId);
    const [p, q] = instance!.parameterBindings;
    expect(p).toMatchObject({ parameterIndex: 0, argumentIndex: 0, state: "supplied",
      value: { kind: "scalar", expression: { references: [{ target: { statementId: ids.get(2) } }] } }
    });
    if (p?.value?.kind !== "scalar" || q?.value?.kind !== "scalar") throw new Error("missing canonical arguments");
    const dependents = [...q.value.expression.localArgumentOccurrences?.values() ?? []];
    expect(dependents).toHaveLength(form.includes(".p") ? 1 : 0);
    if (dependents.length) expect(dependents[0]?.ast).toEqual(p.value.expression.ast);
  }
});

it("retains the current root definition when the graph contains a saved dependency", async () => {
  const fixture = (path: string) => [
    "nui 1", 'import "./lib.nui" as lib', "point Anchor = coordinate(x: 7, y: 2)",
    "module Piece(p: point) {", "  point P = offset(from: p, dx: 1, dy: 0)", "  export { P }", "}",
    `instance Cut = Piece(p: ${path}) // keep`
  ].join("\n");
  const source = fixture("Anchor");
  const at = source.lastIndexOf("Anchor");
  const cache = new SavedDocumentArtifactCache();
  const first = await compile(source, cache);
  const ids = first.compiled.statementMap!.statementIdByStatementIndex!;
  const second = await compile(fixture("::Anchor"), cache, false, ids);
  for (const candidate of [first, second]) {
    expect(candidate.compiled.diagnostics).toEqual([]);
    const instance = candidate.compiled.moduleSemanticAnalysis?.instancesByStatementId.get(ids.get(7)!);
    expect(instance?.callee?.definitionIdentity?.documentId).toBe(rootId);
    expect(instance?.parameterBindings[0]).toMatchObject({
      parameterIndex: 0, argumentIndex: 0, value: { kind: "geometry",
        reference: { target: { kind: "sourceGeometry", statementId: ids.get(2) } }
      }
    });
  }
  expect(first.query(at + 1).expand?.newText).toBe("::Anchor");
  expect(second.query(at + 3).shorten?.newText).toBe("Anchor");
});

it.each([
  { form: "Width", direction: "expand", replacement: "::Width", local: false },
  { form: "::Width", direction: "shorten", replacement: "Width", local: false },
  { form: "Width", direction: "expand", replacement: "::Outer::Inner::Width", local: true },
  { form: "::Outer::Inner::Width", direction: "shorten", replacement: "Width", local: true }
] as const)("retains the saved callee and argument authority through named Groups: $local/$direction", async ({ form, direction, replacement, local }) => {
  const library = [
    "nui 1", "export module Piece(p: number) {", "  point Mark = coordinate(x: p, y: 0)", "  export { Mark }", "}"
  ].join("\n");
  const fixture = (operand: string) => [
    "nui 1", 'import "./lib.nui" as lib', "const Width: number = 7", "namespace Outer {", "  namespace Inner {",
    ...(local ? ["    const Width: number = 7"] : []),
    `    instance Cut = lib::Piece(p: ${operand}) // keep`, "  }", "}"
  ].join("\n");
  const text = fixture(form);
  const at = text.lastIndexOf(form);
  const cache = new SavedDocumentArtifactCache();
  const first = await compile(text, cache, false, undefined, library);
  const ids = first.compiled.statementMap!.statementIdByStatementIndex!;
  const other = await compile(fixture(replacement), cache, false, ids, library);
  const snapshot = (candidate: typeof first) => {
    expect(candidate.compiled.diagnostics).toEqual([]);
    const instance = candidate.compiled.moduleSemanticAnalysis?.instancesByStatementId.get(ids.get(local ? 6 : 5)!);
    expect(instance?.callee?.definitionIdentity?.documentId).toBe(libId);
    const slot = instance?.parameterBindings[0];
    expect(slot).toMatchObject({ argumentLabel: "p", parameterIndex: 0, argumentIndex: 0,
      value: { kind: "scalar", expression: { references: [{ target: { kind: "documentBinding", statementId: ids.get(local ? 5 : 2) } }] } }
    });
    return instance?.callee?.definitionIdentity;
  };
  expect(snapshot(other)).toEqual(snapshot(first));
  const edit = first.query(at + 1)[direction];
  expect(edit).toEqual({ from: at, to: at + form.length, expectedText: form, newText: replacement });
  expect(text.slice(0, edit!.from) + edit!.newText + text.slice(edit!.to)).toBe(fixture(replacement));
  if (local) {
    const root = await compile(fixture("::Width"), cache, false, ids, library);
    expect(root.compiled.diagnostics).toEqual([]);
    expect(root.query(fixture("::Width").lastIndexOf("::Width") + 1)).toEqual({});
  }
});

it.each([["Width", "expand", "::Width"], ["::Width", "shorten", "Width"]] as const)(
  "spells the caller argument without changing the saved callee in a verified Example: %s", async (form, direction, replacement) => {
    const library = [
      "nui 1", "export module Piece(p: number) {", "  point P = coordinate(x: p, y: 0)", "  export { P }", "}"
    ].join("\n");
    const fixture = (name: string) => [
      "nui 1", 'import "./lib.nui" as lib', "const Width: number = 7", "example {",
      `  instance Cut = lib::Piece(p: ${name}) // keep`, "}"
    ].join("\n");
    const input = fixture(form);
    const from = input.lastIndexOf(form);
    const cache = new SavedDocumentArtifactCache();
    const first = await compile(input, cache, false, undefined, library);
    const ids = first.compiled.statementMap!.statementIdByStatementIndex!;
    const second = await compile(fixture(replacement), cache, false, ids, library);
    for (const candidate of [first, second]) {
      expect(candidate.compiled.diagnostics).toEqual([]);
      const owner = candidate.compiled.moduleSemanticAnalysis?.instancesByStatementId.get(ids.get(4)!);
      expect(owner?.callee?.definitionIdentity?.documentId).toBe(libId);
      expect(owner?.parameterBindings[0]).toMatchObject({
        argumentLabel: "p", parameterIndex: 0, argumentIndex: 0,
        value: { kind: "scalar", expression: { references: [{ target: { kind: "documentBinding", statementId: ids.get(2) } }] } }
      });
    }
    const edit = first.query(from + 1)[direction];
    expect(edit).toEqual({ from, to: from + form.length, expectedText: form, newText: replacement });
    expect(input.slice(0, edit!.from) + edit!.newText + input.slice(edit!.to)).toBe(fixture(replacement));
  }
);

it("edits only the exact local export entry when the root also imports a saved Module", async () => {
  const fixture = (entry: string) => [
    "nui 1", 'import "./lib.nui" as lib', "module Local() {",
    "  point P = coordinate(x: 7, y: 2)", "  const Other: number = 9",
    `  export { ${entry}, Other } // keep`, "}", "instance Main = Local()", "instance Foreign = lib::Piece()"
  ].join("\n");
  const source = fixture("P: P");
  const from = source.indexOf("P: P");
  const cache = new SavedDocumentArtifactCache();
  const first = await compile(source, cache);
  const ids = first.compiled.statementMap!.statementIdByStatementIndex!;
  const second = await compile(fixture("P"), cache, false, ids);
  for (const candidate of [first, second]) {
    expect(candidate.compiled.diagnostics).toEqual([]);
    const local = candidate.compiled.moduleSemanticAnalysis?.definitionsByStatementId.get(ids.get(2)!);
    expect(local?.identity?.documentId).toBe(rootId);
    expect(local?.sourceExportEntries).toMatchObject([
      { entryIndex: 0, blockStatementId: ids.get(5), name: "P", targetStatementId: ids.get(3) },
      { entryIndex: 1, blockStatementId: ids.get(5), name: "Other", targetStatementId: ids.get(4) }
    ]);
  }
  const edit = first.query(from + 3).shorten;
  expect(edit).toEqual({ from, to: from + 4, expectedText: "P: P", newText: "P" });
  expect(source.slice(0, edit!.from) + edit!.newText + source.slice(edit!.to)).toBe(fixture("P"));
  expect(queryDslReferenceSpellingEdits(first.source, { ...first.compiled, moduleRuntimeContext: second.runtime }, from + 3))
    .toEqual({});
});

it("retains saved nominal type and public slot when spelling a Record-field receiver", async () => {
  const library = [
    "nui 1", "export record Packet(tag: number)", "export module Piece() {",
    "  const Data: Packet = Packet(tag: 7)", "  export { Data }", "}"
  ].join("\n");
  const fixture = (receiver: string) => [
    "nui 1", 'import "./lib.nui" as lib', "instance Cut = lib::Piece()",
    `const observed: number = ${receiver}.Data.tag // keep`
  ].join("\n");
  const cache = new SavedDocumentArtifactCache();
  const original = fixture("Cut");
  const first = await compile(original, cache, false, undefined, library);
  const ids = first.compiled.statementMap!.statementIdByStatementIndex!;
  const changed = fixture("::Cut");
  const second = await compile(changed, cache, false, ids, library);
  const snapshot = (candidate: typeof first) => {
    expect(candidate.compiled.diagnostics).toEqual([]);
    const site = candidate.compiled.moduleSemanticAnalysis?.rootScalarExpressionsByStatementId.get(ids.get(3)!);
    const field = site?.expression.references[0]?.target;
    expect(field).toMatchObject({ kind: "recordField", fieldName: "tag", field: { fieldIndex: 0 },
      record: { kind: "deferredModuleRecordExport", instanceStatementId: ids.get(2), exportName: "Data",
        exportedIdentity: { documentId: libId } }
    });
    return field?.kind === "recordField" && field.record.kind === "deferredModuleRecordExport"
      ? { record: field.record.exportedIdentity, type: field.record.typeIdentity, field: field.field } : null;
  };
  expect(snapshot(first)).not.toBeNull();
  expect(snapshot(second)).toEqual(snapshot(first));
  const from = original.lastIndexOf("Cut");
  expect(first.query(from + 1)).toEqual({ expand: { from, to: from + 3, expectedText: "Cut", newText: "::Cut" } });
  expect(second.query(from + 3)).toEqual({ shorten: { from, to: from + 5, expectedText: "::Cut", newText: "Cut" } });
  expect(queryDslReferenceSpellingEdits(first.source, { ...first.compiled, moduleRuntimeContext: second.runtime }, from + 1))
    .toEqual({});
});

it("rejects a same-byte but non-authoritative saved document across imported spelling roles",async()=>{
  const input=text("lib::Piece").replace("from:Cut.P","from: Cut.P")+"\nconst Read: number = Cut.Width";
  const {source,compiled,runtime}=await compile(input);
  const positions=[input.indexOf("lib::Piece")+1,input.indexOf("Cut.P")+1,input.indexOf("Cut.Width")+1];
  for(const position of positions)expect(queryDslReferenceSpellingEdits(source,compiled,position).expand).toBeDefined();
  const saved=runtime.documentFor(libId)!;
  const poisoned={...runtime,documentsById:new Map(runtime.documentsById).set(libId,{...saved})};
  for(const position of positions)expect(queryDslReferenceSpellingEdits(source,{...compiled,moduleRuntimeContext:poisoned},position)).toEqual({});
});

it.each([
  ["Shape",false],["Wrap",false],["Shape",true],["Wrap",true]
] as const)("#2985 saved point receiver %s, nested namespace %s",async(callee,nested)=>{
  const library=["nui 1","export module Wrap() {","instance Inner=Shape()","export { A: Inner.A }","}",
    "export module Shape() {","point A=coordinate(x:3,y:4)","export { A: A }","}"].join("\n");
  const body=[`instance Cut=lib::${callee}()`,`instance Other=lib::${callee}()`,
    "point Read=offset(from: Cut.A,dx:1,dy:0)"];
  const text=["nui 1",'import "./lib.nui" as lib',...(nested?
    ["namespace A {","namespace B {","namespace C {",...body,"}","}","}"]:body)].join("\n");
  const from=text.lastIndexOf("Cut.A");
  const expanded=nested?"::A::B::C::Cut":"::Cut";
  const cache=new SavedDocumentArtifactCache();
  const a=await compile(text,cache,false,undefined,library);
  expect(a.compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
  const edit=a.query(from+1).expand;
  expect(edit).toEqual({from,to:from+3,expectedText:"Cut",newText:expanded});
  const edited=text.slice(0,from)+expanded+text.slice(from+3);
  const b=await compile(edited,cache,false,undefined,library);
  expect(b.compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
  expect(b.query(from+expanded.length-1).shorten?.newText).toBe("Cut");
  const backing=(compiled:typeof a.compiled)=>{
    const anchor=compiled.document?.elements.find(e=>e.name==="Read"&&e.type==="offsetPoint");
    if(anchor?.type!=="offsetPoint"||anchor.fromPoint?.mode!=="reference")throw Error("missing lowered point");
    const origin=compiled.moduleMaterialization?.originByRuntimeElementId.get(anchor.fromPoint.pointId);
    const cut=compiled.moduleSemanticAnalysis?.instances.find(i=>i.name==="Cut");
    const other=compiled.moduleSemanticAnalysis?.instances.find(i=>i.name==="Other");
    expect(origin?.instancePath[0]).toBe(cut?.statementId);
    expect(origin?.instancePath[0]).not.toBe(other?.statementId);
    expect(origin?.instancePath.length).toBe(callee==="Wrap"?2:1);
    return [origin?.sourceDocumentId,origin?.sourceStatementId,origin?.moduleDefinitionStatementId];
  };
  expect(backing(b.compiled)).toEqual(backing(a.compiled));
  expect((await compile(text,cache,true,undefined,library)).query(from+1)).toEqual({});
});

it("#2985 never shortens a forwarded receiver into a different same-named instance",async()=>{
  const library=["nui 1","export module Wrap() {","instance Inner=Shape()","export { A: Inner.A }","}",
    "module Shape() {","point A=coordinate(x:3,y:4)","export { A }","}"].join("\n");
  const text=["nui 1",'import "./lib.nui" as lib',"namespace Box {","instance Cut=lib::Wrap()",
    "namespace Inner {","instance Cut=lib::Wrap()","point Read=offset(from: ::Box::Cut.A,dx:1,dy:0)","}","}"].join("\n");
  const {compiled,query}=await compile(text,new SavedDocumentArtifactCache(),false,undefined,library);
  expect(compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
  const from=text.indexOf("::Box::Cut.A");
  expect(query(from+"::Box::".length).shorten).toEqual({from,to:from+"::Box::Cut".length,expectedText:"::Box::Cut",newText:"Box::Cut"});
  expect(query(from+"::Box::Cut.".length)).toEqual({});
});

it("#2985 declines an exported immutable point that is not a concrete descendant drawable",async()=>{
  const library=["nui 1","export module Wrap() {","const A: point=coordinate(x:3,y:4)","export { A }","}"].join("\n");
  const text=["nui 1",'import "./lib.nui" as lib',"instance Cut=lib::Wrap()",
    "point Read=offset(from: Cut.A,dx:1,dy:0)"].join("\n");
  const {compiled,query}=await compile(text,new SavedDocumentArtifactCache(),false,undefined,library);
  expect(compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
  expect(query(text.indexOf("Cut.A")+1)).toEqual({});
});

it("#2985 rejects a forged terminal Module definition or occurrence path even when the public binding is unchanged",async()=>{
  const library=["nui 1","export module Wrap() {","instance Inner=Shape()","export { A: Inner.A }","}",
    "module Shape() {","point A=coordinate(x:3,y:4)","export { A }","}"].join("\n");
  const text=["nui 1",'import "./lib.nui" as lib',"instance Cut=lib::Wrap()","point Read=offset(from: Cut.A,dx:1,dy:0)"].join("\n");
  const {compiled,query,source,runtime}=await compile(text,new SavedDocumentArtifactCache(),false,undefined,library);
  const from=text.indexOf("Cut.A");
  expect(query(from+1).expand?.newText).toBe("::Cut");
  const point=compiled.document?.elements.find(e=>e.type==="offsetPoint"&&e.name==="Read");
  if(point?.type!=="offsetPoint"||point.fromPoint?.mode!=="reference")throw Error("expected lowered Read");
  const pointId=point.fromPoint.pointId,materialization=compiled.moduleMaterialization!;
  const origin=materialization.originByRuntimeElementId.get(pointId)!;
  const wrap=runtime.analysisFor(libId)?.definitions.find(d=>d.name==="Wrap");
  expect(wrap?.identity).toBeDefined();
  expect(origin.runtimeInstancePath?.length).toBe(2);
  const mutations=[
    {...origin,runtimeInstancePath:[origin.runtimeInstancePath![0]!,"fake-instance"]},
    {...origin,moduleDefinitionIdentity:wrap!.identity},
    {...origin,moduleDefinitionIdentity:wrap!.identity,moduleDefinitionStatementId:wrap!.statementId},
    {...origin,instancePath:[origin.instancePath[0]!,origin.instancePath[0]!]},
    {...origin,sourceStatementIndex:wrap!.statementIndex}
  ];
  for(const forged of mutations){
    const origins=new Map(materialization.originByRuntimeElementId);origins.set(pointId,forged);
    const invalid={...compiled,moduleMaterialization:{...materialization,originByRuntimeElementId:origins}};
    expect(queryDslReferenceSpellingEdits(source,invalid,from+1)).toEqual({});
  }
  const rootCall=compiled.moduleSemanticAnalysis?.instances.find(i=>i.name==="Cut");
  const rootEntry=[...materialization.originByRuntimeElementId].find(([,item])=>item.kind==="moduleInstance"&&item.sourceStatementId===rootCall?.statementId)!;
  const [rootElementId,rootOrigin]=rootEntry;
  const wrongRoot=new Map(materialization.originByRuntimeElementId);wrongRoot.set(rootElementId,{...rootOrigin,sourceDocumentId:otherId});
  expect(queryDslReferenceSpellingEdits(source,{...compiled,moduleMaterialization:{...materialization,originByRuntimeElementId:wrongRoot}},from+1)).toEqual({});
  const wrongIdentity=new Map(materialization.runtimeIdentityByElementId),identity=wrongIdentity.get(rootElementId)!;
  wrongIdentity.set(rootElementId,{...identity,key:"forged-root-key"});
  expect(queryDslReferenceSpellingEdits(source,{...compiled,moduleMaterialization:{...materialization,runtimeIdentityByElementId:wrongIdentity}},from+1)).toEqual({});
});
