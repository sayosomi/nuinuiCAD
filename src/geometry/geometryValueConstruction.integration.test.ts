import { describe, expect, inject, it } from "vitest";
import { compileDslDocument, geometryValueOccurrenceKey, queryDslDefinition } from "@nuinuicad/nui-language";
import { parseDslSnapshot } from "@nuinuicad/nui-language";
import { buildEvaluationOptions } from "./productionEvaluationContext";
import { evaluateElements } from "./evaluate";
import { projectCanvasLayerPresentation, canvasLayerVisibleElementIds } from "../model/canvasLayerPresentation";
import { runtimeGeometryDiagnostics } from "./runtimeGeometryDiagnostics";
import { evaluationPayloadToResult } from "./evaluationPayload";
import { evaluateWithRustOptions } from "../../test/evaluationParitySupport";
import type { LastGoodDslDocument } from "@nuinuicad/nui-language/document";

const evaluateWithProvidedRust = (
  elements: Parameters<typeof evaluateWithRustOptions>[1],
  options: Parameters<typeof evaluateWithRustOptions>[2]
) => {
  const prebuiltBinaryPath = inject("rustFixtureParityBinaryPath" as never) as unknown;
  if (typeof prebuiltBinaryPath !== "string" || prebuiltBinaryPath.trim().length === 0) {
    throw new Error("rustFixtureParityBinaryPath was not provided as a non-empty path");
  }
  return evaluateWithRustOptions(process.cwd(), elements, options, { prebuiltBinaryPath });
};

const compile = (source: string, sourceRevision = 0) => {
  const parsed = parseDslSnapshot({ normalizedSource: source, sourceRevision }, true);
  const compiled = compileDslDocument(source, {
    preparsed: parsed,
    stagedRootScalarReferenceRoles: true,
    assignedStatementIds: new Map(parsed.statements.map((_, index) => [index, `geometry-value-runtime:${index}`]))
  });
  return compiled as LastGoodDslDocument;
};

const evaluate = (source: string) => {
  const compiled = compile(source);
  expect(compiled.diagnostics).toEqual([]);
  expect(compiled.document).not.toBeNull();
  const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined });
  const result = evaluateElements(
    compiled.document!.elements,
    options
  );
  return { compiled, result };
};

