import { describe, expect, it } from "vitest";
import {
  compileDslDocument,
  parseDslSnapshot,
  type CadElement
} from "@nuinuicad/nui-language";
import type { EvaluationResult } from "../types/geometry";
import {
  canvasLayerSourceDocumentFor,
  canvasLayerVisibleElementIds,
  projectCanvasLayerPresentation,
  type CanvasLayerMaterialization
} from "./canvasLayerPresentation";

const compile = (source: string, identityPrefix = "test", authored?: true) => {
  const parsed = parseDslSnapshot({ normalizedSource: source, sourceRevision: 0 }, authored);
  const ids = new Map(parsed.statements.map((_, index) => [index, `${identityPrefix}:statement:${index}`] as const));
  return compileDslDocument(source, {
    preparsed: parsed,
    stagedRootScalarReferenceRoles: authored,
    assignedStatementIds: ids,
    assignedElementIds: ids
  });
};

const emptyEvaluation = (patch: Partial<EvaluationResult> = {}): EvaluationResult => ({
  computedGeometry: new Map(),
  errors: [],
  warnings: [],
  ...patch
});

const pointElement = (id: string): CadElement => ({
  id,
  name: id,
  type: "freePoint",
  activity: "visible",
  x: 0,
  y: 0
});

describe("Canvas layer presentation projection", () => {
  it("projects same-name lexical declarations to one Canvas toggle while preserving their source identities", () => {
    const compiled = compile([
      "nui 1",
      "layer seams",
      "layer empty",
      "point Plain = coordinate(x: 0, y: 0)",
      "point ExplicitDefault in default = coordinate(x: 0, y: 1)",
      "namespace Front {",
      "  layer seams",
      "  point FrontPoint in seams = coordinate(x: 1, y: 0)",
      "}",
      "namespace Back {",
      "  layer seams",
      "  point BackPoint in seams = coordinate(x: 2, y: 0)",
      "}"
    ].join("\n"));
    expect(compiled.document).not.toBeNull();
    const presentation = projectCanvasLayerPresentation({
      compiledDocument: compiled,
      elements: compiled.document!.elements,
      evaluation: emptyEvaluation()
    });
    const idForName = (name: string) => compiled.document!.elements.find((element) => element.name === name)!.id;

    const seams = presentation.layers.filter((layer) => layer.name === "seams");
    expect(presentation.layers.map((layer) => layer.name)).toEqual(["default", "seams", "empty"]);
    expect(seams).toHaveLength(1);
    expect(seams[0]?.label).toBe("seams");
    expect((compiled.document!.sourceLayerDeclarations ?? [])
      .filter((declaration) => declaration.name === "seams")
      .map((declaration) => declaration.identity)).toHaveLength(3);
    expect(presentation.layerIdByElementId.get(idForName("Plain"))).toBe("source-layer:builtin:default");
    expect(presentation.layerIdByElementId.get(idForName("ExplicitDefault"))).toBe("source-layer:builtin:default");

    const hiddenFront = new Set([seams[0]!.id]);
    const hiddenPresentation = projectCanvasLayerPresentation({
      compiledDocument: compiled,
      elements: compiled.document!.elements,
      evaluation: emptyEvaluation(),
      hiddenLayerIds: hiddenFront
    });
    const plainId = idForName("Plain");
    const explicitDefaultId = idForName("ExplicitDefault");
    const frontId = idForName("FrontPoint");
    const backId = idForName("BackPoint");
    expect(canvasLayerVisibleElementIds(new Set([plainId, explicitDefaultId, frontId, backId]), hiddenPresentation)).toEqual(
      new Set([plainId, explicitDefaultId])
    );
  });

  it("shares one declaration toggle across repeated Module bodies while retaining distinct runtime IDs", () => {
    const compiled = compile([
      "nui 1",
      "module Pattern() {",
      "  layer seam",
      "  point Mark in seam = coordinate(x: 2, y: 3)",
      "}",
      "instance First = Pattern()",
      "instance Second = Pattern()"
    ].join("\n"));
    const markIndex = compiled.statements.findIndex((statement) => statement.kind === "element" && statement.name === "Mark");
    const markStatementId = `test:statement:${markIndex}`;
    const materialization = compiled.moduleMaterialization;
    expect(materialization).toBeDefined();
    const runtimeIds = [...materialization!.originByRuntimeElementId.entries()]
      .filter(([, origin]) => origin.kind === "moduleBody" && origin.sourceStatementId === markStatementId)
      .map(([runtimeId]) => runtimeId);
    expect(runtimeIds).toHaveLength(2);
    expect(new Set(runtimeIds).size).toBe(2);

    const presentation = projectCanvasLayerPresentation({
      compiledDocument: compiled,
      moduleMaterialization: materialization,
      elements: runtimeIds.map(pointElement),
      evaluation: emptyEvaluation()
    });
    const layerIds = runtimeIds.map((runtimeId) => presentation.layerIdByElementId.get(runtimeId));
    expect(layerIds[0]).toBe(layerIds[1]);
    expect(layerIds[0]).toBe(presentation.layers.find((layer) => layer.name === "seam")?.id);
  });

  it("inherits layer membership for evaluator-generated for-group occurrences", () => {
    const compiled = compile([
      "nui 1",
      "layer pattern",
      "point Template in pattern = coordinate(x: 0, y: 0)"
    ].join("\n"));
    const generatedEvaluation = emptyEvaluation({
      forGroupGeneratedRows: [{
        forGroupId: "loop",
        templateElementId: compiled.document!.elements.find((element) => element.name === "Template")!.id,
        generatedElementId: "runtime-template-occurrence-0",
        iterationIndex: 0,
        occurrencePath: [],
        variableName: "i",
        variableValue: 0,
        elementName: "Template",
        elementType: "freePoint"
      }]
    });
    const presentation = projectCanvasLayerPresentation({
      compiledDocument: compiled,
      elements: compiled.document!.elements,
      evaluation: generatedEvaluation
    });
    const templateId = compiled.document!.elements.find((element) => element.name === "Template")!.id;
    expect(presentation.layerIdByElementId.get("runtime-template-occurrence-0")).toBe(
      presentation.layerIdByElementId.get(templateId)
    );
    const patternLayer = presentation.layers.find((layer) => layer.name === "pattern")!;
    expect(canvasLayerVisibleElementIds(
      new Set([templateId, "runtime-template-occurrence-0"]),
      { ...presentation, hiddenLayerIds: new Set([patternLayer.id]) }
    )).toEqual(new Set());
  });

  it("keeps the visibility key for the same exact layer name across source identity reconciliation", () => {
    const before = compile("nui 1\nlayer seams\npoint A in seams = coordinate(x: 0, y: 0)", "identity-before");
    const after = compile("nui 1\n// harmless edit\nlayer seams\npoint A in seams = coordinate(x: 0, y: 0)", "identity-after");
    const beforePresentation = projectCanvasLayerPresentation({
      compiledDocument: before,
      elements: before.document!.elements,
      evaluation: emptyEvaluation()
    });
    const oldLayer = beforePresentation.layers.find((layer) => layer.name === "seams")!;
    expect(before.document!.sourceLayerDeclarations?.find((declaration) => declaration.name === "seams")?.identity)
      .not.toBe(after.document!.sourceLayerDeclarations?.find((declaration) => declaration.name === "seams")?.identity);
    const afterPresentation = projectCanvasLayerPresentation({
      compiledDocument: after,
      elements: after.document!.elements,
      evaluation: emptyEvaluation(),
      hiddenLayerIds: new Set([oldLayer.id])
    });
    const reconciledLayer = afterPresentation.layers.find((layer) => layer.name === "seams")!;

    expect(reconciledLayer.id).toBe(oldLayer.id);
    expect(afterPresentation.hiddenLayerIds.has(reconciledLayer.id)).toBe(true);
    expect(canvasLayerVisibleElementIds(
      new Set([after.document!.elements.find((element) => element.name === "A")!.id]),
      afterPresentation
    )).toEqual(new Set());
  });

  it("uses document-qualified imported provenance and fails closed when that source mapping is absent", () => {
    const root = compile("nui 1");
    const imported = compile([
      "nui 1",
      "layer importedSeam",
      "point ImportedMark in importedSeam = coordinate(x: 1, y: 2)"
    ].join("\n"));
    const importedStatementIndex = imported.statements.findIndex((statement) =>
      statement.kind === "element" && statement.name === "ImportedMark"
    );
    const importedStatementId = `test:statement:${importedStatementIndex}`;
    const importedDocumentId = "file:///workspace/pattern-library.nui";
    const importedSource = canvasLayerSourceDocumentFor({
      documentId: importedDocumentId,
      sourceLexicalNamespace: imported.sourceLexicalNamespace!,
      statements: imported.statements
    });
    const moduleMaterialization = {
      rootDocumentId: "file:///workspace/root.nui",
      originByRuntimeElementId: new Map([[
        "runtime-imported-mark",
        {
          kind: "moduleBody",
          sourceStatementId: importedStatementId,
          sourceDocumentId: importedDocumentId
        }
      ]])
    } as unknown as CanvasLayerMaterialization;
    const projection = projectCanvasLayerPresentation({
      compiledDocument: root,
      sourceDocuments: [importedSource],
      moduleMaterialization,
      elements: [pointElement("runtime-imported-mark")],
      evaluation: emptyEvaluation()
    });
    const importedLayerId = projection.layerIdByElementId.get("runtime-imported-mark");
    expect(importedLayerId).toBeDefined();
    expect(importedLayerId).toBe("canvas-layer-name:\"importedSeam\"");
    expect(canvasLayerVisibleElementIds(
      new Set(["runtime-imported-mark"]),
      { ...projection, hiddenLayerIds: new Set([importedLayerId!]) }
    )).toEqual(new Set());

    const missingSourceProjection = projectCanvasLayerPresentation({
      compiledDocument: root,
      moduleMaterialization,
      elements: [pointElement("runtime-imported-mark")],
      evaluation: emptyEvaluation()
    });
    expect(missingSourceProjection.unmappedModuleDrawableIds.has("runtime-imported-mark")).toBe(true);
    expect(canvasLayerVisibleElementIds(new Set(["runtime-imported-mark"]), missingSourceProjection)).toEqual(new Set());
  });

  it("keeps graph root memberships authoritative over stale last-good metadata with colliding local identities", () => {
    const root = compile([
      "nui 1",
      "layer shared",
      "point RootMark in shared = coordinate(x: 0, y: 0)",
      "point RootDefault = coordinate(x: 0, y: 1)"
    ].join("\n"), "same");
    const imported = compile([
      "nui 1",
      "layer imported",
      "point Mark in imported = coordinate(x: 1, y: 0)"
    ].join("\n"), "same");
    const rootDocumentId = "file:///workspace/root.nui";
    const importedDocumentId = "file:///workspace/library.nui";
    const rootSource = canvasLayerSourceDocumentFor({
      documentId: rootDocumentId,
      sourceLexicalNamespace: root.sourceLexicalNamespace!,
      statements: root.statements,
      document: root.document
    });
    const importedSource = canvasLayerSourceDocumentFor({
      documentId: importedDocumentId,
      sourceLexicalNamespace: imported.sourceLexicalNamespace!,
      statements: imported.statements
    });
    const collidingLocalIdentity = "same:statement:2";
    const staleLastGood = compile([
      "nui 1",
      "layer previous_last_good",
      "point Old = coordinate(x: 9, y: 9)"
    ].join("\n"), "stale");
    const materialization = {
      rootDocumentId,
      originByRuntimeElementId: new Map([
        ["runtime-imported", {
          kind: "moduleBody",
          sourceStatementId: collidingLocalIdentity,
          sourceDocumentId: importedDocumentId,
          instancePath: ["instance"]
        }],
        ["runtime-unmapped", {
          kind: "moduleBody",
          sourceStatementId: collidingLocalIdentity,
          sourceDocumentId: "file:///workspace/missing.nui",
          instancePath: ["instance"]
        }]
      ])
    } as unknown as CanvasLayerMaterialization;
    const rootMarkId = root.document!.elements.find((element) => element.name === "RootMark")!.id;
    const rootDefaultId = root.document!.elements.find((element) => element.name === "RootDefault")!.id;
    const presentation = projectCanvasLayerPresentation({
      compiledDocument: staleLastGood,
      sourceDocuments: [rootSource, importedSource],
      moduleMaterialization: materialization,
      elements: [
        ...root.document!.elements,
        pointElement("runtime-imported"),
        pointElement("runtime-unmapped")
      ],
      evaluation: emptyEvaluation()
    });
    const sharedLayer = presentation.layers.find((layer) => layer.name === "shared")!;
    const importedLayer = presentation.layers.find((layer) => layer.name === "imported")!;

    expect(presentation.layers.map((layer) => layer.name)).toEqual(["default", "shared", "imported"]);
    expect(rootSource.membershipsBySourceStatementId.map(([identity]) => identity)).toContain(collidingLocalIdentity);
    expect(importedSource.membershipsBySourceStatementId.map(([identity]) => identity)).toContain(collidingLocalIdentity);
    expect(presentation.layerIdByElementId.get(rootMarkId)).toBe(sharedLayer.id);
    expect(presentation.layerIdByElementId.get(rootDefaultId)).toBe("source-layer:builtin:default");
    expect(presentation.layerIdByElementId.get("runtime-imported")).toBe(importedLayer.id);
    expect(presentation.unmappedModuleDrawableIds.has("runtime-unmapped")).toBe(true);
    expect(canvasLayerVisibleElementIds(new Set([
      rootMarkId,
      rootDefaultId,
      "runtime-imported",
      "runtime-unmapped"
    ]), { ...presentation, hiddenLayerIds: new Set([sharedLayer.id]) })).toEqual(new Set([
      rootDefaultId,
      "runtime-imported"
    ]));
    expect(canvasLayerVisibleElementIds(new Set(["runtime-imported", "runtime-unmapped"]), {
      ...presentation,
      hiddenLayerIds: new Set([importedLayer.id])
    })).toEqual(new Set());
  });

  it("aggregates imported and Module occurrences by exact name without merging runtime identities", () => {
    const root = compile([
      "nui 1",
      "layer draft",
      "namespace Front {",
      "  layer draft",
      "  point FrontPoint in draft = coordinate(x: 1, y: 0)",
      "}",
      "namespace Back {",
      "  layer draft",
      "  point BackPoint in draft = coordinate(x: -1, y: 0)",
      "}",
      "module Pattern() {",
      "  layer draft",
      "  point Mark in draft = coordinate(x: 2, y: 0)",
      "}",
      "instance First = Pattern()",
      "instance Second = Pattern()",
      "layer Draft",
      "layer empty"
    ].join("\n"));
    const imported = compile("nui 1\nlayer draft\npoint Imported in draft = coordinate(x: 3, y: 0)");
    const importedDocumentId = "file:///workspace/library.nui";
    const importedSource = canvasLayerSourceDocumentFor({
      documentId: importedDocumentId,
      sourceLexicalNamespace: imported.sourceLexicalNamespace!,
      statements: imported.statements,
      document: imported.document
    });
    const markIndex = root.statements.findIndex((statement) => statement.kind === "element" && statement.name === "Mark");
    const markStatementId = `test:statement:${markIndex}`;
    const instanceRuntimeIds = [...root.moduleMaterialization!.originByRuntimeElementId.entries()]
      .filter(([, origin]) => origin.kind === "moduleBody" && origin.sourceStatementId === markStatementId)
      .map(([runtimeId]) => runtimeId);
    const importedStatementIndex = imported.statements.findIndex((statement) =>
      statement.kind === "element" && statement.name === "Imported"
    );
    const importedStatementId = `test:statement:${importedStatementIndex}`;
    const moduleOrigins: Array<readonly [string, {
      kind: "moduleBody";
      sourceStatementId: string;
      sourceDocumentId?: string;
    }]> = [
      ...instanceRuntimeIds.map((runtimeId) => [runtimeId, {
        kind: "moduleBody",
        sourceStatementId: markStatementId
      }] as const),
      ["runtime-imported", {
        kind: "moduleBody",
        sourceStatementId: importedStatementId,
        sourceDocumentId: importedDocumentId
      }]
    ];
    const materialization = {
      rootDocumentId: "file:///workspace/root.nui",
      originByRuntimeElementId: new Map(moduleOrigins)
    } as unknown as CanvasLayerMaterialization;
    const presentation = projectCanvasLayerPresentation({
      compiledDocument: root,
      sourceDocuments: [importedSource],
      moduleMaterialization: materialization,
      elements: [
        ...root.document!.elements,
        ...instanceRuntimeIds.map(pointElement),
        pointElement("runtime-imported")
      ],
      evaluation: emptyEvaluation()
    });
    const draftRows = presentation.layers.filter((layer) => layer.name === "draft");
    const draftKey = draftRows[0]?.id;
    const draftRuntimeIds = [
      ...root.document!.elements
        .filter((element) => element.name === "FrontPoint" || element.name === "BackPoint")
        .map((element) => element.id),
      ...instanceRuntimeIds,
      "runtime-imported"
    ];
    expect(draftRows).toHaveLength(1);
    expect(instanceRuntimeIds).toHaveLength(2);
    expect(new Set(instanceRuntimeIds).size).toBe(2);
    expect(new Set(draftRuntimeIds.map((id) => presentation.layerIdByElementId.get(id)))).toEqual(new Set([draftKey]));
    expect(presentation.layers.map((layer) => layer.name)).toEqual(["default", "draft", "Draft", "empty"]);
    expect(canvasLayerVisibleElementIds(new Set(draftRuntimeIds), {
      ...presentation,
      hiddenLayerIds: new Set([draftKey!])
    })).toEqual(new Set());
  });
});

