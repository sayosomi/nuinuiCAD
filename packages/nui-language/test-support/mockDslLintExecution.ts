import { vi } from "vitest";

const execution = vi.hoisted(() => ({
  enabled: false,
  depth: 0,
  lint: [] as string[],
  lintIndex: [] as string[],
  onOccurrenceIndex: undefined as (() => void) | undefined
}));

vi.mock("../src/dsl/dslLintDiagnostics", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/dsl/dslLintDiagnostics")>();
  return {
    ...actual,
    analyzeDslLintDiagnostics: (...args: Parameters<typeof actual.analyzeDslLintDiagnostics>) => {
      if (!execution.enabled) return actual.analyzeDslLintDiagnostics(...args);
      execution.lint.push(args[0].spans.sourceMap.source);
      execution.depth++;
      try {
        return actual.analyzeDslLintDiagnostics(...args);
      } finally {
        execution.depth--;
      }
    }
  };
});

vi.mock("../src/dsl/dslSemanticOccurrenceIndex", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/dsl/dslSemanticOccurrenceIndex")>();
  return {
    ...actual,
    createDslSemanticOccurrenceIndex: (...args: Parameters<typeof actual.createDslSemanticOccurrenceIndex>) => {
      execution.onOccurrenceIndex?.();
      if (execution.depth > 0) execution.lintIndex.push(args[0].spans.sourceMap.source);
      return actual.createDslSemanticOccurrenceIndex(...args);
    }
  };
});

export const dslLintCallsForTest = (source: string) => [
  execution.lint.filter(call => call === source).length,
  execution.lintIndex.filter(call => call === source).length
];

export const resetDslLintCallsForTest = (enabled = true) => {
  execution.enabled = enabled;
  execution.lint.length = 0;
  execution.lintIndex.length = 0;
};

export const setOccurrenceIndexObserverForTest = (observer?: () => void): void => {
  execution.onOccurrenceIndex = observer;
};
