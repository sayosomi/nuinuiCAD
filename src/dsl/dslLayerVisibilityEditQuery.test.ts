import { describe, expect, it } from "vitest";
import { compileDslDocument, compileDslLayerVisibilityCandidate, parseDslSnapshot, planDslLayerVisibilityEdit, planDslLayerVisibilityOperation } from "@nuinuicad/nui-language";

const fixture = (sourceText: string) => {
  const sourceRevision = 2310;
  const preparsed = parseDslSnapshot({ normalizedSource: sourceText.replace(/\r\n/g, "\n"), sourceRevision }, true);
  const assignedStatementIds = new Map(preparsed.statements.map((_, index) => [index, `layer-edit:${index}`]));
  const compiled = compileDslDocument(sourceText, { preparsed, assignedStatementIds, stagedRootScalarReferenceRoles: true, sourceRevision });
  expect(compiled.diagnostics).toEqual([]);
  return { sourceText, sourceRevision, compiled };
};

describe("#2310 canonical Layer visibility editing", () => {
  it("inserts a setting on the exact same-named Group declaration before its comment", () => {
    const input = fixture("nui 1\r\nlayer Ink\r\ngroup G {\r\n  layer Ink // keep\r\n}\r\n");
    const to = input.sourceText.indexOf(" // keep");
    expect(planDslLayerVisibilityEdit({ ...input, target: { kind: "declaration", statementId: "layer-edit:3" }, visible: false }))
      .toEqual({ from: to, to, expectedText: "", newText: "(visible: false)" });
  });

  it("retains explicit true and rejects a stale snapshot rather than silently changing another declaration", () => {
    const input = fixture("nui 1\r\nlayer default(visible: false) // note\r\n");
    const from = input.sourceText.indexOf("false");
    const operation = { ...input, target: { kind: "default" as const }, visible: true };
    expect(planDslLayerVisibilityEdit(operation)).toEqual({ from, to: from + 5, expectedText: "false", newText: "true" });
    expect(planDslLayerVisibilityEdit({ ...operation, sourceRevision: 2311 })).toBeNull();
    expect(planDslLayerVisibilityEdit({ ...operation, sourceText: input.sourceText.replace("note", "edit") })).toBeNull();
  });
});

it("#2310 changes one terminal alias literal, not either reference; computed controls are read-only", () => {
  const input = fixture([
    "nui 1", "const Flag: boolean = false // retain", "const Alias: boolean = Flag",
    "const OtherAlias: boolean = Flag", "const Derived: boolean = !Flag",
    "layer Guide(visible: Alias)", "layer Spare(visible: OtherAlias)", "layer ReadOnly(visible: Derived)"
  ].join("\r\n"));
  const from = input.sourceText.indexOf("false");
  for (const id of ["layer-edit:5", "layer-edit:6"]) {
    expect(planDslLayerVisibilityEdit({ ...input, target: { kind: "declaration", statementId: id }, visible: true }))
      .toEqual({ from, to: from + 5, expectedText: "false", newText: "true" });
  }
  expect(planDslLayerVisibilityEdit({ ...input,
    target: { kind: "declaration", statementId: "layer-edit:7" }, visible: true
  })).toBeNull();
});

it("#2310 sets and resets a proven public override without touching the definition, peer instance, or trailing comment", () => {
  const header = [
    "nui 1", "module Piece() {", "  layer Ink(visible: true)",
    "  export { layer Public: layer Ink }", "}",
    "instance A = Piece()", "instance B = Piece()"
  ];
  const input = fixture(header.join("\r\n") + "\r\n");
  const slot = input.compiled.document!.sourcePublicLayerVisibilitySlots![0]!;
  const target = { ...slot, kind: "public" as const };
  expect(planDslLayerVisibilityEdit({ ...input, target, visible: false })).toEqual({
    from: input.sourceText.length, to: input.sourceText.length, expectedText: "", newText: "layer ::A.Public(visible: false)\r\n"
  });
  const existing = fixture([...header, "layer A.Public(visible: false) // keep"].join("\r\n") + "\r\n");
  const edit = planDslLayerVisibilityEdit({ ...existing, target, visible: true, resetToDefault: true });
  expect(edit).not.toBeNull();
  const next = existing.sourceText.slice(0, edit!.from) + edit!.newText + existing.sourceText.slice(edit!.to);
  expect(next).toBe(header.join("\r\n") + "\r\n // keep\r\n");
  expect(planDslLayerVisibilityEdit({ ...existing, target: { ...target, layerStatementId: "bogus" }, visible: true })).toBeNull();
});

