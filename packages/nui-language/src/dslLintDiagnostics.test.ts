import { describe, expect, it, vi } from "vitest";
import * as semanticIndex from "./dsl/dslSemanticOccurrenceIndex";
import { AutomationDocument } from "./document/automationDocument";
import { analyzeDslLintDiagnostics } from "./dsl/dslLintDiagnostics";

const compiledFor = (source: string) => AutomationDocument.fromSource(source).getState().currentCompiled;

const lintFor = (source: string) => analyzeDslLintDiagnostics(compiledFor(source));

const rangeText = (source: string, diagnostic: ReturnType<typeof lintFor>[number]): string => {
  const segment = diagnostic.physicalSpan?.segments[0];
  return segment ? source.slice(segment.from, segment.to) : "";
};

describe("DSL lint diagnostics", () => {
  it("warns for an unused source-authored typed const", () => {
    const source = "nui 1\nconst unused: number = 1";
    const diagnostics = lintFor(source);

    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({
      severity: "warning",
      code: "unused-typed-declaration",
      presentation: { key: "diagnostic.unused-typed-declaration", parameters: { name: "unused" } },
      exactSpanOnly: true
    });
    expect(rangeText(source, diagnostics[0]!)).toBe("unused");
  });

  it("does not warn for a referenced typed const", () => {
    const source = [
      "nui 1",
      "const used: number = 1",
      "point A = coordinate(x: @used, y: 0)"
    ].join("\n");

    expect(lintFor(source).filter((diagnostic) => diagnostic.code === "unused-typed-declaration")).toEqual([]);
  });

  it("does not warn for let or for compiler-generated Module bindings", () => {
    const letSource = "nui 1\nlet notAConst: number = 1";
    expect(lintFor(letSource)).toEqual([]);

    const moduleSource = [
      "nui 1",
      "module M(value: number) {",
      "  const local: number = @value",
      "}",
      "instance Use = M(value: 1)"
    ].join("\n");
    expect(lintFor(moduleSource)).toEqual([]);
  });

  it("warns for an unused Module parameter and not for a referenced parameter", () => {
    const unusedSource = ["nui 1", "export module M(value: number) {", "}"].join("\n");
    expect(lintFor(unusedSource).map((diagnostic) => diagnostic.code)).toEqual(["unused-module-parameter"]);
    expect(rangeText(unusedSource, lintFor(unusedSource)[0]!)).toBe("value");

    const suppliedButUnusedSource = [
      "nui 1",
      "module M(value: number) {",
      "}",
      "instance Use = M(value: 1)"
    ].join("\n");
    const suppliedButUnusedDiagnostics = lintFor(suppliedButUnusedSource);
    expect(suppliedButUnusedDiagnostics.map((diagnostic) => diagnostic.code)).toEqual(["unused-module-parameter"]);
    expect(rangeText(suppliedButUnusedSource, suppliedButUnusedDiagnostics[0]!)).toBe("value");
    expect(suppliedButUnusedDiagnostics.some((diagnostic) => diagnostic.code === "unused-private-module")).toBe(false);

    const referencedSource = [
      "nui 1",
      "module M(value: number) {",
      "  const local: number = @value",
      "}",
      "instance Use = M(value: 1)"
    ].join("\n");
    expect(lintFor(referencedSource).some((diagnostic) => diagnostic.code === "unused-module-parameter")).toBe(false);
  });

  it.each([
    ["path", "boolean", "if (selected) { [A] } else { [] }", "true", "line A = segment(start: (0, 0), end: (1, 0))"],
    ["point", "boolean", "if (selected) { [A] } else { [] }", "true", "point A = coordinate(x: 0, y: 0)"],
    ["path", "choice(first, second)", "match selected { @first => [A] @second => [] }", "@first", "line A = segment(start: (0, 0), end: (1, 0))"]
  ])("counts a %s[] controller as authored parameter usage", (type, parameterType, expression, value, element) => {
    const source = `nui 1
module Draft(selected: ${parameterType}, unused: boolean) {
  ${element}
  const members: ${type}[] = ${expression}
  point Count = coordinate(x: members.length, y: 0)
}
instance Use = Draft(selected: ${value}, unused: true)`;
    const compiled = compiledFor(source);
    expect(compiled.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
    expect(lintFor(source)
      .filter(diagnostic => diagnostic.code === "unused-module-parameter")
      .map(diagnostic => rangeText(source, diagnostic))).toEqual(["unused"]);
  });

  it("warns for an unused private Module and not for a referenced one", () => {
    const unusedSource = "nui 1\nmodule Private() {\n}\n";
    const unusedDiagnostics = lintFor(unusedSource);
    expect(unusedDiagnostics.map((diagnostic) => diagnostic.code)).toEqual(["unused-private-module"]);
    expect(rangeText(unusedSource, unusedDiagnostics[0]!)).toBe("Private");

    const referencedSource = [
      "nui 1",
      "module Private() {",
      "}",
      "instance Use = Private()"
    ].join("\n");
    expect(lintFor(referencedSource).some((diagnostic) => diagnostic.code === "unused-private-module")).toBe(false);
  });

  it("does not warn for an exported Module with no local use or for drawable geometry", () => {
    const source = [
      "nui 1",
      "export module Public() {",
      "}",
      "point Standalone = coordinate(x: 0, y: 0)"
    ].join("\n");

    expect(lintFor(source)).toEqual([]);
  });

  it("uses exact declaration ranges and stable rule codes for all three rules", () => {
    const source = [
      "nui 1",
      "const unused: number = 1",
      "export module Public(unusedParameter: number) {",
      "}",
      "module Private() {",
      "}",
      "export module Used() {",
      "}",
      "instance Use = Used()"
    ].join("\n");
    const diagnostics = lintFor(source);

    expect(diagnostics.map((diagnostic) => diagnostic.code)).toEqual([
      "unused-typed-declaration",
      "unused-module-parameter",
      "unused-private-module"
    ]);
    expect(diagnostics.map((diagnostic) => rangeText(source, diagnostic))).toEqual([
      "unused",
      "unusedParameter",
      "Private"
    ]);
  });

  it("distinguishes unavailable lint from a successful empty inspection", () => {
    const reasons: string[] = [];
    const onUnavailable = (reason: string) => reasons.push(reason);
    const current = compiledFor("nui 1\npoint P = coordinate(x: 0, y: 0)");
    const recoverable = compiledFor("nui 1\npoint P = coordinate(x: 0, y: 0)\nconst broken: number = 8 + missing");
    const withoutProof = compiledFor("nui 1\npoint P = coordinate(x: missing, y: 0)");
    expect(analyzeDslLintDiagnostics(current, onUnavailable)).toEqual([]);
    expect(reasons).toEqual([]);
    expect(recoverable.bindingIssueDiagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "undefined-binding", severity: "error" })
    ]));
    expect(analyzeDslLintDiagnostics(recoverable, onUnavailable)).toEqual([]);
    expect(reasons).toEqual(["source-error"]);
    expect(analyzeDslLintDiagnostics(withoutProof, onUnavailable)).toEqual([]);
    expect(analyzeDslLintDiagnostics({ ...recoverable, statementMap: null }, onUnavailable)).toEqual([]);
    expect(reasons).toEqual(["source-error", "unavailable", "unavailable"]);
    expect(analyzeDslLintDiagnostics({
      ...recoverable,
      bindingIssueDiagnostics: recoverable.bindingIssueDiagnostics?.map(error => ({
        ...error, physicalSpan: undefined
      }))
    }, onUnavailable)).toEqual([]);
    expect(reasons).toEqual(["source-error", "unavailable", "unavailable", "unavailable"]);
  });

  it.each([
    ["point P = coordinate(x: 1, y: 2)", "duplicate-element-name"],
    ["module M() {\n point Q = coordinate(x: nope, y: 0)\n}", "module-undefined-reference"]
  ])("keeps the reason generic when %s does not yield an exact semantic snapshot", (broken, code) => {
    const compiled = compiledFor(`nui 1\npoint P = coordinate(x: 0, y: 0)\n${broken}`);
    expect(compiled.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({ severity: "error", code })
    ]));
    const unavailable = vi.fn();
    expect(analyzeDslLintDiagnostics(compiled, unavailable)).toEqual([]);
    expect(unavailable).toHaveBeenCalledExactlyOnceWith("unavailable");
  });

  it("does not mistake an occurrence-index exception for a Source error or an empty success", () => {
    const compiled = compiledFor("nui 1\nconst unused: number = 1");
    const failure = vi.spyOn(semanticIndex, "createDslSemanticOccurrenceIndex").mockImplementationOnce(() => {
      throw new Error("index unavailable");
    });
    const unavailable = vi.fn();
    try {
      expect(analyzeDslLintDiagnostics(compiled, unavailable)).toEqual([]);
      expect(unavailable).toHaveBeenCalledExactlyOnceWith("unavailable");
      expect(analyzeDslLintDiagnostics(compiled)).toHaveLength(1);
    } finally {
      failure.mockRestore();
    }
  });

  it("fails closed when the exact-current semantic proof is unavailable", () => {
    const source = "nui 1\nconst unused: number = 1";
    const compiled = compiledFor(source);
    expect(analyzeDslLintDiagnostics({ ...compiled, statementMap: null })).toEqual([]);
    expect(analyzeDslLintDiagnostics({
      ...compiled,
      spans: {
        ...compiled.spans,
        sourceMap: { ...compiled.spans.sourceMap, sourceRevision: compiled.spans.sourceMap.sourceRevision + 1 }
      }
    })).toEqual([]);
  });
});
