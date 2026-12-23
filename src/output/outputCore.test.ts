import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { execFileSync, spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { compileFreshCanonicalText } from "@nuinuicad/nui-language/document";
import { evaluateElementsReference } from "../geometry/evaluationEngine";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";
import { RustEvaluationProcess } from "../node/rustEvaluationProcess";
import { useCadUiStore } from "../state/cadUiStore";
import { parsePdf } from "../../test/pdfArtifactInspector";
import {
  OUTPUT_PALETTE,
  OUTPUT_TEXT_ASCENT,
  OUTPUT_TEXT_DESCENT,
  OUTPUT_TEXT_LINE_HEIGHT,
  PX_TO_MM,
  buildOutputPlan,
  deterministicTextLayout,
  evaluateOutputPlan,
  outputDrawableBounds,
  OutputPlanError,
  type OutputDrawable
} from "./outputCore";

const sourceFor = (lines: string[]) => {
  const compiled = compileFreshCanonicalText(lines.join("\n"));
  if (compiled.status === "fatal") throw new Error(JSON.stringify(compiled.diagnostics));
  return compiled.doc;
};

const simpleSource = (extra: string[] = [], lineStyle = "") => sourceFor([
  "nui 1",
  ...extra,
  "namespace G {",
  "  point A = coordinate(x: 0, y: 0)",
  "  point B = coordinate(x: 10, y: 0)",
  `  line AB${lineStyle ? `[${lineStyle}]` : ""} = segment(start: A, end: B)`,
  "  text Label = label(text: \"AB\", anchor: A, size: 10)",
  "}",
  "group GSet = G::*",
  "layout L {",
  "  place GSet(at: (0, 0))",
  "}",
  "print P(layout: L, layers: [default], paper: a4, overlap: 10)",
  "svg S(layout: L, layers: [default], margin: 5)"
]);

const output = (doc: ReturnType<typeof simpleSource>, name: "P" | "S") => {
  const candidate = name === "P" ? doc.document.printOutputs[0] : doc.document.svgOutputs[0];
  if (!candidate) throw new Error(`missing ${name}`);
  return candidate;
};

const evaluationFor = (doc: ReturnType<typeof simpleSource>) =>
  evaluateElementsReference(doc.document.elements, buildEvaluationOptions({
    compiledDocument: doc,
    evaluationLimitIndex: doc.document.evaluationLimitIndex
  }));

const printPlanForLine = (
  start: { x: number; y: number },
  end: { x: number; y: number },
  overlap = 10,
  paper: "a4" | "a3" = "a4",
  orientation: "portrait" | "landscape" = "portrait",
  strokeWidthPx = 1
) => {
  const doc = sourceFor([
    "nui 1",
    "style TestStroke {",
    `  width: ${strokeWidthPx}px,`,
    "}",
    "namespace G {",
    `  line Test [TestStroke] = segment(start: (${start.x}, ${start.y}), end: (${end.x}, ${end.y}))`,
    "}",
    "group GSet = G::*",
    "layout L {",
    "  place GSet(at: (0, 0))",
    "}",
    `print P(layout: L, layers: [default], paper: ${paper}, orientation: ${orientation}, overlap: ${overlap})`
  ]);
  return buildOutputPlan({
    compiledDocument: doc,
    output: doc.document.printOutputs[0]!,
    evaluation: evaluationFor(doc)
  });
};

const mirrorPaths = (drawables: readonly OutputDrawable[]) => drawables.filter(
  (drawable): drawable is Extract<OutputDrawable, { kind: "joinedPath" }> => drawable.kind === "joinedPath"
);

describe("SAY-64 output core", () => {
  it("uses inherited Group membership for SVG and print layer selectors", () => {
    const doc = sourceFor([
      "nui 1",
      "layer finished",
      "layer outline",
      "namespace Pattern {",
      "  line Inherited = segment(start: (0, 0), end: (10, 0))",
      "  line Explicit in outline = segment(start: (0, 10), end: (10, 10))",
      "  line ExplicitDefault in default = segment(start: (0, 20), end: (10, 20))",
      "}",
      "group PatternSet = Pattern::*",
      "group Finishing = [Pattern::Inherited]",
      "apply Finishing(layer: finished)",
      "layout L {",
      "  place PatternSet(at: (0, 0))",
      "}",
      "svg Finished(layout: L, layers: [finished], margin: 0)",
      "svg Outline(layout: L, layers: [outline], margin: 0)",
      "print FinishedAndDefault(layout: L, layers: [finished, default], paper: a4, overlap: 0)"
    ]);
    const evaluation = evaluationFor(doc);
    const outputNames = (index: number) => buildOutputPlan({
      compiledDocument: doc,
      output: [...doc.document.svgOutputs, ...doc.document.printOutputs][index]!,
      evaluation
    }).drawables.map(drawable => drawable.name);

    expect(outputNames(0)).toEqual(["Inherited"]);
    expect(outputNames(1)).toEqual(["Explicit"]);
    expect(outputNames(2)).toEqual(["Inherited", "ExplicitDefault"]);
  });

  it("selects existing Module instance drawables by their caller Group layer", () => {
    const doc = sourceFor([
      "nui 1",
      "layer finished",
      "module Pattern() {",
      "  line Body = segment(start: (0, 0), end: (10, 0))",
      "}",
      "namespace Caller {",
      "  instance One = Pattern()",
      "}",
      "group CallerSet = Caller::*",
      "apply CallerSet(layer: finished)",
      "layout L {",
      "  place CallerSet(at: (0, 0))",
      "}",
      "svg Finished(layout: L, layers: [finished], margin: 0)",
      "svg Default(layout: L, layers: [default], margin: 0)"
    ]);
    const bodySourceIndex = doc.statements.findIndex(statement => statement.kind === "element" && statement.name === "Body");
    const bodySourceId = doc.statementMap.statementIdByStatementIndex?.get(bodySourceIndex);
    const runtimeBodyId = [...(doc.moduleMaterialization?.originByRuntimeElementId ?? [])]
      .find(([, origin]) => origin.kind === "moduleBody" && origin.sourceStatementId === bodySourceId)?.[0];
    const runtimeBody = doc.document.elements.find(element => element.id === runtimeBodyId);
    expect(runtimeBody).toBeDefined();
    const evaluation = evaluationFor(doc);
    const outputFor = (index: number) => buildOutputPlan({
      compiledDocument: doc,
      output: doc.document.svgOutputs[index]!,
      evaluation
    });
    expect(outputFor(0).drawables.map(drawable => drawable.name)).toEqual([runtimeBody!.name]);
    expect(outputFor(1).drawables).toEqual([]);
  });

  it("selects an instance body by lexical Layer identity when caller and Module names match", () => {
    const doc = sourceFor([
      "nui 1",
      "layer seam",
      "module Pattern() {",
      "  layer seam",
      "  line Body in seam = segment(start: (0, 0), end: (10, 0))",
      "}",
      "namespace Caller {",
      "  instance One in seam = Pattern()",
      "}",
      "group CallerSet = Caller::*",
      "layout L {",
      "  place CallerSet(at: (0, 0))",
      "}",
      "svg CallerLayer(layout: L, layers: [seam], margin: 0)"
    ]);
    const runtimeBody = [...(doc.moduleMaterialization?.originByRuntimeElementId ?? [])]
      .find(([, origin]) => origin.kind === "moduleBody")?.[0];
    expect(runtimeBody).toBeDefined();
    const bodyIndex = doc.statements.findIndex(statement => statement.kind === "element" && statement.name === "Body");
    const instanceIndex = doc.statements.findIndex(statement => statement.kind === "moduleInstance");
    const bodyMembership = doc.sourceLexicalNamespace!.layerMembershipsByStatementIndex.get(bodyIndex)!;
    const instanceMembership = doc.sourceLexicalNamespace!.layerMembershipsByStatementIndex.get(instanceIndex)!;
    expect(bodyMembership.layerName).toBe(instanceMembership.layerName);
    expect(bodyMembership.layerIdentity).not.toBe(instanceMembership.layerIdentity);
    const plan = buildOutputPlan({
      compiledDocument: doc,
      output: doc.document.svgOutputs[0]!,
      evaluation: evaluationFor(doc)
    });
    expect(plan.drawables).toEqual([]);
  });

  it("includes evaluated mirrorCopy previews in SVG and physical print plans", () => {
    const doc = sourceFor([
      "nui 1",
      "namespace G {",
      "  line Base = segment(start: (0, 0), end: (100, 0))",
      "  line Preview = mirrorCopy(axis1: (0, 0), axis2: (0, 100), baseLines: [Base])",
      "}",
      "group GSet = G::*",
      "layout L {",
      "  place GSet(at: (0, 0))",
      "}",
      "print P(layout: L, layers: [default], paper: a4, overlap: 0)",
      "svg S(layout: L, layers: [default], margin: 0)"
    ]);
    const evaluation = evaluationFor(doc);
    const preview = doc.document.elements.find((element) => element.name === "Preview")!;
    expect(doc.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(evaluation.errors).toEqual([]);
    expect(evaluation.geometryValueErrors ?? []).toEqual([]);
    expect(evaluation.mirrorCopyPreviews?.has(preview.id)).toBe(true);
    expect(evaluation.effectiveVisibleElementIds?.has(preview.id)).toBe(true);
    expect(evaluation.computedGeometry.has(preview.id)).toBe(false);
    expect(doc.document.layouts[0]?.placements[0]?.geometrySetTarget?.reference).toBe("GSet");

    for (const output of [...doc.document.printOutputs, ...doc.document.svgOutputs]) {
      const plan = buildOutputPlan({ compiledDocument: doc, output, evaluation });
      expect(plan.drawables.map((drawable) => drawable.name)).toEqual(["Base", "Preview"]);
      expect(plan.rustPayload.drawables.map((drawable) => drawable.name)).toEqual(["Base", "Preview"]);
      expect(plan.drawables[0]).toMatchObject({ kind: "line", start: { x: 0, y: 0 }, end: { x: 100, y: 0 } });
      expect(plan.drawables[1]).toMatchObject({
        kind: "joinedPath",
        segments: [{ kind: "line", start: { x: 0, y: 0 }, end: { x: -100, y: 0 } }]
      });
      expect(plan.renderedBounds.minX).toBe(-100 - PX_TO_MM / 2);
      expect(plan.renderedBounds.maxX).toBe(100 + PX_TO_MM / 2);
    }
  });

  it("keeps zero-width mirrorCopy owners in SVG and physical print output plans", () => {
    const doc = sourceFor([
      "nui 1",
      "style NoOutline {",
      "  width: 0px,",
      "}",
      "namespace G {",
      "  line Base = segment(start: (2, 3), end: (6, 5))",
      "  line Preview[NoOutline] = mirrorCopy(axis1: (0, 0), axis2: (0, 100), baseLines: [Base])",
      "}",
      "group GSet = G::*",
      "layout L {",
      "  place GSet(at: (0, 0))",
      "}",
      "print P(layout: L, layers: [default], paper: a4, overlap: 0)",
      "svg S(layout: L, layers: [default], margin: 5)"
    ]);
    const evaluation = evaluationFor(doc);
    const previewOwnerId = doc.document.elements.find((element) => element.name === "Preview")!.id;

    for (const output of [...doc.document.svgOutputs, ...doc.document.printOutputs]) {
      const plan = buildOutputPlan({ compiledDocument: doc, output, evaluation });
      expect(plan.drawables.map((drawable) => drawable.name)).toEqual(["Base", "Preview"]);
      expect(plan.rustPayload.drawables).toEqual(plan.drawables);
      expect(plan.drawables[0]).toMatchObject({
        kind: "line",
        stroke: { widthMm: PX_TO_MM }
      });
      expect(plan.drawables[1]).toMatchObject({
        kind: "joinedPath",
        elementId: previewOwnerId,
        segments: [{ kind: "line", start: { x: -2, y: 3 }, end: { x: -6, y: 5 } }],
        stroke: { widthMm: 0 }
      });
    }
  });

  it("fails closed when a selected visible placed mirrorCopy owner has no current result", () => {
    const doc = sourceFor([
      "nui 1",
      "namespace G {",
      "  line Base = segment(start: (0, 0), end: (100, 0))",
      "  line Preview = mirrorCopy(axis1: (0, 0), axis2: (0, 100), baseLines: [Base])",
      "}",
      "group GSet = G::*",
      "layout L {",
      "  place GSet(at: (0, 0))",
      "}",
      "print P(layout: L, layers: [default], paper: a4, overlap: 0)",
      "svg S(layout: L, layers: [default], margin: 0)"
    ]);
    const evaluation = evaluationFor(doc);
    const previewOwner = doc.document.elements.find((element) => element.name === "Preview")!;
    const missingPreviewEvaluation = {
      ...evaluation,
      mirrorCopyPreviews: new Map(evaluation.mirrorCopyPreviews ?? [])
    };
    missingPreviewEvaluation.mirrorCopyPreviews.delete(previewOwner.id);

    expect(doc.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(evaluation.errors).toEqual([]);
    expect(evaluation.effectiveVisibleElementIds?.has(previewOwner.id)).toBe(true);
    expect(evaluation.mirrorCopyPreviews?.has(previewOwner.id)).toBe(true);
    expect(missingPreviewEvaluation.errors).toEqual([]);
    expect(missingPreviewEvaluation.mirrorCopyPreviews.has(previewOwner.id)).toBe(false);
    for (const output of [...doc.document.svgOutputs, ...doc.document.printOutputs]) {
      expect(() => buildOutputPlan({ compiledDocument: doc, output, evaluation: missingPreviewEvaluation }))
        .toThrow(OutputPlanError);
    }
  });

  it("allows missing previews for inactive, unselected, unplaced, and zero-iteration owners", () => {
    const doc = sourceFor([
      "nui 1",
      "const active: boolean = false",
      "layer draft",
      "layer hidden",
      "namespace Placed {",
      "  line Base = segment(start: (0, 0), end: (100, 0))",
      "  line HiddenPreview in hidden = mirrorCopy(axis1: (0, 0), axis2: (0, 100), baseLines: [Base])",
      "  if (false) {",
      "    line DisabledPreview = mirrorCopy(axis1: (0, 0), axis2: (0, 100), baseLines: [Base])",
      "  }",
      "  line UnselectedPreview in draft = mirrorCopy(axis1: (0, 0), axis2: (0, 100), baseLines: [Base])",
      "  if (active) {",
      "    line ConditionalPreview = mirrorCopy(axis1: (0, 0), axis2: (0, 100), baseLines: [Base])",
      "  } else {",
      "    line ActiveControl = segment(start: (0, 10), end: (10, 10))",
      "  }",
      "  const empty: number[] = []",
      "  for i in empty {",
      "    line ZeroIterationPreview = mirrorCopy(axis1: (0, 0), axis2: (0, 100), baseLines: [Base])",
      "  }",
      "}",
      "group PlacedSet = Placed::*",
      "line UnplacedPreview = mirrorCopy(axis1: (0, 0), axis2: (0, 100), baseLines: [Placed::Base])",
      "layout L {",
      "  place PlacedSet(at: (0, 0))",
      "}",
      "svg S(layout: L, layers: [default], margin: 0)"
    ]);
    const evaluation = evaluationFor(doc);
    const ownerNames = ["HiddenPreview", "DisabledPreview", "UnselectedPreview", "ConditionalPreview", "ZeroIterationPreview", "UnplacedPreview"];
    const owners = ownerNames.map((name) => doc.document.elements.find((element) => element.name === name));
    expect(owners.every(Boolean)).toBe(true);
    const ownerIds = new Set(owners.map((owner) => owner!.id));
    const missingExcludedPreviews = {
      ...evaluation,
      mirrorCopyPreviews: new Map([...(evaluation.mirrorCopyPreviews ?? [])].filter(([ownerId]) => !ownerIds.has(ownerId)))
    };
    const activeOwner = (name: string) => evaluation.effectiveVisibleElementIds?.has(owners[ownerNames.indexOf(name)]!.id);

    expect(doc.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(evaluation.errors).toEqual([]);
    expect(activeOwner("HiddenPreview")).toBe(true);
    expect(evaluation.conditionInactiveElementIds?.has(owners[ownerNames.indexOf("DisabledPreview")]!.id)).toBe(true);
    expect(evaluation.conditionInactiveElementIds?.has(owners[ownerNames.indexOf("ConditionalPreview")]!.id)).toBe(true);
    expect(activeOwner("UnselectedPreview")).toBe(true);
    expect(activeOwner("UnplacedPreview")).toBe(true);
    const zeroTemplateId = owners[ownerNames.indexOf("ZeroIterationPreview")]!.id;
    expect(evaluation.forGroupGeneratedRows?.filter((row) => row.templateElementId === zeroTemplateId)).toEqual([]);
    expect(missingExcludedPreviews.errors).toEqual([]);
    expect([...missingExcludedPreviews.mirrorCopyPreviews!.keys()].some((ownerId) => ownerIds.has(ownerId))).toBe(false);

    const plan = buildOutputPlan({ compiledDocument: doc, output: doc.document.svgOutputs[0]!, evaluation: missingExcludedPreviews });
    expect(plan.drawables.map((drawable) => drawable.name)).toEqual(["Base", "ActiveControl"]);
  });

  it("preserves mirrorCopy line, arc, Bezier, composite path, selector, and input order", () => {
    const doc = sourceFor([
      "nui 1",
      "line Straight = segment(start: (2, 3), end: (6, 5))",
      "arc Arc = arc(center: (10, 0), radius: 5, start: 90, end: 0, direction: @clockwise)",
      "curve Bezier = bezier(start: (20, 10), end: (30, 10), startAngle: 90, startLength: 2, endAngle: 90, endLength: 4)",
      "line Composite = polyline(points: [(40, 0), (45, 0), (40, 0)], closed: false)",
      "const Paths: path[] = [Straight, Arc, Bezier, Composite]",
      "namespace Selectors {",
      "  line GroupLine = segment(start: (50, 0), end: (60, 0))",
      "}",
      "namespace Placed {",
      "  line PreviewPaths = mirrorCopy(axis1: (0, 0), axis2: (0, 100), baseLines: Paths)",
      "  line PreviewMixed = mirrorCopy(axis1: (0, 0), axis2: (0, 100), baseLines: [Selectors::GroupLine, Straight, Composite])",
      "}",
      "group PlacedSet = Placed::*",
      "layout L {",
      "  place PlacedSet(at: (0, 0))",
      "}",
      "svg S(layout: L, layers: [default], margin: 0)"
    ]);
    const evaluation = evaluationFor(doc);
    expect(doc.diagnostics).toEqual([]);
    expect(evaluation.errors).toEqual([]);
    const plan = buildOutputPlan({ compiledDocument: doc, output: doc.document.svgOutputs[0]!, evaluation });
    const paths = mirrorPaths(plan.drawables);

    expect(paths).toHaveLength(7);
    expect(paths.map((path) => path.name)).toEqual([
      "PreviewPaths", "PreviewPaths", "PreviewPaths", "PreviewPaths",
      "PreviewMixed", "PreviewMixed", "PreviewMixed"
    ]);
    expect(paths.map((path) => path.segments)).toEqual([
      [{ kind: "line", start: { x: -2, y: 3 }, end: { x: -6, y: 5 } }],
      [{ kind: "arc", center: { x: -10, y: 0 }, radius: 5, startAngleDeg: 90, sweepAngleDeg: 90 }],
      [{ kind: "bezier", start: { x: -20, y: 10 }, control1: { x: -20, y: 12 }, control2: { x: -30, y: 6 }, end: { x: -30, y: 10 } }],
      [
        { kind: "line", start: { x: -40, y: 0 }, end: { x: -45, y: 0 } },
        { kind: "line", start: { x: -45, y: 0 }, end: { x: -40, y: 0 } }
      ],
      [{ kind: "line", start: { x: -50, y: 0 }, end: { x: -60, y: 0 } }],
      [{ kind: "line", start: { x: -2, y: 3 }, end: { x: -6, y: 5 } }],
      [
        { kind: "line", start: { x: -40, y: 0 }, end: { x: -45, y: 0 } },
        { kind: "line", start: { x: -45, y: 0 }, end: { x: -40, y: 0 } }
      ]
    ]);
    expect(paths.every((path) => !("fill" in path))).toBe(true);
  });

  it("transforms each reflected group once for every independent placement", () => {
    const doc = sourceFor([
      "nui 1",
      "line Base = segment(start: (2, 3), end: (6, 5))",
      "namespace Placed {",
      "  point Origin = coordinate(x: 1, y: 1)",
      "  line Preview = mirrorCopy(axis1: (0, 0), axis2: (0, 100), baseLines: [Base])",
      "}",
      "group PlacedSet = Placed::*",
      "layout L {",
      "  place PlacedSet(origin: Placed::Origin, at: (10, 20), scale: 2, angle: 90, mirror: true)",
      "  place PlacedSet(origin: Placed::Origin, at: (0, 0))",
      "}",
      "svg S(layout: L, layers: [default], margin: 0)"
    ]);
    const plan = buildOutputPlan({ compiledDocument: doc, output: doc.document.svgOutputs[0]!, evaluation: evaluationFor(doc) });
    const paths = mirrorPaths(plan.drawables);

    expect(plan.placements).toHaveLength(2);
    expect(paths).toHaveLength(2);
    const transformed = paths[0]!.segments[0]!;
    if (transformed.kind !== "line") throw new Error("missing transformed mirror line");
    expect(transformed.start).toEqual({ x: 6, y: 26 });
    expect(transformed.end.x).toBeCloseTo(2, 12);
    expect(transformed.end.y).toBeCloseTo(34, 12);
    expect(paths[1]!.segments).toEqual([{ kind: "line", start: { x: -3, y: 2 }, end: { x: -7, y: 4 } }]);
    expect(plan.placements.map((placement) => placement.drawables)).toEqual([[paths[0]], [paths[1]]]);
  });

  it("includes both 180 mm halves in stroke bounds, SVG margin, and A4 tiling", () => {
    const doc = sourceFor([
      "nui 1",
      "namespace Placed {",
      "  line Base = segment(start: (10, 0), end: (190, 0))",
      "  line Preview = mirrorCopy(axis1: (0, 0), axis2: (0, 100), baseLines: [Base])",
      "}",
      "group PlacedSet = Placed::*",
      "layout L {",
      "  place PlacedSet(at: (0, 0))",
      "}",
      "print P(layout: L, layers: [default], paper: a4, orientation: landscape, overlap: 10)",
      "svg S(layout: L, layers: [default], margin: 2)"
    ]);
    const evaluation = evaluationFor(doc);
    const print = buildOutputPlan({ compiledDocument: doc, output: doc.document.printOutputs[0]!, evaluation });
    const svg = buildOutputPlan({ compiledDocument: doc, output: doc.document.svgOutputs[0]!, evaluation });
    const halfStroke = PX_TO_MM / 2;

    expect(print.renderedBounds.minX).toBeCloseTo(-190 - halfStroke, 10);
    expect(print.renderedBounds.maxX).toBeCloseTo(190 + halfStroke, 10);
    expect(print.print).toMatchObject({ columns: 1, rows: 1, pages: [expect.anything()] });
    expect(svg.svg?.widthMm).toBeCloseTo(380 + PX_TO_MM + 4, 10);
    expect(svg.svg?.heightMm).toBeCloseTo(PX_TO_MM + 4, 10);
    expect(svg.drawables.map((drawable) => drawable.kind)).toEqual(["line", "joinedPath"]);
  });

  it("selects mirrorCopy by owner layer independently from its source layer", () => {
    const selectors = [
      "svg OwnerOnly(layout: L, layers: [owner])",
      "svg SourceOnly(layout: L, layers: [source])",
      "svg Both(layout: L, layers: [source, owner])",
      "svg Neither(layout: L, layers: [default])"
    ];
    const doc = sourceFor([
      "nui 1",
      "layer source",
      "layer owner",
      "line Base in source = segment(start: (2, 3), end: (6, 5))",
      "namespace Placed {",
      "  line Preview in owner = mirrorCopy(axis1: (0, 0), axis2: (0, 100), baseLines: [Base])",
      "}",
      "group PlacedSet = Placed::*",
      "layout L {",
      "  place PlacedSet(at: (0, 0))",
      "}",
      ...selectors
    ]);
    const evaluation = evaluationFor(doc);
    const expected = [true, false, true, false];
    for (const [index, included] of expected.entries()) {
      const plan = buildOutputPlan({ compiledDocument: doc, output: doc.document.svgOutputs[index]!, evaluation });
      expect(plan.drawables.some((drawable) => drawable.name === "Preview")).toBe(included);
      expect(plan.drawables.some((drawable) => drawable.name === "Base")).toBe(false);
      expect(plan.rustPayload.drawables).toEqual(plan.drawables);
    }
  });

  it("uses the owner style and default stroke without fill for reflected groups", () => {
    const doc = sourceFor([
      "nui 1",
      "style Reflected {",
      "  width: 4px,",
      "  color: info,",
      "  lineType: dotted,",
      "  fill: #abcdef,",
      "}",
      "namespace Placed {",
      "  line Base = segment(start: (0, 0), end: (10, 0))",
      "  line Preview[Reflected] = mirrorCopy(axis1: (0, 0), axis2: (0, 100), baseLines: [Base])",
      "  line Outline[Reflected] = polyline(points: [(20, 0), (30, 0), (30, 10)], closed: true)",
      "}",
      "group PlacedSet = Placed::*",
      "layout L {",
      "  place PlacedSet(at: (0, 0))",
      "}",
      "svg S(layout: L, layers: [default], margin: 0)"
    ]);
    const plan = buildOutputPlan({ compiledDocument: doc, output: doc.document.svgOutputs[0]!, evaluation: evaluationFor(doc) });
    const reflected = plan.drawables.find((drawable) => drawable.name === "Preview");
    const outline = plan.drawables.find((drawable) => drawable.name === "Outline");

    expect(reflected).toMatchObject({
      kind: "joinedPath",
      stroke: { widthMm: 4 * PX_TO_MM, style: "dotted", colorHex: OUTPUT_PALETTE.info }
    });
    expect(reflected).not.toHaveProperty("fill");
    expect(outline).toMatchObject({ kind: "polyline", fill: { colorHex: "#abcdef", opacity: 1 } });
  });

  it("uses Group inheritance unless a mirrorCopy owner has an explicit default assignment", () => {
    const doc = sourceFor([
      "nui 1",
      "layer owner",
      "line Base = segment(start: (0, 0), end: (10, 0))",
      "namespace Placed {",
      "  line Inherited = mirrorCopy(axis1: (0, 0), axis2: (0, 10), baseLines: [Base])",
      "  line ExplicitDefault in default = mirrorCopy(axis1: (0, 0), axis2: (0, 10), baseLines: [Base])",
      "}",
      "group PlacedSet = Placed::*",
      "group OwnerSet = [Placed::Inherited]",
      "apply OwnerSet(layer: owner)",
      "layout L {",
      "  place PlacedSet(at: (0, 0))",
      "}",
      "svg Owner(layout: L, layers: [owner], margin: 0)",
      "svg Default(layout: L, layers: [default], margin: 0)"
    ]);
    const evaluation = evaluationFor(doc);

    expect(buildOutputPlan({ compiledDocument: doc, output: doc.document.svgOutputs[0]!, evaluation }).drawables.map((drawable) => drawable.name)).toEqual(["Inherited"]);
    expect(buildOutputPlan({ compiledDocument: doc, output: doc.document.svgOutputs[1]!, evaluation }).drawables.map((drawable) => drawable.name)).toEqual(["ExplicitDefault"]);
  });

  it("applies the owner gate to source groups without source element identity", () => {
    const doc = sourceFor([
      "nui 1",
      "const Value: path = segment(start: (12, 3), end: (16, 5))",
      "namespace Placed {",
      "  line Preview = mirrorCopy(axis1: (0, 0), axis2: (0, 10), baseLines: [Value])",
      "}",
      "group PlacedSet = Placed::*",
      "layout L {",
      "  place PlacedSet(at: (0, 0))",
      "}",
      "svg S(layout: L, layers: [default], margin: 0)"
    ]);
    const evaluation = evaluationFor(doc);
    const owner = doc.document.elements.find((element) => element.name === "Preview")!;
    const preview = evaluation.mirrorCopyPreviews?.get(owner.id);
    expect(preview?.groups).toHaveLength(1);
    expect(preview?.groups[0]?.sourceElementId).toBeUndefined();
    const plan = buildOutputPlan({ compiledDocument: doc, output: doc.document.svgOutputs[0]!, evaluation });
    expect(mirrorPaths(plan.drawables)[0]?.segments).toEqual([
      { kind: "line", start: { x: -12, y: 3 }, end: { x: -16, y: 5 } }
    ]);
    const ownerHidden = {
      ...evaluation,
      effectiveVisibleElementIds: new Set([...evaluation.effectiveVisibleElementIds ?? []].filter((id) => id !== owner.id))
    };
    expect(buildOutputPlan({ compiledDocument: doc, output: doc.document.svgOutputs[0]!, evaluation: ownerHidden }).drawables).toEqual([]);
  });

  it("uses nearest owner layer inheritance and keeps same-name lexical layers distinct", () => {
    const doc = sourceFor([
      "nui 1",
      "layer seam",
      "module Pattern() {",
      "  layer seam",
      "  point AxisA = coordinate(x: 0, y: 0)",
      "  point AxisB = coordinate(x: 10, y: 0)",
      "  point Start = coordinate(x: 0, y: 3)",
      "  point End = coordinate(x: 10, y: 3)",
      "  line Base in seam = segment(start: Start, end: End)",
      "  line Preview = mirrorCopy(axis1: AxisA, axis2: AxisB, baseLines: [Base])",
      "}",
      "namespace Placed {",
      "  instance One in seam = Pattern()",
      "}",
      "group PlacedSet = Placed::*",
      "layout L {",
      "  place PlacedSet(at: (0, 0))",
      "}",
      "svg Caller(layout: L, layers: [seam], margin: 0)",
      "svg Default(layout: L, layers: [default], margin: 0)"
    ]);
    const sourceIndex = doc.statements.findIndex((statement) => statement.kind === "element" && statement.name === "Base");
    const bodyLayer = doc.sourceLexicalNamespace!.layerMembershipsByStatementIndex.get(sourceIndex)!;
    const instanceIndex = doc.statements.findIndex((statement) => statement.kind === "moduleInstance");
    const instanceLayer = doc.sourceLexicalNamespace!.layerMembershipsByStatementIndex.get(instanceIndex)!;
    expect(bodyLayer.layerName).toBe(instanceLayer.layerName);
    expect(bodyLayer.layerIdentity).not.toBe(instanceLayer.layerIdentity);
    const evaluation = evaluationFor(doc);

    const caller = buildOutputPlan({ compiledDocument: doc, output: doc.document.svgOutputs[0]!, evaluation });
    const defaultLayer = buildOutputPlan({ compiledDocument: doc, output: doc.document.svgOutputs[1]!, evaluation });
    expect(caller.drawables.map((drawable) => drawable.name)).toEqual([expect.stringMatching(/Preview/)]);
    expect(caller.drawables[0]).toMatchObject({ kind: "joinedPath", segments: [{ kind: "line", start: { x: 0, y: -3 }, end: { x: 10, y: -3 } }] });
    expect(defaultLayer.drawables).toEqual([]);
  });

  it("preserves independent mirrorCopy owners and order across repeated Module instances", () => {
    const doc = sourceFor([
      "nui 1",
      "module Pattern() {",
      "  point AxisA = coordinate(x: 0, y: 0)",
      "  point AxisB = coordinate(x: 10, y: 0)",
      "  point Start = coordinate(x: 0, y: 3)",
      "  point End = coordinate(x: 10, y: 3)",
      "  line Base = segment(start: Start, end: End)",
      "  line Preview = mirrorCopy(axis1: AxisA, axis2: AxisB, baseLines: [Base])",
      "}",
      "namespace Placed {",
      "  instance First = Pattern()",
      "  instance Second = Pattern()",
      "}",
      "group PlacedSet = Placed::*",
      "layout L {",
      "  place PlacedSet(at: (0, 0))",
      "}",
      "svg S(layout: L, layers: [default], margin: 0)"
    ]);
    const plan = buildOutputPlan({ compiledDocument: doc, output: doc.document.svgOutputs[0]!, evaluation: evaluationFor(doc) });
    const paths = mirrorPaths(plan.drawables);

    expect(plan.drawables.map((drawable) => drawable.name)).toEqual(["Base", "Preview", "Base", "Preview"]);
    expect(paths).toHaveLength(2);
    expect(new Set(paths.map((path) => path.elementId)).size).toBe(2);
    expect(paths.map((path) => path.segments)).toEqual([
      [{ kind: "line", start: { x: 0, y: -3 }, end: { x: 10, y: -3 } }],
      [{ kind: "line", start: { x: 0, y: -3 }, end: { x: 10, y: -3 } }]
    ]);
  });

  it("gates mirrorCopy owner and source activity independently and ignores Canvas filters", () => {
    const doc = sourceFor([
      "nui 1",
      "layer finished",
      "namespace Sources {",
      "  line Base in finished = segment(start: (0, 10), end: (10, 10))",
      "}",
      "namespace Placed {",
      "  line Preview in finished = mirrorCopy(axis1: (0, 0), axis2: (10, 0), baseLines: [Sources::Base])",
      "  if (false) {",
      "    line DisabledOwner in finished = mirrorCopy(axis1: (0, 0), axis2: (10, 0), baseLines: [Sources::Base])",
      "  }",
      "}",
      "group PlacedSet = Placed::*",
      "layout L {",
      "  place PlacedSet(at: (0, 0))",
      "}",
      "svg S(layout: L, layers: [finished], margin: 0)"
    ]);
    const evaluation = evaluationFor(doc);
    const output = doc.document.svgOutputs[0]!;
    expect(buildOutputPlan({ compiledDocument: doc, output, evaluation }).drawables.map((drawable) => drawable.name)).toEqual(["Preview"]);
    const baseId = doc.document.elements.find((element) => element.name === "Base")!.id;
    const ownerId = doc.document.elements.find((element) => element.name === "Preview")!.id;
    const visibleSourceEvaluation = {
      ...evaluation,
      effectiveVisibleElementIds: new Set([...evaluation.effectiveVisibleElementIds ?? []].filter((id) => id !== baseId))
    };
    const before = buildOutputPlan({ compiledDocument: doc, output, evaluation: visibleSourceEvaluation });
    const layer = output.layers[0]!;
    if (layer.kind === "allByName") throw Error("expected a named Layer fixture");
    const layerId = layer.identity;
    const previous = useCadUiStore.getState().hiddenCanvasLayerIds;
    try {
      useCadUiStore.setState({ hiddenCanvasLayerIds: new Set([...previous, layerId]) });
      const after = buildOutputPlan({ compiledDocument: doc, output, evaluation: visibleSourceEvaluation });
      expect(after.drawables).toEqual(before.drawables);
      expect(after.rustPayload).toEqual(before.rustPayload);
    } finally {
      useCadUiStore.setState({ hiddenCanvasLayerIds: previous });
    }
    expect(before.drawables).toEqual([]);
    const visibleOwnerEvaluation = {
      ...evaluation,
      effectiveVisibleElementIds: new Set([...evaluation.effectiveVisibleElementIds ?? []].filter((id) => id !== ownerId))
    };
    expect(buildOutputPlan({ compiledDocument: doc, output, evaluation: visibleOwnerEvaluation }).drawables).toEqual([]);
  });

  it("follows the active conditional branch for mirrorCopy owners", () => {
    const source = [
      "nui 1",
      "const active: boolean = false",
      "line Base = segment(start: (0, 0), end: (10, 0))",
      "namespace Placed {",
      "  if (active) {",
      "    line ConditionalPreview = mirrorCopy(axis1: (0, 0), axis2: (0, 10), baseLines: [Base])",
      "  } else {",
      "    line Alternate = mirrorCopy(axis1: (0, 0), axis2: (0, 10), baseLines: [Base])",
      "  }",
      "}",
      "group PlacedSet = Placed::*",
      "layout L {",
      "  place PlacedSet(at: (0, 0))",
      "}",
      "svg S(layout: L, layers: [default], margin: 0)"
    ];
    const planForSource = (currentSource: string[]) => {
      const doc = sourceFor(currentSource);
      return buildOutputPlan({ compiledDocument: doc, output: doc.document.svgOutputs[0]!, evaluation: evaluationFor(doc) });
    };
    const inactive = planForSource(source);
    const active = planForSource(source.map((line) => line.replace("active: boolean = false", "active: boolean = true")));

    expect(inactive.drawables.map((drawable) => drawable.name)).toEqual(["Alternate"]);
    expect(active.drawables.map((drawable) => drawable.name)).toEqual(["ConditionalPreview"]);
  });

  it("keeps generated mirrorCopy occurrence order at authored forGroup positions", () => {
    const doc = sourceFor([
      "nui 1",
      "namespace Placed {",
      "  for i in range(min: 1, max: 2, step: 1) {",
      "    line Base = segment(start: (i, 0), end: (i + 5, 0))",
      "    line Preview = mirrorCopy(axis1: (0, 0), axis2: (0, 100), baseLines: [Base])",
      "  }",
      "}",
      "group PlacedSet = Placed::*",
      "layout L {",
      "  place PlacedSet(at: (0, 0))",
      "}",
      "svg S(layout: L, layers: [default], margin: 0)"
    ]);
    const evaluation = evaluationFor(doc);
    const plan = buildOutputPlan({ compiledDocument: doc, output: doc.document.svgOutputs[0]!, evaluation });

    expect(evaluation.forGroupGeneratedRows).toHaveLength(4);
    expect(evaluation.mirrorCopyPreviews?.size).toBe(2);
    const ownerTemplateId = doc.document.elements.find((element) => element.name === "Preview")!.id;
    expect([...evaluation.mirrorCopyPreviews!.keys()]).toEqual(
      evaluation.forGroupGeneratedRows!.filter((row) => row.templateElementId === ownerTemplateId).map((row) => row.generatedElementId)
    );
    expect(plan.drawables.map((drawable) => drawable.name)).toEqual(["Base", "Preview", "Base", "Preview"]);
    expect(plan.drawables.filter((drawable) => drawable.kind === "line").map((drawable) => drawable.kind === "line" ? [drawable.start, drawable.end] : [])).toEqual([
      [{ x: 1, y: 0 }, { x: 6, y: 0 }],
      [{ x: 2, y: 0 }, { x: 7, y: 0 }]
    ]);
    expect(mirrorPaths(plan.drawables).map((path) => path.segments)).toEqual([
      [{ kind: "line", start: { x: -1, y: 0 }, end: { x: -6, y: 0 } }],
      [{ kind: "line", start: { x: -2, y: 0 }, end: { x: -7, y: 0 } }]
    ]);

    const visibleOwnerOccurrences = evaluation.forGroupGeneratedRows!.filter(
      (row) => row.templateElementId === ownerTemplateId && evaluation.effectiveVisibleElementIds?.has(row.generatedElementId)
    );
    expect(visibleOwnerOccurrences).toHaveLength(2);
    const missingOccurrenceId = visibleOwnerOccurrences[0]!.generatedElementId;
    const missingOccurrenceEvaluation = {
      ...evaluation,
      mirrorCopyPreviews: new Map(evaluation.mirrorCopyPreviews ?? [])
    };
    missingOccurrenceEvaluation.mirrorCopyPreviews.delete(missingOccurrenceId);
    expect(missingOccurrenceEvaluation.errors).toEqual([]);
    expect(missingOccurrenceEvaluation.effectiveVisibleElementIds?.has(missingOccurrenceId)).toBe(true);
    expect(missingOccurrenceEvaluation.mirrorCopyPreviews.has(missingOccurrenceId)).toBe(false);
    expect(() => buildOutputPlan({ compiledDocument: doc, output: doc.document.svgOutputs[0]!, evaluation: missingOccurrenceEvaluation }))
      .toThrow(OutputPlanError);
  });

  it("updates mirrorCopy geometry for source, axis, and selector membership changes", () => {
    const base = [
      "nui 1",
      "point AxisA = coordinate(x: 0, y: 0)",
      "point AxisB = coordinate(x: 0, y: 100)",
      "namespace Sources {",
      "  line First = segment(start: (2, 3), end: (6, 5))",
      "}",
      "namespace Placed {",
      "  line Preview = mirrorCopy(axis1: AxisA, axis2: AxisB, baseLines: [Sources::First])",
      "}",
      "group PlacedSet = Placed::*",
      "layout L {",
      "  place PlacedSet(at: (0, 0))",
      "}",
      "svg S(layout: L, layers: [default], margin: 0)"
    ];
    const planFrom = (lines: string[]) => {
      const doc = sourceFor(lines);
      const evaluation = evaluationFor(doc);
      return buildOutputPlan({ compiledDocument: doc, output: doc.document.svgOutputs[0]!, evaluation });
    };
    const original = planFrom(base);
    const sourceChanged = planFrom(base.map((line) => line.replace("(2, 3)", "(4, 9)")));
    const axisChanged = planFrom(base.map((line) => line.includes("AxisA =") ? line.replace("x: 0", "x: 1") : line.includes("AxisB =") ? line.replace("x: 0", "x: 1") : line));
    const memberAdded = planFrom(base.map((line, index) => index === 5 ? "  line Second = segment(start: (20, 4), end: (30, 4))\n  }" : line.replace("[Sources::First]", "[Sources::First, Sources::Second]")));

    expect(mirrorPaths(original.drawables)).toHaveLength(1);
    expect(mirrorPaths(sourceChanged.drawables)[0]!.segments).toEqual([{ kind: "line", start: { x: -4, y: 9 }, end: { x: -6, y: 5 } }]);
    expect(mirrorPaths(axisChanged.drawables)[0]!.segments).toEqual([{ kind: "line", start: { x: 0, y: 3 }, end: { x: -4, y: 5 } }]);
    expect(mirrorPaths(memberAdded.drawables)).toHaveLength(2);
    expect(mirrorPaths(memberAdded.drawables)[1]!.segments).toEqual([{ kind: "line", start: { x: -20, y: 4 }, end: { x: -30, y: 4 } }]);
  });

  it("fails closed for selected invalid mirrorCopy owners and isolates unrelated owners", () => {
    const doc = sourceFor([
      "nui 1",
      "layer finished",
      "layer draft",
      "line Base = segment(start: (0, 0), end: (10, 0))",
      "namespace Placed {",
      "  line Good in finished = mirrorCopy(axis1: (0, 0), axis2: (0, 10), baseLines: [Base])",
      "  line Bad in draft = mirrorCopy(axis1: (0, 0), axis2: (0, 0), baseLines: [Base])",
      "}",
      "group PlacedSet = Placed::*",
      "layout L {",
      "  place PlacedSet(at: (0, 0))",
      "}",
      "svg Finished(layout: L, layers: [finished], margin: 0)",
      "svg Draft(layout: L, layers: [draft], margin: 0)"
    ]);
    const evaluation = evaluationFor(doc);
    const bad = doc.document.elements.find((element) => element.name === "Bad")!;
    expect(evaluation.errors).toEqual(expect.arrayContaining([expect.objectContaining({ elementId: bad.id })]));
    expect(evaluation.mirrorCopyPreviews?.has(bad.id)).toBe(false);
    expect(buildOutputPlan({ compiledDocument: doc, output: doc.document.svgOutputs[0]!, evaluation }).drawables.map((drawable) => drawable.name)).toEqual(["Good"]);
    expect(() => buildOutputPlan({ compiledDocument: doc, output: doc.document.svgOutputs[1]!, evaluation })).toThrow(OutputPlanError);
  });

  it("uses independent print and SVG layer selectors", () => {
    const doc = sourceFor([
      "nui 1",
      "layer finished",
      "layer draft",
      "style Outline {",
      "  width: 3px,",
      "  color: #123456,",
      "  fill: #abcdef,",
      "}",
      "namespace G {",
      "  line Cut[Outline] in finished = polyline(points: [(0, 0), (10, 0), (10, 10)], closed: true)",
      "  line Draft in draft = segment(start: (1000, 1000), end: (2000, 1000))",
      "}",
      "group GSet = G::*",
      "layout L {",
      "  place GSet(at: (0, 0))",
      "}",
      "print P(layout: L, layers: [finished], paper: a4, overlap: 10)",
      "svg S(layout: L, layers: [draft], margin: 0)"
    ]);
    const print = buildOutputPlan({ compiledDocument: doc, output: doc.document.printOutputs[0], evaluation: evaluationFor(doc) });
    const svg = buildOutputPlan({ compiledDocument: doc, output: doc.document.svgOutputs[0], evaluation: evaluationFor(doc) });

    expect(print.drawables.map((drawable) => drawable.name)).toEqual(["Cut"]);
    expect(svg.drawables.map((drawable) => drawable.name)).toEqual(["Draft"]);
    expect(print.drawables[0]).toMatchObject({
      stroke: { widthMm: 3 * PX_TO_MM, colorHex: "#123456" },
      fill: { colorHex: "#abcdef", opacity: 1 }
    });
    expect(print.rustPayload.drawables).toEqual(print.drawables);
    expect(svg.rustPayload.drawables).toEqual(svg.drawables);
  });

  it("includes implicit default members only when default is selected", () => {
    const doc = sourceFor([
      "nui 1",
      "layer finished",
      "namespace G {",
      "  line Ordinary = segment(start: (0, 0), end: (10, 0))",
      "  line Finished in finished = segment(start: (0, 10), end: (10, 10))",
      "}",
      "group GSet = G::*",
      "layout L {",
      "  place GSet(at: (0, 0))",
      "}",
      "svg OnlyFinished(layout: L, layers: [finished], margin: 0)",
      "svg DefaultAndFinished(layout: L, layers: [default, finished], margin: 0)"
    ]);

    expect(buildOutputPlan({ compiledDocument: doc, output: doc.document.svgOutputs[0], evaluation: evaluationFor(doc) }).drawables.map((drawable) => drawable.name)).toEqual(["Finished"]);
    expect(buildOutputPlan({ compiledDocument: doc, output: doc.document.svgOutputs[1], evaluation: evaluationFor(doc) }).drawables.map((drawable) => drawable.name)).toEqual(["Ordinary", "Finished"]);
  });

  it("filters far draft geometry before rendered bounds and print tiling", () => {
    const doc = sourceFor([
      "nui 1",
      "layer finished",
      "layer draft",
      "namespace G {",
      "  line Cut in finished = segment(start: (0, 0), end: (20, 0))",
      "  line Draft in draft = segment(start: (1000, 0), end: (2000, 0))",
      "}",
      "group GSet = G::*",
      "layout L {",
      "  place GSet(at: (0, 0))",
      "}",
      "print P(layout: L, layers: [finished], paper: a4, overlap: 0)"
    ]);
    const plan = buildOutputPlan({ compiledDocument: doc, output: doc.document.printOutputs[0], evaluation: evaluationFor(doc) });

    expect(plan.drawables.map((drawable) => drawable.name)).toEqual(["Cut"]);
    expect(plan.renderedBounds.maxX).toBeLessThan(21);
    expect(plan.print).toMatchObject({ columns: 1, rows: 1, pages: [expect.objectContaining({ column: 0, row: 0 })] });
  });

  it("keeps exact degenerate geometry bounds in margined SVG and physical print payloads", () => {
    const cases = [
      {
        name: "Horizontal",
        start: { x: 10, y: 20 },
        end: { x: 30, y: 20 },
        bounds: { minX: 10, minY: 20, maxX: 30, maxY: 20, width: 20, height: 0 },
        svgSize: { widthMm: 30, heightMm: 10 }
      },
      {
        name: "Vertical",
        start: { x: 40, y: 10 },
        end: { x: 40, y: 30 },
        bounds: { minX: 40, minY: 10, maxX: 40, maxY: 30, width: 0, height: 20 },
        svgSize: { widthMm: 10, heightMm: 30 }
      }
    ];

    for (const testCase of cases) {
      const doc = sourceFor([
        "nui 1",
        "style NoOutline {",
        "  width: 0px,",
        "}",
        "namespace G {",
        `  line ${testCase.name} [NoOutline] = segment(start: (${testCase.start.x}, ${testCase.start.y}), end: (${testCase.end.x}, ${testCase.end.y}))`,
        "}",
        "group GSet = G::*",
        "layout L {",
        "  place GSet(at: (0, 0))",
        "}",
        "print P(layout: L, layers: [default], paper: a4, overlap: 0)",
        "svg S(layout: L, layers: [default], margin: 5)"
      ]);
      const evaluation = evaluationFor(doc);
      const lineId = doc.document.elements.find((element) => element.name === testCase.name)!.id;
      const svg = buildOutputPlan({
        compiledDocument: doc,
        output: doc.document.svgOutputs[0]!,
        evaluation
      });
      const print = buildOutputPlan({
        compiledDocument: doc,
        output: doc.document.printOutputs[0]!,
        evaluation
      });

      for (const plan of [svg, print]) {
        expect(plan.empty).toBe(false);
        expect(plan.drawables).toHaveLength(1);
        expect(plan.drawables[0]).toMatchObject({
          kind: "line",
          elementId: lineId,
          name: testCase.name,
          start: testCase.start,
          end: testCase.end,
          stroke: { widthMm: 0 }
        });
        expect(plan.renderedBounds).toEqual(testCase.bounds);
        expect(plan.rustPayload.bounds).toEqual(testCase.bounds);
        expect(plan.rustPayload.drawables).toEqual(plan.drawables);
      }
      expect(svg.svg).toEqual({
        widthMm: testCase.svgSize.widthMm,
        heightMm: testCase.svgSize.heightMm,
        viewBox: {
          x: 0,
          y: 0,
          width: testCase.svgSize.widthMm,
          height: testCase.svgSize.heightMm
        }
      });
      expect(svg.rustPayload).toMatchObject({
        kind: "svg",
        widthMm: testCase.svgSize.widthMm,
        heightMm: testCase.svgSize.heightMm
      });
      expect(print.rustPayload).toMatchObject({
        kind: "print",
        paper: { widthMm: 210, heightMm: 297 },
        stride: { x: 210, y: 297 }
      });
      expect(print.print?.pages.length).toBeGreaterThan(0);
    }
  });

  it("returns a valid explicit empty result without inventing geometry", () => {
    const doc = sourceFor([
      "nui 1",
      "layer finished",
      "namespace G {",
      "  line Cut = segment(start: (0, 0), end: (10, 0))",
      "}",
      "group GSet = G::*",
      "layout L {",
      "  place GSet(at: (0, 0))",
      "}",
      "print P(layout: L, layers: [finished], paper: a4, overlap: 0)",
      "svg S(layout: L, layers: [finished], margin: 5)"
    ]);
    const print = buildOutputPlan({ compiledDocument: doc, output: doc.document.printOutputs[0], evaluation: evaluationFor(doc) });
    const svg = buildOutputPlan({ compiledDocument: doc, output: doc.document.svgOutputs[0], evaluation: evaluationFor(doc) });

    expect(print.empty).toBe(true);
    expect(print.drawables).toEqual([]);
    expect(print.renderedBounds).toEqual({ minX: 0, minY: 0, maxX: 0, maxY: 0, width: 0, height: 0 });
    expect(print.print?.pages).toEqual([]);
    expect(svg.empty).toBe(true);
    expect(svg.svg).toMatchObject({ widthMm: 0, heightMm: 0 });
    expect(svg.rustPayload.drawables).toEqual([]);
  });

  it("ignores Canvas hidden-layer state when planning physical output", () => {
    const doc = simpleSource();
    const evaluation = evaluationFor(doc);
    const selected = output(doc, "S");
    const layer = selected.layers[0]!;
    if (layer.kind === "allByName") throw Error("expected a named Layer fixture");
    const layerIdentity = layer.identity;
    const before = buildOutputPlan({ compiledDocument: doc, output: selected, evaluation });
    const previous = useCadUiStore.getState().hiddenCanvasLayerIds;
    try {
      useCadUiStore.setState({ hiddenCanvasLayerIds: new Set([...previous, layerIdentity]) });
      const after = buildOutputPlan({ compiledDocument: doc, output: selected, evaluation });
      expect(after.drawables).toEqual(before.drawables);
      expect(after.bounds).toEqual(before.bounds);
      expect(after.rustPayload).toEqual(before.rustPayload);
    } finally {
      useCadUiStore.setState({ hiddenCanvasLayerIds: previous });
    }
  });

  it("selects Layers independently from conditional activity", () => {
    const doc = sourceFor([
      "nui 1",
      "layer finished",
      "layer hidden",
      "namespace G {",
      "  line Cut in finished = segment(start: (0, 0), end: (10, 0))",
      "  line Hidden in hidden = segment(start: (0, 10), end: (10, 10))",
      "  if (false) {",
      "    line Disabled in finished = segment(start: (0, 20), end: (10, 20))",
      "  }",
      "}",
      "group GSet = G::*",
      "layout L {",
      "  place GSet(at: (0, 0))",
      "}",
      "svg S(layout: L, layers: [finished], margin: 0)"
    ]);
    const evaluation = evaluationFor(doc);
    const plan = buildOutputPlan({ compiledDocument: doc, output: doc.document.svgOutputs[0], evaluation });

    expect(plan.drawables.map((drawable) => drawable.name)).toEqual(["Cut"]);
    expect(evaluation.conditionInactiveElementIds).toContain(doc.document.elements.find((element) => element.name === "Disabled")?.id);
    expect(evaluation.effectiveVisibleElementIds).toContain(doc.document.elements.find((element) => element.name === "Hidden")?.id);
  });

  it("allows proven unrelated excluded failures and keeps selected failures blocking", () => {
    const doc = sourceFor([
      "nui 1",
      "layer finished",
      "layer draft",
      "namespace G {",
      "  line Cut in finished = segment(start: (0, 0), end: (10, 0))",
      "  text Invalid in draft = label(text: \"invalid\", anchor: (500, 500), size: 0)",
      "}",
      "group GSet = G::*",
      "layout L {",
      "  place GSet(at: (0, 0))",
      "}",
      "svg Finished(layout: L, layers: [finished], margin: 0)",
      "svg Draft(layout: L, layers: [draft], margin: 0)"
    ]);
    const evaluation = evaluationFor(doc);
    const invalid = doc.document.elements.find((element) => element.name === "Invalid")!;

    expect(evaluation.errors).toEqual(expect.arrayContaining([expect.objectContaining({ elementId: invalid.id })]));
    expect(buildOutputPlan({ compiledDocument: doc, output: doc.document.svgOutputs[0], evaluation }).drawables.map((drawable) => drawable.name)).toEqual(["Cut"]);
    expect(() => buildOutputPlan({ compiledDocument: doc, output: doc.document.svgOutputs[1], evaluation })).toThrow(OutputPlanError);
    expect(evaluation.errors).toEqual(expect.arrayContaining([expect.objectContaining({ elementId: invalid.id })]));
  });

  it("blocks a selected drawable when a required excluded-layer dependency has an error", () => {
    const doc = sourceFor([
      "nui 1",
      "layer finished",
      "layer draft",
      "namespace G {",
      "  point DraftPoint in draft = coordinate(x: 0, y: 0)",
      "  line Cut in finished = segment(start: DraftPoint, end: (10, 0))",
      "}",
      "group GSet = G::*",
      "layout L {",
      "  place GSet(at: (0, 0))",
      "}",
      "svg S(layout: L, layers: [finished], margin: 0)"
    ]);
    const base = evaluationFor(doc);
    const draftPoint = doc.document.elements.find((element) => element.name === "DraftPoint")!;
    const evaluation = {
      ...base,
      errors: [...base.errors, {
        elementId: draftPoint.id,
        elementName: draftPoint.name,
        missingDependencyId: draftPoint.id,
        message: "required dependency failed"
      }]
    };

    expect(() => buildOutputPlan({ compiledDocument: doc, output: doc.document.svgOutputs[0], evaluation })).toThrow("required dependency failed");
  });

  it("fails closed for unresolved evaluation owners and placement targets", () => {
    const doc = simpleSource();
    const base = evaluationFor(doc);
    const unresolved = {
      ...base,
      errors: [...base.errors, { elementId: "missing-owner", elementName: "?", missingDependencyId: "missing-owner", message: "unattributed failure" }]
    };
    expect(() => buildOutputPlan({ compiledDocument: doc, output: output(doc, "S"), evaluation: unresolved })).toThrow("unresolved owner");

    const line = doc.document.elements.find((element) => element.name === "AB")!;
    const graph = doc.typedDependencyGraph!;
    const graphWithoutOwner = {
      ...doc,
      typedDependencyGraph: { ...graph, evaluationOrder: graph.evaluationOrder.filter((elementId) => elementId !== line.id) }
    };
    const ambiguousOwner = {
      ...base,
      errors: [...base.errors, {
        elementId: line.id,
        elementName: line.name,
        missingDependencyId: line.id,
        message: "owner is absent from the dependency graph"
      }]
    };
    expect(() => buildOutputPlan({ compiledDocument: graphWithoutOwner, output: output(doc, "S"), evaluation: ambiguousOwner })).toThrow("unresolved owner");

    const malformed = simpleSource();
    malformed.document.elements.find((element) => element.name === "AB")!.parentGroupId = "missing-parent";
    expect(() => buildOutputPlan({ compiledDocument: malformed, output: output(malformed, "S"), evaluation: evaluationFor(malformed) })).toThrow("unresolved parent ownership");

    doc.document.layouts[0]!.placements[0]!.geometrySetTarget!.statementId = "missing-set";
    expect(() => buildOutputPlan({ compiledDocument: doc, output: output(doc, "S"), evaluation: base })).toThrow("unresolved Group selection");
  });

  it("uses mirror, scale, rotation, and translation in a stable transform order", () => {
    const doc = sourceFor([
      "nui 1",
      "namespace G {",
      "  point A = coordinate(x: 0, y: 0)",
      "  point B = coordinate(x: 10, y: 0)",
      "  line AB = segment(start: A, end: B)",
      "}",
      "group GSet = G::*",
      "layout L(scale: 2) {",
      "  place GSet(origin: G::A, at: (10, 20), angle: 90, mirror: true)",
      "}",
      "svg S(layout: L, layers: [default], margin: 0)"
    ]);
    const plan = buildOutputPlan({ compiledDocument: doc, output: doc.document.svgOutputs[0], evaluation: evaluationFor(doc) });
    const line = plan.drawables.find((drawable) => drawable.kind === "line");
    expect(line?.start.x).toBeCloseTo(10);
    expect(line?.start.y).toBeCloseTo(20);
    expect(line?.end.x).toBeCloseTo(10);
    expect(line?.end.y).toBeCloseTo(0);
  });

  it("includes each named copy on its selected output layer with its hidden source dependency", () => {
    const doc = sourceFor([
      "nui 1",
      "layer final",
      "layer construction",
      "namespace G {",
      "  const Base: path = segment(start: (2, 3), end: (12, 3))",
      "  transformCopy C in final(startPoint: (0, 0), endPoint: (0, 20), parts: [main: Base, guide in construction: Base])",
      "}",
      "group GSet = G::*",
      "layout L {",
      "  place GSet(at: (30, 40))",
      "}",
      "svg S(layout: L, layers: [final])",
      "print P(layout: L, layers: [construction], paper: a4, overlap: 0)"
    ]);
    const evaluation = evaluationFor(doc);
    const svg = buildOutputPlan({ compiledDocument: doc, output: doc.document.svgOutputs[0], evaluation });
    const print = buildOutputPlan({ compiledDocument: doc, output: doc.document.printOutputs[0], evaluation });
    expect(svg.drawables).toMatchObject([{ name: "main", segments: [{ start: { x: 32, y: 63 }, end: { x: 42, y: 63 } }] }]);
    expect(print.drawables).toMatchObject([{ name: "guide", segments: [{ start: { x: 32, y: 63 }, end: { x: 42, y: 63 } }] }]);
  });

  it("emits supported final geometry from alternate and derived constructions", () => {
    const doc = sourceFor([
      "nui 1",
      "namespace G {",
      "  point A = coordinate(x: 0, y: 0)",
      "  point B = coordinate(x: 10, y: 0)",
      "  point C = coordinate(x: 5, y: 5)",
      "  line Polar = polar(start: A, angle: 0, length: 10)",
      "  arc Through = through(point1: A, point2: B, point3: C, start: 0, end: 180)",
      "  transformCopy Copies_Copy(startPoint: A, endPoint: B, scale: 1, angleDeg: 0, mirrorX: false, parts: [Copy: Polar])",
      "}",
      "group GSet = G::*",
      "layout L {",
      "  place GSet(at: (0, 0))",
      "}",
      "svg S(layout: L, layers: [default])"
    ]);
    const plan = buildOutputPlan({ compiledDocument: doc, output: doc.document.svgOutputs[0], evaluation: evaluationFor(doc) });

    expect(plan.drawables.some((drawable) => drawable.name === "Polar" && drawable.kind === "line")).toBe(true);
    expect(plan.drawables.some((drawable) => drawable.name === "Through" && drawable.kind === "arc")).toBe(true);
    expect(plan.drawables.some((drawable) => drawable.name === "Copy" && drawable.kind === "offsetLine")).toBe(true);
  });

  it("emits a positive direct arc as output geometry", () => {
    const doc = sourceFor([
      "nui 1",
      "namespace G {",
      "  arc A = arc(center: (0, 0), radius: 12, start: 30, end: 150)",
      "}",
      "group GSet = G::*",
      "layout L {",
      "  place GSet(at: (0, 0))",
      "}",
      "svg S(layout: L, layers: [default])"
    ]);
    const plan = buildOutputPlan({ compiledDocument: doc, output: doc.document.svgOutputs[0], evaluation: evaluationFor(doc) });

    expect(plan.drawables).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: "A", kind: "arc", radius: 12 })
    ]));
  });

  it("emits a polyline as one ordered output drawable", () => {
    const doc = sourceFor([
      "nui 1",
      "namespace G {",
      "  line Outline = polyline(points: [(0, 0), (10, 0), (10, 10)], closed: true)",
      "}",
      "group GSet = G::*",
      "layout L {",
      "  place GSet(at: (0, 0))",
      "}",
      "svg S(layout: L, layers: [default])"
    ]);
    const plan = buildOutputPlan({ compiledDocument: doc, output: doc.document.svgOutputs[0], evaluation: evaluationFor(doc) });
    const drawable = plan.drawables.find((candidate) => candidate.name === "Outline");
    expect(drawable).toMatchObject({ kind: "polyline", closed: true, segments: expect.any(Array) });
    if (!drawable || drawable.kind !== "polyline") throw new Error("missing polyline output");
    expect(drawable.segments).toHaveLength(3);
    expect(drawable.segments.at(-1)).toMatchObject({ start: { x: 10, y: 10 }, end: { x: 0, y: 0 } });
  });

  it("carries fill and opacity on the same closed-path drawable while preserving stroke and placement", () => {
    const doc = sourceFor([
      "nui 1",
      "style Fill {",
      "  color: warning,",
      "  width: 2px,",
      "  fill: #123456,",
      "  fillOpacity: 0.25,",
      "}",
      "namespace G {",
      "  line Outline [Fill] = polyline(points: [(0, 0), (10, 0), (10, 10)], closed: true)",
      "  line Open [Fill] = polyline(points: [(20, 0), (30, 0), (20, 0)], closed: false)",
      "  line StrokeOnly [Fill] = segment(start: (40, 0), end: (50, 0))",
      "}",
      "group GSet = G::*",
      "layout L {",
      "  place GSet(at: (100, 20), scale: 2, angle: 90, mirror: true)",
      "}",
      "svg S(layout: L, layers: [default], margin: 0)"
    ]);
    const plan = buildOutputPlan({ compiledDocument: doc, output: doc.document.svgOutputs[0], evaluation: evaluationFor(doc) });
    const outline = plan.drawables.find((drawable) => drawable.name === "Outline");
    const open = plan.drawables.find((drawable) => drawable.name === "Open");
    const strokeOnly = plan.drawables.find((drawable) => drawable.name === "StrokeOnly");

    expect(outline).toMatchObject({
      kind: "polyline",
      stroke: { widthMm: 2 * PX_TO_MM, colorHex: "#73320d" },
      fill: { colorHex: "#123456", opacity: 0.25 }
    });
    expect(open).not.toHaveProperty("fill");
    expect(strokeOnly).not.toHaveProperty("fill");
    expect(outline?.elementId).toBe(doc.document.elements.find((element) => element.name === "Outline")?.id);
    expect(plan.placements[0]?.drawables).toContain(outline);
    expect(plan.placements[0]?.at).toEqual({ x: 100, y: 20 });
    expect(plan.rustPayload.drawables.find((drawable) => drawable.name === "Outline")).toMatchObject({
      fill: { colorHex: "#123456", opacity: 0.25 },
      stroke: { colorHex: "#73320d" }
    });
  });

  it("carries fill on closed joined and offset paths and suppresses it for self-intersection", () => {
    const doc = sourceFor([
      "nui 1",
      "namespace G {",
      "  line Base = polyline(points: [(0, 0), (10, 0), (10, 10), (0, 10)], closed: true)",
      "  line Offset = offset(sources: [Base], distance: 1, side: @left, closed: true, suppressTrimWarnings: false)",
      "  line A = segment(start: (20, 0), end: (30, 10))",
      "  line B = segment(start: (30, 10), end: (20, 10))",
      "  line C = segment(start: (20, 10), end: (30, 0))",
      "  line D = segment(start: (30, 0), end: (20, 0))",
      "  line Crossing = join(paths: [A, B, C, D], closed: true)",
      "}",
      "group GSet = G::*",
      "layout L {",
      "  place GSet(at: (0, 0))",
      "}",
      "svg S(layout: L, layers: [default], margin: 0)"
    ]);
    doc.document.modifiers = [{ name: "Fill", fill: { kind: "themeRole", role: "accent" }, fillOpacity: 0.5 }];
    for (const name of ["Base", "Offset", "Crossing"]) {
      doc.document.elements.find((element) => element.name === name)!.modifierNames = ["Fill"];
    }

    const evaluation = evaluationFor(doc);
    const plan = buildOutputPlan({ compiledDocument: doc, output: doc.document.svgOutputs[0], evaluation });
    expect(plan.drawables.find((drawable) => drawable.name === "Base")).toMatchObject({ fill: { colorHex: "#0f766e", opacity: 0.5 } });
    expect(plan.drawables.find((drawable) => drawable.name === "Offset")).toMatchObject({ fill: { colorHex: "#0f766e", opacity: 0.5 } });
    expect(plan.drawables.find((drawable) => drawable.name === "Crossing")).not.toHaveProperty("fill");
    expect(evaluation.warnings).toEqual(expect.arrayContaining([
      expect.objectContaining({ elementId: expect.any(String), message: expect.stringContaining("自己交差") })
    ]));
  });

  it("supports nested targets and repeated independent placements", () => {
    const doc = sourceFor([
      "nui 1",
      "namespace Outer {",
      "  namespace Inner {",
      "    point A = coordinate(x: 0, y: 0)",
      "    point B = coordinate(x: 10, y: 0)",
      "    line AB = segment(start: A, end: B)",
      "  }",
      "  group InnerSet = Inner::*",
      "}",
      "layout L {",
      "  place Outer::InnerSet(at: (0, 0))",
      "  place Outer::InnerSet(at: (100, 0))",
      "}",
      "svg S(layout: L, layers: [default])"
    ]);
    const plan = buildOutputPlan({ compiledDocument: doc, output: doc.document.svgOutputs[0], evaluation: evaluationFor(doc) });
    const lines = plan.drawables.filter((drawable) => drawable.kind === "line");
    expect(lines).toHaveLength(2);
    expect(lines.map((line) => line.start.x)).toEqual([0, 100]);
  });

  it("resolves layout and output numbers from compiled typed scalar runtime values", async () => {
    const doc = sourceFor([
      "nui 1",
      "const unit: number = 2",
      "namespace G {",
      "  line AB = segment(start: (0, 0), end: (10, 0))",
      "}",
      "group GSet = G::*",
      "layout L(scale: unit) {",
      "  place GSet(at: (unit, unit), scale: unit)",
      "}",
      "svg S(layout: L, layers: [default], margin: unit)"
    ]);
    const plan = await evaluateOutputPlan({ compiledDocument: doc, output: doc.document.svgOutputs[0] });
    expect(plan.placements[0]).toMatchObject({ scale: 2, at: { x: 2, y: 2 } });
    expect(plan.svg?.widthMm).toBe(plan.renderedBounds.width + 4);
  });

  it("normalizes typed runtime placement angles for geometry and text output", async () => {
    const doc = sourceFor([
      "nui 1",
      "const negative: number = -90",
      "const over: number = 450",
      "namespace G {",
      "  point A = coordinate(x: 0, y: 0)",
      "  point B = coordinate(x: 10, y: 0)",
      "  line AB = segment(start: A, end: B)",
      "  text Label = label(text: \"AB\", anchor: A, size: 3)",
      "}",
      "group GSet = G::*",
      "layout L {",
      "  place GSet(at: (0, 0), angle: negative)",
      "  place GSet(at: (20, 0), angle: over)",
      "}",
      "svg S(layout: L, layers: [default])"
    ]);
    const plan = await evaluateOutputPlan({ compiledDocument: doc, output: doc.document.svgOutputs[0] });

    expect(plan.placements.map((placement) => placement.angleDeg)).toEqual([270, 90]);
    const lines = plan.placements.map((placement) => {
      const line = placement.drawables.find((drawable) => drawable.kind === "line");
      if (!line || line.kind !== "line") throw new Error("missing output line");
      return line;
    });
    expect(lines[0].end.x).toBeCloseTo(0);
    expect(lines[0].end.y).toBeCloseTo(-10);
    expect(lines[1].end.x).toBeCloseTo(20);
    expect(lines[1].end.y).toBeCloseTo(10);
    const texts = plan.placements.map((placement) => {
      const text = placement.drawables.find((drawable) => drawable.kind === "text");
      if (!text || text.kind !== "text") throw new Error("missing output text");
      return text;
    });
    expect(texts.map((text) => text.rotationDeg)).toEqual([270, 90]);
  });

  it("preserves zero stroke width, fill-only geometry, and geometry bounds across closed path kinds", () => {
    const doc = sourceFor([
      "nui 1",
      "style Pattern {",
      "  width: 1px,",
      "  fill: #E8A0BF,",
      "  fillOpacity: 0.5,",
      "}",
      "style Plain {",
      "  width: 1px,",
      "}",
      "layer hidden",
      "namespace G {",
      "  line A in hidden = segment(start: (0, 0), end: (10, 0))",
      "  line B in hidden = segment(start: (10, 0), end: (10, 10))",
      "  line C in hidden = segment(start: (10, 10), end: (0, 10))",
      "  line D in hidden = segment(start: (0, 10), end: (0, 0))",
      "  line Joined [Pattern] = join(paths: [A, B, C, D], closed: true)",
      "  line Poly [Pattern] = polyline(points: [(20, 0), (30, 0), (30, 10)], closed: true)",
      "  line Base in hidden = polyline(points: [(40, 0), (50, 0), (50, 10)], closed: true)",
      "  line Offset [Pattern] = offset(sources: [Base], distance: 1, side: @right, closed: true, suppressTrimWarnings: false)",
      "  line Open [Pattern] = polyline(points: [(60, 0), (70, 0), (70, 10)], closed: false)",
      "  line StrokeOnly [Plain] = segment(start: (80, 0), end: (90, 0))",
      "}",
      "group GSet = G::*",
      "layout L {",
      "  place GSet(at: (0, 0))",
      "}",
      "svg S(layout: L, layers: [default], margin: 0)"
    ]);
    const planWith = (widthPx: number, includeFill: boolean) => {
      const compiledDocument = {
        ...doc,
        document: {
          ...doc.document,
          modifiers: doc.document.modifiers!.map((modifier) => {
            if (modifier.name === "Pattern") {
              return {
                ...modifier,
                widthPx,
                ...(includeFill ? {} : { fill: undefined, fillOpacity: undefined })
              };
            }
            return modifier.name === "Plain" ? { ...modifier, widthPx } : modifier;
          })
        }
      } as typeof doc;
      return buildOutputPlan({
        compiledDocument,
        output: compiledDocument.document.svgOutputs[0]!,
        evaluation: evaluationFor(compiledDocument)
      });
    };
    const pathNames = ["Joined", "Poly", "Offset"];
    const positiveFill = planWith(1, true);
    const zeroFill = planWith(0, true);
    const zeroNoFill = planWith(0, false);
    const find = (plan: ReturnType<typeof buildOutputPlan>, name: string) => {
      const drawable = plan.drawables.find((candidate) => candidate.name === name);
      if (!drawable || drawable.kind === "text") throw new Error(`missing path ${name}`);
      return drawable;
    };

    for (const name of pathNames) {
      expect(find(positiveFill, name)).toMatchObject({
        stroke: { widthMm: PX_TO_MM },
        fill: { colorHex: "#e8a0bf", opacity: 0.5 }
      });
      const filledZeroWidth = find(zeroFill, name);
      expect(filledZeroWidth).toMatchObject({
        stroke: { widthMm: 0 },
        fill: { colorHex: "#e8a0bf", opacity: 0.5 }
      });
      const unfilledZeroWidth = find(zeroNoFill, name);
      expect(unfilledZeroWidth.stroke.widthMm).toBe(0);
      expect(unfilledZeroWidth).not.toHaveProperty("fill");
      expect(outputDrawableBounds(filledZeroWidth)).toMatchObject({
        width: expect.any(Number),
        height: expect.any(Number)
      });
      expect(outputDrawableBounds(filledZeroWidth).width).toBeGreaterThan(0);
      expect(outputDrawableBounds(filledZeroWidth).height).toBeGreaterThan(0);
    }
    expect(find(zeroFill, "Open")).not.toHaveProperty("fill");
    expect(find(zeroNoFill, "Open")).not.toHaveProperty("fill");
    expect(zeroNoFill.drawables.map((drawable) => drawable.name)).not.toContain("A");
    expect(zeroNoFill.renderedBounds.width).toBeGreaterThan(0);
    expect(zeroNoFill.drawables.find((drawable) => drawable.name === "Joined")?.elementId)
      .toBe(positiveFill.drawables.find((drawable) => drawable.name === "Joined")?.elementId);
  });

  it("includes final stroke width and deterministic text bounds", () => {
    const doc = simpleSource(["style Heavy {", "  width: 4px,", "  color: #FF3355,", "}"], "Heavy");
    const plan = buildOutputPlan({ compiledDocument: doc, output: output(doc, "S"), evaluation: evaluationFor(doc) });
    expect(plan.renderedBounds.minX).toBeLessThan(0);
    expect(plan.renderedBounds.maxX).toBeGreaterThan(10);
    expect(plan.drawables.find((drawable) => drawable.kind === "line")).toMatchObject({
      stroke: { widthMm: 4 * PX_TO_MM, colorHex: "#ff3355" }
    });
    expect(plan.drawables.find((drawable) => drawable.kind === "text")).toBeDefined();
  });

  it.each([0, -1])("fails Output closed for Text geometry with a non-positive font size (%s)", (fontSize) => {
    const doc = sourceFor([
      "nui 1",
      "namespace G {",
      "  point A = coordinate(x: 0, y: 0)",
      "  point B = coordinate(x: 10, y: 0)",
      "  line AB = segment(start: A, end: B)",
      `  text Invalid = label(text: "invalid", anchor: A, size: ${fontSize})`,
      "}",
      "group GSet = G::*",
      "layout L {",
      "  place GSet(at: (0, 0))",
      "}",
      "svg S(layout: L, layers: [default], margin: 0)"
    ]);
    const invalid = doc.document.elements.find((element) => element.name === "Invalid")!;
    const evaluation = evaluationFor(doc);

    expect(evaluation.computedGeometry.has(invalid.id)).toBe(false);
    expect(evaluation.errors).toEqual(expect.arrayContaining([
      expect.objectContaining({ elementId: invalid.id, missingDependencyId: invalid.id })
    ]));
    expect(() => buildOutputPlan({
      compiledDocument: doc,
      output: doc.document.svgOutputs[0],
      evaluation
    })).toThrow(`Output evaluation failed: ${invalid.name} の文字サイズは0より大きい値で指定してください。`);
  });

  it("keeps a styled stroke physical across placement scales while transforming geometry", () => {
    const doc = sourceFor([
      "nui 1",
      "style Styled {",
      "  width: 1px,",
      "}",
      "namespace G {",
      "  point A = coordinate(x: 0, y: 0)",
      "  point B = coordinate(x: 10, y: 0)",
      "  line AB [Styled] = segment(start: A, end: B)",
      "}",
      "group GSet = G::*",
      "layout L {",
      "  place GSet(at: (0, 0), scale: 0.5)",
      "  place GSet(at: (0, 20), scale: 1)",
      "  place GSet(at: (0, 40), scale: 2)",
      "}",
      "svg S(layout: L, layers: [default])"
    ]);
    const plan = buildOutputPlan({ compiledDocument: doc, output: doc.document.svgOutputs[0], evaluation: evaluationFor(doc) });
    const lines = plan.placements.map((placement) => {
      const line = placement.drawables.find((drawable) => drawable.kind === "line");
      if (!line || line.kind !== "line") throw new Error("missing styled output line");
      return line;
    });

    expect(lines.map((line) => Math.hypot(line.end.x - line.start.x, line.end.y - line.start.y))).toEqual([5, 10, 20]);
    for (const line of lines) {
      expect(line.stroke.widthMm).toBeCloseTo(PX_TO_MM);
      const bounds = outputDrawableBounds(line);
      const length = Math.hypot(line.end.x - line.start.x, line.end.y - line.start.y);
      expect(bounds.width).toBeCloseTo(length + PX_TO_MM);
      expect(bounds.height).toBeCloseTo(PX_TO_MM);
    }
  });

  it("keeps an empty layout empty and inflates populated SVG bounds by margin", () => {
    const doc = sourceFor([
      "nui 1",
      "layout Empty {",
      "}",
      "svg S(layout: Empty, layers: [default], margin: 5)"
    ]);
    const empty = buildOutputPlan({ compiledDocument: doc, output: doc.document.svgOutputs[0], evaluation: evaluationFor(doc) });
    expect(empty.empty).toBe(true);
    expect(empty.drawables).toEqual([]);
    expect(empty.svg).toMatchObject({ widthMm: 0, heightMm: 0 });

    const populated = simpleSource();
    const plan = buildOutputPlan({ compiledDocument: populated, output: output(populated, "S"), evaluation: evaluationFor(populated) });
    const svg = plan.svg!;
    expect(svg.widthMm).toBe(plan.renderedBounds.width + 10);
    expect(svg.heightMm).toBe(plan.renderedBounds.height + 10);
    expect(svg.viewBox).toEqual({ x: 0, y: 0, width: svg.widthMm, height: svg.heightMm });
  });

  it("starts print pagination at the fixed usable origin and counts positive extents", () => {
    const doc = sourceFor([
      "nui 1",
      "namespace G {",
      "  line Remote = segment(start: (500, 50), end: (1000, 50))",
      "}",
      "group GSet = G::*",
      "layout L {",
      "  place GSet(at: (0, 0))",
      "}",
      "print P(layout: L, layers: [default], paper: a4, orientation: portrait, overlap: 10)"
    ]);
    const plan = buildOutputPlan({
      compiledDocument: doc,
      output: doc.document.printOutputs[0]!,
      evaluation: evaluationFor(doc)
    });

    // The line reaches x=1000 mm, so six 190 mm strides are needed. These
    // expectations are derived from the authored coordinates and A4 dimensions.
    expect(plan.renderedBounds.minX).toBeGreaterThan(0);
    expect(plan.print).toMatchObject({ strideXmm: 190, strideYmm: 277, columns: 6, rows: 1 });
    expect(plan.print!.pages).toHaveLength(6);
    expect(plan.print!.pages[0]!.origin).toEqual({ x: -10, y: -10 });
    expect(plan.print!.pages[1]!.origin).toEqual({ x: 180, y: -10 });
  });

  it("computes physical first-page areas, strides, and page counts for every A4/A3 orientation", () => {
    const cases = [
      { paper: "a4", orientation: "portrait", paperWidthMm: 210, paperHeightMm: 297, columns: 4, rows: 2 },
      { paper: "a4", orientation: "landscape", paperWidthMm: 297, paperHeightMm: 210, columns: 3, rows: 3 },
      { paper: "a3", orientation: "portrait", paperWidthMm: 297, paperHeightMm: 420, columns: 3, rows: 2 },
      { paper: "a3", orientation: "landscape", paperWidthMm: 420, paperHeightMm: 297, columns: 2, rows: 2 }
    ] as const;

    for (const testCase of cases) {
      const doc = sourceFor([
        "nui 1",
        "namespace G {",
        "  line Large = segment(start: (0, 0), end: (650, 500))",
        "}",
        "group GSet = G::*",
        "layout L {",
        "  place GSet(at: (0, 0))",
        "}",
        `print P(layout: L, layers: [default], paper: ${testCase.paper}, orientation: ${testCase.orientation}, overlap: 10)`
      ]);
      const plan = buildOutputPlan({ compiledDocument: doc, output: doc.document.printOutputs[0], evaluation: evaluationFor(doc) });
      const print = plan.print!;
      const usableWidthMm = testCase.paperWidthMm - 20;
      const usableHeightMm = testCase.paperHeightMm - 20;
      const strideXmm = usableWidthMm;
      const strideYmm = usableHeightMm;
      const expectedColumns = testCase.columns;
      const expectedRows = testCase.rows;

      expect(print).toMatchObject({
        paperWidthMm: testCase.paperWidthMm,
        paperHeightMm: testCase.paperHeightMm,
        strideXmm,
        strideYmm,
        columns: expectedColumns,
        rows: expectedRows
      });
      expect(expectedColumns).toBe(testCase.columns);
      expect(expectedRows).toBe(testCase.rows);
      expect(print.pages).toHaveLength(expectedColumns * expectedRows);
      expect(plan.rustPayload).toMatchObject({ overlapMm: 10, stride: { x: strideXmm, y: strideYmm } });
      expect(plan.rustPayload).not.toHaveProperty("marginMm");
      expect(plan.rustPayload).not.toHaveProperty("stride.xMm");
      expect(plan.rustPayload).not.toHaveProperty("stride.yMm");
      expect(print.pages.map((page) => page.index)).toEqual(print.pages.map((_, index) => index));
      expect(print.pages[0].origin).toEqual({ x: -10, y: -10 });
      if (testCase.columns > 1) {
        const first = print.pages[0];
        const adjacent = print.pages[1];
        expect(adjacent.origin.x).toBe(strideXmm - 10);
        expect(adjacent.origin.x - first.origin.x).toBe(strideXmm);
        expect(first.origin.x + testCase.paperWidthMm - adjacent.origin.x).toBe(20);
      }
      if (testCase.rows > 1) {
        const first = print.pages[0];
        const adjacent = print.pages[testCase.columns];
        expect(adjacent.origin.y).toBe(strideYmm - 10);
        expect(adjacent.origin.y - first.origin.y).toBe(strideYmm);
        expect(first.origin.y + testCase.paperHeightMm - adjacent.origin.y).toBe(20);
      }
    }
  });

  it("emits unique matching labels, resolved centers, and rotated shrink-to-fit guides", () => {
    const doc = sourceFor([
      "nui 1",
      "namespace G {",
      "  line Large = segment(start: (0, 0), end: (2500, 2500))",
      "}",
      "group GSet = G::*",
      "layout L {",
      "  place GSet(at: (0, 0))",
      "}",
      "print P(layout: L, layers: [default], paper: a4, overlap: 1)"
    ]);
    const plan = buildOutputPlan({ compiledDocument: doc, output: doc.document.printOutputs[0], evaluation: evaluationFor(doc) });
    const guides = plan.print!.pages.flatMap((page) => page.guides);
    expect(guides.some((guide) => guide.label?.text === "10")).toBe(true);
    expect(guides.some((guide) => guide.label?.text === "AA")).toBe(true);
    expect(guides.filter((guide) => guide.label && guide.axis === "vertical").every((guide) => guide.label!.rotationDeg === 90)).toBe(true);
    expect(guides.filter((guide) => guide.label && guide.axis === "horizontal").every((guide) => guide.label!.rotationDeg === 0)).toBe(true);
    expect(new Set(guides.filter((guide) => guide.axis === "vertical").map((guide) => guide.positionMm))).toEqual(new Set([1, 209]));
    expect(new Set(guides.filter((guide) => guide.axis === "horizontal").map((guide) => guide.positionMm))).toEqual(new Set([1, 296]));
    const verticalPairs = new Map<string, string[]>();
    const horizontalPairs = new Map<string, string[]>();
    for (const page of plan.print!.pages) {
      for (const guide of page.guides) {
        if (!guide.label) continue;
        if (guide.axis === "vertical") {
          const boundary = guide.positionMm === plan.print!.overlapMm ? page.column - 1 : page.column;
          const key = `${page.row}:${boundary}`;
          verticalPairs.set(key, [...(verticalPairs.get(key) ?? []), guide.label.text]);
        } else {
          const boundary = guide.positionMm === plan.print!.overlapMm ? page.row - 1 : page.row;
          const key = `${boundary}:${page.column}`;
          horizontalPairs.set(key, [...(horizontalPairs.get(key) ?? []), guide.label.text]);
        }
      }
    }
    expect([...verticalPairs.values()].every((labels) => labels.length === 2 && labels[0] === labels[1])).toBe(true);
    expect([...horizontalPairs.values()].every((labels) => labels.length === 2 && labels[0] === labels[1])).toBe(true);
    expect(new Set([...verticalPairs.values(), ...horizontalPairs.values()].map(([label]) => label)).size).toBe(verticalPairs.size + horizontalPairs.size);
    expect(verticalPairs.get("0:0")).toEqual(["1", "1"]);
    expect(verticalPairs.get("1:0")).toEqual([`${plan.print!.columns - 1 + 1}`, `${plan.print!.columns - 1 + 1}`]);
    expect(guides.filter((guide) => guide.label).every((guide) => guide.label!.fontSizeMm <= 3)).toBe(true);
    expect(guides.every((guide) => {
      if (!guide.label) return true;
      if (guide.axis === "vertical") {
        const expectedX = guide.positionMm === plan.print!.overlapMm
          ? plan.print!.overlapMm / 2
          : plan.print!.paperWidthMm - plan.print!.overlapMm / 2;
        return guide.label.center.x === expectedX && guide.label.center.y === plan.print!.paperHeightMm / 2;
      }
      const expectedY = guide.positionMm === plan.print!.overlapMm
        ? plan.print!.overlapMm / 2
        : plan.print!.paperHeightMm - plan.print!.overlapMm / 2;
      return guide.label.center.x === plan.print!.paperWidthMm / 2 && guide.label.center.y === expectedY;
    })).toBe(true);
    for (const page of plan.print!.pages) {
      expect(page.guides).toHaveLength(4);
      const left = page.guides.find((guide) => guide.axis === "vertical" && guide.positionMm === 1)!;
      const right = page.guides.find((guide) => guide.axis === "vertical" && guide.positionMm === 209)!;
      const bottom = page.guides.find((guide) => guide.axis === "horizontal" && guide.positionMm === 1)!;
      const top = page.guides.find((guide) => guide.axis === "horizontal" && guide.positionMm === 296)!;
      expect(left.label !== undefined).toBe(page.column > 0);
      expect(right.label !== undefined).toBe(page.column < plan.print!.columns - 1);
      expect(bottom.label !== undefined).toBe(page.row > 0);
      expect(top.label !== undefined).toBe(page.row < plan.print!.rows - 1);
      if (page.column < plan.print!.columns - 1) {
        const adjacent = plan.print!.pages.find((candidate) => candidate.column === page.column + 1 && candidate.row === page.row)!;
        const adjacentLeft = adjacent.guides.find((guide) => guide.axis === "vertical" && guide.positionMm === 1)!;
        expect(page.origin.x + right.positionMm).toBeCloseTo(adjacent.origin.x + adjacentLeft.positionMm);
        expect(right.label?.text).toBe(adjacentLeft.label?.text);
      }
      if (page.row < plan.print!.rows - 1) {
        const adjacent = plan.print!.pages.find((candidate) => candidate.column === page.column && candidate.row === page.row + 1)!;
        const adjacentBottom = adjacent.guides.find((guide) => guide.axis === "horizontal" && guide.positionMm === 1)!;
        expect(page.origin.y + top.positionMm).toBeCloseTo(adjacent.origin.y + adjacentBottom.positionMm);
        expect(top.label?.text).toBe(adjacentBottom.label?.text);
      }
    }
  });

  it("keeps a long joining label inside the physical overlap strip", () => {
    const overlapMm = 1.99;
    const paperWidthMm = 297;
    const paperHeightMm = 420;
    const doc = sourceFor([
      "nui 1",
      "namespace G {",
      "  line Large = segment(start: (0, 0), end: (2.3, 500))",
      "}",
      "group GSet = G::*",
      "layout L {",
      "  place GSet(at: (0, 0))",
      "}",
      `print P(layout: L, layers: [default], paper: a3, orientation: portrait, overlap: ${overlapMm})`
    ]);
    const plan = buildOutputPlan({ compiledDocument: doc, output: doc.document.printOutputs[0], evaluation: evaluationFor(doc) });
    const guide = plan.print!.pages
      .flatMap((page) => page.guides)
      .find((candidate) => candidate.axis === "horizontal" && candidate.label);
    if (!guide) throw new Error("missing long horizontal joining label");
    if (!guide.label) throw new Error("missing joining label metadata");

    const relativeBounds = outputDrawableBounds({
      kind: "text",
      elementId: "joining-label",
      name: guide.label.text,
      text: guide.label.text,
      anchor: { x: 0, y: 0 },
      fontSizeMm: guide.label.fontSizeMm,
      widthMm: guide.label.widthMm,
      lineWidthsMm: [guide.label.widthMm],
      lineAdvancesMm: [guide.label.advancesMm],
      lineClusterLengths: [Array.from(guide.label.text, () => 1)],
      lineHeightMm: guide.label.fontSizeMm * OUTPUT_TEXT_LINE_HEIGHT,
      rotationDeg: guide.label.rotationDeg,
      mirrorX: false,
      colorHex: OUTPUT_PALETTE.foreground
    });
    const centeredAnchor = {
      x: guide.label.center.x - (relativeBounds.minX + relativeBounds.maxX) / 2,
      y: guide.label.center.y - (relativeBounds.minY + relativeBounds.maxY) / 2
    };
    const absoluteBounds = {
      minX: relativeBounds.minX + centeredAnchor.x,
      minY: relativeBounds.minY + centeredAnchor.y,
      maxX: relativeBounds.maxX + centeredAnchor.x,
      maxY: relativeBounds.maxY + centeredAnchor.y
    };
    const stripMinY = guide.positionMm === overlapMm
      ? 0
      : paperHeightMm - overlapMm;

    expect(absoluteBounds.minX).toBeGreaterThanOrEqual(-1e-9);
    expect(absoluteBounds.maxX).toBeLessThanOrEqual(paperWidthMm + 1e-9);
    expect(absoluteBounds.minY).toBeGreaterThanOrEqual(stripMinY - 1e-9);
    expect(absoluteBounds.maxY).toBeLessThanOrEqual(stripMinY + overlapMm + 1e-9);
  });

  it("counts pages from exact geometric bounds while retaining stroke-inclusive rendered bounds", () => {
    const exact = printPlanForLine({ x: 0, y: 0 }, { x: 190, y: 277 });
    expect(exact.renderedBounds.maxX).toBeGreaterThan(190);
    expect(exact.renderedBounds.maxY).toBeGreaterThan(277);
    expect(exact.print).toMatchObject({ columns: 1, rows: 1, strideXmm: 190, strideYmm: 277 });
    expect(exact.print?.pages).toHaveLength(1);

    const below = printPlanForLine({ x: 0, y: 0 }, { x: 190 - 0.001, y: 277 - 0.001 });
    expect(below.drawables[0]).toMatchObject({ end: { x: 189.999, y: 276.999 } });
    expect(below.print).toMatchObject({ columns: 1, rows: 1 });

    const above = printPlanForLine({ x: 0, y: 0 }, { x: 190 + 0.001, y: 277 + 0.001 });
    expect(above.drawables[0]).toMatchObject({ end: { x: 190.001, y: 277.001 } });
    expect(above.renderedBounds.maxX).toBeGreaterThan(190.001);
    expect(above.renderedBounds.maxY).toBeGreaterThan(277.001);
    expect(above.print).toMatchObject({ columns: 2, rows: 2, strideXmm: 190, strideYmm: 277 });
    expect(above.print?.pages).toHaveLength(4);
    expect(above.print!.pages[1].origin.x - above.print!.pages[0].origin.x).toBe(190);
    expect(above.print!.pages[2].origin.y - above.print!.pages[0].origin.y).toBe(277);
  });

  it("counts each positive axis at first and second stride boundaries with a 0.001 mm crossing oracle", () => {
    for (const [maximum, expectedColumns] of [
      [189.999, 1], [190, 1], [190.001, 2],
      [379.999, 2], [380, 2], [380.001, 3]
    ] as const) {
      const plan = printPlanForLine({ x: 0, y: 0 }, { x: maximum, y: 0 });
      expect(plan.print?.columns, `x=${maximum}`).toBe(expectedColumns);
      expect(plan.print?.rows, `x=${maximum}`).toBe(1);
    }
    for (const [maximum, expectedRows] of [
      [276.999, 1], [277, 1], [277.001, 2],
      [553.999, 2], [554, 2], [554.001, 3]
    ] as const) {
      const plan = printPlanForLine({ x: 0, y: 0 }, { x: 0, y: maximum });
      expect(plan.print?.rows, `y=${maximum}`).toBe(expectedRows);
      expect(plan.print?.columns, `y=${maximum}`).toBe(1);
    }

    const secondCorner = printPlanForLine({ x: 0, y: 0 }, { x: 380, y: 554 });
    expect(secondCorner.print).toMatchObject({ columns: 2, rows: 2 });
    expect(secondCorner.print?.pages.map(({ column, row, origin }) => ({ column, row, origin }))).toEqual([
      { column: 0, row: 0, origin: { x: -10, y: -10 } },
      { column: 1, row: 0, origin: { x: 180, y: -10 } },
      { column: 0, row: 1, origin: { x: -10, y: 267 } },
      { column: 1, row: 1, origin: { x: 180, y: 267 } }
    ]);
    expect(printPlanForLine({ x: 0, y: 0 }, { x: 380.001, y: 554.001 }).print)
      .toMatchObject({ columns: 3, rows: 3 });
  });

  it("absorbs rotation-scale rounding at exact boundaries without absorbing real crossings", () => {
    const doc = sourceFor([
      "nui 1",
      "namespace G {",
      "  line Exact = segment(start: (0, 0), end: (190, 277))",
      "}",
      "group GSet = G::*",
      "layout L {",
      "  place GSet(at: (0, 0), scale: 1, angle: 360, mirror: false)",
      "}",
      "print P(layout: L, layers: [default], paper: a4, overlap: 10)"
    ]);
    const rotated = buildOutputPlan({
      compiledDocument: doc,
      output: doc.document.printOutputs[0]!,
      evaluation: evaluationFor(doc)
    });

    const rotatedEnd = rotated.drawables[0];
    if (!rotatedEnd || rotatedEnd.kind !== "line") throw new Error("missing rotated line");
    expect(rotatedEnd.end.x).toBeCloseTo(190, 12);
    expect(rotatedEnd.end.y).toBeCloseTo(277, 12);
    expect(rotated.print).toMatchObject({ columns: 1, rows: 1 });
    expect(rotated.print?.pages).toHaveLength(1);
    expect(printPlanForLine({ x: 0, y: 0 }, { x: 190.001, y: 277 }).print)
      .toMatchObject({ columns: 2, rows: 1 });
    expect(printPlanForLine({ x: 0, y: 0 }, { x: 190, y: 277.001 }).print)
      .toMatchObject({ columns: 1, rows: 2 });
  });

  it("uses the resolved paper dimensions and configured overlap for page thresholds", () => {
    const cases = [
      { paper: "a4", orientation: "portrait", overlap: 0, x: 210, y: 297 },
      { paper: "a4", orientation: "landscape", overlap: 10, x: 277, y: 190 },
      { paper: "a3", orientation: "portrait", overlap: 10, x: 277, y: 400 },
      { paper: "a3", orientation: "landscape", overlap: 10, x: 400, y: 277 },
      { paper: "a4", orientation: "portrait", overlap: 5, x: 200, y: 287 }
    ] as const;

    for (const testCase of cases) {
      const exact = printPlanForLine(
        { x: 0, y: 0 }, { x: testCase.x, y: testCase.y },
        testCase.overlap, testCase.paper, testCase.orientation
      );
      expect(exact.print).toMatchObject({ columns: 1, rows: 1 });
      const crossed = printPlanForLine(
        { x: 0, y: 0 }, { x: testCase.x + 0.001, y: testCase.y + 0.001 },
        testCase.overlap, testCase.paper, testCase.orientation
      );
      expect(crossed.print, `${testCase.paper} ${testCase.orientation} overlap ${testCase.overlap}`)
        .toMatchObject({ columns: 2, rows: 2 });
    }
  });

  it("uses exact curve and composite-path extrema, not control-point or stroke bounds, for pages", () => {
    const doc = sourceFor([
      "nui 1",
      "namespace G {",
      "  curve Overshoot = bezier(start: (0, 0), end: (10, 0), startAngle: 0, startLength: 200, endAngle: 180, endLength: 200)",
      "  line Composite = polyline(points: [(180, 0), (190, 10)], closed: false)",
      "  arc Quarter = arc(center: (20, 20), radius: 5, start: 0, end: 90, direction: @counterclockwise)",
      "  point A = coordinate(x: 30, y: 30)",
      "  text Label = label(text: \"P\", anchor: A, size: 10)",
      "}",
      "group GSet = G::*",
      "layout L {",
      "  place GSet(at: (0, 0))",
      "}",
      "print P(layout: L, layers: [default], paper: a4, overlap: 10)"
    ]);
    const plan = buildOutputPlan({
      compiledDocument: doc,
      output: doc.document.printOutputs[0]!,
      evaluation: evaluationFor(doc)
    });
    const curve = plan.drawables.find((drawable) => drawable.name === "Overshoot");
    const composite = plan.drawables.find((drawable) => drawable.name === "Composite");
    if (!curve || curve.kind !== "bezier" || !composite) throw new Error("missing curve or composite path");

    expect(curve.control1.x).toBeGreaterThan(190);
    expect(curve.control2.x).toBeGreaterThan(190);
    expect(outputDrawableBounds(curve).maxX).toBeLessThan(190);
    expect(outputDrawableBounds(composite).maxX).toBeGreaterThan(190);
    expect(plan.drawables.map(({ kind }) => kind)).toEqual(["bezier", "polyline", "arc", "text"]);
    expect(plan.print).toMatchObject({ columns: 1, rows: 1 });
    expect(plan.print?.pages).toHaveLength(1);
  });

  it("counts the final transformed drawables from every selected placement", () => {
    const doc = sourceFor([
      "nui 1",
      "namespace G {",
      "  line L = segment(start: (0, 0), end: (10, 0))",
      "}",
      "group GSet = G::*",
      "layout Sheet {",
      "  place GSet(at: (180, 0), scale: 2, angle: 90, mirror: true)",
      "  place GSet(at: (0, 554), scale: 2, angle: 0, mirror: true)",
      "}",
      "print P(layout: Sheet, layers: [default], paper: a4, overlap: 10)"
    ]);
    const plan = buildOutputPlan({
      compiledDocument: doc,
      output: doc.document.printOutputs[0]!,
      evaluation: evaluationFor(doc)
    });
    const lines = plan.drawables.filter((drawable) => drawable.kind === "line");
    if (lines.length !== 2 || lines.some((line) => line.kind !== "line")) throw new Error("missing placed lines");
    const transformedLines = lines as Extract<OutputDrawable, { kind: "line" }>[];

    expect(transformedLines[0]!.start).toEqual({ x: 180, y: 0 });
    expect(transformedLines[0]!.end.x).toBeCloseTo(180, 12);
    expect(transformedLines[0]!.end.y).toBeCloseTo(-20, 12);
    expect(transformedLines[1]!.start).toEqual({ x: 0, y: 554 });
    expect(transformedLines[1]!.end).toEqual({ x: -20, y: 554 });
    expect(plan.renderedBounds.maxY).toBeGreaterThan(554);
    expect(plan.print).toMatchObject({ columns: 1, rows: 2, warning: { kind: "physical-paper-overflow" } });
    expect(plan.print?.pages.map(({ origin }) => origin)).toEqual([
      { x: -10, y: -10 },
      { x: -10, y: 267 }
    ]);
  });

  it("counts pages from the selected line's geometric endpoint at the usable-area boundary", () => {
    const plan = printPlanForLine({ x: 0, y: 0 }, { x: 190, y: 277 });

    // Independent oracle: a 190 x 277 mm usable area contains geometry whose
    // geometric maximum is exactly (190, 277), so the fixed-origin grid is 1x1.
    expect(plan.drawables[0]).toMatchObject({ end: { x: 190, y: 277 } });
    expect(plan.print).toMatchObject({ columns: 1, rows: 1, strideXmm: 190, strideYmm: 277 });
    expect(plan.print?.pages.map(({ origin }) => origin)).toEqual([{ x: -10, y: -10 }]);

    // Rendering still includes the default 1 px stroke on each side.
    expect(plan.renderedBounds.maxX).toBeGreaterThan(190);
    expect(plan.renderedBounds.maxY).toBeGreaterThan(277);
  });

  it("does not warn when negative rendered bounds remain inside the physical sheet", () => {
    const plan = printPlanForLine({ x: -5, y: -5 }, { x: 10, y: 10 });

    // Independent A4 / overlap=10 physical rectangle: X=[-10, 200], Y=[-10, 287].
    expect(plan.renderedBounds.minX).toBeGreaterThan(-10);
    expect(plan.renderedBounds.minY).toBeGreaterThan(-10);
    expect(plan.print).toMatchObject({ columns: 1, rows: 1, warning: null });
    expect(plan.print?.pages.map(({ origin }) => origin)).toEqual([{ x: -10, y: -10 }]);
  });

  it("keeps one fixed-origin page for negative geometry and warns only beyond the physical grid", () => {
    const negativeOnly = printPlanForLine({ x: -8, y: -8 }, { x: -2, y: -2 });
    expect(negativeOnly.empty).toBe(false);
    expect(negativeOnly.print).toMatchObject({ columns: 1, rows: 1, warning: null });
    expect(negativeOnly.print!.pages).toHaveLength(1);
    expect(negativeOnly.print!.pages[0]!.origin).toEqual({ x: -10, y: -10 });
    expect(negativeOnly.drawables[0]).toMatchObject({ start: { x: -8, y: -8 }, end: { x: -2, y: -2 } });
    expect(negativeOnly.rustPayload).not.toHaveProperty("warning");

    const mixed = printPlanForLine({ x: -50, y: -60 }, { x: 200, y: 300 });
    expect(mixed.print).toMatchObject({ columns: 2, rows: 2, warning: { kind: "physical-paper-overflow" } });
    expect(mixed.print!.pages.map((page) => page.origin)).toEqual([
      { x: -10, y: -10 }, { x: 180, y: -10 }, { x: -10, y: 267 }, { x: 180, y: 267 }
    ]);

    const allOffPaper = printPlanForLine({ x: -30, y: -30 }, { x: -20, y: -20 });
    expect(allOffPaper.empty).toBe(false);
    expect(allOffPaper.drawables).toHaveLength(1);
    expect(allOffPaper.print).toMatchObject({ columns: 1, rows: 1, pages: [{ origin: { x: -10, y: -10 } }] });
    expect(allOffPaper.print?.warning).toEqual({ kind: "physical-paper-overflow" });

    const emptyDoc = sourceFor([
      "nui 1",
      "namespace Empty {",
      "}",
      "group EmptySet = Empty::*",
      "layout L {",
      "  place EmptySet(at: (0, 0))",
      "}",
      "print P(layout: L, layers: [default], paper: a4, overlap: 10)"
    ]);
    const empty = buildOutputPlan({
      compiledDocument: emptyDoc,
      output: emptyDoc.document.printOutputs[0]!,
      evaluation: evaluationFor(emptyDoc)
    });
    expect(empty).toMatchObject({ empty: true, drawables: [], print: { columns: 0, rows: 0, pages: [], warning: null } });
  });

  it("warns only when rendered bounds exceed any edge of the physical paper", () => {
    const halfStroke = 100 * PX_TO_MM / 2;
    for (const overlap of [0, 5, 10]) {
      const cases = [
        { edge: "left", boundary: -overlap, direction: "minimum-x" },
        { edge: "bottom", boundary: -overlap, direction: "minimum-y" },
        { edge: "right", boundary: 210 - overlap, direction: "maximum-x" },
        { edge: "top", boundary: 297 - overlap, direction: "maximum-y" }
      ] as const;

      for (const testCase of cases) {
        const make = (edgeOffsetMm: number) => {
          const minSide = testCase.direction === "minimum-x" || testCase.direction === "minimum-y";
          const edgeCoordinate = testCase.boundary + edgeOffsetMm;
          const geometricCoordinate = edgeCoordinate + (minSide ? halfStroke : -halfStroke);
          const start = testCase.direction === "minimum-x"
            ? { x: geometricCoordinate, y: 20 }
            : testCase.direction === "minimum-y"
              ? { x: 20, y: geometricCoordinate }
              : testCase.direction === "maximum-x"
                ? { x: geometricCoordinate - 10, y: 20 }
                : { x: 20, y: geometricCoordinate - 10 };
          const end = testCase.direction === "minimum-x"
            ? { x: geometricCoordinate + 10, y: 20 }
            : testCase.direction === "minimum-y"
              ? { x: 20, y: geometricCoordinate + 10 }
              : testCase.direction === "maximum-x"
                ? { x: geometricCoordinate, y: 20 }
                : { x: 20, y: geometricCoordinate };
          return printPlanForLine(start, end, overlap, "a4", "portrait", 100);
        };
        const inside = make(testCase.direction.startsWith("minimum") ? 0.001 : -0.001);
        const atEdge = make(0);
        const outside = make(testCase.direction.startsWith("minimum") ? -0.001 : 0.001);
        expect(inside.print?.warning, `${overlap} mm ${testCase.edge} inside edge`).toBeNull();
        expect(atEdge.print?.warning, `${overlap} mm ${testCase.edge} exact edge contact`).toBeNull();
        expect(outside.print?.warning, `${overlap} mm ${testCase.edge} outside edge`)
          .toEqual({ kind: "physical-paper-overflow" });
        expect(outside.print).toMatchObject({ columns: 1, rows: 1 });
      }
    }

    const halfHeavyStroke = 100 * PX_TO_MM / 2;
    const strokeOnlyOverflow = printPlanForLine(
      { x: 0, y: 20 }, { x: 210, y: 20 }, 0, "a4", "portrait", 100
    );
    expect(strokeOnlyOverflow).toMatchObject({
      print: { columns: 1, rows: 1, warning: { kind: "physical-paper-overflow" } }
    });
    expect(strokeOnlyOverflow.renderedBounds.maxX).toBeGreaterThan(210);
    expect(strokeOnlyOverflow.renderedBounds.maxX - 210).toBeCloseTo(halfHeavyStroke, 10);
  });

  it("checks the outer physical edge of a multi-page grid and accepts internal overlap strips", () => {
    const halfStroke = 100 * PX_TO_MM / 2;
    const twoColumnPhysicalMax = 2 * 190 + 10;
    const twoRowPhysicalMax = 2 * 277 + 10;
    const rightAtEdge = printPlanForLine(
      { x: twoColumnPhysicalMax - halfStroke - 10, y: 20 },
      { x: twoColumnPhysicalMax - halfStroke, y: 20 },
      10, "a4", "portrait", 100
    );
    const rightOutside = printPlanForLine(
      { x: twoColumnPhysicalMax - halfStroke - 10 + 0.001, y: 20 },
      { x: twoColumnPhysicalMax - halfStroke + 0.001, y: 20 },
      10, "a4", "portrait", 100
    );
    const topAtEdge = printPlanForLine(
      { x: 20, y: twoRowPhysicalMax - halfStroke - 10 },
      { x: 20, y: twoRowPhysicalMax - halfStroke },
      10, "a4", "portrait", 100
    );
    const topOutside = printPlanForLine(
      { x: 20, y: twoRowPhysicalMax - halfStroke - 10 + 0.001 },
      { x: 20, y: twoRowPhysicalMax - halfStroke + 0.001 },
      10, "a4", "portrait", 100
    );
    expect(rightAtEdge.print).toMatchObject({ columns: 2, rows: 1, warning: null });
    expect(rightOutside.print).toMatchObject({ columns: 2, rows: 1, warning: { kind: "physical-paper-overflow" } });
    expect(topAtEdge.print).toMatchObject({ columns: 1, rows: 2, warning: null });
    expect(topOutside.print).toMatchObject({ columns: 1, rows: 2, warning: { kind: "physical-paper-overflow" } });

    const verticalOverlapStrip = printPlanForLine({ x: 190, y: 20 }, { x: 205, y: 20 });
    const horizontalOverlapStrip = printPlanForLine({ x: 20, y: 280 }, { x: 20, y: 290 });
    expect(verticalOverlapStrip.print).toMatchObject({ columns: 2, rows: 1, warning: null });
    expect(horizontalOverlapStrip.print).toMatchObject({ columns: 1, rows: 2, warning: null });
  });

  it("#2416 warns for background overflow without adding print pages", () => {
    const source = (paint: string) => [
      "nui 1", "style Back {", `  background: ${paint},`, "}",
      "namespace G {",
      '  text T[Back] = label(text: "P", anchor: (-9, 20), size: 8)',
      "}",
      "group GSet = G::*",
      "layout L {", "  place GSet(at: (0, 0))", "}",
      "print P(layout: L, layers: [default], paper: a4, overlap: 10)",
      "svg S(layout: L, layers: [default], margin: 0)"
    ];
    const doc = sourceFor(source("#333333"));
    const bare = sourceFor(source("none"));
    const printed = buildOutputPlan({ compiledDocument: doc, output: doc.document.printOutputs[0]!, evaluation: evaluationFor(doc) });
    const unpainted = buildOutputPlan({ compiledDocument: bare, output: bare.document.printOutputs[0]!, evaluation: evaluationFor(bare) });
    const vector = buildOutputPlan({ compiledDocument: doc, output: doc.document.svgOutputs[0]!, evaluation: evaluationFor(doc) });
    expect(unpainted.print).toMatchObject({columns:1,rows:1,warning:null});
    expect(printed.print).toMatchObject({columns:1,rows:1,warning:{kind:"physical-paper-overflow"}});
    expect(printed.print?.pages.map(page => page.origin)).toEqual(unpainted.print?.pages.map(page => page.origin));
    expect(printed.renderedBounds.minX).toBe(-11);
    expect(vector.renderedBounds.minX).toBe(-11);
    expect(vector.svg?.viewBox).toEqual({x:0,y:0,width:12,height:12});
  });

  it("uses existing text bounds for print extent and physical-paper warnings", () => {
    const makeTextPlan = (anchorX: number) => {
      const doc = sourceFor([
        "nui 1",
        "namespace G {",
        `  point A = coordinate(x: ${anchorX}, y: 20)`,
        "  text Label = label(text: \"P\", anchor: A, size: 10)",
        "}",
        "group GSet = G::*",
        "layout L {",
        "  place GSet(at: (0, 0))",
        "}",
        "print P(layout: L, layers: [default], paper: a4, overlap: 10)"
      ]);
      return buildOutputPlan({
        compiledDocument: doc,
        output: doc.document.printOutputs[0]!,
        evaluation: evaluationFor(doc)
      });
    };
    const touching = makeTextPlan(-10);
    const outside = makeTextPlan(-10.001);
    expect(touching.drawables).toEqual([expect.objectContaining({ kind: "text", anchor: { x: -10, y: 12 } })]);
    expect(touching.renderedBounds.minX).toBe(-10);
    expect(touching.print).toMatchObject({ columns: 1, rows: 1, warning: null });
    expect(outside.renderedBounds.minX).toBeCloseTo(-10.001, 10);
    expect(outside.print).toMatchObject({ columns: 1, rows: 1, warning: { kind: "physical-paper-overflow" } });
  });

  it("does not warn for negative unselected drawables or translate origins when overlap changes", () => {
    const doc = sourceFor([
      "nui 1",
      "layer selected",
      "layer ignored",
      "namespace G {",
      "  line Good in selected = segment(start: (1, 1), end: (20, 20))",
      "  line OffSheet in ignored = segment(start: (-30, -30), end: (-20, -20))",
      "}",
      "group GSet = G::*",
      "layout L {",
      "  place GSet(at: (0, 0))",
      "}",
      "print P(layout: L, layers: [selected], paper: a4, overlap: 10)"
    ]);
    const selected = buildOutputPlan({
      compiledDocument: doc,
      output: doc.document.printOutputs[0]!,
      evaluation: evaluationFor(doc)
    });
    expect(selected.drawables.map(({ name }) => name)).toEqual(["Good"]);
    expect(selected.print?.warning).toBeNull();
    expect(selected.print?.pages[0]?.origin).toEqual({ x: -10, y: -10 });

    const noOverlap = printPlanForLine({ x: 300, y: 100 }, { x: 400, y: 200 }, 0);
    const withOverlap = printPlanForLine({ x: 300, y: 100 }, { x: 400, y: 200 }, 10);
    expect(noOverlap.print).toMatchObject({ strideXmm: 210, strideYmm: 297, warning: null });
    expect(withOverlap.print).toMatchObject({ strideXmm: 190, strideYmm: 277, warning: null });
    expect(noOverlap.print!.pages[0]!.origin).toEqual({ x: 0, y: 0 });
    expect(withOverlap.print!.pages[0]!.origin).toEqual({ x: -10, y: -10 });
  });

  it("emits no joining guides or labels when physical overlap is zero", () => {
    const doc = sourceFor([
      "nui 1",
      "namespace G {",
      "  line Large = segment(start: (0, 0), end: (500, 500))",
      "}",
      "group GSet = G::*",
      "layout L {",
      "  place GSet(at: (0, 0))",
      "}",
      "print P(layout: L, layers: [default], paper: a4, overlap: 0)"
    ]);
    const plan = buildOutputPlan({ compiledDocument: doc, output: doc.document.printOutputs[0], evaluation: evaluationFor(doc) });
    expect(plan.print!.pages.length).toBeGreaterThan(1);
    expect(plan.print).toMatchObject({ strideXmm: 210, strideYmm: 297 });
    expect(plan.print!.pages.every((page) => page.guides.length === 0)).toBe(true);
  });

  it("owns the fixed output palette and preserves fixed style colors", () => {
    expect(OUTPUT_PALETTE).toEqual({
      foreground: "#31322f",
      muted: "#53564f",
      accent: "#0f766e",
      info: "#2563eb",
      warning: "#73320d",
      error: "#b91c1c"
    });
    const doc = simpleSource(["style Fixed {", "  color: #Ab12Ef,", "}"], "Fixed");
    const line = doc.document.elements.find((element) => element.name === "AB")!;
    const plan = buildOutputPlan({ compiledDocument: doc, output: output(doc, "S"), evaluation: evaluationFor(doc) });
    const fixedDrawable = plan.drawables.find((drawable) => drawable.elementId === line.id);
    if (!fixedDrawable || fixedDrawable.kind === "text") throw new Error("missing fixed-color line");
    expect(fixedDrawable.stroke.colorHex).toBe("#ab12ef");
  });

  it("uses one baseline-anchor text layout for Latin, Japanese, multiline, rotation, and mirroring", () => {
    const doc = sourceFor([
      "nui 1",
      "namespace G {",
      "  text Label = label(text: \"AB\\n日本\", anchor: (0, 0), size: 4)",
      "}",
      "group GSet = G::*",
      "layout L {",
      "  place GSet(at: (0, 0), angle: 30, mirror: true)",
      "}",
      "svg S(layout: L, layers: [default], margin: 0)"
    ]);
    const plan = buildOutputPlan({ compiledDocument: doc, output: doc.document.svgOutputs[0], evaluation: evaluationFor(doc) });
    const text = plan.drawables.find((drawable) => drawable.kind === "text");
    if (!text || text.kind !== "text") throw new Error("missing output text");
    const layout = deterministicTextLayout("AB\n日本", 4);
    expect(text.anchor.x).toBeCloseTo(1.6, 12);
    expect(text.anchor.y).toBeCloseTo(-2.7712812921102037, 12);
    expect(text).toMatchObject({
      fontSizeMm: 4,
      widthMm: 8,
      lineWidthsMm: [4.96, 8],
      lineAdvancesMm: [[2.48, 2.48], [4, 4]],
      lineClusterLengths: [[1, 1], [1, 1]],
      lineHeightMm: 4.8,
      rotationDeg: 30,
      mirrorX: true
    });
    expect(layout).toEqual({ lineWidthsMm: text.lineWidthsMm, lineAdvancesMm: text.lineAdvancesMm, widthMm: text.widthMm });
    const ascent = text.fontSizeMm * OUTPUT_TEXT_ASCENT;
    const descent = text.fontSizeMm * OUTPUT_TEXT_DESCENT;
    const logical = outputDrawableBounds(text);
    expect(plan.renderedBounds.minX).toBeLessThan(logical.minX);
    expect(plan.renderedBounds.minY).toBeLessThan(logical.minY);
    expect(plan.renderedBounds.maxX).toBeGreaterThan(logical.maxX);
    expect(plan.renderedBounds.maxY).toBeGreaterThan(logical.maxY);
    expect(plan.renderedBounds.width).toBeGreaterThan(Math.max(...text.lineWidthsMm));
    expect(plan.renderedBounds.height).toBeGreaterThan(text.lineHeightMm + ascent - descent);
    expect(ascent + descent).toBe(text.fontSizeMm);
  });
});