it.each([
  ["gate: true", "gate: false"], ["gate: Flag", "gate: Flag"], ["", "gate: false"]
])("#2310 edits an explicit/default caller parameter without rewriting the Module: %s", (args, expected) => {
  const input = fixture([
    "nui 1", "const Flag: boolean = true", "module Piece(gate: boolean = true) {",
    "  layer Ink(visible: gate)", "  export { layer Public: layer Ink }", "}",
    `instance A = Piece(${args})`, "instance B = Piece()"
  ].join("\r\n"));
  const target = { ...input.compiled.document!.sourcePublicLayerVisibilitySlots![0]!, kind: "public" as const };
  const edit = planDslLayerVisibilityEdit({ ...input, target, visible: false });
  expect(edit).not.toBeNull();
  const next = input.sourceText.slice(0, edit!.from) + edit!.newText + input.sourceText.slice(edit!.to);
  expect(next).toContain(`instance A = Piece(${expected})\r\ninstance B = Piece()`);
  expect(next).toContain("module Piece(gate: boolean = true)");
  expect(next).toContain(args === "gate: Flag" ? "const Flag: boolean = false" : "const Flag: boolean = true");
});

it("#2310 recompiles an added caller override against the exact in-memory saved graph", async () => {
  const { buildMultiDocumentImportGraph, analyzeMultiDocumentModuleSemantics, documentIdFromHost,
    moduleDeclarationContributor, savedSourceFingerprintFromHost } = await import("@nuinuicad/nui-language/workspace");
  const { createModuleRuntimeContext, compileDslLayerVisibilityCandidate } = await import("@nuinuicad/nui-language");
  const rootId = documentIdFromHost("planner-root");
  const libraryId = documentIdFromHost("planner-library");
  const root = ["nui 1", 'import "./piece.nui" as lib', "instance A = lib::Piece()", "instance B = lib::Piece()"].join("\n");
  const saved = ["nui 1", "export module Piece(gate: boolean = true) {", "  const Show: boolean = true",
    "  layer Ink(visible: Show)", "  layer Spare(visible: Show)", "  layer Private(visible: Show)",
    "  const Alias: boolean = gate", "  layer ViaAlias(visible: Alias)", "  layer Direct(visible: gate)",
    "  export { layer Public: layer Ink, layer Other: layer Spare, layer ViaAlias: layer ViaAlias, layer Direct: layer Direct }", "}"].join("\n");
  const savedFingerprint = savedSourceFingerprintFromHost("sha256:planner-library");
  const graph = await buildMultiDocumentImportGraph({
    root: { kind: "root-current", documentId: rootId, normalizedSource: root, sourceRevision: 8 },
    declarationContributors: [moduleDeclarationContributor],
    loader: { async loadSavedDependency(importer, path) {
      return importer === rootId && path === "./piece.nui" ? { status: "loaded", snapshot: {
        kind: "dependency-saved", documentId: libraryId, normalizedSource: saved, savedSourceFingerprint: savedFingerprint
      } } : { status: "failed", reason: "missing" };
    } }
  });
  expect(graph.valid).toBe(true);
  const artifact = graph.nodes.get(rootId)!.artifact;
  const compiled = compileDslDocument(root, { preparsed: artifact.parsed, assignedStatementIds: artifact.statementIdByStatementIndex,
    moduleRuntimeContext: createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph)), sourceRevision: 8 });
  const slots = compiled.document!.sourcePublicLayerVisibilitySlots!;
  const { projectCanvasLayerPresentation } = await import("../model/canvasLayerPresentation");
  const { planDslLayerVisibilityOperation } = await import("@nuinuicad/nui-language");
  const { moduleScalarBindingIdFor } = await import("@nuinuicad/nui-language");
  const definition = compiled.moduleRuntimeContext!.documentsById.get(libraryId)!;
  const definitionId = definition.statementIdByStatementIndex.get(1)!;
  const controlId = definition.statementIdByStatementIndex.get(2)!;
  const expectedControlOffset = saved.indexOf("Show:");
  const targetsByName = new Map(slots.map(slot => [slot.reference, slot]));
  const a = [targetsByName.get("::A.Public")!, targetsByName.get("::A.Other")!];
  const b = [targetsByName.get("::B.Public")!, targetsByName.get("::B.Other")!];
  const [alias, direct] = ["::A.ViaAlias", "::A.Direct"].map(name => targetsByName.get(name)!);
  expect(alias!.callerParameter?.name).toBe("gate");
  expect(alias!.callerParameter).toEqual(direct!.callerParameter);
  const changeCallerDefault = { targets: [alias!, direct!].map(slot => ({ ...slot, kind: "public" as const })), visible: false };
  const callerPlan = planDslLayerVisibilityOperation({ sourceText: root, sourceRevision: 8,
    compiled, operation: changeCallerDefault });
  expect(callerPlan?.edits).toHaveLength(1);
  expect(callerPlan?.sourceText).toBe(root.replace("A = lib::Piece()", "A = lib::Piece(gate: false)"));
  const callerEdit = await compileDslLayerVisibilityCandidate(callerPlan!.sourceText, compiled, {
    priorSourceText: root, operation: changeCallerDefault
  });
  expect(callerEdit?.document?.sourcePublicLayerVisibilityConfigurations).toBeUndefined();
  const { layers } = projectCanvasLayerPresentation({
    compiledDocument: compiled, elements: compiled.document!.elements, sourceVisibility: true,
    evaluation: { computedGeometry: new Map(), errors: [], warnings: [],
      computedScalarBindings: new Map([a[0]!, b[0]!].map(slot => [
      moduleScalarBindingIdFor(slot.instancePath, definitionId, controlId), { status: "ok", type: { kind: "boolean" }, value: { kind: "boolean", value: true } }
    ])) }
  });
  const group = (label: string) => layers.find(row => row.label === label)?.sourceGroup;
  expect(group("::A.Public")).toMatchObject({ name: "Show", sourceOffset: expectedControlOffset });
  expect(group("::A.Public")?.bindingId).toBe(group("::A.Other")?.bindingId);
  expect(group("::B.Public")?.bindingId).toBe(group("::B.Other")?.bindingId);
  expect(group("::B.Public")?.bindingId).not.toBe(group("::A.Public")?.bindingId);
  const operation = planDslLayerVisibilityOperation({
    sourceText: root, sourceRevision: 8, compiled,
    operation: { targets: a.map(slot => ({ ...slot, kind: "public" })), visible: false }
  });
  expect(operation?.edits).toHaveLength(1);
  expect(operation?.sourceText).toBe(root + "\nlayer ::A.Public(visible: false)\nlayer ::A.Other(visible: false)\n");
  const requested = { targets: a.map(slot => ({ ...slot, kind: "public" as const })), visible: false };
  const candidate = await compileDslLayerVisibilityCandidate(operation!.sourceText, compiled, {
    priorSourceText: root, operation: requested
  });
  for (const wrong of [
    operation!.sourceText.replace("::A.Other", "::B.Other"),
    operation!.sourceText.replace("::A.Other(visible: false)", "::A.Other(visible: true)")
  ]) {
    expect(await compileDslLayerVisibilityCandidate(wrong, compiled, { priorSourceText: root, operation: requested })).toBeNull();
  }
  expect(candidate?.diagnostics).toEqual([]);
  expect(candidate?.moduleRuntimeContext?.graph.dependencyFingerprints.get(libraryId)).toBe(savedFingerprint);
  expect(candidate?.document?.sourcePublicLayerVisibilityConfigurations).toMatchObject(a.map(slot => ({
    instancePath: slot.instancePath, definitionDocumentId: libraryId, layerStatementId: slot.layerStatementId
  })));
  expect(candidate?.document?.sourcePublicLayerVisibilitySlots).toEqual(slots);
});

