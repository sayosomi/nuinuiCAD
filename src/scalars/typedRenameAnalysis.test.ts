import { describe, expect, it } from "vitest";
import { compileDslDocument } from "@nuinuicad/nui-language";
import { parseDsl } from "@nuinuicad/nui-language";
import { analyzeTypedBindingRenameInDocument } from "@nuinuicad/nui-language/document";
import type { BindingId } from "@nuinuicad/nui-language";

const compile = (source: string) => {
  const parsed = parseDsl(source);
  expect(parsed.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
  const assignedStatementIds = new Map(parsed.statements.map((_, index) => [index, `statement:test:${index}`]));
  const compiled = compileDslDocument(source, { assignedStatementIds, preparsed: parsed });
  expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
  return compiled;
};

const typedBindingIdByName = (compiled: ReturnType<typeof compile>, name: string): BindingId => {
  const binding = compiled.bindingAnalysis!.catalog.bindings.find((candidate) => candidate.kind === "typed" && candidate.name === name);
  if (!binding) throw new Error(`fixture missing typed binding ${name}`);
  return binding.id;
};

const rename = (compiled: ReturnType<typeof compile>, targetName: string, newName: string) =>
  analyzeTypedBindingRenameInDocument({ compiled, targetBindingId: typedBindingIdByName(compiled, targetName), newName });

describe("typed binding rename safety analysis", () => {
  it("allows a safe rename with an initializer reference, with a span covering the bare name", () => {
    const source = ["nui 1", "const base: number = 1", "const derived: number = base"].join("\n");
    const compiled = compile(source);
    const analysis = rename(compiled, "base", "renamed");
    expect(analysis.verdict).toBe("ok");
    if (analysis.verdict !== "ok") return;
    expect(analysis.occurrences).toHaveLength(1);
    expect(analysis.occurrences[0].kind).toBe("initializer");
    expect(analysis.occurrences[0].oldName).toBe("base");
    expect(analysis.occurrences[0].newName).toBe("renamed");
    expect(analysis.occurrences[0].statementIndex).toBe(2);
    const { span } = analysis.occurrences[0];
    expect(source.split("\n")[2].slice(span.start, span.end)).toBe("base");
  });

  it("collects references inside builtin call arguments without treating the function name as a binding", () => {
    const source = ["nui 1", "const oldName: number = 1", "const result: number = max(oldName, 10)"].join("\n");
    const compiled = compile(source);
    const analysis = rename(compiled, "oldName", "newName");
    expect(analysis.verdict).toBe("ok");
    if (analysis.verdict !== "ok") return;
    expect(analysis.occurrences).toEqual([
      expect.objectContaining({ kind: "initializer", oldName: "oldName", newName: "newName" })
    ]);
    expect(analysis.occurrences.some((occurrence) => occurrence.oldName === "max")).toBe(false);
  });


  it("allows a safe rename of a property binding reference", () => {
    const compiled = compile(["nui 1", "const flag: boolean = true", "line Shape = polyline(points: [(0,0),(1,0),(1,1)], closed: flag)"].join("\n"));
    const analysis = rename(compiled, "flag", "enabled");
    expect(analysis.verdict).toBe("ok");
    if (analysis.verdict !== "ok") return;
    expect(analysis.occurrences).toHaveLength(1);
    expect(analysis.occurrences[0].kind).toBe("property-binding");
    expect(analysis.occurrences[0].oldName).toBe("flag");
    expect(analysis.occurrences[0].statementIndex).toBe(2);
  });

  it("allows a safe rename of a typed text template hole reference, with a span covering the bare name", () => {
    const source = ["nui 1", "const amount: number = 5", 'text T = label(text: "${amount}", anchor: none, size: 3)'].join("\n");
    const compiled = compile(source);
    const analysis = rename(compiled, "amount", "qty");
    expect(analysis.verdict).toBe("ok");
    if (analysis.verdict !== "ok") return;
    expect(analysis.occurrences).toHaveLength(1);
    expect(analysis.occurrences[0].kind).toBe("template-hole");
    expect(analysis.occurrences[0].oldName).toBe("amount");
    expect(analysis.occurrences[0].statementIndex).toBe(2);
    const templateLine = source.split("\n")[2];
    const { span } = analysis.occurrences[0];
    expect(templateLine.slice(span.start, span.end)).toBe("amount");
  });

  it("allows a rename with zero referencing occurrences (declaration only)", () => {
    const compiled = compile(["nui 1", "const lonely: number = 1"].join("\n"));
    const analysis = rename(compiled, "lonely", "renamed");
    expect(analysis.verdict).toBe("ok");
    if (analysis.verdict !== "ok") return;
    expect(analysis.occurrences).toHaveLength(0);
  });

  it("rejects a same-scope collision against another typed binding", () => {
    const compiled = compile(["nui 1", "const a: number = 1", "const b: number = 2"].join("\n"));
    const analysis = rename(compiled, "a", "b");
    expect(analysis).toMatchObject({ verdict: "rejected", reason: "same-scope-collision" });
    if (analysis.verdict !== "rejected" || analysis.reason !== "same-scope-collision") return;
    expect(analysis.detail.conflictingName).toBe("b");
  });

  it("rejects a same-scope collision against a forGroup iteration binding (D05 shared namespace)", () => {
    const compiled = compile(["nui 1", "for loopVar in range(min: 0, max: 1, step: 1) {", "  const a: number = 1", "}"].join("\n"));
    const analysis = rename(compiled, "a", "loopVar");
    expect(analysis).toMatchObject({ verdict: "rejected", reason: "same-scope-collision" });
    if (analysis.verdict !== "rejected" || analysis.reason !== "same-scope-collision") return;
    expect(analysis.detail.conflictingKind).toBe("iteration");
  });

  it("rejects an outer rename that would be captured by an existing inner shadow", () => {
    const compiled = compile(
      [
        "nui 1",
        "const outer: number = 1",
        "namespace G {",
        "const inner: number = 2",
        "const usesOuter: number = outer",
        "}"
      ].join("\n")
    );
    const analysis = rename(compiled, "outer", "inner");
    expect(analysis).toMatchObject({ verdict: "rejected", reason: "capture" });
  });

  it("allows a safe rename that propagates into a layout numeric field", () => {
    const compiled = compile(
      [
        "nui 1",
        "const printScale: number = 120",
        "layout Main (scale: printScale) {",
        "}"
      ].join("\n")
    );
    const analysis = rename(compiled, "printScale", "outputScale");
    expect(analysis.verdict).toBe("ok");
    if (analysis.verdict !== "ok") return;
    expect(analysis.occurrences).toHaveLength(1);
    expect(analysis.occurrences[0].kind).toBe("numeric-expression");
    expect(analysis.occurrences[0].oldName).toBe("printScale");
    expect(analysis.occurrences[0].newName).toBe("outputScale");
  });

  it("rejects a rename that would collide with an existing binding, when the only reference is inside a layout place", () => {
    const compiled = compile(
      [
        "nui 1",
        "const angleA: number = 30",
        "const angleB: number = 45",
        "namespace G {",
        "  point A = coordinate(x: 0, y: 0)",
        "}",
        "group Selected = G::*", "layout Main (scale: 1) {",
        "  place Selected(at: (0, 0), angle: angleA)",
        "}"
      ].join("\n")
    );
    const analysis = rename(compiled, "angleA", "angleB");
    expect(analysis).toMatchObject({ verdict: "rejected", reason: "same-scope-collision" });
    if (analysis.verdict !== "rejected" || analysis.reason !== "same-scope-collision") return;
    expect(analysis.detail.conflictingName).toBe("angleB");
  });

  it("allows a safe rename with a Japanese (non-ASCII) name", () => {
    const compiled = compile(["nui 1", "const 元: number = 1", "const 派生: number = 元"].join("\n"));
    const analysis = rename(compiled, "元", "改元");
    expect(analysis.verdict).toBe("ok");
    if (analysis.verdict !== "ok") return;
    expect(analysis.occurrences).toHaveLength(1);
    expect(analysis.occurrences[0].newName).toBe("改元");
  });

  it("rejects an empty new name", () => {
    const compiled = compile(["nui 1", "const a: number = 1"].join("\n"));
    const analysis = rename(compiled, "a", "");
    expect(analysis).toMatchObject({ verdict: "rejected", reason: "invalid-name" });
  });

  it("rejects a reserved scalar keyword as a new name", () => {
    const compiled = compile(["nui 1", "const a: number = 1"].join("\n"));
    const analysis = rename(compiled, "a", "true");
    expect(analysis).toMatchObject({ verdict: "rejected", reason: "invalid-name" });
  });

  it("rejects an unknown target binding id", () => {
    const compiled = compile(["nui 1", "const a: number = 1"].join("\n"));
    const analysis = analyzeTypedBindingRenameInDocument({ compiled, targetBindingId: "binding:not-real", newName: "renamed" });
    expect(analysis).toMatchObject({ verdict: "rejected", reason: "target-not-found" });
  });
});