it.each([
  { suffix: "", rawMinY: 25, protectedMinY: 23.75 },
  { suffix: "\\n", rawMinY: 19, protectedMinY: 19 }
])("#1823 pads nonempty SVG rows only, before authored margin ($suffix)", ({ suffix, rawMinY, protectedMinY }) => {
  const doc = sourceFor([
    "nui 1",
    "namespace G {",
    `  text Broad = label(text: "WWWWWWWWWW${suffix}", anchor: (20, 30), size: 5)`,
    "}",
    "group GSet = G::*",
    "layout L {",
    "  place GSet(at: (0, 0))",
    "}",
    "svg S(layout: L, layers: [default], margin: 0)",
    "svg Padded(layout: L, layers: [default], margin: 3)",
    "print Paper(layout: L, layers: [default], paper: a4, overlap: 10)"
  ]);
  const evaluation = evaluationFor(doc);
  const make = (output: Parameters<typeof buildOutputPlan>[0]["output"]) =>
    buildOutputPlan({ compiledDocument: doc, output, evaluation });
  const plain = make(doc.document.svgOutputs[0]!);
  const padded = make(doc.document.svgOutputs[1]!);
  const pdf = make(doc.document.printOutputs[0]!);
  // Ten nonzero advances allow 50 mm, from the 20 mm authored left edge.
  // The 5 mm label gets exactly 1.25 mm around the natural-flow estimate.
  // The terminal empty row extends old logical bounds, but not with a
  // 1.25 mm guard: its bottom must be 19, not 17.75.
  expect(plain.renderedBounds).toEqual({ minX: 18.75, minY: protectedMinY, maxX: 71.25, maxY: 31.25,
    width: 52.5, height: 31.25 - protectedMinY });
  expect(padded.renderedBounds).toEqual(plain.renderedBounds);
  expect(padded.bounds).toEqual({ minX: 15.75, minY: protectedMinY - 3, maxX: 74.25, maxY: 34.25,
    width: 58.5, height: 37.25 - protectedMinY });
  expect(pdf.renderedBounds).toEqual({ minX: 20, minY: rawMinY, maxX: 51, maxY: 30, width: 31, height: 30 - rawMinY });
  expect(plain.drawables).toEqual(pdf.drawables);
});

