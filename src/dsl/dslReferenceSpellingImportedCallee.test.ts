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
  "nui 1", 'import "./lib.nui" as lib', "group G {", "  const values: number[] = [1, 7]",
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
    "group G {", "  instance Cut = lib::Piece()", "}", "instance Decoy = other::Piece()",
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
