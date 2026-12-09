import { describe, expect, it } from "vitest";
import { fixtureFromSource } from "../../test/evaluationParitySupport";
import { prepareBezierDragLabels, renderBezierDragLabels } from "./bezierDragLabelPreview";
import { evaluateElements } from "./evaluate";
import { buildEvaluationOptions } from "./productionEvaluationContext";

const bezier = (length = 25) =>
  `curve Bend = bezier(start: (0, 0), startAngle: 0, startLength: ${length}, end: (100, 0), endAngle: 0, endLength: 20)`;
const label = (name: string, text: string) =>
  `text ${name} = label(text: "${text}", anchor: (0, -20), size: 3)`;
const fixture = (source: string) => {
  const f = fixtureFromSource("nui 1\n" + source);
  const doc = f.compiled!.doc;
  const evaluated = evaluateElements(f.elements, buildEvaluationOptions({ compiledDocument: doc, evaluationLimitIndex: undefined }));
  expect(evaluated.errors).toEqual([]);
  // Real Rust payloads do not transport the TS-only scalar memo.
  const { computedScalarBindings, ...evaluation } = evaluated;
  expect(computedScalarBindings).toBeDefined();
  const textIds = new Set(f.elements.filter(element => element.type === "text").map(element => element.id));
  return { doc, evaluation, textIds, elements: f.elements };
};

describe("#1705 Bezier drag label plan", () => {
  it("uses canonical identity for direct and alias reads, while ignoring a same-name curve and unsupported mixtures", () => {
    const { doc, evaluation, textIds, elements } = fixture([
      "group Other {",
      bezier(40),
      label("OtherText", "other=${Bend.length}"),
      "}",
      "group Subject {",
      bezier(),
      "const Current: number = Bend.length",
      "const Target: number = 120",
      label("Direct", "direct=${Bend.length}"),
      label("Alias", "alias=${Current} target=${Target}"),
      label("Unproved", "direct=${Bend.length} complex=${Current + 1}"),
      label("Unaffected", "target=${Target}"),
      "}"
    ].join("\n"));
    const subject = elements.find(element => element.name === "Subject")!;
    const owner = elements.find(element => element.name === "Bend" && element.parentGroupId === subject.id)!;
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
});
