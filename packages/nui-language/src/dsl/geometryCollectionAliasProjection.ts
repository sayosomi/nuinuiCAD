import type { GeometryInputCollectionNode } from "../model/cadDocumentTypes";
import type { ScalarProgramCollection } from "../scalars/scalarProgram";

/** Scalar cardinality aliases may forward a canonical geometry collection.
 * The existing geometry node stays authoritative; never invent a geometry
 * collection from a numeric literal, ambiguous edge or alias cycle. */
export const projectGeometryCollectionAliases = (
  nodes: Map<string, GeometryInputCollectionNode>,
  values: readonly ScalarProgramCollection[]
): void => {
  const targets = new Map<string, string | null>();
  for (const value of values) {
    const target = value.kind === "alias" && !value.geometryMapCardinality ? value.targetValueId : null;
    if (targets.has(value.valueId) && targets.get(value.valueId) !== target) targets.set(value.valueId, null);
    else targets.set(value.valueId, target);
  }
  const exhausted = new Set<string>();
  for (const id of targets.keys()) {
    if (nodes.has(id) || exhausted.has(id)) continue;
    const visited = new Set<string>();
    let current = id;
    while (!nodes.has(current) && !visited.has(current) && !exhausted.has(current)) {
      visited.add(current);
      const target = targets.get(current);
      if (!target) break;
      current = target;
    }
    const resolved = nodes.get(current);
    for (const candidate of visited) {
      if (resolved) nodes.set(candidate, resolved);
      else exhausted.add(candidate);
    }
  }
};
