import type { CadElement, ElementId, EvaluationResult } from "../types/geometry";
import type { MirrorCopyPreview, MirrorCopyPreviewGroup } from "./evaluationTypes";

export const visibleMirrorCopyPreviewGroups = (
  ownerElementId: ElementId,
  preview: MirrorCopyPreview,
  visibleElementIds: ReadonlySet<ElementId>
) => !visibleElementIds.has(ownerElementId)
  ? []
  : preview.groups.filter(group =>
      (!group.sourceElementId || visibleElementIds.has(group.sourceElementId)) && group.segments.length > 0
    );

export const mirrorCopyPreviewFill = (group: MirrorCopyPreviewGroup, showCanvasFills: boolean) =>
  showCanvasFills && group.closed && group.fill && group.fill.opacity > 0 && group.fill.opacity <= 1
    ? group.fill : null;

export const mirrorCopyPreviewHasStroke = (group: MirrorCopyPreviewGroup): boolean =>
  Boolean(group.stroke && group.stroke.widthPx > 0);

/** Navigation consumes render data without giving it an ordinary geometry identity. */
export const navigableMirrorCopyPreviewGroups = (
  owner: CadElement | undefined,
  evaluation: EvaluationResult,
  visibleElementIds: ReadonlySet<ElementId>
) => {
  if (owner?.type !== "symmetricCopyLine" ||
      evaluation.errors.some(error => error.elementId === owner.id)) return [];
  const preview = evaluation.mirrorCopyPreviews?.get(owner.id);
  return preview ? visibleMirrorCopyPreviewGroups(owner.id, preview, visibleElementIds)
    .filter(group => Number.isFinite(group.stroke?.widthPx) && group.stroke.widthPx > 0) : [];
};
