import type { Browser, BrowserContext, BrowserContextOptions, Page } from "playwright";

type CaseScope = {
  retired: boolean;
  pending?: Promise<BrowserContext>;
  cleanup?: Promise<void>;
};

// Test-only owner of one browser and each case's independent context. The
// caller reserves the case before any async fixture work and installs
// retireCase in afterEach, so a timed-out case cannot leak into its successor.
export const createBrowserFixtureLifecycle = () => {
  let browser: Browser | undefined;
  let opening: Promise<Browser> | undefined;
  let closing: Promise<void> | undefined;
  let active: CaseScope | undefined;

  const launch = async (open: () => Promise<Browser>): Promise<Browser> => {
    if (opening || closing) throw new Error("Browser fixture already started or retired");
    opening = open();
    browser = await opening;
    return browser;
  };

  const beginCase = () => {
    if (!browser || closing || active) throw new Error("Browser fixture context ownership is not ready");
    const scope: CaseScope = { retired: false };
    active = scope;
    return {
      async newPage(options: BrowserContextOptions): Promise<Page> {
        if (scope.retired || active !== scope || !browser || closing || scope.pending) {
          throw new Error("Browser fixture case was retired or already acquired a context");
        }
        scope.pending = browser.newContext(options);
        const context = await scope.pending;
        // A late acquisition is still owned by retireCase. Do not compete
        // with that close or open another page in the retired context.
        if (scope.retired) throw new Error("Browser fixture case was retired");
        const page = await context.newPage();
        if (scope.retired) throw new Error("Browser fixture case was retired");
        return page;
      }
    };
  };

  const retireCase = async (): Promise<void> => {
    const scope = active;
    if (!scope) return;
    scope.retired = true;
    // A hook may itself be late: all cleanup callers await the same promise.
    // Only release the next case when the actual context close completes.
    scope.cleanup ??= (async () => {
      const context = await scope.pending?.catch(() => undefined);
      await context?.close();
      if (active === scope) active = undefined;
    })();
    await scope.cleanup;
  };

  const closeBrowser = async (): Promise<void> => {
    closing ??= (async () => {
      const owned = await opening?.catch(() => undefined);
      await owned?.close();
    })();
    await closing;
  };

  return { launch, beginCase, retireCase, closeBrowser };
};