describe("pure geometry construction runtime", () => {
  it("evaluates mirrorCopy as display-only independent source groups", () => {
    const compiled = compile([
      "nui 1",
      "line First = segment(start: (1, 2), end: (4, 6))",
      "line Second = segment(start: (20, 1), end: (27, 5))",
      "line Preview = mirrorCopy(axis1: (0, 0), axis2: (0, 10), baseLines: [First, Second])"
    ].join("\n"));
    expect(compiled.diagnostics).toEqual([]);
    const result = evaluateElements(compiled.document!.elements, buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined }));
    const previewId = compiled.document!.elements.find((element) => element.name === "Preview")!.id;
    const previews = result.mirrorCopyPreviews?.get(previewId)?.groups;

    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.has(previewId)).toBe(false);
    expect(previews?.map((group) => group.segments.length)).toEqual([1, 1]);
  });

  it("rejects the obsolete pure path value form of mirrorCopy", () => {
    const source = [
      "nui 1",
      "line Base = segment(start: (0, 0), end: (10, 0))",
      "const Mirrored: path = mirrorCopy(axis1: (0, 0), axis2: (0, 10), baseLines: [Base])"
    ].join("\n");
    const compiled = compile(source);

    expect(compiled.diagnostics.some((diagnostic) => diagnostic.message.toLowerCase().includes("mirrorcopy"))).toBe(true);
    expect((compiled.geometryValueProgram ?? []).some((entry) => entry.construction.kind === "mirrorCopy")).toBe(false);
  });

  it("resolves mirrorCopy namespace-qualified paths inside the owning Module scope", () => {
    const compiled = compile([
      "nui 1",
      "module Piece() {",
      "  point Axis1 = coordinate(x: 0, y: 0)",
      "  point Axis2 = coordinate(x: 0, y: 10)",
      "  namespace HalfPattern {",
      "    line Shoulder = segment(start: (20, 0), end: (30, 0))",
      "  }",
      "  line FullPattern = mirrorCopy(axis1: Axis1, axis2: Axis2, baseLines: [HalfPattern::Shoulder])",
      "}",
      "instance Draft = Piece()"
    ].join("\n"));

    expect(compiled.diagnostics).toEqual([]);
  });

  it("resolves nested Module names and mixed individual inputs into preview groups", () => {
    const { compiled, result } = evaluate([
      "nui 1",
      "module Piece() {",
      "  point Axis1 = coordinate(x: 0, y: 0)",
      "  point Axis2 = coordinate(x: 0, y: 10)",
      "  line Individual = segment(start: (5, 0), end: (8, 2))",
      "  namespace HalfPattern {",
      "    line Shoulder = segment(start: (20, 0), end: (25, 0))",
      "    namespace Detail {",
      "      line Dart = segment(start: (30, 0), end: (33, 3))",
      "    }",
      "  }",
      "  line FullPattern = mirrorCopy(axis1: Axis1, axis2: Axis2, baseLines: [Individual, HalfPattern::Shoulder, HalfPattern::Detail::Dart])",
      "}",
      "instance Draft = Piece()"
    ].join("\n"));

    expect(compiled.diagnostics).toEqual([]);
    expect(result.errors).toEqual([]);
    expect([...result.mirrorCopyPreviews?.values() ?? []].some((preview) => preview.groups.length === 3)).toBe(true);
    const previewElement = compiled.document!.elements.find((element) => element.name === "FullPattern")!;
    expect(compiled.moduleGeometryRuntime?.geometryInputTargetsByRuntimeElementId.get(previewElement.id)?.get("baseLineIds")).toHaveLength(3);
    expect([...result.computedGeometry.keys()]).not.toContain(
      previewElement.id
    );
  });

  it("keeps repeated mirrorCopy Module list occurrences ordered and independent", () => {
    const { compiled, result } = evaluate([
      "nui 1",
      "module Piece() {",
      "  point Axis1 = coordinate(x: 0, y: 0)",
      "  point Axis2 = coordinate(x: 0, y: 10)",
      "  line Individual = segment(start: (10, 1), end: (11, 1))",
      "  namespace HalfPattern {",
      "    line Shoulder = segment(start: (20, 2), end: (21, 2))",
      "  }",
      "  namespace Outer {",
      "    namespace Inner {",
      "      line NestedDart = segment(start: (30, 3), end: (31, 3))",
      "    }",
      "  }",
      "  line RepeatedGroup = mirrorCopy(axis1: Axis1, axis2: Axis2, baseLines: [HalfPattern::Shoulder, HalfPattern::Shoulder])",
      "  line Mixed = mirrorCopy(axis1: Axis1, axis2: Axis2, baseLines: [Individual, HalfPattern::Shoulder, Individual])",
      "  line Nested = mirrorCopy(axis1: Axis1, axis2: Axis2, baseLines: [Outer::Inner::NestedDart])",
      "}",
      "instance Draft = Piece()"
    ].join("\n"));

    expect(compiled.diagnostics).toEqual([]);
    expect(result.errors).toEqual([]);
    const previewFor = (name: string) => {
      const owner = compiled.document!.elements.find((element) => element.name === name)!;
      expect(owner).toBeDefined();
      expect(result.computedGeometry.has(owner.id)).toBe(false);
      const preview = result.mirrorCopyPreviews?.get(owner.id);
      expect(preview).toBeDefined();
      return { owner, preview: preview! };
    };
    const groupStartXs = (name: string) => previewFor(name).preview.groups.map((group) => group.segments[0]!.start.x);

    expect(groupStartXs("RepeatedGroup")).toEqual([-20, -20]);
    expect(groupStartXs("Mixed")).toEqual([-10, -20, -10]);
    expect(groupStartXs("Nested")).toEqual([-30]);

    for (const [name, expectedCount] of [["RepeatedGroup", 2], ["Mixed", 3], ["Nested", 1]] as const) {
      const { owner, preview } = previewFor(name);
      expect(preview.groups).toHaveLength(expectedCount);
      expect(compiled.moduleGeometryRuntime?.geometryInputTargetsByRuntimeElementId.get(owner.id)?.get("baseLineIds"))
        .toHaveLength(expectedCount);
    }
  });

  it("rejects mirrorCopy as a Module path value", () => {
    const compiled = compile([
      "nui 1",
      "module Piece() {",
      "  line Base = segment(start: (0, 0), end: (10, 0))",
      "  const Mirrored: path = mirrorCopy(axis1: (0, 0), axis2: (0, 10), baseLines: [Base])",
      "}",
      "instance Draft = Piece()"
    ].join("\n"));

    expect(compiled.diagnostics.some((diagnostic) => diagnostic.message.toLowerCase().includes("mirrorcopy"))).toBe(true);
    expect((compiled.geometryValueProgram ?? []).some((entry) => entry.construction.kind === "mirrorCopy")).toBe(false);
  });

  it("resolves nested explicit paths through add, removal, and move revisions", () => {
    const source = ({ includeNewMember, placeInOtherGroup = false }: { includeNewMember: boolean; placeInOtherGroup?: boolean }) => [
      "nui 1",
      "line Individual = segment(start: (3, 0), end: (5, 2))",
      "namespace Piece {",
      "  line Shoulder = segment(start: (20, 0), end: (25, 0))",
      "  namespace Detail {",
      "    line Dart = segment(start: (30, 0), end: (33, 3))",
      ...(includeNewMember && !placeInOtherGroup ? ["    line Fold = segment(start: (40, 0), end: (44, 4))"] : []),
      "  }",
      "}",
      ...(includeNewMember && placeInOtherGroup ? [
        "namespace Other {",
        "  line Fold = segment(start: (40, 0), end: (44, 4))",
        "}"
      ] : []),
      `line Preview = mirrorCopy(axis1: (0, 0), axis2: (0, 10), baseLines: [Individual, Piece::Shoulder, Piece::Detail::Dart${includeNewMember && !placeInOtherGroup ? ", Piece::Detail::Fold" : ""}])`
    ].join("\n");
    const first = compile(source({ includeNewMember: false }), 0);
    expect(first.diagnostics).toEqual([]);
    const firstResult = evaluateElements(first.document!.elements, buildEvaluationOptions({ compiledDocument: first, evaluationLimitIndex: undefined }));
    const firstPreviewId = first.document!.elements.find((element) => element.name === "Preview")!.id;
    expect(firstResult.mirrorCopyPreviews?.get(firstPreviewId)?.groups).toHaveLength(3);

    const added = compile(source({ includeNewMember: true }), 1);
    expect(added.diagnostics).toEqual([]);
    const addedResult = evaluateElements(added.document!.elements, buildEvaluationOptions({ compiledDocument: added, evaluationLimitIndex: undefined }));
    const addedPreviewId = added.document!.elements.find((element) => element.name === "Preview")!.id;
    expect(addedResult.mirrorCopyPreviews?.get(addedPreviewId)?.groups).toHaveLength(4);

    const removed = compile(source({ includeNewMember: false }), 2);
    expect(removed.diagnostics).toEqual([]);
    const removedResult = evaluateElements(removed.document!.elements, buildEvaluationOptions({ compiledDocument: removed, evaluationLimitIndex: undefined }));
    const removedPreviewId = removed.document!.elements.find((element) => element.name === "Preview")!.id;
    expect(removedResult.mirrorCopyPreviews?.get(removedPreviewId)?.groups).toHaveLength(3);

    const moved = compile(source({ includeNewMember: true, placeInOtherGroup: true }), 3);
    expect(moved.diagnostics).toEqual([]);
    const movedResult = evaluateElements(moved.document!.elements, buildEvaluationOptions({ compiledDocument: moved, evaluationLimitIndex: undefined }));
    const movedPreviewId = moved.document!.elements.find((element) => element.name === "Preview")!.id;
    expect(movedResult.mirrorCopyPreviews?.get(movedPreviewId)?.groups).toHaveLength(3);

    const updated = compile(source({ includeNewMember: true }), 4);
    expect(updated.diagnostics).toEqual([]);
    const updatedResult = evaluateElements(updated.document!.elements, buildEvaluationOptions({ compiledDocument: updated, evaluationLimitIndex: undefined }));
    const updatedPreviewId = updated.document!.elements.find((element) => element.name === "Preview")!.id;
    expect(updatedResult.mirrorCopyPreviews?.get(updatedPreviewId)?.groups).toHaveLength(4);
    expect(updatedResult.computedGeometry.has(updatedPreviewId)).toBe(false);
  });

  it("reflects line, arc, Bezier, and polyline sources without joining their segments", () => {
    const { compiled, result } = evaluate([
      "nui 1",
      "line Straight = segment(start: (2, 3), end: (7, 11))",
      "arc Quarter = arc(center: (12, 0), radius: 5, start: 0, end: 90, direction: @counterclockwise)",
      "curve Bend = bezier(start: (3, 0), end: (9, 0), startAngle: 90, startLength: 2, endAngle: 270, endLength: 3)",
      "line Chain = polyline(points: [(4, 0), (6, 4), (10, 4)], closed: false)",
      "line Preview = mirrorCopy(axis1: (0, 0), axis2: (0, 10), baseLines: [Straight, Quarter, Bend, Chain])"
    ].join("\n"));
    const previewElement = compiled.document!.elements.find((element) => element.name === "Preview")!;
    const groups = result.mirrorCopyPreviews?.get(previewElement.id)?.groups;
    const reflect = (point: { x: number; y: number }) => ({ x: -point.x, y: point.y });
    const straight = result.computedGeometry.get(compiled.document!.elements.find((element) => element.name === "Straight")!.id)!;
    const quarter = result.computedGeometry.get(compiled.document!.elements.find((element) => element.name === "Quarter")!.id)!;
    const bend = result.computedGeometry.get(compiled.document!.elements.find((element) => element.name === "Bend")!.id)!;
    const chain = result.computedGeometry.get(compiled.document!.elements.find((element) => element.name === "Chain")!.id)!;

    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.has(previewElement.id)).toBe(false);
    expect(groups?.map((group) => group.segments.length)).toEqual([1, 1, 1, 2]);
    expect(groups?.[0]?.segments[0]).toMatchObject({
      kind: "line",
      start: reflect((straight as { start: { x: number; y: number } }).start),
      end: reflect((straight as { end: { x: number; y: number } }).end)
    });
    expect(groups?.[1]?.segments[0]).toMatchObject({
      kind: "arc",
      center: reflect((quarter as { center: { x: number; y: number } }).center),
      start: reflect((quarter as { start: { x: number; y: number } }).start),
      end: reflect((quarter as { end: { x: number; y: number } }).end),
      radius: (quarter as { radius: number }).radius,
      sweepAngleDeg: -((quarter as { sweepAngleDeg: number }).sweepAngleDeg)
    });
    expect(groups?.[2]?.segments).toEqual((bend as { segments: Array<{ start: { x: number; y: number }; control1: { x: number; y: number }; control2: { x: number; y: number }; end: { x: number; y: number } }> }).segments.map((segment) => ({
      kind: "bezier",
      start: reflect(segment.start),
      control1: reflect(segment.control1),
      control2: reflect(segment.control2),
      end: reflect(segment.end),
      length: expect.any(Number)
    })));
    expect(groups?.[3]?.segments.map((segment) => ({ start: segment.start, end: segment.end }))).toEqual(
      (chain as { segments: Array<{ start: { x: number; y: number }; end: { x: number; y: number } }> }).segments.map((segment) => ({
        start: reflect(segment.start),
        end: reflect(segment.end)
      }))
    );
  });

  it("accepts a named path[] input and keeps obsolete preview output unavailable after failure", () => {
    const { compiled, result } = evaluate([
      "nui 1",
      "line First = segment(start: (2, 3), end: (7, 11))",
      "arc Second = arc(center: (12, 0), radius: 5, start: 0, end: 90, direction: @counterclockwise)",
      "const Sources: path[] = [First, Second]",
      "line Preview = mirrorCopy(axis1: (0, 0), axis2: (0, 10), baseLines: Sources)"
    ].join("\n"));
    const previewElement = compiled.document!.elements.find((element) => element.name === "Preview")!;

    expect(compiled.diagnostics).toEqual([]);
    expect(result.errors).toEqual([]);
    expect(result.mirrorCopyPreviews?.get(previewElement.id)?.groups).toHaveLength(2);
    expect(result.computedGeometry.has(previewElement.id)).toBe(false);

    const invalid = evaluate([
      "nui 1",
      "line Base = segment(start: (0, 0), end: (10, 0))",
      "line Preview = mirrorCopy(axis1: (0, 0), axis2: (0, 0), baseLines: [Base])"
    ].join("\n"));
    const invalidPreview = invalid.compiled.document!.elements.find((element) => element.name === "Preview")!;
    expect(invalid.result.mirrorCopyPreviews?.has(invalidPreview.id)).toBe(false);
    expect(invalid.result.errors.length).toBeGreaterThan(0);
  });

  it("rejects a near-coincident mirrorCopy axis with the shared geometry epsilon", () => {
    const { compiled, result } = evaluate([
      "nui 1",
      "line Base = segment(start: (2, 3), end: (7, 11))",
      "line Preview = mirrorCopy(axis1: (0, 0), axis2: (0, 0.0000000005), baseLines: [Base])"
    ].join("\n"));
    const previewOwner = compiled.document!.elements.find((element) => element.name === "Preview")!;

    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]?.elementId).toBe(previewOwner.id);
    expect(result.errors[0]?.message).toContain("対称軸は同じ点を2回指定できません");
    expect(result.mirrorCopyPreviews?.has(previewOwner.id)).toBe(false);

    const valid = evaluate([
      "nui 1",
      "line Base = segment(start: (2, 3), end: (7, 11))",
      "line Preview = mirrorCopy(axis1: (0, 0), axis2: (0, 10), baseLines: [Base])"
    ].join("\n"));
    const validOwner = valid.compiled.document!.elements.find((element) => element.name === "Preview")!;
    expect(valid.result.errors).toEqual([]);
    expect(valid.result.mirrorCopyPreviews?.get(validOwner.id)?.groups).toHaveLength(1);
  });

  it("recomputes source and axis changes from a fresh source revision", () => {
    const source = (reach: number, axisX: number) => [
      "nui 1",
      `const Reach: number = ${reach}`,
      `const AxisX: number = ${axisX}`,
      "line Base = segment(start: (3, 1), end: (Reach, 1))",
      "line Preview = mirrorCopy(axis1: (AxisX, 0), axis2: (AxisX, 10), baseLines: [Base])"
    ].join("\n");
    const first = compile(source(10, 0), 20);
    const firstResult = evaluateElements(first.document!.elements, buildEvaluationOptions({ compiledDocument: first, evaluationLimitIndex: undefined }));
    const firstPreviewId = first.document!.elements.find((element) => element.name === "Preview")!.id;
    const firstSegment = firstResult.mirrorCopyPreviews?.get(firstPreviewId)?.groups[0]?.segments[0];
    expect(firstSegment).toMatchObject({ start: { x: -3, y: 1 }, end: { x: -10, y: 1 } });

    const updated = compile(source(12, 2), 21);
    const updatedResult = evaluateElements(updated.document!.elements, buildEvaluationOptions({ compiledDocument: updated, evaluationLimitIndex: undefined }));
    const updatedPreviewId = updated.document!.elements.find((element) => element.name === "Preview")!.id;
    const updatedSegment = updatedResult.mirrorCopyPreviews?.get(updatedPreviewId)?.groups[0]?.segments[0];
    expect(updatedSegment).toMatchObject({ start: { x: 1, y: 1 }, end: { x: -8, y: 1 } });
    expect(updatedSegment).not.toEqual(firstSegment);
  });

  it("does not publish previews for internally disabled sources; Layer view hide does not change geometry", () => {
    const disabled = compile([
      "nui 1",
      "line Disabled = segment(start: (0, 0), end: (10, 0))",
      "line Preview = mirrorCopy(axis1: (0, 0), axis2: (0, 10), baseLines: [Disabled])"
    ].join("\n"));
    const disabledResult = evaluateElements(disabled.document!.elements.map(element => element.name==="Disabled"
      ? {...element, enabled:false, activity:"disabled"} : element), buildEvaluationOptions({ compiledDocument: disabled, evaluationLimitIndex: undefined }));
    const disabledPreviewId = disabled.document!.elements.find((element) => element.name === "Preview")!.id;
    expect(disabledResult.mirrorCopyPreviews?.has(disabledPreviewId)).toBe(false);
    expect(disabledResult.errors.length).toBeGreaterThan(0);

    const hidden = compile([
      "nui 1",
      "layer HiddenLayer",
      "line Hidden in HiddenLayer = segment(start: (0, 0), end: (10, 0))",
      "line Preview = mirrorCopy(axis1: (0, 0), axis2: (0, 10), baseLines: [Hidden])"
    ].join("\n"));
    const hiddenResult = evaluateElements(hidden.document!.elements, buildEvaluationOptions({ compiledDocument: hidden, evaluationLimitIndex: undefined }));
    const hiddenSourceId = hidden.document!.elements.find((element) => element.name === "Hidden")!.id;
    const hiddenPreviewId = hidden.document!.elements.find((element) => element.name === "Preview")!.id;
    expect(hiddenResult.mirrorCopyPreviews?.get(hiddenPreviewId)?.groups[0]?.sourceElementId).toBe(hiddenSourceId);
    expect(hiddenResult.effectiveVisibleElementIds?.has(hiddenSourceId)).toBe(true);
    const sourcePresentation = projectCanvasLayerPresentation({ compiledDocument: hidden, elements: hidden.document!.elements, evaluation: hiddenResult, sourceVisibility: true });
    const row = sourcePresentation.layers.find(layer=>layer.name==="HiddenLayer")!;
    const hiddenPresentation = projectCanvasLayerPresentation({ compiledDocument: hidden, elements: hidden.document!.elements, evaluation: hiddenResult, sourceVisibility: true,
      viewOverrides: new Map([[row.id,{rowId:row.id,sourceVisible:true,visible:false}]]) });
    expect(canvasLayerVisibleElementIds(new Set(hiddenResult.computedGeometry.keys()),hiddenPresentation).has(hiddenSourceId)).toBe(false);
  });

  it("rejects a geometry set as a mirrorCopy path operand without fallback geometry", () => {
    const compiled = compile([
      "nui 1",
      "namespace Notes {",
      "  point Origin = coordinate(x: 0, y: 0)",
      "}",
      "group NotesSet = Notes::*",
      "line Preview = mirrorCopy(axis1: (0, 0), axis2: (0, 10), baseLines: [NotesSet])"
    ].join("\n"));

    expect(compiled.diagnostics.some((diagnostic) => diagnostic.severity === "error" && diagnostic.physicalSpan?.segments.some(segment=>segment.to>segment.from))).toBe(true);
    expect(compiled.document).toBeNull();
  });

  it("evaluates geometry-valued if and exhaustive match with selected-branch runtime semantics", () => {
    const { compiled, result } = evaluate([
      "nui 1",
      "const side: choice(left, right) = @left",
      "const P: point = if (true) { coordinate(x: 1, y: 2) } else { coordinate(x: 100, y: 200) }",
      "const Q: point = match side { @left => coordinate(x: 3, y: 4) @right => coordinate(x: 300, y: 400) }"
    ].join("\n"));

    expect(compiled.moduleSemanticAnalysis?.geometryValues.find((value) => value.name === "P")?.backingTarget).toBeNull();
    expect(compiled.geometryValueProgram?.map((entry) => entry.construction.kind)).toEqual(["if", "match"]);
    expect([...result.computedGeometryValues?.values() ?? []].map((entry) => entry.value)).toEqual([
      { kind: "point", x: 1, y: 2 },
      { kind: "point", x: 3, y: 4 }
    ]);
    expect(result.geometryValueErrors).toEqual([]);
  });

  it("supports optional geometry results from omitted-else if and optional match", () => {
    const { compiled, result } = evaluate([
      "nui 1",
      "const note: string? = \"hello\"",
      "point A = coordinate(x: 1, y: 2)",
      "const maybePoint: point? = if (false) { A }",
      "const selected: point? = match note { none => none some value => A }"
    ].join("\n"));

    expect(compiled.diagnostics).toEqual([]);
    expect(result.geometryValueErrors).toEqual([]);
    expect(result.computedGeometryValues?.size).toBe(1);
    expect([...result.computedGeometryValues?.values() ?? []][0]?.value).toEqual({ kind: "point", x: 1, y: 2 });
  });

  it("evaluates a root geometry value-if condition from an actual scalar reference", () => {
    const { compiled, result } = evaluate([
      "nui 1",
      "const flag: boolean = true",
      "const Selected: point =",
      "  if (flag) {",
      "    coordinate(x: 1, y: 2)",
      "  } else {",
      "    coordinate(x: 100, y: 200)",
      "  }"
    ].join("\n"));

    expect(compiled.diagnostics).toEqual([]);
    expect([...result.computedGeometryValues?.values() ?? []].map((entry) => entry.value)).toEqual([
      { kind: "point", x: 1, y: 2 }
    ]);
    expect(result.geometryValueErrors).toEqual([]);
  });

  it("supports point, line, and path control-flow values through existing consumers", () => {
    const { compiled, result } = evaluate([
      "nui 1",
      "const side: choice(left, right) = @left",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 10, y: 0)",
      "line Base = segment(start: A, end: B)",
      "const SelectedPoint: point = if (true) { A } else { between(start: A, end: B, ratio: 1 / 0) }",
      "const SelectedLine: line = match side { @left => Base @right => segment(start: (0, 0), end: (10, 0)) }",
      "const SelectedPath: path = if (true) { Base } else { arc(center: A, radius: 0, start: 0, end: 90) }",
      "const SelectedX: number = SelectedPoint#x",
      "const SelectedLength: number = SelectedPath#length",
      "line Use = segment(start: SelectedPoint, end: SelectedPath#end)"
    ].join("\n"));

    expect(compiled.diagnostics).toEqual([]);
    expect(result.errors).toEqual([]);
    expect(result.geometryValueErrors).toEqual([]);
    const values = [...(result.computedGeometryValues?.values() ?? [])];
    expect(values.map((entry) => entry.value)).toEqual([
      { kind: "point", x: 0, y: 0 },
      expect.objectContaining({ kind: "line", start: { x: 0, y: 0 }, end: { x: 10, y: 0 } }),
      expect.objectContaining({ kind: "line", start: { x: 0, y: 0 }, end: { x: 10, y: 0 } })
    ]);
    expect(result.computedScalarBindings?.get("binding:geometry-value-runtime:8")).toMatchObject({
      status: "ok",
      value: { kind: "number", value: 0 }
    });
    expect(result.computedScalarBindings?.get("binding:geometry-value-runtime:9")).toMatchObject({
      status: "ok",
      value: { kind: "number", value: 10 }
    });
    expect(result.computedGeometry.get("geometry-value-runtime:10")).toMatchObject({
      kind: "line",
      start: { x: 0, y: 0 },
      end: { x: 10, y: 0 }
    });
  });

  it("reports geometry branch type and exhaustive-match diagnostics, including unselected references", () => {
    const compiled = compile([
      "nui 1",
      "const side: choice(left, right) = @left",
      "point A = coordinate(x: 0, y: 0)",
      "line Base = segment(start: A, end: (10, 0))",
      "const Wrong: point = if (true) { A } else { Base }",
      "const Missing: point = match side { @left => A }",
      "const Duplicate: point = match side { @left => A @left => A @right => A }",
      "const Impossible: point = match side { @left => A @right => A @other => A }",
      "const Dangling: point = if (true) { A } else { NoSuchPoint }"
    ].join("\n"));
    const codes = compiled.diagnostics.map((diagnostic) => diagnostic.code);
    expect(codes).toEqual(expect.arrayContaining([
      "module-geometry-type-mismatch",
      "missing-match-case",
      "duplicate-match-case",
      "impossible-match-case",
      "module-undefined-geometry-reference"
    ]));
  });

  it("maps a multiline geometry value diagnostic to the exact offending branch token", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "const Broken: point =",
      "  if (true) {",
      "    Missing",
      "  } else {",
      "    A",
      "  }"
    ].join("\n");
    const compiled = compile(source);
    const diagnostic = compiled.diagnostics.find((candidate) => candidate.code === "module-undefined-geometry-reference");
    const missingFrom = source.indexOf("Missing");

    expect(diagnostic?.physicalSpan?.segments).toEqual([{ from: missingFrom, to: missingFrom + "Missing".length }]);
    expect(source.slice(missingFrom, missingFrom + "Missing".length)).toBe("Missing");
  });

  it("remaps geometry control-flow values independently for repeated Module instances", () => {
    const { compiled, result } = evaluate([
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 5, y: 0)",
      "point C = coordinate(x: 0, y: 7)",
      "module M(flag: boolean, side: choice(left, right), start: point, leftEnd: point, rightEnd: point) {",
      "  const Point: point =",
      "    if (flag) {",
      "      coordinate(x: 1, y: 2)",
      "    } else {",
      "      coordinate(x: 10, y: 20)",
      "    }",
      "  const Edge: path =",
      "    match side {",
      "      @left => segment(start: start, end: leftEnd)",
      "      @right => segment(start: start, end: rightEnd)",
      "    }",
      "  export { Point: Point, Edge: Edge }",
      "}",
      "instance First = M(flag: true, side: @left, start: A, leftEnd: B, rightEnd: C)",
      "instance Second = M(flag: false, side: @right, start: A, leftEnd: B, rightEnd: C)",
      "line Use = segment(start: First.Point, end: Second.Point)"
    ].join("\n"));

    expect(compiled.diagnostics).toEqual([]);
    expect(result.errors).toEqual([]);
    expect(result.geometryValueErrors).toEqual([]);
    const values = [...(result.computedGeometryValues?.values() ?? [])]
      .filter((entry) => entry.occurrence.instancePath.length === 1);
    expect(values).toHaveLength(4);
    expect(values.map((entry) => entry.value)).toEqual(expect.arrayContaining([
      { kind: "point", x: 1, y: 2 },
      { kind: "point", x: 10, y: 20 },
      expect.objectContaining({ kind: "line", end: { x: 5, y: 0 } }),
      expect.objectContaining({ kind: "line", end: { x: 0, y: 7 } })
    ]));
    const use = compiled.document?.elements.find((element) => element.name === "Use");
    expect(use && result.computedGeometry.get(use.id)).toMatchObject({
      kind: "line",
      start: { x: 1, y: 2 },
      end: { x: 10, y: 20 }
    });
  });

  it("preserves transformCopy path values and rejects mirrorCopy path values", () => {
    const supported = evaluate([
      "nui 1",
      "line Base = segment(start: (0, 0), end: (10, 0))",
      "transformCopy Copies_Copied(startPoint: (0, 0), endPoint: (20, 10), parts: [Copied: Base])"
    ].join("\n"));
    const rejected = compile([
      "nui 1",
      "line Base = segment(start: (0, 0), end: (10, 0))",
      "const Mirrored: path = mirrorCopy(axis1: (0, 0), axis2: (0, 10), baseLines: [Base])"
    ].join("\n"));

    expect(rejected.diagnostics.some((diagnostic) => diagnostic.message.toLowerCase().includes("mirrorcopy"))).toBe(true);
    expect((rejected.geometryValueProgram ?? []).some((entry) => entry.construction.kind === "mirrorCopy")).toBe(false);
    expect(supported.compiled.geometryValueProgram?.map((entry) => entry.construction.kind)).toEqual(["transformCopy"]);
    const values = [...(supported.result.computedGeometryValues?.values() ?? [])].map((entry) => entry.value);
    expect(values).toEqual([
      expect.objectContaining({
        kind: "offsetLine",
        start: { x: 20, y: 10 },
        end: { x: 30, y: 10 }
      })
    ]);
    expect(values.every((value) => !("elementId" in value) && !("name" in value) && !("baseLineIds" in value))).toBe(true);
    expect(supported.result.computedGeometry.get("geometry-value-runtime:1")).toMatchObject({ kind: "line" });
  });

  it("evaluates non-default copies for Bezier, arc, polyline, and offset path sources", () => {
    const { compiled, result } = evaluate([
      "nui 1",
      "const Curve: path = bezier(start: (0, 0), end: (10, 0), startAngle: 90, startLength: 2, endAngle: -90, endLength: 2)",
      "const Arc: path = arc(center: (0, 0), radius: 10, start: 0, end: 90, direction: @counterclockwise)",
      "const Polyline: path = polyline(points: [(0, 0), (10, 0), (10, 10)], closed: false)",
      "const Offset: path = offset(sources: [Polyline], distance: 1, side: @right, closed: false, suppressTrimWarnings: false)",
      "transformCopy Copies_Transformed(startPoint: (0, 0), endPoint: (20, 10), scale: 2, angleDeg: 90, mirrorX: true, parts: [Transformed: Curve])",
      "transformCopy Copies_PolylineCopy(startPoint: (0, 0), endPoint: (0, 0), scale: 1, angleDeg: 0, mirrorX: false, parts: [PolylineCopy: Polyline])",
      "const TransformedLength: number = Copies_Transformed.Transformed#length",
      "line CopyUse = segment(start: Copies_Transformed.Transformed#start, end: Copies_Transformed.Transformed#end)"
    ].join("\n"));

    expect(compiled.diagnostics).toEqual([]);
    expect(result.errors).toEqual([]);
    expect(result.geometryValueErrors).toEqual([]);
    const valueFor = (name: string) =>
      result.computedGeometry.get(compiled.document!.elements.find(element => element.name === name)!.id);

    expect(valueFor("Transformed")).toMatchObject({
      kind: "offsetLine",
      start: { x: 20, y: 10 },
      end: { x: 20, y: -10 },
      segments: [{
        kind: "bezier",
        control1: { x: 16, y: 10 },
        control2: { x: 16, y: -10 }
      }]
    });
    expect(valueFor("PolylineCopy")).toMatchObject({
      kind: "offsetLine",
      start: { x: 0, y: 0 },
      end: { x: 10, y: 10 },
      segments: [{ kind: "line" }, { kind: "line" }]
    });
    expect([...result.computedGeometryValues!.values()].every(({ value }) =>
      !("elementId" in value) && !("name" in value) && !("baseLineIds" in value)
    )).toBe(true);
    const length = compiled.bindingAnalysis!.catalog.bindings.find(binding => binding.name === "TransformedLength");
    expect(result.computedScalarBindings?.get(length!.id)).toMatchObject({
      status: "ok",
      value: { kind: "number" }
    });
    expect(valueFor("CopyUse")).toMatchObject({ kind: "line" });
  });

  it.each([
    ["scale: 0,", "line Base = segment(start: (0, 0), end: (10, 0))", "scale must be a finite positive number"],
    ["", "const Base: path = polyline(points: [(0, 0), (0, 0)], closed: false)", "produced no transformed segments"]
  ])("reports invalid named member geometry through its occurrence (%s)", (args, source, message) => {
    const { compiled, result } = evaluate([
      "nui 1", source,
      `transformCopy C(startPoint: (0, 0), ${args} parts: [bad: Base])`
    ].join("\n"));
    const entry = compiled.geometryValueProgram?.find(candidate => candidate.construction.kind === "transformCopy");
    expect(entry).toBeDefined();
    expect(result.geometryValueErrors).toEqual([{
      occurrence: entry!.occurrence,
      message: expect.stringContaining(message)
    }]);
    expect(result.computedGeometry.has(compiled.document!.elements.find(element => element.name === "bad")!.id)).toBe(false);
  });

  it("reports an unavailable source before reporting its dependent copy", () => {
    const { compiled, result } = evaluate([
      "nui 1",
      "const Failed: path = polyline(points: [(0, 0), (10 / 0, 0)], closed: false)",
      "transformCopy Copies_Copied(startPoint: (0, 0), endPoint: (10, 0), parts: [Copied: Failed])"
    ].join("\n"));
    const failed = compiled.geometryValueProgram?.find((entry) => entry.sourceStatementIndex === 1);
    const copied = compiled.geometryValueProgram?.find((entry) => entry.construction.kind === "transformCopy");

    expect(failed).toBeDefined();
    expect(copied).toBeDefined();
    expect(result.errors).toEqual([expect.objectContaining({ elementName: "Copied" })]);
    expect(result.geometryValueErrors).toEqual([
      { occurrence: failed?.occurrence, message: "Polyline geometry value construction inputs are unavailable or invalid." },
      { occurrence: copied?.occurrence, message: "transformCopy member source is unavailable or non-line-like." }
    ]);
    expect(result.geometryValueErrors?.every((error) => !("elementId" in error))).toBe(true);
  });

  it("evaluates copy path values through a Module local, export, and instance", () => {
    const { compiled, result } = evaluate([
      "nui 1",
      "module M(source: path) {",
      "  transformCopy Copies_copied(startPoint: (0, 0), endPoint: (20, 10), parts: [copied: source])",
      "  const output: path = Copies_copied.copied",
      "  export { output: output }",
      "}",
      "line Base = segment(start: (0, 0), end: (10, 0))",
      "instance I = M(source: Base)",
      "const Root: path = I.output"
    ].join("\n"));

    expect(compiled.diagnostics).toEqual([]);
    expect(result.errors).toEqual([]);
    const copyValues = [...(result.computedGeometryValues?.values() ?? [])]
      .filter((entry) => entry.value.kind === "offsetLine");
    expect(copyValues).toHaveLength(3);
    expect(new Set(copyValues.map((entry) => entry.occurrence.sourceStatementId)).size).toBe(3);
    expect(copyValues.every((entry) => entry.value.kind === "offsetLine" && !("elementId" in entry.value))).toBe(true);
    expect(copyValues.at(-1)?.value).toMatchObject({ start: { x: 20, y: 10 }, end: { x: 30, y: 10 } });
  });

  it.each([
    ["coordinate", "point", "line"],
    ["segment", "line", "point"]
  ] as const)("reports an incompatible %s construction through the occurrence-owned channel", (constructionKind, validInterface, incompatibleInterface) => {
    const compiled = compile([
      "nui 1",
      constructionKind === "coordinate"
        ? "const Value: point = coordinate(x: 1, y: 2)"
        : "const Value: line = segment(start: (0, 0), end: (10, 0))"
    ].join("\n"));
    const entry = compiled.geometryValueProgram?.[0];
    expect(entry?.declaredInterfaceType).toBe(validInterface);
    if (!entry) throw new Error("expected compiled geometry value entry");

    const result = evaluateElements(compiled.document!.elements, {
      ...buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined }),
      geometryValueProgram: [{ ...entry, declaredInterfaceType: incompatibleInterface }]
    });

    expect(result.errors).toEqual([]);
    expect(result.computedGeometryValues).toEqual(new Map());
    expect(result.geometryValueErrors).toEqual([{
      occurrence: entry.occurrence,
      message: "Geometry value construction is incompatible with its declared interface type."
    }]);
  });

  it("keeps constructed points out of drawable identity while feeding a later line", () => {
    const { compiled, result } = evaluate([
      "nui 1",
      "const P: point = coordinate(x: 10, y: 20)",
      "line L = segment(start: P, end: (30, 20))"
    ].join("\n"));

    expect(compiled.document!.elements.map((element) => element.name)).toEqual(["L"]);
    expect(compiled.document!.elements.every((element) => element.name !== "P")).toBe(true);
    expect(result.computedGeometry.has("geometry-value-runtime:1")).toBe(false);
    expect(result.evaluatedElementIds?.has("geometry-value-runtime:1")).toBe(false);
    expect(result.effectiveVisibleElementIds?.has("geometry-value-runtime:1")).toBe(false);
    expect(result.effectiveEnabledElementIds?.has("geometry-value-runtime:1")).toBe(false);
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.get("geometry-value-runtime:2")).toMatchObject({
      kind: "line",
      start: { x: 10, y: 20 },
      end: { x: 30, y: 20 },
      length: 20
    });
    expect([...result.computedGeometryValues!.values()]).toEqual([
      expect.objectContaining({
        occurrence: { sourceStatementId: "geometry-value-runtime:1", instancePath: [] },
        value: { kind: "point", x: 10, y: 20 }
      })
    ]);
  });

  it("evaluates point offsets as identity-free values with numeric expressions", () => {
    const { compiled, result } = evaluate([
      "nui 1",
      "point Base = coordinate(x: 1, y: 2)",
      "const P: point = offset(from: Base, dx: 1 + 2, dy: -4)",
      "const Default: point = offset(from: Base)",
      "line Use = segment(start: P, end: Default)"
    ].join("\n"));

    expect(compiled.document!.elements.map((element) => element.name)).toEqual(["Base", "Use"]);
    expect(result.errors).toEqual([]);
    expect(result.computedGeometryValues).toEqual(expect.any(Map));
    const values = [...(result.computedGeometryValues?.values() ?? [])];
    expect(values.map((entry) => entry.value)).toEqual([
      { kind: "point", x: 4, y: -2 },
      { kind: "point", x: 1, y: 2 }
    ]);
    expect(values.every((entry) => !("elementId" in entry.value) && !("name" in entry.value))).toBe(true);
    expect(result.computedGeometry.get("geometry-value-runtime:4")).toMatchObject({
      kind: "line",
      start: { x: 4, y: -2 },
      end: { x: 1, y: 2 }
    });
  });

  it("evaluates polar point and strict-line values with drawable defaults", () => {
    const { compiled, result } = evaluate([
      "nui 1",
      "point Base = coordinate(x: 10, y: 20)",
      "const P: point = polar(from: Base, angle: 90, distance: 20)",
      "const DefaultP: point = polar(from: Base)",
      "const L: line = polar(start: P, angle: 30, length: 100)",
      "const DefaultL: line = polar(start: P)",
      "const Path: path = L",
      "const Px: number = P#x",
      "const Ly: number = L#end#y",
      "line Use = segment(start: P, end: Path#end)"
    ].join("\n"));

    expect(compiled.document!.elements.map((element) => element.name)).toEqual(["Base", "Use"]);
    expect(result.errors).toEqual([]);
    const values = [...(result.computedGeometryValues?.values() ?? [])];
    expect(values.map((entry) => entry.value)).toEqual([
      expect.objectContaining({ kind: "point", x: expect.closeTo(10, 10), y: 40 }),
      { kind: "point", x: 10, y: 20 },
      expect.objectContaining({ kind: "line", start: { x: expect.closeTo(10, 10), y: 40 }, length: expect.closeTo(100, 10) }),
      expect.objectContaining({ kind: "line", start: { x: expect.closeTo(10, 10), y: 40 }, end: { x: expect.closeTo(110, 10), y: 40 }, length: expect.closeTo(100, 10) }),
      expect.objectContaining({ kind: "line", start: { x: expect.closeTo(10, 10), y: 40 }, end: { x: 10 + Math.cos(Math.PI / 6) * 100, y: 90 }, length: expect.closeTo(100, 10) })
    ]);
    expect(values.every((entry) => !("elementId" in entry.value) && !("name" in entry.value))).toBe(true);
    expect(result.computedGeometry.get("geometry-value-runtime:9")).toMatchObject({
      kind: "line",
      start: { x: expect.closeTo(10, 10), y: 40 },
      end: { x: 10 + Math.cos(Math.PI / 6) * 100, y: 40 + Math.sin(Math.PI / 6) * 100 }
    });
    const scalarValues = [...(result.computedScalarBindings?.values() ?? [])]
      .filter((value): value is Extract<typeof value, { status: "ok" }> => value.status === "ok")
      .map((value) => value.value.kind === "number" ? value.value.value : null);
    expect(scalarValues).toEqual(expect.arrayContaining([expect.closeTo(10, 10), 90]));
  });

  it("evaluates module-local and exported polar values with occurrence identity", () => {
    const { compiled, result } = evaluate([
      "nui 1",
      "module M(source: point) {",
      "  const Local: point = polar(from: source, angle: 90, distance: 10)",
      "  const Output: line = polar(start: Local, angle: 0, length: 5)",
      "  export { Output: Output }",
      "}",
      "point Base = coordinate(x: 1, y: 2)",
      "instance One = M(source: Base)",
      "const Root: line = One.Output",
      "line Use = segment(start: Root#start, end: Root#end)"
    ].join("\n"));

    expect(compiled.diagnostics).toEqual([]);
    expect(result.errors).toEqual([]);
    const moduleValues = [...(result.computedGeometryValues?.values() ?? [])].filter((entry) => entry.occurrence.instancePath.length === 1);
    expect(moduleValues.map((entry) => entry.value)).toEqual([
      expect.objectContaining({ kind: "point", x: expect.closeTo(1, 10), y: 12 }),
      expect.objectContaining({ kind: "line", start: { x: expect.closeTo(1, 10), y: 12 }, end: { x: expect.closeTo(6, 10), y: 12 }, length: 5 })
    ]);
    expect(moduleValues.every((entry) => !("elementId" in entry.value) && !("name" in entry.value))).toBe(true);
  });

  it("evaluates Module-local and exported commonTangent values through an instance", () => {
    const { compiled, result } = evaluate([
      "nui 1",
      "module M(first: point, second: point) {",
      "  const FirstArc: path = arc(center: first, radius: 20, start: 0, end: 90)",
      "  const SecondArc: path = arc(center: second, radius: 10, start: 0, end: 90)",
      "  const Local: line = commonTangent(first: FirstArc, second: SecondArc, kind: @external, side: @left)",
      "  const Output: line = Local",
      "  export { Output: Output }",
      "}",
      "point C1 = coordinate(x: 0, y: 0)",
      "point C2 = coordinate(x: 60, y: 0)",
      "instance One = M(first: C1, second: C2)",
      "const Root: line = One.Output",
      "line Use = segment(start: Root#start, end: Root#end)"
    ].join("\n"));

    expect(compiled.diagnostics).toEqual([]);
    expect(result.errors).toEqual([]);
    expect(result.geometryValueErrors).toEqual([]);
    const values = [...(result.computedGeometryValues?.values() ?? [])];
    expect(values.filter((entry) => entry.occurrence.instancePath.length === 1)).toHaveLength(4);
    expect(values.filter((entry) => entry.occurrence.instancePath.length === 1 && entry.value.kind === "line")).toHaveLength(2);
    expect(values.every((entry) => !("elementId" in entry.value) && !("name" in entry.value))).toBe(true);
    const use = compiled.document!.elements.find((element) => element.name === "Use");
    expect(use && result.computedGeometry.get(use.id)).toMatchObject({ kind: "line" });
  });

  it("evaluates open and closed line offsets as identity-free paths and reuses them", () => {
    const { compiled, result } = evaluate([
      "nui 1",
      "line AB = segment(start: (0, 0), end: (10, 0))",
      "line BC = segment(start: (10, 0), end: (10, 10))",
      "line CA = segment(start: (10, 10), end: (0, 0))",
      "const Open: path = offset(sources: [AB, BC], distance: 2, side: @right, closed: false, suppressTrimWarnings: false)",
      "const Closed: path = offset(sources: [AB, BC, CA], distance: 2, side: @right, closed: true, suppressTrimWarnings: false)",
      "line Use = offset(sources: [Open], distance: 1, side: @right, closed: false, suppressTrimWarnings: false)"
    ].join("\n"));

    expect(compiled.diagnostics).toEqual([]);
    expect(result.errors).toEqual([]);
    const values = [...(result.computedGeometryValues?.values() ?? [])];
    const open = values.find((entry) => entry.occurrence.sourceStatementId === "geometry-value-runtime:4")?.value;
    const closed = values.find((entry) => entry.occurrence.sourceStatementId === "geometry-value-runtime:5")?.value;
    expect(open).toMatchObject({ kind: "offsetLine", closed: false, start: { x: 0, y: -2 }, end: { x: 12, y: 10 } });
    expect(closed).toMatchObject({ kind: "offsetLine", closed: true });
    expect(closed && closed.kind === "offsetLine" ? closed.start : undefined).toEqual(closed && closed.kind === "offsetLine" ? closed.end : undefined);
    expect(open).not.toHaveProperty("elementId");
    expect(open).not.toHaveProperty("name");
    expect((open as { segments: unknown[] }).segments.length).toBeGreaterThan(0);
    expect(result.computedGeometry.get("geometry-value-runtime:6")).toMatchObject({ kind: "offsetLine", start: { x: 0, y: -3 } });
  });

  it("reports invalid pure line offsets through the occurrence-owned channel", () => {
    const { compiled, result } = evaluate([
      "nui 1",
      "line AB = segment(start: (0, 0), end: (10, 0))",
      "line CD = segment(start: (20, 0), end: (30, 0))",
      "const Invalid: path = offset(sources: [AB, CD], distance: 1, side: @right, closed: false, suppressTrimWarnings: false)"
    ].join("\n"));

    const entry = compiled.geometryValueProgram!.find((candidate) => candidate.sourceStatementId === "geometry-value-runtime:3")!;
    expect(result.computedGeometryValues).toEqual(new Map());
    expect(result.geometryValueErrors).toEqual([{
      occurrence: entry.occurrence,
      message: "geometry value の sources は前の線.end から次の線.start へ連続していません。reverse を使うか順序を見直してください。"
    }]);
    expect(result.errors).toEqual([]);
    expect(result.geometryValueErrors?.every((error) => !("elementId" in error))).toBe(true);
  });

  it("evaluates Module-local and exported pure line offsets through the shared value owner", () => {
    const { compiled, result } = evaluate([
      "nui 1",
      "module M(source: path) {",
      "  const Local: path = offset(sources: [source], distance: 1, side: @right, closed: false, suppressTrimWarnings: false)",
      "  const Output: path = offset(sources: [source], distance: 2, side: @right, closed: false, suppressTrimWarnings: false)",
      "  export { Output: Output }",
      "}",
      "line Base = segment(start: (0, 0), end: (10, 0))",
      "instance One = M(source: Base)",
      "const Root: path = offset(sources: [One.Output], distance: 1, side: @right, closed: false, suppressTrimWarnings: false)",
      "line Use = segment(start: Root#start, end: One.Output#end)"
    ].join("\n"));

    expect(compiled.diagnostics).toEqual([]);
    expect(result.errors).toEqual([]);
    const values = [...(result.computedGeometryValues?.values() ?? [])];
    expect(values.filter((entry) => entry.occurrence.instancePath.length === 1 && entry.value.kind === "offsetLine")).toHaveLength(2);
    expect(values.some((entry) => entry.occurrence.instancePath.length === 1 && entry.value.kind === "offsetLine" && entry.value.start?.y === -2)).toBe(true);
    expect(values.some((entry) => entry.occurrence.instancePath.length === 0 && entry.value.kind === "offsetLine" && entry.value.start?.y === -3)).toBe(true);
    expect(result.computedGeometry.get("geometry-value-runtime:9")).toMatchObject({ kind: "line", start: { x: 0, y: -3 }, end: { x: 10, y: -2 } });
  });

  it("supports segment values, aliases, properties, point access, and geometry builtins", () => {
    const { result } = evaluate([
      "nui 1",
      "const P: point = coordinate(x: 0, y: 0)",
      "const Q: point = coordinate(x: 3, y: 4)",
      "const L: line = segment(start: P, end: Q)",
      "const L2: line = L",
      "const PX: number = P#x",
      "const LY: number = L#end#y",
      "const LL: number = L#length",
      "const D: number = distance(P, Q)",
      "const LD: number = lineDistance(P, L)",
      "line Later = segment(start: L2#start, end: L2#end)"
    ].join("\n"));

    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.get("geometry-value-runtime:10")).toMatchObject({
      start: { x: 0, y: 0 },
      end: { x: 3, y: 4 },
      length: 5
    });
    const scalars = new Map(
      [...(result.computedScalarBindings ?? [])].map(([bindingId, value]) => [bindingId, value.status === "ok" && value.value.kind === "number" ? value.value.value : null])
    );
    expect(scalars.get("binding:geometry-value-runtime:5")).toBe(0);
    expect(scalars.get("binding:geometry-value-runtime:6")).toBe(4);
    expect(scalars.get("binding:geometry-value-runtime:7")).toBe(5);
    expect(scalars.get("binding:geometry-value-runtime:8")).toBe(5);
    expect(scalars.get("binding:geometry-value-runtime:9")).toBe(0);
  });

  it("evaluates direct arc values as identity-free paths and feeds read-only consumers", () => {
    const { compiled, result } = evaluate([
      "nui 1",
      "const Arc: path = arc(center: (0, 0), radius: 10, start: 0, end: 90, direction: @counterclockwise)",
      "const DefaultArc: path = arc(center: (10, 20))",
      "const Length: number = Arc#length",
      "const StartX: number = Arc#start#x",
      "line Chord = segment(start: Arc#start, end: Arc#end)",
      "line Offset = offset(sources: [Arc], distance: 1, side: @right, closed: false, suppressTrimWarnings: false)"
    ].join("\n"));

    expect(compiled.diagnostics).toEqual([]);
    expect(result.errors).toEqual([]);
    const values = [...(result.computedGeometryValues?.values() ?? [])];
    const arc = values.find((entry) => entry.occurrence.sourceStatementId === "geometry-value-runtime:1")?.value;
    const defaultArc = values.find((entry) => entry.occurrence.sourceStatementId === "geometry-value-runtime:2")?.value;
    expect(arc).toEqual(expect.objectContaining({
      kind: "arcLine",
      center: { x: 0, y: 0 },
      start: { x: 10, y: 0 },
      radius: 10,
      startAngleDeg: 0,
      endAngleDeg: 90,
      sweepAngleDeg: 90,
      length: 10 * Math.PI / 2
    }));
    expect(arc && arc.kind === "arcLine" ? arc.end.x : undefined).toBeCloseTo(0);
    expect(arc && arc.kind === "arcLine" ? arc.end.y : undefined).toBeCloseTo(10);
    expect(arc).not.toHaveProperty("elementId");
    expect(arc).not.toHaveProperty("name");
    expect(defaultArc).toEqual(expect.objectContaining({ radius: 30, sweepAngleDeg: 90 }));
    expect(result.computedGeometry.get("geometry-value-runtime:5")).toMatchObject({ kind: "line" });
    expect(result.computedGeometry.get("geometry-value-runtime:6")).toMatchObject({ kind: "offsetLine" });
  });

  it("evaluates through values as identity-free paths with defaults and shared consumers", () => {
    const { compiled, result } = evaluate([
      "nui 1",
      "const P1: point = coordinate(x: 10, y: 0)",
      "const P2: point = coordinate(x: 0, y: 10)",
      "const P3: point = coordinate(x: -10, y: 0)",
      "const Through: path = through(point1: P1, point2: P2, point3: P3)",
      "const Length: number = Through#length",
      "line Chord = segment(start: Through#start, end: Through#end)",
      "line Offset = offset(sources: [Through], distance: 1, side: @right, closed: false, suppressTrimWarnings: false)"
    ].join("\n"));

    const through = [...(result.computedGeometryValues?.values() ?? [])]
      .find((entry) => entry.occurrence.sourceStatementId === "geometry-value-runtime:4")?.value;
    expect(compiled.geometryValueProgram?.[3]?.construction.kind).toBe("through");
    expect(result.errors).toEqual([]);
    expect(through).toEqual(expect.objectContaining({
      kind: "arcLine",
      center: { x: 0, y: 0 },
      radius: 10,
      startAngleDeg: 0,
      endAngleDeg: 90,
      sweepAngleDeg: 90,
      length: 10 * Math.PI / 2
    }));
    expect(through).not.toHaveProperty("elementId");
    expect(through).not.toHaveProperty("name");
    expect(result.computedGeometry.get("geometry-value-runtime:6")).toMatchObject({ kind: "line", length: 10 * Math.SQRT2 });
    expect(result.computedGeometry.get("geometry-value-runtime:7")).toMatchObject({ kind: "offsetLine" });
  });

  it.each([
    ["external", "left"],
    ["external", "right"],
    ["internal", "left"],
    ["internal", "right"]
  ] as const)("evaluates pure commonTangent %s/%s as a strict identity-free line", (kind, side) => {
    const { compiled, result } = evaluate([
      "nui 1",
      "point C1 = coordinate(x: 0, y: 0)",
      "point C2 = coordinate(x: 60, y: 0)",
      "arc A = arc(center: C1, radius: 20, start: 40, end: 80)",
      "arc B = arc(center: C2, radius: 10, start: 210, end: 250)",
      `const Tangent: line = commonTangent(first: A, second: B, kind: @${kind}, side: @${side})`,
      "const Path: path = Tangent",
      "const StartX: number = Tangent#start#x",
      "line Use = segment(start: Tangent#start, end: Tangent#end)"
    ].join("\n"));

    const entry = compiled.geometryValueProgram?.find((candidate) => candidate.sourceStatementId === "geometry-value-runtime:5");
    const value = [...(result.computedGeometryValues?.values() ?? [])]
      .find((candidate) => candidate.occurrence.sourceStatementId === "geometry-value-runtime:5")?.value;
    expect(entry?.construction.kind).toBe("commonTangent");
    expect(result.errors).toEqual([]);
    expect(result.geometryValueErrors).toEqual([]);
    expect(value).toMatchObject({ kind: "line", length: expect.any(Number) });
    expect(value && "elementId" in value).toBe(false);
    expect(value && "name" in value).toBe(false);
    expect(result.computedGeometry.get("geometry-value-runtime:8")).toMatchObject({
      kind: "line",
      start: { x: value?.kind === "line" ? value.start.x : expect.any(Number) },
      end: { x: value?.kind === "line" ? value.end.x : expect.any(Number) }
    });
  });

  it("accepts direct and through pure arcs as commonTangent inputs", () => {
    const { result } = evaluate([
      "nui 1",
      "const First: path = arc(center: (0, 0), radius: 20, start: 0, end: 90, direction: @counterclockwise)",
      "const Second: path = through(point1: (70, 0), point2: (60, 10), point3: (50, 0), start: 0, end: 90)",
      "const Tangent: line = commonTangent(first: First, second: Second, kind: @external, side: @left)",
      "const Path: path = Tangent"
    ].join("\n"));

    expect(result.errors).toEqual([]);
    expect(result.geometryValueErrors).toEqual([]);
    expect([...result.computedGeometryValues!.values()].map((entry) => entry.value.kind)).toEqual([
      "arcLine",
      "arcLine",
      "line",
      "line"
    ]);
  });

  it("evaluates commonTangent kind and side through typed choice bindings", () => {
    const { result } = evaluate([
      "nui 1",
      "const Kind: choice(external, internal) = @internal",
      "const Side: choice(left, right) = @right",
      "const First: path = arc(center: (0, 0), radius: 20, start: 0, end: 90)",
      "const Second: path = arc(center: (60, 0), radius: 10, start: 0, end: 90)",
      "const Tangent: line = commonTangent(first: First, second: Second, kind: Kind, side: Side)"
    ].join("\n"));

    expect(result.errors).toEqual([]);
    expect(result.geometryValueErrors).toEqual([]);
    expect([...result.computedGeometryValues!.values()].at(-1)?.value).toMatchObject({ kind: "line" });
  });

  it("reports pure commonTangent non-arc and impossible solutions on the owning occurrence", () => {
    const nonArc = evaluate([
      "nui 1",
      "const Line: line = segment(start: (0, 0), end: (10, 0))",
      "const Tangent: line = commonTangent(first: Line, second: Line, kind: @external, side: @left)"
    ].join("\n"));
    expect(nonArc.result.errors).toEqual([]);
    expect(nonArc.result.computedGeometryValues).toEqual(expect.any(Map));
    expect([...nonArc.result.computedGeometryValues!.values()].map((entry) => entry.value.kind)).toEqual(["line"]);
    expect(nonArc.result.geometryValueErrors).toEqual([
      {
        occurrence: nonArc.compiled.geometryValueProgram![1]!.occurrence,
        message: "first に円弧が指定されていません。共通接線には円弧を指定してください。"
      },
      {
        occurrence: nonArc.compiled.geometryValueProgram![1]!.occurrence,
        message: "second に円弧が指定されていません。共通接線には円弧を指定してください。"
      }
    ]);

    const impossible = evaluate([
      "nui 1",
      "const First: path = arc(center: (0, 0), radius: 10, start: 0, end: 90)",
      "const Second: path = arc(center: (15, 0), radius: 10, start: 0, end: 90)",
      "const Tangent: line = commonTangent(first: First, second: Second, kind: @internal, side: @left)"
    ].join("\n"));
    expect(impossible.result.errors).toEqual([]);
    expect(impossible.result.computedGeometryValues).toEqual(expect.any(Map));
    expect([...impossible.result.computedGeometryValues!.values()].map((entry) => entry.value.kind)).toEqual(["arcLine", "arcLine"]);
    expect(impossible.result.geometryValueErrors).toEqual([{
      occurrence: impossible.compiled.geometryValueProgram![2]!.occurrence,
      message: "kind: internal の共通接線は存在しません。2つの円の位置・半径または kind を変更してください。"
    }]);
  });

  it("evaluates pure bezier values with multiple segments and shared path consumers", () => {
    const { compiled, result } = evaluate([
      "nui 1",
      "const Start: point = coordinate(x: 0, y: 0)",
      "const Middle: point = coordinate(x: 5, y: 2)",
      "const End: point = coordinate(x: 10, y: 0)",
      "const Curve: path = bezier(start: Start, end: End, startAngle: 0, startLength: 3, endAngle: 180, endLength: 4, intermediates: [knot(point: Middle, angle: 90, incoming: 1, outgoing: 2)])",
      "const Alias: path = Curve",
      "const Length: number = Alias#length",
      "line Chord = segment(start: Curve#start, end: Curve#end)",
      "line Offset = offset(sources: [Alias], distance: 1, side: @right, closed: false, suppressTrimWarnings: false)"
    ].join("\n"));

    const curve = [...(result.computedGeometryValues?.values() ?? [])]
      .find((entry) => entry.occurrence.sourceStatementId === "geometry-value-runtime:4")?.value;
    expect(compiled.geometryValueProgram?.[3]?.construction.kind).toBe("bezier");
    expect(result.errors).toEqual([]);
    expect(curve).toMatchObject({
      kind: "bezierCurve",
      segments: [
        { start: { x: 0, y: 0 }, control1: { x: 3, y: 0 }, control2: { x: 5, y: 1 }, end: { x: 5, y: 2 } },
        { start: { x: 5, y: 2 }, control1: { x: 5, y: 4 }, control2: { x: 14 }, end: { x: 10, y: 0 } }
      ]
    });
    expect(curve).not.toHaveProperty("elementId");
    expect(curve).not.toHaveProperty("name");
    expect(result.computedGeometry.get("geometry-value-runtime:7")).toMatchObject({ kind: "line", start: { x: 0, y: 0 }, end: { x: 10, y: 0 } });
    expect(result.computedGeometry.get("geometry-value-runtime:8")).toMatchObject({ kind: "offsetLine" });
  });

  it("evaluates pure Bezier feature points from an identity-free Bezier path", () => {
    const { compiled, result } = evaluate([
      "nui 1",
      "const Curve: path = bezier(start: (0, 0), end: (10, 0), startAngle: 90, startLength: 10, endAngle: -90, endLength: 10)",
      "const Extreme: point = bezierExtremePoint(source: Curve, segmentIndex: 0, direction: 90)",
      "const Bulge: point = bezierBulgePoint(source: Curve, segmentIndex: 0)",
      "line Use = segment(start: Extreme, end: Bulge)"
    ].join("\n"));

    expect(compiled.geometryValueProgram?.map((entry) => entry.construction.kind)).toEqual([
      "bezier",
      "bezierExtremePoint",
      "bezierBulgePoint"
    ]);
    expect(result.errors).toEqual([]);
    const values = [...(result.computedGeometryValues?.values() ?? [])];
    expect(values[0]?.value).toEqual(expect.objectContaining({ kind: "bezierCurve" }));
    expect(values[1]?.value).toMatchObject({ kind: "point", x: expect.closeTo(5, 10), y: expect.closeTo(7.5, 10) });
    expect(values[2]?.value).toEqual({ kind: "point", x: 5, y: 7.5 });
    expect(values.every((entry) => !("elementId" in entry.value) && !("name" in entry.value))).toBe(true);
    expect(result.computedGeometry.has("geometry-value-runtime:2")).toBe(false);
    expect(result.computedGeometry.has("geometry-value-runtime:3")).toBe(false);
    expect(result.computedGeometry.get("geometry-value-runtime:4")).toMatchObject({
      kind: "line",
      start: { x: expect.closeTo(5, 10), y: expect.closeTo(7.5, 10) },
      end: { x: 5, y: 7.5 }
    });
  });

  it("evaluates pure Bezier feature points from a drawable Bezier source", () => {
    const { result } = evaluate([
      "nui 1",
      "curve Curve = bezier(start: (0, 0), end: (10, 0), startAngle: 90, startLength: 10, endAngle: -90, endLength: 10)",
      "const Extreme: point = bezierExtremePoint(source: Curve, segmentIndex: 0, direction: 450)",
      "const Bulge: point = bezierBulgePoint(source: Curve)"
    ].join("\n"));

    expect(result.errors).toEqual([]);
    const values = [...(result.computedGeometryValues?.values() ?? [])];
    expect(values[0]?.value).toMatchObject({ kind: "point", x: expect.closeTo(5, 10), y: expect.closeTo(7.5, 10) });
    expect(values[1]?.value).toEqual({ kind: "point", x: 5, y: 7.5 });
    expect(result.computedGeometry.get("geometry-value-runtime:1")).toMatchObject({
      kind: "bezierCurve"
    });
    expect(result.computedGeometry.has("geometry-value-runtime:2")).toBe(false);
    expect(result.computedGeometry.has("geometry-value-runtime:3")).toBe(false);
  });

  it("evaluates pure tangentOffset angle defaults and curve-side modes without drawable identity", () => {
    const { compiled, result } = evaluate([
      "nui 1",
      "const Line: path = segment(start: (0, 0), end: (10, 0))",
      "const Base: point = coordinate(x: 0, y: 0)",
      "const Explicit: point = tangentOffset(line: Line, base: Base, angle: 90, distance: 2)",
      "const Default: point = tangentOffset(line: Line, base: Base, distance: 2)",
      "const Curve: path = bezier(start: (0, 0), end: (10, 0), startAngle: 90, startLength: 10, endAngle: -90, endLength: 10)",
      "const Convex: point = tangentOffset(line: Curve, base: (5, 7.5), curveSide: @convex, distance: 1)",
      "const Concave: point = tangentOffset(line: Curve, base: (5, 7.5), curveSide: @concave, distance: 1)",
      "line Use = segment(start: Explicit, end: Concave)"
    ].join("\n"));

    expect(compiled.geometryValueProgram?.map((entry) => entry.construction.kind)).toEqual([
      "segment", "coordinate", "tangentOffset", "tangentOffset", "bezier", "tangentOffset", "tangentOffset"
    ]);
    expect(result.errors).toEqual([]);
    const values = [...(result.computedGeometryValues?.values() ?? [])];
    expect(values.map((entry) => entry.value)).toEqual([
      expect.objectContaining({ kind: "line", start: { x: 0, y: 0 }, end: { x: 10, y: 0 } }),
      { kind: "point", x: 0, y: 0 },
      { kind: "point", x: expect.closeTo(0, 10), y: expect.closeTo(2, 10) },
      { kind: "point", x: expect.closeTo(2, 10), y: expect.closeTo(0, 10) },
      expect.objectContaining({ kind: "bezierCurve" }),
      { kind: "point", x: expect.closeTo(5, 10), y: expect.closeTo(8.5, 10) },
      { kind: "point", x: expect.closeTo(5, 10), y: expect.closeTo(6.5, 10) }
    ]);
    expect(values.every((entry) => !("elementId" in entry.value) && !("name" in entry.value))).toBe(true);
    expect(result.computedGeometry.has("geometry-value-runtime:3")).toBe(false);
    expect(result.computedGeometry.has("geometry-value-runtime:6")).toBe(false);
    expect(result.computedGeometry.has("geometry-value-runtime:7")).toBe(false);
    expect(result.computedGeometry.get("geometry-value-runtime:8")).toMatchObject({
      kind: "line",
      start: { x: expect.closeTo(0, 10), y: expect.closeTo(2, 10) },
      end: { x: expect.closeTo(5, 10), y: expect.closeTo(6.5, 10) }
    });
  });

  it.each([
    [
      "curveSide on a non-Bezier path",
      ["const Line: path = segment(start: (0, 0), end: (10, 0))", "const Bad: point = tangentOffset(line: Line, base: (0, 0), curveSide: @convex, distance: 1)"],
      "tangentOffset geometry value curveSide はベジェ曲線の計算結果にのみ指定できます。"
    ],
    [
      "off-curve base with negative curveSide distance",
      ["const Curve: path = bezier(start: (0, 0), end: (10, 0), startAngle: 90, startLength: 10, endAngle: -90, endLength: 10)", "const Bad: point = tangentOffset(line: Curve, base: (5, 8), curveSide: @convex, distance: -1)"],
      "tangentOffset geometry value curveSide の基準点は基準ベジェ曲線上にありません。基準曲線上の点を指定してください。"
    ],
    [
      "off-curve base point",
      ["const Line: path = segment(start: (0, 0), end: (10, 0))", "const Bad: point = tangentOffset(line: Line, base: (5, 1), angle: 0, distance: 1)"],
      "tangentOffset geometry value 基準点は基準線上にありません。基準線上の点を指定してください。"
    ]
  ] as const)("reports %s through the occurrence-owned channel", (_kind, declarations, message) => {
    const { compiled, result } = evaluate(["nui 1", ...declarations].join("\n"));
    const occurrence = compiled.geometryValueProgram?.at(-1)?.occurrence;
    expect(result.computedGeometryValues).toEqual(expect.any(Map));
    expect(result.geometryValueErrors).toEqual([{ occurrence, message }]);
    expect(result.errors).toEqual([]);
  });

  it.each([
    ["non-Bezier source", "const Source: path = segment(start: (0, 0), end: (10, 0))", "const Invalid: point = bezierExtremePoint(source: Source, segmentIndex: 0, direction: 90)", "Bezier feature-point construction requires a computed Bezier curve source."],
    ["out-of-range segment", "const Source: path = bezier(start: (0, 0), end: (10, 0))", "const Invalid: point = bezierBulgePoint(source: Source, segmentIndex: 1)", "bezierBulgePoint segmentIndex 1 is outside the source Bezier segment range (1 segments)."],
    ["degenerate bulge chord", "const Source: path = bezier(start: (0, 0), end: (0, 0), startAngle: 0, startLength: 0, endAngle: 0, endLength: 0)", "const Invalid: point = bezierBulgePoint(source: Source)", "bezierBulgePoint selected segment has coincident endpoints, so its bulge chord is undefined."]
  ] as const)("reports pure Bezier feature-point failure for %s through the occurrence-owned channel", (_kind, source, declaration, message) => {
    const { compiled, result } = evaluate(["nui 1", source, declaration].join("\n"));
    const occurrence = compiled.geometryValueProgram?.at(-1)?.occurrence;
    expect(result.computedGeometryValues).toEqual(expect.any(Map));
    expect(result.computedGeometryValues?.size).toBe(1);
    expect(result.geometryValueErrors).toEqual([{ occurrence, message }]);
    expect(result.errors).toEqual([]);
  });

  it("evaluates open and closed pure polylines without drawable identity", () => {
    const { compiled, result } = evaluate([
      "nui 1",
      "const Open: path = polyline(points: [(0, 0), (3, 4), (3, 0)], closed: false)",
      "const Closed: path = polyline(points: [(0, 0), (3, 4), (3, 0)], closed: true)",
      "const OpenLength: number = Open#length",
      "const ClosedLength: number = Closed#length",
      "line Use = segment(start: Open#start, end: Closed#end)",
      "line Offset = offset(sources: [Closed], distance: 1, side: @right, closed: false, suppressTrimWarnings: false)"
    ].join("\n"));

    expect(compiled.diagnostics).toEqual([]);
    expect(result.errors).toEqual([]);
    const values = [...(result.computedGeometryValues?.values() ?? [])];
    const open = values.find((entry) => entry.occurrence.sourceStatementId === "geometry-value-runtime:1")?.value;
    const closed = values.find((entry) => entry.occurrence.sourceStatementId === "geometry-value-runtime:2")?.value;
    expect(open).toEqual(expect.objectContaining({
      kind: "polyline",
      closed: false,
      start: { x: 0, y: 0 },
      end: { x: 3, y: 0 },
      length: 9
    }));
    expect(open && open.kind === "polyline" ? open.segments : undefined).toEqual([
      { start: { x: 0, y: 0 }, end: { x: 3, y: 4 }, length: 5 },
      { start: { x: 3, y: 4 }, end: { x: 3, y: 0 }, length: 4 }
    ]);
    expect(closed).toEqual(expect.objectContaining({
      kind: "polyline",
      closed: true,
      start: { x: 0, y: 0 },
      end: { x: 0, y: 0 },
      length: 12
    }));
    expect(closed && closed.kind === "polyline" ? closed.segments.map((segment) => segment.length) : undefined).toEqual([5, 4, 3]);
    expect(open).not.toHaveProperty("elementId");
    expect(open).not.toHaveProperty("name");
    expect(result.computedGeometry.get("geometry-value-runtime:5")).toMatchObject({ kind: "line" });
    expect(result.computedGeometry.get("geometry-value-runtime:6")).toMatchObject({ kind: "offsetLine" });
  });

  it("evaluates pure joins in authored order with exact segment reversal and closure validation", () => {
    const { compiled, result } = evaluate([
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 10, y: 0)",
      "point C = coordinate(x: 10, y: 10)",
      "point D = coordinate(x: 20, y: 0)",
      "line First = segment(start: A, end: B)",
      "line Backward = segment(start: D, end: B)",
      "line Second = segment(start: B, end: C)",
      "line Third = segment(start: C, end: A)",
      "const Open: path = join(paths: [First, Backward], closed: false)",
      "const Closed: path = join(paths: [First, Second, Third], closed: true)",
      "const OpenLength: number = Open#length",
      "line Use = segment(start: Open#start, end: Closed#end)"
    ].join("\n"));

    expect(compiled.diagnostics).toEqual([]);
    expect(result.errors).toEqual([]);
    expect(result.geometryValueErrors).toEqual([]);
    const values = [...(result.computedGeometryValues?.values() ?? [])]
      .filter((entry) => entry.value.kind === "joinedPath");
    expect(values).toHaveLength(2);

    const open = values.find((entry) => entry.value.kind === "joinedPath" && !entry.value.closed)?.value;
    const closed = values.find((entry) => entry.value.kind === "joinedPath" && entry.value.closed)?.value;
    expect(open).toEqual(expect.objectContaining({
      kind: "joinedPath",
      closed: false,
      start: { x: 0, y: 0 },
      end: { x: 20, y: 0 },
      length: 20
    }));
    expect(open && open.kind === "joinedPath" ? open.segments : undefined).toEqual([
      { kind: "line", start: { x: 0, y: 0 }, end: { x: 10, y: 0 }, length: 10 },
      { kind: "line", start: { x: 10, y: 0 }, end: { x: 20, y: 0 }, length: 10 }
    ]);
    expect(closed).toEqual(expect.objectContaining({
      kind: "joinedPath",
      closed: true,
      start: { x: 0, y: 0 },
      end: { x: 0, y: 0 }
    }));
    expect(open).not.toHaveProperty("elementId");
    expect(open).not.toHaveProperty("name");
    expect(result.computedScalarBindings?.get("binding:geometry-value-runtime:11")).toMatchObject({
      status: "ok",
      value: { kind: "number", value: 20 }
    });
    expect(result.computedGeometry.get("geometry-value-runtime:12")).toMatchObject({ kind: "line" });
  });

  it("reproduces Issue 1819 first-path reversal for drawable and pure joins", () => {
    const { compiled, result } = evaluate([
      "nui 1",
      "line A = segment(start: (10, 0), end: (0, 0))",
      "line B = segment(start: (10, 0), end: (20, 0))",
      "line C = segment(start: (20, 0), end: (30, 0))",
      "line J = join(paths: [A, B, C], closed: false)",
      "const P: path = join(paths: [A, B, C], closed: false)"
    ].join("\n"));

    expect(result.errors).toEqual([]);
    expect(result.geometryValueErrors).toEqual([]);
    const element = (name: string) => compiled.document!.elements.find((candidate) => candidate.name === name)!;
    const drawable = result.computedGeometry.get(element("J").id);
    const source = result.computedGeometry.get(element("A").id);
    const pure = [...(result.computedGeometryValues?.values() ?? [])]
      .map((entry) => entry.value)
      .find((value) => value.kind === "joinedPath");
    const expectedSegments = [
      { kind: "line", start: { x: 0, y: 0 }, end: { x: 10, y: 0 }, length: 10 },
      { kind: "line", start: { x: 10, y: 0 }, end: { x: 20, y: 0 }, length: 10 },
      { kind: "line", start: { x: 20, y: 0 }, end: { x: 30, y: 0 }, length: 10 }
    ];

    expect(drawable).toMatchObject({
      kind: "joinedPath", start: { x: 0, y: 0 }, end: { x: 30, y: 0 },
      length: 30, closed: false, segments: expectedSegments
    });
    expect(pure).toMatchObject({
      kind: "joinedPath", start: { x: 0, y: 0 }, end: { x: 30, y: 0 },
      length: 30, closed: false, segments: expectedSegments
    });
    expect(source).toMatchObject({ kind: "line", start: { x: 10, y: 0 }, end: { x: 0, y: 0 } });
    expect(drawable).toMatchObject({ pathIds: [element("A").id, element("B").id, element("C").id] });
  });

  it("applies first-path reversal to pure joins while keeping authored-first and explicit failure results", () => {
    const { compiled, result } = evaluate([
      "nui 1",
      "line TwoA = segment(start: (10, 10), end: (0, 10))",
      "line TwoB = segment(start: (10, 10), end: (20, 10))",
      "const Two: path = join(paths: [TwoA, TwoB], closed: false)",
      "line EndA = segment(start: (10, 20), end: (0, 20))",
      "line EndB = segment(start: (20, 20), end: (10, 20))",
      "line EndC = segment(start: (30, 20), end: (20, 20))",
      "const StartToEnd: path = join(paths: [EndA, EndB, EndC], closed: false)",
      "line TriangleA = segment(start: (10, 40), end: (0, 40))",
      "line TriangleB = segment(start: (10, 40), end: (10, 50))",
      "line TriangleC = segment(start: (10, 50), end: (0, 40))",
      "const Triangle: path = join(paths: [TriangleA, TriangleB, TriangleC], closed: true)",
      "line Authored = segment(start: (0, 60), end: (10, 60))",
      "line Return = segment(start: (10, 60), end: (0, 60))",
      "const Ambiguous: path = join(paths: [Authored, Return], closed: false)",
      "const Single: path = join(paths: [EndA], closed: false)",
      "line BadFirst = segment(start: (0, 100), end: (10, 100))",
      "line BadSecond = segment(start: (10, 100), end: (20, 100))",
      "const Unclosable: path = join(paths: [BadFirst, BadSecond], closed: true)",
      "line Disconnected = segment(start: (30, 110), end: (40, 110))",
      "const Discontinuous: path = join(paths: [BadFirst, Disconnected], closed: false)",
      "line EpsilonA = segment(start: (10, 80), end: (0, 80))",
      "line EpsilonInside = segment(start: (10.0000000005, 80), end: (20, 80))",
      "line EpsilonOutside = segment(start: (10.0000000015, 80), end: (20, 80))",
      "const EpsilonJoin: path = join(paths: [EpsilonA, EpsilonInside], closed: false)",
      "const OutsideJoin: path = join(paths: [EpsilonA, EpsilonOutside], closed: false)"
    ].join("\n"));

    expect(compiled.diagnostics).toEqual([]);
    const joinedValues = [...(result.computedGeometryValues?.values() ?? [])]
      .filter((entry) => entry.value.kind === "joinedPath");
    const valueAt = (startY: number, closed?: boolean) => joinedValues.find((entry) =>
      entry.value.kind === "joinedPath" && entry.value.start?.y === startY &&
      (closed === undefined || entry.value.closed === closed)
    )?.value;
    expect(valueAt(10)).toMatchObject({
      start: { x: 0, y: 10 }, end: { x: 20, y: 10 }, length: 20, closed: false,
      segments: [
        { kind: "line", start: { x: 0, y: 10 }, end: { x: 10, y: 10 }, length: 10 },
        { kind: "line", start: { x: 10, y: 10 }, end: { x: 20, y: 10 }, length: 10 }
      ]
    });
    expect(valueAt(20)).toMatchObject({ start: { x: 0, y: 20 }, end: { x: 30, y: 20 }, length: 30, closed: false });
    expect(valueAt(40, true)).toMatchObject({
      start: { x: 0, y: 40 }, end: { x: 0, y: 40 }, length: 20 + Math.sqrt(200), closed: true
    });
    expect(valueAt(60, false)).toMatchObject({
      start: { x: 0, y: 60 }, end: { x: 0, y: 60 }, closed: false,
      segments: [
        { start: { x: 0, y: 60 }, end: { x: 10, y: 60 } },
        { start: { x: 10, y: 60 }, end: { x: 0, y: 60 } }
      ]
    });
    const startToEndValue = valueAt(20);
    expect(startToEndValue?.kind === "joinedPath" ? startToEndValue.segments.map(({ start, end }) => [start.x, end.x]) : undefined)
      .toEqual([[0, 10], [10, 20], [20, 30]]);
    expect(joinedValues.find((entry) => entry.value.kind === "joinedPath" && entry.value.start?.y === 80)?.value)
      .toMatchObject({
        start: { x: 0, y: 80 }, end: { x: 20, y: 80 }, length: expect.closeTo(20, 8), closed: false,
        segments: [
          { start: { x: 0, y: 80 }, end: { x: 10, y: 80 } },
          { start: { x: 10.0000000005, y: 80 }, end: { x: 20, y: 80 } }
        ]
      });
    expect(joinedValues.find((entry) => entry.value.kind === "joinedPath" && entry.value.length === 10)?.value)
      .toMatchObject({ start: { x: 10, y: 20 }, end: { x: 0, y: 20 }, closed: false });
    expect(result.geometryValueErrors).toEqual([
      expect.objectContaining({ message: "join geometry value construction is closed but the final path does not connect to the first path." }),
      expect.objectContaining({ message: "join geometry value construction paths are not continuous in the specified order." }),
      expect.objectContaining({ message: "join geometry value construction paths are not continuous in the specified order." })
    ]);
    expect(joinedValues).toHaveLength(6);
  });

  it("reverses pure Bezier, directed-arc, and multi-primitive first paths with exact result geometry", () => {
    const { compiled, result } = evaluate([
      "nui 1",
      "const Curve: path = bezier(start: (10, 0), end: (0, 0), startAngle: 180, startLength: 2, endAngle: 180, endLength: 3)",
      "line CurveTail = segment(start: (10, 0), end: (20, 0))",
      "const CurveJoined: path = join(paths: [Curve, CurveTail], closed: false)",
      "const Arc: path = arc(center: (0, 100), radius: 10, start: 90, end: 0, direction: @clockwise)",
      "line ArcTail = segment(start: (0, 110), end: (0, 120))",
      "const ArcJoined: path = join(paths: [Arc, ArcTail], closed: false)",
      "const Multi: path = polyline(points: [(10, 200), (10, 210), (0, 210)], closed: false)",
      "line MultiTail = segment(start: (10, 200), end: (20, 200))",
      "const MultiJoined: path = join(paths: [Multi, MultiTail], closed: false)"
    ].join("\n"));

    expect(compiled.diagnostics).toEqual([]);
    expect(result.geometryValueErrors).toEqual([]);
    const values = [...(result.computedGeometryValues?.values() ?? [])].map((entry) => entry.value);
    const joinedValues = values.filter((value) => value.kind === "joinedPath");
    const curveJoin = joinedValues.find((value) => value.kind === "joinedPath" && value.segments[0]?.kind === "bezier");
    const arcJoin = joinedValues.find((value) => value.kind === "joinedPath" && value.start?.y === 100);
    const multiJoin = joinedValues.find((value) => value.kind === "joinedPath" && value.start?.y === 210);

    expect(curveJoin).toMatchObject({
      start: { x: 0, y: 0 }, end: { x: 20, y: 0 }, length: 20,
      startTangentAngleDeg: 0, endTangentAngleDeg: 180,
      segments: [
        { kind: "bezier", start: { x: 0, y: 0 }, control1: { x: 3, y: expect.closeTo(0, 10) }, control2: { x: 8, y: expect.closeTo(0, 10) }, end: { x: 10, y: 0 }, length: 10 },
        { kind: "line", start: { x: 10, y: 0 }, end: { x: 20, y: 0 }, length: 10 }
      ]
    });
    expect(arcJoin).toMatchObject({
      start: { x: 10, y: 100 }, end: { x: 0, y: 120 }, length: 10 + 5 * Math.PI,
      startTangentAngleDeg: 90, endTangentAngleDeg: 270,
      segments: [
        { kind: "arc", startAngleDeg: 0, sweepAngleDeg: 90, start: { x: 10, y: 100 }, end: { x: expect.closeTo(0, 10), y: 110 }, length: 5 * Math.PI },
        { kind: "line", start: { x: 0, y: 110 }, end: { x: 0, y: 120 }, length: 10 }
      ]
    });
    expect(multiJoin).toMatchObject({
      start: { x: 0, y: 210 }, end: { x: 20, y: 200 }, length: 30,
      startTangentAngleDeg: 0, endTangentAngleDeg: 180,
      segments: [
        { kind: "line", start: { x: 0, y: 210 }, end: { x: 10, y: 210 }, length: 10 },
        { kind: "line", start: { x: 10, y: 210 }, end: { x: 10, y: 200 }, length: 10 },
        { kind: "line", start: { x: 10, y: 200 }, end: { x: 20, y: 200 }, length: 10 }
      ]
    });
    expect(values.find((value) => value.kind === "bezierCurve" && value.segments[0]?.start.x === 10)).toMatchObject({
      segments: [{ start: { x: 10, y: 0 }, control1: { x: 8, y: expect.closeTo(0, 10) }, control2: { x: 3, y: expect.closeTo(0, 10) }, end: { x: 0, y: 0 } }]
    });
    expect(values.find((value) => value.kind === "arcLine" && value.center.y === 100)).toMatchObject({ startAngleDeg: 90, sweepAngleDeg: -90 });
    expect(values.find((value) => value.kind === "polyline" && value.start?.y === 200)).toMatchObject({
      segments: [
        { start: { x: 10, y: 200 }, end: { x: 10, y: 210 } },
        { start: { x: 10, y: 210 }, end: { x: 0, y: 210 } }
      ]
    });
  });

  it("retries a pure join after closure failure alone without snapping either source", () => {
    const { compiled, result } = evaluate([
      "nui 1",
      "line A = segment(start: (0, 160), end: (0.0000000015, 160))",
      "line B = segment(start: (0.00000000075, 160), end: (0.000000002, 160))",
      "const Open: path = join(paths: [A, B], closed: false)",
      "const Closed: path = join(paths: [A, B], closed: true)"
    ].join("\n"));

    expect(compiled.diagnostics).toEqual([]);
    expect(result.errors).toEqual([]);
    expect(result.geometryValueErrors).toEqual([]);
    const joinedValues = [...(result.computedGeometryValues?.values() ?? [])]
      .map((entry) => entry.value)
      .filter((value) => value.kind === "joinedPath");
    const open = joinedValues.find((value) => value.kind === "joinedPath" && !value.closed);
    const closed = joinedValues.find((value) => value.kind === "joinedPath" && value.closed);
    expect(open).toMatchObject({ start: { x: 0, y: 160 }, end: { x: 2e-9, y: 160 }, closed: false });
    expect(open?.kind === "joinedPath" ? open.length : undefined).toBeCloseTo(2.75e-9, 16);
    expect(open?.kind === "joinedPath" ? open.segments.map(({ start, end }) => [start.x, start.y, end.x, end.y]) : undefined)
      .toEqual([[0, 160, 1.5e-9, 160], [0.75e-9, 160, 2e-9, 160]]);
    expect(closed).toMatchObject({ start: { x: 1.5e-9, y: 160 }, end: { x: 2e-9, y: 160 }, closed: true });
    expect(closed?.kind === "joinedPath" ? closed.length : undefined).toBeCloseTo(2.75e-9, 16);
    expect(closed?.kind === "joinedPath" ? closed.segments.map(({ start, end }) => [start.x, start.y, end.x, end.y]) : undefined)
      .toEqual([[1.5e-9, 160, 0, 160], [0.75e-9, 160, 2e-9, 160]]);
    expect(result.computedGeometry.get(compiled.document!.elements.find((element) => element.name === "A")!.id))
      .toMatchObject({ start: { x: 0, y: 160 }, end: { x: 1.5e-9, y: 160 } });
    expect(result.computedGeometry.get(compiled.document!.elements.find((element) => element.name === "B")!.id))
      .toMatchObject({ start: { x: 0.75e-9, y: 160 }, end: { x: 2e-9, y: 160 } });
  });

  it("uses computed reversed arc endpoints at the EPSILON continuity boundary", () => {
    const { compiled, result } = evaluate([
      "nui 1",
      "const Arc: path = arc(center: (0, 0), radius: 20000000, start: 0.1, end: 180, direction: @counterclockwise)",
      "const ActualTail: path = segment(start: (19999969.538265754, 34906.56731796444), end: (19999979.538265754, 34906.56731796444))",
      "const AuthoredTail: path = segment(start: (19999969.538265754, 34906.56731796642), end: (19999979.538265754, 34906.56731796642))",
      "const ActualJoin: path = join(paths: [Arc, ActualTail], closed: false)",
      "const AuthoredJoin: path = join(paths: [Arc, AuthoredTail], closed: false)"
    ].join("\n"));

    expect(compiled.diagnostics).toEqual([]);
    expect(result.errors).toEqual([]);
    const valueEntry = (name: string) => compiled.bindingAnalysis!.catalog.bindings.find((binding) => binding.name === name)!;
    const geometryValue = (name: string) => {
      const binding = valueEntry(name);
      const occurrence = compiled.geometryValueProgram!.find((entry) => entry.sourceStatementIndex === binding.statementIndex)!.occurrence;
      return result.computedGeometryValues?.get(geometryValueOccurrenceKey(occurrence))?.value;
    };
    const arc = geometryValue("Arc");
    const tail = geometryValue("ActualTail");
    const joined = geometryValue("ActualJoin");

    // The reversed sweep computes (0.1 + 179.9) - 179.9, which differs from 0.1 in binary floating point.
    const reversedEndAngle = (0.1 + 179.9) - 179.9;
    const expectedReversedEnd = {
      x: 20000000 * Math.cos(reversedEndAngle * Math.PI / 180),
      y: 20000000 * Math.sin(reversedEndAngle * Math.PI / 180)
    };
    expect(arc).toMatchObject({ kind: "arcLine", startAngleDeg: 0.1 });
    expect(arc && arc.kind === "arcLine" ? arc.sweepAngleDeg : undefined).toBeCloseTo(179.9, 12);
    expect(tail).toMatchObject({
      kind: "line",
      start: { x: 19999969.538265754, y: 34906.56731796444 },
      end: { x: 19999979.538265754, y: 34906.56731796444 }
    });
    expect(Math.abs(expectedReversedEnd.y - 34906.56731796642)).toBeGreaterThan(1e-9);
    expect(joined).toMatchObject({
      kind: "joinedPath", end: { x: 19999979.538265754, y: 34906.56731796444 },
      length: expect.closeTo(20000000 * 179.9 * Math.PI / 180 + 10, 7), closed: false
    });
    if (joined?.kind !== "joinedPath") throw new Error("expected a joined pure path");
    expect(joined.segments).toHaveLength(2);
    const reversedArc = joined.segments[0];
    if (reversedArc?.kind !== "arc") throw new Error("expected a reversed arc segment");
    expect(reversedArc.startAngleDeg).toBeCloseTo(180, 12);
    expect(reversedArc.sweepAngleDeg).toBeCloseTo(-179.9, 12);
    expect(reversedArc.end.x).toBeCloseTo(expectedReversedEnd.x, 8);
    expect(reversedArc.end.y).toBeCloseTo(expectedReversedEnd.y, 8);
    expect(joined.segments[1]).toMatchObject({
      kind: "line", start: { x: 19999969.538265754, y: 34906.56731796444 }
    });
    expect(result.geometryValueErrors).toEqual([expect.objectContaining({
      message: "join geometry value construction paths are not continuous in the specified order."
    })]);
    expect(geometryValue("AuthoredJoin")).toBeUndefined();
    expect(arc).toMatchObject({ startAngleDeg: 0.1 });
    expect(arc && arc.kind === "arcLine" ? arc.sweepAngleDeg : undefined).toBeCloseTo(179.9, 12);
    expect(tail).toMatchObject({
      start: { x: 19999969.538265754, y: 34906.56731796444 },
      end: { x: 19999979.538265754, y: 34906.56731796444 }
    });
  });

  it("keeps usable endpoint tangents when a joined path contains degenerate primitives", () => {
    const { compiled, result } = evaluate([
      "nui 1",
      "const Usable: path = polyline(points: [(0, 0), (0, 0), (10, 0), (10, 0)], closed: false)",
      "const Joined: path = join(paths: [Usable], closed: false)",
      "const Degenerate: path = polyline(points: [(0, 0), (0, 0)], closed: false)",
      "const OnlyDegenerate: path = join(paths: [Degenerate], closed: false)"
    ].join("\n"));

    expect(compiled.diagnostics).toEqual([]);
    const values = [...(result.computedGeometryValues?.values() ?? [])].map((entry) => entry.value);
    const joined = values.find((value) => value.kind === "joinedPath" && value.closed === false);
    if (!joined || joined.kind !== "joinedPath") throw new Error("expected joined path value");
    expect(joined.startTangentAngleDeg).toBe(0);
    expect(joined.endTangentAngleDeg).toBe(180);
    expect(values.filter((value) => value.kind === "joinedPath")).toHaveLength(2);
    expect(values.find((value) => value.kind === "joinedPath" && value.length === 0)).toMatchObject({
      startTangentAngleDeg: null,
      endTangentAngleDeg: null
    });
  });

  it("reports pure join discontinuities through the occurrence-owned channel", () => {
    const { compiled, result } = evaluate([
      "nui 1",
      "line First = segment(start: (0, 0), end: (10, 0))",
      "line Unrelated = segment(start: (20, 0), end: (30, 0))",
      "const Invalid: path = join(paths: [First, Unrelated], closed: false)"
    ].join("\n"));

    const occurrence = compiled.geometryValueProgram?.at(-1)?.occurrence;
    expect(result.computedGeometryValues).toEqual(expect.any(Map));
    expect(result.geometryValueErrors).toEqual([{
      occurrence,
      message: "join geometry value construction paths are not continuous in the specified order."
    }]);
    expect(result.errors).toEqual([]);
  });

  it("supports pure polyline points aliases and Module local/export flows", () => {
    const { compiled, result } = evaluate([
      "nui 1",
      "const vertices: point[] = [(0, 0), (3, 4), (3, 0)]",
      "const Root: path = polyline(points: vertices, closed: false)",
      "module M() {",
      "  const Local: path = polyline(points: [(0, 0), (10, 0)], closed: false)",
      "  const Output: path = polyline(points: [(0, 0), (0, 10), (10, 10)], closed: true)",
      "  export { Output: Output }",
      "}",
      "instance One = M()",
      "const Length: number = One.Output#length",
      "line Use = segment(start: Root#start, end: One.Output#end)"
    ].join("\n"));

    expect(compiled.diagnostics).toEqual([]);
    expect(result.errors).toEqual([]);
    const values = [...(result.computedGeometryValues?.values() ?? [])].filter((entry) => entry.value.kind === "polyline");
    expect(values).toHaveLength(3);
    expect(values.some((entry) => entry.occurrence.sourceStatementId === "geometry-value-runtime:2" && entry.occurrence.instancePath.length === 0)).toBe(true);
    expect(values.some((entry) => entry.occurrence.instancePath.length === 1 && entry.value.kind === "polyline" && entry.value.closed)).toBe(true);
    expect(result.computedGeometry.get("geometry-value-runtime:10")).toMatchObject({ kind: "line" });
  });

  it("reports invalid pure polyline inputs through the occurrence-owned channel", () => {
    const { compiled, result } = evaluate([
      "nui 1",
      "const Invalid: path = polyline(points: [(0, 0), (10 / 0, 0)], closed: false)"
    ].join("\n"));

    const occurrence = compiled.geometryValueProgram![0]!.occurrence;
    expect(result.computedGeometryValues).toEqual(new Map());
    expect(result.geometryValueErrors).toEqual([{
      occurrence,
      message: "Polyline geometry value construction inputs are unavailable or invalid."
    }]);
    expect(result.errors).toEqual([]);
  });

  it("lowers root typed scalar inputs into the pure bezier value program", () => {
    const { result } = evaluate([
      "nui 1",
      "const StartAngle: number = 90",
      "const Curve: path = bezier(start: (0, 0), end: (10, 0), startAngle: StartAngle, startLength: 3, endAngle: 180, endLength: 2)",
      "const Length: number = Curve#length"
    ].join("\n"));

    const curve = [...(result.computedGeometryValues?.values() ?? [])]
      .find((entry) => entry.occurrence.sourceStatementId === "geometry-value-runtime:2")?.value;
    expect(result.errors).toEqual([]);
    expect(curve).toMatchObject({
      kind: "bezierCurve",
      segments: [{ control1: { y: 3 } }]
    });
  });

  it("evaluates local and exported Module pure bezier occurrences", () => {
    const { result } = evaluate([
      "nui 1",
      "module M(startAngle: number) {",
      "  const Local: path = bezier(start: (0, 0), end: (10, 0), startAngle: startAngle, startLength: 2, endAngle: 180, endLength: 2)",
      "  const Output: path = bezier(start: (0, 0), end: (10, 0), startAngle: 90, startLength: 3, endAngle: 270, endLength: 3)",
      "  export { Output: Output }",
      "}",
      "instance One = M(startAngle: 90)",
      "const Length: number = One.Output#length",
      "line Use = segment(start: One.Output#start, end: One.Output#end)"
    ].join("\n"));

    expect(result.errors).toEqual([]);
    const values = [...(result.computedGeometryValues?.values() ?? [])];
    expect(values.filter((entry) => entry.value.kind === "bezierCurve")).toHaveLength(2);
    expect(values.filter((entry) => entry.occurrence.instancePath.length === 1 && entry.value.kind === "bezierCurve")).toHaveLength(2);
    expect(values.filter((entry) => entry.occurrence.instancePath.length === 1 && entry.value.kind === "bezierCurve").map((entry) => entry.value.kind === "bezierCurve" ? entry.value.segments[0]?.control1.y : undefined)).toEqual(expect.arrayContaining([2, 3]));
    expect(result.computedGeometry.get("geometry-value-runtime:8")).toMatchObject({ kind: "line", start: { x: 0, y: 0 }, end: { x: 10, y: 0 } });
  });

  it("evaluates Module-local Bezier feature points and qualified exports", () => {
    const { compiled, result } = evaluate([
      "nui 1",
      "module M() {",
      "  const Curve: path = bezier(start: (0, 0), end: (10, 0), startAngle: 90, startLength: 10, endAngle: -90, endLength: 10)",
      "  const LocalExtreme: point = bezierExtremePoint(source: Curve, direction: 90)",
      "  const Output: point = bezierBulgePoint(source: Curve)",
      "  export { Output: Output }",
      "}",
      "instance One = M()",
      "const Root: point = One.Output",
      "line Use = segment(start: Root, end: One.Output)"
    ].join("\n"));

    expect(compiled.diagnostics).toEqual([]);
    expect(result.errors).toEqual([]);
    const values = [...(result.computedGeometryValues?.values() ?? [])].filter((entry) => entry.occurrence.instancePath.length === 1);
    expect(values).toHaveLength(3);
    expect(values.filter((entry) => entry.value.kind === "point")).toHaveLength(2);
    for (const entry of values.filter((candidate) => candidate.value.kind === "point")) {
      expect(entry.value).toMatchObject({ x: expect.closeTo(5, 10), y: expect.closeTo(7.5, 10) });
    }
    const rootIndex = compiled.statements.findIndex(statement =>
      statement.kind === "typedDeclaration" && statement.bindingKind === "const" && statement.name === "Root"
    );
    const rootId = compiled.statementMap.statementIdByStatementIndex?.get(rootIndex);
    expect(rootId).toBe("geometry-value-runtime:8");
    expect(result.computedGeometry.has(rootId!)).toBe(false);
    expect(result.computedGeometry.get("geometry-value-runtime:9")).toMatchObject({ kind: "line" });
  });

  it("reports invalid pure bezier runtime inputs through the occurrence-owned channel", () => {
    const { compiled, result } = evaluate([
      "nui 1",
      "const Invalid: path = bezier(start: (0, 0), end: (10, 0), startAngle: 0, startLength: 10 / 0, endAngle: 180, endLength: 2)"
    ].join("\n"));

    const occurrence = compiled.geometryValueProgram![0]!.occurrence;
    expect(result.computedGeometryValues).toEqual(new Map());
    expect(result.geometryValueErrors).toEqual([{
      occurrence,
      message: "Bezier geometry value construction inputs are unavailable or invalid."
    }]);
    expect(result.errors).toEqual([]);
    expect(result.geometryValueErrors?.every((error) => !("elementId" in error))).toBe(true);
  });

  it("supports authored and derived points plus exported Module through occurrences", () => {
    const { compiled, result } = evaluate([
      "nui 1",
      "point P3 = coordinate(x: -10, y: 0)",
      "line Base = segment(start: (10, 0), end: (0, 10))",
      "const Through: path = through(point1: Base#start, point2: Base#end, point3: P3)",
      "module M() {",
      "  const Through: path = through(point1: (10, 0), point2: (0, 10), point3: (-10, 0))",
      "  export { Through: Through }",
      "}",
      "instance One = M()",
      "line Use = segment(start: One.Through#start, end: One.Through#end)"
    ].join("\n"));

    expect(compiled.diagnostics).toEqual([]);
    expect(result.errors).toEqual([]);
    const values = [...(result.computedGeometryValues?.values() ?? [])];
    expect(values.filter((entry) => entry.value.kind === "arcLine")).toHaveLength(2);
    expect(values.some((entry) => entry.occurrence.instancePath.length === 1)).toBe(true);
    const use = result.computedGeometry.get("geometry-value-runtime:9");
    expect(use).toMatchObject({ kind: "line", start: { x: 10, y: 0 } });
    if (use?.kind !== "line") throw new Error("expected a line consumer");
    expect(use.end.x).toBeCloseTo(0);
    expect(use.end.y).toBeCloseTo(10);
  });

  it.each([
    ["duplicate", "const Invalid: path = through(point1: (0, 0), point2: (0, 0), point3: (1, 1))"],
    ["collinear", "const Invalid: path = through(point1: (0, 0), point2: (1, 1), point3: (2, 2))"]
  ] as const)("reports a %s through failure through the occurrence-owned channel", (_kind, declaration) => {
    const { compiled, result } = evaluate(["nui 1", declaration].join("\n"));
    const occurrence = compiled.geometryValueProgram![0]!.occurrence;
    expect(result.computedGeometryValues).toEqual(new Map());
    expect(result.geometryValueErrors).toEqual([{
      occurrence,
      message: "点1・点2・点3から円を作れません。3点が重複しているか、一直線上にあります。別の3点を指定してください。"
    }]);
    expect(result.errors).toEqual([]);
    expect(result.geometryValueErrors?.every((error) => !("elementId" in error))).toBe(true);
  });

  it("preserves Module occurrence identity and authored declaration diagnostics for invalid through", () => {
    const { compiled, result } = evaluate([
      "nui 1",
      "module M() {",
      "  const Invalid: path = through(point1: (0, 0), point2: (1, 1), point3: (2, 2))",
      "}",
      "instance One = M()"
    ].join("\n"));

    const entry = compiled.geometryValueProgram!.find((candidate) => candidate.construction.kind === "through");
    expect(entry).toBeDefined();
    const error = result.geometryValueErrors?.find((candidate) => candidate.occurrence.instancePath.length > 0);
    expect(error).toEqual({
      occurrence: expect.objectContaining({
        sourceStatementId: entry!.occurrence.sourceStatementId,
        instancePath: expect.arrayContaining([expect.stringMatching(/^geometry-value-runtime:/)])
      }),
      message: "点1・点2・点3から円を作れません。3点が重複しているか、一直線上にあります。別の3点を指定してください。"
    });
    expect(result.errors).toEqual([]);
    expect(result.computedGeometryValues).toEqual(new Map());
    expect(result.geometryValueErrors?.every((candidate) => !("elementId" in candidate))).toBe(true);

    const diagnostics = runtimeGeometryDiagnostics({
      geometryValueErrors: result.geometryValueErrors,
      compiledDocument: compiled
    });
    const statementIndex = compiled.statementMap.statementIndexByStatementId!.get(entry!.occurrence.sourceStatementId)!;
    const statement = compiled.statements[statementIndex]!;
    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({
      severity: "error",
      message: "点1・点2・点3から円を作れません。3点が重複しているか、一直線上にあります。別の3点を指定してください。",
      origin: "runtime",
      navigationTarget: { kind: "sourceSpan", physicalSpan: statement.namePhysicalSpan }
    });
    expect(diagnostics[0]).not.toHaveProperty("elementId");
    expect(diagnostics[0]).not.toHaveProperty("bindingId");
  });

  it.each([0, -5])("reports an invalid pure arc radius through geometryValueErrors without drawable identity (%s)", (radius) => {
    const { compiled, result } = evaluate([
      "nui 1",
      `const Invalid: path = arc(center: (0, 0), radius: ${radius}, start: 0, end: 90, direction: @counterclockwise)`
    ].join("\n"));

    const occurrence = compiled.geometryValueProgram![0]!.occurrence;
    expect(result.computedGeometryValues).toEqual(new Map());
    expect(result.geometryValueErrors).toEqual([{
      occurrence,
      message: "円弧の半径は0より大きい値で指定してください。"
    }]);
    expect(result.errors).toEqual([]);
    expect(result.geometryValueErrors?.every((error) => !("elementId" in error))).toBe(true);
  });

  it("preserves module occurrence identity for an invalid pure arc and projects its runtime diagnostic", () => {
    const { compiled, result } = evaluate([
      "nui 1",
      "module M() {",
      "  const Invalid: path = arc(center: (0, 0), radius: -1, start: 0, end: 90, direction: @counterclockwise)",
      "}",
      "instance One = M()"
    ].join("\n"));

    const entry = compiled.geometryValueProgram!.find((candidate) => candidate.construction.kind === "arc");
    expect(entry).toBeDefined();
    const error = result.geometryValueErrors?.find((candidate) => candidate.occurrence.instancePath.length > 0);
    expect(error).toEqual({
      occurrence: expect.objectContaining({
        sourceStatementId: entry!.occurrence.sourceStatementId,
        instancePath: expect.arrayContaining([expect.stringMatching(/^geometry-value-runtime:/)])
      }),
      message: "円弧の半径は0より大きい値で指定してください。"
    });
    expect(error?.occurrence.instancePath).toHaveLength(1);
    expect(result.computedGeometryValues).toEqual(new Map());
    expect(result.errors).toEqual([]);

    const diagnostics = runtimeGeometryDiagnostics({
      geometryValueErrors: result.geometryValueErrors,
      compiledDocument: compiled
    });
    const statementIndex = compiled.statementMap.statementIndexByStatementId!.get(entry!.occurrence.sourceStatementId)!;
    const statement = compiled.statements[statementIndex]!;
    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({
      severity: "error",
      message: "円弧の半径は0より大きい値で指定してください。",
      origin: "runtime",
      navigationTarget: { kind: "sourceSpan", physicalSpan: statement.namePhysicalSpan }
    });
    expect(diagnostics[0]).not.toHaveProperty("elementId");
    expect(diagnostics[0]).not.toHaveProperty("bindingId");
  });

  it("passes a constructed line directly to a strict read-only line consumer", () => {
    const { compiled, result } = evaluate([
      "nui 1",
      "const A: point = coordinate(x: 0, y: 0)",
      "const B: point = coordinate(x: 10, y: 0)",
      "const C: point = coordinate(x: 5, y: -5)",
      "const D: point = coordinate(x: 5, y: 5)",
      "const L: line = segment(start: A, end: B)",
      "const R: line = segment(start: C, end: D)",
      "point I = intersection(line1: L, line2: R, index: 0, extensions: false)"
    ].join("\n"));

    expect(compiled.diagnostics).toEqual([]);
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.get("geometry-value-runtime:7")).toMatchObject({ kind: "point", x: 5, y: 0 });
    expect([...result.computedGeometryValues!.values()].every(({ value }) => !("elementId" in value))).toBe(true);
  });

  it("passes a constructed path and its alias to broad line consumers", () => {
    const { compiled, result } = evaluate([
      "nui 1",
      "const A: point = coordinate(x: 0, y: 0)",
      "const B: point = coordinate(x: 10, y: 0)",
      "const L: path = segment(start: A, end: B)",
      "const Alias: path = L",
      "line Offset = offset(sources: [Alias], distance: 1, side: @right, closed: false, suppressTrimWarnings: false)"
    ].join("\n"));

    expect(compiled.diagnostics).toEqual([]);
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.get("geometry-value-runtime:5")).toMatchObject({ kind: "offsetLine" });
    expect([...result.computedGeometryValues!.values()].every(({ value }) => !("elementId" in value))).toBe(true);
    expect([...result.evaluatedElementIds ?? []]).not.toContain("geometry-value-runtime:3");
  });

  it("joins an immutable path value from its canonical pathIds target", () => {
    const { compiled, result } = evaluate([
      "nui 1",
      "line L = segment(start: (100, 0), end: (110, 0))",
      "move L (from: (100, 0), to: (100, 50))",
      "const BasePath: path = segment(start: (0, 20), end: (10, 20))",
      "line Joined = join(paths: [BasePath], closed: false)"
    ].join("\n"));

    expect(compiled.diagnostics).toEqual([]);
    expect(result.errors).toEqual([]);
    const owner = compiled.document!.elements.find((element) => element.name === "L")!;
    const joined = compiled.document!.elements.find((element) => element.name === "Joined")!;
    const targets = compiled.geometryInputTargetsByElementId?.get(joined.id)?.get("pathIds");
    expect(Array.isArray(targets)).toBe(true);
    if (!Array.isArray(targets)) throw new Error("expected canonical ordered path targets");
    expect(targets).toHaveLength(1);
    const target = targets[0]!;
    expect(target).toMatchObject({ kind: "geometryValue", geometryType: "path" });
    if (target.kind !== "geometryValue") throw new Error("expected immutable geometry-value path target");
    expect(result.computedGeometryValues?.get(geometryValueOccurrenceKey(target.occurrence))?.value)
      .toMatchObject({ kind: "line", start: { x: 0, y: 20 }, end: { x: 10, y: 20 } });
    expect(result.computedGeometry.get(owner.id)).toMatchObject({ start: { y: 50 }, end: { y: 50 } });
    expect(result.computedGeometry.get(joined.id)).toMatchObject({
      kind: "joinedPath", start: { x: 0, y: 20 }, end: { x: 10, y: 20 }
    });
  });

  it("passes constructed segments through tangentOffset, onLine, transformCopy, and mirrorCopy", () => {
    const { compiled, result } = evaluate([
      "nui 1",
      "const A: point = coordinate(x: 0, y: 0)",
      "const B: point = coordinate(x: 10, y: 0)",
      "const L: line = segment(start: A, end: B)",
      "const Alias: line = L",
      "point Tangent = tangentOffset(line: Alias, base: A, angle: 0, distance: 2)",
      "point Division = onLine(from: L#end, ratio: 0.25)",
      "transformCopy Copies_Transform(startPoint: A, endPoint: B, scale: 1, angleDeg: 0, mirrorX: false, parts: [Transform: L])",
      "line Mirror = mirrorCopy(axis1: A, axis2: B, baseLines: [L])",
    ].join("\n"));

    expect(compiled.diagnostics).toEqual([]);
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.get("geometry-value-runtime:5")).toMatchObject({ kind: "point", x: 2, y: 0 });
    expect(result.computedGeometry.get("geometry-value-runtime:6")).toMatchObject({ kind: "point", x: 7.5, y: 0 });
    const id = (name: string) => compiled.document!.elements.find(element => element.name === name)!.id;
    expect(result.computedGeometry.get(id("Transform"))).toMatchObject({ kind: "offsetLine" });
    expect(result.computedGeometry.has(id("Mirror"))).toBe(false);
    expect(result.mirrorCopyPreviews?.get(id("Mirror"))?.groups).toHaveLength(1);
    expect([...result.computedGeometryValues!.values()].every(({ value }) => !("elementId" in value))).toBe(true);
    expect([...result.evaluatedElementIds ?? []]).not.toContain("geometry-value-runtime:3");
  });

  it("selects either authored endpoint of the same immutable line in TS and production Rust", () => {
    const { compiled, result } = evaluate([
      "nui 1",
      "const Owner: line = segment(start: (2, 4), end: (14, 4))",
      "point NearStart = onLine(from: Owner#start, ratio: 0.25)",
      "point NearEnd = onLine(from: Owner#end, ratio: 0.25)"
    ].join("\n"));
    const rust = evaluationPayloadToResult(evaluateWithProvidedRust(compiled.document.elements,
      buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined })));
    const elementId = (name: string) => compiled.document.elements.find(element => element.name === name)!.id;
    for (const evaluation of [result, rust]) {
      expect(evaluation.errors).toEqual([]);
      expect(evaluation.geometryValueErrors ?? []).toEqual([]);
      expect(evaluation.computedGeometry.get(elementId("NearStart"))).toMatchObject({ kind: "point", x: 5, y: 4 });
      expect(evaluation.computedGeometry.get(elementId("NearEnd"))).toMatchObject({ kind: "point", x: 11, y: 4 });
    }
    const invalid = compile([
      "nui 1",
      "const Owner: line = segment(start: (2, 4), end: (14, 4))",
      "point Bad = onLine(from: Owner.end, ratio: 0.25)"
    ].join("\n"));
    expect(invalid.diagnostics.some(diagnostic => diagnostic.severity === "error")).toBe(true);
    expect(invalid.document).toBeNull();
  });

  it("passes a Module-local constructed segment through tangentOffset", () => {
    const { compiled, result } = evaluate([
      "nui 1",
      "module M() {",
      "  const A: point = coordinate(x: 0, y: 0)",
      "  const B: point = coordinate(x: 10, y: 0)",
      "  const L: line = segment(start: A, end: B)",
      "  point T = tangentOffset(line: L, base: A, angle: 0, distance: 1)",
      "  const Out: line = L",
      "  export { Out: Out }",
      "}",
      "instance One = M()",
    ].join("\n"));

    expect(compiled.diagnostics).toEqual([]);
    expect(result.errors).toEqual([]);
    expect([...result.computedGeometry.values()].some((geometry) => geometry.kind === "point" && geometry.x === 1 && geometry.y === 0)).toBe(true);
    expect([...result.computedGeometryValues!.values()].every(({ value }) => !("elementId" in value))).toBe(true);
  });

  it("preserves specialized wrong-kind diagnostics for immutable line inputs", () => {
    const { compiled, result } = evaluate([
      "nui 1",
      "const A: point = coordinate(x: 0, y: 0)",
      "const B: point = coordinate(x: 10, y: 0)",
      "const L: line = segment(start: A, end: B)",
      "const C: point = coordinate(x: 20, y: 0)",
      "const D: point = coordinate(x: 30, y: 0)",
      "const R: line = segment(start: C, end: D)",
      "point Extreme = bezierExtremePoint(source: L, segmentIndex: 0, direction: 0)",
      "line Tangent = commonTangent(first: L, second: R, kind: @external, side: @left)",
    ].join("\n"));

    expect(compiled.diagnostics).toEqual([]);
    expect(result.errors).toEqual(expect.arrayContaining([
      expect.objectContaining({ elementId: "geometry-value-runtime:7", message: expect.stringContaining("ベジェ曲線") }),
      expect.objectContaining({ elementId: "geometry-value-runtime:8", message: expect.stringContaining("円弧") }),
    ]));
    expect(result.errors.some((error) => error.message.includes("存在しません") || error.message.includes("後にある"))).toBe(false);
  });

  it("passes a Module-exported constructed line to a root consumer", () => {
    const { compiled, result } = evaluate([
      "nui 1",
      "module M() {",
      "  const A: point = coordinate(x: 0, y: 0)",
      "  const B: point = coordinate(x: 10, y: 0)",
      "  const Out: line = segment(start: A, end: B)",
      "  export { Out: Out }",
      "}",
      "const C: point = coordinate(x: 5, y: -5)",
      "const D: point = coordinate(x: 5, y: 5)",
      "const R: line = segment(start: C, end: D)",
      "instance One = M()",
      "point I = intersection(line1: One.Out, line2: R, index: 0, extensions: false)"
    ].join("\n"));

    expect(compiled.diagnostics).toEqual([]);
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.get("geometry-value-runtime:11")).toMatchObject({ kind: "point", x: 5, y: 0 });
    expect([...result.computedGeometryValues!.values()].every(({ value }) => !("elementId" in value))).toBe(true);
  });

  it("rejects point targets in transformation target roles", () => {
    for (const [transformation, expectedCount] of [
      ["edge [A#end, B#end] (index: 0)", 1],
      ["extend A#end (to: (3, 0))", 1],
      ["move A (from: (0, 0), to: (1, 0))", 1],
      ["mirrorMove A (axis1: (0, 0), axis2: (0, 1))", 1],
      ["reverse A ()", 1]
    ] as const) {
      const compiled = compile([
        "nui 1",
        "const A: point = coordinate(x: 0, y: 0)",
        "const B: point = coordinate(x: 10, y: 0)",
        "const L: line = segment(start: A, end: B)",
        transformation
      ].join("\n"));
      expect(compiled.diagnostics.filter((diagnostic) => diagnostic.code === "transformation-target-kind-incompatible")).toHaveLength(expectedCount);
      expect(compiled.document).toBeNull();
    }
  });

  it("preserves registry defaults and rejects drawable metadata exactly once", () => {
    const omitted = evaluate(["nui 1", "const P: point = coordinate(x: 12)"].join("\n"));
    expect(omitted.result.errors).toEqual([]);
    expect([...omitted.result.computedGeometryValues!.values()][0]?.value).toEqual({ kind: "point", x: 12, y: 0 });

    const unknown = compile(["nui 1", "const P: point = coordinate(unknown: 1)"].join("\n"));
    expect(unknown.diagnostics.filter((diagnostic) => diagnostic.code === "unknown-construction-argument")).toHaveLength(1);
    expect(unknown.diagnostics.filter((diagnostic) => diagnostic.code === "geometry-value-drawable-metadata")).toHaveLength(0);

    const metadata = compile(["nui 1", "const P: point = coordinate(x: 1, id: p1, enabled: false, visible: false, parent: G, branch: then)"].join("\n"));
    expect(metadata.diagnostics.filter((diagnostic) => diagnostic.code === "geometry-value-drawable-metadata")).toHaveLength(5);
  });

  it("resolves forward geometry references through the declarative graph", () => {
    const compiled = compile([
      "nui 1",
      "line Later = segment(start: P, end: (1, 0))",
      "const P: point = coordinate(x: 0, y: 0)"
    ].join("\n"));
    expect(compiled.diagnostics.some((diagnostic) => diagnostic.message.includes("この位置より後"))).toBe(false);
    expect(compiled.document?.elements.map((element) => element.name)).toEqual(["Later"]);
  });

  it("materializes direct Module construction values per instance without drawable identity", () => {
    const { compiled, result } = evaluate([
      "nui 1",
      "module M(source: point, x: number) {",
      "  const Local: point = coordinate(x: x, y: source#y)",
      "  const Edge: line = segment(start: Local, end: source)",
      "  const Out: point = Local",
      "  const OutEdge: line = Edge",
      "  export { Out: Out, OutEdge: OutEdge }",
      "}",
      "point Base = coordinate(x: 0, y: 5)",
      "instance One = M(source: Base, x: 10)",
      "instance Two = M(source: Base, x: 20)",
      "line Use = segment(start: One.Out, end: Two.Out)"
    ].join("\n"));

    expect(compiled.diagnostics).toEqual([]);
    expect(compiled.document?.elements.map((element) => element.name)).toEqual(["Base", "One", "Two", "Use"]);
    expect(result.errors).toEqual([]);
    const occurrences = [...(result.computedGeometryValues?.values() ?? [])]
      .filter((entry) => entry.occurrence.instancePath.length > 0);
    expect(occurrences.length).toBeGreaterThanOrEqual(4);
    expect(new Set(occurrences.map((entry) => entry.occurrence.instancePath.join("/"))).size).toBeGreaterThan(1);
    expect(occurrences.every((entry) => !("elementId" in entry.value))).toBe(true);
    expect(result.computedGeometry.get("geometry-value-runtime:11")).toMatchObject({ kind: "line", start: { x: 10, y: 5 }, end: { x: 20, y: 5 } });
  });

  it("evaluates pure between and onLine points without drawable identity", () => {
    const { compiled, result } = evaluate([
      "nui 1",
      "const A: point = coordinate(x: 0, y: 0)",
      "const B: point = coordinate(x: 100, y: 0)",
      "const M: point = between(start: A, end: B, ratio: 0.5)",
      "const D: point = between(start: A, end: B, distance: 25)",
      "const L: line = segment(start: A, end: B)",
      "const P: point = onLine(from: L#start, ratio: 0.5)",
      "const Q: point = onLine(from: L#end, distance: 25)",
      "line Use = segment(start: M, end: Q)"
    ].join("\n"));

    expect(compiled.diagnostics).toEqual([]);
    expect(compiled.document?.elements.map((element) => element.name)).toEqual(["Use"]);
    expect(result.errors).toEqual([]);
    expect(result.geometryValueErrors).toEqual([]);
    expect([...result.computedGeometryValues!.values()].map((entry) => entry.value)).toEqual([
      { kind: "point", x: 0, y: 0 },
      { kind: "point", x: 100, y: 0 },
      { kind: "point", x: 50, y: 0 },
      { kind: "point", x: 25, y: 0 },
      expect.objectContaining({ kind: "line", start: { x: 0, y: 0 }, end: { x: 100, y: 0 } }),
      { kind: "point", x: 50, y: 0 },
      { kind: "point", x: 75, y: 0 }
    ]);
    expect([...result.computedGeometryValues!.values()].every(({ value }) => !("elementId" in value) && !("name" in value))).toBe(true);
    expect(result.computedGeometry.get("geometry-value-runtime:8")).toMatchObject({
      kind: "line",
      start: { x: 50, y: 0 },
      end: { x: 75, y: 0 }
    });
  });

  it("supports pure division values in Module locals and exports", () => {
    const { compiled, result } = evaluate([
      "nui 1",
      "module M(source: path) {",
      "  const Local: point = onLine(from: source#start, ratio: 0.25)",
      "  const Output: point = between(start: source#start, end: source#end, distance: 5)",
      "  export { Local: Local, Output: Output }",
      "}",
      "line Base = segment(start: (0, 0), end: (100, 0))",
      "instance One = M(source: Base)",
      "line Use = segment(start: One.Local, end: One.Output)"
    ].join("\n"));

    expect(compiled.diagnostics).toEqual([]);
    expect(result.errors).toEqual([]);
    expect(result.geometryValueErrors).toEqual([]);
    expect(result.computedGeometry.get("geometry-value-runtime:8")).toMatchObject({
      kind: "line",
      start: { x: 25, y: 0 },
      end: { x: 5, y: 0 }
    });
    expect([...result.computedGeometryValues!.values()]
      .filter((entry) => entry.occurrence.instancePath.length === 1)
      .map((entry) => entry.value)).toEqual([
        { kind: "point", x: 25, y: 0 },
        { kind: "point", x: 5, y: 0 }
    ]);
  });

  it("evaluates pure intersection points from drawable and path inputs with defaults", () => {
    const { compiled, result } = evaluate([
      "nui 1",
      "line Horizontal = segment(start: (0, 0), end: (100, 0))",
      "line Vertical = segment(start: (50, -50), end: (50, 50))",
      "const Default: point = intersection(line1: Horizontal, line2: Vertical)",
      "const Explicit: point = intersection(line1: Horizontal, line2: Vertical, index: 0, extensions: false)",
      "const Path: path = polyline(points: [(0, 0), (100, 0)], closed: false)",
      "const FromPath: point = intersection(line1: Path, line2: Vertical)",
      "line Far = segment(start: (150, -50), end: (150, 50))",
      "const NoIntersection: point = intersection(line1: Horizontal, line2: Far)",
      "const Extended: point = intersection(line1: Horizontal, line2: Far, extensions: true)",
      "line Use = segment(start: Default, end: FromPath)"
    ].join("\n"));

    expect(compiled.diagnostics).toEqual([]);
    expect(compiled.document?.elements.map((element) => element.name)).toEqual(["Horizontal", "Vertical", "Far", "Use"]);
    expect(result.errors).toEqual([]);
    expect(result.geometryValueErrors).toEqual([{
      occurrence: { sourceStatementId: "geometry-value-runtime:8", instancePath: [] },
      message: "intersection geometry value could not find an intersection between the referenced geometry inputs. Check line1, line2, or extensions."
    }]);
    const valueFor = (sourceStatementId: string) => [...result.computedGeometryValues!.values()]
      .find((entry) => entry.occurrence.sourceStatementId === sourceStatementId)?.value;
    expect(valueFor("geometry-value-runtime:3")).toEqual({ kind: "point", x: 50, y: 0 });
    expect(valueFor("geometry-value-runtime:4")).toEqual({ kind: "point", x: 50, y: 0 });
    expect(valueFor("geometry-value-runtime:5")).toMatchObject({ kind: "polyline", closed: false });
    expect(valueFor("geometry-value-runtime:6")).toEqual({ kind: "point", x: 50, y: 0 });
    expect(valueFor("geometry-value-runtime:9")).toEqual({ kind: "point", x: 150, y: 0 });
    expect([...result.computedGeometryValues!.values()].every(({ value }) => !("elementId" in value) && !("name" in value))).toBe(true);
    expect(result.computedGeometry.get("geometry-value-runtime:10")).toMatchObject({
      kind: "line",
      start: { x: 50, y: 0 },
      end: { x: 50, y: 0 }
    });
  });

  it("selects deterministic nonzero pure intersection indexes and feeds the selected points to a consumer", () => {
    const { compiled, result } = evaluate([
      "nui 1",
      "line Horizontal = segment(start: (-20, 0), end: (20, 0))",
      "const Circle: path = arc(center: (0, 0), radius: 10, start: 0, end: 360, direction: @counterclockwise)",
      "const First: point = intersection(line1: Horizontal, line2: Circle, index: 0, extensions: false)",
      "const Second: point = intersection(line1: Horizontal, line2: Circle, index: 1, extensions: false)",
      "line Use = segment(start: First, end: Second)"
    ].join("\n"));

    expect(compiled.diagnostics).toEqual([]);
    expect(result.errors).toEqual([]);
    expect(result.geometryValueErrors).toEqual([]);
    const valueFor = (sourceStatementId: string) => [...result.computedGeometryValues!.values()]
      .find((entry) => entry.occurrence.sourceStatementId === sourceStatementId)?.value;
    expect(valueFor("geometry-value-runtime:3")).toEqual({ kind: "point", x: -10, y: 0 });
    expect(valueFor("geometry-value-runtime:4")).toEqual({ kind: "point", x: 10, y: 0 });
    expect(result.computedGeometry.get("geometry-value-runtime:5")).toMatchObject({
      kind: "line",
      start: { x: -10, y: 0 },
      end: { x: 10, y: 0 },
      length: 20
    });
    expect([...result.computedGeometryValues!.values()].every(({ value }) => !("elementId" in value) && !("name" in value))).toBe(true);
  });

  it("rejects distinct source-level aliases that resolve to the same intersection source", () => {
    const { compiled, result } = evaluate([
      "nui 1",
      "line Source = segment(start: (0, 0), end: (100, 0))",
      "const First: path = Source",
      "const Second: line = Source",
      "const Same: point = intersection(line1: First, line2: Second)"
    ].join("\n"));

    expect(compiled.diagnostics).toEqual([]);
    expect(result.errors).toEqual([]);
    const aliasValues = [...(result.computedGeometryValues?.values() ?? [])];
    expect(aliasValues.map((entry) => entry.occurrence.sourceStatementId)).toEqual([
      "geometry-value-runtime:2",
      "geometry-value-runtime:3"
    ]);
    expect(aliasValues.map((entry) => entry.value)).toEqual([
      expect.objectContaining({ kind: "line", start: { x: 0, y: 0 }, end: { x: 100, y: 0 } }),
      expect.objectContaining({ kind: "line", start: { x: 0, y: 0 }, end: { x: 100, y: 0 } })
    ]);
    expect(aliasValues.every(({ value }) => !("elementId" in value) && !("name" in value))).toBe(true);
    expect(result.geometryValueErrors).toEqual([{
      occurrence: { sourceStatementId: "geometry-value-runtime:4", instancePath: [] },
      message: "intersection geometry value cannot intersect the same source geometry twice."
    }]);
    expect(result.geometryValueErrors?.every((error) => !("elementId" in error))).toBe(true);
  });

  it("reports an intersection with an unavailable invalid path through occurrence-owned geometryValueErrors", () => {
    const { compiled, result } = evaluate([
      "nui 1",
      "line Vertical = segment(start: (5, -10), end: (5, 10))",
      "const Invalid: path = polyline(points: [(0, 0), (10 / 0, 0)], closed: false)",
      "const Failed: point = intersection(line1: Invalid, line2: Vertical)"
    ].join("\n"));

    const invalid = compiled.geometryValueProgram?.find((entry) => entry.sourceStatementId === "geometry-value-runtime:2");
    const failed = compiled.geometryValueProgram?.find((entry) => entry.sourceStatementId === "geometry-value-runtime:3");
    expect(invalid).toBeDefined();
    expect(failed).toBeDefined();
    expect(result.computedGeometryValues).toEqual(new Map());
    expect(result.geometryValueErrors).toEqual([
      {
        occurrence: invalid!.occurrence,
        message: "Polyline geometry value construction inputs are unavailable or invalid."
      },
      {
        occurrence: failed!.occurrence,
        message: "intersection geometry value inputs are unavailable or invalid."
      }
    ]);
    expect(result.errors).toEqual([]);
    expect(compiled.document?.elements.map((element) => element.name)).toEqual(["Vertical"]);
    expect(result.geometryValueErrors?.every((error) => !("elementId" in error))).toBe(true);
  });

  it("reports pure intersection source, index, and cardinality failures by occurrence", () => {
    const { compiled, result } = evaluate([
      "nui 1",
      "line Horizontal = segment(start: (0, 0), end: (100, 0))",
      "line Vertical = segment(start: (50, -50), end: (50, 50))",
      "const Same: point = intersection(line1: Horizontal, line2: Horizontal)",
      "const Negative: point = intersection(line1: Horizontal, line2: Vertical, index: -1)",
      "const Fractional: point = intersection(line1: Horizontal, line2: Vertical, index: 0.5)",
      "const OutOfRange: point = intersection(line1: Horizontal, line2: Vertical, index: 1)"
    ].join("\n"));

    expect(compiled.diagnostics).toEqual([]);
    expect(result.errors).toEqual([]);
    expect(result.computedGeometryValues).toEqual(expect.any(Map));
    expect(result.geometryValueErrors).toEqual([
      {
        occurrence: { sourceStatementId: "geometry-value-runtime:3", instancePath: [] },
        message: "intersection geometry value cannot intersect the same source geometry twice."
      },
      {
        occurrence: { sourceStatementId: "geometry-value-runtime:4", instancePath: [] },
        message: "intersection geometry value index must be a finite non-negative integer."
      },
      {
        occurrence: { sourceStatementId: "geometry-value-runtime:5", instancePath: [] },
        message: "intersection geometry value index must be a finite non-negative integer."
      },
      {
        occurrence: { sourceStatementId: "geometry-value-runtime:6", instancePath: [] },
        message: "intersection geometry value index 1 is unavailable. There are 1 intersections."
      }
    ]);
  });

  it("supports pure intersection points in Module locals and qualified exports", () => {
    const { compiled, result } = evaluate([
      "nui 1",
      "module M(first: path, second: path) {",
      "  const Local: point = intersection(line1: first, line2: second)",
      "  const Output: point = intersection(line1: first, line2: second, index: 0, extensions: false)",
      "  export { Output: Output }",
      "}",
      "line Horizontal = segment(start: (0, 0), end: (100, 0))",
      "line Vertical = segment(start: (50, -50), end: (50, 50))",
      "instance One = M(first: Horizontal, second: Vertical)",
      "const Root: point = One.Output",
      "line Use = segment(start: One.Output, end: Root)"
    ].join("\n"));

    expect(compiled.diagnostics).toEqual([]);
    expect(result.errors).toEqual([]);
    expect(result.geometryValueErrors).toEqual([]);
    const values = [...result.computedGeometryValues!.values()];
    expect(values.filter((entry) => entry.occurrence.instancePath.length === 1).map((entry) => entry.value)).toEqual([
      { kind: "point", x: 50, y: 0 },
      { kind: "point", x: 50, y: 0 }
    ]);
    expect(values.filter((entry) => entry.occurrence.instancePath.length === 0).map((entry) => entry.value)).toEqual([
      { kind: "point", x: 50, y: 0 }
    ]);
    expect(values.every(({ value }) => !("elementId" in value) && !("name" in value))).toBe(true);
    expect(result.computedGeometry.get("geometry-value-runtime:10")).toMatchObject({
      kind: "line",
      start: { x: 50, y: 0 },
      end: { x: 50, y: 0 }
    });
  });

  it("reports pure distance and onLine degenerate failures by occurrence", () => {
    const { compiled, result } = evaluate([
      "nui 1",
      "const A: point = coordinate(x: 0, y: 0)",
      "const B: point = coordinate(x: 0, y: 0)",
      "const Distance: point = between(start: A, end: B, distance: 1)",
      "const L: line = segment(start: A, end: B)",
      "const OnLine: point = onLine(from: L#start, distance: 1)"
    ].join("\n"));

    expect(compiled.diagnostics).toEqual([]);
    expect(result.errors).toEqual([]);
    expect(result.computedGeometryValues).toEqual(expect.any(Map));
    expect([...result.computedGeometryValues!.values()].map((entry) => entry.occurrence.sourceStatementId)).toEqual([
      "geometry-value-runtime:1",
      "geometry-value-runtime:2",
      "geometry-value-runtime:4"
    ]);
    expect(result.geometryValueErrors).toEqual([
      {
        occurrence: { sourceStatementId: "geometry-value-runtime:3", instancePath: [] },
        message: "between construction cannot determine a distance direction because its endpoints coincide."
      },
      {
        occurrence: { sourceStatementId: "geometry-value-runtime:5", instancePath: [] },
        message: "onLine construction cannot determine a point from the referenced line. Specify a usable line-like geometry."
      }
    ]);
  });

  it("keeps a selected failing mapped point's construction error on its compiler-authored occurrence", () => {
    const { compiled, result } = evaluate([
      "nui 1",
      "line Horizontal = segment(start: (0, 0), end: (10, 0))",
      "line Vertical = segment(start: (5, -5), end: (5, 5))",
      "const points: point[] = [(0, 0), (3, 4)]",
      "const mapped: point[] = for item in points {",
      "  if (item#x == 0) {",
      "    intersection(line1: Horizontal, line2: Vertical, index: 1 / 0)",
      "  } else {",
      "    coordinate(x: item#x, y: item#y)",
      "  }",
      "}",
      "line Use = segment(start: mapped[0], end: (20, 20))"
    ].join("\n"));
    const failed = compiled.geometryValueProgram?.find((entry) => entry.occurrence.mappedMemberIndex === 0);
    const use = compiled.document?.elements.find((element) => element.name === "Use");

    expect(failed).toBeDefined();
    expect(result.geometryValueErrors).toEqual([{
      occurrence: failed!.occurrence,
      message: "intersection geometry value index must be a finite non-negative integer."
    }]);
    expect(result.computedGeometryValues?.has(geometryValueOccurrenceKey(failed!.occurrence))).toBe(false);
    expect(use && result.computedGeometry.has(use.id)).toBe(false);
    expect(result.errors.map((error) => error.message).join("\n"))
      .not.toContain("evaluation-collection-index-invalid");
  });

  it("preserves ratio semantics for coincident pure between endpoints", () => {
    const { result } = evaluate([
      "nui 1",
      "const A: point = coordinate(x: 2, y: 3)",
      "const B: point = coordinate(x: 2, y: 3)",
      "const Ratio: point = between(start: A, end: B, ratio: 0.5)"
    ].join("\n"));

    expect(result.errors).toEqual([]);
    expect(result.geometryValueErrors).toEqual([]);
    expect([...result.computedGeometryValues!.values()].at(-1)?.value).toEqual({ kind: "point", x: 2, y: 3 });
  });
});

