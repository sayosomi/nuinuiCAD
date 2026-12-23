import { projectCanvasLayerPresentation } from "../model/canvasLayerPresentation";
import { isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";
import { describe, expect, it } from "vitest";
import { renderHook } from "@testing-library/react";
import convexNotchSource from "../../docs/module/manual-fixtures/nui1-convex-notch.nui?raw";
import seamAllowanceCopySource from "../../docs/module/manual-fixtures/nui1-seam-allowance-copy.nui?raw";
import { evaluateElements } from "../geometry/evaluate";
import { elementParameterReferenceOptionsForPosition } from "../geometry/elementParameterReferenceOptions";
import { pickCandidates } from "../model/pickCandidates";
import {
  activePickCandidates,
  applyPickReference,
  finishLinePick,
  startLinePick,
  startPointPick
} from "../commands/pickCommands";
import { pickRefForOption } from "../model/pickReferences";
import { initialCadDocumentState, useCadDocumentStore } from "../state/cadDocumentStore";
import { DEFAULT_CANVAS_VIEWPORT, initialCadUiState, useCadUiStore } from "../state/cadUiStore";
import { hitTestCanvasGeometry } from "../components/DrawingCanvasHitTest";
import { useCanvasOverlayData } from "../components/useCanvasOverlayData";
import { compileDslDocument } from "@nuinuicad/nui-language";
import { parseDslSnapshot } from "@nuinuicad/nui-language";

const compileSource = (source: string, stagedRootScalarReferenceRoles?: true) => {
  const parsed = parseDslSnapshot({ normalizedSource: source, sourceRevision: 0 }, stagedRootScalarReferenceRoles);
  return compileDslDocument(source, {
    preparsed: parsed,
    stagedRootScalarReferenceRoles,
    assignedStatementIds: new Map(parsed.statements.map((_, index) => [index, `fixture:${index}`] as const))
  });
};

const commitAuthoredFixture = (source: string) => {
  const seedText = "nui 1\npoint Seed = coordinate(x: 0, y: 0)";
  const seed = compileSource(seedText, true);
  if (!isLastGoodDslDocument(seed)) throw new Error("Expected an authored store seed");
  useCadDocumentStore.setState({ ...initialCadDocumentState(), sourceText: seedText, docText: seedText,
    doc: seed, currentCompiled: seed, elements: seed.document.elements });
  useCadUiStore.setState(initialCadUiState());
  useCadDocumentStore.getState().commitText(source, "test");
  const compiled = useCadDocumentStore.getState().doc;
  expect(compiled.sourceLexicalNamespace).toBeDefined();
  expect((compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis)?.stagedRootScalarReferenceRoles).toBe(true);
  expect(useCadDocumentStore.getState().diagnostics.filter(d => d.severity === "error")).toEqual([]);
  expect(useCadDocumentStore.getState().docText).toBe(source);
  return compiled;
};

const fixtureSource = (name: string) => name === "nui1-convex-notch.nui"
  ? convexNotchSource
  : seamAllowanceCopySource;

const compileFixture = (name: string) => {
  return compileSource(fixtureSource(name), true);
};

const evaluateFixture = (compiled: ReturnType<typeof compileFixture>) => {
  if (!isLastGoodDslDocument(compiled)) throw new Error("fixture did not compile");
  return evaluateElements(compiled.document.elements, buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: compiled.document.evaluationLimitIndex }));
};

const errorsOf = (compiled: ReturnType<typeof compileFixture>) =>
  compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error");

