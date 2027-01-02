import type { LastGoodDslDocument } from "../document/canonicalDocument";
import { DEFAULT_SOURCE_LAYER_ID } from "./effectiveOccurrenceLayer";
import { runtimeAncestors } from "./containers";
import type { CadElement, ElementId } from "../types/geometry";

import { effectiveMembership,defaultEffectiveDrawableLayer,resolveOccurrenceLayer,type SourceLayerAssignment,type EffectiveDrawableLayer } from "./effectiveOccurrenceLayer";
export {defaultEffectiveDrawableLayer,resolveOccurrenceLayer,type SourceLayerAssignment,type EffectiveDrawableLayer} from "./effectiveOccurrenceLayer";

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
  const defaultLayer=defaultEffectiveDrawableLayer();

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

    const element=elementsById.get(elementId);
    const ancestors=element?runtimeAncestors(elementsById,element):[];
    const membership=resolveOccurrenceLayer(undefined,(function*(){
      for(const parent of ancestors)yield {
        kind:parent.type==="moduleInstance"?"part" as const:parent.type==="group"?"group" as const:"other" as const,
        assignment:assignmentByElementId.get(parent.id)
      };
    })(),defaultLayer);
    resolved.set(elementId,membership);
    resolving.delete(elementId);
    return membership;
  };

  for (const element of elements) if(!calculationOnlyElementIds.has(element.id))resolve(element.id);
  for (const generatedId of generatedTemplateById.keys()) if(!calculationOnlyElementIds.has(generatedId))resolve(generatedId);
  for(const id of calculationOnlyElementIds)resolved.delete(id);
  return resolved;
};

export const outputDrawableElementTypes: ReadonlySet<CadElement["type"]> = new Set<CadElement["type"]>([
  "line", "materializedLine", "copyLine", "symmetricCopyLine", "angleLengthLine", "commonTangentLine",
  "arcLine", "threePointArcLine", "cornerRadiusArcLine", "polyline", "materializedPath", "bezierCurve",
  "offsetLine", "joinedPath", "text"
]);

/** Authored and materialized memberships shared by texture authoring and output. */
export function compiledLayerAssignments(
  compiledDocument: Pick<LastGoodDslDocument, "document" | "moduleMaterialization" | "moduleRuntimeContext" | "statements">,
  elementsById: ReadonlyMap<ElementId, CadElement>
) {
  const assignmentByElementId = new Map<ElementId, SourceLayerAssignment>(compiledDocument.document.sourceLayerMembershipsByElementId);
  const unmappedModuleDrawableIds = new Set<ElementId>();
  for (const [elementId, origin] of compiledDocument.moduleMaterialization?.originByRuntimeElementId ?? []) {
    if (origin.kind !== "moduleBody" && origin.kind !== "moduleInstance") continue;
    let membership: SourceLayerAssignment | undefined;
    if (origin.sourceDocumentId !== undefined) {
      const sourceDocument = compiledDocument.moduleRuntimeContext?.documentFor(origin.sourceDocumentId);
      const sourceMembership = sourceDocument?.sourceLexicalNamespace.layerMembershipsByStatementIndex.get(origin.sourceStatementIndex);
      if (sourceMembership) membership = {
        layerIdentity: sourceMembership.layerIdentity,
        layerName: sourceMembership.layerName,
        // This membership is the exact namespace row for the origin, not
        // a Layer guessed from the root document or the drawable's name.
        ...(sourceMembership.layerIdentity === DEFAULT_SOURCE_LAYER_ID ? {} : { layerDocumentId: origin.sourceDocumentId }),
        explicit: sourceMembership.explicit
      };
      else if (origin.kind === "moduleBody" && sourceDocument?.statements[origin.sourceStatementIndex]?.kind !== "group") {
        if (outputDrawableElementTypes.has(elementsById.get(elementId)?.type ?? "freePoint")) unmappedModuleDrawableIds.add(elementId);
      }
    } else if (!compiledDocument.moduleRuntimeContext) {
      const sourceMembership = compiledDocument.document.sourceLayerMembershipsBySourceStatementId?.get(origin.sourceStatementId);
      if (sourceMembership) membership = sourceMembership;
      else if (origin.kind === "moduleBody" && compiledDocument.statements[origin.sourceStatementIndex]?.kind !== "group" &&
          outputDrawableElementTypes.has(elementsById.get(elementId)?.type ?? "freePoint")) {
        unmappedModuleDrawableIds.add(elementId);
      }
    } else if (origin.kind === "moduleBody" && outputDrawableElementTypes.has(elementsById.get(elementId)?.type ?? "freePoint")) {
      unmappedModuleDrawableIds.add(elementId);
    }
    if (membership) assignmentByElementId.set(elementId, membership);
  }
  // Explicit compiled apply membership is an effective assignment, not a
  // mutation of the directly authored layer. Its owner may be a caller.
  for(const element of compiledDocument.document.elements){
    if(element.effectiveApplyLayer)assignmentByElementId.set(element.id,{...element.effectiveApplyLayer,explicit:true});
  }
  return { assignmentByElementId, unmappedModuleDrawableIds };
}
