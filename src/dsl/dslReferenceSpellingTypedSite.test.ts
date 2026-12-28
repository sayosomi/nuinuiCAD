import { describe, expect, it } from "vitest";
import { isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";
import { evaluateElementsReferencePayload } from "../geometry/evaluationEngine";
import { compileDslDocument, createModuleRuntimeContext, parseDslSnapshot, queryDslReferenceSpellingEdits } from "@nuinuicad/nui-language";

import { analyzeMultiDocumentModuleSemantics, buildMultiDocumentImportGraph, documentIdFromHost,
  moduleDeclarationContributor, savedSourceFingerprintFromHost } from "@nuinuicad/nui-language/workspace";

const fixture = (text: string) => {
  const source = { normalizedSource: ["nui 1", text].join("\n"), sourceRevision: 5 };
  const preparsed = parseDslSnapshot(source, true);
  const compiled = compileDslDocument(source.normalizedSource, { preparsed,
    assignedStatementIds: new Map(preparsed.statements.map((_, index) => [index, `typed-spelling:${index}`])) });
  return { source, compiled };
};

const use = (text: string, name: string) => {
  const { source, compiled } = fixture(text);
  const from = source.normalizedSource.lastIndexOf(name);
  expect(from).toBeGreaterThan(0);
  const edit = queryDslReferenceSpellingEdits(source, compiled, from + 1);
  return { source, compiled, from, edit, caret: from + 1 };
};

describe("typed reference spelling: declaration initializer", () => {
  it.each([
    ["::Section::width", "shorten", "width"],
    ["width", "expand", "::Section::width"]
  ] as const)("rewrites only %s and preserves the authored binding/version", (name, direction, replacement) => {
    const text = ["namespace Section {", "  const width: number = 7", `  const sample: number = sqrt(${name}) + 1`, "}"].join("\n");
    const { compiled, from, edit } = use(text, name);
    expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
    expect(edit[direction]).toEqual({ from, to: from + name.length, expectedText: name, newText: replacement });
    const changed = fixture(text.replace(`sqrt(${name})`, `sqrt(${replacement})`)).compiled;
    for (const candidate of [compiled, changed]) {
      expect(candidate.diagnostics.filter(d => d.severity === "error")).toEqual([]);
      const semantic = candidate.moduleSemanticAnalysis ?? candidate.sourceSemanticAnalysis;
      expect(semantic?.rootScalarExpressionsByStatementId.get("typed-spelling:3")?.expression.references).toMatchObject([
        { target: { kind: "documentBinding", statementId: "typed-spelling:2", bindingId: "binding:typed-spelling:2" } }
      ]);
      expect(candidate.bindingVersions?.versionIdsByBindingId.get("binding:typed-spelling:2")).toEqual(["typed-spelling:2"]);
    }
  });

  it("never shortens to the distinct same-value const in the inner Group", () => {
    const { edit, compiled } = use([
      "const width: number = 7", "namespace Section {", "  const width: number = 7",
      "  const sample: number = ::width + 1", "}"
    ].join("\n"), "::width");
    expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
    expect(edit).toEqual({});
  });

  it("permits a Group-qualified suffix but not a colliding bare name", () => {
    const { edit } = use([
      "namespace Section {", "  const width: number = 7", "}", "namespace Inner {", "  const width: number = 7",
      "  const sample: number = ::Section::width + 1", "}"
    ].join("\n"), "::Section::width");
    expect(edit.shorten?.newText).toBe("Section::width");
  });

  it("does not choose a nearer Module instance sharing the rooted Group name", () => {
    const { edit, compiled } = use([
      "namespace Section {", "  const metric: number = 7", "}",
      "module Maker() {", "  const metric: number = 99", "  export { metric }", "}",
      "namespace Inner {", "  instance Section = Maker()", "  const sample: number = ::Section::metric", "}"
    ].join("\n"), "::Section::metric");
    expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
    expect(edit).toEqual({});
  });

  it("refuses stale source, compiler identity disagreement and a poisoned owner", () => {
    const { source, compiled, caret } = use("const width: number = 7\nconst sample: number = ::width", "::width");
    expect(queryDslReferenceSpellingEdits(source, compiled, caret).shorten?.newText).toBe("width");
    expect(queryDslReferenceSpellingEdits({ ...source, sourceRevision: 6 }, compiled, caret)).toEqual({});
    const graph = compiled.bindingVersions!;
    const versions = new Map(graph.versionsById);
    const owner = versions.get("typed-spelling:2")!;
    versions.set(owner.id, { ...owner, initialState: { kind: "poisoned", reason: "invalid-declaration" } });
    expect(queryDslReferenceSpellingEdits(source, { ...compiled, bindingVersions: { ...graph, versionsById: versions } }, caret)).toEqual({});
    versions.set(owner.id, { ...owner, initializer: owner.initializer?.kind === "reference"
      ? { ...owner.initializer, bindingId: owner.bindingId } : undefined });
    expect(queryDslReferenceSpellingEdits(source, { ...compiled, bindingVersions: { ...graph, versionsById: versions } }, caret)).toEqual({});
  });

  it("uses exact named fallback buckets rather than enumerating the catalog", () => {
    const { source, compiled, caret } = use("const width: number = 7\nconst sample: number = ::width", "::width");
    const analysis = compiled.bindingAnalysis!;
    const catalog = analysis.catalog;
    const bounded = { ...catalog, sourceNamespaceBindingResolver: undefined, get bindings(): never {
      throw new Error("single candidate walked global bindings");
    } };
    expect(queryDslReferenceSpellingEdits(source, { ...compiled, bindingAnalysis: { ...analysis, catalog: bounded } }, caret)
      .shorten?.newText).toBe("width");
  });

  it("does not let optional-arm binders capture a rooted scalar", () => {
    const text = "const width: number = 7\nconst maybe: number? = 1\nconst sample: number = match maybe { none => ::width some width => ::width + width }";
    const { source, compiled, edit, from } = use(text, "::width");
    expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
    expect(edit).toEqual({});
    const first = source.normalizedSource.indexOf("::width");
    expect(queryDslReferenceSpellingEdits(source, compiled, first + 1).shorten?.newText).toBe("width");
    expect(queryDslReferenceSpellingEdits(source, compiled, from + "::width + ".length + 1)).toEqual({});
  });
});

describe("typed reference spelling: ordinary element expressions", () => {
  it("proves selected numeric slots and typed text holes separately", () => {
    const { source, compiled } = fixture([
      "const width: number = 7",
      "point P = coordinate(x: ::width, y: width + 1)",
      'text Tag = label(text: "${::width} ${sqrt(width)}", anchor: none)'
    ].join("\n"));
    expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
    const starts = [...source.normalizedSource.matchAll(/(?:::)?width/g)].map(match => match.index);
    for (const [i, from] of starts.slice(1).entries()) {
      const rooted = i % 2 === 0;
      const expectedText = rooted ? "::width" : "width";
      const direction = rooted ? "shorten" : "expand";
      const edit = queryDslReferenceSpellingEdits(source, compiled, from + 1)[direction];
      expect(edit).toEqual({ from, to: from + expectedText.length, expectedText, newText: rooted ? "width" : "::width" });
    }
    const atBuiltin = source.normalizedSource.indexOf("sqrt");
    expect(queryDslReferenceSpellingEdits(source, compiled, atBuiltin + 1)).toEqual({});
  });

  it("uses the exact continuation token, not its comment or neighboring coordinate", () => {
    const { source, compiled } = fixture([
      "const width: number = 7",
      "point P = coordinate(",
      "  x: ::width, // ::width here is not a reference",
      "  y: 3",
      ")"
    ].join("\n"));
    expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
    const name = source.normalizedSource.indexOf("::width");
    expect(queryDslReferenceSpellingEdits(source, compiled, name + 2).shorten?.newText).toBe("width");
    const comment = source.normalizedSource.lastIndexOf("::width");
    expect(queryDslReferenceSpellingEdits(source, compiled, comment + 2)).toEqual({});
  });

  it("does not mistake an inherited Bezier dependency for an authored occurrence", () => {
    const { source, compiled } = fixture([
      "const len: number = 6",
      "curve Probe = bezier(start: (0, 0), end: (100, 0), startLength: ::len, endLength: .startLength * 0.8 + len)"
    ].join("\n"));
    expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
    const root = source.normalizedSource.indexOf("::len");
    const local = source.normalizedSource.indexOf(".startLength");
    const later = source.normalizedSource.lastIndexOf("len");
    expect(queryDslReferenceSpellingEdits(source, compiled, root + 1).shorten?.newText).toBe("len");
    expect(queryDslReferenceSpellingEdits(source, compiled, local + 1)).toEqual({});
    expect(queryDslReferenceSpellingEdits(source, compiled, later + 1).expand?.newText).toBe("::len");
  });
});

describe("typed reference spelling: direct drawable properties", () => {
  it("edits each authored receiver without substituting its backing drawable", () => {
    const { source, compiled } = fixture([
      "point P = coordinate(x: 100, y: 50)",
      "const p: point = P",
      "const sample: number = ::P#x + ::p#y"
    ].join("\n"));
    expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
    const drawable = source.normalizedSource.indexOf("::P#x");
    const alias = source.normalizedSource.indexOf("::p#y");
    expect(queryDslReferenceSpellingEdits(source, compiled, drawable + 1).shorten)
      .toEqual({ from: drawable, to: drawable + 3, expectedText: "::P", newText: "P" });
    expect(queryDslReferenceSpellingEdits(source, compiled, drawable + 4)).toEqual({});
    expect(queryDslReferenceSpellingEdits(source, compiled, alias + 1).shorten)
      .toEqual({ from: alias, to: alias + 3, expectedText: "::p", newText: "p" });
  });

  it("does not shorten to a closer drawable with the same geometry", () => {
    const { edit, compiled } = use([
      "point P = coordinate(x: 100, y: 50)", "namespace Inner {",
      "  point P = coordinate(x: 100, y: 50)", "  const sample: number = ::P#x", "}"
    ].join("\n"), "::P");
    expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
    expect(edit).toEqual({});
  });
});

it("preserves a drawable property's slot in a typed text hole without const declarations", () => {
  const { source, compiled, from, edit } = use([
    "point P = coordinate(x: 100, y: 50)",
    'text Tag = label(text: "${::P#x} ${P#y}", anchor: none)'
  ].join("\n"), "::P");
  expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
  expect(edit.shorten).toEqual({ from, to: from + 3, expectedText: "::P", newText: "P" });
  const relative = source.normalizedSource.lastIndexOf("P#y");
  expect(queryDslReferenceSpellingEdits(source, compiled, relative).expand?.newText).toBe("::P");
});

it("shortens only the drawable operand of declared and inline point offsets", () => {
  const { source, compiled } = fixture([
    "point Origin = coordinate(x: 100, y: 50)",
    "const Shift: number = 5",
    "const P: point = ::Origin + (Shift, -10)",
    'text Tag = label(text: "close", anchor: ::Origin - (Shift, -10), size: 3)'
  ].join("\n"));
  expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
  const targets = [...source.normalizedSource.matchAll(/::Origin/g)].map(match => match.index);
  expect(targets).toHaveLength(2);
  for (const from of targets) {
    expect(queryDslReferenceSpellingEdits(source, compiled, from + 1).shorten)
      .toEqual({ from, to: from + 8, expectedText: "::Origin", newText: "Origin" });
    expect(queryDslReferenceSpellingEdits(source, { ...compiled, typedDependencyGraph: undefined }, from + 1))
      .toEqual({});
  }
});

it("accepts the header reference but rejects a body rewrite through a local shadow", () => {
  const { source, compiled } = fixture([
    "const enabled: boolean = true",
    "if (::enabled && enabled) {",
    "  const enabled: boolean = false",
    "  const other: boolean = ::enabled",
    "}"
  ].join("\n"));
  expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
  const condition = source.normalizedSource.indexOf("::enabled");
  expect(queryDslReferenceSpellingEdits(source, compiled, condition + 3).shorten?.newText).toBe("enabled");
  const body = source.normalizedSource.lastIndexOf("::enabled");
  expect(queryDslReferenceSpellingEdits(source, compiled, body + 3)).toEqual({});
});

it("preserves the distinct immutable point occurrence in a property access", () => {
  const text = [
    "point P = coordinate(x: 100, y: 50)",
    "const p: point = coordinate(x: 100, y: 50)",
    "const sample: number = ::p#y"
  ].join("\n");
  const { compiled, from, edit } = use(text, "::p");
  const after = fixture(text.replace("::p#y", "p#y")).compiled;
  expect(edit.shorten).toEqual({ from, to: from + 3, expectedText: "::p", newText: "p" });
  for (const candidate of [compiled, after]) {
    expect(candidate.diagnostics.filter(d => d.severity === "error")).toEqual([]);
    expect(candidate.bindingVersions?.versionsById.get("typed-spelling:3")?.initializer).toMatchObject({
      kind: "geometryProperty", property: "y", elementId: null,
      geometryValueOccurrence: { sourceStatementId: "typed-spelling:2", instancePath: [] }
    });
  }
});

it.each(["+", "-"])("keeps both scalar component identities in an inline %s point offset", operator => {
  const text = [
    "point Origin = coordinate(x: 100, y: 50)",
    "const horizontal: number = 5", "const vertical: number = 5",
    `text Tag = label(text: "close", anchor: Origin ${operator} (::horizontal, vertical), size: 3)`
  ].join("\n");
  const { source, compiled } = fixture(text);
  expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
  for (const [name, alternate, direction, declaration] of [
    ["::horizontal", "horizontal", "shorten", "typed-spelling:2"],
    ["vertical", "::vertical", "expand", "typed-spelling:3"]
  ] as const) {
    const from = source.normalizedSource.lastIndexOf(name);
    const caret = from + 1;
    const edit = queryDslReferenceSpellingEdits(source, compiled, caret)[direction];
    expect(edit).toEqual({ from, to: from + name.length, expectedText: name, newText: alternate });
    expect(queryDslReferenceSpellingEdits(source, { ...compiled, typedDependencyGraph: undefined }, caret)).toEqual({});
    const result = source.normalizedSource.slice(0, from) + alternate + source.normalizedSource.slice(from + name.length);
    expect(result).toContain(operator + " (" + (direction === "shorten" ? "horizontal, vertical" : "::horizontal, ::vertical") + ")");
    const after = fixture(result.slice("nui 1\n".length)).compiled;
    expect(after.diagnostics.filter(d => d.severity === "error")).toEqual([]);
    for (const candidate of [compiled, after]) {
      const root = candidate.geometryValueProgram?.find(value => value.sourceStatementIndex === 4);
      if (root?.construction.kind !== "offsetPoint") throw new Error("missing typed point offset");
      const component = direction === "shorten" ? root.construction.dx : root.construction.dy;
      const binding = component.kind === "unary" ? component.operand : component;
      expect(binding).toMatchObject({ kind: "reference", bindingId: "binding:" + declaration });
    }
  }
});

it("refuses a nearer immutable alias even when it has the very same backing drawable", () => {
  const { compiled, edit } = use([
    "point Origin = coordinate(x: 100, y: 50)",
    "const p: point = Origin", "namespace Scope {",
    "  const p: point = Origin", "  const sample: number = ::p#x", "}"
  ].join("\n"), "::p");
  expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
  expect(edit).toEqual({});
});

it("uses a declared point offset's scalar clock, not its geometry rank or authored statement index", () => {
  const { source, compiled } = fixture([
    "point Origin = coordinate(x: 100, y: 50)",
    "const horizontal: number = 5", "const vertical: number = 6",
    "const moved: point = Origin - (::horizontal, vertical)",
    'text Tag = label(text: "close", anchor: moved, size: 3)'
  ].join("\n"));
  expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
  const from = source.normalizedSource.lastIndexOf("::horizontal");
  expect(queryDslReferenceSpellingEdits(source, compiled, from + 1).shorten?.newText).toBe("horizontal");
  const second = source.normalizedSource.lastIndexOf("vertical");
  expect(queryDslReferenceSpellingEdits(source, compiled, second + 1).expand?.newText).toBe("::vertical");
  const entry = compiled.geometryValueProgram?.find(value => value.sourceStatementIndex === 4);
  expect(entry?.sourceExecutionPosition).toBeDefined();
  expect(entry?.sourceExecutionPosition).not.toBe(entry?.sourceStatementIndex);
  expect(entry?.sourceExecutionPosition).not.toBe(entry?.executionPosition);
  const rewritten = fixture(source.normalizedSource.slice("nui 1\n".length).replace(
    "(::horizontal, vertical)", "(horizontal, ::vertical)")).compiled;
  expect(rewritten.diagnostics.filter(d => d.severity === "error")).toEqual([]);
  expect(rewritten.geometryValueProgram?.find(value => value.sourceStatementIndex === 4)?.construction).toMatchObject({
    kind: "offsetPoint",
    dx: { kind: "unary", operand: { bindingId: "binding:typed-spelling:2" } },
    dy: { kind: "unary", operand: { bindingId: "binding:typed-spelling:3" } }
  });
  const graph = compiled.typedDependencyGraph!;
  const dependencies = new Map(graph.directByEndpointId);
  for (const [owner, edges] of dependencies) {
    dependencies.set(owner, edges.map(edge => edge.from.kind === "geometry-value"
      ? { ...edge, from: { ...edge.from, sourceExecutionPosition: 0 } } : edge));
  }
  expect(queryDslReferenceSpellingEdits(source, { ...compiled, typedDependencyGraph: { ...graph, directByEndpointId: dependencies } },
    from + 1)).toEqual({});
});

it("spells ordinary consts in pure geometry construction slots without editing inherited Bezier arguments", () => {
  const { source, compiled } = fixture([
    "const len: number = 6",
    "const P: point = coordinate(x: ::len, y: len)",
    "const Curve: path = bezier(start: (0, 0), end: (100, 0), startLength: ::len, endLength: .startLength * 0.8 + len)",
    "const length: number = Curve#length"
  ].join("\n"));
  expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
  const references = [...source.normalizedSource.matchAll(/(?:::)?\blen\b/g)].slice(1);
  expect(references).toHaveLength(4);
  for (const { 0: expectedText, index: caret } of references) {
    const edits = queryDslReferenceSpellingEdits(source, compiled, caret + 1);
    expect(expectedText === "::len" ? edits.shorten?.newText : edits.expand?.newText)
      .toBe(expectedText === "::len" ? "len" : "::len");
  }
  expect(queryDslReferenceSpellingEdits(source, compiled, source.normalizedSource.indexOf(".startLength") + 1)).toEqual({});
});

it("uses the selected authored branch of a point offset, without evaluating the condition", () => {
  const { source, compiled } = fixture([
    "point Origin = coordinate(x: 100, y: 50)",
    "const width: number = 7", "const takeLeft: boolean = false",
    "const P: point = if (takeLeft) { Origin + (::width, 0) } else { Origin - (::width, 0) }",
    'text Tag = label(text: "guard", anchor: P, size: 3)'
  ].join("\n"));
  expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
  const positions = [...source.normalizedSource.matchAll(/::width/g)].map(match => match.index);
  for (const caret of positions) {
    expect(queryDslReferenceSpellingEdits(source, compiled, caret + 1).shorten?.newText).toBe("width");
  }
  const graph = compiled.typedDependencyGraph!;
  const directByEndpointId = new Map(graph.directByEndpointId);
  for (const [key, edges] of directByEndpointId) {
    directByEndpointId.set(key, edges.map(edge => edge.from.kind === "geometry-value"
      ? { ...edge, from: { ...edge.from, rootConstruction: undefined } } : edge));
  }
  expect(queryDslReferenceSpellingEdits(source, { ...compiled, typedDependencyGraph: { ...graph, directByEndpointId } },
    positions[0]! + 1)).toEqual({});
});

it("spells builtin geometry operands without changing endpoint keys or the selected immutable occurrence", () => {
  const text = [
    "point P = coordinate(x: 100, y: 50)",
    "line Axis = segment(start: P, end: (200, 50))",
    "const Other: point = coordinate(x: 100, y: 50)",
    "const length: number = distance(::Axis#end, ::Other) + lineAngle(::Axis#start, Axis#end)"
  ].join("\n");
  const { source, compiled } = fixture(text);
  expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
  for (const [operand, name, alternate, direction] of [
    ["::Axis#end", "::Axis", "Axis", "shorten"],
    ["::Other", "::Other", "Other", "shorten"],
    ["::Axis#start", "::Axis", "Axis", "shorten"],
    ["Axis#end)", "Axis", "::Axis", "expand"]
  ] as const) {
    const from = source.normalizedSource.lastIndexOf(operand);
    const edit = queryDslReferenceSpellingEdits(source, compiled, from + 1)[direction];
    expect(edit).toEqual({ from, to: from + name.length, expectedText: name, newText: alternate });
    if (operand.includes("#"))
      expect(queryDslReferenceSpellingEdits(source, compiled, from + name.length + 1)).toEqual({});
  }
});

it("keeps a const point operand distinct from both a co-located point and a materialized from drawable", () => {
  const { source, compiled } = fixture([
    "point Origin = coordinate(x: 100, y: 50)",
    "const p: point = coordinate(x: 100, y: 50)",
    "line L = segment(start: ::p, end: Origin)",
    "point Materialized = from(source: ::p)"
  ].join("\n"));
  expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
  const positions = [...source.normalizedSource.matchAll(/::p\b/g)].map(match => match.index);
  for (const from of positions) {
    expect(queryDslReferenceSpellingEdits(source, compiled, from + 1).shorten)
      .toEqual({ from, to: from + 3, expectedText: "::p", newText: "p" });
    expect(queryDslReferenceSpellingEdits(source, {
      ...compiled, geometryInputTargetsByElementId: undefined, moduleGeometryRuntime: undefined
    }, from + 1)).toEqual({});
  }
});

it("spells a builtin geometry operand inside a drawable numeric argument", () => {
  const { compiled, edit } = use([
    "point P = coordinate(x: 100, y: 50)",
    "point Q = coordinate(x: 200, y: 50)",
    "point Output = coordinate(x: distance(::P, Q), y: 0)"
  ].join("\n"), "::P");
  expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
  expect(edit.shorten?.newText).toBe("P");
});

it("spells typed string and boolean properties without changing the selected property slot", () => {
  const text = [
    'const title: string = "Draft"',
    "const extend: boolean = true",
    "point A = coordinate(x: 0, y: 0)", "point B = coordinate(x: 10, y: 0)",
    "point C = coordinate(x: 0, y: 10)", "point D = coordinate(x: 10, y: 10)",
    "line AB = segment(start: A, end: B)", "line CD = segment(start: C, end: D)",
    "point X = intersection(line1: AB, line2: CD, extensions: ::extend)",
    "text Tag = label(text: ::title, anchor: none, size: 3)"
  ].join("\n");
  const { source, compiled } = fixture(text);
  expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
  for (const [token, value] of [["::extend", "extend"], ["::title", "title"]] as const) {
    const caret = source.normalizedSource.lastIndexOf(token);
    expect(queryDslReferenceSpellingEdits(source, compiled, caret + 1).shorten?.newText).toBe(value);
    expect(queryDslReferenceSpellingEdits(source, { ...compiled, propertyBindings: undefined }, caret + 1)).toEqual({});
  }
});

it("spells an external const in unused record definition templates without touching self", () => {
  const text = [
    "const allowance: number = 5",
    "record Seam(wide: number = ::allowance) {",
    "  const notch: number = self.wide + ::allowance",
    "}"
  ].join("\n");
  const { source, compiled } = fixture(text);
  expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
  const names = [...source.normalizedSource.matchAll(/::allowance/g)];
  expect(compiled.recordDefinitionScalarTemplates?.size).toBe(2);
  for (const { index: from } of names) {
    expect(queryDslReferenceSpellingEdits(source, compiled, from + 1).shorten)
      .toEqual({ from, to: from + 11, expectedText: "::allowance", newText: "allowance" });
    expect(queryDslReferenceSpellingEdits(source, { ...compiled, recordDefinitionScalarTemplates: undefined }, from + 1)).toEqual({});
    expect(queryDslReferenceSpellingEdits({ ...source, sourceRevision: 6 }, compiled, from + 1)).toEqual({});
  }
  expect(queryDslReferenceSpellingEdits(source, compiled, source.normalizedSource.indexOf("self.wide") + 2)).toEqual({});
});

it("uses only the fresh root's record template even when an ordinary saved import is present", async () => {
  const dependency = {
    kind: "dependency-saved" as const, documentId: documentIdFromHost("file:///typed-spelling/lib.nui"),
    savedSourceFingerprint: savedSourceFingerprintFromHost("record-template-library"),
    normalizedSource: "nui 1\nexport module Shape() {\n  point A = coordinate(x: 3, y: 4)\n  export { A: A }\n}"
  };
  const build = async (revision: number, name: string) => {
    const source = { sourceRevision: revision, normalizedSource: [
      "nui 1", 'import "./lib.nui" as lib', `const ${name}: number = 5`,
      "record Seam(wide: number) {", `  const notch: number = self.wide + ::${name}`, "}"
    ].join("\n") };
    const root = { ...source, kind: "root-current" as const, documentId: documentIdFromHost("file:///typed-spelling/root.nui") };
    const graph = await buildMultiDocumentImportGraph({
      root, declarationContributors: [moduleDeclarationContributor], stagedAuthoredEndpoint: true,
      loader: { loadSavedDependency: async () => ({ status: "loaded", snapshot: dependency }) }
    });
    const artifact = graph.nodes.get(root.documentId)!.artifact;
    const runtime = createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph, { stagedRootScalarReferenceRoles: true }));
    expect(runtime.valid).toBe(true);
    const compiled = compileDslDocument(source.normalizedSource, {
      preparsed: artifact.parsed, assignedStatementIds: artifact.statementIdByStatementIndex,
      sourceRevision: source.sourceRevision, moduleRuntimeContext: runtime
    });
    expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
    return { source, compiled };
  };
  const first = await build(10, "allowance");
  const second = await build(11, "margin");
  const caret = second.source.normalizedSource.lastIndexOf("::margin") + 1;
  expect(queryDslReferenceSpellingEdits(second.source, second.compiled, caret).shorten?.newText).toBe("margin");
  expect(queryDslReferenceSpellingEdits(second.source, first.compiled, caret)).toEqual({});
  const independent = await build(11, "margin");
  expect(queryDslReferenceSpellingEdits(independent.source,independent.compiled,caret).shorten?.newText).toBe("margin");
  expect(queryDslReferenceSpellingEdits(second.source,{
    ...second.compiled,moduleRuntimeContext:independent.compiled.moduleRuntimeContext
  },caret)).toEqual({});

  expect(second.compiled.recordDefinitionScalarTemplates).not.toBe(first.compiled.recordDefinitionScalarTemplates);
  expect(queryDslReferenceSpellingEdits(second.source, {
    ...second.compiled, recordDefinitionScalarTemplates: first.compiled.recordDefinitionScalarTemplates
  }, caret)).toEqual({});
});