it("#1601 keeps extract membership, Source dependencies and formal outputs independent from Canvas toggles", async () => {
  const { isLastGoodDslDocument } = await import("@nuinuicad/nui-language/document");
  const { evaluateElementsReference } = await import("../geometry/evaluationEngine");
  const { buildEvaluationOptions } = await import("../geometry/productionEvaluationContext");
  const { buildOutputPlan } = await import("../output/outputCore");
  const source = [
    "nui 1", "layer draft", "layer finish",
    "namespace Placed {",
    "  line Base in draft = segment(start: (0, 0), end: (10, 0))",
    "  extract E in finish(source: Base, parts: [DraftPart in draft: start..end, FinishPart: start..end])",
    "  path Use in finish = from(source: E.DraftPart)",
    "}",
    "layout Sheet {", "  place Placed(at: (0, 0))", "}",
    "svg S(layout: Sheet, layers: [draft], margin: 0)",
    "print P(layout: Sheet, layers: [finish], paper: a4, overlap: 0)"
  ].join("\n");
  const compiled = compile(source, "extract-layer", true);
  expect(compiled.diagnostics.filter(item => item.severity === "error")).toEqual([]);
  if (!isLastGoodDslDocument(compiled)) throw new Error("expected exact compiled fixture");
  const elements = compiled.document.elements;
  const evaluation = evaluateElementsReference(elements, buildEvaluationOptions({
    compiledDocument: compiled,
    evaluationLimitIndex: undefined
  }));
  expect(evaluation.errors).toEqual([]);
  const id = (name: string) => {
    const element = elements.find(item => item.name === name);
    if (!element) throw new Error(`missing ${name}`);
    return element.id;
  };
  const base = id("Base"), draftPart = id("DraftPart"), finishPart = id("FinishPart"), dependent = id("Use");
  expect(evaluation.computedGeometry.get(dependent)).toMatchObject({ length: 10 });
  const planIds = () => [compiled.document!.svgOutputs[0]!, compiled.document!.printOutputs[0]!].map(output =>
    buildOutputPlan({ compiledDocument: compiled, output, evaluation })
      .drawables.map(drawable => drawable.name).sort()
  );
  const expected = [["Base", "DraftPart"], ["FinishPart", "Use"]];
  expect(planIds()).toEqual(expected);
  const visible = projectCanvasLayerPresentation({ compiledDocument: compiled, elements, evaluation });
  const draft = visible.layers.find(layer => layer.name === "draft");
  if (!draft) throw new Error("missing draft layer");
  const hidden = projectCanvasLayerPresentation({
    compiledDocument: compiled, elements, evaluation, hiddenLayerIds: new Set([draft.id])
  });
  expect(canvasLayerVisibleElementIds(new Set([base, draftPart, finishPart, dependent]), hidden))
    .toEqual(new Set([finishPart, dependent]));
  expect(evaluation.computedGeometry.get(draftPart)).toMatchObject({ length: 10 });
  expect(evaluation.computedGeometry.get(dependent)).toMatchObject({ length: 10 });
  expect(compiled.spans.sourceMap.source).toBe(source);
  expect(planIds()).toEqual(expected);
});

