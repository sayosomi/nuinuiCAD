import { checkRuntimeDependencyActivationSelections, moduleDemandGraphWithTemporal, typedRuntimeImpactClosure,
  type AuthoredFromStageReadChange, type CompiledDslDocument } from "@nuinuicad/nui-language";
import type { LastGoodDslDocument } from "@nuinuicad/nui-language/document";
import {
  projectCanvasLayerPresentation,
  type CanvasLayerPresentation
} from "../model/canvasLayerPresentation";
import {
  effectiveDrawingModifierResolutionsFromResult,
  type EvaluationResultWithDrawingModifierInspection
} from "../model/drawingModifierInspectionRuntime";
import type { ElementId, EvaluationResult } from "../types/geometry";
import { equalFinite } from "./runtimePublicationEquality";
import { retainUnrelatedRuntimeDiagnostics } from "./runtimeDiagnosticRetention";
import { buildEvaluationOptions } from "./productionEvaluationContext";
import { inspectRuntimePublication } from "./runtimePublicationEvidence";
import { runtimeDrawableAtStage } from "./runtimeDrawablePublication";
import { derivedPoint } from "../model/pointAnchorsRuntime";
import { staticRuntimePublicationCensus, verifyStaticRuntimePublicationCensus } from "./runtimePublicationCensus";
import { verifyRuntimeRetention } from "./runtimeTransition";
import { prepareRustEvaluation, type PreparedRustEvaluation, type RustEvaluationTransport } from "./rustEvaluationRunner";

/** Private bridge shape for the eventual adapter, not a public Language
 * Core API or a receipt allowing Source changes. */
type CompilerRuntimeCorrespondence = {
  kind: "requires-runtime-proof";
  moved: readonly ElementId[];
  stageReadChanges?: readonly AuthoredFromStageReadChange[];
  snapshots: { before: CompiledDslDocument; after: CompiledDslDocument };
  stageIdentity: {
    before: ReadonlyMap<string, string>;
    after: ReadonlyMap<string, string>;
  };
};

type Comparison<T> = { before: T; after: T };

type Refusal = "stale" | "rust-unavailable" | "runtime-diagnostics" | "runtime-result" | "runtime-stage" | "presentation";

type RuntimeMoveProof =
  | { kind: "rejected"; reason: Refusal }
  | {
      kind: "requires-order-proof";
      runtime: Comparison<EvaluationResult>;
      layers: Comparison<CanvasLayerPresentation>;
      stageAffectedIds?: ReadonlySet<ElementId>;
    };

const stagesBySemanticIdentity = (
  runtime: EvaluationResult, authorized: ReadonlyMap<string, string>
): ReadonlyMap<string, unknown> | null => {
  const result = new Map<string, unknown>();
  for (const [raw, value] of runtime.transformationStageGeometry ?? []) {
    const identity = authorized.get(raw);
    if (!identity || result.has(identity)) return null;
    result.set(identity, value);
  }
  return result;
};

const baseGeometryMatches = (runtime: Comparison<EvaluationResult>, moved: ReadonlySet<ElementId>) => {
  const before = runtime.before.instanceBaseGeometry;
  const after = runtime.after.instanceBaseGeometry;
  if (!before || !after || before.size !== after.size) return false;
  for (const [id, base] of before) {
    const next = after.get(id);
    if (!next || !equalFinite(base.filter(value => !moved.has(value.elementId)),
      next.filter(value => !moved.has(value.elementId)))) return false;
    const paired = (values: typeof base) => {
      const entries = values.filter(value => moved.has(value.elementId));
      const result = new Map(entries.map(value => [value.elementId, value]));
      return result.size === entries.length ? result : null;
    };
    const a = paired(base), b = paired(next);
    if (!a || !b || !equalFinite(a, b)) return false;
  }
  return true;
};

const presentationFor = (compiledDocument: LastGoodDslDocument, evaluation: EvaluationResult) =>
  projectCanvasLayerPresentation({
    compiledDocument,
    elements: compiledDocument.document.elements,
    moduleMaterialization: compiledDocument.moduleMaterialization,
    evaluation,
    sourceVisibility: true
    // No temporary Layer override is an authority for a Source edit.
  });