it("spells only the authored nominal record receiver, even when aliases share a scalar backing", () => {
  const text = [
    "record Pair(width: number)",
    "const original: Pair = Pair(width: 5)",
    "const alias: Pair = original",
    "const alternate: Pair = original",
    "const sample: number = ::alias.width + alternate.width"
  ].join("\n");
  const { source, compiled, from, edit } = use(text, "::alias");
  expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
  expect(edit.shorten).toEqual({ from, to: from + 7, expectedText: "::alias", newText: "alias" });
  expect(queryDslReferenceSpellingEdits(source, compiled, from + "::alias.".length + 1)).toEqual({});
  const relative = source.normalizedSource.lastIndexOf("alternate.width");
  expect(queryDslReferenceSpellingEdits(source, compiled, relative + 1).expand?.newText).toBe("::alternate");
  const after = fixture(text.replace("::alias.width", "alias.width")).compiled;
  expect(after.diagnostics.filter(d => d.severity === "error")).toEqual([]);
  for (const candidate of [compiled, after]) {
    const typed = candidate.bindingVersions?.versionsById.get("typed-spelling:5")?.initializer;
    expect(typed).toMatchObject({ kind: "binary", left: { kind: "reference" }, right: { kind: "reference" } });
    if (typed?.kind !== "binary" || typed.left.kind !== "reference" || typed.right.kind !== "reference") throw new Error("missing field slots");
    expect(typed.left.bindingId).toEqual(typed.right.bindingId);
  }
});

