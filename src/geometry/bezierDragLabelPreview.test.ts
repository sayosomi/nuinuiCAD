import { describe, expect, it } from "vitest";
import { canvasIdentityOwnerPathsFor } from "../model/referencePickPresentationPath";
import { fixtureFromSource } from "../../test/evaluationParitySupport";
import { prepareBezierDragLabels, renderBezierDragLabels } from "./bezierDragLabelPreview";
import { evaluateElements } from "./evaluate";
import { buildEvaluationOptions } from "./productionEvaluationContext";

const bezier = (length = 25) =>
  `curve Bend = bezier(start: (0, 0), startAngle: 0, startLength: ${length}, end: (100, 0), endAngle: 0, endLength: 20)`;
const label = (name: string, text: string) =>
  `text ${name} = label(text: "${text}", anchor: (0, -20), size: 3)`;
const fixture = (source: string) => {
  const f = fixtureFromSource("nui 1\n" + source, true);
  const doc = f.compiled!.doc;
  const evaluated = evaluateElements(f.elements, buildEvaluationOptions({ compiledDocument: doc, evaluationLimitIndex: undefined }));
  expect(evaluated.errors).toEqual([]);
  // Real Rust payloads do not transport the TS-only scalar memo.
  const evaluation = { ...evaluated, computedScalarBindings: undefined };
  const textIds = new Set(f.elements.filter(element => element.type === "text").map(element => element.id));
  return { doc, evaluation, textIds, elements: f.elements };
};

describe("#1705 Bezier drag label plan", () => {
  it("uses canonical identity for direct and alias reads, while ignoring a same-name curve and unsupported mixtures", () => {
    const { doc, evaluation, textIds, elements } = fixture([
      "namespace Other {",
      bezier(40),
      label("OtherText", "other=${Bend#length}"),
      "}",
      "namespace Subject {",
      bezier(),
      "const Current: number = Bend#length",
      "const Target: number = 120",
      label("Direct", "direct=${Bend#length}"),
      label("Alias", "alias=${Current} target=${Target}"),
      label("Unproved", "direct=${Bend#length} complex=${Current + 1}"),
      label("Unaffected", "target=${Target}"),
      "}"
    ].join("\n"));
    const paths=canvasIdentityOwnerPathsFor(doc);
    const owner = elements.find(element=>element.name==="Bend"&&paths?.get(element.id)==="Subject")!;
    const plan = prepareBezierDragLabels(doc, evaluation, owner.id, textIds)!;
    expect(plan).not.toBeNull();
    expect([...plan.keys()].map(id => elements.find(element => element.id === id)?.name).sort()).toEqual(["Alias", "Direct"]);
    const curve = evaluation.computedGeometry.get(owner.id);
    if (curve?.kind !== "bezierCurve") throw new Error("Missing authored curve");
    const projected = { ...curve, segments: curve.segments.map(segment => ({ ...segment, control1: { x: 55, y: 30 } })) };
    expect([...renderBezierDragLabels(plan, projected).values()].sort()).toEqual([
      "alias=104.383 target=120", "direct=104.383"
    ]);
    expect(evaluation.computedGeometry.get(elements.find(element => element.name === "Direct")!.id))
      .toMatchObject({ kind: "text", text: "direct=100" });
    expect(prepareBezierDragLabels(doc, evaluation, owner.id, new Set())).toBeNull();
    expect(prepareBezierDragLabels(doc, {
      ...evaluation,
      geometryMutationExecutions: [{ mutationElementId: "synthetic-mutation", targetElementIds: [owner.id] }]
    }, owner.id, textIds)).toBeNull();
  });

  it.each(["stage producer", "direct read", "alias initializer", "alias hole", "fixed hole"] as const)(
    "fails closed on a reason-bearing %s despite identical retained formal text", failure => {
      const { doc, evaluation, textIds, elements } = fixture([
        bezier(),
        "const Current: number = Bend#length",
        "const Target: number = 120",
        label("Metrics", "direct=${Bend#length} alias=${Current} target=${Target}")
      ].join("\n"));
      const owner = elements.find(element => element.name === "Bend")!;
      const metrics = elements.find(element => element.name === "Metrics")!;
      expect(prepareBezierDragLabels(doc, evaluation, owner.id, textIds)?.size).toBe(1);
      const graph = doc.typedDependencyGraph!;
      const stage = `geometry-stage:${owner.id}\u0000*\u0000final`;
      const requiredEdges = graph.reverseByEndpointId.get(stage)!;
      const plans = new Map(graph.directByEndpointId);
      const reverse = new Map(graph.reverseByEndpointId);
      if (failure === "stage producer") {
        plans.set(stage, plans.get(stage)!.map(edge => ({ ...edge, reason: "invalid" })));
      } else if (failure === "direct read" || failure === "alias initializer") {
        const failedFrom = failure === "direct read" ? "element" : "binding";
        reverse.set(stage, requiredEdges.map(edge => edge.from.kind === failedFrom ? { ...edge, reason: "disabled" } : edge));
      } else {
        const element = `element:${metrics.id}`;
        const bindingName = failure === "alias hole" ? "Current" : "Target";
        plans.set(element, plans.get(element)!.map(edge =>
          edge.to.kind === "binding" && edge.to.name === bindingName ? { ...edge, reason: "missing" } : edge));
      }
      expect(prepareBezierDragLabels({
        ...doc, typedDependencyGraph: { ...graph, reverseByEndpointId: reverse, directByEndpointId: plans }
      }, evaluation, owner.id, textIds)).toBeNull();
      expect(evaluation.computedGeometry.get(metrics.id)).toMatchObject({ text: "direct=100 alias=100 target=120" });
    });

  it("keeps both source-position readings formal across a real transformation stage", () => {
    const { doc, evaluation, textIds, elements } = fixture([
      bezier(),
      label("Before", "before=${Bend#length}"),
      "move Bend(from: (0, 0), to: (10, 0), scale: 2)",
      label("After", "after=${Bend#length}")
    ].join("\n"));
    const owner = elements.find(element => element.name === "Bend")!;
    const before = elements.find(element => element.name === "Before")!;
    const after = elements.find(element => element.name === "After")!;
    expect(evaluation.computedGeometry.get(before.id)).toMatchObject({ text: "before=100" });
    expect(evaluation.computedGeometry.get(after.id)).toMatchObject({ text: "after=200" });
    expect(prepareBezierDragLabels(doc, evaluation, owner.id, textIds)).toBeNull();
  });

  it("does not prepare ordinary-owner plans for actual generated occurrences", () => {
    const { doc, evaluation, textIds, elements } = fixture([
      "const Stop: number = 1",
      "for i in range(min: 0, max: Stop, step: 1) {",
      "  point A = coordinate(x: i * 10, y: 0)",
      "  curve Bend = bezier(start: A, end: (100, 0), startAngle: 0, startLength: 25, endAngle: 0, endLength: 20)",
      '  text Run = label(text: "generated=${Bend#length}", anchor: (0, -20), size: 3)',
      "}"
    ].join("\n"));
    const template = elements.find(element => element.name === "Bend")!;
    const generated = evaluation.forGroupGeneratedRows?.filter(row => row.templateElementId === template.id) ?? [];
    expect(generated.length).toBeGreaterThan(0);
    for (const row of generated) {
      expect(evaluation.computedGeometry.get(row.generatedElementId)).toMatchObject({ kind: "bezierCurve" });
      expect(prepareBezierDragLabels(doc, evaluation, row.generatedElementId, textIds)).toBeNull();
    }
  });

});