it.each(["\n", "\r\n"])("#2310 removes multiline override tokens but preserves comments and exact line endings", eol => {
  const header = [
    "nui 1", "module Piece() {", "  layer Ink(visible: true)",
    "  export { layer Public: layer Ink }", "}",
    "instance A = Piece()", "instance B = Piece()"
  ];
  const sourceText = [...header, "layer A.Public( // comment A", "  visible: false // comment B", ") // comment C",
    "layer B.Public(visible: false)", ""].join(eol);
  const input = fixture(sourceText);
  const target = input.compiled.document!.sourcePublicLayerVisibilitySlots!.find(row => row.reference === "::A.Public")!;
  const edit = planDslLayerVisibilityEdit({ ...input, target: { ...target, kind: "public" },
    visible: true, resetToDefault: true });
  expect(edit).not.toBeNull();
  const actual = sourceText.slice(0, edit!.from) + edit!.newText + sourceText.slice(edit!.to);
  expect(actual).toBe([...header, " // comment A", "   // comment B", " // comment C",
    "layer B.Public(visible: false)", ""].join(eol));
  expect(fixture(actual).compiled.document!.sourcePublicLayerVisibilityConfigurations?.map(c => c.reference))
    .toEqual(["B.Public"]);
});

it("#2310 a checked Module-local alias shares the caller argument instead of creating an override", async () => {
  const { planDslLayerVisibilityOperation } = await import("@nuinuicad/nui-language");
  const input = fixture([
    "nui 1", "module Piece(gate: boolean) {", "  const First: boolean = gate",
    "  const Second: boolean = First", "  layer ViaAlias(visible: Second)", "  layer Direct(visible: gate)",
    "  export { layer ViaAlias: layer ViaAlias, layer Direct: layer Direct }", "}",
    "instance A = Piece(gate: true)", "instance B = Piece(gate: true)"
  ].join("\n"));
  const slots = input.compiled.document!.sourcePublicLayerVisibilitySlots!;
  const caller = slots.filter(slot => slot.reference.startsWith("::A."));
  expect(caller).toHaveLength(2);
  expect(caller[0]!.callerParameter?.name).toBe("gate");
  expect(caller[0]!.callerParameter).toEqual(caller[1]!.callerParameter);
  const operation = planDslLayerVisibilityOperation({ ...input, operation: { targets: caller.map(slot => ({ ...slot, kind: "public" })),
    visible: false } });
  expect(operation?.edits).toHaveLength(1);
  expect(operation?.sourceText).toBe(input.sourceText.replace("A = Piece(gate: true)", "A = Piece(gate: false)"));
});