it.each(["base", "::base"])("keeps the exact standalone whole-record alias and runtime field identity when spelling %s", name => {
  const text = [
    "record Pair(width: number)",
    "const base: Pair = Pair(width: 5)",
    "const other: Pair = Pair(width: 5)",
    `const alias: Pair = ${name}`,
    "const sample: number = alias.width"
  ].join("\n");
  const { source, compiled } = fixture(text);
  const from = source.normalizedSource.indexOf(name, source.normalizedSource.indexOf("const alias"));
  const edit = queryDslReferenceSpellingEdits(source, compiled, from + 1)[name === "base" ? "expand" : "shorten"];
  expect(edit?.newText).toBe(name === "base" ? "::base" : "base");
  const after = fixture(text.replace("= " + name, "= " + edit!.newText)).compiled;
  for (const candidate of [compiled, after]) {
    expect(candidate.diagnostics.filter(d => d.severity === "error")).toEqual([]);
    const sem = candidate.moduleSemanticAnalysis ?? candidate.sourceSemanticAnalysis;
    expect(sem?.rootRecordValuesByStatementId.get("typed-spelling:4")?.valueExpression).toMatchObject({
      kind: "reference", reference: { target: { kind: "recordValue", statementId: "typed-spelling:2" } }
    });
    expect(candidate.bindingVersions?.versionsById.get("typed-spelling:5")?.initializer).toMatchObject({
      kind: "reference", bindingId: "record-field-binding:16:typed-spelling:216:typed-spelling:11:0"
    });
  }
});

