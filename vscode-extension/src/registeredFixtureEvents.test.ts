import { describe, expect, it, vi } from "vitest";
import { dispatchFixtureEvent, subscribeFixtureEvent } from "./registeredFixtureEvents";

describe.each(["array", "set"] as const)("registered fixture event lifetime (%s)", kind => {
  const make = () => kind === "array" ? [] as Array<(value: string) => void> : new Set<(value: string) => void>();

  it("owns duplicate registrations independently and retires once", () => {
    const listeners = make(), same = vi.fn(), other = vi.fn();
    const first = subscribeFixtureEvent(listeners, same);
    const second = subscribeFixtureEvent(listeners, same);
    subscribeFixtureEvent(listeners, other);
    const copied = [...listeners];
    first.dispose(); first.dispose();
    expect([...listeners]).toHaveLength(2);
    copied[0]!("stale dispatch");
    expect(same).not.toHaveBeenCalled();
    dispatchFixtureEvent(listeners, "next");
    expect(same.mock.calls).toEqual([["next"]]);
    expect(other.mock.calls).toEqual([["next"]]);
    second.dispose();
    dispatchFixtureEvent(listeners, "last");
    expect(same.mock.calls).toEqual([["next"]]);
    expect(other.mock.calls).toEqual([["next"], ["last"]]);
  });

  it("does not skip another live slot or deliver a retired slot during dispatch", () => {
    const listeners = make(), removed = vi.fn(), survivor = vi.fn(), added = vi.fn();
    const first = subscribeFixtureEvent(listeners, () => {
      first.dispose(); pending.dispose(); subscribeFixtureEvent(listeners, added);
    });
    const pending = subscribeFixtureEvent(listeners, removed);
    subscribeFixtureEvent(listeners, survivor);
    dispatchFixtureEvent(listeners, "first");
    expect(removed).not.toHaveBeenCalled();
    expect(added).not.toHaveBeenCalled();
    expect(survivor.mock.calls).toEqual([["first"]]);
    dispatchFixtureEvent(listeners, "second");
    expect(added.mock.calls).toEqual([["second"]]);
    expect(survivor.mock.calls).toEqual([["first"], ["second"]]);
  });
});