it("#2310 projects Source visibility per exact root/Group declaration and keeps explicit default separate", () => {
  const compiled = compile([
    "nui 1",
    "const Show: boolean = false",
    "layer Ink(visible: Show)",
    "layer Unused(visible: true)",
    "layer default(visible: false)",
    "point RootInk in Ink = coordinate(x: 1, y: 0)",
    "point DefaultPoint = coordinate(x: 2, y: 0)",
    "namespace G {",
    "  layer Ink(visible: true)",
    "  point GroupInk in Ink = coordinate(x: 3, y: 0)",
    "}"
  ].join("\n"));
  expect(compiled.diagnostics).toEqual([]);
  const elements = compiled.document!.elements;
  const byName = (name: string) => elements.find(element => element.name === name)!.id;
  const presentation = projectCanvasLayerPresentation({
    compiledDocument: compiled, elements, sourceVisibility: true,
    evaluation: emptyEvaluation({
      computedScalarBindings: new Map([["binding:test:statement:1", {
        status: "ok", type: { kind: "boolean" }, value: { kind: "boolean", value: false }
      }]])
    })
  });
  const ink = presentation.layers.filter(row => row.name === "Ink");
  expect(ink).toHaveLength(2);
  expect(presentation.layers.some(row => row.name === "Unused")).toBe(true);
  expect(presentation.layerIdByElementId.get(byName("RootInk"))).not.toBe(presentation.layerIdByElementId.get(byName("GroupInk")));
  expect(canvasLayerVisibleElementIds(new Set([
    byName("RootInk"), byName("GroupInk"), byName("DefaultPoint")
  ]), presentation)).toEqual(new Set([byName("GroupInk")]));
  const unproven = projectCanvasLayerPresentation({
    compiledDocument: compiled, elements, sourceVisibility: true, evaluation: emptyEvaluation()
  });
  const rootId = unproven.layerIdByElementId.get(byName("RootInk"));
  expect(unproven.layers.find(row => row.id === rootId)?.sourceVisible).toBeNull();
  expect(unproven.hiddenLayerIds.has(rootId!)).toBe(false);
});