it("offers an edit at the authored scalar constructor value, not its field label or omitted default", () => {
  const { source, compiled, from, edit } = use([
    "const size: number = 3",
    "record Pair(width: number, height: number = 4)",
    "const p: Pair = Pair(width: ::size)",
    "const sample: number = p.width"
  ].join("\n"), "::size");
  expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
  expect(edit.shorten).toEqual({ from, to: from + 6, expectedText: "::size", newText: "size" });
  expect(queryDslReferenceSpellingEdits(source, compiled, source.normalizedSource.lastIndexOf("width:") + 1)).toEqual({});
});

it("does not shorten a whole-record reference to a distinct same-type record in the nearer Group", () => {
  const { compiled, edit } = use([
    "record Pair(width: number)",
    "const base: Pair = Pair(width: 5)",
    "namespace G {",
    "  const base: Pair = Pair(width: 5)",
    "  const alias: Pair = ::base",
    "  const sample: number = alias.width",
    "}"
  ].join("\n"), "::base");
  expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
  expect(edit).toEqual({});
});

it("spells a collection alias, its index binding, and its length as separate sites in expressions and holes", () => {
  const { source, compiled } = fixture([
    "const elements: number[] = [10, 20, 30]",
    "const alias: number[] = elements",
    "const i: number = 0",
    "const result: number = ::alias[::i + 1] + ::alias.length",
    'text Tag = label(text: "${::alias[::i + 1]} ${::alias.length}", anchor: none)'
  ].join("\n"));
  expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
  for (const expected of ["::alias", "::i"]) {
    const positions = [...source.normalizedSource.matchAll(new RegExp(expected, "g"))].map(match => match.index);
    expect(positions.length).toBe(expected === "::alias" ? 4 : 2);
    for (const from of positions)
      expect(queryDslReferenceSpellingEdits(source, compiled, from + 1).shorten).toEqual({
        from, to: from + expected.length, expectedText: expected, newText: expected.slice(2)
      });
  }
  const length = source.normalizedSource.lastIndexOf("length");
  expect(queryDslReferenceSpellingEdits(source, compiled, length + 1)).toEqual({});
});

it.each(["inner", "none"])("changes only the root base of an optional record path (%s)", initializer => {
  const { source, compiled } = fixture([
    "record Inner(x: number)",
    "record Box(inner: Inner?)",
    "const inner: Inner = Inner(x: 7)",
    `const aliased: Box = Box(inner: ${initializer})`,
    "const measure: number = ::aliased.inner?.x ?? 0",
    'text Tag = label(text: "${::aliased.inner?.x ?? 0}", anchor: none)'
  ].join("\n"));
  expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
  const receivers = [...source.normalizedSource.matchAll(/::aliased/g)].map(match => match.index);
  for (const from of receivers) {
    expect(queryDslReferenceSpellingEdits(source, compiled, from + 1).shorten).toEqual({
      from, to: from + "::aliased".length, expectedText: "::aliased", newText: "aliased"
    });
    expect(queryDslReferenceSpellingEdits(source, compiled, from + "::aliased.inner?".length)).toEqual({});
  }
});

it.each(["total", "::total"])("spells the escaped post-loop scalar carry, not the per-iteration read or next target (%s)", name => {
  const text = [
    "for i in range(min: 0, max: 2, step: 1) carry total: number = 0 {",
    "  next total = total + i",
    "}",
    `const result: number = ${name}`
  ].join("\n");
  const { source, compiled, edit } = use(text, name);
  expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
  expect((name === "total" ? edit.expand : edit.shorten)?.newText).toBe(name === "total" ? "::total" : "total");
  for (const token of ["next total", "total + i"]) {
    const caret = source.normalizedSource.indexOf(token) + (token === "next total" ? 6 : 1);
    expect(queryDslReferenceSpellingEdits(source, compiled, caret)).toEqual({});
  }
});

it("spells the selected value-for source, refuses binder capture in its body, and spells a different external name", () => {
  const { source, compiled } = fixture([
    "const item: number = 7",
    "const increment: number = 2",
    "const input: number[] = [1, 2]",
    "const mapped: number[] = for item in ::input { ::item + item + ::increment }",
    "const destination: number = mapped[0]"
  ].join("\n"));
  expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
  const result = (token: string) => queryDslReferenceSpellingEdits(source, compiled, source.normalizedSource.indexOf(token) + 1);
  expect(result("::input").shorten?.newText).toBe("input");
  expect(result("::item")).toEqual({});
  expect(result("::increment").shorten?.newText).toBe("increment");
});

it("matches each authored map to its own finalized runtime slot across siblings and coalesce", () => {
  const { source, compiled } = fixture([
    "const item: number = 70",
    "const addend: number = 2",
    "const input: number[] = [1, 2]",
    "const gate: boolean = true",
    "const maybe: number[]? = none",
    "const branched: number[] = if (gate) { for item in input { ::item + item + ::addend } } else { for other in input { ::item + other + ::addend } }",
    "const folded: number[] = maybe ?? for item in input { item + ::addend }"
  ].join("\n"));
  expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
  const roots = [...source.normalizedSource.matchAll(/::item/g)].map(match => match.index);
  expect(roots).toHaveLength(2);
  expect(queryDslReferenceSpellingEdits(source, compiled, roots[0]! + 1)).toEqual({});
  expect(queryDslReferenceSpellingEdits(source, compiled, roots[1]! + 1).shorten?.newText).toBe("item");
  const addends = [...source.normalizedSource.matchAll(/::addend/g)].map(match => match.index);
  expect(addends).toHaveLength(3);
  const graph = compiled.typedDependencyGraph!;
  expect(graph.scalarCollectionOccurrences).toBeDefined();
  expect(Object.keys(graph)).not.toContain("scalarCollectionOccurrences");
  for (const from of addends) {
    expect(queryDslReferenceSpellingEdits(source, compiled, from + 1).shorten?.newText).toBe("addend");
    expect(queryDslReferenceSpellingEdits(source, { ...compiled, typedDependencyGraph: { ...graph } }, from + 1)).toEqual({});
  }
});

it("preserves the different source owners of a drawable alias and the const that references it", () => {
  const { source, compiled } = fixture([
    "point A = coordinate(x: 0, y: 0)",
    "const p: point = A",
    "const q: point = ::p",
    "point Probe = from(source: p)"
  ].join("\n"));
  expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
  const q = source.normalizedSource.indexOf("::p");
  const probe = source.normalizedSource.lastIndexOf("p)");
  expect(queryDslReferenceSpellingEdits(source, compiled, q + 1).shorten)
    .toEqual({ from: q, to: q + 3, expectedText: "::p", newText: "p" });
  expect(queryDslReferenceSpellingEdits(source, compiled, probe).expand?.newText).toBe("::p");
  expect(queryDslReferenceSpellingEdits(source, { ...compiled, typedDependencyGraph: undefined }, q + 1)).toEqual({});
});

it("spells only the collection base or the index in a nominal record collection field", () => {
  const text = [
    "record Pair(x: number)",
    "const pairs: Pair[] = [Pair(x: 7), Pair(x: 9)]",
    "const i: number = 0",
    "const result: number = ::pairs[::i].x"
  ].join("\n");
  const { source, compiled } = fixture(text);
  expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
  for (const token of ["::pairs", "::i"]) {
    const from = source.normalizedSource.lastIndexOf(token);
    expect(queryDslReferenceSpellingEdits(source, compiled, from + 1).shorten)
      .toEqual({ from, to: from + token.length, expectedText: token, newText: token.slice(2) });
  }
  expect(queryDslReferenceSpellingEdits(source, compiled, source.normalizedSource.lastIndexOf(".x") + 1)).toEqual({});
  const rewritten = fixture(text.replace("::pairs[::i].x", "pairs[i].x")).compiled;
  expect(rewritten.diagnostics.filter(d => d.severity === "error")).toEqual([]);
  for (const candidate of [compiled, rewritten]) {
    expect(candidate.bindingVersions?.versionsById.get("typed-spelling:4")?.initializer).toMatchObject({
      kind: "collectionIndex", collectionValueId: 'record-field-collection:["typed-spelling:2","typed-spelling:1",0]',
      index: { kind: "reference", bindingId: "binding:typed-spelling:3" }
    });
  }
});

it("preserves whole-array aliases and selects just the authored scalar literal member", () => {
  const { source, compiled } = fixture([
    "const width: number = 7",
    "const items: number[] = [::width, width + 2]",
    "const alias: number[] = ::items",
    "const result: number = alias[0]"
  ].join("\n"));
  expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
  for (const [token, replacement, direction] of [
    ["::width", "width", "shorten"], ["width + 2", "::width", "expand"], ["::items", "items", "shorten"]
  ] as const) {
    const from = source.normalizedSource.indexOf(token);
    expect(queryDslReferenceSpellingEdits(source, compiled, from + 1)[direction]?.newText).toBe(replacement);
  }
});