it("#2310 edits, resets, and restores only a public Layer in its authored example", async () => {
  const source = [
    "nui 1", "module Piece() {", "  layer Ink(visible: true)",
    "  export { layer Public: layer Ink }", "}",
    "instance A = Piece()", "layer A.Public(visible: true) // root control",
    "example {", "  instance A = Piece()", "  layer A.Public(visible: false) // example control", "}"
  ].join("\r\n") + "\r\n";
  const input = fixture(source);
  const configured = input.compiled.document?.sourcePublicLayerVisibilityConfigurations;
  expect(configured).toHaveLength(2);
  const slot = input.compiled.document?.sourcePublicLayerVisibilitySlots?.find(entry => entry.reference === "A.Public");
  const ordinary = input.compiled.document?.sourcePublicLayerVisibilitySlots?.find(entry => entry.reference === "::A.Public");
  if (!slot || !ordinary) throw new Error("Expected independent root and example slots");
  expect(slot.instancePath).not.toEqual(ordinary.instancePath);
  const target = { kind: "public" as const, ...slot };
  const toggle = { targets: [target], visible: true };
  const expected = source.replace("visible: false) // example", "visible: true) // example");
  const toggled = planDslLayerVisibilityOperation({ ...input, operation: toggle });
  expect(toggled?.sourceText).toBe(expected);
  expect(await compileDslLayerVisibilityCandidate(expected, input.compiled, { priorSourceText: source, operation: toggle }))
    .not.toBeNull();
  expect(planDslLayerVisibilityEdit({ ...input, target: { ...target, reference: "::A.Public" }, visible: true })).toBeNull();
  expect(planDslLayerVisibilityEdit({ ...input, target: { ...target, instancePath: [] }, visible: true })).toBeNull();

  const reset = { ...toggle, resetToDefault: true };
  const resetPlan = planDslLayerVisibilityOperation({ ...input, operation: reset });
  const resetText = source.replace("  layer A.Public(visible: false)", "  ");
  expect(resetPlan?.sourceText).toBe(resetText);
  const resetCompiled = await compileDslLayerVisibilityCandidate(resetText, input.compiled, {
    priorSourceText: source, operation: reset
  });
  if (!resetCompiled) throw new Error("Expected verified example reset");
  expect(resetCompiled.document?.sourcePublicLayerVisibilityConfigurations).toHaveLength(1);
  const reapply = { targets: [target], visible: false };
  const reapplyPlan = planDslLayerVisibilityOperation({ sourceText: resetText,
    sourceRevision: input.sourceRevision + 1, compiled: resetCompiled, operation: reapply });
  const end = resetText.lastIndexOf("}\r\n");
  expect(reapplyPlan?.sourceText).toBe(resetText.slice(0, end) + "  layer A.Public(visible: false)\r\n" + resetText.slice(end));
  expect(await compileDslLayerVisibilityCandidate(reapplyPlan!.sourceText, resetCompiled, { priorSourceText: resetText, operation: reapply }))
    .not.toBeNull();
});

