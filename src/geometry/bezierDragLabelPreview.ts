import {
  propertyBindingOccurrenceKey,
  type BindingId,
  type CompiledDslDocument,
  type TypedDependencyEdge,
  type TypedScalarExpression
} from "@nuinuicad/nui-language";
import { evaluateTypedExpression } from "../scalars/expressionEvaluator";
import { evaluateTextTemplate } from "../scalars/textTemplateEvaluator";
import type { ComputedBezierCurve, ElementId, EvaluationResult } from "../types/geometry";
import { approximateCubicLength } from "./bezierMath";
import { textNumber } from "./numericExpressionsRuntime";

type TextPiece = string | null; // null is one canonical read of the dragged length.
export type BezierDragLabelPlan = ReadonlyMap<ElementId, readonly TextPiece[]>;

// The compiler indexes its geometry-stage endpoints by owner/occurrence/path.
// The lookup is only a candidate: every dependency is also checked below.
const finalStageKey = (id: ElementId) => `geometry-stage:${id}\u0000*\u0000final`;
const required = (edge: TypedDependencyEdge) => edge.requiredness === "required" && !edge.activation && !edge.reason;
const templateBinding = (edge: TypedDependencyEdge) =>
  edge.kind === "template-hole" && edge.requiredness !== "conditional" && !edge.activation && !edge.reason;
const isStage = (edge: TypedDependencyEdge, id: ElementId, stage: string) =>
  edge.to.kind === "geometry-stage" && edge.to.ownerId === id &&
  edge.to.occurrenceIndex === undefined && edge.to.stagePath.length === 1 && edge.to.stagePath[0] === stage;

const readsLength = (expr: TypedScalarExpression, id: ElementId) =>
  expr.kind === "geometryProperty" && expr.elementId === id && expr.property === "length" &&
  expr.stagePath?.length === 1 && expr.stagePath[0] === "final" &&
  !expr.geometryValueOccurrence && !expr.geometryCarryBindingId && !expr.geometryValueBinderId &&
  !expr.forGroupOccurrenceTemplateElementId && !expr.geometryCollectionPropertyArgument;

const isLiteral = (expr: TypedScalarExpression): boolean =>
  expr.kind === "numberLiteral" || expr.kind === "stringLiteral" || expr.kind === "booleanLiteral";

const renderPieces = (pieces: readonly TextPiece[], length: number) => {
  const label = textNumber(length);
  return pieces.map(piece => piece ?? label).join("");
};

/** Only called when an authored Bezier handle drag is admitted. The plan
 * freezes proven independent holes against the same formal evaluation. */
