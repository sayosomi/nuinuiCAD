import { describe, expect, it } from "vitest";
import type { CadElement, ElementId } from "../types/geometry";
import type { CompiledDslDocument, StatementMap } from "@nuinuicad/nui-language";
import type { MaterializedExecutionStatement, ModuleMaterialization } from "@nuinuicad/nui-language";
import type { ModuleGeometryRuntimeCompilation } from "@nuinuicad/nui-language";
import type {
  ModuleGeometryPropertySourceTarget,
  ModuleGeometrySourceTarget,
  ModuleSemanticAnalysis
} from "@nuinuicad/nui-language";
import type { DslCanvasRevealSourceTarget } from "@nuinuicad/nui-language";
import {
  queryDslCanvasRevealRuntimeStatementOwner,
  queryDslCanvasRevealRuntimeTarget, resolveGeneratedDeclarationReveal, exactRevealDegradationsAfterTemporary
} from "./dslCanvasRevealRuntime";
import {
  compileDslDocument,
  parseDslSnapshot,
  projectDslRevealRuntimeStatementOwner,
  projectDslRevealRuntimeTarget,
  queryDslCanvasRevealSourceTarget
} from "@nuinuicad/nui-language";
import { isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { evaluateElements } from "../geometry/evaluate";
import { indexGeneratedCanvasSelection } from "../model/generatedCanvasSelection";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";
import { canvasPresentationEligibleElementIds } from "../geometry/canvasDrawingBounds";
import { projectCanvasLayerPresentation } from "../model/canvasLayerPresentation";

const element = (id: ElementId): CadElement => ({ id } as unknown as CadElement);

const compiled = ({
  direct = [],
  entries = [],
  analysis,
  diagnostics = []
}: {
  direct?: readonly (readonly [number, ElementId])[];
  entries?: readonly Partial<MaterializedExecutionStatement>[];
  analysis?: ModuleSemanticAnalysis;
  diagnostics?: CompiledDslDocument["diagnostics"];
}): Pick<
  CompiledDslDocument,
  "statementMap" | "moduleSemanticAnalysis" | "sourceSemanticAnalysis" | "moduleMaterialization" | "diagnostics"
> => ({
  statementMap: ({ elementIdByStatementIndex: new Map(direct) } as unknown as StatementMap),
  moduleMaterialization: ({
    executionStatements: entries as readonly MaterializedExecutionStatement[],
    elementIdBySourceStatementIndex: new Map(direct)
  } as unknown as ModuleMaterialization),
  ...(analysis ? { moduleSemanticAnalysis: analysis } : {}),
  diagnostics
});

const analysisForBody = (definitionStatementId: string, sourceStatementIndex: number): ModuleSemanticAnalysis => ({
  definitions: [{
    statementId: definitionStatementId,
    bodyStatements: [{ statementIndex: sourceStatementIndex }]
  }],
  instances: [],
  definitionsByStatementId: new Map(),
  instancesByStatementId: new Map(),
  callEdges: [],
  rootScalarExpressionsByStatementId: new Map(),
  rootGeometryReferencesByStatementId: new Map(),
  rootParentReferencesByStatementId: new Map(),
  diagnostics: []
} as unknown as ModuleSemanticAnalysis);

const geometryTarget = ({
  sourceStatementIndex,
  target,
  ownerSourceStatementIndex = sourceStatementIndex,
  resolution = "resolved",
  referenceText = "@target"
}: {
  sourceStatementIndex: number;
  target: ModuleGeometrySourceTarget | null;
  ownerSourceStatementIndex?: number | null;
  resolution?: "resolved" | "undefined" | "forward" | "outerCapture" | "invalid" | "deferred";
  referenceText?: string;
}): DslCanvasRevealSourceTarget => ({
  kind: "semantic",
  ownerSourceStatementIndex,
  semantic: {
    kind: "geometry-reference",
    sourceStatementIndex,
    referenceText,
    reference: {
      source: referenceText,
      span: { start: 0, end: referenceText.length },
      expectedGeometryKind: "point",
      role: "pointReference",
      target,
      coordinate: null,
      resolution
    }
  }
});

const propertyTarget = (
  sourceStatementIndex: number,
  target: ModuleGeometryPropertySourceTarget
): DslCanvasRevealSourceTarget => ({
  kind: "semantic",
  ownerSourceStatementIndex: sourceStatementIndex,
  semantic: {
    kind: "geometry-property",
    sourceStatementIndex,
    referenceText: "@target.length",
    reference: {
      geometryName: "target",
      property: "length",
      elementNameSpan: { start: 1, end: 7 },
      propertySpan: { start: 8, end: 14 },
      span: { start: 0, end: 14 },
      target,
      type: { kind: "number" },
      resolution: "resolved"
    }
  }
});

const runtime = ({
  builtin = new Map<string, ElementId>(),
  property = new Map<string, ElementId>()
}: {
  builtin?: ReadonlyMap<string, ElementId>;
  property?: ReadonlyMap<string, ElementId>;
}): ModuleGeometryRuntimeCompilation => ({
  diagnostics: [],
  resolversByRuntimeElementId: new Map(),
  geometryInputTargetsByRuntimeElementId: new Map(),
  geometryInputTargetSourcesByRuntimeElementId: new Map(),
  resolvePointReferenceList: () => null,
  resolveGeometryCollectionIndexPoint: () => null,
  resolveGeometryCollectionIndexLine: () => null,
  resolveBuiltinTarget: (_target, instancePath, expectedGeometryType) => {
    const id = builtin.get(JSON.stringify(instancePath));
    return id ? { kind: "drawable", elementId: id, geometryType: expectedGeometryType } : undefined;
  },
  resolvePropertyTarget: (_target, instancePath) => {
    const id = property.get(JSON.stringify(instancePath));
    return id ? { kind: "runtime", elementId: id, property: "length" } : undefined;
  },
  coordinateForReference: () => undefined
});

const revealability = (
  allIds: readonly ElementId[],
  options: {
    visible?: readonly ElementId[];
    enabled?: readonly ElementId[];
    profile?: readonly ElementId[];
    selectionEligible?: readonly ElementId[];
  } = {}
) => ({
  effectiveVisibleElementIds: new Set(options.visible ?? allIds),
  effectiveEnabledElementIds: new Set(options.enabled ?? allIds),

  selectionEligibleElementIds: new Set(options.selectionEligible ?? allIds)
});

const materializedModule = (): readonly Partial<MaterializedExecutionStatement>[] => [
  {
    type: "moduleInstance",
    runtimeElementId: "M1",
    sourceStatementIndex: 10,
    instancePath: ["S1"],
    origin: { moduleDefinitionStatementId: "def" } as MaterializedExecutionStatement["origin"]
  },
  { type: "freePoint", runtimeElementId: "Out1", sourceStatementIndex: 2, instancePath: ["S1"] },
  {
    type: "moduleInstance",
    runtimeElementId: "M2",
    sourceStatementIndex: 11,
    instancePath: ["S2"],
    origin: { moduleDefinitionStatementId: "def" } as MaterializedExecutionStatement["origin"]
  },
  { type: "freePoint", runtimeElementId: "Out2", sourceStatementIndex: 2, instancePath: ["S2"] }
];

const parameterTarget = (): ModuleGeometrySourceTarget => ({
  kind: "parameter",
  definitionStatementId: "def",
  parameterIndex: 0,
  geometryKind: "point"
});

describe("queryDslCanvasRevealRuntimeTarget", () => {
  it("#2951 reveals the exact owner of an arc center or Bezier intermediate without requiring a hit", () => {
    const source = [
      "nui 1",
      "point A=coordinate(x:0,y:0)",
      "point B=coordinate(x:30,y:0)",
      "point C=coordinate(x:15,y:10)",
      "arc Arc=arc(center:A,radius:20,start:0,end:90)",
      "arc FrontArc=arc(center:A,radius:20,start:0,end:90)",
      "curve Curve=bezier(start:A,end:B,startAngle:0,startLength:5,endAngle:180,endLength:5,intermediates:[knot(point:C,angle:45,incoming:5,outgoing:5)])",
      "curve FrontCurve=bezier(start:A,end:B,startAngle:0,startLength:5,endAngle:180,endLength:5,intermediates:[knot(point:C,angle:45,incoming:5,outgoing:5)])",
      "point FromCenter=offset(from:Arc#center,dx:0,dy:1)",
      "point FromKnot=offset(from:A,dx:Curve#intermediatePoints[1]#x,dy:1)"
    ].join("\n");
    const snapshot = { normalizedSource: source, sourceRevision: 2951 };
    const parsed = parseDslSnapshot(snapshot);
    const compiled = compileDslDocument(source, {
      preparsed: parsed,
      assignedStatementIds: new Map(parsed.statements.map((_, index) => [index, `issue-2951:${index}`]))
    });
    expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
    if (!isLastGoodDslDocument(compiled)) throw Error("Expected the authored fixture to compile");
    const elements = compiled.document.elements;
    const evaluation = evaluateElements(elements, buildEvaluationOptions({
      compiledDocument: compiled, evaluationLimitIndex: undefined
    }));
    expect(evaluation.errors).toEqual([]);
    const id = (name: string) => elements.find(e => e.name === name)!.id;
    expect(evaluation.computedGeometry.get(id("FromCenter"))).toMatchObject({x:0,y:1});
    expect(evaluation.computedGeometry.get(id("FromKnot"))).toMatchObject({x:15,y:1});
    const layerPresentation = projectCanvasLayerPresentation({
      compiledDocument: compiled, moduleMaterialization: compiled.moduleMaterialization,
      elements, evaluation, hiddenLayerIds: new Set()
    });
    const selectionEligibleElementIds = canvasPresentationEligibleElementIds({
      elements, evaluation, canvasLayerPresentation: layerPresentation, showCanvasPoints: true
    });
    for (const [token, expected, front] of [
      ["Arc#center","Arc","FrontArc"],
      ["Curve#intermediatePoints[1]#x","Curve","FrontCurve"]
    ] as const) {
      const ownerId = id(expected), frontId = id(front);
      expect(ownerId).not.toBe(frontId);
      expect(selectionEligibleElementIds.has(ownerId)).toBe(true);
      expect(selectionEligibleElementIds.has(frontId)).toBe(true);
      const position = source.indexOf(token) + token.length - 2;
      const query = queryDslCanvasRevealSourceTarget({source:snapshot,compiled,position});
      if (query.status !== "resolved") throw Error("Missing Source reference");
      const input = {
        target: query.target, compiled, moduleGeometryRuntime: compiled.moduleGeometryRuntime,
        elements, ...revealability(elements.map(e => e.id)), selectionEligibleElementIds
      };
      expect(queryDslCanvasRevealRuntimeTarget(input)).toEqual({
        status: "resolved", runtimeElementIds: [ownerId], primaryRuntimeElementId: ownerId, degradations: []
      });
      // The frontmost coincident object is never substituted for the owner.
      const withoutOwner = new Set([frontId]);
      expect(queryDslCanvasRevealRuntimeTarget({...input,selectionEligibleElementIds:withoutOwner}))
        .toEqual({status:"failed",reason:"no-revealable-runtime-target"});
    }
  });

  it.each([
    { copy: "extract", scope: "root" },
    { copy: "transformCopy", scope: "root" },
    { copy: "extract", scope: "module" },
    { copy: "transformCopy", scope: "module" }
  ])("#1807 reveals the authored $copy source in $scope", ({ copy, scope }) => {
    const isExtract = copy === "extract";
    const body = [
      "line L = segment(start: (0, 0), end: (20, 0))",
      ...(isExtract ? [
        "extract E(",
        "  source: L,",
        "  parts: [upper: start..end],",
        ")",
        "move E::upper(from: (0, 0), to: (0, 30))"
      ] : [
        "transformCopy C(",
        "  startPoint: (0, 0),",
        "  endPoint: (0, 30),",
        "  parts: [copied: L],",
        ")"
      ])
    ];
    const source = ["nui 1", ...(scope === "module" ? [
      "module Copy() {",
      ...body.map(line => "  " + line),
      "}",
      "instance First = Copy()",
      "instance Second = Copy()"
    ] : body)].join("\n");
    const snapshot = { normalizedSource: source, sourceRevision: 18 };
    const parsed = parseDslSnapshot(snapshot);
    const compiled = compileDslDocument(source, {
      preparsed: parsed,
      assignedStatementIds: new Map(parsed.statements.map((_, index) => [index, `issue-1807:${index}`]))
    });
    expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
    const lineIndex = compiled.statements.findIndex(statement => statement.kind === "element" && statement.name === "L");
    const memberIndex = compiled.statements.findIndex(statement =>
      statement.kind === "element" && statement.extractPart?.declaration === copy);
    expect(lineIndex).toBeGreaterThanOrEqual(0);
    expect(memberIndex).toBeGreaterThan(lineIndex);
    const analysis = compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis;
    const lineStatementId = compiled.statementMap!.statementIdByStatementIndex!.get(lineIndex);
    const memberStatementId = compiled.statementMap!.statementIdByStatementIndex!.get(memberIndex);
    const sites = scope === "root"
      ? analysis?.rootGeometryReferencesByStatementId.get(memberStatementId!)
      : analysis?.definitions.flatMap(definition => definition.bodyStatements)
        .find(statement => statement.statementIndex === memberIndex)?.geometryReferences;
    const matching = sites?.filter(site => site.reference.source === "L") ?? [];
    expect(matching).toHaveLength(2);
    expect(matching.map(site => [!!site.runtimeOnly, site.reference.target?.kind])).toEqual([
      [true, "geometryValue"], [false, "sourceGeometry"]
    ]);
    expect(matching[0]!.reference.span).toEqual(matching[1]!.reference.span);
    expect(matching[1]!.reference.target).toMatchObject({ statementIndex: lineIndex, statementId: lineStatementId });

    if (!isLastGoodDslDocument(compiled)) throw new Error("Expected a valid copy-source fixture");
    const elements = compiled.document.elements;
    const evaluation = evaluateElements(elements, buildEvaluationOptions({
      compiledDocument: compiled, evaluationLimitIndex: undefined
    }));
    expect(evaluation.errors).toEqual([]);
    const runtimeIdsFor = (sourceStatementIndex: number) => {
      if (scope === "root") {
        return [compiled.statementMap!.elementIdByStatementIndex.get(sourceStatementIndex)!];
      }
      return ["First", "Second"].map(name => {
        const index = compiled.statements.findIndex(statement => statement.kind === "moduleInstance" && statement.name === name);
        const instanceId = compiled.statementMap!.statementIdByStatementIndex!.get(index);
        return compiled.moduleMaterialization!.executionStatements.find(statement =>
          statement.sourceStatementIndex === sourceStatementIndex && statement.instancePath.at(0) === instanceId
        )?.runtimeElementId;
      });
    };
    const originals = runtimeIdsFor(lineIndex);
    const copies = runtimeIdsFor(memberIndex);
    const allIds = [...originals, ...copies];
    expect(new Set(allIds).size).toBe(allIds.length);
    expect(allIds.every((id): id is ElementId => !!id && evaluation.computedGeometry.has(id))).toBe(true);
    const canvasLayerPresentation = projectCanvasLayerPresentation({
      compiledDocument: compiled,
      moduleMaterialization: compiled.moduleMaterialization,
      elements,
      evaluation,
      hiddenLayerIds: new Set()
    });
    const selectionEligibleElementIds = canvasPresentationEligibleElementIds({
      elements, evaluation,
      canvasLayerPresentation, showCanvasPoints: true
    });
    expect(allIds.every(id => id && selectionEligibleElementIds.has(id))).toBe(true);
    const operand = isExtract ? "source: L" : "copied: L";
    const pos = source.indexOf(operand) + operand.length - 1;
    const sourceResult = queryDslCanvasRevealSourceTarget({ source: snapshot, compiled, position: pos });
    if (sourceResult.status !== "resolved" || sourceResult.target.kind !== "semantic") {
      throw new Error("Expected a resolved operand reference");
    }
    const input = {
      target: sourceResult.target,
      compiled,
      moduleGeometryRuntime: compiled.moduleGeometryRuntime,
      elements,
      ...revealability(elements.map(element => element.id)),
      selectionEligibleElementIds
    };
    for (const id of originals) {
      expect(evaluation.computedGeometry.get(id!)).toMatchObject({
        start: { x: 0, y: 0 }, end: { x: 20, y: 0 }
      });
    }
    for (const id of copies) {
      expect(evaluation.computedGeometry.get(id!)).toMatchObject({
        start: { x: 0, y: 30 }, end: { x: 20, y: 30 }
      });
    }
    const queryDeclaration = (position: number) => {
      const declaration = queryDslCanvasRevealSourceTarget({ source: snapshot, compiled, position });
      if (declaration.status !== "resolved") throw new Error("Expected a resolved declaration target");
      return queryDslCanvasRevealRuntimeTarget({ ...input, target: declaration.target });
    };
    expect(queryDeclaration(source.indexOf("line L") + "line ".length)).toMatchObject({
      runtimeElementIds: originals, degradations: []
    });
    expect(queryDeclaration(source.indexOf(isExtract ? "upper:" : "copied:"))).toMatchObject({
      runtimeElementIds: copies, degradations: []
    });
    expect(queryDslCanvasRevealSourceTarget({
      source: { ...snapshot, sourceRevision: snapshot.sourceRevision + 1 }, compiled, position: pos
    })).toMatchObject({ status: "failed" });
    const projection = projectDslRevealRuntimeTarget(input);
    const actual = queryDslCanvasRevealRuntimeTarget(input);
    if (process.env.NUI_REVEAL_1807_EVIDENCE === "1") {
      console.info("#1807", JSON.stringify({
        copy, scope, pos, sites: matching.map(site => [site.runtimeOnly ?? false, site.reference.target]),
        target: sourceResult.target.semantic.reference.target, projection, actual, originals, copies
      }));
    }
    expect.soft(sourceResult.target.semantic.reference.target).toMatchObject({
      kind: "sourceGeometry", statementId: lineStatementId, statementIndex: lineIndex
    });
    expect.soft(projection.candidates).toEqual(originals);
    expect.soft(actual).toEqual({
      status: "resolved", runtimeElementIds: originals, primaryRuntimeElementId: originals[0], degradations: []
    });
    const hidden = queryDslCanvasRevealRuntimeTarget({
      ...input,
      effectiveVisibleElementIds: new Set(elements.map(element => element.id).filter(id => !originals.includes(id)))
    });
    expect.soft(hidden).toEqual({
      status: "resolved", runtimeElementIds: copies, primaryRuntimeElementId: copies[0],
      degradations: [{ kind: "owner-fallback", cause: "hidden", referenceText: "L" }]
    });
  });

  it("resolves an ordinary source geometry reference without module runtime lowering", () => {
    const target: ModuleGeometrySourceTarget = {
      kind: "sourceGeometry",
      statementId: "A",
      statementIndex: 1,
      category: "point",
      geometryKind: "point"
    };
    const elements = [element("A-id"), element("Owner")];
    expect(queryDslCanvasRevealRuntimeTarget({
      target: geometryTarget({ sourceStatementIndex: 2, target }),
      compiled: compiled({ direct: [[1, "A-id"], [2, "Owner"]] }),
      elements,
      ...revealability(elements.map((item) => item.id))
    })).toEqual({
      status: "resolved",
      runtimeElementIds: ["A-id"],
      primaryRuntimeElementId: "A-id",
      degradations: []
    });
  });

  it("accepts a concrete Module identity from shared selection eligibility", () => {
    const elements = [element("M1")];
    expect(queryDslCanvasRevealRuntimeTarget({
      target: { kind: "statement-owner", sourceStatementIndex: 10 },
      compiled: compiled({ entries: materializedModule() }),
      elements,
      ...revealability(["M1"], { selectionEligible: ["M1"] })
    })).toEqual({
      status: "resolved",
      runtimeElementIds: ["M1"],
      primaryRuntimeElementId: "M1",
      degradations: []
    });
  });

  it("filters an already projected statement-owner candidate through the shared presentation boundary", () => {
    const elements = [element("M1"), element("M2")];
    expect(queryDslCanvasRevealRuntimeStatementOwner({
      candidates: ["M1", "M2"],
      elements,
      ...revealability(elements.map((item) => item.id), { visible: ["M1"] })
    })).toEqual({
      status: "resolved",
      runtimeElementIds: ["M1"],
      primaryRuntimeElementId: "M1",
      degradations: [{ kind: "partial-targets", omittedCount: 1, causes: ["hidden"] }]
    });
  });

  it("qualifies graph statement-owner projection by authored source document", () => {
    const projection = projectDslRevealRuntimeStatementOwner(compiled({
      entries: [
        {
          sourceStatementIndex: 2,
          runtimeElementId: "Direct",
          origin: { sourceDocumentId: "root.nui" } as MaterializedExecutionStatement["origin"]
        },
        {
          sourceStatementIndex: 2,
          runtimeElementId: "DependencyBody",
          origin: { sourceDocumentId: "library.nui" } as MaterializedExecutionStatement["origin"]
        },
        { sourceStatementIndex: 2, runtimeElementId: "Unqualified" }
      ]
    }), 2, "root.nui");

    expect(projection).toEqual({ candidates: ["Direct"] });
    expect(projectDslRevealRuntimeStatementOwner(
      compiled({ direct: [[2, "unqualified-direct"]] }),
      2,
      "root.nui"
    )).toEqual({ candidates: [] });
  });

  it("expands module parameters in materialization order and reports a partial subset", () => {
    const elements = ["P1", "P2", "Out1", "Out2", "M1", "M2"].map(element);
    const allIds = elements.map((item) => item.id);
    expect(queryDslCanvasRevealRuntimeTarget({
      target: geometryTarget({ sourceStatementIndex: 2, target: parameterTarget() }),
      compiled: compiled({ entries: materializedModule(), analysis: analysisForBody("def", 2) }),
      moduleGeometryRuntime: runtime({
        builtin: new Map([
          [JSON.stringify(["S1"]), "P1"],
          [JSON.stringify(["S2"]), "P2"]
        ])
      }),
      elements,
      ...revealability(allIds, { visible: allIds.filter((id) => id !== "P2") })
    })).toEqual({
      status: "resolved",
      runtimeElementIds: ["P1"],
      primaryRuntimeElementId: "P1",
      degradations: [{ kind: "partial-targets", omittedCount: 1, causes: ["hidden"] }]
    });
  });

  it("falls back to all materialized statement owners when semantic targets are hidden", () => {
    const elements = ["P1", "P2", "Out1", "Out2", "M1", "M2"].map(element);
    const allIds = elements.map((item) => item.id);
    expect(queryDslCanvasRevealRuntimeTarget({
      target: geometryTarget({ sourceStatementIndex: 2, target: parameterTarget(), referenceText: "@input" }),
      compiled: compiled({ entries: materializedModule(), analysis: analysisForBody("def", 2) }),
      moduleGeometryRuntime: runtime({
        builtin: new Map([
          [JSON.stringify(["S1"]), "P1"],
          [JSON.stringify(["S2"]), "P2"]
        ])
      }),
      elements,
      ...revealability(allIds, { visible: allIds.filter((id) => id !== "P1" && id !== "P2") })
    })).toEqual({
      status: "resolved",
      runtimeElementIds: ["Out1", "Out2"],
      primaryRuntimeElementId: "Out1",
      degradations: [{ kind: "owner-fallback", cause: "hidden", referenceText: "@input" }]
    });
  });

  it("uses the shared presentation boundary for semantic partial targets", () => {
    const elements = ["P1", "P2", "Out1", "Out2", "M1", "M2"].map(element);
    const allIds = elements.map((item) => item.id);
    expect(queryDslCanvasRevealRuntimeTarget({
      target: geometryTarget({ sourceStatementIndex: 2, target: parameterTarget() }),
      compiled: compiled({ entries: materializedModule(), analysis: analysisForBody("def", 2) }),
      moduleGeometryRuntime: runtime({
        builtin: new Map([
          [JSON.stringify(["S1"]), "P1"],
          [JSON.stringify(["S2"]), "P2"]
        ])
      }),
      elements,
      ...revealability(allIds, { selectionEligible: ["P1"] })
    })).toEqual({
      status: "resolved",
      runtimeElementIds: ["P1"],
      primaryRuntimeElementId: "P1",
      degradations: [{ kind: "partial-targets", omittedCount: 1, causes: ["runtime-target-unavailable"] }]
    });
  });

  it("falls back to presented owners when semantic targets are not presented", () => {
    const elements = ["P1", "P2", "Out1", "Out2", "M1", "M2"].map(element);
    const allIds = elements.map((item) => item.id);
    expect(queryDslCanvasRevealRuntimeTarget({
      target: geometryTarget({ sourceStatementIndex: 2, target: parameterTarget(), referenceText: "@input" }),
      compiled: compiled({ entries: materializedModule(), analysis: analysisForBody("def", 2) }),
      moduleGeometryRuntime: runtime({
        builtin: new Map([
          [JSON.stringify(["S1"]), "P1"],
          [JSON.stringify(["S2"]), "P2"]
        ])
      }),
      elements,
      ...revealability(allIds, { selectionEligible: ["Out1", "Out2"] })
    })).toEqual({
      status: "resolved",
      runtimeElementIds: ["Out1", "Out2"],
      primaryRuntimeElementId: "Out1",
      degradations: [{ kind: "owner-fallback", cause: "runtime-target-unavailable", referenceText: "@input" }]
    });
  });

  it("fails Reveal when neither semantic targets nor their owners are presented", () => {
    const elements = ["P1", "P2", "Out1", "Out2", "M1", "M2"].map(element);
    const allIds = elements.map((item) => item.id);
    expect(queryDslCanvasRevealRuntimeTarget({
      target: geometryTarget({ sourceStatementIndex: 2, target: parameterTarget() }),
      compiled: compiled({ entries: materializedModule(), analysis: analysisForBody("def", 2) }),
      moduleGeometryRuntime: runtime({
        builtin: new Map([
          [JSON.stringify(["S1"]), "P1"],
          [JSON.stringify(["S2"]), "P2"]
        ])
      }),
      elements,
      ...revealability(allIds, { selectionEligible: [] })
    })).toEqual({ status: "failed", reason: "no-revealable-runtime-target" });
  });

  it("resolves geometry properties to their base runtime geometry and deduplicates IDs", () => {
    const target: ModuleGeometryPropertySourceTarget = {
      kind: "parameterProperty",
      definitionStatementId: "def",
      parameterIndex: 0,
      geometryKind: "line",
      property: "length"
    };
    const elements = ["BaseLine", "Out1", "Out2", "M1", "M2"].map(element);
    expect(queryDslCanvasRevealRuntimeTarget({
      target: propertyTarget(2, target),
      compiled: compiled({ entries: materializedModule(), analysis: analysisForBody("def", 2) }),
      moduleGeometryRuntime: runtime({
        property: new Map([
          [JSON.stringify(["S1"]), "BaseLine"],
          [JSON.stringify(["S2"]), "BaseLine"]
        ])
      }),
      elements,
      ...revealability(elements.map((item) => item.id))
    })).toEqual({
      status: "resolved",
      runtimeElementIds: ["BaseLine"],
      primaryRuntimeElementId: "BaseLine",
      degradations: []
    });
  });

  it("uses stable fallback reasons and fails when neither semantic nor owner target is revealable", () => {
    const elements = [element("Owner")];
    const unresolved = queryDslCanvasRevealRuntimeTarget({
      target: geometryTarget({ sourceStatementIndex: 2, target: null, resolution: "undefined", referenceText: "@missing" }),
      compiled: compiled({ direct: [[2, "Owner"]] }),
      elements,
      ...revealability(["Owner"])
    });
    expect(unresolved.status).toBe("resolved");
    if (unresolved.status === "resolved") {
      expect(unresolved.degradations).toEqual([
        { kind: "owner-fallback", cause: "unresolved", referenceText: "@missing" }
      ]);
    }

    expect(queryDslCanvasRevealRuntimeTarget({
      target: geometryTarget({ sourceStatementIndex: 2, target: null, resolution: "invalid", referenceText: "@dup" }),
      compiled: compiled({
        direct: [[2, "Owner"]],
        diagnostics: [{
          severity: "error",
          line: 1,
          column: 1,
          code: "module-ambiguous-geometry-reference",
          message: "ambiguous",
          statementIndex: 2
        }]
      }),
      elements,
      ...revealability(["Owner"])
    })).toEqual({
      status: "resolved",
      runtimeElementIds: ["Owner"],
      primaryRuntimeElementId: "Owner",
      degradations: [{ kind: "owner-fallback", cause: "ambiguous", referenceText: "@dup" }]
    });

    expect(queryDslCanvasRevealRuntimeTarget({
      target: geometryTarget({ sourceStatementIndex: 2, target: null, resolution: "undefined", referenceText: "@missing" }),
      compiled: compiled({ direct: [[2, "Owner"]] }),
      elements,
      ...revealability(["Owner"], { enabled: [] })
    })).toEqual({ status: "failed", reason: "no-revealable-runtime-target" });
  });
});


it("#2056 S1 declaration roster selects only current eligible generated members without renumbering",()=>{
  const source="nui 1\nfor i in range(min:0,max:2,step:1) {\npoint P=coordinate(x:i*10,y:20)\n}\npoint Use=from(source:P[1])";
  const c=compileDslDocument(source);
  if(!isLastGoodDslDocument(c))throw Error("Expected authored generated fixture");
  const evaluation=evaluateElements(c.document.elements,buildEvaluationOptions({compiledDocument:c,evaluationLimitIndex:undefined}));
  expect(evaluation.errors).toEqual([]);
  const rows=evaluation.forGroupGeneratedRows!;
  expect(rows).toHaveLength(3);
  const frame={},index=indexGeneratedCanvasSelection({elements:c.document.elements,evaluation,frame});
  const eligible=new Map([...index].slice(1).map(([id,proof])=>[id,{...proof,visibilityToken:{}}]));
  const template=rows[0]!.templateElementId;
  const query=queryDslCanvasRevealSourceTarget({source:{normalizedSource:source,sourceRevision:c.spans.sourceMap.sourceRevision},compiled:c,position:source.indexOf("point P")+6});
  expect(query.status).toBe("resolved");
  if(query.status!=="resolved")throw Error("Missing generated declaration");
  const projection=projectDslRevealRuntimeTarget({target:query.target,compiled:c,elements:c.document.elements});
  expect(projection).toMatchObject({generatedDeclaration:true,candidates:[template]});
  const result=resolveGeneratedDeclarationReveal({candidates:projection.candidates,evaluation,index,eligibility:eligible});
  expect(result.result).toEqual({status:"resolved",runtimeElementIds:[rows[1]!.generatedElementId,rows[2]!.generatedElementId],
    primaryRuntimeElementId:rows[1]!.generatedElementId,degradations:[{kind:"partial-targets",omittedCount:1,causes:["hidden"]}]});
  expect(result.members.map(m=>m.kind==="generated"?m.ordinal:-1)).toEqual([1,2]);
  const expired=new Map([...eligible].map(([id,proof])=>[id,{...proof,frame:{}}]));
  expect(resolveGeneratedDeclarationReveal({candidates:projection.candidates,evaluation,index,eligibility:expired}).result)
    .toEqual({status:"failed",reason:"no-revealable-runtime-target"});
  const ordinal=queryDslCanvasRevealSourceTarget({source:{normalizedSource:source,sourceRevision:c.spans.sourceMap.sourceRevision},compiled:c,position:source.lastIndexOf("P[1]")+1});
  expect(ordinal.status).toBe("resolved");
  if(ordinal.status!=="resolved")throw Error("Missing authored ordinal");
  expect(projectDslRevealRuntimeTarget({target:ordinal.target,compiled:c,elements:c.document.elements}).generatedDeclaration).toBeUndefined();
});

it("#3295 temporary exact admission removes only completed Layer omissions without suppressing genuine failures",()=>{
  const elements=["Visible","LayerHidden","Disabled","Unavailable","Partial"].map(element);
  const presentation={elements,effectiveVisibleElementIds:new Set(["Visible","Disabled","Partial"]),
    effectiveEnabledElementIds:new Set(["Visible","LayerHidden","Unavailable","Partial"]),
    selectionEligibleElementIds:new Set(["Visible","Partial"])};
  expect(exactRevealDegradationsAfterTemporary({
    candidates:["Visible","LayerHidden","Disabled",null,"Partial"],presentation,
    visibleIds:new Set(["Visible","Partial"]),completeTargetIds:new Set(["LayerHidden"]),incompleteTargetIds:new Set(["Partial"])
  })).toEqual([{kind:"partial-targets",omittedCount:3,causes:["disabled","runtime-target-unavailable"]}]);
  expect(exactRevealDegradationsAfterTemporary({
    candidates:[],generatedRoster:[{kind:"candidate",id:"Visible"},{kind:"candidate",id:"LayerHidden"},
      {kind:"candidate",id:"Unavailable"},{kind:"omitted",cause:"runtime-target-unavailable"}],
    visibleIds:new Set(["Visible"]),completeTargetIds:new Set(["LayerHidden"]),incompleteTargetIds:new Set()
  })).toEqual([{kind:"partial-targets",omittedCount:2,causes:["hidden","runtime-target-unavailable"]}]);
});