describe("Issue 1766 ordinary-then-mirrored placement plans", () => {
  const numericPlacementDocument = (angle: number) => sourceFor([
    "nui 1",
    "namespace Pattern {",
    "  point Origin = coordinate(x: 2, y: 3)",
    "  line Probe = segment(start: (7, 6), end: (8, 9))",
    "}",
    "group PatternSet = Pattern::*",
    "layout L {",
    `  place PatternSet(origin: Pattern::Origin, at: (40, 226), scale: 2, angle: ${angle}, mirror: both)`,
    "}",
    "svg S(layout: L, layers: [default], margin: 0)"
  ]);

  it("matches independent numeric transformation oracles at zero, quarter-turn, and arbitrary angles", () => {
    const cases = [
      { angle: 0, ordinary: { x: 50, y: 232 }, mirrored: { x: 30, y: 232 } },
      { angle: 90, ordinary: { x: 34, y: 236 }, mirrored: { x: 34, y: 216 } },
      {
        angle: 37,
        ordinary: { x: 44.375464961558, y: 236.809963291802 },
        mirrored: { x: 28.402754760618, y: 224.773662828762 }
      }
    ] as const;

    for (const testCase of cases) {
      const doc = numericPlacementDocument(testCase.angle);
      const plan = buildOutputPlan({
        compiledDocument: doc,
        output: doc.document.svgOutputs[0]!,
        evaluation: evaluationFor(doc)
      });
      const [ordinary, mirrored] = plan.placements[0]!.drawables;
      if (!ordinary || ordinary.kind !== "line" || !mirrored || mirrored.kind !== "line") throw new Error("missing placement oracle lines");
      expect(ordinary.start.x).toBeCloseTo(testCase.ordinary.x, 10);
      expect(ordinary.start.y).toBeCloseTo(testCase.ordinary.y, 10);
      expect(mirrored.start.x).toBeCloseTo(testCase.mirrored.x, 10);
      expect(mirrored.start.y).toBeCloseTo(testCase.mirrored.y, 10);
      expect(plan.placements[0]).toMatchObject({ mirror: "both", origin: { x: 2, y: 3 }, at: { x: 40, y: 226 }, scale: 2 });
    }
  });

  it("matches an independently authored two-place control, with ordinary-side labels only", () => {
    const common = [
      "nui 1",
      "style Filled {",
      "  width: 2px,",
      "  color: #123456,",
      "  fill: #abcdef,",
      "  fillOpacity: 0.5,",
      "}",
      "layer hidden",
      "layer chosen",
      "layer ignored",
      "module ImportedPanel() {",
      "  line ImportedSeam = segment(start: (11, 3), end: (16, 9))",
      "  text ImportedCaption = label(text: \"Imported\", anchor: (12, 7), size: 3)",
      "}",
      "namespace Pattern {",
      "  point Origin = coordinate(x: 2, y: 3)",
      "  line Main = segment(start: (7, 6), end: (8, 9))",
      "  curve Bezier = bezier(start: (7, 6), end: (17, 6), startAngle: 90, startLength: 2, endAngle: 180, endLength: 3)",
      "  arc Sweep = arc(center: (12, 10), radius: 4, start: 15, end: 105, direction: @counterclockwise)",
      "  line Composite = polyline(points: [(7, 6), (12, 13), (17, 6)], closed: false)",
      "  line FilledOutline [Filled] = polyline(points: [(7, 6), (17, 6), (17, 16), (7, 16)], closed: true)",
      "  line HiddenLine in hidden = segment(start: (100, 100), end: (110, 100))",
      "  line IgnoredLine in ignored = segment(start: (200, 200), end: (210, 200))",
      "  line MirrorBase = segment(start: (7, 10), end: (15, 10))",
      "  line MirrorPreview = mirrorCopy(axis1: (0, 0), axis2: (0, 20), baseLines: [MirrorBase])",
      "  text SameA = label(text: \"same\", anchor: (7, 6), size: 4)",
      "  text SameB = label(text: \"same\", anchor: (7, 6), size: 4)",
      "  text Multi = label(text: \"胸囲 ABCDEFGHIJKLMN\\nASCII line\", anchor: (8, 9), size: 5)",
      "  instance Imported = ImportedPanel()",
      "}",
      "group PatternSet = Pattern::*",
      "apply PatternSet(layer: chosen)",
      "group Excluded = [Pattern::HiddenLine, Pattern::IgnoredLine]",
      "apply Excluded(layer: ignored)",
      "layout Both {",
      "  place PatternSet(origin: Pattern::Origin, at: (40, 226), scale: 2, angle: 37, mirror: both)",
      "}",
      "layout Control {",
      "  place PatternSet(origin: Pattern::Origin, at: (40, 226), scale: 2, angle: 37, mirror: false)",
      "  place PatternSet(origin: Pattern::Origin, at: (40, 226), scale: 2, angle: 37, mirror: true)",
      "}"
    ];
    const bothDoc = sourceFor([
      ...common,
      "svg BothOutput(layout: Both, layers: [chosen], margin: 4)",
      "svg ControlOutput(layout: Control, layers: [chosen], margin: 4)",
      "print P(layout: Both, layers: [chosen], paper: a4, overlap: 10)"
    ]);
    const controlDoc = bothDoc;
    const bothEvaluation = evaluationFor(bothDoc);
    const controlEvaluation = evaluationFor(controlDoc);
    const bothSvg = buildOutputPlan({ compiledDocument: bothDoc, output: bothDoc.document.svgOutputs[0]!, evaluation: bothEvaluation });
    const controlSvg = buildOutputPlan({ compiledDocument: controlDoc, output: controlDoc.document.svgOutputs[1]!, evaluation: controlEvaluation });
    const bothPlacement = bothSvg.placements[0]!;
    const controlOrdinary = controlSvg.placements[0]!;
    const controlMirrored = controlSvg.placements[1]!;
    const expectedDrawables = [
      ...controlOrdinary.drawables,
      ...controlMirrored.drawables.filter((drawable) => drawable.kind !== "text")
    ];

    expect(bothDoc.diagnostics.filter(({ severity }) => severity === "error")).toEqual([]);
    expect(bothEvaluation.errors).toEqual([]);
    expect(controlEvaluation.errors).toEqual([]);
    expect(bothSvg.placements).toHaveLength(1);
    expect(controlSvg.placements).toHaveLength(2);
    expect(bothPlacement.id).toBe(bothDoc.document.layouts.find(({ name }) => name === "Both")!.placements[0]!.id);
    expect(bothPlacement.mirror).toBe("both");
    expect(bothSvg.drawables).toEqual(expectedDrawables);
    expect(bothSvg.rustPayload.drawables).toEqual(bothSvg.drawables);
    expect(bothSvg.drawables.some(({ name }) => name === "HiddenLine" || name === "IgnoredLine")).toBe(false);
    expect(bothSvg.drawables.filter(({ name }) => name === "MirrorPreview")).toHaveLength(2);
    expect(bothSvg.drawables.filter(({ name }) => name === "ImportedSeam")).toHaveLength(2);
    expect(bothSvg.drawables.find(({ name }) => name === "FilledOutline")).toMatchObject({
      kind: "polyline",
      fill: { colorHex: "#abcdef", opacity: 0.5 },
      stroke: { colorHex: "#123456", widthMm: 2 * PX_TO_MM }
    });
    expect(bothSvg.drawables.filter(({ name }) => name === "Sweep").map((drawable) =>
      drawable.kind === "arc" ? drawable.sweepAngleDeg : null
    )).toEqual([90, -90]);

    const labels = bothSvg.drawables.filter((drawable): drawable is Extract<OutputDrawable, { kind: "text" }> => drawable.kind === "text");
    expect(labels.map(({ name }) => name)).toEqual(["SameA", "SameB", "Multi", "ImportedCaption"]);
    expect(new Set(labels.map(({ elementId }) => elementId)).size).toBe(4);
    expect(labels.map(({ text }) => text)).toEqual(["same", "same", "胸囲 ABCDEFGHIJKLMN\nASCII line", "Imported"]);
    expect(labels.every(({ mirrorX, rotationDeg, fontSizeMm }) => mirrorX === false && rotationDeg === 37 && fontSizeMm > 0)).toBe(true);
    expect(labels.find(({ name }) => name === "Multi")?.lineWidthsMm[0]).toBeGreaterThan(labels.find(({ name }) => name === "Multi")?.lineWidthsMm[1] ?? Infinity);

    const importedRuntimeIds = [...(bothDoc.moduleMaterialization?.originByRuntimeElementId ?? [])]
      .filter(([, origin]) => origin.kind === "moduleBody" && origin.sourceDocumentId === undefined)
      .map(([runtimeId]) => runtimeId);
    expect(importedRuntimeIds).toContain(labels.find(({ name }) => name === "ImportedCaption")?.elementId);

    const bothPrint = buildOutputPlan({ compiledDocument: bothDoc, output: bothDoc.document.printOutputs[0]!, evaluation: bothEvaluation });
    expect(bothSvg.renderedBounds.width).toBeGreaterThan(0);
    expect(bothSvg.svg?.widthMm).toBeCloseTo(bothSvg.renderedBounds.width + 8, 10);
    expect(bothSvg.svg?.heightMm).toBeCloseTo(bothSvg.renderedBounds.height + 8, 10);
    expect(bothPrint.print?.pages.length).toBeGreaterThan(0);
    expect(bothPrint.print?.warning).toBeNull();
    expect(bothPrint.rustPayload.drawables).toEqual(bothPrint.drawables);
  });
});