it("#2310 uses actual runtime boolean results and applies a caller override only to its own instance", async () => {
  const { evaluateElementsReference } = await import("../geometry/evaluationEngine");
  const { buildEvaluationOptions } = await import("../geometry/productionEvaluationContext");
  const compiled = compile([
    "nui 1",
    "module Piece(gate: boolean) {",
    "  layer Ink(visible: gate)",
    "  layer Empty(visible: true)",
    "  line Edge in Ink = segment(start: (0, 0), end: (20, 0))",
    "  export { layer Public: layer Ink, layer Empty: layer Empty }",
    "}",
    "layer Ink(visible: false)",
    "instance A = Piece(gate: true)",
    "instance B = Piece(gate: true)",
    "instance C = Piece(gate: false)",
    "layer A.Public(visible: false)"
  ].join("\n"));
  expect(compiled.diagnostics).toEqual([]);
  const { isLastGoodDslDocument } = await import("@nuinuicad/nui-language/document");
  if (!isLastGoodDslDocument(compiled)) throw new Error("expected a complete Canvas source snapshot");
  const elements = compiled.document.elements;
  const materialization = compiled.moduleMaterialization!;
  const evaluation = evaluateElementsReference(elements, buildEvaluationOptions({
    compiledDocument: compiled, evaluationLimitIndex: compiled.document!.evaluationLimitIndex
  }));
  expect(evaluation.errors).toEqual([]);
  const ids = compiled.statementMap!.statementIdByStatementIndex!;
  const callIndex = (name: string) => compiled.statements.findIndex(statement => statement.kind === "moduleInstance" && statement.name === name);
  const runtimeFor = (name: string): string => {
    const callId = ids.get(callIndex(name));
    const edgeSourceId = ids.get(compiled.statements.findIndex(statement => statement.name === "Edge"));
    const rows = [...materialization.originByRuntimeElementId].filter(([, origin]) =>
      origin.kind === "moduleBody" && origin.instancePath[0] === callId && origin.sourceStatementId === edgeSourceId);
    expect(rows).toHaveLength(1);
    return rows[0]![0];
  };
  const a = runtimeFor("A"), b = runtimeFor("B"), c = runtimeFor("C");
  const presentation = projectCanvasLayerPresentation({
    compiledDocument: compiled, moduleMaterialization: materialization, elements, evaluation, sourceVisibility: true
  });
  expect(new Set([a, b, c].map(id => presentation.layerIdByElementId.get(id))).size).toBe(3);
  expect([a, b, c].map(id => evaluation.computedGeometry.has(id))).toEqual([true, true, true]);
  expect(canvasLayerVisibleElementIds(new Set([a, b, c]), presentation)).toEqual(new Set([b]));
  const empty = presentation.layers.filter(row => row.name === "Empty");
  expect(empty).toHaveLength(3);
  expect(empty.map(row => [row.label, row.sourceVisible])).toEqual([
    ["::A.Empty", true], ["::B.Empty", true], ["::C.Empty", true]
  ]);
  const rowFor = (id: string) => presentation.layers.find(row => row.id === presentation.layerIdByElementId.get(id));
  expect([rowFor(a)?.sourceVisible, rowFor(b)?.sourceVisible, rowFor(c)?.sourceVisible]).toEqual([false, true, false]);
});

