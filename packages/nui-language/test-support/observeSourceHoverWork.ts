import { vi } from "vitest";
import { setOccurrenceIndexObserverForTest } from "./mockDslLintExecution";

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

export const setSourceHoverWorkObserverForTest = (observer?: typeof probe.observer): void => {
  probe.observer = observer;
  setOccurrenceIndexObserverForTest(observer ? () => observer("occurrenceIndex") : undefined);
};