describe("#1763 canonical print planning through actual Rust PDF export", () => {
  let rust: RustEvaluationProcess | undefined;
  let child: ChildProcessWithoutNullStreams | undefined;
  let closed: Promise<void> | undefined;
  let closure: { code: number | null; signal: NodeJS.Signals | null } | undefined;
  let exit: { code: number | null; signal: NodeJS.Signals | null } | undefined;
  let childError: Error | undefined;
  const diagnostics: string[] = [];
  let artifactDirectory = "";

  const bounded = async <T,>(operation: Promise<T>, label: string, timeoutMs = 10_000): Promise<T> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        operation,
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            rust?.dispose();
            reject(new Error(`#1763 ${label} exceeded the ${timeoutMs / 1000}s bound`));
          }, timeoutMs);
        })
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  };

  beforeAll(() => {
    artifactDirectory = mkdtempSync(join(tmpdir(), "nuinui-1763-output-"));
    execFileSync("cargo", ["build", "--quiet", "--manifest-path", "rust-evaluator/Cargo.toml", "--bin", "evaluation_stdio"], {
      cwd: process.cwd(),
      timeout: 120_000,
      stdio: "inherit"
    });
    const binary = resolve(
      process.env.CARGO_TARGET_DIR ?? "rust-evaluator/target",
      "debug",
      process.platform === "win32" ? "evaluation_stdio.exe" : "evaluation_stdio"
    );
    rust = new RustEvaluationProcess(binary, {
      spawnProcess: ((...args: Parameters<typeof spawn>) => {
        child = spawn(...args) as ChildProcessWithoutNullStreams;
        child.once("error", (error) => { childError = error; });
        child.once("exit", (code, signal) => { exit = { code, signal }; });
        closed = new Promise<void>((resolveClosed) => {
          child!.once("close", (code, signal) => {
            closure = { code, signal };
            resolveClosed();
          });
        });
        return child;
      }) as typeof spawn,
      reportDiagnostic: (message) => diagnostics.push(message)
    });
  }, 125_000);

  afterAll(async () => {
    rust?.dispose();
    if (closed) await bounded(closed, "process cleanup", 5_000);
    if (artifactDirectory) rmSync(artifactDirectory, { recursive: true, force: true });
    expect(childError).toBeUndefined();
    expect(exit).toBeDefined();
    expect(closure).toBeDefined();
    expect(diagnostics).toEqual([]);
  }, 10_000);

  it("exports the canonical one-page edge contact and just-over two-page control", async () => {
    const cases = [
      {
        endX: 190,
        columns: 1,
        origins: [{ x: -10, y: -10 }],
        guideLabels: [[null, null, null, null]]
      },
      {
        endX: 190.001,
        columns: 2,
        origins: [{ x: -10, y: -10 }, { x: 180, y: -10 }],
        guideLabels: [[null, "1", null, null], ["1", null, null, null]]
      }
    ] as const;
    const halfStrokeMm = 50 * 25.4 / 96;
    const expectedPageBox = [0, 0, 595.276, 841.89];
    const pointsPerMm = 72 / 25.4;
    const near = (actual: number, expected: number) => expect(actual).toBeCloseTo(expected, 3);

    const hasPdfLine = (
      page: ReturnType<typeof parsePdf>["pages"][number],
      start: readonly [number, number],
      end: readonly [number, number]
    ) => page.ops.some((operation, index) => {
      const next = page.ops[index + 1];
      return operation.op === "m" && next?.op === "l" &&
        typeof operation.args[0] === "number" && typeof operation.args[1] === "number" &&
        typeof next.args[0] === "number" && typeof next.args[1] === "number" &&
        Math.abs(operation.args[0] - start[0]) < 0.001 && Math.abs(operation.args[1] - start[1]) < 0.001 &&
        Math.abs(next.args[0] - end[0]) < 0.001 && Math.abs(next.args[1] - end[1]) < 0.001;
    });

    for (const testCase of cases) {
      const plan = printPlanForLine({ x: 0, y: 20 }, { x: testCase.endX, y: 20 }, 10, "a4", "portrait", 100);
      const pages = testCase.origins.length;
      expect(plan.drawables).toHaveLength(1);
      expect(plan.drawables[0]).toMatchObject({
        kind: "line",
        start: { x: 0, y: 20 },
        end: { x: testCase.endX, y: 20 },
        stroke: { widthMm: 100 * 25.4 / 96 }
      });
      expect(plan.renderedBounds.maxX).toBeCloseTo(testCase.endX + halfStrokeMm, 10);
      expect(plan.print).toMatchObject({
        paper: "a4",
        orientation: "portrait",
        paperWidthMm: 210,
        paperHeightMm: 297,
        overlapMm: 10,
        strideXmm: 190,
        strideYmm: 277,
        columns: testCase.columns,
        rows: 1,
        pages: Array.from({ length: pages }, (_, index) => ({ origin: testCase.origins[index] }))
      });
      expect(plan.print?.warning).toEqual({ kind: "physical-paper-overflow" });
      expect(plan.print!.pages.map((page) => page.guides.map((guide) => guide.label?.text ?? null)))
        .toEqual(testCase.guideLabels);
      expect(plan.rustPayload.kind).toBe("print");
      if (plan.rustPayload.kind !== "print") throw new Error("expected canonical print payload");
      const canonicalPayload = structuredClone(plan.rustPayload);
      const pdfPath = join(artifactDirectory, `boundary-${testCase.endX}.pdf`);
      expect(await bounded(rust!.exportOutput({ path: pdfPath, payload: plan.rustPayload }), `PDF export ${testCase.endX}`))
        .toEqual({ exported: true });
      expect(plan.rustPayload).toEqual(canonicalPayload);

      const pdf = parsePdf(readFileSync(pdfPath));
      expect(pdf.pages).toHaveLength(pages);
      expect(pdf.pages.map((page) => page.box)).toEqual(Array.from({ length: pages }, () => expectedPageBox));

      for (const [pageIndex, page] of pdf.pages.entries()) {
        const ops = page.ops;
        const clipIndex = ops.findIndex((operation) => operation.op === "re" &&
          operation.args.length === 4 && operation.args[0] === 0 && operation.args[1] === 0 &&
          operation.args[2] === expectedPageBox[2] && operation.args[3] === expectedPageBox[3]);
        expect(clipIndex).toBeGreaterThanOrEqual(0);
        expect(ops.slice(clipIndex, clipIndex + 3).map((operation) => operation.op)).toEqual(["re", "W", "n"]);

        const origin = testCase.origins[pageIndex]!;
        const expectedPathStart = [(0 - origin.x) * pointsPerMm, (20 - origin.y) * pointsPerMm] as const;
        const expectedPathEnd = [(testCase.endX - origin.x) * pointsPerMm, (20 - origin.y) * pointsPerMm] as const;
        const strokeIndex = ops.findIndex((operation, index) => index > clipIndex &&
          operation.op === "w" && operation.args[0] === 75);
        const pathIndex = ops.findIndex((operation, index) => {
          const next = ops[index + 1];
          return index > clipIndex && operation.op === "m" && next?.op === "l" &&
            typeof operation.args[0] === "number" && typeof operation.args[1] === "number" &&
            typeof next.args[0] === "number" && typeof next.args[1] === "number" &&
            Math.abs(operation.args[0] - expectedPathStart[0]) < 0.001 &&
            Math.abs(operation.args[1] - expectedPathStart[1]) < 0.001 &&
            Math.abs(next.args[0] - expectedPathEnd[0]) < 0.001 &&
            Math.abs(next.args[1] - expectedPathEnd[1]) < 0.001;
        });
        expect(strokeIndex).toBeGreaterThan(clipIndex);
        expect(pathIndex).toBeGreaterThan(strokeIndex);
        expect(ops.slice(pathIndex, pathIndex + 3).map((operation) => operation.op)).toEqual(["m", "l", "S"]);
        near(ops[pathIndex]!.args[0] as number, expectedPathStart[0]);
        near(ops[pathIndex]!.args[1] as number, expectedPathStart[1]);
        near(ops[pathIndex + 1]!.args[0] as number, expectedPathEnd[0]);
        near(ops[pathIndex + 1]!.args[1] as number, expectedPathEnd[1]);

        for (const guide of plan.print!.pages[pageIndex]!.guides) {
          const position = guide.positionMm * pointsPerMm;
          const expectedStart = guide.axis === "vertical" ? [position, 0] as const : [0, position] as const;
          const expectedEnd = guide.axis === "vertical"
            ? [position, 841.89] as const
            : [595.276, position] as const;
          expect(hasPdfLine(page, expectedStart, expectedEnd)).toBe(true);
        }
      }

      if (testCase.columns === 2) {
        const joiningLabelText = (pageIndex: number) => pdf.pages[pageIndex]!.ops.some((operation) =>
          operation.op === "TJ" && operation.args.some((argument) =>
            Array.isArray(argument) && argument.includes("<0031>")
          )
        );
        expect(joiningLabelText(0)).toBe(true);
        expect(joiningLabelText(1)).toBe(true);
        expect(hasPdfLine(pdf.pages[0]!, [200 * pointsPerMm, 0], [200 * pointsPerMm, 841.89])).toBe(true);
        expect(hasPdfLine(pdf.pages[1]!, [10 * pointsPerMm, 0], [10 * pointsPerMm, 841.89])).toBe(true);
      } else {
        expect(pdf.pages[0]!.ops.some((operation) => operation.op === "TJ")).toBe(false);
      }
    }
  }, 30_000);
});

