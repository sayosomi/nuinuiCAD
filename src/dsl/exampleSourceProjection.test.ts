import { describe, expect, it } from "vitest";
import { compileDslDocument, parseDsl } from "@nuinuicad/nui-language";
import { compileCanonicalText, compileFreshCanonicalText } from "@nuinuicad/nui-language/document";
import librarySource from "../../test/fixtures/issue-1760/library.nui?raw";

describe("example authoring and formal source", () => {
  it("compiles persisted example inputs and retains an opener identity across edits", () => {
    const initial = compileFreshCanonicalText(librarySource, true);
    expect(initial.diagnostics).toEqual([]);
    expect(initial.doc.document.elements.map((element) => element.name)).toEqual(expect.arrayContaining(["Origin", "Sample", "Other", "BC"]));
    const index = initial.doc.statements.findIndex((statement) => statement.kind === "example");
    const id = initial.doc.statementMap.statementIdByStatementIndex?.get(index);
    expect(id).toBeTruthy();
    const edited = compileCanonicalText(initial, librarySource.replace("width: 60", "width: 75"));
    expect(edited.diagnostics).toEqual([]);
    expect(edited.doc.statementMap.statementIdByStatementIndex?.get(index)).toBe(id);
  });

  it("retains exact formal source positions and stable identities past a proven block", () => {
    const source = "nui 1\nexample {\n  invalid \"}\" // {\n}\npoint Base = coordinate(x: 100, y: 0)";
    const authored = compileFreshCanonicalText(source);
    const formal = compileDslDocument(source, {
      preparsed: parseDsl(source),
      assignedStatementIds: authored.currentCompiled.statementMap?.statementIdByStatementIndex,
      sourcePurpose: "formal-output"
    });
    expect(authored.diagnostics).toContainEqual(expect.objectContaining({ code: "unknown-dsl-keyword" }));
    expect(formal.diagnostics).toEqual([]);
    expect(formal.spans.sourceMap.source).toBe(source);
    expect(formal.statements.map((statement) => [statement.kind, statement.line])).toEqual([["version", 1], ["element", 5]]);
    expect(formal.statementMap?.statementIdByStatementIndex?.get(1))
      .toBe(authored.currentCompiled.statementMap?.statementIdByStatementIndex?.get(3));
    expect(formal.document?.elements.map((item) => item.name)).toEqual(["Base"]);
  });

  it.each([
    "example {\n  bad {\n}",
    "example {\n  /*\n}",
    "example named {\n}",
    "example {\n  namespace Inside {\n}",
    "example {\n}\nexample {\n}",
  ])("fails closed when the boundary is unproven (%s)", (example) => {
    const source = `nui 1\n${example}`;
    const compiled = compileDslDocument(source, { sourcePurpose: "formal-output" });
    expect(compiled.statements).toEqual(parseDsl(source).statements);
    expect(compiled.document).toBeNull();
  });

  it("preserves the requirement that the version precede the example", () => {
    const source = "example {\n}\nnui 1";
    const compiled = compileDslDocument(source, { sourcePurpose: "formal-output" });
    expect(compiled.document).toBeNull();
    expect(compiled.diagnostics).toContainEqual(expect.objectContaining({ code: "version-declaration-not-first" }));
  });

  it("rejects a mixed transformation without applying its valid targets", () => {
    const source = [
      "nui 1",
      "line Base = segment(start: (0, 0), end: (100, 0))",
      "example {",
      "  line Copy = from(source: Base)",
      "  move [Copy, Base](from: (0, 0), to: (0, 30))",
      "}"
    ].join("\n");
    const compiled = compileFreshCanonicalText(source);
    expect(compiled.diagnostics).toContainEqual(expect.objectContaining({ code: "example-external-transformation-target" }));
    expect(compiled.currentCompiled.transformationRecipes ?? []).toEqual([]);
  });
});

describe("example lexical resolution", () => {
  it("resolves shared outer declarations and isolates same-name trial geometry", () => {
    const source = [
      "nui 1",
      "point Origin = coordinate(x: 100, y: 0)",
      "layer Marks",
      "example {",
      "  layer Marks",
      "  point Origin in Marks = coordinate(x: 0, y: 0)",
      "  line Trial = segment(start: Origin, end: ::Origin)",
      "}",
      "line Formal in Marks = segment(start: Origin, end: (200, 0))"
    ].join("\n");
    const compiled = compileFreshCanonicalText(source);
    expect(compiled.diagnostics).toEqual([]);
    const { statementMap } = compiled.doc;
    expect(statementMap.statementIdByStatementIndex?.get(1)).not.toBe(statementMap.statementIdByStatementIndex?.get(5));
    expect(statementMap.statementIdByStatementIndex?.get(2)).not.toBe(statementMap.statementIdByStatementIndex?.get(4));

    const illegal = compileFreshCanonicalText(`${source}\nline Leak = from(source: Trial)`);
    expect(illegal.diagnostics).toContainEqual(expect.objectContaining({ severity: "error" }));
  });

  it("allows an independent drawable to transform an outer value without moving its owner", () => {
    const source = [
      "nui 1",
      "line Base = segment(start: (0, 0), end: (100, 0))",
      "example {",
      "  line Copy = from(source: Base)",
      "  move Copy(from: (0, 0), to: (0, 30))",
      "}"
    ].join("\n");
    const compiled = compileFreshCanonicalText(source);
    expect(compiled.diagnostics).toEqual([]);
    const copy = compiled.doc.document.elements.find(item => item.name === "Copy")!;
    expect(compiled.doc.transformationRecipes).toEqual([
      expect.objectContaining({ targets: [expect.objectContaining({ ownerId: copy.id })] })
    ]);
  });
});

it("example Style errors are omitted only for a structurally proven formal block", () => {
  const source = "nui 1\nexample [Missing] {\n  point Trial = coordinate(x: 1, y: 2)\n}\npoint Formal = coordinate(x: 5, y: 6)";
  const authored = compileFreshCanonicalText(source);
  const failure = authored.diagnostics.find(diagnostic => diagnostic.code === "undefined-drawing-style");
  expect(failure?.physicalSpan?.segments.map(range => source.slice(range.from, range.to))).toEqual(["Missing"]);
  const formal = compileDslDocument(source, {
    preparsed: parseDsl(source),
    assignedStatementIds: authored.currentCompiled.statementMap?.statementIdByStatementIndex,
    sourcePurpose: "formal-output"
  });
  expect(formal.diagnostics).toEqual([]);
  expect(formal.document?.elements.map(element => [element.name, element.exampleDrawingStyle])).toEqual([["Formal", undefined]]);
  const unclosed = source.replace("[Missing]", "[Missing");
  expect(compileDslDocument(unclosed, { sourcePurpose: "formal-output" }).document).toBeNull();
});
