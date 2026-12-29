// @vitest-environment node

import type { Browser, BrowserContext, Page } from "playwright";
import { describe, expect, it, vi } from "vitest";
import { createBrowserFixtureLifecycle } from "./browserFixtureLifecycle";

const deferred = <T>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
};

const fakeContext = () => {
  const page = {} as Page;
  const newPage = vi.fn(async () => page);
  const close = vi.fn(async () => {});
  const context = { newPage, close } as unknown as BrowserContext;
  return { page, newPage, close, context };
};

const fakeBrowser = () => {
  const newContext = vi.fn<() => Promise<BrowserContext>>();
  const close = vi.fn(async () => {});
  const browser = { newContext, close } as unknown as Browser;
  return { browser, newContext, close };
};

describe("browser fixture lifecycle", () => {
  it("keeps the next case blocked until a late acquired context is actually closed once", async () => {
    const lifecycle = createBrowserFixtureLifecycle();
    const b = fakeBrowser();
    const c = fakeContext();
    const acquire = deferred<BrowserContext>();
    const close = deferred<void>();
    b.newContext.mockReturnValueOnce(acquire.promise);
    c.close.mockReturnValueOnce(close.promise);
    await lifecycle.launch(async () => b.browser);
    const first = lifecycle.beginCase();
    const opening = expect(first.newPage({})).rejects.toThrow("retired");
    const retiring = lifecycle.retireCase();
    const repeated = lifecycle.retireCase();
    expect(() => lifecycle.beginCase()).toThrow("ownership");
    acquire.resolve(c.context);
    await opening;
    expect(c.newPage).not.toHaveBeenCalled();
    expect(c.close).toHaveBeenCalledTimes(1);
    expect(() => lifecycle.beginCase()).toThrow("ownership");
    close.resolve();
    await Promise.all([retiring, repeated]);
    expect(() => lifecycle.beginCase()).not.toThrow();
    await lifecycle.retireCase();
    await lifecycle.closeBrowser();
  });

  it("rejects a retired pre-acquisition continuation without creating a context for the next case", async () => {
    const lifecycle = createBrowserFixtureLifecycle();
    const b = fakeBrowser();
    const c = fakeContext();
    b.newContext.mockResolvedValue(c.context);
    await lifecycle.launch(async () => b.browser);
    const obsolete = lifecycle.beginCase();
    await lifecycle.retireCase();
    const current = lifecycle.beginCase();
    await expect(obsolete.newPage({})).rejects.toThrow("retired");
    expect(b.newContext).not.toHaveBeenCalled();
    await expect(current.newPage({})).resolves.toBe(c.page);
    await lifecycle.retireCase();
    expect(b.newContext).toHaveBeenCalledTimes(1);
    expect(c.close).toHaveBeenCalledTimes(1);
    await lifecycle.closeBrowser();
  });

  it("closes a browser even if suite teardown begins before its acquisition completes", async () => {
    const lifecycle = createBrowserFixtureLifecycle();
    const b = fakeBrowser();
    const acquire = deferred<Browser>();
    const opening = lifecycle.launch(() => acquire.promise);
    const closing = lifecycle.closeBrowser();
    const repeated = lifecycle.closeBrowser();
    acquire.resolve(b.browser);
    await opening;
    await Promise.all([closing, repeated]);
    expect(b.close).toHaveBeenCalledTimes(1);
    expect(() => lifecycle.beginCase()).toThrow("ownership");
  });

  it("releases the context after a caller's fixture setup fails following page acquisition", async () => {
    const lifecycle = createBrowserFixtureLifecycle();
    const b = fakeBrowser();
    const c = fakeContext();
    b.newContext.mockResolvedValue(c.context);
    await lifecycle.launch(async () => b.browser);
    const scope = lifecycle.beginCase();
    const mount = async () => {
      await expect(scope.newPage({})).resolves.toBe(c.page);
      throw new Error("fixture readiness failed");
    };
    await expect(mount()).rejects.toThrow("fixture readiness failed");
    // Its independent cleanup hook still owns the context, even though the
    // caller never received a page to close.
    await lifecycle.retireCase();
    await lifecycle.retireCase();
    expect(c.close).toHaveBeenCalledTimes(1);
    expect(() => lifecycle.beginCase()).not.toThrow();
    await lifecycle.retireCase();
    await lifecycle.closeBrowser();
  });

  it("releases case ownership after failed context acquisition without swallowing the initial failure", async () => {
    const lifecycle = createBrowserFixtureLifecycle();
    const b = fakeBrowser();
    const c = fakeContext();
    b.newContext.mockRejectedValueOnce(new Error("acquisition failed")).mockResolvedValueOnce(c.context);
    await lifecycle.launch(async () => b.browser);
    await expect(lifecycle.beginCase().newPage({})).rejects.toThrow("acquisition failed");
    await lifecycle.retireCase();
    expect(c.close).not.toHaveBeenCalled();
    await expect(lifecycle.beginCase().newPage({})).resolves.toBe(c.page);
    await lifecycle.retireCase();
    expect(c.close).toHaveBeenCalledTimes(1);
    await lifecycle.closeBrowser();
  });
});
