/** Each mocked VS Code event registration owns its own delivery slot. A
 * disposed slot is inert even if a dispatch snapshot already contains it. */
export function subscribeFixtureEvent<Args extends unknown[]>(
  listeners: Array<(...args: Args) => void> | Set<(...args: Args) => void>,
  listener: (...args: Args) => void
): { dispose(): void } {
  let callback: ((...args: Args) => void) | undefined = listener;
  const slot = (...args: Args) => { callback?.(...args); };
  if (Array.isArray(listeners)) listeners.push(slot);
  else listeners.add(slot);
  return {
    dispose() {
      if (!callback) return;
      callback = undefined;
      if (Array.isArray(listeners)) {
        const index = listeners.indexOf(slot);
        if (index !== -1) listeners.splice(index, 1);
      } else listeners.delete(slot);
    }
  };
}

/** Dispatch only subscriptions present at the beginning of this event. */
export function dispatchFixtureEvent<Args extends unknown[]>(
  listeners: Iterable<(...args: Args) => void>, ...args: Args
): void {
  for (const listener of [...listeners]) listener(...args);
}
