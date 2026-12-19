import { expect, it } from "vitest";
import { compileDslDocument, parseDslSnapshot, queryDslCompletion, queryDslFormatting } from "@nuinuicad/nui-language";

const compile = (...lines: string[]) => {
  const source = ["nui 1", ...lines].join("\n");
  const preparsed = parseDslSnapshot({ normalizedSource: source, sourceRevision: 8 }, true);
  return compileDslDocument(source, {
    sourceRevision: 8, stagedRootScalarReferenceRoles: true, preparsed,
    assignedStatementIds: new Map(preparsed.statements.map((_, index) => [index, `statement:${index}`]))
  });
};

it.each([
  ["root", ["point top = coordinate(x: 4, y: 0)", "point P = offset(from: module::top, dx: 1, dy: 2)"]],
  ["Example", ["point top = coordinate(x: 4, y: 0)", "example {", "point P = offset(from: module::top, dx: 1, dy: 2)", "}"]],
  ["root/caller fallback", ["point top = coordinate(x: 4, y: 0)", "module Face() {", "point P = offset(from: module::top, dx: 1, dy: 2)", "}", "instance Read = Face()"]],
  ["parameter is not a drawing point", ["module Face(top: point) {", "point P = offset(from: module::top, dx: 1, dy: 2)", "}", "instance Read = Face(top: (0,0))"]],
  ["Group namespace", ["module Face() {", "group Group {", "point top = coordinate(x: 4, y: 0)", "}", "point P = offset(from: module::Group::top, dx: 1, dy: 2)", "}"]],
  ["Group fallback", ["module Face() {", "group G {", "point top = coordinate(x: 4, y: 0)", "point P = offset(from: module::top, dx: 1, dy: 2)", "}", "}"]],
  ["line target", ["module Face() {", "line top = segment(start: (0,0), end: (4,0))", "point P = offset(from: module::top, dx: 1, dy: 2)", "}"]],
  ["line slot", ["module Face() {", "point top = coordinate(x: 4, y: 0)", "point P = along(line: module::top, distance: 1)", "}"]],
  ["member", ["module Face() {", "point top = coordinate(x: 4, y: 0)", "point P = offset(from: module::top.start, dx: 1, dy: 2)", "}"]],
  ["index", ["module Face() {", "point top = coordinate(x: 4, y: 0)", "point P = offset(from: module::top[1], dx: 1, dy: 2)", "}"]],
  ["standalone typed initializer", ["module Face() {", "point top = coordinate(x: 4, y: 0)", "const Alias: point = module::top", "}"]],
  ["scalar selector", ["module Face() {", "point top = coordinate(x: 4, y: 0)", "point P = coordinate(x: module::top#x, y: 0)", "}"]],
  ["export fallback", ["point top = coordinate(x: 4, y: 0)", "export module Face() {", "export { Top: module::top }", "}", "instance Read = Face()"]],
  ["export wrong kind", ["export module Face() {", "line top = segment(start: (0,0), end: (4,0))", "export { Top: module::top }", "}"]],
  ["export selector", ["export module Face() {", "point top = coordinate(x: 4, y: 0)", "export { Top: module::top#x }", "}"]]
])("rejects unproved module:: use: %s", (_name, lines) => {
  const result = compile(...lines);
  expect(result.diagnostics.some(item => item.severity === "error")).toBe(true);
  expect(result.document).toBeNull();
});

it.each([
  ["group", ["group module {", "}"]],
  ["geometry", ["point module = coordinate(x: 0, y: 1)"]],
  ["binding", ["const module: number = 2"]],
  ["definition", ["module module() {", "}"]],
  ["parameter", ["module Face(module: number) {", "}"]],
  ["instance", ["module Face() {", "}", "instance module = Face()"]],
  ["layer", ["layer module"]],
  ["style", ["style module {", "  width: 2px", "}"]],
  ["module export", ["module Face() {", "point top = coordinate(x: 0, y: 1)", "export { module: top }", "}"]],
  ["file re-export", ['import "./parts.nui" as parts', "export parts::module"]],
  ["import alias", ['import "./parts.nui" as module']],
  ["record", ["record module(x: number)"]],
  ["record field", ["record Pair(module: number)"]],
  ["loop", ["for module in range(min: 0, max: 2, step: 1) {", "}"]],
  ["copy part", ["line L = segment(start: (0,0), end: (4,0))", "transformCopy Placed(startPoint: (0,0), endPoint: (8,4), parts: [module: L])"]],
  ["value-for", ["const inputs: number[] = [1]", "const values: number[] = for module in inputs { module + 1 }"]],
  ["scalar match", ["const input: number? = 1", "const result: number = match input { none => 0 some module => module }"]],
  ["loop carry", ["for i in range(min: 0, max: 2, step: 1) carry module: number = 0 {", "next module = 1", "}"]],
  ["choice option", ["module Face(mode: choice(module, other)) {", "}"]],
])("rejects the exact old authored name token: %s", (_name, lines) => {
  const source = ["nui 1", ...lines].join("\n");
  const result = compile(...lines);
  const errors = result.diagnostics.filter(item => item.code === "reserved-module-identifier");
  expect(errors).toHaveLength(1);
  const error = errors[0]!;
  expect(error.severity).toBe("error");
  const token = error.physicalSpan?.segments[0];
  expect(token && source.slice(token.from, token.to)).toBe("module");
  expect(result.document).toBeNull();
});