it("keeps a drawable's geometry collection and its independently selected typed index distinct", () => {
  const { source, compiled } = fixture([
    "point A = coordinate(x: 0, y: 0)",
    "point B = coordinate(x: 10, y: 10)",
    "const points: point[] = [A, B]",
    "const idx: number = 0",
    "const otherIdx: number = 0",
    "line Probe = segment(start: ::points[::idx], end: B)"
  ].join("\n"));
  expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
  const rootOnly = { ...compiled, moduleGeometryRuntime: undefined };
  const probe = compiled.sourceElementsByStatementIndex.get(6);
  const targets = probe && compiled.geometryInputTargetsByElementId?.get(probe.id);
  const start = targets?.get("startPoint");
  if (!probe || !start || !("kind" in start) || start.kind !== "collectionIndex" ||
      start.index?.kind !== "reference") throw Error("Missing canonical root collection operand");
  expect(start.index.bindingId).toBe("binding:typed-spelling:4");
  for (const token of ["::points", "::idx"]) {
    const from = source.normalizedSource.lastIndexOf(token);
    const expected = { from, to: from + token.length, expectedText: token, newText: token.slice(2) };
    expect(queryDslReferenceSpellingEdits(source, compiled, from + 1).shorten).toEqual(expected);
    // #3315 now lowers the root operand with the exact typed index, so the
    // independent root authority is complete even without Module runtime.
    expect(queryDslReferenceSpellingEdits(source, rootOnly, from + 1).shorten).toEqual(expected);
    expect(queryDslReferenceSpellingEdits(source, { ...rootOnly, geometryInputTargetsByElementId: undefined }, from + 1)).toEqual({});
    const foreign = new Map(rootOnly.geometryInputTargetsByElementId);
    foreign.set(probe.id, new Map(targets).set("startPoint", { ...start, collectionValueId: "foreign-collection" }));
    expect(queryDslReferenceSpellingEdits(source, { ...rootOnly, geometryInputTargetsByElementId: foreign }, from + 1)).toEqual({});
  }
  const wrongIndex = new Map(rootOnly.geometryInputTargetsByElementId);
  wrongIndex.set(probe.id, new Map(targets).set("startPoint", {
    ...start, index: { ...start.index, bindingId: "binding:typed-spelling:5" }
  }));
  const idx = source.normalizedSource.lastIndexOf("::idx");
  expect(queryDslReferenceSpellingEdits(source, { ...rootOnly, geometryInputTargetsByElementId: wrongIndex }, idx + 1)).toEqual({});
});

it("selects the authored base of a catalog-backed plain record field in a standalone text hole", () => {
  const { source, compiled } = fixture([
    "record Pair(x: number)",
    "const first: Pair = Pair(x: 7)",
    "const second: Pair = Pair(x: 7)",
    'text Tag = label(text: "${::first.x} ${second.x}", anchor: none)'
  ].join("\n"));
  expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
  const first = source.normalizedSource.indexOf("::first");
  const second = source.normalizedSource.indexOf("second.x");
  expect(queryDslReferenceSpellingEdits(source, compiled, first + 1).shorten).toEqual({
    from: first, to: first + 7, expectedText: "::first", newText: "first"
  });
  expect(queryDslReferenceSpellingEdits(source, compiled, second + 1).expand?.newText).toBe("::second");
  expect(queryDslReferenceSpellingEdits(source, compiled, first + "::first.".length)).toEqual({});
});

it.each([false, true])("spells the indexed record field hole with ordinary saved import = %s", async imported => {
  const lines = [
    "nui 1", ...(imported ? ['import "./lib.nui" as lib'] : []),
    "record Pair(x: number)",
    "const pairs: Pair[] = [Pair(x: 7), Pair(x: 9)]",
    "const idx: number = 1",
    'text Tag = label(text: "${::pairs[::idx].x}", anchor: none)'
  ];
  const source = { normalizedSource: lines.join("\n"), sourceRevision: 4 };
  const root = { ...source, kind: "root-current" as const, documentId: documentIdFromHost("file:///indexed-record-hole/root.nui") };
  const graph = imported ? await buildMultiDocumentImportGraph({
    root, declarationContributors: [moduleDeclarationContributor], stagedAuthoredEndpoint: true,
    loader: { loadSavedDependency: async () => ({ status: "loaded", snapshot: {
      kind: "dependency-saved", documentId: documentIdFromHost("file:///indexed-record-hole/lib.nui"),
      savedSourceFingerprint: savedSourceFingerprintFromHost("indexed-root-hole-library"),
      normalizedSource: "nui 1\nexport module Shape() {\n  point A = coordinate(x: 3, y: 4)\n  export { A: A }\n}"
    } }) }
  }) : undefined;
  const runtime = graph && createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph, { stagedRootScalarReferenceRoles: true }));
  if (runtime) expect(runtime.valid).toBe(true);
  const artifact = graph?.nodes.get(root.documentId)?.artifact;
  const preparsed = artifact?.parsed ?? parseDslSnapshot(source, true);
  const compiled = compileDslDocument(source.normalizedSource, {
    preparsed, assignedStatementIds: artifact?.statementIdByStatementIndex ??
      new Map(preparsed.statements.map((_, index) => [index, `typed-spelling:${index}`])),
    sourceRevision: source.sourceRevision, moduleRuntimeContext: runtime
  });
  expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
  for (const token of ["::pairs", "::idx"]) {
    const from = source.normalizedSource.lastIndexOf(token);
    expect(queryDslReferenceSpellingEdits(source, compiled, from + 1).shorten?.newText).toBe(token.slice(2));
  }
});

it("proves the base and both distinct indexes of a record-field collection in a const and a text hole", () => {
  const { source, compiled } = fixture([
    "record Row(xs: number[])",
    "const rows: Row[] = [Row(xs: [7, 8]), Row(xs: [9, 10])]",
    "const outer: number = 1",
    "const inner: number = 0",
    "const result: number = ::rows[::outer].xs[::inner]",
    'text Tag = label(text: "${::rows[::outer].xs[::inner]}", anchor: none)'
  ].join("\n"));
  expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
  for (const token of ["::rows", "::outer", "::inner"]) {
    const matches = [...source.normalizedSource.matchAll(new RegExp(token, "g"))];
    expect(matches).toHaveLength(2);
    for (const { index: from } of matches)
      expect(queryDslReferenceSpellingEdits(source, compiled, from + 1).shorten).toEqual({
        from, to: from + token.length, expectedText: token, newText: token.slice(2)
      });
  }
});

it.each([
  ["p", "::p", ["p"]],
  ["A", "::A", ["A"]],
  ["points[idx]", "::points[::idx]", ["points", "idx"]]
] as const)("keeps the selected pure geometry branch distinct for %s", (relative, rooted, tokens) => {
  const text = (body: string) => [
    "point A = coordinate(x: 0, y: 0)",
    "point B = coordinate(x: 0, y: 0)",
    "const p: point = A",
    "const other: point = B",
    "const points: point[] = [A, B]",
    "const idx: number = 0",
    `const selected: point = if (true) { ${body} } else { other }`
  ].join("\n");
  for (const absolute of [false, true]) {
    const body = absolute ? rooted : relative;
    const { source, compiled } = fixture(text(body));
    expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
    const semantic = compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis;
    const sites = semantic?.rootGeometryReferencesByStatementId.get("typed-spelling:7");
    const expectedTarget = relative === "p"
      ? { kind: "geometryValue", statementId: "typed-spelling:3", declaredInterfaceType: "point" }
      : relative === "A" ? { kind: "sourceGeometry", statementId: "typed-spelling:1", geometryKind: "point" }
        : { kind: "collectionIndex", collectionValueId: "typed-spelling:5", elementInterfaceType: "point",
            index: { references: [{ target: { bindingId: "binding:typed-spelling:6" } }] } };
    expect(sites).toMatchObject([
      { parameterKey: "value:then", reference: { role: "pointReference", target: expectedTarget } },
      { parameterKey: "value:else", reference: { role: "pointReference", target: { kind: "geometryValue", statementId: "typed-spelling:4" } } }
    ]);
    expect(compiled.geometryValueProgram?.find(entry => entry.occurrence.sourceStatementId === "typed-spelling:7")?.construction)
      .toMatchObject({ kind: "if", thenBranch: { kind: "reference", target: relative === "points[idx]"
        ? { kind: "geometryInputTarget", target: { collectionValueId: "typed-spelling:5",
            index: { bindingId: "binding:typed-spelling:6" } } } : { statementId: "typed-spelling:1" } },
        elseBranch: { kind: "reference", target: { statementId: "typed-spelling:2" } } });
    const fromBody = source.normalizedSource.lastIndexOf(body);
    for (const name of tokens) {
      const token = absolute ? `::${name}` : name;
      const from = fromBody + body.indexOf(token);
      expect(queryDslReferenceSpellingEdits(source, compiled, from + 1)[absolute ? "shorten" : "expand"]).toEqual({
        from, to: from + token.length, expectedText: token, newText: absolute ? name : `::${name}`
      });
      expect(queryDslReferenceSpellingEdits(source, { ...compiled, typedDependencyGraph: undefined }, from + 1)).toEqual({});
    }
  }
});

