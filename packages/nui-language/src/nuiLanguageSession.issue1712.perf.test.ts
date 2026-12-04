import { afterEach, describe, expect, it, vi } from "vitest";
import * as typoSuggestionQuery from "./dsl/dslTypoSuggestionQuery";
import { createNuiLanguageSession } from "./nuiLanguageSession";

const syntheticSource = (): string => [
  "nui 1",
  ...Array.from({ length: 1496 }, (_, index) =>
    `const marker${String(index).padStart(4, "0")}: number = ${index}`
  ),
  "const width: number = 10",
  "const height: number = 20",
  "const result: number = widht",
  "const another: number = heigth"
].join("\n");

describe("Issue #1712 synthetic typo-cache measurements", () => {
  afterEach(() => vi.restoreAllMocks());

  it("measures cache work only across explicit searches and preserves zero-cost diagnostics", () => {
    const source = syntheticSource();
    const editedSource = source.replace("width: number = 10", "width: number = 11");
    const session = createNuiLanguageSession(source);
    const canonicalQuery = typoSuggestionQuery.queryDslTypoSuggestions;
    let providerDurationMs = 0;
    const querySpy = vi.spyOn(typoSuggestionQuery, "queryDslTypoSuggestions");
    querySpy.mockImplementation((input) => {
      const startedAt = performance.now();
      try {
        return canonicalQuery(input);
      } finally {
        providerDurationMs += performance.now() - startedAt;
      }
    });
    const observations: Array<{
      step: string;
      operationDurationMs: number;
      providerDurationMs: number;
      queryCalls: number;
    }> = [];

    const measure = (step: string, run: () => void): void => {
      const before = querySpy.mock.calls.length;
      const providerBefore = providerDurationMs;
      const startedAt = performance.now();
      run();
      observations.push({
        step,
        operationDurationMs: Number((performance.now() - startedAt).toFixed(3)),
        providerDurationMs: Number((providerDurationMs - providerBefore).toFixed(3)),
        queryCalls: querySpy.mock.calls.length - before
      });
    };

    const diagnostics = () => session.diagnostics().filter(diagnostic => diagnostic.code === "undefined-binding");
    const find = (index: number, replacement: string) => {
      const { source, code, range } = diagnostics()[index]!;
      expect(session.quickFixes({ source, code: code!, range }).map(plan => plan.edit.newText)).toContain(replacement);
    };
    measure("initial diagnostics", () => expect(diagnostics()).toHaveLength(2));
    measure("first explicit search", () => find(0, "width"));
    measure("duplicate explicit search after no-op", () => {
      session.replaceSource(source);
      find(0, "width");
    });
    measure("other diagnostic only on its own search", () => find(1, "height"));
    measure("real edit and diagnostics", () => {
      session.replaceSource(editedSource);
      expect(diagnostics()).toHaveLength(2);
    });
    measure("fresh explicit search after edit", () => find(0, "width"));

    console.info("ISSUE_1712_PERF " + JSON.stringify({
      lineCount: source.split("\n").length,
      sourceBytes: source.length,
      observations
    }));
    expect(observations.map(({ queryCalls }) => queryCalls)).toEqual([0, 1, 0, 1, 0, 1]);
  });
});