it("#2310 honors the saved Module definition when there is no caller override, without leaking to a same-name root Layer", async () => {
  const { buildMultiDocumentImportGraph, analyzeMultiDocumentModuleSemantics, documentIdFromHost,
    moduleDeclarationContributor, savedSourceFingerprintFromHost } = await import("@nuinuicad/nui-language/workspace");
  const { createModuleRuntimeContext } = await import("@nuinuicad/nui-language");
  const { evaluateElementsReference } = await import("../geometry/evaluationEngine");
  const { buildEvaluationOptions } = await import("../geometry/productionEvaluationContext");
  const rootId = documentIdFromHost("canvas-2310-root");
  const libraryId = documentIdFromHost("canvas-2310-library");
  const caller = [
    "nui 1", 'import "./piece.nui" as lib', "layer Ink(visible: true)",
    "point RootInk in Ink = coordinate(x: 1, y: 1)", "instance A = lib::Piece()", "instance B = lib::Piece()",
    "layer A.Public(visible: true)"
  ].join("\n");
  const library = [
    "nui 1", "export module Piece() {", "  const closed: boolean = false", "  layer Ink(visible: closed)",
    "  line Edge in Ink = segment(start: (0, 0), end: (20, 0))", "  export { layer Public: layer Ink }", "}"
  ].join("\n");
  const graph = await buildMultiDocumentImportGraph({
    root: { kind: "root-current", documentId: rootId, normalizedSource: caller, sourceRevision: 2310 },
    declarationContributors: [moduleDeclarationContributor],
    loader: {
      async loadSavedDependency(importer, path) {
        return importer === rootId && path === "./piece.nui" ? {
          status: "loaded", snapshot: { kind: "dependency-saved", documentId: libraryId, normalizedSource: library,
            savedSourceFingerprint: savedSourceFingerprintFromHost("sha256:canvas-2310-library") }
        } : { status: "failed", reason: "missing" };
      }
    }
  });
  expect(graph.valid).toBe(true);
  const rootArtifact = graph.nodes.get(rootId)!.artifact;
  const compiled = compileDslDocument(caller, {
    preparsed: rootArtifact.parsed, assignedStatementIds: rootArtifact.statementIdByStatementIndex, sourceRevision: 2310,
    moduleRuntimeContext: createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph))
  });
  expect(compiled.diagnostics).toEqual([]);
  const { isLastGoodDslDocument } = await import("@nuinuicad/nui-language/document");
  if (!isLastGoodDslDocument(compiled)) throw new Error("expected a complete Canvas source snapshot");
  const elements = compiled.document.elements;
  const materialization = compiled.moduleMaterialization!;
  const evaluation = evaluateElementsReference(elements, buildEvaluationOptions({
    compiledDocument: compiled, evaluationLimitIndex: compiled.document!.evaluationLimitIndex
  }));
  expect(evaluation.errors).toEqual([]);
  const presentation = projectCanvasLayerPresentation({
    compiledDocument: compiled, moduleMaterialization: materialization, elements, evaluation, sourceVisibility: true
  });
  const root = elements.find(element => element.name === "RootInk")!.id;
  const expected = new Map([["A", true], ["B", false]]);
  for (const [name, visible] of expected) {
    const instance = compiled.moduleSemanticAnalysis?.instances.find(entry => entry.name === name);
    expect(instance).toBeDefined();
    const bodyIds = [...materialization.originByRuntimeElementId].filter(([, origin]) =>
      origin.kind === "moduleBody" && origin.instancePath[0] === instance!.statementId).map(([id]) => id);
    expect(bodyIds).toHaveLength(1);
    const layerId = presentation.layerIdByElementId.get(bodyIds[0]!);
    expect(layerId).not.toBe(presentation.layerIdByElementId.get(root));
    expect(canvasLayerVisibleElementIds(new Set([root, ...bodyIds]), presentation)).toEqual(
      new Set(visible ? [root, ...bodyIds] : [root])
    );
  }
});