it("#2310 atomically adds and restores both public settings of an example-local shared control", async () => {
  const sourceText = [
    "nui 1", "module Piece() {", "  const Show: boolean = true",
    "  layer Ink(visible: Show)", "  layer Spare(visible: Show)", "  layer Private(visible: Show)",
    "  export { layer Public: layer Ink, layer Other: layer Spare }", "}",
    "instance A = Piece()", "layer A.Public(visible: true) // root control",
    "example {", "  instance A = Piece()", "  instance Peer = Piece()", "} // keep close",
    "layer Tail(visible: true)", ""
  ].join("\r\n");
  const input = fixture(sourceText);
  const slots = input.compiled.document!.sourcePublicLayerVisibilitySlots!;
  const targets = ["A.Public", "A.Other"].map(reference => {
    const slot = slots.find(row => row.reference === reference);
    if (!slot) throw new Error("Missing exact example slot: " + reference);
    return { ...slot, kind: "public" as const };
  });
  expect(targets[0]!.instancePath).toEqual(targets[1]!.instancePath);
  expect(targets[0]!.instancePath).not.toEqual(slots.find(row => row.reference === "::A.Public")?.instancePath);
  expect(slots.some(slot => slot.reference.endsWith(".Private"))).toBe(false);
  const operation = { targets, visible: false };
  const from = sourceText.indexOf("} // keep close");
  const newText = "  layer A.Public(visible: false)\r\n  layer A.Other(visible: false)\r\n";
  const next = sourceText.slice(0, from) + newText + sourceText.slice(from);
  expect(planDslLayerVisibilityOperation({ ...input, operation })).toEqual({
    edits: [{ from, to: from, expectedText: "", newText }], sourceText: next
  });
  const candidate = await compileDslLayerVisibilityCandidate(next, input.compiled, { priorSourceText: sourceText, operation });
  if (!candidate) throw new Error("Expected verified grouped candidate");
  const configured = candidate.document!.sourcePublicLayerVisibilityConfigurations!;
  expect(configured.map(row => row.reference)).toEqual(["A.Public", "A.Public", "A.Other"]);
  for (const [index, row] of configured.slice(1).entries()) {
    expect(row).toMatchObject({ instancePath: targets[index]!.instancePath, layerStatementId: targets[index]!.layerStatementId });
  }
  expect(await compileDslLayerVisibilityCandidate(next.replace("layer A.Other(visible: false)", "layer Peer.Other(visible: false)"),
    input.compiled, { priorSourceText: sourceText, operation })).toBeNull();
  expect(planDslLayerVisibilityOperation({ ...input, operation: { ...operation,
    targets: [targets[0]!, { ...targets[1]!, instancePath: [] }]
  } })).toBeNull();
  const reset = { ...operation, visible: true, resetToDefault: true };
  const resetText = next.replace("layer A.Public(visible: false)", "").replace("layer A.Other(visible: false)", "");
  const resetPlan = planDslLayerVisibilityOperation({ sourceText: next, sourceRevision: input.sourceRevision + 1,
    compiled: candidate, operation: reset });
  expect(resetPlan?.sourceText).toBe(resetText);
  const resetCandidate = await compileDslLayerVisibilityCandidate(resetText, candidate, { priorSourceText: next, operation: reset });
  if (!resetCandidate) throw new Error("Expected verified grouped reset");
  expect(resetCandidate.document!.sourcePublicLayerVisibilityConfigurations).toEqual([configured[0]]);
  const reapply = planDslLayerVisibilityOperation({ sourceText: resetText, sourceRevision: input.sourceRevision + 2,
    compiled: resetCandidate, operation });
  expect(reapply?.edits).toEqual([{ from: resetText.indexOf("} // keep close"), to: resetText.indexOf("} // keep close"), expectedText: "", newText }]);
  expect(await compileDslLayerVisibilityCandidate(reapply!.sourceText, resetCandidate, { priorSourceText: resetText, operation })).not.toBeNull();
});

