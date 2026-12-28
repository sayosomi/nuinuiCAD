import { isGroupElement, type ModuleMaterialization } from "@nuinuicad/nui-language";
import type { CadElement, ElementId, EvaluationResult, ComputedGeometry } from "../types/geometry";
import type { MirrorCopyPreviewGroup } from "../geometry/evaluationTypes";
import type { GeneratedCanvasSelectionIndex } from "../model/generatedCanvasSelection";
import { canvasLayerVisibleElementIds, type CanvasLayerPresentation } from "../model/canvasLayerPresentation";
import {
  canvasGeneratedSelectionEligibility, canvasPresentationEligibleElementIds,
  effectiveCanvasVisibleElementIds
} from "../geometry/canvasDrawingBounds";
import { canvasSelectionEligibleElementIds } from "../geometry/canvasSelectionEligibility";
import { groupCanvasGeometry } from "../geometry/groupCanvasGeometry";
import { moduleInstanceCanvasGeometry } from "../geometry/moduleInstanceCanvasGeometry";
import { navigableMirrorCopyPreviewGroups } from "../geometry/mirrorCopyPreviewPresentation";
import { canvasRevealWithoutLayerMask } from "./canvasRevealHiddenLayers";

export type CanvasRevealLayerOnlyPiece =
  | { kind: "drawable"; id: ElementId; geometry: ComputedGeometry }
  | { kind: "mirror"; id: ElementId; group: MirrorCopyPreviewGroup };

export type CanvasRevealLayerOnlyTarget = {
  id: ElementId;
  /** Actual drawable pieces of this exact target, excluding non-Layer omissions. */
  visible: readonly CanvasRevealLayerOnlyPiece[];
  hidden: readonly CanvasRevealLayerOnlyPiece[];
};

/**
 * Current-frame presentation witness only. The caller must pass canonical
 * exact candidates (never fallback owners or generated template IDs) and
 * the accepted drawing's generated identity index. The optional mirror IDs
 * are the existing Reveal command's exact render-only owner proof.
 *
 * This function creates neither a selection token nor a drawable. Stage-two
 * consumers must still prove shape/bounds for a hidden piece before reporting
 * success. No changes to layer settings, evaluation, or UI state occur here.
 */
