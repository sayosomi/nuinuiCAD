// Authored target names are independent of the returned drawing occurrences.
// Keep shared records as a DAG; consumers choose how to project their leaves.
type NamedTargetNode<Leaf> = Readonly<{ kind: 'leaf'; value: Leaf }> | Readonly<{
  kind: 'record' | 'array'; entries: readonly Readonly<{ key: string; node: NamedTargetNode<Leaf> }>[]
}>
const MAX_DEPTH = 128
const MAX_EDGES = 100_000
const unsafeNames = new Set(['__proto__', 'constructor', 'prototype'])

export function normalizeNamedTarget<Leaf>(
  selection: unknown,
  isLeaf: (value: unknown) => value is Leaf,
  isOpaque: (value: object) => boolean
): NamedTargetNode<Leaf> {
  const active = new Set<object>()
  const seen = new WeakMap<object, NamedTargetNode<Leaf>>()
  let budget = MAX_EDGES
  function visit(value: unknown, where: string, depth: number, root: boolean): NamedTargetNode<Leaf> {
    if (depth > MAX_DEPTH || --budget < 0) throw new TypeError('Group member limit exceeded')
    if (!root && isLeaf(value)) return Object.freeze({ kind: 'leaf', value })
    const invalid = () => new TypeError(root ? 'Expected a Group member array or named record' : 'Invalid Group member ' + where)
    if (!value || typeof value !== 'object' || isOpaque(value) || isLeaf(value)) throw invalid()
    if (active.has(value)) throw new TypeError('Group member cycle at ' + where)
    const prior = seen.get(value)
    if (prior) return prior
    const array = Array.isArray(value)
    if (array && !root) throw invalid()
    const keys = array ? undefined : Reflect.ownKeys(value)
    const count = array ? value.length : keys!.length
    if (!array && (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null || count === 0)) throw invalid()
    if (count > budget) throw new TypeError('Group member limit exceeded')
    active.add(value)
    const entries: { key: string; node: NamedTargetNode<Leaf> }[] = []
    for (let i = 0; i < count; i++) {
      const key = array ? String(i) : keys![i]
      if (typeof key !== 'string' || !array && unsafeNames.has(key)) throw invalid()
      const slot = Object.getOwnPropertyDescriptor(value, key)
      const path = root ? key : where + '.' + key
      if (!slot || !('value' in slot) || !array && !slot.enumerable) throw new TypeError('Invalid Group member ' + path)
      entries.push(Object.freeze({ key, node: visit(slot.value, path, depth + 1, false) }))
    }
    active.delete(value)
    const node: NamedTargetNode<Leaf> = Object.freeze({ kind: array ? 'array' : 'record', entries: Object.freeze(entries) })
    seen.set(value, node)
    return node
  }
  return visit(selection, '', 0, true)
}

// Group membership is a set of actual geometry leaves. Shared record
// containers need to be visited once, not expanded for every name/alias.
export function namedTargetMembers<Leaf>(root: NamedTargetNode<Leaf>): Leaf[] {
  const members: Leaf[] = []
  const pending = [root]
  const visited = new Set<NamedTargetNode<Leaf>>()
  while (pending.length) {
    const node = pending.pop()!
    if (node.kind === 'leaf') { members.push(node.value); continue }
    if (visited.has(node)) continue
    visited.add(node)
    for (let i = node.entries.length - 1; i >= 0; i--) pending.push(node.entries[i]!.node)
  }
  return members
}