it("#2403 projects a root name gate over same-name rows without replacing memberships or individual control", () => {
  const source = [
    "nui 1", "const Show: boolean = true", "layer Seam(visible: Show)", "layer Draft(visible: Show)",
    "layer seam(visible: false)", "point Root in Seam = coordinate(x: 0, y: 0)",
    "namespace Front {", "  layer Seam(visible: false)", "  point Other in Seam = coordinate(x: 1, y: 0)", "}",
    "point Guide in Draft = coordinate(x: 2, y: 0)"
  ].join("\n");
  const before = compile(source, "named", true);
  const withSetting = compile(source + "\nlayer all Seam(visible: true)\nlayer all Unused(visible: false)", "named", true);
  expect(before.diagnostics).toEqual([]);
  expect(withSetting.diagnostics).toEqual([]);
  const view = (compiled: typeof before) => projectCanvasLayerPresentation({
    compiledDocument: compiled, elements: compiled.document!.elements,
    evaluation: emptyEvaluation(), sourceVisibility: true
  });
  const beforeView = view(before);
  const after = view(withSetting);
  expect(after.layerIdByElementId).toEqual(beforeView.layerIdByElementId);
  const seamRows = after.layers.filter(row => row.name === "Seam");
  expect(seamRows).toHaveLength(2);
  expect(seamRows.map(row => [row.sourceVisible, row.effectiveSourceVisible])).toEqual([[null, true], [false, true]]);
  expect(seamRows.every(row => !after.hiddenLayerIds.has(row.id))).toBe(true);
  expect(after.hiddenLayerIds.has(after.layers.find(row => row.name === "seam")!.id)).toBe(true);
  expect(after.namedGroups?.find(group => group.name === "Seam")).toMatchObject({
    state: "on", setting: true, rows: seamRows
  });
  expect(after.namedGroups?.find(group => group.name === "Unused")).toMatchObject({
    state: "off", setting: false, rows: []
  });
  expect(beforeView.namedGroups?.find(group => group.name === "Seam")?.state).toBe("mixed");
  expect(after.namedGroups?.find(group => group.name === "Draft")?.state).toBe("unavailable");
  expect(after.namedGroups?.some(group => group.name === "default")).toBe(false);
});