it.each([
  ["drawable alias", "point", "coordinate(x: 1, y: 2)", "const probe: point = %", "point"],
  ["drawable property", "line", "segment(start: (0, 0), end: (3, 4))", "const probe: number = %#length", "line"],
  ["numeric operand", "number", "7", "point Probe = coordinate(x: %, y: 0)", "const"],
  ["text hole", "number", "7", 'text Label = label(text: "${%}", anchor: none)', "const"],
  ["scalar collection length", "number[]", "[7, 8]", "const probe: number = %.length", "const"],
  ["geometry collection input", "point[]", "[Anchor]", "const probe: point = %[idx]", "const"],
  ["scalar collection", "number[]", "[7, 8]", "const probe: number = %[0]", "const"],
  ["whole collection", "number[]", "[7, 8]", "const probe: number[] = %", "const"],
  ["record value", "Pair", "Pair(x: 7)", "const probe: Pair = %", "const"],
  ["record field", "Pair", "Pair(x: 7)", "const probe: number = %.x", "const"],
  ["record optional field", "Box", "Box(inner: Pair(x: 7))", "const probe: number = %.inner?.x ?? 0", "const"],
  ["indexed record field", "Pair[]", "[Pair(x: 7)]", "const probe: number = %[idx].x", "const"],
] as const)("root Group vs nearer instance at each authored dispatch: %s", (_kind, type, initializer, useLine, declaration) => {
  const absolute = "::Section::target";
  const target = declaration === "const" ? `const target: ${type} = ${initializer}` : `${declaration} target = ${initializer}`;
  const extras = type === "point[]" ? ["  point Anchor = coordinate(x: 1, y: 2)"] : [];
  const text = (name: string, shadow: boolean) => [
    "record Pair(x: number)", "record Box(inner: Pair?)", "const idx: number = 0",
    "namespace Section {", ...extras, `  ${target}`, "}",
    "module Maker() {", ...extras, `  ${target}`, "  export { target: target }", "}",
    "namespace Inner {", ...(shadow ? ["  instance Section = Maker()"] : []),
    `  ${useLine.replace("%", name)}`, "}"
  ].join("\n");
  const relative = "Section::target";
  for (const shadow of [false, true]) {
    const hit = use(text(absolute, shadow), absolute);
    expect(hit.compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
    expect(hit.edit).toEqual(shadow ? {} : {
      shorten: { from: hit.from, to: hit.from + absolute.length, expectedText: absolute, newText: relative }
    });
  }
  const reversed = use(text(relative, false), relative);
  expect(reversed.compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
  expect(reversed.edit).toEqual({
    expand: { from: reversed.from, to: reversed.from + relative.length, expectedText: relative, newText: absolute }
  });
});

it.each([false, true])("selects a collection's base and index inside a point offset (inline=%s)", inline => {
  const operand = "::points[::idx] + (3, 4)";
  const { source, compiled } = fixture([
    "point A = coordinate(x: 0, y: 0)",
    "point B = coordinate(x: 10, y: 10)",
    "const points: point[] = [A, B]",
    "const idx: number = 1",
    inline ? `text Tag = label(text: "close", anchor: ${operand})` : `const selected: point = ${operand}`
  ].join("\n"));
  expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
  for (const token of ["::points", "::idx"]) {
    const from = source.normalizedSource.lastIndexOf(token);
    expect(queryDslReferenceSpellingEdits(source, compiled, from + 1).shorten).toEqual({
      from, to: from + token.length, expectedText: token, newText: token.slice(2)
    });
  }
});

it.each([false, true])("spells exact ordinary collection branch, scrutinee and literal slots (rooted=%s)", absolute => {
  const name = (bare: string) => absolute ? `::${bare}` : bare;
  const { source, compiled } = fixture([
    "const gate: boolean = true",
    "const input: number[] = [7]",
    "const maybe: number[]? = [7]",
    "const n: number = 7",
    `const a: number[] = if (${name("gate")}) { ${name("input")} } else { [${name("n")}] }`,
    `const b: number[] = match ${name("maybe")} { none => input some values => ${name("maybe")} ?? values }`,
    `const c: number[] = ${name("maybe")} ?? input`,
    "point Probe = coordinate(x: a[0] + b[0], y: c[0])"
  ].join("\n"));
  expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
  const program = compiled.typedDependencyGraph?.scalarCollectionOccurrences;
  expect(program?.get("typed-spelling:5")).toMatchObject({kind: "if", condition: {bindingId: "binding:typed-spelling:1"},
    thenValueId: "typed-spelling:5:then", elseValueId: "typed-spelling:5:else"});
  expect(program?.get("typed-spelling:5:then")).toMatchObject({kind: "alias", targetValueId: "typed-spelling:2"});
  expect(program?.get("typed-spelling:5:else")).toMatchObject({kind: "literal",
    members: [{kind: "binding", bindingId: "binding:typed-spelling:4"}]});
  expect(program?.get("typed-spelling:6")).toMatchObject({kind: "match",
    scrutinee: {kind: "optionalMember", member: "length", target: {kind: "collectionLength", collectionValueId: "typed-spelling:3"}},
    arms: [{label: "none"}, {label: "some", collectionBinderId: expect.any(String)}]});
  const match = program?.get("typed-spelling:6");
  if (match?.kind !== "match" || !match.arms[1]?.collectionBinderId) throw new Error("missing typed optional-match binder");
  expect(program?.get("typed-spelling:6:arm:none")).toMatchObject({kind: "alias", targetValueId: "typed-spelling:2"});
  expect(program?.get("typed-spelling:6:arm:some:left")).toMatchObject({kind: "alias", targetValueId: "typed-spelling:3"});
  expect(program?.get("typed-spelling:6:arm:some:right")).toMatchObject({kind: "alias", targetValueId: match.arms[1].collectionBinderId});
  expect(program?.get("typed-spelling:7:left")).toMatchObject({kind: "alias", targetValueId: "typed-spelling:3"});
  expect(program?.get("typed-spelling:7:right")).toMatchObject({kind: "alias", targetValueId: "typed-spelling:2"});
  const offset = source.normalizedSource.indexOf("const a:");
  const tail = source.normalizedSource.slice(offset);
  for (const [pattern, bare] of [
    [/if \((?:::)?gate\)/, "gate"], [/\{ (?:::)?input \}/, "input"], [/\[(?:::)?n\]/, "n"],
    [/match (?:::)?maybe/, "maybe"], [/=> (?:::)?maybe \?\? values/, "maybe"], [/= (?:::)?maybe \?\? input/, "maybe"]
  ] as const) {
    const hit = tail.match(pattern);
    if (hit?.index === undefined) throw new Error(`fixture missing ${bare}`);
    const token = name(bare);
    const from = offset + hit.index + hit[0].indexOf(token);
    expect(queryDslReferenceSpellingEdits(source, compiled, from + 1)[absolute ? "shorten" : "expand"]).toEqual({
      from, to: from + token.length, expectedText: token, newText: absolute ? bare : `::${bare}`
    });
    expect(queryDslReferenceSpellingEdits(source, { ...compiled, typedDependencyGraph: undefined }, from + 1)).toEqual({});
  }
});

it("refuses binder capture when shortening a match arm's rooted collection reference", () => {
  const { source, compiled } = fixture([
    "const input: number[]? = [7]",
    "const separate: number[]? = [7]",
    "const selected: number[] = match separate { none => [0] some input => ::input ?? input }",
    "point Probe = coordinate(x: selected[0], y: 0)"
  ].join("\n"));
  expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
  const program = compiled.typedDependencyGraph?.scalarCollectionOccurrences;
  const match = program?.get("typed-spelling:3");
  if (match?.kind !== "match" || !match.arms[1]?.collectionBinderId) throw new Error("missing binder");
  expect(program?.get("typed-spelling:3:arm:some:left")).toMatchObject({kind: "alias", targetValueId: "typed-spelling:1"});
  expect(program?.get("typed-spelling:3:arm:some:right")).toMatchObject({kind: "alias", targetValueId: match.arms[1].collectionBinderId});
  for (const from of [source.normalizedSource.indexOf("::input"), source.normalizedSource.lastIndexOf("input")]) {
    expect(queryDslReferenceSpellingEdits(source, compiled, from + 1)).toEqual({});
  }
});

it.each([false, true])("proves ordinary collection and index reads inside a condition and literal expression (rooted=%s)", absolute => {
  const name = (name: string) => absolute ? `::${name}` : name;
  const { source, compiled } = fixture([
    "const input: number[] = [7]",
    "const idx: number = 0",
    `const r: number[] = if (${name("input")}[${name("idx")}] > 0) { [${name("input")}[${name("idx")}] + 1] } else { [0] }`,
    "point Probe = coordinate(x: r[0], y: 0)"
  ].join("\n"));
  expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
  const program = compiled.typedDependencyGraph?.scalarCollectionOccurrences;
  const read = {kind: "collectionIndex", collectionValueId: "typed-spelling:1", collectionLength: 1,
    index: {kind: "reference", bindingId: "binding:typed-spelling:2"}};
  expect(program?.get("typed-spelling:3")).toMatchObject({kind: "if", condition: {kind: "binary", left: read}});
  expect(program?.get("typed-spelling:3:then")).toMatchObject({kind: "map", body: {kind: "binary", left: read}});
  const body = source.normalizedSource.slice(source.normalizedSource.indexOf("const r:"));
  for (const [index, bare] of ["input", "idx"].entries()) {
    const token = name(bare);
    const start = source.normalizedSource.length - body.length;
    const occurrences = [...body.matchAll(new RegExp(index === 0 ? `${token}\\[` : `${token}\\]`, "g"))];
    expect(occurrences).toHaveLength(2);
    for (const occurrence of occurrences) {
      const from = start + occurrence.index;
      expect(queryDslReferenceSpellingEdits(source, compiled, from + 1)[absolute ? "shorten" : "expand"]).toEqual({
        from, to: from + token.length, expectedText: token, newText: absolute ? bare : `::${bare}`
      });
    }
  }
});

it.each([false, true])("spells a branch alias even without an execution consumer (rooted=%s)", absolute => {
  const name = absolute ? "::input" : "input";
  const { compiled, edit, from } = use([
    "const input: number[]? = [7]", "const separate: number[] = [7]",
    `const out: number[] = ${name} ?? separate`
  ].join("\n"), name);
  expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
  expect(compiled.typedDependencyGraph?.scalarCollectionOccurrences?.get("typed-spelling:3")).toBeUndefined();
  expect(compiled.sourceLexicalNamespace?.geometryArraySemanticAnalysis?.genericValuesByStatementId.get("typed-spelling:3")?.value)
    .toMatchObject({kind: "coalesce", left: {kind: "alias", targetValueId: "typed-spelling:1"},
      right: {kind: "alias", targetValueId: "typed-spelling:2"}});
  expect(edit[absolute ? "shorten" : "expand"]).toEqual({
    from, to: from + name.length, expectedText: name, newText: absolute ? "input" : "::input"
  });
});

it("shares collection-index proof in a value-for body without mistaking its binder for a declaration", () => {
  const { source, compiled } = fixture([
    "const input: number[] = [7]",
    "const idx: number = 0",
    "const out: number[] = for input in input { ::input[::idx] + input }",
    "point Probe = coordinate(x: out[0], y: 0)"
  ].join("\n"));
  expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
  expect(compiled.typedDependencyGraph?.scalarCollectionOccurrences?.get("typed-spelling:3")).toMatchObject({
    kind: "map", body: {kind: "binary", left: {kind: "collectionIndex", collectionValueId: "typed-spelling:1",
      index: {kind: "reference", bindingId: "binding:typed-spelling:2"}}}
  });
  const rooted = source.normalizedSource.indexOf("::input");
  const idx = source.normalizedSource.indexOf("::idx");
  expect(queryDslReferenceSpellingEdits(source, compiled, rooted + 1)).toEqual({});
  expect(queryDslReferenceSpellingEdits(source, compiled, idx + 1).shorten?.newText).toBe("idx");
  expect(queryDslReferenceSpellingEdits(source, compiled, source.normalizedSource.lastIndexOf("input") + 1)).toEqual({});
});

it.each([
  ["drawable", "Origin", "#x"], ["immutable", "Anchor", "#x"],
  ["record", "pair", ".x"], ["optional record", "maybe", ".inner?.x ?? 0"],
  ["ordinary collection length", "xs", ".length"], ["geometry builtin", "Origin", ""], ["geometry builtin", "Anchor", ""]
] as const)("shares the %s receiver proof across collection control and literal slots", (kind, bare, suffix) => {
  for (const absolute of [false, true]) {
    const token = absolute ? `::${bare}` : bare;
    const value = kind === "geometry builtin"
      ? bare === "Origin" ? `distance(${token}, Anchor)` : `distance(Origin, ${token})`
      : token + suffix;
    const conditionText = `(${value}) > 0`;
    const text = [
      "point Origin = coordinate(x: 7, y: 0)",
      "const Anchor: point = coordinate(x: 7, y: 1)",
      "record Pair(x: number)", "record Box(inner: Pair?)",
      "const pair: Pair = Pair(x: 7)", "const maybe: Box = Box(inner: pair)",
      "const xs: number[] = [7]",
      `const out: number[] = if (${conditionText}) { [(${value}) + 1] } else { xs }`,
      "point Probe = coordinate(x: out[0], y: 0)"
    ].join("\n");
    const { source, compiled } = fixture(text);
    expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
    const declaration = source.normalizedSource.indexOf("const out:");
    const first = source.normalizedSource.indexOf(token, declaration);
    const ranges = [first, source.normalizedSource.indexOf(token, first + token.length)];
    const direction = absolute ? "shorten" : "expand";
    const replacement = absolute ? bare : `::${bare}`;
    const stableCompilerProof = (candidate: typeof compiled) => {
      const index = candidate.statements.findIndex(statement => statement.name === "out");
      const id = candidate.statementMap?.statementIdByStatementIndex?.get(index);
      if (!id) throw new Error("Missing fixed authored array identity");
      const values = candidate.typedDependencyGraph?.scalarCollectionOccurrences;
      const condition = values?.get(id);
      if (condition?.kind !== "if") throw new Error("Missing canonical condition");
      const then = values?.get(condition.thenValueId);
      if (then?.kind !== "map") throw new Error("Missing canonical selected expression map");
      // Compare compiler identities and roles, not token addresses/lexical labels.
      const omitCoordinates = (key: string, value: unknown) =>
        key.toLowerCase().endsWith("span") || key === "name" || key === "elementName" ? undefined : value;
      return JSON.stringify({ condition, then }, omitCoordinates);
    };
    const originalProof = stableCompilerProof(compiled);
    for (const from of ranges) {
      expect(from).toBeGreaterThanOrEqual(declaration);
      const edit = queryDslReferenceSpellingEdits(source, compiled, from + 1)[direction];
      expect(edit).toEqual({ from, to: from + token.length, expectedText: token, newText: replacement });
      expect(queryDslReferenceSpellingEdits({ ...source, sourceRevision: source.sourceRevision + 1 }, compiled, from + 1)).toEqual({});
      const edited = source.normalizedSource.slice(0, from) + replacement + source.normalizedSource.slice(from + token.length);
      const recompiled = fixture(edited.slice("nui 1\n".length));
      expect(recompiled.compiled.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
      expect(stableCompilerProof(recompiled.compiled)).toBe(originalProof);
    }
  }
});

describe("#2121 G1 generated numeric receiver inside the same named Group", () => {
  const textFor = (receiver: string) => [
    "for i in range(min: 0, max: 0, step: 1) {", "  namespace G {",
    "    line Mark = segment(start: (0, 0), end: (10, 0))",
    `    const Inside: number = ${receiver}[0]#length // preserve`,
    "    point Consumer = coordinate(x: Inside, y: 0)", "  }", "}"
  ].join("\n");
  it.each([
    ["Mark", "G::Mark", "expand"], ["G::Mark", "Mark", "shorten"],
  ] as const)("proves %s → %s without shifting the occurrence index or property", (receiver, changed, direction) => {
    const f = fixture(textFor(receiver));
    const from = f.source.normalizedSource.indexOf(`${receiver}[0]#length`);
    const edit = queryDslReferenceSpellingEdits(f.source, f.compiled, from + receiver.length - 1)[direction];
    expect(edit).toEqual({ from, to: from + receiver.length, expectedText: receiver, newText: changed });
    const alternate = f.source.normalizedSource.slice(0, edit!.from) + edit!.newText + f.source.normalizedSource.slice(edit!.to);
    expect(alternate).toBe(`nui 1\n${textFor(changed)}`);
    const checks = [f.compiled, fixture(textFor(changed)).compiled].map(compiled => {
      if (!isLastGoodDslDocument(compiled)) throw new Error("missing compiled loop");
      const version = compiled.bindingVersions?.versionsById.get("typed-spelling:4");
      const initializer = version?.kind === "declare" ? version.initializer : undefined;
      if (initializer?.kind !== "geometryProperty") throw new Error("missing exact selected property");
      const result = evaluateElementsReferencePayload(compiled.document.elements,
        buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined }));
      expect(result.errors).toEqual([]);
      expect(result.computedGeometry.find(item => item.kind === "point" && item.name.endsWith("Consumer")))
        .toMatchObject({ x: 10, y: 0 });
      return [initializer.forGroupOccurrenceTemplateElementId, initializer.property, initializer.targetSourceOrder,
        initializer.stagePath, initializer.forGroupOccurrenceIndex?.kind === "numberLiteral" ? initializer.forGroupOccurrenceIndex.value : null];
    });
    expect(checks[0]).toEqual(["typed-spelling:3", "length", 1, undefined, 0]);
    expect(checks[1]).toEqual(checks[0]);
  });

  it("does not offer an invented qualified route to a template from outside the loop", () => {
    const f = use([textFor("Mark"), "const Outside: number = Mark[0]#length"].join("\n"), "Mark");
    expect(f.compiled.diagnostics.some(diagnostic=>diagnostic.code==="geometry-property-invalid")).toBe(true);
    expect(f.edit).toEqual({});
    const wrong = fixture([textFor("Mark"), "const Outside: number = G::Mark[0]#length"].join("\n"));
    expect(wrong.compiled.diagnostics.some(diagnostic => diagnostic.code === "geometry-property-invalid")).toBe(true);
  });
});

describe("#2121 M2 same-name numeric Module argument spelling", () => {
  const form = (args: string) => [
    "const base: number = 3", "module Foo(base: number, other: number = 4, width: number = 4) {",
    "  point P = coordinate(x: base, y: width)", "  export { P: P }", "}",
    `instance Sample = Foo(${args}) // untouched`,
  ].join("\n");

  it.each([
    ["base: ::base", "base", "shorten", "base: ::base", "base", 4],
    ["base", "base: ::base", "expand", "base", "base: ::base", 4],
    ["base: ::base, width: .base * 2", "base: base, width: .base * 2", "shorten", "::base", "base", 6],
    ["base: ::base, other: 4, width: .other * sqrt(1)", "base, other: 4, width: .other * sqrt(1)", "shorten", "base: ::base", "base", 4],
  ] as const)("changes only the selected argument (%s)", (before, after, direction, expectedText, newText, y) => {
    const original = fixture(form(before));
    expect(original.compiled.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
    const args = original.source.normalizedSource.indexOf("Foo(", original.source.normalizedSource.indexOf("instance Sample")) + 4;
    const value = original.source.normalizedSource.indexOf(before.startsWith("base:") ? "::base" : "base", args);
    const patch = queryDslReferenceSpellingEdits(original.source, original.compiled, value + 2)[direction];
    expect(patch).toEqual({ from: original.source.normalizedSource.indexOf(expectedText, args),
      to: original.source.normalizedSource.indexOf(expectedText, args) + expectedText.length, expectedText, newText });
    const edited = original.source.normalizedSource.slice(0, patch!.from) + patch!.newText + original.source.normalizedSource.slice(patch!.to);
    const replacement = fixture(form(after));
    expect(edited).toBe(replacement.source.normalizedSource);
    const snapshots = [original.compiled, replacement.compiled].map(compiled => {
      if (!isLastGoodDslDocument(compiled)) throw new Error("missing canonical Module call");
      const analysis = compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis;
      const owner = analysis?.instancesByStatementId.get("typed-spelling:6");
      const slot = owner?.parameterBindings.find(binding => binding.parameterName === "base");
      const found = slot?.value?.kind === "scalar" ? slot.value.expression.references[0]?.target : undefined;
      expect(found?.kind).toBe("documentBinding");
      const result = evaluateElementsReferencePayload(compiled.document.elements,
        buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined }));
      expect(result.errors).toEqual([]);
      expect(result.computedGeometry.filter(point => point.kind === "point").map(point =>
        point.kind === "point" ? [point.x, point.y] : null)).toEqual([[3, y]]);
      return { callee: owner?.callee?.definitionStatementId, index: slot?.parameterIndex, target: found };
    });
    expect(snapshots[1]).toEqual(snapshots[0]);
    if (before.startsWith("base:")) {
      expect(queryDslReferenceSpellingEdits(original.source, original.compiled, args + 1)).toEqual({});
    }
  });

  it("preserves a physical continuation and comment with the path-only edit", () => {
    const f = fixture(form("base: // keep this comment\n  ::base"));
    expect(f.compiled.diagnostics.filter(item => item.severity === "error")).toEqual([]);
    const at = f.source.normalizedSource.indexOf("::base");
    const match = queryDslReferenceSpellingEdits(f.source, f.compiled, at + 3);
    expect(match).toEqual({ shorten: { from: at, to: at + 6, expectedText: "::base", newText: "base" } });
    const foreign = fixture(form("other: ::base, base: 2"));
    const foreignAt = foreign.source.normalizedSource.indexOf("::base");
    const foreignEdit = queryDslReferenceSpellingEdits(foreign.source, foreign.compiled, foreignAt + 3);
    expect(foreignEdit).toEqual({
      shorten: { from: foreignAt, to: foreignAt + 6, expectedText: "::base", newText: "base" }
    });
    const after = fixture(form("other: base, base: 2"));
    const argsFor = (compiled: ReturnType<typeof fixture>["compiled"]) => {
      expect(compiled.diagnostics).toEqual([]);
      const other = compiled.moduleSemanticAnalysis?.instances[0]?.parameterBindings.find(slot => slot.parameterName === "other");
      expect(other?.argumentLabel).toBe("other");
      return other?.value?.kind === "scalar" ? other.value.expression.references[0]?.target : undefined;
    };
    expect(argsFor(foreign.compiled)).toMatchObject({ kind: "documentBinding" });
    expect(argsFor(after.compiled)).toEqual(argsFor(foreign.compiled));
  });

  it("does not concatenate a compact named argument colon with ::", () => {
    const control = fixture(form("base:base"));
    expect(control.compiled.diagnostics.filter(item => item.severity === "error")).toEqual([]);
    const value = control.source.normalizedSource.indexOf("base:base") + "base:".length;
    expect(queryDslReferenceSpellingEdits(control.source, control.compiled, value + 1)).toEqual({
      shorten: { from: value - "base:".length, to: value + "base".length, expectedText: "base:base", newText: "base" }
    });
    const invalid = fixture(form("base:::base"));
    expect(invalid.compiled.diagnostics.some(item => item.severity === "error")).toBe(true);
  });

  it("refuses a collapse that would remove the slot observed by a later .base", () => {
    const control = fixture(form("base: base, width: .base * 2"));
    const value = control.source.normalizedSource.indexOf("base, width");
    expect(queryDslReferenceSpellingEdits(control.source, control.compiled, value + 2)).toEqual({
      expand: { from: value, to: value + 4, expectedText: "base", newText: "::base" }
    });
    const disallowed = fixture(form("base, width: .base * 2"));
    expect(disallowed.compiled.diagnostics.some(item => item.code === "local-argument-unavailable")).toBe(true);
    const nested = fixture(form("base: ::base, other: 4, width: sqrt(.other * .other)"));
    expect(nested.compiled.diagnostics.some(item => item.code === "local-argument-nested-call")).toBe(true);
    expect(queryDslReferenceSpellingEdits(nested.source, nested.compiled, nested.source.normalizedSource.indexOf("::base") + 2)).toEqual({});
  });
});

