import {
  parseDslReferenceToken, staticSourceOwnerForScope,
  resolveSourceLexicalPath,
  type SourceLexicalNamespaceIndex
} from "@nuinuicad/nui-language";
import type { ReferencePickPointHit } from "../model/referencePickHitTest";
import { referencePickSourceForReference } from "./referencePickProtocol";

export type ReferencePickPointRankingContext = {
  namespace: SourceLexicalNamespaceIndex;
  statementIndex: number;
};

const ordinaryScopeChain = (namespace: SourceLexicalNamespaceIndex, scopeId: string): string[] | null => {
  if (namespace.namespaceTransition) {
    const owner = staticSourceOwnerForScope(namespace, scopeId);
    return owner?.boundary.kind === "root" ? [...owner.scopes.map(scope=>scope.id),owner.boundary.id] : null;
  }
  const chain: string[] = [];
  let current: string | null = scopeId;
  while (current !== null) {
    const scope = namespace.scopeIndex.scopes.get(current);
    if (!scope || (scope.kind !== "root" && scope.kind !== "group")) return null;
    chain.push(current);
    current = scope.parentId;
  }
  return chain;
};

const candidateScope = (
  context: ReferencePickPointRankingContext,
  hit: ReferencePickPointHit
): string | null => {
  const { namespace, statementIndex } = context;
  const { option } = hit;
  if (option.kind !== "point" || option.reference.occurrenceIndex !== undefined) return null;
  const path = parseDslReferenceToken(option.reference.base);
  const resolved = resolveSourceLexicalPath(namespace, statementIndex, path);
  if (resolved.kind === "resolved" && resolved.declaration.kind === "geometry") {
    return resolved.declaration.scopeId;
  }
  if (path.segments.length < 2) return null;
  // The picked export itself is already authorized. Only locate its owning
  // Source instance, never the callee's declaration scope or a runtime ID.
  const instance = resolveSourceLexicalPath(namespace, statementIndex, {
    absolute: path.absolute,
    segments: path.segments.slice(0, -1)
  });
  return instance.kind === "resolved" && instance.declaration.kind === "moduleInstance"
    ? instance.declaration.scopeId : null;
};

export const rankReferencePickPointHits = (
  hits: ReferencePickPointHit[],
  context: ReferencePickPointRankingContext | null
): ReferencePickPointHit[] => {
  if (hits.length < 2 || !context) return hits;
  const { namespace, statementIndex } = context;
  const targetScope = namespace.scopeIndex.scopeOfStatement.get(statementIndex);
  if (!targetScope) return hits;
  const targetChain = ordinaryScopeChain(namespace, targetScope);
  if (!targetChain) return hits;
  const distanceToAncestor = new Map(targetChain.map((scope, depth) => [scope, depth]));
  const byX = new Map<number, Map<number, number[]>>();
  for (const [index, { option: { point } }] of hits.entries()) {
    const { x, y } = point;
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    let byY = byX.get(x);
    if (!byY) byX.set(x, byY = new Map());
    let slots = byY.get(y);
    if (!slots) byY.set(y, slots = []);
    slots.push(index);
  }
  let result = hits;
  for (const byY of byX.values()) {
    for (const slots of byY.values()) {
      if (slots.length < 2) continue;
      const ranked = slots.map(index => {
        const hit = hits[index]!;
        const scope = candidateScope(context, hit);
        const chain = scope ? ordinaryScopeChain(namespace, scope) : null;
        if (!chain || hit.option.kind !== "point") return null;
        for (const [steps, ancestor] of chain.entries()) {
          const targetSteps = distanceToAncestor.get(ancestor);
          if (targetSteps !== undefined) return {
            index, distance: steps + targetSteps,
            derived: hit.option.anchor.mode !== "reference" ? 1 : 0,
            length: referencePickSourceForReference(hit.option.reference).length
          };
        }
        return null;
      });
      if (ranked.some(rank => rank === null)) continue;
      const ordered = ranked.filter(rank => rank !== null);
      ordered.sort((a, b) => a.distance - b.distance || a.derived - b.derived || a.length - b.length || a.index - b.index);
      if (result === hits) result = hits.slice();
      ordered.forEach((rank, i) => { result[slots[i]!] = hits[rank.index]!; });
    }
  }
  return result;
};