it("#2766 combines exact per-row temporary visibility with current authored defaults", () => {
  const source = `nui 1
layer default(visible: false)
namespace A {
  layer Seam(visible: true)
  point One in Seam = coordinate(x:1,y:2)
}
namespace B {
  layer Seam(visible: false)
  point Two in Seam = coordinate(x:3,y:4)
}
point Three = coordinate(x:5,y:6)
`;
  const project = (text: string, viewOverrides?: Parameters<typeof projectCanvasLayerPresentation>[0]["viewOverrides"]) => {
    const compiledDocument = compile(text, "view", true);
    expect(compiledDocument.diagnostics).toEqual([]);
    const elements = compiledDocument.document!.elements;
    const projection = projectCanvasLayerPresentation({ compiledDocument, elements, evaluation: emptyEvaluation(),
      sourceVisibility: true, viewOverrides, rootDocumentId: "file:///test.nui" });
    return { projection, elements };
  };
  const initial = project(source);
  const [base, a, b] = initial.projection.layers;
  const visibleNames = ({ projection, elements }: ReturnType<typeof project>) =>
    elements.filter(element => !["A", "B"].includes(element.name ?? "") &&
      canvasLayerVisibleElementIds(new Set([element.id]), projection).has(element.id)).map(element => element.name);
  expect(visibleNames(initial)).toEqual(["One"]);
  const overrides = new Map([
    [base!.id, { rowId: base!.id, sourceVisible: false, visible: true }],
    [a!.id, { rowId: a!.id, sourceVisible: true, visible: false }],
    [b!.id, { rowId: b!.id, sourceVisible: false, visible: true }]
  ]);
  expect(visibleNames(project(source, overrides))).toEqual(["Two", "Three"]);
  expect(project(source, overrides).projection.namedGroups?.[0]?.state).toBe("mixed");
  overrides.delete(b!.id);
  expect(visibleNames(project(source, overrides))).toEqual(["Three"]);
  // The changed authored value wins, while the unchanged default-row override survives.
  const edited = project(source.replace("layer Seam(visible: true)", "layer Seam(visible: false)"), overrides);
  expect(edited.projection.layers.find(row => row.id === a!.id)?.hasViewOverride).toBeUndefined();
  expect(edited.projection.layers.find(row => row.id === base!.id)?.hasViewOverride).toBe(true);
  expect(visibleNames(project(source))).toEqual(["One"]);
});