it("qualifies an enclosing root supplier, not the scope of its shorthand call", () => {
  const textFor = (argument: string, shadow = false) => [
    "const base: number = 3", "module Foo(base: number) {", "  point P = coordinate(x: base, y: 0)", "}",
    "namespace Band {", ...(shadow ? ["  const base: number = 3"] : []),
    `  instance Sample = Foo(${argument}) // keep`, "}"
  ].join("\n");
  for (const [argument, direction, replacement, shadow] of [
    ["base", "expand", "base: ::base", false],
    ["base: ::base", "shorten", "base", false],
    ["base", "expand", "base: ::Band::base", true]
  ] as const) {
    const original = fixture(textFor(argument, shadow));
    const source = original.source.normalizedSource;
    const from = source.indexOf(argument, source.indexOf("instance Sample"));
    const edit = queryDslReferenceSpellingEdits(original.source, original.compiled, from + argument.length - 2)[direction];
    expect(edit).toEqual({ from, to: from + argument.length, expectedText: argument, newText: replacement });
    const changed = source.slice(0, edit!.from) + edit!.newText + source.slice(edit!.to);
    expect(changed).toBe(`nui 1\n${textFor(replacement, shadow)}`);
  }
  const shadow = fixture(textFor("base: ::base", true));
  const at = shadow.source.normalizedSource.lastIndexOf("::base");
  expect(queryDslReferenceSpellingEdits(shadow.source, shadow.compiled, at + 2)).toEqual({});
});