describe("#1796 mirrorCopy paint override boundaries", () => {
  it("retains source paint except explicit per-property mirror overrides", () => {
    const doc = sourceFor([
      "nui 1",
      "style Green {",
      "  color: #186031,",
      "  width: 3px,",
      "  lineType: dashed,",
      "  fill: #238946,",
      "  fillOpacity: 0.4,",
      "}",
      "style Purple {",
      "  color: #42115A,",
      "  width: 0px,",
      "  fill: #B730BB,",
      "  fillOpacity: 0.7,",
      "}",
      "style ParentBlue {",
      "  color: #0022FF,",
      "  width: 8px,",
      "  fill: #1133EE,",
      "}",
      "style ColorOnly {",
      "  color: #FF1100,",
      "}",
      "style Clear {",
      "  fill: none,",
      "}",
      "style Zero {",
      "  width: 0px,",
      "}",
      "namespace Placed {",
      "  line Ear [Green] = polyline(points: [(2, 3), (6, 3), (6, 7), (2, 7)], closed: true)",
      "  line Accent [Purple] = polyline(points: [(10, 3), (14, 3), (14, 7), (10, 7)], closed: true)",
      "  line Open [Green] = polyline(points: [(20, 3), (26, 3), (26, 7), (20, 3)], closed: false)",
      "  const Value: path = segment(start: (30, 3), end: (34, 3))",
      "  namespace Target {",
      "    line Natural = mirrorCopy(axis1: (0, 0), axis2: (0, 100), baseLines: [Ear, Accent, Open])",
      "    line NaturalValue [ParentBlue] = mirrorCopy(axis1: (0, 0), axis2: (0, 100), baseLines: [Value])",
      "    line Colored [ColorOnly] = mirrorCopy(axis1: (0, 0), axis2: (0, 100), baseLines: [Ear])",
      "    line Cleared [Clear] = mirrorCopy(axis1: (0, 0), axis2: (0, 100), baseLines: [Ear])",
      "    line NoStroke [Zero] = mirrorCopy(axis1: (0, 0), axis2: (0, 100), baseLines: [Ear])",
      "  }",
      "}",
      "group PlacedSet = Placed::*",
      "layout Sheet {",
      "  place PlacedSet(at: (0, 0))",
      "}",
      "svg Vector(layout: Sheet, layers: [default], margin: 0)"
    ]);
    const evaluation = evaluationFor(doc);
    expect(evaluation.errors).toEqual([]);
    const plan = buildOutputPlan({ compiledDocument: doc, output: doc.document.svgOutputs[0]!, evaluation });
    const greenFill = { colorHex: "#238946", opacity: 0.4 };
    const greenStroke = { colorHex: "#186031", style: "dashed", widthMm: 3 * PX_TO_MM };
    const matching = (name: string) => plan.drawables.filter(drawable => drawable.name === name);
    expect([...matching("Natural"), ...matching("NaturalValue")]).toMatchObject([
      { stroke: greenStroke, fill: greenFill },
      { stroke: { widthMm: 0, colorHex: "#42115a" }, fill: { colorHex: "#b730bb", opacity: 0.7 } },
      { stroke: greenStroke },
      { stroke: { widthMm: 8 * PX_TO_MM, colorHex: "#0022ff" } }
    ]);
    expect(matching("Natural")[2]).not.toHaveProperty("fill");
    expect(matching("NaturalValue")[0]).not.toHaveProperty("fill");
    expect(matching("Colored")).toMatchObject([{ stroke: { ...greenStroke, colorHex: "#ff1100" }, fill: greenFill }]);
    expect(matching("Cleared")).toMatchObject([{ stroke: greenStroke }]);
    expect(matching("Cleared")[0]).not.toHaveProperty("fill");
    expect(matching("NoStroke")).toMatchObject([{ stroke: { ...greenStroke, widthMm: 0 }, fill: greenFill }]);
    expect(matching("Ear")).toMatchObject([{ stroke: greenStroke, fill: greenFill }]);
  });
});

