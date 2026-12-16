import { vi } from "vitest";

const probe = vi.hoisted(() => ({
  observer: undefined as ((operation: "parse" | "occurrenceIndex") => void) | undefined
}));

vi.mock("../src/dsl/dslParser", async importOriginal => {
  const actual = await importOriginal<typeof import("../src/dsl/dslParser")>();
  return {
    ...actual,
    parseDslSnapshot: (...args: Parameters<typeof actual.parseDslSnapshot>) => {
      probe.observer?.("parse");
      return actual.parseDslSnapshot(...args);
    }
  };
});

vi.mock("../src/dsl/dslSemanticOccurrenceIndex", async importOriginal => {
  const actual = await importOriginal<typeof import("../src/dsl/dslSemanticOccurrenceIndex")>();
  return {
    ...actual,
    createDslSemanticOccurrenceIndex: (...args: Parameters<typeof actual.createDslSemanticOccurrenceIndex>) => {
      probe.observer?.("occurrenceIndex");
      return actual.createDslSemanticOccurrenceIndex(...args);
    }
  };
});

export const setSourceHoverWorkObserverForTest = (observer?: typeof probe.observer): void => {
  probe.observer = observer;
};