export const canvasRevealLayerOnlyCohort = ({
  candidates, elements, evaluation, layers, showCanvasPoints, moduleMaterialization,
  generatedIndex, exactMirrorIds, includeCurrentTargets=false, requireHidden=true, effectiveVisibleElementIds: authoredVisible,
  effectiveEnabledElementIds: authoredEnabled
}: {
  candidates: readonly (ElementId | null)[];
  elements: readonly CadElement[];
  evaluation: EvaluationResult;
  layers: CanvasLayerPresentation;
  showCanvasPoints: boolean;
  moduleMaterialization?: ModuleMaterialization;
  generatedIndex?: GeneratedCanvasSelectionIndex;
  exactMirrorIds?: ReadonlySet<ElementId>;
  /** Include the full actual visible roster for mixed-target viewport fit only. */
  includeCurrentTargets?:boolean;
  /** Read-only logical frames may be wholly visible. Existing hidden Reveal still requires a hidden piece. */
  requireHidden?:boolean;
  /** Same authored/modifier gates used by the ordinary Reveal query. */
  effectiveVisibleElementIds: ReadonlySet<ElementId>;
  effectiveEnabledElementIds: ReadonlySet<ElementId>;
}): readonly CanvasRevealLayerOnlyTarget[] => {
  if ((requireHidden && !layers.hiddenLayerIds.size) || !candidates.length) return [];
  const byId = new Map(elements.map(element => [element.id, element]));
  if (byId.size !== elements.length) return [];
  const errors = new Set(evaluation.errors.map(error => error.elementId));
  const hasContainerCandidate=candidates.some(id=>{
    const element=id===null?undefined:byId.get(id);
    return !!element&&(element.type==="moduleInstance"||isGroupElement(element));
  });
  const projection = (canvasLayerPresentation: CanvasLayerPresentation) => {
    const input = { elements, evaluation, canvasLayerPresentation, showCanvasPoints };
    const ordinary = canvasPresentationEligibleElementIds(input);
    const generated = generatedIndex ? canvasGeneratedSelectionEligibility(input, generatedIndex) : undefined;
    return {
      ordinary,
      generated,
      revealable: hasContainerCandidate?canvasSelectionEligibleElementIds({ ...input, moduleMaterialization }):ordinary,
      visible: effectiveCanvasVisibleElementIds(input),
      authoredVisible: canvasLayerVisibleElementIds(authoredVisible, canvasLayerPresentation),
      canvasLayerPresentation
    };
  };
  const current = projection(layers);
  const unmasked = layers.hiddenLayerIds.size ? projection(canvasRevealWithoutLayerMask(layers)) : current;
  type Projection = typeof current;

  const drawableFor = (id: ElementId, frame: Projection): CanvasRevealLayerOnlyPiece | undefined => {
    const geometry = evaluation.computedGeometry.get(id);
    if (!geometry || geometry.elementId !== id || errors.has(id) ||
        !(frame.ordinary.has(id) || frame.generated?.has(id))) return undefined;
    // Preserve ordinary authored activity gates even if a stale result has
    // a computed shape for the element. Generated identities instead use their
    // exact accepted runtime index and normal occurrence presentation proof.
    if (byId.has(id) && (!authoredEnabled.has(id) || !frame.authoredVisible.has(id))) return undefined;
    return {kind:"drawable", id, geometry};
  };

  const mirrorFor = (element: CadElement, frame: Projection): CanvasRevealLayerOnlyPiece[] => {
    if (!authoredEnabled.has(element.id) || !frame.authoredVisible.has(element.id) ||
        evaluation.effectiveEnabledElementIds?.has(element.id) === false ||
        evaluation.conditionInactiveElementIds?.has(element.id)) return [];
    return navigableMirrorCopyPreviewGroups(element, evaluation, frame.visible)
      .filter(group => !group.sourceElementId || !errors.has(group.sourceElementId))
      .map(group => ({kind:"mirror", id:element.id, group}));
  };

  const partsFor = (id: ElementId, frame: Projection): CanvasRevealLayerOnlyPiece[] => {
    const element = byId.get(id);
    if (!element) {
      const piece = generatedIndex?.has(id) && drawableFor(id, frame);
      return piece ? [piece] : [];
    }
    if (errors.has(id) || !authoredEnabled.has(id) || !frame.authoredVisible.has(id)) return [];
    if (exactMirrorIds?.has(id)) return mirrorFor(element, frame);
    if (!frame.revealable.has(id)) return [];
    const container = element.type === "moduleInstance"
      ? moduleInstanceCanvasGeometry({instanceId:id, elements, evaluation, moduleMaterialization, canvasLayerPresentation:frame.canvasLayerPresentation})
      : isGroupElement(element)
        ? groupCanvasGeometry({groupId:id, elements, evaluation, canvasLayerPresentation:frame.canvasLayerPresentation})
        : null;
    if (container) {
      if (!container.bounds) return [];
      // Descendant membership is from the canonical container helper, not an
      // ID/name suffix. Intersect the normal drawable proof, including Points.
      const drawablePieces = container.renderableDescendantIds.flatMap(child => {
        const piece = drawableFor(child, frame);
        return piece ? [piece] : [];
      });
      // A canonical descendant owner is sufficient proof of membership in a
      // container. Only existing navigable reflection groups, not their source
      // references or an invented reflection geometry, are presentation pieces.
      const mirrorPieces = container.descendantIds.flatMap(child => {
        const owner = byId.get(child);
        return owner?.type === "symmetricCopyLine" ? mirrorFor(owner, frame) : [];
      });
      return [...drawablePieces, ...mirrorPieces];
    }
    const piece = drawableFor(id, frame);
    return piece ? [piece] : [];
  };

  const currentMirrorGroups = new Map<ElementId, ReadonlySet<MirrorCopyPreviewGroup>>();
  const isCurrentlyVisibleMirror = (id: ElementId, group: MirrorCopyPreviewGroup) => {
    let groups = currentMirrorGroups.get(id);
    if (!groups) {
      const owner=byId.get(id);
      groups = new Set(owner ? mirrorFor(owner,current).flatMap(piece=>piece.kind==="mirror"?[piece.group]:[]) : []);
      currentMirrorGroups.set(id,groups);
    }
    return groups.has(group);
  };
  const result: CanvasRevealLayerOnlyTarget[] = [];
  const seen = new Set<ElementId>();
  for (const candidate of candidates) {
    if (candidate === null || seen.has(candidate)) continue;
    seen.add(candidate);
    const visible = partsFor(candidate, current);
    const visibleDrawables = new Set(visible.flatMap(piece => piece.kind === "drawable" ? [piece.id] : []));
    const hidden = partsFor(candidate, unmasked).filter(piece =>
      piece.kind === "drawable" ? !visibleDrawables.has(piece.id) && !current.ordinary.has(piece.id) && !current.generated?.has(piece.id)
        : !isCurrentlyVisibleMirror(piece.id,piece.group));
    if (hidden.length || includeCurrentTargets&&visible.length) result.push({id:candidate,visible,hidden});
  }
  return !requireHidden||result.some(target=>target.hidden.length)?result:[];
};