export const prepareBezierDragLabels = (
  compiled: CompiledDslDocument | undefined,
  evaluation: EvaluationResult,
  ownerId: ElementId,
  visibleTextIds: ReadonlySet<ElementId>
): BezierDragLabelPlan | null => {
  const graph = compiled?.typedDependencyGraph;
  const templates = compiled?.textTemplates;
  const curve = evaluation.computedGeometry.get(ownerId);
  if (!compiled || !graph || !templates || curve?.kind !== "bezierCurve" ||
      !Number.isFinite(curve.length) || evaluation.preMutationGeometry?.get(ownerId)?.kind !== "bezierCurve" ||
      evaluation.geometryMutationExecutions?.some(execution => execution.targetElementIds.includes(ownerId))) return null;

  const stageKey = finalStageKey(ownerId);
  const producers = graph.directByEndpointId.get(stageKey) ?? [];
  if (!producers.length || producers.some(edge => !required(edge) || !isStage(edge, ownerId, "base"))) return null;
  const affected = new Map<ElementId, number>();
  const direct = new Set<ElementId>();
  const invalid = new Set<ElementId>();
  const aliases = new Set<BindingId>();
  const initializerFor = (id: BindingId) => {
    const versions = compiled.bindingVersions;
    const ids = versions?.versionIdsByBindingId.get(id);
    if (!ids || ids.length !== 1) return undefined;
    const version = versions?.versionsById.get(ids[0]!);
    return version?.initialState.kind === "uncomputed" && version.control.kind === "linear"
      ? version.initializer
      : undefined;
  };
  const capture = (edge: TypedDependencyEdge) => {
    if (edge.from.kind === "element" && visibleTextIds.has(edge.from.id)) {
      affected.set(edge.from.id, edge.from.statementIndex);
    }
  };
  for (const edge of graph.reverseByEndpointId.get(stageKey) ?? []) {
    if (edge.kind !== "geometry-property" || !isStage(edge, ownerId, "final")) continue;
    if (!required(edge)) {
      if (edge.from.kind === "element") invalid.add(edge.from.id);
      if (edge.from.kind === "binding") {
        for (const dependent of graph.reverseByEndpointId.get(`binding:${edge.from.id}`) ?? []) {
          if (dependent.kind === "template-hole" && dependent.from.kind === "element") invalid.add(dependent.from.id);
        }
      }
      continue;
    }
    if (edge.from.kind === "element") {
      capture(edge);
      direct.add(edge.from.id);
    } else if (edge.from.kind === "binding") {
      const initializer = initializerFor(edge.from.id);
      if (!initializer || !readsLength(initializer, ownerId)) continue;
      aliases.add(edge.from.id);
      for (const dependent of graph.reverseByEndpointId.get(`binding:${edge.from.id}`) ?? []) {
        if (templateBinding(dependent)) capture(dependent);
      }
    }
  }

  const plans = new Map<ElementId, readonly TextPiece[]>();
  for (const [id, statementIndex] of affected) {
    if (invalid.has(id)) continue;
    const formal = evaluation.computedGeometry.get(id);
    const template = templates.get(propertyBindingOccurrenceKey(statementIndex, "text"));
    if (formal?.kind !== "text" || !template) continue;
    const dependencies = graph.directByEndpointId.get(`element:${id}`) ?? [];
    // A matching old string is not proof if the current compiler reports a
    // failed edge, including an edge for an otherwise static-looking hole.
    if (dependencies.some(edge => edge.reason)) continue;
    const pieces: TextPiece[] = [];
    for (const segment of template.segments) {
      if (segment.kind === "literal") {
        pieces.push(segment.cooked);
        continue;
      }
      if (segment.holeKind === "numeric") break;
      const expr = segment.expression;
      const binding = expr.kind === "reference" ? expr.bindingId : null;
      if (segment.holeKind === "number" && (
        (direct.has(id) && readsLength(expr, ownerId)) ||
        (binding && aliases.has(binding) && dependencies.some(edge =>
          templateBinding(edge) && edge.to.kind === "binding" && edge.to.id === binding))
      )) {
        pieces.push(null);
        continue;
      }
      const initializer = binding && dependencies.some(edge =>
        templateBinding(edge) && edge.to.kind === "binding" && edge.to.id === binding)
        ? initializerFor(binding) : undefined;
      if (!isLiteral(expr) && !(initializer && isLiteral(initializer))) break;
      const noBinding = () => ({ status: "error" as const, type: { kind: "number" as const }, issueCode: "evaluation-binding-unavailable" as const });
      const staticText = evaluateTextTemplate({ ...template, segments: [segment] }, {
        lookupBinding: key => key === binding && initializer
          ? evaluateTypedExpression(initializer, { lookupBinding: noBinding })
          : noBinding()
      }, () => ({ ok: false, message: "Unproved numeric hole" }), textNumber);
      if (staticText.status !== "ok") break;
      pieces.push(staticText.text);
    }
    if (pieces.length === template.segments.length && pieces.includes(null) &&
        renderPieces(pieces, curve.length) === formal.text) plans.set(id, pieces);
  }
  return plans.size ? plans : null;
};

export const renderBezierDragLabels = (plan: BezierDragLabelPlan, curve: ComputedBezierCurve): ReadonlyMap<ElementId, string> => {
  const length = curve.segments.reduce((sum, segment) => sum + approximateCubicLength(segment, 32), 0);
  return Number.isFinite(length)
    ? new Map([...plan].map(([id, pieces]) => [id, renderPieces(pieces, length)]))
    : new Map();
};
