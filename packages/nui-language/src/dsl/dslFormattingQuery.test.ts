/// <reference lib="dom" />
/// <reference types="vite/client" />

import { describe, expect, it } from "vitest";
import {
  compileDslDocument,
  parseDsl,
  parseDslSnapshot,
  queryDslFormatting,
  scanDslSource,
  type DslFormattingOptions,
  type DslFormattingSourceRange
} from "../index";
import {
  compileCanonicalText,
  compileFreshCanonicalText,
  isLastGoodDslDocument
} from "../document/canonicalDocument";
import { evaluateElementsReference } from "../../../../src/geometry/evaluationEngine";
import { buildEvaluationOptions } from "../../../../src/geometry/productionEvaluationContext";

it("#1831 keeps authored suffixes intact while formatting their enclosing statements", () => {
  const source = [
    "nui 1", "point P = coordinate(x: 5(step: 0.1, max: 10), y: -2(min: -4, max: 0))",
    "style S {", "width: 1.5px(step: .1, max: 3),", "}"
  ].join("\n");
  const formatted = applyEdits(source, format(source));
  expect(formatted).not.toBe(source);
  expect(formatted).toContain("5(step: 0.1, max: 10)");
  expect(formatted).toContain("-2(min: -4, max: 0)");
  expect(formatted).toContain("1.5px(step: .1, max: 3)");
  expect(compileDslDocument(formatted).diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
});

it("#2561 keeps unassigned references exact and idempotent on format and reopen", () => {
  const source = "nui 1\npoint A = coordinate(x:1,y:2)\nline L = segment(start:<?>,end:<?>)\npoint Later = coordinate(x:3,y:4)";
  const formatted = applyEdits(source, format(source));
  expect(formatted).not.toBe(source);
  expect(formatted.match(/<\?>/g)).toEqual(["<?>", "<?>"]);
  expect(format(formatted)).toEqual([]);
  const compiled = compileDslDocument(formatted);
  expect(compiled.document).toBeNull();
  expect(compiled.diagnostics.map(item => item.code)).toEqual([
    "unassigned-geometry-reference", "unassigned-geometry-reference"
  ]);
  expect(compiled.unassignedReferenceDraft?.compiled.document?.elements.map(item => item.name)).toEqual(["A", "Later"]);
});

const defaultOptions: DslFormattingOptions = { tabSize: 2, insertSpaces: true };

const format = (
  source: string,
  options: DslFormattingOptions = defaultOptions,
  selectionRange?: DslFormattingSourceRange
) => queryDslFormatting({ normalizedSource: source, options, ...(selectionRange ? { selectionRange } : {}) });

const applyEdits = (
  source: string,
  edits: ReturnType<typeof queryDslFormatting>
): string => {
  let result = source;
  for (const edit of [...edits].sort((left, right) => right.range.from - left.range.from)) {
    result = `${result.slice(0, edit.range.from)}${edit.newText}${result.slice(edit.range.to)}`;
  }
  return result;
};

const formatText = (source: string, options: DslFormattingOptions = defaultOptions) =>
  applyEdits(source, format(source, options));

it("#2165 keeps the annotated const and exact Layer identity after formatting and reopen", () => {
  const source = [
    "nui 1", "layer Guide", "namespace G {",
    "const A : point in Guide = coordinate(x: 3, y: 4)",
    "line L = segment(start: (0, 0), end: A)", "}"
  ].join("\n");
  const formatted = formatText(source);
  expect(formatted).toMatch(/^ {2}const A\s*:\s*point in Guide = coordinate\(/m);
  const reopened = compileFreshCanonicalText(formatted);
  expect(reopened.status).not.toBe("fatal");
  if (reopened.status === "fatal") return;
  const compiled = reopened.doc;
  const index = compiled.statements.findIndex(item => item.kind === "typedDeclaration");
  expect(compiled.statements[index]?.kind === "typedDeclaration"
    && compiled.statements[index].initializer.replace(/\s/g, "")).toBe("coordinate(x:3,y:4,)");
  const layer = compiled.sourceLexicalNamespace?.layerDeclarations.find(item => item.name === "Guide");
  expect(layer).toBeDefined();
  expect(compiled.sourceLexicalNamespace?.layerMembershipsByStatementIndex.get(index))
    .toMatchObject({ layerIdentity: layer!.statementId, explicit: true });
  expect(compiled.statementMap?.elementIdByStatementIndex.has(index)).toBe(false);
});

it("#2386 formats and reopens a const Style list before its Layer", () => {
  const source = [
    "nui 1", "style Guide {", "  width: 2px,", "}", "style Accent {", "  color: accent,", "}",
    "layer Ink", "const Anchor: point [Guide,Accent] in Ink = coordinate(x:3,y:4)"
  ].join("\n");
  const formatted = applyEdits(source, format(source));
  expect(format(formatted)).toEqual([]);
  const reopened = compileDslDocument(formatted);
  expect(reopened.diagnostics).toEqual([]);
  const declaration = reopened.statements.find(statement => statement.kind === "typedDeclaration");
  expect(declaration).toMatchObject({ modifierNames: ["Guide", "Accent"], layerReference: "Ink" });
});

const expectNonOverlappingEdits = (edits: ReturnType<typeof queryDslFormatting>) => {
  const ordered = [...edits].sort((left, right) => left.range.from - right.range.from);
  for (let index = 1; index < ordered.length; index += 1) {
    expect(ordered[index - 1]!.range.to).toBeLessThanOrEqual(ordered[index]!.range.from);
  }
};

const compileAndEvaluate = (source: string) => {
  const parsed = parseDsl(source);
  const assignedStatementIds = new Map(
    parsed.statements.map((_, index) => [index, `formatter-statement-${index}`] as const)
  );
  const compiled = compileDslDocument(source, { preparsed: parsed, assignedStatementIds });
  expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
  expect(isLastGoodDslDocument(compiled)).toBe(true);
  if (!isLastGoodDslDocument(compiled)) throw new Error("expected valid formatter fixture");
  const evaluation = evaluateElementsReference(
    compiled.document.elements,
    buildEvaluationOptions({
      compiledDocument: compiled,
      evaluationLimitIndex: compiled.document.evaluationLimitIndex
    })
  );
  return { compiled, evaluation };
};

describe("nui source formatting query", () => {
  it.each([
    { tabSize: 2, insertSpaces: true },
    { tabSize: 4, insertSpaces: true },
    { tabSize: 4, insertSpaces: false }
  ])("#1652 keeps concatenated label bytes and evaluation through document and selection formatting %j", (options) => {
    const source = [
      "nui 1",
      "const Score: number = 3",
      "namespace G {",
      " text N = label(",
      '  text: "A  ${Score}\\n" + // keep this comment',
      ' "日本 + /* literal */  " + "B",',
      "  anchor: (0,0), size: 3,",
      " )",
      "}",
      "point Outside=coordinate(x:0,y:0)"
    ].join("\n");
    const optionsRange = { from: source.indexOf(" text N"), to: source.indexOf("\n}") };
    const evaluated = (text: string) => [...compileAndEvaluate(text).evaluation.computedGeometry.values()]
      .flatMap(geometry => geometry.kind === "text" ? [geometry.text] : []);
    expect(evaluated(source)).toEqual(["A  3\n日本 + /* literal */  B"]);
    for (const range of [undefined, optionsRange]) {
      const edits = format(source, options, range);
      expect(edits.length).toBeGreaterThan(0);
      const formatted = applyEdits(source, edits);
      expect(formatted).toContain('"A  ${Score}\\n" + // keep this comment');
      expect(formatted).toContain('"日本 + /* literal */  " + "B"');
      expect(evaluated(formatted)).toEqual(evaluated(source));
      if (range) {
        expect(edits.every(edit => edit.range.from >= range.from && edit.range.to <= range.to)).toBe(true);
        const newRange = { from: formatted.indexOf("\n", formatted.indexOf("group G")) + 1, to: formatted.indexOf("\n}") };
        expect(format(formatted, options, newRange)).toEqual([]);
      } else {
        expect(format(formatted, options)).toEqual([]);
      }
    }
  });

  it.each([
    { value: '"A\nB"', code: "physical-newline-in-string" },
    { value: '"A" +', code: "missing-operand" }
  ])("#1652 preserves invalid label bytes but formats the following declaration ($code)", ({ value, code }) => {
    const invalid = ["text N = label(", " text: " + value + ",", " anchor: (0,0), size: 3,", ")"].join("\n");
    const source = ["nui 1", invalid, "point After = coordinate(", "   x: 1,", "   y: 2,", ")"].join("\n");
    const parsed = compileFreshCanonicalText(source);
    const problem = parsed.diagnostics.find(item => item.code === code);
    expect(problem).toBeDefined();
    expect(parsed.currentCompiled?.statements.some(item => item.name === "After")).toBe(true);
    if (code === "physical-newline-in-string") {
      const offset = source.indexOf("A\nB") + 1;
      expect(problem?.physicalSpan?.segments).toEqual([{ from: offset, to: offset + 1 }]);
      expect(parsed.currentCompiled?.statements.some(item => item.name === "N")).toBe(false);
    }
    const formatted = formatText(source);
    expect(formatted).toContain(invalid);
    expect(formatted).toContain("point After = coordinate(\n  x: 1,\n  y: 2,\n)");
  });

  it("preserves Style const references across formatting and a fresh reload (#1801)", () => {
    const source = [
      "nui 1",
      'const Ink: string = "#238946"',
      "style Fill {",
      "fill:Ink,",
      "width: Width,",
      "fillOpacity: Opacity,",
      "}",
      "const Width: number = 0",
      "const Opacity: number = 0.4",
      "line Ear [Fill] = polyline(points: [(0,0),(3,0),(2,2)], closed:true)"
    ].join("\n");
    const formatted = formatText(source);
    expect(formatted).toContain('const Ink: string = "#238946"');
    expect(formatted).toMatch(/^ {2}fill:\s*Ink,$/m);
    expect(formatted).toContain("  width: Width,");
    expect(formatted).toContain("  fillOpacity: Opacity,");
    const { compiled } = compileAndEvaluate(formatted);
    // Fresh compilation assigns new statement identities, but resolves the same suppliers.
    const expectedModifiers = [{
      name: "Fill",
      fill: { kind: "fixed", hex: "#238946" },
      widthPx: 0,
      fillOpacity: 0.4,
      sourceIdentity: expect.any(String),
      scalarSources: {
        fill: { name: "Ink", identity: expect.any(String) },
        widthPx: { name: "Width", identity: expect.any(String) },
        fillOpacity: { name: "Opacity", identity: expect.any(String) }
      }
    }];
    expect(compiled.document.modifiers).toEqual(expectedModifiers);
    const reload = compileFreshCanonicalText(formatted);
    expect(isLastGoodDslDocument(reload.doc)).toBe(true);
    expect(reload.doc.document.modifiers).toEqual(expectedModifiers);
  });

  it("formats anonymous Style clauses without inventing names (#1715)", () => {
    const source = ["nui 1", "style Guide {", "width: 2px,", "}", "layer Finished",
      "group Shapes=G::*", "apply Shapes(style:Guide)", "namespace G {", "line [Guide] in Finished = segment(start:(0,0),end:(10,0)) // keep", "}"
    ].join("\n");
    const formatted = formatText(source);
    expect(formatted).toContain("namespace G {");
    expect(formatted).toMatch(/apply Shapes\(style:\s*Guide\)/);
    expect(formatted).toContain("  line [Guide] in Finished = segment(");
    expect(formatted).toContain("// keep");
    const { compiled, evaluation } = compileAndEvaluate(formatted);
    expect(compiled.document.elements.map(element => [element.name, element.modifierNames]))
      .toEqual([["", ["Guide"]]]);
    expect(evaluation.errors).toEqual([]);
    expect(formatText(formatted)).toBe(formatted);
  });

  it("canonically indents nested hand/box groups and multiline polyline construction", () => {
    const source = [
      "nui 1",
      "namespace hand {",
      "namespace box {",
      "point left = coordinate(x:0,y:0)",
      "point right = coordinate(x:40,y:0)",
      "line border = polyline(points: [left, right], closed:true)",
      "}",
      "}"
    ].join("\n");

    expect(formatText(source)).toBe([
      "nui 1",
      "namespace hand {",
      "  namespace box {",
      "    point left = coordinate(",
      "      x: 0,",
      "      y: 0,",
      "    )",
      "    point right = coordinate(",
      "      x: 40,",
      "      y: 0,",
      "    )",
      "    line border = polyline(",
      "      points: [left, right],",
      "      closed: true,",
      "    )",
      "  }",
      "}"
    ].join("\n"));
  });

  it("preserves compiled statement identities, references, and evaluated geometry", () => {
    const source = [
      "nui 1",
      "namespace hand {",
      "namespace box {",
      "point left = coordinate(x: 0, y: 0)",
      "point right = coordinate(x: 40, y: 0)",
      "point top = coordinate(x: 20, y: 30)",
      "line border = polyline(points: [left, right, top], closed: true)",
      "}",
      "}"
    ].join("\n");
    const formatted = formatText(source);
    const original = compileAndEvaluate(source);
    const after = compileAndEvaluate(formatted);

    expect([...after.compiled.statementMap!.statementIdByStatementIndex!]).toEqual(
      [...original.compiled.statementMap!.statementIdByStatementIndex!]
    );
    expect(after.compiled.document.elements.map((element) => element.id)).toEqual(
      original.compiled.document.elements.map((element) => element.id)
    );
    const references = (compiled: typeof original.compiled) => compiled.document.elements
      .filter((element) => element.name === "border")
      .map((element) => ({
        start: "startPoint" in element ? element.startPoint : undefined,
        end: "endPoint" in element ? element.endPoint : undefined
      }));
    expect(references(after.compiled)).toEqual(references(original.compiled));
    expect(after.evaluation.errors).toEqual([]);
    expect(original.evaluation.errors).toEqual([]);
    expect([...after.evaluation.computedGeometry]).toEqual([...original.evaluation.computedGeometry]);
  });

  it("keeps a range-format edit inside the selected declaration bytes", () => {
    const source = [
      "// outside before",
      "namespace hand {",
      "  // outside in the group",
      "  point left = coordinate(x: 0, y: 0)",
      "  point right = coordinate(x: 40, y: 0)",
      "  line border = polyline(points: [left, right], closed:true)",
      "  // outside after",
      "}",
      "// outside at root"
    ].join("\n");
    const start = source.indexOf("  line border");
    const end = source.indexOf("\n", start);
    const selected: DslFormattingSourceRange = { from: start, to: end };
    const formatted = applyEdits(source, format(source, defaultOptions, selected));

    expect(formatted.slice(0, start)).toBe(source.slice(0, start));
    const delta = formatted.length - source.length;
    expect(formatted.slice(end + delta)).toBe(source.slice(end));
    expect(formatted).toContain("  line border = polyline(\n    points: [left, right],\n    closed: true,\n  )");
  });

  it.each([
    {
      label: "without an existing trailing comma",
      source: [
        "record Label(text: string)",
        "",
        "const item: Label = Label(",
        "      text: \"sample\"",
        "    )"
      ].join("\n")
    },
    {
      label: "with an existing trailing comma",
      source: [
        "record Label(text: string)",
        "",
        "const item: Label = Label(",
        "      text: \"sample\",",
        "    )"
      ].join("\n")
    }
  ])("canonicalizes single-argument multiline calls $label", ({ source }) => {
    const expected = [
      "record Label(text: string)",
      "",
      "const item: Label = Label(",
      "  text: \"sample\",",
      ")"
    ].join("\n");
    const formatted = formatText(source);

    expect(formatted).toBe(expected);
    expect(format(formatted)).toEqual([]);
  });

  it("canonicalizes nested one-argument calls with stable closing-delimiter alignment", () => {
    const source = [
      "nui 1",
      "record Label(text: string)",
      "record Pair(label: Label, title: string)",
      "const pair: Pair = Pair(label: Label(",
      "text: \"sample\"",
      "), title: \"sample\")"
    ].join("\n");

    const formatted = formatText(source);
    expect(formatted).toBe([
      "nui 1",
      "record Label(text: string)",
      "record Pair(",
      "  label: Label,",
      "  title: string,",
      ")",
      "const pair: Pair = Pair(",
      "  label: Label(",
      "    text: \"sample\",",
      "  ),",
      "  title: \"sample\",",
      ")"
    ].join("\n"));
    expect(format(formatted)).toEqual([]);
  });

  it("keeps inline and standalone comments with their arguments while formatting calls", () => {
    const source = [
      "nui 1",
      "record Label(text: string)",
      "record Pair(left: number, right: number)",
      "const item: Label = Label( // keep before text",
      "text: \"sample\" /* keep after text */)",
      "const pair: Pair = Pair(left: 1 /* keep after left */, /* keep before right */ right: 2)"
    ].join("\n");
    const formatted = formatText(source);
    const expected = [
      "nui 1",
      "record Label(text: string)",
      "record Pair(",
      "  left: number,",
      "  right: number,",
      ")",
      "const item: Label = Label(",
      "  // keep before text",
      "  text: \"sample\" /* keep after text */,",
      ")",
      "const pair: Pair = Pair(",
      "  left: 1 /* keep after left */,",
      "  /* keep before right */ right: 2,",
      ")"
    ].join("\n");

    expect(formatted).toBe(expected);
    expect(scanDslSourceForComments(formatted)).toEqual(scanDslSourceForComments(source));
    expect(formatted.indexOf("/* keep after left */")).toBeLessThan(formatted.indexOf("/* keep before right */"));
    expect(formatted.indexOf("/* keep before right */")).toBeLessThan(formatted.indexOf("right: 2"));
    const before = compileAndEvaluate(source);
    const after = compileAndEvaluate(formatted);
    expect(after.compiled.statements.map((statement) => statement.kind)).toEqual(
      before.compiled.statements.map((statement) => statement.kind)
    );
    const orderedEdits = format(source).sort((left, right) => left.range.from - right.range.from);
    for (let index = 1; index < orderedEdits.length; index += 1) {
      expect(orderedEdits[index - 1]!.range.to).toBeLessThanOrEqual(orderedEdits[index]!.range.from);
    }
    expect(format(formatted)).toEqual([]);
  });

  it.each([
    {
      label: "same-line trailing comment",
      argumentLine: "  text: \"sample\" // comment",
      expectedArgumentLine: "  text: \"sample\", // comment"
    },
    {
      label: "same-line trailing comment with extra separator whitespace",
      argumentLine: "  text: \"sample\"    // comment",
      expectedArgumentLine: "  text: \"sample\", // comment"
    },
    {
      label: "standalone trailing comment",
      argumentLine: "  text: \"sample\"\n  // comment",
      expectedArgumentLine: "  text: \"sample\",\n  // comment"
    }
  ])("places a missing trailing comma before a $label in one pass", ({ argumentLine, expectedArgumentLine }) => {
    const source = [
      "nui 1",
      "// outside before",
      "record Label(text: string)",
      "",
      "const item: Label = Label(",
      argumentLine,
      ")",
      "// outside after"
    ].join("\n");
    const expected = [
      "nui 1",
      "// outside before",
      "record Label(text: string)",
      "",
      "const item: Label = Label(",
      expectedArgumentLine,
      ")",
      "// outside after"
    ].join("\n");
    const start = source.indexOf("const item:");
    const end = source.indexOf("\n// outside after");
    const selection = { from: start, to: end };
    const edits = format(source, defaultOptions, selection);
    const formatted = applyEdits(source, edits);

    expectNonOverlappingEdits(edits);
    expect(formatted).toBe(expected);
    expect(formatted.slice(0, start)).toBe(source.slice(0, start));
    expect(formatted.slice(formatted.indexOf("\n// outside after"))).toBe(source.slice(end));
    expect(scanDslSourceForComments(formatted)).toEqual(scanDslSourceForComments(source));
    expect(format(formatted)).toEqual([]);

    const before = compileAndEvaluate(source);
    const after = compileAndEvaluate(formatted);
    expect(after.compiled.statements.map((statement) => statement.kind)).toEqual(
      before.compiled.statements.map((statement) => statement.kind)
    );
    expect(after.evaluation.errors).toEqual(before.evaluation.errors);
    expect([...after.evaluation.computedGeometry]).toEqual([...before.evaluation.computedGeometry]);
  });

  it("keeps an existing comma before a same-line comment without duplicating it", () => {
    const source = [
      "record Label(text: string)",
      "",
      "const item: Label = Label(",
      "      text: \"sample\", // comment",
      "    )"
    ].join("\n");
    const expected = [
      "record Label(text: string)",
      "",
      "const item: Label = Label(",
      "  text: \"sample\", // comment",
      ")"
    ].join("\n");

    const formatted = formatText(source);
    expect(formatted).toBe(expected);
    expect(scanDslSourceForComments(formatted)).toEqual(scanDslSourceForComments(source));
    expect(format(formatted)).toEqual([]);
  });

  it("keeps nested trailing comments with their argument and aligns both closing delimiters", () => {
    const source = [
      "nui 1",
      "record Label(text: string)",
      "record Pair(label: Label, title: string)",
      "const pair: Pair = Pair(label: Label(",
      "text: \"sample\" // nested",
      "), title: \"other\")"
    ].join("\n");
    const expected = [
      "nui 1",
      "record Label(text: string)",
      "record Pair(",
      "  label: Label,",
      "  title: string,",
      ")",
      "const pair: Pair = Pair(",
      "  label: Label(",
      "    text: \"sample\", // nested",
      "  ),",
      "  title: \"other\",",
      ")"
    ].join("\n");
    const edits = format(source);
    const formatted = applyEdits(source, edits);

    expectNonOverlappingEdits(edits);
    expect(formatted).toBe(expected);
    expect(scanDslSourceForComments(formatted)).toEqual(scanDslSourceForComments(source));
    expect(format(formatted)).toEqual([]);

    const before = compileAndEvaluate(source);
    const after = compileAndEvaluate(formatted);
    expect(after.compiled.statements.map((statement) => statement.kind)).toEqual(
      before.compiled.statements.map((statement) => statement.kind)
    );
    expect(after.evaluation.errors).toEqual(before.evaluation.errors);
    expect([...after.evaluation.computedGeometry]).toEqual([...before.evaluation.computedGeometry]);
  });

  it("respects indentation width and tabs", () => {
    const source = "namespace G {\npoint P = coordinate(x:0,y:0)\n}";
    expect(formatText(source, { tabSize: 4, insertSpaces: true })).toContain(
      "    point P = coordinate(\n        x: 0,\n        y: 0,\n    )"
    );
    expect(formatText(source, { tabSize: 4, insertSpaces: false })).toBe(
      "namespace G {\n\tpoint P = coordinate(\n\t\tx: 0,\n\t\ty: 0,\n\t)\n}"
    );
  });

  it("indents nested modules, record definitions and constructors, arrays, and value blocks", () => {
    const source = [
      "record Pair(left: number,right: number)",
      "module Box(width:number,height:number) {",
      "const values: number[] = [",
      "1,",
      "2,",
      "]",
      "const pair: Pair = Pair(left:1,right:2)",
      "const selected: number = if (flag) {",
      "1",
      "} else {",
      "2",
      "}",
      "}"
    ].join("\n");
    const formatted = formatText(source);

    expect(formatted).toContain("record Pair(\n  left: number,\n  right: number,\n)");
    expect(formatted).toContain("module Box(\n  width: number,\n  height: number,\n) {");
    expect(formatted).toContain("  const values: number[] = [\n    1,\n    2,\n  ]");
    expect(formatted).toContain("  const pair: Pair = Pair(\n    left: 1,\n    right: 2,\n  )");
    expect(formatted).toContain("    1\n  } else {\n    2\n  }");
  });

  it("preserves comments, quoted strings, blank lines, references, layers, and transformations", () => {
    const source = [
      "// keep me",
      "layer paper",
      "namespace G {",
      "point A = coordinate(x:0,y:0) // end comment",
      "",
      "line L in paper = segment(start:lib::A, end:A)",
      "move L (from:A, to:L.end) // keep transformation comment",
      "const text: string = \"quoted // and } and )\"",
      "}",
      "/* block opener */",
      "point Outside = coordinate(x:0,y:0)"
    ].join("\n");
    const formatted = formatText(source);
    const comments = (value: string) => scanDslSourceForComments(value);

    expect(comments(formatted)).toEqual(comments(source));
    expect(formatted).toContain("  line L in paper = segment(\n    start: lib::A,\n    end: A,\n  )");
    expect(formatted).toContain("  move L (\n    from: A,\n    to: L.end,\n  ) // keep transformation comment");
    expect(formatted).toContain("  const text: string = \"quoted // and } and )\"");
    expect(formatted).toContain("\n\n  line L");
  });

  it("keeps numeric operator continuations deeper than their declarations", () => {
    const source = [
      "namespace G {",
      "const leading: number = 1",
      "     + 2",
      "const trailing: number = 1 +",
      "  2",
      "}"
    ].join("\n");
    expect(formatText(source)).toBe([
      "namespace G {",
      "  const leading: number = 1",
      "    + 2",
      "  const trailing: number = 1 +",
      "    2",
      "}"
    ].join("\n"));
  });

  it("keeps an operator-leading RHS attached when formatting an equal-prefix input", () => {
    const source = ["namespace G {", "  const a: number = 5", "  - 3", "  const intact: number = 20", "}"].join("\n");
    const formatted = formatText(source);
    expect(formatted).toBe(["namespace G {", "  const a: number = 5", "    - 3", "  const intact: number = 20", "}"].join("\n"));
    expect(format(formatted)).toEqual([]);
  });

  it("leaves incomplete calls and missing values unchanged while formatting independent safe statements", () => {
    const missingValue = "const broken: number = helper(first: , second: 2)";
    const incomplete = "const unfinished: number = helper(first: 1,\nsecond: 2";
    const source = [
      missingValue,
      incomplete,
      "namespace safe {",
      "point P = coordinate(x:0,y:0)",
      "}",
      "const independent: number = 4"
    ].join("\n");
    const formatted = formatText(source);

    expect(formatted).toContain(missingValue);
    expect(formatted).toContain(incomplete);
    expect(formatted).toContain("namespace safe {\n  point P = coordinate(\n    x: 0,\n    y: 0,\n  )\n}");
    expect(formatted).toContain("const independent: number = 4");
    expect(format(formatted)).toEqual([]);
  });

  it("preserves production statement and drawable identities through canonical recompilation", () => {
    const source = [
      "nui 1",
      "record Label(text: string)",
      "const item: Label = Label(text: \"sample\")",
      "namespace hand {",
      "namespace box {",
      "point left = coordinate(x: 0, y: 0)",
      "point right = coordinate(x: 40, y: 0)",
      "point top = coordinate(x: 20, y: 30)",
      "line border = polyline(points: [left, right, top], closed: true)",
      "}",
      "}"
    ].join("\n");
    const initial = compileFreshCanonicalText(source);
    expect(initial.status).toBe("valid");
    const formattedSource = formatText(initial.sourceText);
    const revised = compileCanonicalText(initial, formattedSource);
    expect(revised.status).toBe("valid");

    const initialStatementIds = initial.doc.statementMap.statementIdByStatementIndex!;
    const revisedStatementIds = revised.doc.statementMap.statementIdByStatementIndex!;
    for (const [statementIndex, identity] of initialStatementIds) {
      expect(revisedStatementIds.get(statementIndex)).toBe(identity);
    }
    expect(revisedStatementIds.size).toBe(initialStatementIds.size);
    const initialElementIds = initial.doc.statementMap.elementIdByStatementIndex;
    const revisedElementIds = revised.doc.statementMap.elementIdByStatementIndex;
    expect([...revisedElementIds]).toEqual([...initialElementIds]);
    const identityKinds = new Set(initial.doc.statements.map((statement, index) =>
      initialStatementIds.has(index) ? statement.kind : null
    ));
    expect(identityKinds).toContain("recordDefinition");
    expect(identityKinds).toContain("typedDeclaration");
    expect(identityKinds).toContain("element");

    expect(revised.doc.document.elements).toEqual(initial.doc.document.elements);
    const evaluationFor = (result: typeof initial) => evaluateElementsReference(
      result.doc.document.elements,
      buildEvaluationOptions({
        compiledDocument: result.doc,
        evaluationLimitIndex: result.doc.document.evaluationLimitIndex
      })
    );
    const beforeEvaluation = evaluationFor(initial);
    const afterEvaluation = evaluationFor(revised);
    expect(afterEvaluation.errors).toEqual(beforeEvaluation.errors);
    expect(afterEvaluation.errors).toEqual([]);
    expect([...afterEvaluation.computedGeometry]).toEqual([...beforeEvaluation.computedGeometry]);
    expect(format(formattedSource)).toEqual([]);
  });

  it("formats safe statements when an unrelated compiler diagnostic is present", () => {
    const source = [
      "nui 1",
      "const broken: point = coordinate(x: missing, y: 20)",
      "line probe = segment(start: (10, 20), end: broken)",
      "point safe = coordinate(x:0,y:0)"
    ].join("\n");
    const parsed = parseDslSnapshot({ normalizedSource: source, sourceRevision: 0 });
    const compiled = compileDslDocument(source, {
      preparsed: parsed,
      assignedStatementIds: new Map(parsed.statements.map((_, index) => [index, `formatter-diagnostic-${index}`]))
    });
    expect(compiled.diagnostics.some((diagnostic) => diagnostic.severity === "error")).toBe(true);

    const formatted = formatText(source);
    expect(formatted).toContain("const broken: point = coordinate(\n  x: missing,\n  y: 20,\n)");
    expect(formatted).toContain("point safe = coordinate(\n  x: 0,\n  y: 0,\n)");
  });

  it("produces no edits on a second pass", () => {
    const source = "namespace G {\npoint A = coordinate(x:0,y:0)\nline AB = segment(start:A,end:(10,0))\n}";
    const once = formatText(source);
    expect(format(once)).toEqual([]);
  });

  it("fails closed for raw CRLF input and invalid selection bounds", () => {
    expect(format("namespace G {\r\npoint P\r\n}")).toEqual([]);
    expect(format("point P", defaultOptions, { from: 2, to: 100 })).toEqual([]);
  });
});

const scanDslSourceForComments = (source: string) => {
  return scanDslSource(source).lines.flatMap((line) => line.comments.map((comment) => comment.text));
};

it("#2268 preserves parent and knot argument order, references and comments", () => {
  const source = [
    "nui 1",
    "curve C = bezier(start:(0,0),end:(9,0),",
    "startLength:3, // preserve parent",
    "intermediates:[knot(point:(4,0),angle:0,incoming:.startLength,outgoing:.incoming)],",
    "endLength:.startLength)"
  ].join("\n");
  const formatted = applyEdits(source, format(source));
  expect(formatted).not.toBe(source);
  expect(scanDslSourceForComments(formatted)).toEqual(["// preserve parent"]);
  expect(formatted.indexOf("startLength:")).toBeLessThan(formatted.indexOf("intermediates:"));
  expect(formatted.indexOf("incoming: .startLength")).toBeLessThan(formatted.indexOf("outgoing: .incoming"));
  expect(formatted).toContain("incoming: .startLength");
  expect(formatted).toContain("outgoing: .incoming");
  expect(formatted.indexOf("endLength:")).toBeGreaterThan(formatted.indexOf("intermediates:"));
  expect(format(formatted)).toEqual([]);
});

it("keeps an example Style header's order, comments and opener identity through formatting", () => {
  const source = "nui 1\nstyle Guide {\nwidth: 0.8px,\n}\nstyle Ink {\ncolor: accent,\n}\nexample [\nGuide, // first\nInk\n] {\npoint P = coordinate(x: 0, y: 0)\n}";
  const first = compileFreshCanonicalText(source);
  expect(first.diagnostics).toEqual([]);
  const formatted = applyEdits(source, format(source));
  expect(formatted).toContain("Guide, // first");
  const edited = compileCanonicalText(first, formatted);
  expect(edited.diagnostics).toEqual([]);
  const i = first.doc.statements.findIndex(statement => statement.kind === "example");
  expect(edited.doc.statements[i]?.modifierNames).toEqual(["Guide", "Ink"]);
  expect(edited.doc.statementMap.statementIdByStatementIndex!.get(i)).toBe(first.doc.statementMap.statementIdByStatementIndex!.get(i));
});

it("#1967 formats and reloads a public table without changing its comments, slot or geometry", () => {
  const source = [
    "nui 1", "module Maker(){", "namespace Frame{",
    "point Anchor = coordinate(x: 3,y: 4)", "}", "export {",
    "/// @en", "/// Public anchor.", "Visible: Frame::Anchor, // exact authored target", "}", "}",
    "instance One=Maker()", "point P = offset(from: One.Visible,dx: 1,dy: 2)"
  ].join("\n");
  const initial = compileFreshCanonicalText(source);
  const formatted = formatText(initial.sourceText);
  expect(formatted).toContain("  export {\n    /// @en\n    /// Public anchor.\n    Visible: Frame::Anchor, // exact authored target\n  }");
  const revised = compileCanonicalText(initial, formatted);
  expect(initial.status).toBe("valid");
  expect(revised.status).toBe("valid");
  const before = initial.doc.moduleSemanticAnalysis?.definitions[0]?.sourceExportEntries?.[0];
  const after = revised.doc.moduleSemanticAnalysis?.definitions[0]?.sourceExportEntries?.[0];
  expect(before?.targetSegments.map(segment => segment.name)).toEqual(["Frame", "Anchor"]);
  expect(after).toMatchObject({ name: "Visible", blockStatementId: before?.blockStatementId,
    entryIndex: 0, declarationStatementIds: before?.declarationStatementIds, targetStatementId: before?.targetStatementId });
  expect(after?.targetSegments.map(segment => segment.name)).toEqual(["Frame", "Anchor"]);
  const compiled = revised.doc;
  const point = compiled.document.elements.find(element => element.name === "P");
  expect(point).toBeDefined();
  const value = evaluateElementsReference(compiled.document.elements, buildEvaluationOptions({
    compiledDocument: compiled, evaluationLimitIndex: compiled.document.evaluationLimitIndex
  }));
  expect(value.errors).toEqual([]);
  expect(value.computedGeometry.get(point!.id)).toMatchObject({ kind: "point", x: 4, y: 6 });
  expect(format(formatted)).toEqual([]);
});

it("preserves retired Layer setting text when formatting without making it executable", () => {
  const source=["nui 1","layer Mark(visible:false) // keep","layer default(visible:false)","layer all Mark(visible:true)"].join("\n");
  const formatted=formatText(source);
  expect(formatted).toContain("// keep");
  expect(compileDslDocument(formatted).diagnostics.map(d=>d.code)).toEqual([
    "retired-activity-layerDeclaration-visible","retired-activity-layerConfiguration-visible","retired-activity-layerConfiguration-visible"
  ]);
  expect(compileDslDocument(formatted).document).toBeNull();
});

it("formats separate Layer declarations and contextual name all without a visibility configuration", () => {
  const source=["nui 1","layer all // keep","layer Seam","point Mark in Seam = coordinate( x:1, y:2 )"].join("\n");
  const formatted=formatText(source);
  expect(formatted).not.toBe(source);
  expect(formatted).toContain("// keep");
  const compiled=compileDslDocument(formatted);
  expect(compiled.diagnostics).toEqual([]);
  expect(compiled.document?.sourceNamedLayerVisibilitySettings).toBeUndefined();
  expect(compiled.sourceLexicalNamespace?.layerDeclarations.map(layer=>layer.name)).toEqual(["all","Seam"]);
});

it("#2835 preserves conditional public marker, slot and backing identity when formatting", () => {
  const source = [
    "nui 1", "module Piece(show:boolean){", "if(show){", "namespace G{",
    "point P = coordinate(x:1,y:2)", "}", "}", "export {", "/// Label when present.",
    "Label?:G::P, // conditional target", "}", "}",
    "instance A=Piece(show:true)", "point Read = coordinate(x:A.Label?#x ?? 99,y:0)"
  ].join("\n");
  const initial = compileFreshCanonicalText(source, true);
  expect(initial.diagnostics).toEqual([]);
  const formatted = formatText(initial.sourceText);
  expect(formatted).toContain("Label?:G::P, // conditional target");
  const revised = compileCanonicalText(initial, formatted);
  expect(revised.diagnostics).toEqual([]);
  const before = initial.doc.moduleSemanticAnalysis?.definitions[0]?.sourceExportEntries?.[0];
  const after = revised.doc.moduleSemanticAnalysis?.definitions[0]?.sourceExportEntries?.[0];
  expect(after).toMatchObject({ name: "Label", blockStatementId: before?.blockStatementId,
    targetStatementId: before?.targetStatementId, declarationStatementIds: before?.declarationStatementIds,
    conditionalPoint: before?.conditionalPoint });
  const marker = after?.optionalMarkerPhysicalSpan?.segments[0];
  expect(marker && formatted.slice(marker.from, marker.to)).toBe("?");
});

it("#2924 formatting preserves multiline hole evaluation and the following namespace",()=>{
  const source=["nui 1","const A:number=7","const B:number=6","namespace G {",
    'text T=label(text:"Result ${',"A +","  B",'} ${A}\\n",anchor:(0,0),size:3)',
    "point Inside=coordinate(x:1,y:1)","}", "point Outside=coordinate(x:0,y:0)"].join("\n");
  const before=compileAndEvaluate(source);
  const formatted=applyEdits(source,format(source));
  const after=compileAndEvaluate(formatted);
  const texts=(evaluation:typeof before.evaluation)=>[...evaluation.computedGeometry.values()].flatMap(row=>row.kind==="text"?[row.text]:[]);
  expect(texts(before.evaluation)).toEqual(["Result 13 7\n"]);
  expect(texts(after.evaluation)).toEqual(texts(before.evaluation));
  expect(format(formatted)).toEqual([]);
  expect(formatted).toMatch(/^ {2}point Inside/m);
  expect(formatted).toMatch(/^point Outside/m);
});

it.each(["document","range"] as const)("#2559 formats an authored endpoint-measurement continuation as one logical statement (%s)",mode=>{
  const source=["nui 1","namespace G {",
    "  line L = segment(start:(0,0),end:(10,0))","  line M = segment(start:(0,0),end:(0,10))",
    "  const Turn: number =","    angle(L#start, L#end)","     - angle(M#start, M#end) // retain",
    "  point Result = coordinate(x: Turn, y: 0)","}"].join("\n");
  const range={from:source.indexOf("  const Turn:"),to:source.indexOf("\n  point Result")};
  const observe=(text:string)=>{
    const parsed=parseDslSnapshot({normalizedSource:text,sourceRevision:1});
    expect(parsed.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
    const turn=parsed.statements.find(s=>s.kind==="typedDeclaration"&&s.name==="Turn");
    if(!turn||turn.kind!=="typedDeclaration")throw Error("missing Turn");
    const physical=text.slice(turn.documentRange.from,turn.documentRange.to);
    expect(physical).toContain("angle(L#start, L#end)");
    expect(physical).toContain("- angle(M#start, M#end)");
    expect(physical).not.toContain("point Result");
    expect(turn.initializer.replace(/\s/g,"")).toBe("angle(L#start,L#end)-angle(M#start,M#end)");
    const snapshot=compileFreshCanonicalText(text);
    expect(snapshot.status).toBe("valid");
    const compiled=snapshot.doc;
    expect(compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
    if(!isLastGoodDslDocument(compiled))throw Error("invalid formatted document");
    const result=evaluateElementsReference(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document.evaluationLimitIndex}));
    expect(result.errors).toEqual([]);
    const point=[...result.computedGeometry.values()].find(g=>g.kind==="point"&&g.name==="Result");
    expect(point).toMatchObject({kind:"point",x:-90,y:0});
  };
  observe(source);
  const formatted=applyEdits(source,format(source,defaultOptions,mode==="range"?range:undefined));
  observe(formatted);
  expect(formatted).toContain("\n    - angle(M#start, M#end) // retain");
  expect(formatted).not.toContain("\n  - angle");
  if(mode==="range")expect(formatted.slice(formatted.indexOf("\n  point Result"))).toBe(source.slice(range.to));
  const fragmentStart=source.indexOf("     - angle");
  expect(format(source,defaultOptions,{from:fragmentStart,to:range.to})).toEqual([]);
  const nextRange={from:formatted.indexOf("  const Turn:"),to:formatted.indexOf("\n  point Result")};
  expect(format(formatted,defaultOptions,mode==="range"?nextRange:undefined)).toEqual([]);
});

it("#2163 preserves the authored selected-occurrence loop member and its selector through formatting",()=>{
 const source=["nui 1","for i in range(min:0,max:1,step:1) {","point Mark=coordinate(x:i,y:0)","}","const Index:number=1","const Read:number=Mark[Index].loop.i"].join("\n");
 const formatted=formatText(source);
 expect(formatted).not.toBe(source);
 expect(formatted).toContain("Mark[Index].loop.i");
 expect(format(formatted)).toEqual([]);
 expect(compileFreshCanonicalText(formatted,true,true).diagnostics).toEqual([]);
});

it("#2559 keeps endpoint continuation and sewing declarations independent in the same document",()=>{
  const lines=["nui 1",
    "line Base=segment(start:(-20,0),end:(20,0))",
    "arc Rim=arc(center:(0,0),radius:20,start:0,end:180)",
    "point Slot=coordinate(x:0,y:20)",
    "line Axis=segment(start:(0,0),end:(0,10))",
    "const Turn:number =","  angle(Base#start, Base#end)","   - angle(Axis#start, Axis#end)",
    "panel P(outline:[base:Base,rim:Rim],marks:[slot:Slot])",
    "point Result=coordinate(x:Turn,y:0)"];
  const source=lines.join("\n");
  const initial=compileFreshCanonicalText(source);
  expect(initial.status).toBe("valid");
  const logicalRange={from:source.indexOf("const Turn"),to:source.indexOf("\npanel P")};
  const rangeFormatted=applyEdits(source,format(source,defaultOptions,logicalRange));
  expect(rangeFormatted).toContain("\n  - angle(Axis#start, Axis#end)");
  expect(rangeFormatted.slice(rangeFormatted.indexOf("\npanel P"))).toBe(source.slice(logicalRange.to));
  const full=formatText(source);
  expect(full).toContain("\n  - angle(Axis#start, Axis#end)");
  expect(full).toContain("outline: [base: Base, rim: Rim],");
  expect(full).toContain("marks: [slot: Slot],");
  expect(format(full)).toEqual([]);
  for(const text of [rangeFormatted,full]){
    const compiled=compileCanonicalText(initial,text);
    expect(compiled.status).toBe("valid");
    expect(compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
    if(!isLastGoodDslDocument(compiled.doc))throw Error("invalid mixed formatted document");
    const result=evaluateElementsReference(compiled.doc.document.elements,buildEvaluationOptions({compiledDocument:compiled.doc,evaluationLimitIndex:compiled.doc.document.evaluationLimitIndex}));
    expect(result.errors).toEqual([]);
    expect([...result.computedGeometry.values()].find(row=>row.name==="Result")).toMatchObject({kind:"point",x:-90,y:0});
  }
  const broken="panel P(outline:[base:Base,rim:],marks:[slot:Slot])";
  const invalid=source.replace(lines[8]!,broken);
  const invalidFull=formatText(invalid);
  expect(invalidFull).toContain(broken);
  expect(invalidFull).toContain("\n  - angle(Axis#start, Axis#end)");
  expect(format(invalidFull)).toEqual([]);
});
