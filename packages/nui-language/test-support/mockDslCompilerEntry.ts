import { vi } from "vitest";

type CompilerEntryObserver = (source: string, caller: string, elapsedMs: number) => void;

const compilerEntryProbe = vi.hoisted(() => ({
  observe: undefined as CompilerEntryObserver | undefined
}));

// Observe the defining compiler binding without having a host import package
// internals. All calls still execute the real compiler.
vi.mock("../src/dsl/dslDocument", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/dsl/dslDocument")>();
  return {
    ...actual,
    compileDslDocument: (...args: Parameters<typeof actual.compileDslDocument>) => {
      const observe = compilerEntryProbe.observe;
      if (!observe) return actual.compileDslDocument(...args);
      const caller = new Error().stack ?? "";
      const start = performance.now();
      try {
        return actual.compileDslDocument(...args);
      } finally {
        observe(args[0], caller, performance.now() - start);
      }
    }
  };
});

export const setDslCompilerEntryObserverForTest = (observe?: CompilerEntryObserver): void => {
  compilerEntryProbe.observe = observe;
};
