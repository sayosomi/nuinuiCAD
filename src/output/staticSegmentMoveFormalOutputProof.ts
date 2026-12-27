import type { LayoutPlacementTarget } from "@nuinuicad/nui-language";
import type { LastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { equalFinite, isolatedOrderReversals, type OrderReversal } from "../geometry/staticSegmentMoveEvidence";
import type { ElementId, EvaluationResult } from "../types/geometry";
import { buildOutputPlan, type OutputDrawable, type OutputPlan } from "./outputCore";

type FormalOutputSnapshot = {
  compiledDocument: LastGoodDslDocument;
  evaluation: EvaluationResult;
};

type PlacementPaintReversal = OrderReversal<ElementId> & { placementIndex: number; target: LayoutPlacementTarget };
type FormalOutputOrderEvidence = {
  outputName: string;
  outputKind: OutputPlan["kind"];
  reversals: readonly PlacementPaintReversal[];
};

const plans = ({ compiledDocument, evaluation }: FormalOutputSnapshot) =>
  [...compiledDocument.document.svgOutputs, ...compiledDocument.document.printOutputs].map(output =>
    buildOutputPlan({ compiledDocument, evaluation, output }));

/** Compare the whole output descriptor outside its ordered paint list.
 * Do not sort files, page guides, placements, or the native payload. */
const withoutFields = (object: object, ...fields: string[]) =>
  Object.fromEntries(Object.entries(object).filter(([field]) => !fields.includes(field)));

const metadata = (plan: OutputPlan) => ({
  ...withoutFields(plan, "drawables", "placements", "rustPayload"),
  native: withoutFields(plan.rustPayload, "drawables"),
  placements: plan.placements.map(placement => withoutFields(placement, "drawables"))
});

const descriptorById = (drawables: readonly OutputDrawable[]) =>
  new Map(drawables.map(drawable => [drawable.elementId, drawable]));

/** The inputs must come from the real formal-purpose graph and its own
 * production Rust evaluation. A Canvas result isn't valid for formal
 * export. No new compilation, file writes or proof of physical overlap
 * belongs here: this only proves native output commands changed order. */
export const proveStaticSegmentMoveFormalOutputOrder = (
  before: FormalOutputSnapshot,
  after: FormalOutputSnapshot,
  moved: ReadonlySet<ElementId>
): FormalOutputOrderEvidence[] | null => {
  if ([before, after].some(({ evaluation }) =>
    evaluation.errors.length || evaluation.warnings.length || evaluation.geometryValueErrors?.length
  )) return null;
  try {
    const left = plans(before), right = plans(after);
    if (left.length !== right.length) return null;
    const result: FormalOutputOrderEvidence[] = [];
    for (const [index, output] of left.entries()) {
      const next = right[index]!;
      if (!equalFinite(metadata(output), metadata(next)) ||
          !equalFinite(output.drawables, output.rustPayload.drawables) ||
          !equalFinite(next.drawables, next.rustPayload.drawables)) return null;
      const reversals: PlacementPaintReversal[] = [];
      for (const [i, place] of output.placements.entries()) {
        const nextPlace = next.placements[i]!;
        // A repeated drawable in an exactly unchanged list is safe. If
        // repeated IDs do change order, these descriptors have no explicit
        // side/paint occurrence authority (e.g. mirror:"both"); refuse.
        if (equalFinite(place.drawables, nextPlace.drawables)) continue;
        const a = descriptorById(place.drawables), b = descriptorById(nextPlace.drawables);
        if (a.size !== place.drawables.length || b.size !== nextPlace.drawables.length || !equalFinite(a, b))
          return null;
        const crossed = isolatedOrderReversals([...a.keys()], [...b.keys()], moved);
        if (!crossed?.length) return null;
        // The metadata proof above already established the exact placement
        // target, including the source-only collection declaration.
        const target: LayoutPlacementTarget = place.geometrySetTarget
          ? { geometrySetTarget: place.geometrySetTarget } : { groupId: place.groupId };
        reversals.push(...crossed.map(pair => ({ ...pair, placementIndex: i, target })));
      }
      result.push({ outputName: output.outputName, outputKind: output.kind, reversals });
    }
    return result;
  } catch {
    return null;
  }
};


/** A separately proved stage-reading change may alter dependent drawable
 * geometry and derived output extents/pages. The layout/placement sources,
 * paint occurrence roster and unrelated drawable descriptors stay exact. */
export const proveStaticStageReadMoveFormalOutput = (
  before: FormalOutputSnapshot, after: FormalOutputSnapshot, affected: ReadonlySet<ElementId>
): boolean => {
  if ([before, after].some(({evaluation}) => evaluation.errors.length || evaluation.warnings.length || evaluation.geometryValueErrors?.length)) return false;
  try {
    const a = plans(before), b = plans(after);
    const configuration = (plan: OutputPlan) => ({
      outputId:plan.outputId, outputName:plan.outputName, kind:plan.kind, layoutId:plan.layoutId,
      labelFont:plan.labelFont, marginMm:plan.marginMm, empty:plan.empty, generatedTemplateEntries:plan.generatedTemplateEntries,
      placements:plan.placements.map(placement=>withoutFields(placement,"drawables")),
      print:plan.print && withoutFields(plan.print,"columns","rows","pages","warning")
    });
    const sameDrawables = (left: readonly OutputDrawable[], right: readonly OutputDrawable[]) =>
      left.length === right.length && left.every((row,i)=>{
        const other=right[i]!;
        return row.elementId===other.elementId && row.kind===other.kind && row.name===other.name &&
          (affected.has(row.elementId) ? equalFinite(row,row)&&equalFinite(other,other) : equalFinite(row,other));
      });
    return a.length===b.length && a.every((plan,i)=>{
      const next=b[i]!;
      return equalFinite(configuration(plan),configuration(next)) &&
        equalFinite(plan.drawables,plan.rustPayload.drawables) && equalFinite(next.drawables,next.rustPayload.drawables) &&
        sameDrawables(plan.drawables,next.drawables) &&
        plan.placements.every((placement,index)=>sameDrawables(placement.drawables,next.placements[index]!.drawables));
    });
  } catch { return false; }
};