it.each([true,false])("#3120 directly authored array field index spelling uses the same proof (absolute=%s)",absolute=>{
  const prefix=absolute?"::":"";
  const {source,compiled}=fixture(["record Row(xs:number[])","const rows:Row[]=[Row(xs:[7,8]),Row(xs:[9,10])]",
    "const outer:number=1","const inner:number=0",`point Result=coordinate(x: ${prefix}rows[${prefix}outer].xs[${prefix}inner],y:100)`].join("\n"));
  expect(compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
  for(const name of ["rows","outer","inner"]){
    const token=prefix+name;
    const from=source.normalizedSource.lastIndexOf(token);
    expect(queryDslReferenceSpellingEdits(source,compiled,from+1)[absolute?"shorten":"expand"]).toEqual({
      from,to:from+token.length,expectedText:token,newText:absolute?name:"::"+name
    });
  }
});

it.each(["const","text","drawable"] as const)("#3120 refuses every spelling edit when selected-member roster is unproved (%s)",kind=>{
  const statement=kind==="const"?"const Result:number=::rows[::outer].xs[::inner]":
    kind==="text"?'text Result=label(text:"${::rows[::outer].xs[::inner]}",anchor:none)':
      "point Result=coordinate(x: ::rows[::outer].xs[::inner],y:100)";
  const {source,compiled}=fixture(["record Row(xs:number[])","const rows:Row[]=[Row(xs:[7,8]),Row(xs:[9,10])]",
    "const outer:number=1","const inner:number=0",statement].join("\n"));
  expect(compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
  const altered=(node:import("@nuinuicad/nui-language").TypedScalarExpression,mode:"reverse"|"duplicate"|"truncate")=>{
    if(node.kind!=="collectionIndex"||!node.collectionSelection)throw Error("expected typed selector");
    const ids=node.collectionSelection.candidateValueIds;
    return {...node,collectionSelection:{...node.collectionSelection,candidateValueIds:mode==="reverse"?[...ids].reverse():
      mode==="duplicate"?[ids[0]!,ids[0]!]:ids.slice(0,1)}};
  };
  for(const mode of ["reverse","duplicate","truncate"] as const){
    let bad={...compiled};
    if(kind==="const"){
      const graph=compiled.bindingVersions!, versions=new Map(graph.versionsById);
      const key="typed-spelling:5",version=versions.get(key)!;
      versions.set(key,{...version,initializer:altered(version.initializer!,mode)});
      bad={...bad,bindingVersions:{...graph,versionsById:versions}};
    }else if(kind==="text"){
      const templates=new Map(compiled.textTemplates!);
      const [key,value]=[...templates][0]!;
      templates.set(key,{...value,segments:value.segments.map(segment=>segment.kind==="hole"&&segment.holeKind!=="numeric"?
        {...segment,expression:altered(segment.expression,mode)}:segment)});
      bad={...bad,textTemplates:templates};
    }else{
      bad={...bad,materializedNumericBindings:compiled.materializedNumericBindings!.map(entry=>entry.binding.parameterKey==="x"?
        {...entry,binding:{...entry.binding,typedExpression:altered(entry.binding.typedExpression!,mode)}}:entry)};
    }
    for(const token of ["::rows","::outer","::inner"]){
      const from=source.normalizedSource.lastIndexOf(token);
      expect(queryDslReferenceSpellingEdits(source,bad,from+1)).toEqual({});
    }
  }
});

it.each([[true,true],[true,false],[false,true],[false,false]] as const)("#3149 condition-selected Record field contents spelling (absolute=%s, dynamic=%s)",(absolute,dynamic)=>{
  const prefix=absolute?"::":"";
  const {source,compiled}=fixture(["record Row(xs:number[])","const first:Row[]=[Row(xs:[7,8]),Row(xs:[9,10])]","const second:Row[]=[Row(xs:[11,12])]",
    "const rows:Row[]=if(true){first}else{second}","const outer:number=1","const inner:number=0",
    `point Result=coordinate(x: ${prefix}rows[${dynamic?prefix+"outer":"1"}].xs[${prefix}inner],y:100)`].join("\n"));
  expect(compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
  for(const name of dynamic?["rows","outer","inner"]:["rows","inner"]){
    const token=prefix+name,from=source.normalizedSource.lastIndexOf(token);
    expect(queryDslReferenceSpellingEdits(source,compiled,from+1)[absolute?"shorten":"expand"]).toEqual({
      from,to:from+token.length,expectedText:token,newText:absolute?name:"::"+name
    });
  }
});


it("#3149 conditional roster must be complete and ordered for every spelling operation",()=>{
  const {source,compiled}=fixture(["record Row(xs:number[])","const first:Row[]=[Row(xs:[7,8]),Row(xs:[9,10])]","const second:Row[]=[Row(xs:[11,12])]",
    "const rows:Row[]=if(true){first}else{second}","const outer:number=1","const inner:number=0",
    "point Result=coordinate(x: ::rows[::outer].xs[::inner],y:100)"].join("\n"));
  for(const mode of ["reverse","duplicate","truncate"] as const){
    const bad={...compiled,materializedNumericBindings:compiled.materializedNumericBindings!.map(entry=>{
      const expression=entry.binding.typedExpression;
      if(entry.binding.parameterKey!=="x"||expression?.kind!=="collectionIndex"||!expression.collectionSelection)return entry;
      const ids=expression.collectionSelection.candidateValueIds;
      return {...entry,binding:{...entry.binding,typedExpression:{...expression,collectionSelection:{...expression.collectionSelection,
        candidateValueIds:mode==="reverse"?[...ids].reverse():mode==="duplicate"?[ids[0]!,ids[0]!]:ids.slice(0,1)}}}};
    })};
    for(const token of ["::rows","::outer","::inner"]){
      expect(queryDslReferenceSpellingEdits(source,bad,source.normalizedSource.lastIndexOf(token)+1)).toEqual({});
    }
  }
});
