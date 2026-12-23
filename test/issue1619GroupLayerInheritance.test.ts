import { describe, expect, it } from "vitest";
import {
  compileDslDocument,
  parseDsl,
  queryDslDefinition,
  queryDslReferences,
  queryDslRenameTarget,
  planDslRenameEditsResult,
  queryDslFormatting,
  type CompiledDslDocument
} from "@nuinuicad/nui-language";
import { compileFreshCanonicalText } from "@nuinuicad/nui-language/document";
import {
  canvasLayerVisibleElementIds,
  projectCanvasLayerPresentation
} from "../src/model/canvasLayerPresentation";
import { projectEffectiveDrawableLayers } from "../src/model/effectiveDrawableLayer";
import { evaluateElements } from "../src/geometry/evaluate";
import { buildEvaluationOptions } from "../src/geometry/productionEvaluationContext";
import { referencePickCandidates } from "../src/model/referencePickCandidates";
import type { EvaluationResult } from "../src/types/geometry";

const compile = (source: string) => {
  const preparsed = parseDsl(source);
  const ids = new Map(preparsed.statements.map((_, index) => [index, `issue1619:statement:${index}`] as const));
  const compiled = compileDslDocument(source, {
    preparsed,
    assignedStatementIds: ids,
    assignedElementIds: ids
  });
  return { preparsed, ids, compiled };
};

const errors = (compiled: CompiledDslDocument) => compiled.diagnostics.filter(diagnostic => diagnostic.severity === "error");
const emptyEvaluation = (): EvaluationResult => ({ computedGeometry: new Map(), errors: [], warnings: [] });

