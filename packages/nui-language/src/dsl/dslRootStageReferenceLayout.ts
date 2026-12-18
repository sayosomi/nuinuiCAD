/** The admitted authoring layouts for exact, standalone root mutation holes.
 * This is not an operation evaluator or permission to rewrite a whole list. */
const stageReferenceLayouts = {
  edge: { headerRole: "endpoint", headerGeometryInterface: "point", headerList: true, pointParameters: [] },
  extend: { headerRole: "endpoint", headerGeometryInterface: "point", headerList: false, pointParameters: ["to"] },
  move: { headerRole: "geometry", headerGeometryInterface: "path", headerList: true, pointParameters: ["from", "to"] },
  mirrorMove: { headerRole: "geometry", headerGeometryInterface: "path", headerList: true, pointParameters: ["axis1", "axis2"] }
} as const;

export const rootStageReferenceLayoutFor = (operation: string) =>
  operation === "edge" || operation === "extend" || operation === "move" || operation === "mirrorMove" ? stageReferenceLayouts[operation] : undefined;