it.each(["\n", "\r\n"])("#2403 proves exact named setting edits (%j)", async eol => {
  const source = ["nui 1", "layer Seam", "layer default(visible: false)",
    "layer all seam(visible: true)", "point Mark in Seam = coordinate(x: 2, y: 3)"].join(eol);
  const target = { kind: "name", name: "Seam" } as const;
  const apply = async (text: string, visible: boolean, resetToDefault = false) => {
    const input = fixture(text);
    const operation = { targets: [target], visible, resetToDefault };
    const plan = planDslLayerVisibilityOperation({ ...input, operation });
    expect(plan?.edits).toHaveLength(1);
    const proof = await compileDslLayerVisibilityCandidate(plan!.sourceText, input.compiled, {
      priorSourceText: text, operation
    });
    expect(proof?.diagnostics).toEqual([]);
    expect(proof?.sourceLexicalNamespace?.layerDeclarations.map(layer => layer.name)).toEqual(["Seam"]);
    return plan!.sourceText;
  };
  const added = await apply(source, false);
  expect(added).toBe(source + eol + "layer all Seam(visible: false)" + eol);
  const commented = added.replace("Seam(visible: false)", "Seam(visible: false) // retained");
  const changed = await apply(commented, true);
  expect(changed).toBe(commented.replace("Seam(visible: false)", "Seam(visible: true)"));
  expect(await apply(changed, true, true)).toBe(source + eol + " // retained" + eol);

  const input = fixture(source);
  const operation = { targets: [target], visible: false };
  expect(planDslLayerVisibilityOperation({ ...input, sourceRevision: 55, operation })).toBeNull();
  expect(planDslLayerVisibilityOperation({ ...input, operation: {
    ...operation, targets: [target, { kind: "default" }]
  } })).toBeNull();
  expect(planDslLayerVisibilityOperation({ ...input, operation: { ...operation, resetToDefault: true } })).toBeNull();
  expect(await compileDslLayerVisibilityCandidate(added.replace("seam(visible: true)", "seam(visible: false)"),
    input.compiled, { priorSourceText: source, operation })).toBeNull();
});
