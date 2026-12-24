import type { CadElementType } from "./cadDocumentTypes";

/** Compiler-known runtime publication roles. These describe what an
 * evaluated runtime element publishes, not whether a particular command can
 * select it or whether dynamic execution will activate it. */
export type RuntimeDrawablePublicationKind =
  | "point" | "line" | "arcLine" | "bezierCurve" | "offsetLine" | "joinedPath" | "polyline" | "text" | "image";

type RuntimeElementPublicationContract =
  | { readonly kind: "drawable"; readonly allowedKinds: readonly RuntimeDrawablePublicationKind[] }
  | { readonly kind: "container" | "mutation" | "mirror-preview" };

const drawable = (...allowedKinds: RuntimeDrawablePublicationKind[]): RuntimeElementPublicationContract =>
  Object.freeze({kind:"drawable",allowedKinds:Object.freeze(allowedKinds)});
const point = drawable("point"), line = drawable("line"), arc = drawable("arcLine");
const path = drawable("line","arcLine","bezierCurve","offsetLine","joinedPath","polyline");
const container = Object.freeze({kind:"container"} as const), mutation = Object.freeze({kind:"mutation"} as const);
/** No default for new runtime types: adding one must classify its
 * publication channel here independently of authored DSL syntax. */
export const runtimeElementPublicationContracts = Object.freeze({
  group:container, conditionalGroup:container, forGroup:container, moduleInstance:container,
  freePoint:point, materializedPoint:point, offsetPoint:point, polarOffsetPoint:point,
  divisionPoint:point, lineDivisionPoint:point, intersectionPoint:point, lineTangentOffsetPoint:point,
  bezierExtremePoint:point, bezierBulgePoint:point,
  line, angleLengthLine:line, commonTangentLine:line, materializedLine:line,
  arcLine:arc, threePointArcLine:arc, cornerRadiusArcLine:arc,
  bezierCurve:drawable("bezierCurve"), polyline:drawable("polyline"),
  offsetLine:drawable("offsetLine"), joinedPath:drawable("joinedPath"),
  materializedPath:path, splitLine:path, copyLine:drawable("offsetLine"),
  edge:mutation, extendTrim:mutation, move:mutation, symmetricMove:mutation, pathReverse:mutation,
  symmetricCopyLine:Object.freeze({kind:"mirror-preview"} as const), image:drawable("image"), text:drawable("text")
} as const satisfies Record<CadElementType, RuntimeElementPublicationContract>);
export const runtimeElementPublicationContract = (type: CadElementType): RuntimeElementPublicationContract =>
  runtimeElementPublicationContracts[type];