const presentingLayers = (presentation: CanvasLayerPresentation) => ({
  memberships: presentation.layerIdByElementId,
  unmapped: presentation.unmappedModuleDrawableIds,
  hidden: presentation.hiddenLayerIds,
  visibility: new Map(presentation.layers.map(row =>
    [row.id, [row.name, row.sourceVisible, row.effectiveSourceVisible, row.sourceReadOnly, row.hasPublicOverride]]))
});

/** Read-only production Rust input/output pair; exact Source/Graph freshness
 * stays with the caller's authority fence. This is not a renderer, output
 * comparison, storage action or an eligibility check for a text edit. */
export const proveStaticSegmentMoveRuntime = async (
  source: Comparison<LastGoodDslDocument>,
  core: CompilerRuntimeCorrespondence,
  transport: RustEvaluationTransport,
  isCurrent: () => boolean, purpose?: "canvas-authoring"
): Promise<RuntimeMoveProof> => {
  const reject = (reason: Refusal): RuntimeMoveProof => ({ kind: "rejected", reason });
  if (!isCurrent() || core.snapshots.before !== source.before || core.snapshots.after !== source.after)
    return reject("stale");

  const evaluate = async (document: LastGoodDslDocument) => {
    const prepared = prepareRustEvaluation(document.document.elements, buildEvaluationOptions({
      compiledDocument: document,
      evaluationLimitIndex: document.document.evaluationLimitIndex,purpose
    }));
    if(!prepared.rustEligible)return null;
    const publication=inspectRuntimePublication(await transport(prepared.input));
    return publication.status==="decoded"?{ prepared, result: publication.result }:null;
  };
  let beforeFrame: {prepared:PreparedRustEvaluation;result:EvaluationResult}|null, afterFrame: {prepared:PreparedRustEvaluation;result:EvaluationResult}|null;
  try {
    beforeFrame = await evaluate(source.before);
    if (!isCurrent()) return reject("stale");
    if (!beforeFrame) return reject("rust-unavailable");
    afterFrame = await evaluate(source.after);
  } catch {
    return reject(isCurrent() ? "rust-unavailable" : "stale");
  }
  if (!isCurrent()) return reject("stale");
  if (!afterFrame) return reject("rust-unavailable");
  const before=beforeFrame.result, after=afterFrame.result;

  const runtime = { before, after };
  if (purpose==="canvas-authoring"
    ? !retainUnrelatedRuntimeDiagnostics({compiled:source.before,result:before},{compiled:source.after,result:after},core.moved)
    : [before,after].some(row=>row.errors.length||row.warnings.length||row.geometryValueErrors?.length))
    return reject("runtime-diagnostics");

  const moved = new Set(core.moved);
  const kindMatches=(id:ElementId)=>{
    const element=source.before.document.elements.find(row=>row.id===id);
    const a=before.computedGeometry.get(id),b=after.computedGeometry.get(id);
    if(!a||!b||a.kind!==b.kind)return false;
    if(element?.type==="line"||element?.type==="materializedLine")return a.kind==="line";
    if(element?.type==="materializedPoint")return a.kind==="point";
    return element?.type==="materializedPath"&&["line","polyline","arcLine","bezierCurve","offsetLine","joinedPath"].includes(a.kind);
  };
  if (moved.size !== core.moved.length || [...moved].some(id=>!kindMatches(id))) return reject("runtime-result");
  let stageAffectedIds: ReadonlySet<ElementId> | undefined;
  if (core.stageReadChanges) {
    // An authorized operand-stage change affects only the compiler-proved
    // dependents of the moved reader. Keep every other publication, roster,
    // stage producer, visibility, style and diagnostic exact.
    const actualRead = (result: EvaluationResult, change: AuthoredFromStageReadChange, stage: readonly string[]) => {
      const point = runtimeDrawableAtStage(result, change.readerId);
      const provider = runtimeDrawableAtStage(result, change.ownerId, stage);
      const expected = provider && derivedPoint(provider, change.pointKey);
      return point?.kind === "point" && expected && equalFinite([point.x, point.y], [expected.x, expected.y]);
    };
    if (core.stageReadChanges.length !== moved.size || new Set(core.stageReadChanges.map(change=>change.readerId)).size!==moved.size || core.stageReadChanges.some(change =>
      !moved.has(change.readerId) || !actualRead(before, change, change.beforeStage) ||
      !actualRead(after, change, change.afterStage))) return reject("runtime-stage");
    const impact = (compiled: LastGoodDslDocument, frame: {prepared:PreparedRustEvaluation;result:EvaluationResult}) => {
      const graph = compiled.typedDependencyGraph && moduleDemandGraphWithTemporal(compiled.typedDependencyGraph);
      if (!graph) return null;
      const selections = checkRuntimeDependencyActivationSelections(graph, frame.result.dependencyActivationSelections ?? new Map());
      if (selections.status !== "activation-census") return null;
      const projected = typedRuntimeImpactClosure(graph, {elements: [...moved]}, selections.selections);
      return projected.status === "impact" ? { compiled, ...frame, closure: projected.closure } : null;
    };
    // Mutual equality/retention cannot prove complete publication: the
    // same missing drawable in both frames would otherwise be invisible.
    // Admit this static lane only with independent compiler census on each.
    for (const [compiled, frame] of [[source.before,beforeFrame],[source.after,afterFrame]] as const) {
      const census=staticRuntimePublicationCensus(compiled,frame.prepared,purpose);
      if(census.status!=="static-census" ||
        verifyStaticRuntimePublicationCensus(census.census,frame.result).status!=="static-census-matches") return reject("runtime-result");
    }
    const a = impact(source.before, beforeFrame), b = impact(source.after, afterFrame);
    if (!a || !b || !equalFinite(a.closure.elements,b.closure.elements) ||
        !equalFinite(a.closure.values,b.closure.values) || !equalFinite(a.closure.bindings,b.closure.bindings) ||
        verifyRuntimeRetention(a,b,new Set(),{},{
          attributeOwners:new Set(),stageIdentity:core.stageIdentity
        }).status !== "unrelated-publications-retained") return reject("runtime-result");
    stageAffectedIds = a.closure.elements;
  } else {
    // Each of these is checked separately with the appropriate ordered stage,
    // instance, or presentation identity; compare every other runtime field.
    const separatelyProven = new Set([
      "transformationStageGeometry", "instanceBaseGeometry",
      "effectiveDrawingModifierStrokes", "effectiveDrawingModifierResolutions"
    ]);
    const comparable = (value: EvaluationResultWithDrawingModifierInspection) => Object.fromEntries(
      Object.entries(value).filter(([field]) => !separatelyProven.has(field)));
    if (!equalFinite(comparable(before), comparable(after)) || !baseGeometryMatches(runtime, moved))
      return reject("runtime-result");
    const beforeStages = stagesBySemanticIdentity(before, core.stageIdentity.before);
    const afterStages = stagesBySemanticIdentity(after, core.stageIdentity.after);
    if (!beforeStages || !afterStages || !equalFinite(beforeStages, afterStages)) return reject("runtime-stage");
  }

  let layers: Comparison<CanvasLayerPresentation>;
  try {
    layers = { before: presentationFor(source.before, before), after: presentationFor(source.after, after) };
    const a = effectiveDrawingModifierResolutionsFromResult(before);
    const b = effectiveDrawingModifierResolutionsFromResult(after);
    if ([...moved].some(id => !a.has(id) || !b.has(id)) || !equalFinite(a, b) ||
        !equalFinite(before.effectiveDrawingModifierStrokes, after.effectiveDrawingModifierStrokes) ||
        [...layers.before.unmappedModuleDrawableIds].some(id => before.computedGeometry.has(id)) ||
        [...layers.after.unmappedModuleDrawableIds].some(id => after.computedGeometry.has(id)) ||
        !equalFinite(presentingLayers(layers.before), presentingLayers(layers.after))) return reject("presentation");
  } catch {
    return reject("presentation");
  }
  return isCurrent() ? { kind: "requires-order-proof", runtime, layers, ...(stageAffectedIds ? {stageAffectedIds}: {}) } : reject("stale");
};