describe("#2830 immutable from values", () => {
  const stageSource = (x: number) => [
    `line Edge = segment(start: (${x}, 0), end: (20, 0))`,
    "const Early: point = from(",
    "  source: Edge#start,",
    ")",
    "const EarlyPath: path = from(source: Edge)",
    "move Edge(from: (0, 0), to: (3, 4))",
    "const MiddlePath: path = from(source: Edge)",
    "const Middle: point = from(source: MiddlePath#start)",
    "reverse Edge()",
    "const Late: point = from(source: Edge#start)",
    "const LatePath: path = from(source: Edge)",
    "line L1 = segment(start: Early, end: Late)",
    "line L2 = segment(start: Middle, end: Late)",
    "path Prior = from(source: EarlyPath)",
    "path Mid = from(source: MiddlePath)",
    "path End = from(source: LatePath)"
  ].join("\n");

  it.each(["root", "static Group", "local Module Group", "Module Group in Example"] as const)(
    "reads exactly the referenced stage while keeping constants non-drawable in %s",
    (scope) => {
      const instances = "instance A = Part()\ninstance B = Part()";
      const wrap = (body: string) => scope === "root" ? body : scope === "static Group" ? `namespace G {\n${body}\n}` :
        `module Part() {\n  namespace G {\n${body}\n  }\n}\n${scope === "Module Group in Example" ? `example {\n${instances}\n}` : instances}`;
      for (const x of [10, 11]) {
        const source = `nui 1\n${wrap(stageSource(x))}`;
        const { compiled, result } = evaluate(source);
        if (x === 10) {
          const use = source.indexOf("source: Edge#start") + "source: ".length;
          const name = source.indexOf("line Edge") + "line ".length;
          expect(queryDslDefinition({
            source: { normalizedSource: source, sourceRevision: 0 },
            position: use + 1, semantic: { compiled, sourceRevision: 0 }
          })).toEqual({ referenceRange: { from: use, to: use + 4 }, declarationRange: { from: name, to: name + 4 } });
        }
        const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined });
        const rust = evaluationPayloadToResult(evaluateWithProvidedRust(compiled.document.elements, options));
        const count = scope === "root" || scope === "static Group" ? 1 : 2;

        expect(compiled.geometryValueProgram).toHaveLength(6 * count);
        expect(compiled.geometryValueProgram?.every(entry => entry.construction.kind === "reference")).toBe(true);
        expect(compiled.document.elements.filter(element => ["Early", "EarlyPath", "Middle", "MiddlePath", "Late", "LatePath"].includes(element.name))).toEqual([]);
        for (const evaluated of [result, rust]) {
          expect(evaluated.errors).toEqual([]);
          expect(evaluated.geometryValueErrors ?? []).toEqual([]);
          const edges = [...evaluated.computedGeometry.values()];
          for (const [name, start, end] of [
            ["L1", { x, y: 0 }, { x: 23, y: 4 }],
            ["L2", { x: x + 3, y: 4 }, { x: 23, y: 4 }],
            ["Prior", { x, y: 0 }, { x: 20, y: 0 }],
            ["Mid", { x: x + 3, y: 4 }, { x: 23, y: 4 }],
            ["End", { x: 23, y: 4 }, { x: x + 3, y: 4 }]
          ] as const) {
            const matches = edges.filter(edge => edge.name === name);
            expect(matches).toHaveLength(count);
            for (const match of matches) expect(match).toMatchObject({ start, end });
          }
        }
      }
    }
  );

  it.each([
    ["missing", "const V: point = from()", "missing-construction-argument"],
    ["duplicate", "const V: point = from(source: Edge#start, source: Edge#end)", "construction-argument-duplicate"],
    ["metadata", "const V: point = from(source: Edge#start, visible: false)", "unknown-construction-argument"],
    ["unknown source", "const V: path = from(source: Missing)", undefined],
    ["wrong point", "const V: point = from(source: Edge)", "module-geometry-type-mismatch"],
    ["wrong path", "const V: path = from(source: Edge#start)", undefined],
    ["coordinate instead of a reference", "const V: point = from(source: (0, 0))", undefined],
    ["cycle", "const V: path = from(source: W)\nconst W: path = from(source: V)", undefined],
    ["line", "const V: line = from(source: Edge)", "geometry-value-unsupported-construction"],
    ["optional", "const V: path? = from(source: Edge)", "geometry-value-unsupported-construction"],
    ["collection", "const V: path[] = from(source: Edge)", undefined],
    ["value branch", "const V: path = if (true) { from(source: Edge) } else { Edge }", "geometry-value-unsupported-construction"],
    ["trailing expression", "const V: path = from(source: Edge) + 1", "trailing-token-after-call"],
    ["mutation target", "const V: path = from(source: Edge)\nreverse V()", undefined]
  ] as const)("rejects %s without admitting a drawable V", (_label, statement, code) => {
    const compiled = compile(`nui 1\nline Edge = segment(start: (0, 0), end: (10, 0))\n${statement}`);
    const errors = compiled.diagnostics.filter(diagnostic => diagnostic.severity === "error");
    expect(errors.length).toBeGreaterThan(0);
    if (code) expect(errors.map(diagnostic => diagnostic.code)).toContain(code);
    expect(compiled.document).toBeNull();
  });

  it.each([
    ["root", "const Prior: path = from(source: Edge)", "path", "module-geometry-type-mismatch"],
    ["Module", "const Prior: path = from(source: Edge)", "path", "module-geometry-type-mismatch"],
    ["root", "const Prior: path? = none", "point", "module-optional-value-required"],
    ["Module", "const Prior: path? = none", "point", "module-optional-value-required"]
  ] as const)("rejects an incompatible or absent value endpoint in %s (%s)", (scope, prior, expected, code) => {
    const body = [
      "line Edge = segment(start: (0, 0), end: (10, 0))",
      prior,
      `const Invalid: ${expected} = from(source: Prior#start)`
    ].join("\n");
    const source = scope === "root" ? body : `module Part() {\n  namespace G {\n${body}\n  }\n}\nexample {\n instance A = Part()\n}`;
    const compiled = compile(`nui 1\n${source}`);
    expect(compiled.diagnostics.filter(diagnostic => diagnostic.severity === "error").map(diagnostic => diagnostic.code)).toContain(code);
    expect(compiled.document).toBeNull();
  });

  it.each([
    ["optional field", "record Shape(outline: path?)", "const Rec: Shape = Shape(outline: none)", "Rec.outline"],
    ["optional receiver", "record Shape(outline: path)", "const Rec: Shape? = none", "Rec.outline"],
    ["optional indexed receiver", "", "const Paths: path[]? = none", "Paths[0]"],
    ["optional indexed member", "", "const Paths: path?[] = [none]", "Paths[0]"]
  ] as const)("rejects %s before evaluating an immutable source", (_label, declaration, receiver, reference) => {
    const source = [
      "nui 1",
      declaration,
      receiver,
      `const Invalid: path = from(source: ${reference})`,
      "path Target = from(source: Invalid)"
    ].join("\n");
    const compiled = compile(source);
    expect(compiled.diagnostics.filter(diagnostic => diagnostic.severity === "error").map(diagnostic => diagnostic.code))
      .toContain("module-optional-value-required");
    expect(compiled.document).toBeNull();
  });

  it.each([
    ["required Record field", "record Shape(outline: path)", "const Rec: Shape = Shape(outline: Edge)", "Rec.outline"],
    ["required indexed path", "", "const Paths: path[] = [Edge]", "Paths[0]"]
  ] as const)("reads a %s without materializing the alias", (_label, declaration, receiver, reference) => {
    const source = [
      "nui 1",
      "line Edge = segment(start: (1, 2), end: (8, 5))",
      declaration,
      receiver,
      `const Guide: path = from(source: ${reference})`,
      "path Target = from(source: Guide)"
    ].join("\n");
    const { compiled, result } = evaluate(source);
    const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined });
    const rust = evaluationPayloadToResult(evaluateWithProvidedRust(compiled.document.elements, options));
    expect(compiled.document.elements.some(element => element.name === "Guide")).toBe(false);
    for (const evaluated of [result, rust]) {
      expect(evaluated.errors).toEqual([]);
      expect(evaluated.geometryValueErrors ?? []).toEqual([]);
      expect([...evaluated.computedGeometry.values()].find(geometry => geometry.name === "Target"))
        .toMatchObject({ kind: "line", start: { x: 1, y: 2 }, end: { x: 8, y: 5 } });
    }
  });
});