describe("Module v1 manual fixtures", () => {
  it("compiles and evaluates the convex notch fixture with two independent instances", () => {
    const compiled = compileFixture("nui1-convex-notch.nui");
    expect(errorsOf(compiled)).toEqual([]);
    expect(compiled.document).not.toBeNull();

    const instances = compiled.document!.elements.filter((element) => element.type === "moduleInstance");
    expect(instances.map((element) => element.name)).toEqual(["ノッチ通常", "ノッチ反転"]);
    expect(new Set(instances.map((element) => element.id)).size).toBe(2);

    const result = evaluateFixture(compiled);
    expect(result.errors).toEqual([]);
    const firstSides = compiled.document!.elements
      .filter((element) => element.name === "サイド1")
      .map((element) => result.computedGeometry.get(element.id));
    expect(firstSides).toHaveLength(2);
    expect(firstSides[0]).toBeDefined();
    expect(firstSides[1]).toBeDefined();
    expect(firstSides[0]?.elementId).not.toBe(firstSides[1]?.elementId);

    const heads = compiled.document!.elements
      .filter((element) => element.name === "頭")
      .map((element) => result.computedGeometry.get(element.id));
    expect(heads).toHaveLength(2);
    expect(heads[0]).toMatchObject({ kind: "point" });
    expect(heads[1]).toMatchObject({ kind: "point" });
    if (heads[0]?.kind === "point" && heads[1]?.kind === "point") {
      expect({ x: heads[0].x, y: heads[0].y }).not.toEqual({ x: heads[1].x, y: heads[1].y });
    }
  });

  it("materializes private and exported geometry for the nested seam-allowance fixture", () => {
    const compiled = compileFixture("nui1-seam-allowance-copy.nui");
    expect(errorsOf(compiled)).toEqual([]);
    expect(compiled.document).not.toBeNull();

    const instance = compiled.document!.elements.find((element) => element.name === "写し");
    expect(instance?.type).toBe("moduleInstance");
    expect(instance?.parentGroupId).toBeUndefined();
    const result = evaluateFixture(compiled);
    const presentation=projectCanvasLayerPresentation({compiledDocument:compiled,elements:compiled.document!.elements,evaluation:result,moduleMaterialization:compiled.moduleMaterialization});
    const helper=presentation.layers.find(layer=>layer.name==="Helpers");
    expect(helper).toBeDefined();
    const allChildren=compiled.document!.elements.filter(element=>element.parentGroupId===instance?.id&&element.name);
    const hidden=allChildren.filter(element=>presentation.layerIdByElementId.get(element.id)===helper?.id);
    expect(hidden.map(element=>element.name)).toEqual(["part","part"]);
    expect(hidden.every(element=>result.computedGeometry.has(element.id))).toBe(true);
    const children=allChildren.filter(element=>presentation.layerIdByElementId.get(element.id)!==helper?.id);
    expect(children.map(element => element.name)).toEqual(["脇コピー", "先に縫う", "後で縫う"]);

    expect(result.errors).toEqual([]);
    expect(children.map((element) => result.computedGeometry.get(element.id))).toEqual([
      expect.objectContaining({ kind: "offsetLine" }),
      expect.objectContaining({ kind: "offsetLine" }),
      expect.objectContaining({ kind: "offsetLine" })
    ]);

    const exportedChildren = children.filter((element) => element.name !== "脇コピー");
    expect(exportedChildren.every((element) => element.id.startsWith("module-runtime:"))).toBe(true);
    const origins = compiled.moduleMaterialization!.originByRuntimeElementId;
    expect(origins.get(children[0].id)).toMatchObject({ kind: "moduleBody" });
    expect(origins.get(children[1].id)).toMatchObject({ kind: "moduleBody" });
    expect(origins.get(children[2].id)).toMatchObject({ kind: "moduleBody" });
    const definition = [...compiled.moduleSemanticAnalysis!.definitionsByStatementId.values()]
      .find((candidate) => candidate.name === "縫い代写し");
    expect(definition?.exports.map((entry) => entry.name)).toEqual(["先に縫う", "後で縫う"]);

    const lineCandidates = pickCandidates(compiled.document!.elements, result, {
      activePointPickTarget: null,
      activeLinePickTarget: { elementId: "virtual-after-fixture", parameterKey: "baseLineIds" },
      activeNumericReferencePickTarget: null,
      referenceElements: children,
      moduleSemanticContext: {
        moduleMaterialization: compiled.moduleMaterialization,
        moduleSemanticAnalysis: compiled.moduleSemanticAnalysis,
        sourceLexicalNamespace: compiled.sourceLexicalNamespace,
        statementInfoByElementId: compiled.statementMap!.byElementId
      }
    });
    expect(lineCandidates.map((candidate) => candidate.elementId)).toEqual(
      exportedChildren.map((element) => element.id)
    );
    expect(lineCandidates.flatMap((candidate) => candidate.options)).toEqual(expect.arrayContaining([
      expect.objectContaining({ sourceReference: { base: "写し::先に縫う" } }),
      expect.objectContaining({ sourceReference: { base: "写し::後で縫う" } })
    ]));

    commitAuthoredFixture(seamAllowanceCopySource);
    useCadUiStore.setState({
      activePointPickTarget: null,
      activeNumericReferencePickTarget: null,
      activeLinePickTarget: {
        elementId: "virtual-command-target",
        parameterKey: "baseLineIds",
        insertionIndex: useCadDocumentStore.getState().elements.length
      }
    });
    const storeCompiled = useCadDocumentStore.getState().doc as ReturnType<typeof compileFixture>;
    const storeResult = evaluateFixture(storeCompiled);
    const commandCandidates = activePickCandidates(storeResult);
    const storePrivateId = storeCompiled.document!.elements.find((element) => element.name === "脇コピー")!.id;
    expect(commandCandidates.some((candidate) => candidate.elementId === storePrivateId)).toBe(false);
    expect(commandCandidates.flatMap((candidate) => candidate.options)).toEqual(expect.arrayContaining([
      expect.objectContaining({ sourceReference: { base: "写し::先に縫う", authoredMember: { receiver: "写し", name: "先に縫う" } } }),
      expect.objectContaining({ sourceReference: { base: "写し::後で縫う", authoredMember: { receiver: "写し", name: "後で縫う" } } })
    ]));

    const privateId = children.find((element) => element.name === "脇コピー")!.id;
    expect(result.computedGeometry.get(privateId)).toMatchObject({ kind: "offsetLine", elementId: privateId });
    expect(origins.get(privateId)).toMatchObject({ kind: "moduleBody", instancePath: expect.any(Array) });
    const { result: canvas } = renderHook(() => useCanvasOverlayData({
      evaluation: result,
      elements: compiled.document!.elements,
      selectedElementId: null,
      pointPickCandidates: [],
      viewportSize: { width: 500, height: 400 },
      canvasViewport: DEFAULT_CANVAS_VIEWPORT,


      resolveImageSourceUrl: (sourcePath) => sourcePath
    }));
    expect(canvas.current.offsetLines.some((line) => line.elementId === privateId)).toBe(true);
    expect(hitTestCanvasGeometry({
      screen: canvas.current.overlayOffsetLines.find((line) => line.line.elementId === privateId)!.points[0],
      lines: [],
      offsetLines: canvas.current.overlayOffsetLines,
      points: []
    })).toBe(privateId);

    const pointCandidates = pickCandidates(compiled.document!.elements, result, {
      activePointPickTarget: {
        elementId: "virtual-point-target",
        parameterKey: "point",
        insertionIndex: compiled.document!.elements.length
      },
      activeLinePickTarget: null,
      activeNumericReferencePickTarget: null,
      referenceElements: children,
      moduleSemanticContext: {
        moduleMaterialization: compiled.moduleMaterialization,
        moduleSemanticAnalysis: compiled.moduleSemanticAnalysis,
        sourceLexicalNamespace: compiled.sourceLexicalNamespace,
        statementInfoByElementId: compiled.statementMap!.byElementId
      }
    });
    expect(pointCandidates.map((candidate) => candidate.elementId)).toEqual(
      exportedChildren.map((element) => element.id)
    );

    const numericCandidates = pickCandidates(compiled.document!.elements, result, {
      activePointPickTarget: null,
      activeLinePickTarget: null,
      activeNumericReferencePickTarget: {
        elementId: "virtual-numeric-target",
        parameterKey: "distance",
        property: "length",
        mode: "replace",
        insertionIndex: compiled.document!.elements.length
      },
      moduleSemanticContext: {
        moduleMaterialization: compiled.moduleMaterialization,
        moduleSemanticAnalysis: compiled.moduleSemanticAnalysis,
        sourceLexicalNamespace: compiled.sourceLexicalNamespace,
        statementInfoByElementId: compiled.statementMap!.byElementId
      }
    });
    expect(numericCandidates.some((candidate) => candidate.elementId === privateId)).toBe(false);
    expect(numericCandidates.flatMap((candidate) => candidate.options).map((option) =>
      option.kind === "numericReference" ? option.expression : null
    )).toContain("写し::先に縫う.length");

    const propertyOptions = elementParameterReferenceOptionsForPosition({
      referenceElements: children,
      elementToken: "脇コピー",
      evaluation: result,
      moduleSemanticContext: {
        moduleMaterialization: compiled.moduleMaterialization,
        moduleSemanticAnalysis: compiled.moduleSemanticAnalysis,
        sourceLexicalNamespace: compiled.sourceLexicalNamespace,
        statementInfoByElementId: compiled.statementMap!.byElementId
      }
    });
    expect(propertyOptions).toEqual([]);

    const allCandidates = pickCandidates(compiled.document!.elements, result, {
      activePointPickTarget: null,
      activeLinePickTarget: {
        elementId: "virtual-all-target",
        parameterKey: "baseLineIds",
        insertionIndex: compiled.document!.elements.length
      },
      activeNumericReferencePickTarget: null,
      moduleSemanticContext: {
        moduleMaterialization: compiled.moduleMaterialization,
        moduleSemanticAnalysis: compiled.moduleSemanticAnalysis,
        sourceLexicalNamespace: compiled.sourceLexicalNamespace,
        statementInfoByElementId: compiled.statementMap!.byElementId
      }
    });
    expect(allCandidates.some((candidate) => candidate.elementId === instance!.id)).toBe(false);
  });

  it("keeps module geometry inputs read-only and private exports opaque", () => {
    const mutation = compileSource([
      "nui 1",
      "module M(path: line) {",
      "  move path (from: path#start, to: path#end, scale: 1, angleDeg: 0, mirrorX: false)",
      "}",
      "line Base = segment(start: (0, 0), end: (10, 0))",
      "instance Call = M(path: Base)"
    ].join("\n"), true);
    expect(errorsOf(mutation).some((diagnostic) => diagnostic.code === "module-geometry-parameter-mutation")).toBe(true);

    const privateReference = compileSource([
      "nui 1",
      "module M() {",
      "  point Private = coordinate(x: 0, y: 0)",
      "}",
      "instance Call = M()",
      "point Root = offset(from: Call.Private, dx: 1, dy: 1)"
    ].join("\n"), true);
    expect(errorsOf(privateReference).some((diagnostic) => diagnostic.code === "module-private-member")).toBe(true);
  });

  it("uses source lexical scope for private geometry and nested export candidates", () => {
    const source = [
      "nui 1",
      "module Inner() {",
      "  line Out_dot = segment(start: (0, 0), end: (10, 0))",
      "  point Point_dot = coordinate(x: 0, y: 0)",
      "  point PrivateStart_dot = coordinate(x: 0, y: 0)",
      "  point PrivateEnd_dot = coordinate(x: 5, y: 0)",
      "  line ForwardTarget = segment(start: (0, 0), end: (3, 0))",
      "  line Private_dot = segment(start: (0, 0), end: (5, 0))",
      "  line PrivateUse = segment(start: (0, 0), end: (3, 0))",
      "  namespace OuterScope {",
      "    line ScopedPrivate = segment(start: (0, 0), end: (5, 0))",
      "    namespace InnerScope {",
      "      line ScopedUse = segment(start: (0, 0), end: (3, 0))",
      "    }",
      "  }",
      "  namespace SiblingScope {",
      "    line SiblingPrivate = segment(start: (0, 0), end: (5, 0))",
      "    line SiblingUse = segment(start: (0, 0), end: (3, 0))",
      "  }",
      "  export { Out_dot: Out_dot, Point_dot: Point_dot }",
      "}",
      "module Outer() {",
      "  instance First_dot = Inner()",
      "  instance Second_dot = Inner()",
      "  line OuterTarget = segment(start: (0, 0), end: (3, 0))",
      "}",
      "instance OuterCall = Outer()",
      "instance RootInst_dot = Inner()",
      "line RootTarget = segment(start: (0, 0), end: (3, 0))"
    ].join("\n");
    const compiled = compileSource(source);
    expect(errorsOf(compiled)).toEqual([]);
    const result = evaluateFixture(compiled);
    expect(result.errors).toEqual([]);
    const elements = compiled.document!.elements;
    const context = {
      moduleMaterialization: compiled.moduleMaterialization,
      moduleSemanticAnalysis: compiled.moduleSemanticAnalysis,
      sourceLexicalNamespace: compiled.sourceLexicalNamespace,
      statementInfoByElementId: compiled.statementMap!.byElementId
    };
    const byNameAndParent = (name: string, parentName: string) => {
      const parent = elements.find((element) => element.name === parentName && element.type === "moduleInstance");
      return elements.find((element) => element.name === name && element.parentGroupId === parent?.id)!;
    };
    const firstPrivate = byNameAndParent("Private_dot", "First_dot");
    const secondPrivate = byNameAndParent("Private_dot", "Second_dot");
    const firstPrivateUse = byNameAndParent("PrivateUse", "First_dot");
    const ancestry = (element: typeof elements[number]) => {
      const names: string[] = [];
      let parentId = element.parentGroupId;
      while (parentId) {
        const parent = elements.find((candidate) => candidate.id === parentId);
        if (!parent) break;
        names.push(parent.name);
        parentId = parent.parentGroupId;
      }
      return names;
    };
    const firstScopedPrivate = elements.find((element) => element.name === "ScopedPrivate" && ancestry(element).includes("First_dot"))!;
    const firstScopedUse = elements.find((element) => element.name === "ScopedUse" && ancestry(element).includes("First_dot"))!;
    const firstSiblingPrivate = elements.find((element) => element.name === "SiblingPrivate" && ancestry(element).includes("First_dot"))!;
    const firstSiblingUse = elements.find((element) => element.name === "SiblingUse" && ancestry(element).includes("First_dot"))!;
    const outerTarget = elements.find((element) => element.name === "OuterTarget")!;
    const rootTarget = elements.find((element) => element.name === "RootTarget")!;
    const lineCandidatesFor = (targetElementId: string) => pickCandidates(elements, result, {
      activePointPickTarget: null,
      activeLinePickTarget: { elementId: targetElementId, parameterKey: "baseLines" },
      activeNumericReferencePickTarget: null,
      referenceElements: elements,
      moduleSemanticContext: context
    });
    const candidateIdsFor = (targetElementId: string) => new Set(lineCandidatesFor(targetElementId).map((candidate) => candidate.elementId));

    // Same materialized instance is not sufficient: a forward private source
    // is not visible, while the authored private source is visible afterwards.
    const firstCandidates = candidateIdsFor(firstPrivateUse.id);
    expect(firstCandidates.has(firstPrivate.id)).toBe(true);
    const forwardCandidates = candidateIdsFor(byNameAndParent("ForwardTarget", "RootInst_dot").id);
    expect(forwardCandidates.has(byNameAndParent("Private_dot", "RootInst_dot").id)).toBe(false);
    const siblingCandidates = candidateIdsFor(secondPrivate.id);
    expect(siblingCandidates.has(firstPrivate.id)).toBe(false);
    expect(candidateIdsFor(firstScopedUse.id).has(firstScopedPrivate.id)).toBe(true);
    expect(candidateIdsFor(firstSiblingUse.id).has(firstScopedPrivate.id)).toBe(false);
    expect(candidateIdsFor(firstSiblingUse.id).has(firstSiblingPrivate.id)).toBe(true);

    // Nested export is visible in the caller Module body, but neither nested
    // child nor private geometry leaks to the root document.
    const outerCandidates = candidateIdsFor(outerTarget.id);
    const firstExport = byNameAndParent("Out_dot", "First_dot");
    const rootExport = byNameAndParent("Out_dot", "RootInst_dot");
    expect(outerCandidates.has(firstExport.id)).toBe(true);
    expect(outerCandidates.has(firstPrivate.id)).toBe(false);
    expect(outerCandidates.has(rootExport.id)).toBe(false);
    const rootCandidates = candidateIdsFor(rootTarget.id);
    expect(rootCandidates.has(rootExport.id)).toBe(true);
    expect(rootCandidates.has(firstExport.id)).toBe(false);
    expect(rootCandidates.has(firstPrivate.id)).toBe(false);
  });

  it("adopts an exported line from the command pick path as canonical source syntax", () => {
    const source = [
      "nui 1",
      "module M() {",
      "  line Out = segment(start: (0, 0), end: (10, 0))",
      "  export { Out: Out }",
      "}",
      "instance I = M()",
      "line Base = segment(start: (0, 0), end: (5, 0))",
      "line Use = offset(sources: [Base], distance: 1)"
    ].join("\n");
    commitAuthoredFixture(source);
    const compiled = useCadDocumentStore.getState().doc as ReturnType<typeof compileFixture>;
    const result = evaluateFixture(compiled);
    const use = compiled.document!.elements.find((element) => element.name === "Use")!;
    useCadUiStore.setState({
      activePointPickTarget: null,
      activeNumericReferencePickTarget: null,
      activeLinePickTarget: {
        elementId: use.id,
        parameterKey: "baseLineIds"
      }
    });
    const candidates = activePickCandidates(result);
    const exported = candidates.flatMap((candidate) => candidate.options
      .map((option) => ({ candidate, option }))
      .filter(({ option }) => option.kind === "line" && option.sourceReference?.base === "I::Out"))[0];
    expect(exported?.option).toBeDefined();
    if (!exported) return;
    expect(applyPickReference(pickRefForOption(exported.candidate.elementId, exported.option), result)).toBe(true);
    finishLinePick();
    expect(useCadDocumentStore.getState().sourceText).toContain("I.Out");
    expect(useCadDocumentStore.getState().sourceText).not.toContain("module-runtime:");
    expect(errorsOf(compileSource(useCadDocumentStore.getState().sourceText, true))).toEqual([]);
  });

  it("seeds qualified point and line lists through the current Canvas candidates", () => {
    const source = [
      "nui 1",
      "module M() {",
      "  line Out = segment(start: (0, 0), end: (10, 0))",
      "  point P = coordinate(x: 0, y: 0)",
      "  export { Out: Out, P: P }",
      "}",
      "instance I = M()",
      "line LineUse = offset(sources: [I.Out], distance: 1, side: @left, closed: false, suppressTrimWarnings: false)",
      "line PointUse = polyline(points: [I.P], closed: false)"
    ].join("\n");
    commitAuthoredFixture(source);
    const elements = useCadDocumentStore.getState().elements;
    const lineUse = elements.find((element) => element.name === "LineUse");
    const pointUse = elements.find((element) => element.name === "PointUse");
    expect(lineUse).toBeDefined();
    expect(pointUse).toBeDefined();
    if (!lineUse || !pointUse) return;

    startLinePick({ elementId: lineUse.id, parameterKey: "baseLineIds" });
    const seededLine = useCadUiStore.getState().activePickModeSession?.draft[0];
    expect(seededLine).toMatchObject({ kind: "line", sourceReference: { base: "I::Out" } });
    const lineCandidate = activePickCandidates().flatMap((candidate) => candidate.options
      .map((option) => ({ candidate, option })))
      .find(({ option }) => option.kind === "line" && option.sourceReference?.base === "I::Out");
    expect(lineCandidate).toBeDefined();
    if (!lineCandidate) return;
    expect(applyPickReference(pickRefForOption(lineCandidate.candidate.elementId, lineCandidate.option))).toBe(true);
    expect(useCadUiStore.getState().activePickModeSession?.draft).toEqual([]);
    expect(applyPickReference(pickRefForOption(lineCandidate.candidate.elementId, lineCandidate.option))).toBe(true);
    expect(useCadUiStore.getState().activePickModeSession?.draft).toHaveLength(1);

    startPointPick({ elementId: pointUse.id, parameterKey: "points" });
    const seededPoint = useCadUiStore.getState().activePickModeSession?.draft[0];
    expect(seededPoint).toMatchObject({
      kind: "point",
      sourceReference: { base: "I::P" }
    });
    const pointCandidate = activePickCandidates().flatMap((candidate) => candidate.options
      .map((option) => ({ candidate, option })))
      .find(({ option }) => option.kind === "point" && option.sourceReference?.base === "I::P");
    expect(pointCandidate).toBeDefined();
    if (!pointCandidate) return;
    expect(applyPickReference(pickRefForOption(pointCandidate.candidate.elementId, pointCandidate.option))).toBe(true);
    expect(useCadUiStore.getState().activePickModeSession?.draft).toEqual([]);
    expect(applyPickReference(pickRefForOption(pointCandidate.candidate.elementId, pointCandidate.option))).toBe(true);
    expect(useCadUiStore.getState().activePickModeSession?.draft).toHaveLength(1);
  });

  it("lowers point-list members to the exact visible instance without admitting the private point", () => {
    const source = `nui 1
module M(x: number) {
  point P = coordinate(x: x, y: 0)
  point Private = coordinate(x: x, y: 50)
  line L = segment(start: P, end: (x, 20))
  export { P: P, L: L }
}
instance First = M(x: 5)
instance Second = M(x: 20)
line Trace = polyline(points: [First.P, Second.L#end], closed: false)`;
    const compiled = compileSource(source, true);
    expect(errorsOf(compiled)).toEqual([]);
    const elements = compiled.document!.elements;
    const firstId = elements.find(element => element.name === "First")!.id;
    const secondId = elements.find(element => element.name === "Second")!.id;
    const firstPoint = elements.find(element => element.name === "P" && element.parentGroupId === firstId)!;
    const secondLine = elements.find(element => element.name === "L" && element.parentGroupId === secondId)!;
    const trace = elements.find(element => element.name === "Trace")!;
    expect(trace).toMatchObject({ type: "polyline", points: [
      { mode: "reference", pointId: firstPoint.id },
      { mode: "derived", elementId: secondLine.id, pointKey: "end" }
    ] });
    expect(evaluateFixture(compiled).errors).toEqual([]);
    const leaked = compileSource(source.replace("First.P", "First.Private"), true);
    expect(leaked.document).toBeNull();
  });

  it("adopts qualified Module exports and retains their endpoint selectors", () => {
    const source = [
      "nui 1",
      "module M_dot() {",
      "  line Out_dot = segment(start: (0, 0), end: (10, 0))",
      "  point Point_dot = coordinate(x: 0, y: 0)",
      "  export { Out_dot: Out_dot, Point_dot: Point_dot }",
      "}",
      "instance I_dot = M_dot()",
      "line Base = segment(start: (0, 0), end: (5, 0))",
      "line LineUse = offset(sources: [Base], distance: 1)",
      "line PointUse = polar(start: (0, 0), angle: 0, length: 5)"
    ].join("\n");
    commitAuthoredFixture(source);
    const compiled = useCadDocumentStore.getState().doc as ReturnType<typeof compileFixture>;
    expect(errorsOf(compiled)).toEqual([]);
    const result = evaluateFixture(compiled);
    const lineUse = compiled.document!.elements.find((element) => element.name === "LineUse")!;
    const pointUse = compiled.document!.elements.find((element) => element.name === "PointUse")!;

    useCadUiStore.setState({
      activePointPickTarget: null,
      activeNumericReferencePickTarget: null,
      activeLinePickTarget: { elementId: lineUse.id, parameterKey: "baseLineIds" }
    });
    const lineCandidates = activePickCandidates(result);
    const exportBase = 'I_dot::Out_dot';
    const exportLine = lineCandidates.flatMap((candidate) => candidate.options
      .map((option) => ({ candidate, option }))
      .filter(({ option }) => option.kind === "line" && option.sourceReference?.base === exportBase))[0];
    expect(exportLine?.option).toBeDefined();
    if (!exportLine) return;
    expect(applyPickReference(pickRefForOption(exportLine.candidate.elementId, exportLine.option), result)).toBe(true);
    finishLinePick();
    expect(useCadDocumentStore.getState().sourceText).toContain('I_dot.Out_dot');
    expect(useCadDocumentStore.getState().sourceText).not.toContain("module-runtime:");

    const afterLine = useCadDocumentStore.getState().doc as ReturnType<typeof compileFixture>;
    expect(errorsOf(afterLine)).toEqual([]);
    useCadUiStore.setState({
      activePointPickTarget: { elementId: pointUse.id, parameterKey: "startPoint" },
      activeNumericReferencePickTarget: null,
      activeLinePickTarget: null
    });
    const pointCandidates = activePickCandidates(evaluateFixture(afterLine));
    const exportEndpoint = pointCandidates.flatMap((candidate) => candidate.options
      .map((option) => ({ candidate, option }))
      .filter(({ option }) => option.kind === "point" &&
        option.sourceReference?.base === exportBase &&
        option.sourceReference.pointKey === "start"))[0];
    expect(exportEndpoint?.option).toBeDefined();
    if (!exportEndpoint) return;
    expect(applyPickReference(
      pickRefForOption(exportEndpoint.candidate.elementId, exportEndpoint.option),
      evaluateFixture(afterLine)
    )).toBe(true);
    expect(useCadDocumentStore.getState().sourceText).toContain('start: I_dot.Out_dot#start');
    expect(useCadDocumentStore.getState().sourceText).not.toContain("module-runtime:");
    expect(errorsOf(compileSource(useCadDocumentStore.getState().sourceText, true))).toEqual([]);
  });
});
