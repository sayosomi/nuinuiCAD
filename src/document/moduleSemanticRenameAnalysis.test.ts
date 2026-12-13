import { describe, expect, it } from "vitest";
import { compileDslDocument } from "@nuinuicad/nui-language";
import { parseDslSnapshot } from "@nuinuicad/nui-language";
import { createModuleSemanticRangeIndex } from "@nuinuicad/nui-language";
import { analyzeModuleSemanticRename } from "@nuinuicad/nui-language/document";

const compileWithIds = (source: string) => {
  const parsed = parseDslSnapshot({ normalizedSource: source, sourceRevision: 0 }, true);
  return compileDslDocument(source, {
    preparsed: parsed,
    stagedRootScalarReferenceRoles: true,
    assignedStatementIds: new Map(parsed.statements.map((_, index) => [index, `statement:test:${index}`]))
  });
};

describe("module source-semantic rename analysis", () => {
  const source = [
    "nui 1",
    "module M(width: number) {",
    "  point Public = coordinate(x: width, y: 0)",
    "  point Private = coordinate(x: width, y: 0)",
    "  export { Public: Public }",
    "}",
    "instance I = M(width: 1)",
    "instance J = M(width: 2)",
    "point X = offset(from: I.Public, dx: 1, dy: 0)"
  ].join("\n");

  it("renames a definition, all resolved calls, a parameter, body references, and matching labels", () => {
    const compiled = compileWithIds(source);
    expect(analyzeModuleSemanticRename(source, compiled, { kind: "moduleDefinition", statementId: "statement:test:1" }, "Renamed")).toMatchObject({ verdict: "ok" });
    const parameter = analyzeModuleSemanticRename(source, compiled, {
      kind: "moduleParameter", slot: { definitionStatementId: "statement:test:1", parameterIndex: 0 }
    }, "widthMm");
    expect(parameter).toMatchObject({ verdict: "ok" });
    if (parameter.verdict === "ok") expect(parameter.entries.map((entry) => entry.oldName)).toEqual(["width", "width", "width", "width", "width"]);
  });

  it("renames one instance and one exported source target without touching unrelated names", () => {
    const compiled = compileWithIds(source);
    const instance = analyzeModuleSemanticRename(source, compiled, { kind: "moduleInstance", statementId: "statement:test:6" }, "Other");
    expect(instance).toMatchObject({ verdict: "ok" });
    const exported = analyzeModuleSemanticRename(source, compiled, { kind: "moduleSource", statementId: "statement:test:2" }, "Visible");
    expect(exported).toMatchObject({ verdict: "ok" });
    if (exported.verdict === "ok") expect(exported.entries.map((entry) => entry.oldName)).toEqual(["Public", "Public"]);
  });

  it("fails closed for collisions, invalid names, and stale source", () => {
    const compiled = compileWithIds(source);
    expect(analyzeModuleSemanticRename(source, compiled, { kind: "moduleInstance", statementId: "statement:test:5" }, "J").verdict).toBe("rejected");
    expect(analyzeModuleSemanticRename(source, compiled, { kind: "moduleDefinition", statementId: "statement:test:1" }, "bad name").verdict).toBe("rejected");
    expect(analyzeModuleSemanticRename(`${source}\n`, compiled, { kind: "moduleDefinition", statementId: "statement:test:1" }, "Renamed").verdict).toBe("rejected");
  });

  it("keeps the default stable-ID compiler while accepting an exact candidate compiler", () => {
    const compiled = compileWithIds(source);
    let candidateSource: string | null = null;
    const result = analyzeModuleSemanticRename(
      source,
      compiled,
      { kind: "moduleDefinition", statementId: "statement:test:1" },
      "Renamed",
      {
        compileCandidate: (editedSource, before) => {
          candidateSource = editedSource;
          return compileDslDocument(editedSource, {
            stagedRootScalarReferenceRoles: true,
            assignedStatementIds: before.statementMap?.statementIdByStatementIndex
          });
        }
      }
    );
    expect(result.verdict).toBe("ok");
    expect(candidateSource).toContain("module Renamed");
    expect(analyzeModuleSemanticRename(source, compiled, { kind: "moduleDefinition", statementId: "statement:test:1" }, "Renamed").verdict).toBe("ok");
  });

  it("projects a module parameter collision to the conflicting declaration range", () => {
    const parameterSource = [
      "nui 1",
      "module Measure(width: number, length: number) {",
      "  point P = coordinate(x: width, y: 0)",
      "}"
    ].join("\n");
    const compiled = compileWithIds(parameterSource);
    const result = analyzeModuleSemanticRename(parameterSource, compiled, {
      kind: "moduleParameter",
      slot: { definitionStatementId: "statement:test:1", parameterIndex: 0 }
    }, "length");

    expect(result).toMatchObject({ verdict: "rejected", reason: "same-scope-collision", detail: "length" });
    if (result.verdict === "rejected" && result.reason === "same-scope-collision") {
      expect(result.conflictingRange).toBeDefined();
      expect(parameterSource.slice(result.conflictingRange!.from, result.conflictingRange!.to)).toBe("length");
    }
  });

  it("renames internal scalars and their public slots independently", () => {
    const scalarSource = [
      "nui 1",
      "module M() {",
      "  const value: number = 1",
      "  const label: string = \"\"",
      "  export { value: value, label: label }",
      "}",
      "instance a = M()",
      "instance b = M()",
      "const rootA: number = a.value",
      "const rootB: number = b.value",
      "module Consumer() {",
      "  instance child = M()",
      "  const inside: number = child.value",
      "}"
    ].join("\n");
    const compiled = compileWithIds(scalarSource);
    const declarationRename = analyzeModuleSemanticRename(scalarSource, compiled, { kind: "moduleSource", statementId: "statement:test:2" }, "height");
    expect(declarationRename.verdict).toBe("ok");
    if (declarationRename.verdict === "ok") {
      const internal = scalarSource.indexOf("const value") + "const ".length;
      const rhs = scalarSource.indexOf("value: value, label") + "value: ".length;
      expect(declarationRename.entries.map(({ physicalSpan, oldName }) => [physicalSpan?.segments[0]?.from, physicalSpan?.segments[0]?.to, oldName]))
        .toEqual([[internal, internal + 5, "value"], [rhs, rhs + 5, "value"]]);
    }

    const referenceOffset = scalarSource.indexOf("value", scalarSource.indexOf("a."));
    const referenceTarget = createModuleSemanticRangeIndex(compiled).tokens.find((token) => token.from === referenceOffset)?.target;
    expect(referenceTarget).toEqual({ kind: "moduleExportSlot", statementId: "statement:test:4", moduleStatementId: "statement:test:1", entryIndex: 0 });
    const referenceRename = analyzeModuleSemanticRename(scalarSource, compiled, referenceTarget!, "height");
    expect(referenceRename.verdict).toBe("ok");
    if (referenceRename.verdict === "ok") {
      const expected = ["value: value, label", "a.value", "b.value", "child.value"].map((text, index) => {
        const from = scalarSource.indexOf(text) + (index ? text.indexOf(".") + 1 : 0);
        return [from, from + 5, "value"];
      });
      expect(referenceRename.entries.map(({ physicalSpan, oldName }) => [physicalSpan?.segments[0]?.from, physicalSpan?.segments[0]?.to, oldName])).toEqual(expected);
    }

    const instanceRename = analyzeModuleSemanticRename(scalarSource, compiled, { kind: "moduleInstance", statementId: "statement:test:6" }, "renamedA");
    expect(instanceRename.verdict).toBe("ok");
    if (instanceRename.verdict === "ok") {
      expect(instanceRename.entries.map((entry) => entry.oldName)).toEqual(["a", "a"]);
      expect(instanceRename.entries.map((entry) => entry.newName)).toEqual(["renamedA", "renamedA"]);
    }
  });
});
