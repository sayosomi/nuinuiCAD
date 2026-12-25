import { DEFAULT_SOURCE_LAYER_ID, runtimeAncestors } from "@nuinuicad/nui-language";
import type { CadElement, ElementId } from "../types/geometry";

/** Source-owned membership assignment. Omitted drawable assignments are
 * retained with `explicit: false` so an inherited Group assignment can win. */
export type SourceLayerAssignment = {
  layerIdentity: string;
  layerName: string;
  layerDocumentId?: string;
  /** Exact defining instance for a resolved apply Layer, independent of the drawable. */
  ownerInstancePath?: readonly string[];
  explicit: boolean;
};

export type EffectiveDrawableLayer = Pick<SourceLayerAssignment, "layerIdentity" | "layerName" | "layerDocumentId" | "ownerInstancePath">;

const effectiveMembership = ({ layerIdentity, layerName, layerDocumentId,ownerInstancePath }: SourceLayerAssignment): EffectiveDrawableLayer => ({
  layerIdentity,
  layerName,
  ...(layerDocumentId === undefined ? {} : { layerDocumentId }),
  ...(ownerInstancePath===undefined?{}:{ownerInstancePath})
});

/**
 * Project one effective Layer for each runtime element from canonical source
 * assignments and existing runtime parent/for-occurrence provenance. A
 * drawable's own assignment wins, then the nearest assigned Module instance,
 * then the nearest assigned Group. This is presentation/output metadata only.
 */
export const projectEffectiveDrawableLayers = ({
  elements,
  assignmentByElementId,
  generatedTemplateById = new Map<ElementId, ElementId>(),
  calculationOnlyElementIds=new Set<ElementId>()
}: {
  elements: readonly CadElement[];
  assignmentByElementId: ReadonlyMap<ElementId, SourceLayerAssignment>;
  generatedTemplateById?: ReadonlyMap<ElementId, ElementId>;
  calculationOnlyElementIds?:ReadonlySet<ElementId>;
}): ReadonlyMap<ElementId, EffectiveDrawableLayer> => {
  const elementsById = new Map(elements.map(element => [element.id, element] as const));
  const resolved = new Map<ElementId, EffectiveDrawableLayer>();
  const resolving = new Set<ElementId>();
  const defaultLayer: EffectiveDrawableLayer = {
    layerIdentity: DEFAULT_SOURCE_LAYER_ID,
    layerName: "default"
  };

  const resolve = (elementId: ElementId): EffectiveDrawableLayer => {
    const known = resolved.get(elementId);
    if (known) return known;
    if (resolving.has(elementId)) return defaultLayer;
    resolving.add(elementId);

    const own = assignmentByElementId.get(elementId);
    if (own?.explicit) {
      const membership = effectiveMembership(own);
      resolved.set(elementId, membership);
      resolving.delete(elementId);
      return membership;
    }

    const templateId = generatedTemplateById.get(elementId);
    if (templateId) {
      const membership = resolve(templateId);
      resolved.set(elementId, membership);
      resolving.delete(elementId);
      return membership;
    }

    let nearestGroup: SourceLayerAssignment | undefined;
    const element = elementsById.get(elementId);
    for (const parent of element ? runtimeAncestors(elementsById, element) : []) {
      const parentAssignment = assignmentByElementId.get(parent.id);
      if (parent.type === "moduleInstance" && parentAssignment?.explicit) {
        const membership = effectiveMembership(parentAssignment);
        resolved.set(elementId, membership);
        resolving.delete(elementId);
        return membership;
      }
      if (parent.type === "group" && !nearestGroup && parentAssignment?.explicit) {
        nearestGroup = parentAssignment;
      }
    }

    if (nearestGroup) {
      const membership = effectiveMembership(nearestGroup);
      resolved.set(elementId, membership);
      resolving.delete(elementId);
      return membership;
    }

    resolved.set(elementId, defaultLayer);
    resolving.delete(elementId);
    return defaultLayer;
  };

  for (const element of elements) if(!calculationOnlyElementIds.has(element.id))resolve(element.id);
  for (const generatedId of generatedTemplateById.keys()) if(!calculationOnlyElementIds.has(generatedId))resolve(generatedId);
  for(const id of calculationOnlyElementIds)resolved.delete(id);
  return resolved;
};