describe("#1619 Slice A ordered geometry-set Layer assignment", () => {
  const source = [
    "nui 1",
    "layer outline",
    "layer seam",
    "group OuterSet = Outer::*",
    "apply OuterSet(layer: seam)",
    "group InnerSet = Outer::Middle::Inner::*",
    "apply InnerSet(layer: outline)",
    "namespace Outer {",
    "  namespace Middle {",
    "    line Inherited = segment(start: (0, 0), end: (10, 0))",
    "    line Explicit in outline = segment(start: (0, 1), end: (10, 1))",
    "    line ExplicitDefault in default = segment(start: (0, 2), end: (10, 2))",
    "    namespace Inner {",
    "      line NestedOverride = segment(start: (0, 3), end: (10, 3))",
    "    }",
    "    extract Parts(source: Inherited, parts: [plain: start..end, part in outline: start..end])",
    "    extract HeadOnly in outline(source: Inherited, parts: [headOnly: start..end])",
    "    extract HeadAndPart in outline(source: Inherited, parts: [partWins in seam: start..end])",
    "  }",
    "}",
    "line Root = segment(start: (0, 4), end: (10, 4))"
  ].join("\n");

  it("keeps Group assignments source-owned, scoped, span-accurate, and serializable", () => {
    const { preparsed, ids, compiled } = compile(source);
    expect(preparsed.diagnostics).toEqual([]);
    expect(errors(compiled)).toEqual([]);

    const namespace = compiled.sourceLexicalNamespace!;
    const plans = [...namespace.geometrySetApplyPlans!.values()];
    expect(plans).toHaveLength(2);
    const layerId = (name: string) => ids.get(compiled.statements.findIndex(statement => statement.kind === "layerDeclaration" && statement.name === name));
    const operands = plans.map(plan => plan.operands.find(operand => operand.role === "layer")!);
    expect(operands.map(operand => operand.declarationStatementId)).toEqual([layerId("seam"), layerId("outline")]);
    expect(operands.map(operand => {
      const span = operand.selector.physicalSpan!.segments[0]!;
      return source.slice(span.from, span.to);
    })).toEqual(["seam", "outline"]);
    expect(compiled.document!.elements.some(element => ["Outer", "Middle", "Inner", "OuterSet", "InnerSet"].includes(element.name))).toBe(false);
    const edits = queryDslFormatting({ normalizedSource: source, options: { tabSize: 2, insertSpaces: true } });
    const serialized = [...edits].sort((a,b)=>b.range.from-a.range.from).reduce((text, edit)=>text.slice(0, edit.range.from)+edit.newText+text.slice(edit.range.to),source);
    expect(serialized).toContain("namespace Outer {");
    expect(serialized).toContain("apply OuterSet(layer: seam)");
    expect(serialized).toContain("apply InnerSet(layer: outline)");
    expect(errors(compile(serialized).compiled)).toEqual([]);
  });

  it("resolves Group Layer references through Definition, References, and Rename", () => {
    const text = "nui 1\nlayer seam\ngroup GSet = G::*\napply GSet(layer: seam)\nnamespace G {\n  line L = segment(start: (0, 0), end: (1, 0))\n}";
    const { compiled } = compile(text);
    expect(errors(compiled)).toEqual([]);
    const source = { normalizedSource: text, sourceRevision: 0 };
    const semantic = { sourceRevision: 0, sourceText: text, compiled };
    const referenceStart = text.indexOf("layer: seam") + "layer: ".length;
    const layerStart = text.indexOf("layer seam") + "layer ".length;
    const definition = queryDslDefinition({ source, position: referenceStart + 1, semantic });
    expect(definition).toEqual({
      declarationRange: { from: layerStart, to: layerStart + "seam".length },
      referenceRange: { from: referenceStart, to: referenceStart + "seam".length }
    });
    const references = queryDslReferences({ source, position: layerStart + 1, semantic });
    expect(references?.referenceRanges.map(range => text.slice(range.from, range.to))).toEqual(["seam"]);
    const renameSnapshot = { source, semantic };
    expect(queryDslRenameTarget(renameSnapshot, referenceStart)).toMatchObject({ oldName: "seam" });
    const rename = planDslRenameEditsResult(renameSnapshot, referenceStart, "stitch");
    expect(rename.status).toBe("ok");
    if (rename.status === "ok") {
      const renamed = [...rename.plan.edits].sort((a, b) => b.from - a.from).reduce(
        (current, edit) => current.slice(0, edit.from) + edit.newText + current.slice(edit.to), text
      );
      expect(renamed).toContain("layer stitch");
      expect(renamed).toContain("apply GSet(layer: stitch)");
      expect(errors(compile(renamed).compiled)).toEqual([]);
    }
  });

  it("formats Group Layer references without rewriting their syntax", () => {
    const source = "nui 1\nlayer seam\ngroup GSet = G::*\napply GSet(layer: seam)\nnamespace G {\nline L = segment(start: (0, 0), end: (1, 0))\n}";
    const edits = queryDslFormatting({
      normalizedSource: source,
      options: { tabSize: 2, insertSpaces: true }
    });
    const formatted = [...edits].sort((left, right) => right.range.from - left.range.from).reduce(
      (current, edit) => current.slice(0, edit.range.from) + edit.newText + current.slice(edit.range.to),
      source
    );

    expect(formatted).toBe([
      "nui 1",
      "layer seam",
      "group GSet = G::*",
      "apply GSet(layer: seam)",
      "namespace G {",
      "  line L = segment(",
      "    start: (0, 0),",
      "    end: (1, 0),",
      "  )",
      "}"
    ].join("\n"));
    expect(errors(compile(formatted).compiled)).toEqual([]);
  });

  it("applies nearest Group inheritance while preserving drawable overrides and default", () => {
    const { compiled } = compile(source);
    expect(errors(compiled)).toEqual([]);
    const document = compiled.document!;
    const presentation = projectCanvasLayerPresentation({
      compiledDocument: compiled,
      elements: document.elements,
      evaluation: emptyEvaluation()
    });
    const element = (name: string) => document.elements.find(candidate => candidate.name === name)!;
    const layer = (name: string) => presentation.layers.find(candidate => candidate.name === name)!.id;
    const inheritedNames = ["Inherited", "plain"];
    for (const name of inheritedNames) {
      const value = element(name);
      expect(presentation.layerIdByElementId.get(value.id)).toBe(layer("seam"));
    }
    for (const name of ["Explicit", "NestedOverride", "part", "headOnly"]) {
      expect(presentation.layerIdByElementId.get(element(name).id)).toBe(layer("outline"));
    }
    expect(presentation.layerIdByElementId.get(element("partWins").id)).toBe(layer("seam"));
    expect(presentation.layerIdByElementId.get(element("ExplicitDefault").id)).toBe(layer("default"));
    expect(presentation.layerIdByElementId.get(element("Root").id)).toBe(layer("default"));

    const hidden = { ...presentation, hiddenLayerIds: new Set([layer("seam")]) };
    expect(canvasLayerVisibleElementIds(new Set(document.elements.map(item => item.id)), hidden).has(element("Inherited").id)).toBe(false);
    expect(canvasLayerVisibleElementIds(new Set(document.elements.map(item => item.id)), hidden).has(element("Explicit").id)).toBe(true);

    const changed = compile(source.replace("apply OuterSet(layer: seam)", "apply OuterSet(layer: outline)"));
    const changedDocument = changed.compiled.document!;
    const changedPresentation = projectCanvasLayerPresentation({
      compiledDocument: changed.compiled,
      elements: changedDocument.elements,
      evaluation: emptyEvaluation()
    });
    const changedInherited = changedDocument.elements.find(candidate => candidate.name === "Inherited")!;
    expect(changedPresentation.layerIdByElementId.get(changedInherited.id)).toBe(
      changedPresentation.layers.find(candidate => candidate.name === "outline")!.id
    );
  });

  it("rejects retired Gate/Style headers and uses ordered apply with real conditional computation", () => {
    const old = compile("nui 1\nlayer seam\ngroup G in seam (visible: true, enabled: false) {\nline L = segment(start: (0,0), end: (10,0))\n}");
    expect(errors(old.compiled).map(d => d.code)).toContain("namespace-group-block-retired");
    const { compiled } = compile([
      "nui 1", "layer seam", "style Mark {", "  width: 4px,", "}",
      "group GSet = G::*", "apply GSet(layer: seam, style: Mark)", "namespace G {",
      "if (false) {", "line L = segment(start: (0, 0), end: (10, 0))", "}", "}"
    ].join("\n"));
    expect(errors(compiled)).toEqual([]);
    const line = compiled.document!.elements.find(element => element.name === "L")!;
    expect(line.effectiveApplyLayer?.layerName).toBe("seam");
    const evaluated = evaluateElements(compiled.document!.elements, buildEvaluationOptions({
      compiledDocument: compiled, evaluationLimitIndex: compiled.document!.evaluationLimitIndex
    }));
    expect(evaluated.computedGeometry.has(line.id)).toBe(false);
  });

  it("reports undefined, non-Layer, inaccessible, ambiguous, and retired @ apply references", () => {
    const cases = [
      ["", "missing"],
      ["point P = coordinate(x: 0, y: 0)\n", "P"],
      ["namespace N {\n layer local\n}\n", "local"],
      ["layer seam\nlayer seam\n", "seam"],
      ["layer seam\n", "@seam"]
    ] as const;
    for (const [declarations, name] of cases) {
      const text = `nui 1\n${declarations}group GSet = []\napply GSet(layer: ${name})`;
      const { compiled } = compile(text);
      expect(errors(compiled).length, text).toBeGreaterThan(0);
      expect(errors(compiled).some(d => d.physicalSpan?.segments.some(span=>text.slice(span.from,span.to).includes(name.replace("@","")))),text).toBe(true);
    }
  });

  it("inherits caller Group membership through existing Module instances without capturing Module scopes", () => {
    const moduleSource = [
      "nui 1",
      "layer seam",
      "group CallerSet = Caller::*",
      "apply CallerSet(layer: seam)",
      "module M() {",
      "  line Body = segment(start: (0, 0), end: (10, 0))",
      "  layer local",
      "  group LocalSet = Local::*",
      "  apply LocalSet(layer: local)",
      "  namespace Local {",
      "    line LocalBody = segment(start: (0, 1), end: (10, 1))",
      "  }",
      "}",
      "namespace Caller {",
      "  instance One = M()",
      "}",
      "instance Independent = M()"
    ].join("\n");
    const { compiled } = compile(moduleSource);
    expect(errors(compiled)).toEqual([]);
    const document = compiled.document!;
    const presentation = projectCanvasLayerPresentation({
      compiledDocument: compiled,
      moduleMaterialization: compiled.moduleMaterialization,
      elements: document.elements,
      evaluation: emptyEvaluation()
    });
    const origins = compiled.moduleMaterialization!.originByRuntimeElementId;
    const runtimeIdForSourceName = (name: string, receiver = "One") => {
      const sourceIndex = compiled.statements.findIndex(statement => statement.name === name);
      const sourceId = `issue1619:statement:${sourceIndex}`;
      const callIndex = compiled.statements.findIndex(statement => statement.kind === "moduleInstance" && statement.name === receiver);
      const callId = `issue1619:statement:${callIndex}`;
      return [...origins].find(([, origin]) => origin.kind === "moduleBody" && origin.sourceStatementId === sourceId && origin.instancePath.includes(callId))?.[0];
    };
    const bodyId = runtimeIdForSourceName("Body");
    const localBodyId = runtimeIdForSourceName("LocalBody");
    expect(bodyId).toBeDefined();
    expect(localBodyId).toBeDefined();
    expect(presentation.layerIdByElementId.get(bodyId!)).toBe(presentation.layers.find(layer => layer.name === "seam")?.id);
    // New apply precedence is inner definition first, caller last.
    expect(presentation.layerIdByElementId.get(localBodyId!)).toBe(presentation.layers.find(layer => layer.name === "seam")?.id);
    const independentLocal = runtimeIdForSourceName("LocalBody", "Independent")!;
    expect(independentLocal).toBeDefined();
    expect(presentation.layerIdByElementId.get(independentLocal)).toBe(presentation.layers.find(layer => layer.name === "local" && layer.id === presentation.layerIdByElementId.get(independentLocal))?.id);
    expect(presentation.layerIdByElementId.get(independentLocal)).not.toBe(presentation.layerIdByElementId.get(localBodyId!));
  });

  it("keeps inherited drawables as single ordinary Reference Pick candidates", () => {
    const { currentCompiled: compiled } = compileFreshCanonicalText([
      "nui 1",
      "layer seam",
      "group GSet = G::*", "apply GSet(layer: seam)", "namespace G {",
      "  line L = segment(start: (0, 0), end: (10, 0))",
      "}"
    ].join("\n"));
    if (!compiled.document) throw new Error("Group fixture did not produce a compiled document");
    const evaluation = evaluateElements(compiled.document.elements, buildEvaluationOptions({
      compiledDocument: compiled,
      evaluationLimitIndex: compiled.document.evaluationLimitIndex
    }));
    expect(evaluation.errors).toEqual([]);

    const line = compiled.document.elements.find(element => element.name === "L");
    expect(line).toBeDefined();
    const candidates = referencePickCandidates({ compiled, evaluation, target: null });
    expect(candidates.filter(candidate => candidate.elementId === line!.id)).toHaveLength(1);
    expect(candidates.find(candidate => candidate.elementId === line!.id)).toMatchObject({
      elementId: line!.id,
      actualGeometryInterface: "line"
    });
  });

  it("feeds runtime ancestry into the shared effective membership projection", () => {
    const { compiled } = compile(source);
    const document = compiled.document!;
    const assignmentByElementId = new Map(document.sourceLayerMembershipsByElementId!);
    for (const element of document.elements) if (element.effectiveApplyLayer) {
      assignmentByElementId.set(element.id, { ...element.effectiveApplyLayer, explicit: true });
    }
    const effective = projectEffectiveDrawableLayers({
      elements: document.elements,
      assignmentByElementId
    });
    const inherited = document.elements.find(element => element.name === "Inherited")!;
    const seam = compiled.sourceLexicalNamespace!.layerDeclarations.find(layer => layer.name === "seam")!;
    expect(effective.get(inherited.id)).toEqual(expect.objectContaining({
      layerIdentity: seam.statementId,
      layerName: "seam"
    }));
  });
});