it("does not rebind an old legal module:: path when its legacy Group is reserved", () => {
  const source = [
    "nui 1", "module Face() {", "  point top = coordinate(x: 4, y: 0)",
    "  group module {", "    point top = coordinate(x: 40, y: 0)", "  }",
    "  point 見返し = offset(from: module::top, dx: 1, dy: 2)", "}",
    "instance Draw = Face()"
  ].join("\n");
  for (const sourcePurpose of ["authoring", "formal-output"] as const) {
    const result = compileDslDocument(source, { sourceRevision: 8, stagedRootScalarReferenceRoles: true, sourcePurpose });
    const error = result.diagnostics.find(item => item.code === "reserved-module-identifier");
    const start = source.indexOf("group module") + "group ".length;
    expect(error).toMatchObject({
      severity: "error", physicalSpan: { segments: [{ from: start, to: start + "module".length }] }
    });
    expect(result.document).toBeNull();
  }
});

it("preserves exact case/Unicode names, string values, comments, and the Module keyword", () => {
  const result = compile(
    "point module物 = coordinate(x: 0, y: 1)", "point Module = coordinate(x: 0, y: 1) // module",
    "module Face() {", "point top = coordinate(x: 0, y: 1)",
    'text Tag = label(anchor: module::top, text: "module", size: 2)', "}"
  );
  expect(result.diagnostics).toEqual([]);
  expect(result.document).toBeDefined();
});

it("preserves the explicit root in argument and export formatting", () => {
  const source = [
    "nui 1", "module Face() {", "point top = coordinate(x: 0, y: 0)",
    "point P = offset(from: module::top, dx: 2, dy: 3)", "export { top: module::top }", "}"
  ].join("\n");
  const edits = queryDslFormatting({ normalizedSource: source, options: { tabSize: 2, insertSpaces: true } });
  expect(edits.length).toBeGreaterThan(0);
  const formatted = [...edits].sort((a, b) => b.range.from - a.range.from)
    .reduce((text, { range, newText }) => text.slice(0, range.from) + newText + text.slice(range.to), source);
  expect(formatted.match(/module::top/g)).toHaveLength(2);
  expect(compileDslDocument(formatted).diagnostics).toEqual([]);
});

it("does not offer file or Group points as module:: candidates", () => {
  const source = [
    "nui 1", "point FilePoint = coordinate(x: 0, y: 0)", "module Face() {",
    "point top = coordinate(x: 5, y: 0)", "group Near {",
    "point GroupPoint = coordinate(x: 10, y: 0)",
    "point P = offset(from: module::top, dx: 1, dy: 2)", "}", "}"
  ].join("\n");
  const compiled = compileDslDocument(source, { sourceRevision: 8, stagedRootScalarReferenceRoles: true });
  expect(compiled.diagnostics).toEqual([]);
  const position = source.indexOf("module::") + "module::".length;
  const completion = queryDslCompletion({
    source: { normalizedSource: source, sourceRevision: 8 }, position,
    semantic: { sourceRevision: 8, compiled }
  });
  expect(completion?.candidates.map(item => item.label) ?? []).not.toEqual(expect.arrayContaining(["FilePoint"]));
  expect(completion?.candidates.map(item => item.label) ?? []).not.toEqual(expect.arrayContaining(["GroupPoint"]));
});

const directChoiceRows = [
  ["single-line", "export { const Mode: choice(module, other) = @module }"],
  ["multiline", "export {\n    const Mode: choice(\n      module,\n      other\n    ) = @module\n  }"]
] as const;

it.each(directChoiceRows.flatMap(([layout, row]) =>
  (["authoring", "formal-output"] as const).map(purpose => ({ layout, row, purpose }))
))("reserves the direct export const option ($layout, $purpose)", ({ row, purpose }) => {
  const source = ["nui 1", "module Face() {", "  " + row, "}", "instance FaceDraw = Face()"].join("\n");
  const optionStart = source.indexOf("module", source.indexOf("choice("));
  const compileExact = (text: string) => {
    const preparsed = parseDslSnapshot({ normalizedSource: text, sourceRevision: 8 }, true);
    return compileDslDocument(text, {
      sourceRevision: 8, stagedRootScalarReferenceRoles: true, sourcePurpose: purpose, preparsed,
      assignedStatementIds: new Map(preparsed.statements.map((_, index) => [index, `statement:${index}`]))
    });
  };
  const result = compileExact(source);
  expect(result.diagnostics.filter(item => item.code === "reserved-module-identifier")).toEqual([
    expect.objectContaining({
      severity: "error",
      physicalSpan: expect.objectContaining({ segments: [{ from: optionStart, to: optionStart + "module".length }] })
    })
  ]);
  expect(result.document).toBeNull();
  for (const name of ["Module", "moduleMode"]) {
    const control = compileExact(source.replace("module,", name + ",").replace("@module", "@" + name));
    expect(control.diagnostics).toEqual([]);
    expect(control.document).not.toBeNull();
  }
});