describe("#1801 shared Style constants in the production output plan", () => {
  it("updates shared fixed paint without turning a zero-width outline back on", () => {
    const pattern = [
      "nui 1",
      'const Paint: string = "#238946"',
      "const Width: number = 0",
      "style Filled {",
      "  width: Width,",
      "  fill: Paint,",
      "  fillOpacity: Opacity,",
      "}",
      "style Ink {",
      "  color: Paint,",
      "  width: 3px,",
      "}",
      "const Opacity: number = 0.4",
      "namespace Placed {",
      "  line Ear [Filled] = polyline(points: [(20, 20), (30, 20), (30, 30), (20, 30)], closed: true)",
      "  line Eye [Ink] = segment(start: (10, 20), end: (15, 20))",
      "}",
      "group PlacedSet = Placed::*",
      "layout L {",
      "  place PlacedSet(at: (0, 0))",
      "}",
      "svg S(layout: L, layers: [default], margin: 0)",
      "print P(layout: L, layers: [default], paper: a4, overlap: 0)"
    ];
    for (const [colorHex, opacity] of [["#238946", 0.4], ["#3344dd", 0.8]] as const) {
      const doc = sourceFor(pattern.map(line => line.replace("#238946", colorHex).replace("number = 0.4", `number = ${opacity}`)));
      expect(doc.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
      const evaluation = evaluationFor(doc);
      expect(evaluation.errors).toEqual([]);
      for (const output of [doc.document.svgOutputs[0]!, doc.document.printOutputs[0]!]) {
        expect(buildOutputPlan({ compiledDocument: doc, output, evaluation }).drawables).toMatchObject([
          { name: "Ear", kind: "polyline", closed: true, stroke: { widthMm: 0 }, fill: { colorHex, opacity } },
          { name: "Eye", kind: "line", stroke: { widthMm: 3 * PX_TO_MM, colorHex } }
        ]);
      }
    }
  });
});
