// Shared iterative SCC analysis over already-resolved dependency identities.
type TarjanFrame = { nodeId: string; edges: readonly string[]; edgeIndex: number };

/**
 * Iterative Tarjan (explicit stack, no recursion - see plan section on 1000
 * node scale). Returns raw (non-canonical) component indices plus which
 * bindings have a direct self-loop edge, so the caller can classify 1-node
 * SCCs as cycles only when a self-loop is actually present (the classic
 * Tarjan singleton-SCC pitfall).
 */
const runIterativeTarjan = (
  nodeIds: readonly string[], outgoing: (id: string) => readonly string[]
): { componentIndexOf: Map<string, number>; componentCount: number; selfLoopIds: Set<string> } => {
  const indices = new Map<string, number>();
  const lowlinks = new Map<string, number>();
  const onStack = new Set<string>();
  const sccStack: string[] = [];
  const componentIndexOf = new Map<string, number>();
  const selfLoopIds = new Set<string>();
  let nextIndex = 0;
  let componentCount = 0;

  for (const startId of nodeIds) {
    if (indices.has(startId)) continue;
    const workStack: TarjanFrame[] = [{ nodeId: startId, edges: outgoing(startId), edgeIndex: 0 }];
    indices.set(startId, nextIndex);
    lowlinks.set(startId, nextIndex);
    nextIndex += 1;
    sccStack.push(startId);
    onStack.add(startId);

    while (workStack.length > 0) {
      const frame = workStack[workStack.length - 1];
      const edges = frame.edges;
      if (frame.edgeIndex < edges.length) {
        const targetId = edges[frame.edgeIndex]!;
        frame.edgeIndex += 1;
        if (targetId === frame.nodeId) selfLoopIds.add(frame.nodeId);
        if (!indices.has(targetId)) {
          indices.set(targetId, nextIndex);
          lowlinks.set(targetId, nextIndex);
          nextIndex += 1;
          sccStack.push(targetId);
          onStack.add(targetId);
          workStack.push({ nodeId: targetId, edges: outgoing(targetId), edgeIndex: 0 });
        } else if (onStack.has(targetId)) {
          lowlinks.set(frame.nodeId, Math.min(lowlinks.get(frame.nodeId)!, indices.get(targetId)!));
        }
      } else {
        workStack.pop();
        const parentFrame = workStack[workStack.length - 1];
        if (parentFrame) {
          lowlinks.set(parentFrame.nodeId, Math.min(lowlinks.get(parentFrame.nodeId)!, lowlinks.get(frame.nodeId)!));
        }
        if (lowlinks.get(frame.nodeId) === indices.get(frame.nodeId)) {
          const currentComponentIndex = componentCount;
          componentCount += 1;
          while (true) {
            const memberId = sccStack.pop()!;
            onStack.delete(memberId);
            componentIndexOf.set(memberId, currentComponentIndex);
            if (memberId === frame.nodeId) break;
          }
        }
      }
    }
  }

  return { componentIndexOf, componentCount, selfLoopIds };
};

export const findDirectedDependencyComponents = (nodeIds: readonly string[], outgoing: (id: string) => readonly string[]): readonly { ids: readonly string[]; isCycle: boolean }[] => {
  const { componentIndexOf, selfLoopIds } = runIterativeTarjan(nodeIds, outgoing);
  // Canonicalize purely by first-encounter while scanning nodeIds in their
  // caller-owned canonical order - no sort, single pass.
  const canonicalIndexOfRaw = new Map<number, number>();
  const membersByCanonicalIndex: string[][] = [];
  for (const nodeId of nodeIds) {
    const rawIndex = componentIndexOf.get(nodeId)!;
    let canonicalIndex = canonicalIndexOfRaw.get(rawIndex);
    if (canonicalIndex === undefined) {
      canonicalIndex = membersByCanonicalIndex.length;
      canonicalIndexOfRaw.set(rawIndex, canonicalIndex);
      membersByCanonicalIndex.push([]);
    }
    membersByCanonicalIndex[canonicalIndex].push(nodeId);
  }
  return membersByCanonicalIndex.map((ids) => ({
    ids,
    isCycle: ids.length > 1 || (ids.length === 1 && selfLoopIds.has(ids[0]!))
  }));
};
