import type { ModuleGeometryConstructionSemantic, ModuleGeometryReferenceSemantic, ModuleGeometryReferenceSite } from "./moduleSemanticTypes";

/** One authored role catalog for direct pure construction reference sites.
 * Semantic helper fields (e.g. onLine.line) are not additional authored
 * references. A new semantic constructor must account for its reference
 * roles here for both document and Module-body consumers. */
export const moduleGeometryConstructionReferenceSites=(construction:ModuleGeometryConstructionSemantic):ModuleGeometryReferenceSite[]=>{
  const site=(parameterKey:string,reference:ModuleGeometryReferenceSemantic)=>({parameterKey,span:reference.span,reference});
  const fields=(entries:readonly (readonly [string,ModuleGeometryReferenceSemantic])[])=>entries.map(([key,reference])=>site(key,reference));
  const list=(key:string,values:readonly ModuleGeometryReferenceSemantic[])=>values.map((value,index)=>site(`${key}:${index}`,value));
  switch(construction.kind){
    case "coordinate":return [];
    case "offsetPoint":case "polarPoint":case "onLine":return [site("from",construction.from)];
    case "between":case "segment":return fields([["start",construction.start],["end",construction.end]]);
    case "intersection":return fields([["line1",construction.line1],["line2",construction.line2]]);
    case "commonTangent":return fields([["first",construction.first],["second",construction.second]]);
    case "tangentOffset":return fields([["line",construction.line],["base",construction.base]]);
    case "bezierExtremePoint":case "bezierBulgePoint":return [site("source",construction.source)];
    case "polarLine":return [site("start",construction.start)];
    case "arc":return [site("center",construction.center)];
    case "through":return fields([["point1",construction.point1],["point2",construction.point2],["point3",construction.point3]]);
    case "bezier":return [...fields([["start",construction.start],["end",construction.end]]),
      ...construction.intermediates.map((knot,index)=>site(`intermediates:${index}:point`,knot.point))];
    case "polyline":return list("points",construction.points);
    case "offsetPath":return list("sources",construction.sources);
    case "joinedPath":return list("paths",construction.paths);
    case "extractInterval":return [site("source",construction.source),
      ...(typeof construction.left==="string"?[]:[site("left",construction.left)]),
      ...(typeof construction.right==="string"?[]:[site("right",construction.right)])];
    case "transformCopy":return [site("startPoint",construction.startPoint),
      ...(construction.endPoint?[site("endPoint",construction.endPoint)]:[]),site("source",construction.source)];
    case "mirrorCopy":return [...fields([["axis1",construction.axis1],["axis2",construction.axis2]]),...list("baseLines",construction.baseLines)];
    default:{const exhaustive:never=construction;return exhaustive;}
  }
};
