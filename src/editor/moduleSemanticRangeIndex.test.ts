import { describe, expect, it } from "vitest";
import { compileDslDocument } from "@nuinuicad/nui-language";
import { parseDslSnapshot } from "@nuinuicad/nui-language";
import { createModuleSemanticRangeIndex, moduleSemanticDeclarationRange, moduleSemanticTargetAt } from "@nuinuicad/nui-language";
import { analyzeModuleSemanticRename } from "@nuinuicad/nui-language/document";

const source = [
  "nui 1",
  "module M(width: number) {",
  "  point Public = coordinate(x: width, y: 0)",
  "  point Private = coordinate(x: width, y: 0)",
  "  export { Public: Public }",
  "}",
  "instance I = M(width: 1)",
  "point X = offset(from: I.Public, dx: 1, dy: 0)"
].join("\n");

const compiled = () => {
  const parsed = parseDslSnapshot({ normalizedSource: source, sourceRevision: 0 }, true);
  return compileDslDocument(source, { preparsed: parsed, stagedRootScalarReferenceRoles: true, assignedStatementIds: new Map(parsed.statements.map((_, index) => [index, `statement:test:${index}`])) });
};

describe("module semantic editor range view", () => {
  it("indexes constructed geometry values and their construction references under one source identity", () => {
    const constructedSource = [
      "nui 1",
      "const P: point = coordinate(x: 1, y: 2)",
      "const Q: point = P",
      "line Use = segment(start: P, end: Q)"
    ].join("\n");
    const parsed = parseDslSnapshot({ normalizedSource: constructedSource, sourceRevision: 0 }, true);
    const document = compileDslDocument(constructedSource, {
      preparsed: parsed, stagedRootScalarReferenceRoles: true,
      assignedStatementIds: new Map(parsed.statements.map((_, index) => [index, `statement:constructed:${index}`]))
    });
    expect(document.diagnostics).toEqual([]);
    const index = createModuleSemanticRangeIndex(document);
    const pOccurrences = index.tokens.filter((token) => constructedSource.slice(token.from, token.to) === "P");
    expect(pOccurrences.map((token) => token.target)).toEqual(expect.arrayContaining([
      { kind: "moduleSource", statementId: "statement:constructed:1" }
    ]));
    const rename = analyzeModuleSemanticRename(
      constructedSource,
      document,
      { kind: "moduleSource", statementId: "statement:constructed:1" },
      "RenamedP"
    );
    expect(rename.verdict).toBe("ok");
    if (rename.verdict === "ok") {
      expect(rename.entries.map((entry) => entry.oldName)).toEqual(expect.arrayContaining(["P"]));
      expect(rename.entries.every((entry) => entry.oldName === "P")).toBe(true);
    }
  });

  it("uses stable definition/parameter/instance/source targets and exact qualified spans", () => {
    const index = createModuleSemanticRangeIndex(compiled());
    const token = (text: string) => index.tokens.find((candidate) => source.slice(candidate.from, candidate.to) === text);
    expect(token("M")?.target).toEqual({ kind: "moduleDefinition", statementId: "statement:test:1" });
    expect(token("width")?.target).toEqual({ kind: "moduleParameter", slot: { definitionStatementId: "statement:test:1", parameterIndex: 0 } });
    expect(token("I")?.target).toEqual({ kind: "moduleInstance", statementId: "statement:test:6" });
    expect(index.tokens.filter((candidate) => source.slice(candidate.from, candidate.to) === "Public").map((candidate) => candidate.target)).toContainEqual({ kind: "moduleSource", statementId: "statement:test:2" });
    const qualifiedMember = index.tokens.find((candidate) => candidate.from === source.indexOf("Public", source.indexOf("I.")));
    expect(qualifiedMember?.to).toBe(qualifiedMember!.from + "Public".length);
    expect(moduleSemanticTargetAt(index, source.indexOf("Private"))).toEqual({ kind: "moduleSource", statementId: "statement:test:3" });
  });

  it("uses tokenizer-owned element/property spans for geometry property source targets", () => {
    const propertySource = [
      "nui 1",
      "module M() {",
      "  line lineA = segment(start: (0, 0), end: (10, 0))",
      "  const length: number = lineA#length",
      "}"
    ].join("\n");
    const parsed = parseDslSnapshot({ normalizedSource: propertySource, sourceRevision: 0 }, true);
    const document = compileDslDocument(propertySource, { preparsed: parsed, stagedRootScalarReferenceRoles: true, assignedStatementIds: new Map(parsed.statements.map((_, index) => [index, `statement:property:${index}`])) });
    const index = createModuleSemanticRangeIndex(document);
    const lineReference = index.tokens.find((token) => token.from === propertySource.indexOf("lineA#length"));
    expect(lineReference && propertySource.slice(lineReference.from, lineReference.to)).toBe("lineA");
    expect(moduleSemanticTargetAt(index, lineReference!.from)?.kind).toBe("moduleSource");
    const rename = analyzeModuleSemanticRename(propertySource, document, { kind: "moduleSource", statementId: "statement:property:2" }, "renamedLine");
    expect(rename.verdict).toBe("ok");
    if (rename.verdict === "ok") expect(rename.entries.map((entry) => entry.oldName)).toEqual(["lineA", "lineA"]);
  });

  it("keeps Module geometry aliases on their authored source statement identity", () => {
    const aliasSource = [
      "nui 1",
      "module M(anchor: point) {",
      "  const P: point = anchor",
      "  const P2: point = P",
      "  point Use = offset(from: P2, dx: 1, dy: 0)",
      "}"
    ].join("\n");
    const parsed = parseDslSnapshot({ normalizedSource: aliasSource, sourceRevision: 0 }, true);
    const document = compileDslDocument(aliasSource, { preparsed: parsed, stagedRootScalarReferenceRoles: true, assignedStatementIds: new Map(parsed.statements.map((_, index) => [index, `statement:alias:${index}`])) });
    const index = createModuleSemanticRangeIndex(document);
    const reference = index.tokens.find((token) => token.from === aliasSource.indexOf("P2", aliasSource.indexOf("from: P2")));

    expect(reference?.target).toEqual({ kind: "moduleSource", statementId: "statement:alias:3" });
    const declaration = moduleSemanticDeclarationRange(index, reference!.target);
    expect(declaration && aliasSource.slice(declaration.from, declaration.to)).toBe("P2");
  });

  it("connects deferred export property instance and member tokens to stable source targets", () => {
    const deferredSource = [
      "nui 1",
      "module Child() {",
      "  line Output = segment(start: (0, 0), end: (10, 0))",
      "  export { Output: Output }",
      "}",
      "module M() {",
      "  instance SomeInstance = Child()",
      "  const length: number = SomeInstance.Output#length",
      "}"
    ].join("\n");
    const parsed = parseDslSnapshot({ normalizedSource: deferredSource, sourceRevision: 0 }, true);
    const document = compileDslDocument(deferredSource, { preparsed: parsed, stagedRootScalarReferenceRoles: true, assignedStatementIds: new Map(parsed.statements.map((_, index) => [index, `statement:deferred:${index}`])) });
    const index = createModuleSemanticRangeIndex(document);
    expect(index.tokens.find((token) => deferredSource.slice(token.from, token.to) === "SomeInstance" && token.from >= deferredSource.indexOf("SomeInstance.Output"))?.target).toEqual({ kind: "moduleInstance", statementId: "statement:deferred:6" });
    expect(index.tokens.find((token) => deferredSource.slice(token.from, token.to) === "Output" && token.from >= deferredSource.indexOf("SomeInstance.Output"))?.target).toEqual({ kind: "moduleExportSlot", statementId: "statement:deferred:3", moduleStatementId: "statement:deferred:1", entryIndex: 0 });
  });

  it("keeps the scalar declaration and public slot independently addressable", () => {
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
    const parsed = parseDslSnapshot({ normalizedSource: scalarSource, sourceRevision: 0 }, true);
    const document = compileDslDocument(scalarSource, {
      preparsed: parsed, stagedRootScalarReferenceRoles: true,
      assignedStatementIds: new Map(parsed.statements.map((_, index) => [index, `statement:scalar:${index}`]))
    });
    expect(document.diagnostics).toEqual([]);
    const index = createModuleSemanticRangeIndex(document);
    const sourceToken = (text: string, from = 0) => index.tokens.find((token) => scalarSource.slice(token.from, token.to) === text && token.from >= from);
    const valueDeclaration = sourceToken("value");
    expect(valueDeclaration?.target).toEqual({ kind: "moduleSource", statementId: "statement:scalar:2" });

    const publicOffset = scalarSource.indexOf("value: value, label");
    const slot = { kind: "moduleExportSlot", statementId: "statement:scalar:4", moduleStatementId: "statement:scalar:1", entryIndex: 0 };
    expect(moduleSemanticTargetAt(index, publicOffset)).toEqual(slot);
    expect(moduleSemanticTargetAt(index, publicOffset + "value: ".length)).toEqual(valueDeclaration?.target);
    const firstMember = sourceToken("value", scalarSource.indexOf("a."));
    const secondMember = sourceToken("value", scalarSource.indexOf("b."));
    const childMember = sourceToken("value", scalarSource.indexOf("child."));
    expect(firstMember?.target).toEqual(slot);
    expect(secondMember?.target).toEqual(slot);
    expect(childMember?.target).toEqual(slot);

    const firstInstance = sourceToken("a", scalarSource.indexOf("a."));
    const childInstance = sourceToken("child", scalarSource.indexOf("child."));
    expect(firstInstance?.target).toEqual({ kind: "moduleInstance", statementId: "statement:scalar:6" });
    expect(childInstance?.target).toEqual({ kind: "moduleInstance", statementId: "statement:scalar:11" });
    expect(moduleSemanticTargetAt(index, firstMember!.from)).toEqual(slot);
    expect(moduleSemanticTargetAt(index, firstInstance!.from)).toEqual(firstInstance?.target);

    const declaration = moduleSemanticDeclarationRange(index, firstMember!.target);
    expect(declaration && scalarSource.slice(declaration.from, declaration.to)).toBe("value");
  });

  it("collects scalar and geometry-property occurrences from text-template holes", () => {
    const templateSource = [
      "nui 1",
      "module Child() {",
      "  line Export = segment(start: (0, 0), end: (10, 0))",
      "  export { Export: Export }",
      "}",
      "module M(lineParam: line) {",
      "  line lineA = segment(start: (0, 0), end: (10, 0))",
      "  instance instance = Child()",
      "  text Label = label(text: \"private=${lineA#length} parameter=${lineParam#length} export=${instance.Export#length}\", anchor: (0, 0))",
      "}"
    ].join("\n");
    const parsed = parseDslSnapshot({ normalizedSource: templateSource, sourceRevision: 0 }, true);
    const document = compileDslDocument(templateSource, { preparsed: parsed, stagedRootScalarReferenceRoles: true, assignedStatementIds: new Map(parsed.statements.map((_, index) => [index, `statement:template:${index}`])) });
    const index = createModuleSemanticRangeIndex(document);
    const token = (name: string, from = 0) => index.tokens.find((candidate) => templateSource.slice(candidate.from, candidate.to) === name && candidate.from >= from);
    const privateReference = token("lineA", templateSource.indexOf("private="));
    const parameterReference = token("lineParam", templateSource.indexOf("parameter="));
    const exportInstance = token("instance", templateSource.indexOf("export="));
    const exportMember = token("Export", templateSource.indexOf("export="));
    expect(privateReference?.target).toEqual({ kind: "moduleSource", statementId: "statement:template:6" });
    expect(parameterReference?.target).toEqual({ kind: "moduleParameter", slot: { definitionStatementId: "statement:template:5", parameterIndex: 0 } });
    expect(exportInstance?.target).toEqual({ kind: "moduleInstance", statementId: "statement:template:7" });
    const exportSlot = { kind: "moduleExportSlot", statementId: "statement:template:3", moduleStatementId: "statement:template:1", entryIndex: 0 } as const;
    expect(exportMember?.target).toEqual(exportSlot);
    const privateRange = index.tokens.find((candidate) => candidate.target.kind === "moduleSource" && candidate.target.statementId === "statement:template:6" && candidate.from === privateReference?.from);
    expect(privateRange && templateSource.slice(privateRange.from, privateRange.to)).toBe("lineA");
    expect(moduleSemanticTargetAt(index, privateReference!.from)).toEqual({ kind: "moduleSource", statementId: "statement:template:6" });
    const declaration = moduleSemanticDeclarationRange(index, privateReference!.target);
    expect(declaration && templateSource.slice(declaration.from, declaration.to)).toBe("lineA");
    const privateRename = analyzeModuleSemanticRename(templateSource, document, { kind: "moduleSource", statementId: "statement:template:6" }, "renamedLine");
    expect(privateRename.verdict).toBe("ok");
    if (privateRename.verdict === "ok") expect(privateRename.entries.map((entry) => entry.oldName)).toEqual(["lineA", "lineA"]);
    const parameterRename = analyzeModuleSemanticRename(templateSource, document, { kind: "moduleParameter", slot: { definitionStatementId: "statement:template:5", parameterIndex: 0 } }, "renamedParameter");
    expect(parameterRename.verdict).toBe("ok");
    if (parameterRename.verdict === "ok") expect(parameterRename.entries.map((entry) => entry.oldName)).toEqual(["lineParam", "lineParam"]);
    const exportRename = analyzeModuleSemanticRename(templateSource, document, exportSlot, "renamedExport");
    expect(exportRename.verdict).toBe("ok");
    if (exportRename.verdict === "ok") expect(exportRename.entries.map((entry) => entry.oldName)).toEqual(["Export", "Export"]);
  });

  it("keeps collection length references on their collection identities", () => {
    const collectionSource = [
      "nui 1",
      "const values: number[] = [1, 2]",
      "module M(items: number[]) {",
      "  const local: number[] = items",
      "  const localLength: number = local.length",
      "  const parameterLength: number = items.length",
      "}",
      "instance Use = M(items: values)"
    ].join("\n");
    const parsed = parseDslSnapshot({ normalizedSource: collectionSource, sourceRevision: 0 }, true);
    const document = compileDslDocument(collectionSource, {
      preparsed: parsed, stagedRootScalarReferenceRoles: true,
      assignedStatementIds: new Map(parsed.statements.map((_, index) => [index, `statement:collection:${index}`]))
    });
    const index = createModuleSemanticRangeIndex(document);
    const localReference = index.tokens.find((token) =>
      collectionSource.slice(token.from, token.to) === "local" && token.from > collectionSource.indexOf("localLength")
    );
    const moduleReference = index.tokens.find((token) =>
      collectionSource.slice(token.from, token.to) === "items" && token.from > collectionSource.indexOf("parameterLength")
    );
    expect(localReference?.target).toEqual({ kind: "moduleSource", statementId: "statement:collection:3" });
    expect(moduleReference?.target).toEqual({
      kind: "moduleParameter",
      slot: { definitionStatementId: "statement:collection:2", parameterIndex: 0 }
    });
  });
});
