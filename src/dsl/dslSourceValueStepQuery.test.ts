import { describe, expect, it } from "vitest";
import { compileDslDocument, createModuleRuntimeContext } from "@nuinuicad/nui-language";
import {
  analyzeMultiDocumentModuleSemantics, buildMultiDocumentImportGraph, documentIdFromHost,
  moduleDeclarationContributor, savedSourceFingerprintFromHost
} from "@nuinuicad/nui-language/workspace";
import { parseDslSnapshot } from "@nuinuicad/nui-language";
import { queryDslSourceValueStep, queryDslSourceValueStepIntent } from "@nuinuicad/nui-language";
import numericOptionsRoot from "../../test/fixtures/issue-1831/main.nui?raw";
import numericOptionsLibrary from "../../test/fixtures/issue-1831/library.nui?raw";

const compile = (source: string, revision = 1, stagedRootScalarReferenceRoles?: true) => {
  const parsed = parseDslSnapshot({ normalizedSource: source, sourceRevision: revision }, stagedRootScalarReferenceRoles);
  return compileDslDocument(source, {
    preparsed: parsed, stagedRootScalarReferenceRoles,
    assignedStatementIds: new Map(parsed.statements.map((_, index) => [index, `source-step:${index}`]))
  });
};

const query = (
  source: string,
  token: string,
  direction: 1 | -1 = 1,
  selection: "caret" | "after" | "exact" | "partial" = "caret",
  occurrence = 0,
  revision = 1
) => {
  let start = -1;
  let from = 0;
  for (let index = 0; index <= occurrence; index += 1) {
    start = source.indexOf(token, from);
    from = start + 1;
  }
  expect(start).toBeGreaterThanOrEqual(0);
  const span = selection === "after"
    ? { start: start + token.length, end: start + token.length }
    : selection === "exact"
      ? { start, end: start + token.length }
      : selection === "partial"
        ? { start, end: start + Math.max(1, token.length - 1) }
        : { start, end: start };
  return queryDslSourceValueStep({
    source: { normalizedSource: source, sourceRevision: revision },
    semantic: { sourceRevision: revision, compiled: compile(source, revision) },
    selections: [span],
    direction
  });
};

describe("DSL Source Value Step query", () => {
  it("steps exact element literals in single- and multi-line statements", () => {
    const single = ["nui 1", "point A = coordinate(x: 1.5, y: 0)"].join("\n");
    expect(query(single, "1.5")).toMatchObject({
      edit: { expectedText: "1.5", newText: "2.5" }
    });

    const multiline = [
      "nui 1",
      "point A = coordinate(",
      "  x: 1 + 2,",
      "  y: 0",
      ")"
    ].join("\n");
    const plan = query(multiline, "2");
    expect(plan).toMatchObject({ edit: { expectedText: "2", newText: "3" } });
    expect(plan?.edit.from).toBe(multiline.indexOf("2"));
  });

  it("steps typed declaration values through compiler binding identity", () => {
    const source = [
      "nui 1",
      "const count: number = 1.50(step: 0.5)",
      "const flag: boolean = true",
      "const side: choice(right, left) = @right",
      "const later: number = 2.00(step: 0.5)"
    ].join("\n");
    expect(query(source, "1.50")).toMatchObject({ edit: { newText: "2" } });
    expect(query(source, "true")).toMatchObject({ edit: { newText: "false" } });
    const choiceStart = source.indexOf("@right");
    expect(query(source, "@right")).toMatchObject({
      edit: {
        from: choiceStart,
        to: choiceStart + "@right".length,
        expectedText: "@right",
        newText: "@left"
      },
      selection: { start: choiceStart, end: choiceStart + "@left".length }
    });
    expect(query(source, "2.00")).toMatchObject({ edit: { newText: "2.5" } });
  });

  it("steps a Unicode choice and keeps the complete marked token selected", () => {
    const source = "nui 1\n// 日本語の行はそのまま\nconst direction: choice(右, 左, 中心) = @右";
    const from = source.indexOf("@右");
    const plan = query(source, "@右", 1, "exact");
    expect(plan).toMatchObject({
      edit: { from, to: from + 2, expectedText: "@右", newText: "@左" },
      selection: { start: from, end: from + 2 }
    });
    const edit = plan!.edit;
    expect(source.slice(0, edit.from) + edit.newText + source.slice(edit.to))
      .toBe("nui 1\n// 日本語の行はそのまま\nconst direction: choice(右, 左, 中心) = @左");
  });

  it("does not treat an ordinary bare reference matching a choice option as a literal", () => {
    const source = [
      "nui 1",
      "const right: choice(right, left) = @right",
      "const current: choice(right, left) = right"
    ].join("\n");

    expect(query(source, "right", 1, "caret", 4)).toBeNull();
  });

  it("steps only current split style tokens and leaves fixed colors non-steppable", () => {
    const source = [
      "nui 1",
      "style Guide {",
      "  ",
      "  width: 1.5px,",
      "  lineType: solid,",
      "  color: foreground",
      "}",
      "style Fixed {",
      "  color: #336699,",
      "}"
    ].join("\n");
    expect(query(source, "1.5")).toMatchObject({ edit: { expectedText: "1.5", newText: "1.6" } });
    expect(query(source, "solid", -1)).toMatchObject({ edit: { newText: "dotted" } });
    expect(query(source, "foreground", -1)).toMatchObject({ edit: { newText: "error" } });
    expect(query(source, "#336699")).toBeNull();
    const unit = source.indexOf("px") + 1;
    expect(queryDslSourceValueStep({
      source: { normalizedSource: source, sourceRevision: 1 },
      semantic: { sourceRevision: 1, compiled: compile(source) },
      selections: [{ start: unit, end: unit }],
      direction: 1
    })).toBeNull();
  });

  it("accepts an after-value caret or exact selection and rejects partial or multiple selections", () => {
    const source = ["nui 1", "const flag: boolean = true"].join("\n");
    expect(query(source, "true", 1, "after")).toMatchObject({ edit: { newText: "false" } });
    expect(query(source, "true", 1, "exact")).toMatchObject({ edit: { newText: "false" } });
    expect(query(source, "true", 1, "partial")).toBeNull();
    const position = source.indexOf("true");
    expect(queryDslSourceValueStep({
      source: { normalizedSource: source, sourceRevision: 1 },
      semantic: { sourceRevision: 1, compiled: compile(source) },
      selections: [{ start: position, end: position }, { start: position, end: position }],
      direction: 1
    })).toBeNull();
  });

  it("fails closed for stale semantics but not for an unrelated current diagnostic", () => {
    const source = [
      "nui 1",
      "style Guide {",
      "  lineType: solid",
      "}",
      "point Broken = coordinate(x: nope, y: 0)"
    ].join("\n");
    expect(query(source, "solid")).toMatchObject({ edit: { newText: "dashed" } });
    const position = source.indexOf("solid");
    expect(queryDslSourceValueStep({
      source: { normalizedSource: source, sourceRevision: 2 },
      semantic: { sourceRevision: 1, compiled: compile(source, 1) },
      selections: [{ start: position, end: position }],
      direction: 1
    })).toBeNull();

    const elementSource = [
      "nui 1",
      "point A = coordinate(x: 1, y: 0)",
      "point Broken = coordinate(x: nope, y: 0)"
    ].join("\n");
    expect(query(elementSource, "1", 1, "caret", 1)).toMatchObject({ edit: { newText: "2" } });
  });
});

describe("#1830 Source Value Step intent", () => {
  it.each([false, true])("does not apply literal metadata before resolving the definition graph (explicit=%s)", async explicit => {
    const suffix = explicit ? "(step: 0.1)" : "";
    const source = [
      "nui 1",
      'import "./lib.nui" as lib',
      "const Plain: number = 33",
      `instance Item = lib::M(width: 41${suffix})`,
      `const S: lib::R = lib::R(width: 42${suffix})`,
      "record Outer(nested: lib::R)",
      `const Wrapped: Outer = Outer(nested: lib::R(width: 43${suffix}))`
    ].join("\n");
    const dependency = `nui 1\nexport module M(width: number) {\n}\nexport record R(width: number)`;
    const rootDocumentId = documentIdFromHost("file:///value-step/root.nui");
    const graph = await buildMultiDocumentImportGraph({
      root: { kind: "root-current", documentId: rootDocumentId, normalizedSource: source, sourceRevision: 1 },
      loader: { async loadSavedDependency() {
        return { status: "loaded", snapshot: { kind: "dependency-saved", documentId: documentIdFromHost("file:///value-step/lib.nui"),
          savedSourceFingerprint: savedSourceFingerprintFromHost("value-step-graph"), normalizedSource: dependency } };
      } },
      declarationContributors: [moduleDeclarationContributor]
    });
    expect(graph.valid).toBe(true);
    const node = graph.nodes.get(rootDocumentId)!;
    const compiled = compileDslDocument(source, {
      preparsed: node.artifact.parsed, sourceRevision: 1, assignedStatementIds: node.artifact.statementIdByStatementIndex,
      moduleRuntimeContext: createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph))
    });
    expect(compiled.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
    const at = (token: string, current: ReturnType<typeof compile>) => {
      const start = source.indexOf(token);
      return queryDslSourceValueStepIntent({
        source: { normalizedSource: source, sourceRevision: 1 },
        semantic: { sourceRevision: 1, compiled: current },
        selections: [{ start, end: start }], direction: 1
      });
    };
    const standalone = compile(source);
    expect(at("33", standalone).kind).toBe("native");
    expect(at("41", standalone)).toEqual({ kind: "none", needsGraph: true });
    expect(at("42", standalone)).toEqual({ kind: "none", needsGraph: true });
    expect(at("43", standalone)).toEqual({ kind: "none", needsGraph: true });
    expect(at("41", compiled).kind).toBe(explicit ? "edit" : "native");
    expect(at("42", compiled).kind).toBe(explicit ? "edit" : "native");
    expect(at("43", compiled).kind).toBe(explicit ? "edit" : "native");
  });

  it("uses each saved Module's own parameter order, also in nested callers and after a saved change", async () => {
    const source = [
      "nui 1", 'import "./lib.nui" as Lib', 'import "./facade.nui" as Alias', "module M(side: choice(left, center, right)) {", "}",
      "module Outer() {", "  instance Inner = Lib::M(side: @left)", "}",
      "instance Local = M(side: @left)", "instance Remote = Lib::M(side: @left)",
      "instance ReExported = Alias::M(side: @left)", "instance Check = Outer()"
    ].join("\n");
    const rootDocumentId = documentIdFromHost("file:///value-step/root.nui");
    const at = (label: string, current: ReturnType<typeof compile>, direction: 1 | -1) => {
      const start = source.indexOf("@left", source.indexOf(label));
      return queryDslSourceValueStepIntent({
        source: { normalizedSource: source, sourceRevision: 1 },
        semantic: { sourceRevision: 1, compiled: current },
        selections: [{ start, end: start + "@left".length }], direction
      });
    };
    expect(at("instance Remote", compile(source), 1)).toEqual({ kind: "none", needsGraph: true });
    for (const [options, next, previous] of [
      ["right, left, center", "@center", "@right"],
      ["left, added, right, center", "@added", "@center"]
    ]) {
      const graph = await buildMultiDocumentImportGraph({
        root: { kind: "root-current", documentId: rootDocumentId, normalizedSource: source, sourceRevision: 1 },
        loader: { async loadSavedDependency(_documentId, importPath) {
          const facade = importPath === "./facade.nui";
          return { status: "loaded", snapshot: {
            kind: "dependency-saved", documentId: documentIdFromHost(`file:///value-step/${facade ? "facade" : "lib"}.nui`),
            savedSourceFingerprint: savedSourceFingerprintFromHost(facade ? "facade" : options!),
            normalizedSource: facade ? 'nui 1\nimport "./lib.nui" as Hidden\nexport Hidden::M'
              : `nui 1\nexport module M(side: choice(${options})) {\n}`
          } };
        } },
        declarationContributors: [moduleDeclarationContributor]
      });
      expect(graph.valid).toBe(true);
      const node = graph.nodes.get(rootDocumentId)!;
      const compiled = compileDslDocument(source, {
        preparsed: node.artifact.parsed, sourceRevision: 1, assignedStatementIds: node.artifact.statementIdByStatementIndex,
        moduleRuntimeContext: createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph))
      });
      expect(compiled.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
      for (const label of ["instance Inner", "instance Remote", "instance ReExported"]) {
        expect(at(label, compiled, 1)).toMatchObject({ kind: "edit", plan: { edit: { newText: next } } });
        expect(at(label, compiled, -1)).toMatchObject({ kind: "edit", plan: { edit: { newText: previous } } });
      }
      expect(at("instance Local", compiled, 1)).toMatchObject({ kind: "edit", plan: { edit: { newText: "@center" } } });
      expect(at("instance Local", compiled, -1)).toMatchObject({ kind: "edit", plan: { edit: { newText: "@right" } } });
    }
  });

  const settings = [
    "group G=[]", "layout L {", "  place G(at: (0, 0), mirror: both)", "}",
    "print P(layout: L, layers: [default], paper: a4, orientation: portrait, overlap: 0)"
  ];
  it.each([
    { lines: settings.map(line => line.replace("paper: a4", "paper: a3")), token: "a3", direction: 1, expected: "a4" },
    { lines: settings, token: "a4", direction: -1, expected: "a3" },
    { lines: settings.map(line => line.replace("orientation: portrait", "orientation: landscape")), token: "landscape", direction: 1, expected: "portrait" },
    { lines: settings.map(line => line.replace("mirror: both", "mirror: false")), token: "false", direction: 1, expected: "true" },
    { lines: settings.map(line => line.replace("mirror: both", "mirror: true")), token: "true", direction: 1, expected: "both" },
    { lines: settings, token: "both", direction: -1, expected: "true" },
    { lines: ["module M(side: choice(left, center, right) = @left) {", "}"], token: "@left", direction: 1, expected: "@center" },
    { lines: ["module M(flag: boolean = false) {", "}"], token: "false", direction: -1, expected: "true" },
    { lines: ["module M() {", "  const N: choice(left, center, right) = @right", "}"], token: "@right", direction: 1, expected: "@left" },
    { lines: ["module M(flag: boolean) {", "}", "instance V = M(flag: true)"], token: "true", direction: 1, expected: "false" },
    { lines: ["record R(flag: boolean)", "const V: R = R(flag: false)"], token: "false", direction: -1, expected: "true" },
    { lines: ["style S {", "  fill: none,", "}"], token: "none", direction: 1, expected: "foreground" },
    { lines: ["style S {", "  lineType: dotted,", "}"], token: "dotted", direction: 1, expected: "solid" },
    { lines: settings, token: "a4", direction: 1, expected: "a3" },
    { lines: settings, token: "portrait", direction: -1, expected: "landscape" },
    { lines: settings, token: "both", direction: 1, expected: "false" },
    { lines: ["module M(side: choice(left, center, right)) {", "}", "instance V = M(side: @left)"], token: "@left", direction: 1, expected: "@center" },
    { lines: ["record R(side: choice(left, center, right))", "const V: R = R(side: @left)"], token: "@left", direction: -1, expected: "@right" }
  ] as const)("#1832 steps $token to $expected in the authored owner", ({ lines, token, direction, expected }) => {
    const source = ["nui 1", ...lines].join("\n");
    const compiled = compile(source);
    expect(compiled.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
    const start = source.lastIndexOf(token);
    expect(queryDslSourceValueStepIntent({
      source: { normalizedSource: source, sourceRevision: 1 },
      semantic: { sourceRevision: 1, compiled },
      selections: [{ start, end: start + token.length }],
      direction
    })).toMatchObject({ kind: "edit", plan: { edit: { from: start, to: start + token.length, newText: expected } } });
  });

  it.each([
    ["0", false, "native"], ["1", true, "native"],
    ["YES", true, null], ["Off", false, null],
    ['"1"', null, null], ["2", null, null], ["reference", null, null], ["1 + 0", null, null]
  ] as const)("#1832 preserves the previous dispatch for noncanonical mirror spelling %s", (token, mirror, expected) => {
    const source = ["nui 1", ...settings.map(line => line.replace("mirror: both", `mirror: ${token}`))].join("\n");
    const compiled = compile(source);
    const error = compiled.diagnostics.some(diagnostic => diagnostic.code === "invalid-place-mirror");
    expect(error).toBe(mirror === null);
    if (mirror !== null) expect(compiled.document?.layouts[0]?.placements[0]?.mirror).toBe(mirror);
    const start = source.indexOf(`mirror: ${token}`) + "mirror: ".length;
    for (const direction of [1, -1] as const) {
      const intent = queryDslSourceValueStepIntent({
        source: { normalizedSource: source, sourceRevision: 1 },
        semantic: { sourceRevision: 1, compiled },
        selections: [{ start, end: start + token.length }], direction
      });
      if (expected === "native") expect(intent).toMatchObject({ kind: "native", range: { from: start, to: start + token.length } });
      else expect(["noop", "none"]).toContain(intent.kind);
    }
  });

  it("does not edit singleton, partial, reference, quoted, malformed, multi-selection, or stale choices", () => {
    const source = [
      "nui 1", "module M(side: choice(left, center, right)) {", "}",
      "module One(side: choice(only)) {", "}", "const Pick: choice(left, center, right) = @left",
      "instance Ref = M(side: Pick)", "instance Single = One(side: @only)", "instance Valid = M(side: @center)"
    ].join("\n");
    const outcomes = (text: string, token: string, partial = false, revision = 1, multi = false) => {
      const start = text.lastIndexOf(token);
      expect(start).toBeGreaterThan(0);
      const selection = { start, end: start + token.length - (partial ? 1 : 0) };
      return ([1, -1] as const).map(direction => queryDslSourceValueStepIntent({
        source: { normalizedSource: text, sourceRevision: revision }, semantic: { sourceRevision: 1, compiled: compile(text) },
        selections: multi ? [selection, selection] : [selection], direction
      }).kind);
    };
    for (const token of ["Pick", "@only"]) expect(outcomes(source, token)).toEqual(["noop", "noop"]);
    expect(outcomes(source, "@center", true)).toEqual(["noop", "noop"]);
    expect(outcomes(source, "@center", false, 2)).toEqual(["none", "none"]);
    expect(outcomes(source, "@center", false, 1, true)).toEqual(["none", "none"]);
    for (const token of ['"@center"', "@invalid"]) {
      expect(outcomes(source.replace("@center", token), token)).toEqual(["noop", "noop"]);
    }
  });

  it.each([
    ["const Flag: boolean = 5(step: 0.1) > 2"],
    ["module M(flag: boolean = 5(step: 0.1) > 2) {\n}"],
    ["record R(flag: boolean)\nconst V: R = R(flag: 5(step: 0.1) > 2)"],
    ["module M(flag: boolean) {\n}\ninstance V = M(flag: 5(step: 0.1) > 2)"]
  ])("#1831 steps a numeric operand without overriding the enclosing finite-value contract", line => {
    const source = "nui 1\n" + line;
    const compiled = compile(source);
    expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
    const start = source.indexOf("5(step");
    const intent = queryDslSourceValueStepIntent({
      source: { normalizedSource: source, sourceRevision: 1 }, semantic: { sourceRevision: 1, compiled },
      selections: [{ start, end: start + 1 }], direction: 1
    });
    expect(intent).toMatchObject({ kind: "edit", plan: { edit: { from: start, to: start + 1, newText: "5.1" } } });
  });

  it("#1831 uses native Step for a plain array index in a verified Boolean initializer", () => {
    const source = "nui 1\nconst Values: number[] = [4, 9]\nconst Flag: boolean = Values[1] > 2";
    const compiled = compile(source);
    expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
    const start = source.indexOf("1]");
    expect(queryDslSourceValueStepIntent({
      source: { normalizedSource: source, sourceRevision: 1 }, semantic: { sourceRevision: 1, compiled },
      selections: [{ start, end: start + 1 }], direction: 1
    })).toMatchObject({ kind: "native", range: { from: start, to: start + 1 } });
  });

  it("#1831 permits native dispatch from a plain numeric operand in a real template hole", () => {
    const source = 'nui 1\ntext T = label(text: "n=${5(step: 0.1) + 2}", anchor: none, size: 3)';
    const compiled = compile(source);
    const start = source.indexOf("2}");
    expect(queryDslSourceValueStepIntent({
      source: { normalizedSource: source, sourceRevision: 1 }, semantic: { sourceRevision: 1, compiled },
      selections: [{ start, end: start + 1 }], direction: 1
    })).toMatchObject({ kind: "native", range: { from: start, to: start + 1 } });
  });

  it("uses the authored geometry lexer for an unannotated literal without claiming a step", () => {
    const source = ["nui 1", "point Base = coordinate(x: 100, y: 0)", "point Left = coordinate(x: Base#x - 11, y: 0)"].join("\n");
    const compiled = compile(source, 1, true);
    expect(compiled.diagnostics).toEqual([]);
    const from = source.indexOf("11");
    const query = (start: number, end: number) => queryDslSourceValueStepIntent({
      source: { normalizedSource: source, sourceRevision: 1 },
      semantic: { sourceRevision: 1, compiled },
      selections: [{ start, end }], direction: 1
    });
    expect(query(from, from + 2)).toMatchObject({ kind: "native", range: { from, to: from + 2 } });
    const marker = source.indexOf("#x");
    expect(query(marker, marker + 2)).toEqual({ kind: "none" });
  });

  it("#1831 applies literal-owned options through the real saved graph and both fixture owners", async () => {
    const rootDocumentId = documentIdFromHost("file:///issue-1831/main.nui");
    const depId = documentIdFromHost("file:///issue-1831/library.nui");
    const graph = await buildMultiDocumentImportGraph({
      stagedAuthoredEndpoint: true,
      root: { kind: "root-current", documentId: rootDocumentId, normalizedSource: numericOptionsRoot, sourceRevision: 1 },
      loader: { async loadSavedDependency() {
        return { status: "loaded", snapshot: { kind: "dependency-saved", documentId: depId,
          savedSourceFingerprint: savedSourceFingerprintFromHost("issue-1831-B"), normalizedSource: numericOptionsLibrary } };
      } },
      declarationContributors: [moduleDeclarationContributor]
    });
    expect(graph.valid).toBe(true);
    const node = graph.nodes.get(rootDocumentId)!;
    const root = compileDslDocument(numericOptionsRoot, {
      preparsed: node.artifact.parsed, sourceRevision: 1, assignedStatementIds: node.artifact.statementIdByStatementIndex,
      stagedRootScalarReferenceRoles: true,
      moduleRuntimeContext: createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph, { stagedRootScalarReferenceRoles: true }))
    });
    const library = compile(numericOptionsLibrary, 1, true);
    for (const compiled of [root, library]) {
      expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
    }
    const at = (source: string, compiled: ReturnType<typeof compile>, line: string, literal: string, direction: 1 | -1) => {
      const lineStart = source.indexOf(line);
      expect(lineStart, line).toBeGreaterThanOrEqual(0);
      const start = lineStart + line.lastIndexOf(literal);
      const end = start + literal.length;
      const intent = queryDslSourceValueStepIntent({
        source: { normalizedSource: source, sourceRevision: 1 },
        semantic: { sourceRevision: 1, compiled },
        selections: [{ start, end }], direction
      });
      return { intent, start, end };
    };
    for (const [line, literal, direction, expected] of [
      ["const N: number = 5", "5", 1, "5.1"],
      ["[4(step: 1), 9", "9", -1, "8"],
      ["Values[1", "1", -1, "0"],
      ["2(step: 1) + 5", "5", 1, "7"],
      ["2(step: 1) + 5", "2", 1, "3"],
      ["Base#x - 11", "11", -1, "10.9"],
      ["y: -5", "-5", 1, "-4.9"],
      ["distance: 3.3", "3.3", 1, "3.4"],
      ["distance: 3.3", "3.3", -1, "3.2"],
      ["width: 1.5px", "1.5", 1, "1.6"],
      ['ValueLabel = label(text: "n=${3', "3", 1, "4"],
      ["layout L(scale: 2.4", "2.4", 1, "2.5"],
      ["place G(at: (7", "7", 1, "7.1"],
      ["margin: 18", "18", 1, "19"],
      ["overlap: 19", "19", 1, "20"],
      ["count: number = 0", "0", 1, "1"],
      ["next count = count + 1", "1", 1, "2"],
      ["Explicit = lib::Triangle(base: Base, width: 80", "80", 1, "85"]
    ] as const) {
      const { intent, start, end } = at(numericOptionsRoot, root, line, literal, direction);
      expect(intent, line).toMatchObject({ kind: "edit", plan: { edit: { from: start, to: end, newText: expected } } });
    }
    const plain = at(numericOptionsRoot, root, "Plain = lib::Triangle(base: Base, width: 45", "45", -1);
    expect(plain.intent).toMatchObject({ kind: "native", range: { from: plain.start, to: plain.end } });
    for (const line of ["width: number = 60", "Sample = Triangle(base: Origin, width: 60"]) {
      const { intent, start, end } = at(numericOptionsLibrary, library, line, "60", 1);
      expect(intent, line).toMatchObject({ kind: "edit", plan: { edit: { from: start, to: end, newText: "60.1" } } });
    }
  });

  it.each([
    { lines: ["const V: number = 5(step: 0.1, max: 10)"], token: "5(", expected: "5.1" },
    { lines: ["const V: number = 5(step: 0.1)"], token: "5(", direction: -1, expected: "4.9" },
    { lines: ["const V: number = 8 - 3(step: 0.5)"], token: "3(", expected: "3.5" },
    { lines: ["const V: number = -2(step: 0.5)"], token: "-2(", expected: "-1.5" },
    { lines: ["const V: number = 9.8(step: 0.5, max: 10)"], token: "9.8(", expected: "10" },
    { lines: ["const V: number = 12(max: 10)"], token: "12(", direction: -1, expected: "10" },
    { lines: ["const V: number = 5(min: 2)"], token: "5(", direction: -1, expected: "4" },
    { lines: ["const V: number = 5(max: 10)"], token: "5(", expected: "6" },
    { lines: ["point P = coordinate(x: 5(step: 0.1), y: 0)"], token: "5(", expected: "5.1" },
    { lines: ["style S {", "  width: 1.5px(step: 0.1),", "}"], token: "1.5px", trim: 2, expected: "1.6" },
    { lines: ["style S {", "  fillOpacity: 0.5(step: 0.05),", "}"], token: "0.5(", expected: "0.55" },
    { lines: ["module M(n: number = 5(step: 0.1)) {", "}"], token: "5(", expected: "5.1" },
    { lines: ["module M(n: number) {", "}", "instance V = M(n: 5(step: 0.1))"], token: "5(", expected: "5.1" },
    { lines: ["record R(n: number)", "const V: R = R(n: 5(step: 0.1))"], token: "5(", expected: "5.1" }
  ] as const)("#1831 edits only the numeric literal in $lines", ({ lines, token, direction = 1, trim = 1, expected }: { lines: readonly string[]; token: string; direction?: 1 | -1; trim?: number; expected: string }) => {
    const source = ["nui 1", ...lines].join("\n");
    const compiled = compile(source);
    expect(compiled.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
    const start = source.lastIndexOf(token), end = start + token.length - trim;
    expect(queryDslSourceValueStepIntent({
      source: { normalizedSource: source, sourceRevision: 1 },
      semantic: { sourceRevision: 1, compiled },
      selections: [{ start, end }], direction
    })).toMatchObject({ kind: "edit", plan: { edit: { from: start, to: end, newText: expected } } });
  });

  it.each([
    ["const V: number = 5(step: 0.1)", "0.1", 1],
    ["const V: number = 15(step: 0.1)", "5", 1],
    ["const V: number = 5(step: 0)", "5", 1],
    ["const V: number = 10(max: 10)", "10", 1],
    ["const V: number = 12(max: 10)", "12", 1],
    ["style S {\n  width: 0px(step: 0.1),\n}", "0px", -1],
    ["style S {\n  fillOpacity: 1(step: 0.1),\n}", "1(step", 1]
  ] as const)("#1831 does not edit or delegate an ineligible numeric target: %s", (line, token, direction) => {
    const source = "nui 1\n" + line;
    const compiled = compile(source);
    const start = source.indexOf(token, 6), end = start + (token.match(/^\d+(?:\.\d+)?/)?.[0].length ?? token.length);
    const intent = queryDslSourceValueStepIntent({
      source: { normalizedSource: source, sourceRevision: 1 },
      semantic: { sourceRevision: 1, compiled },
      selections: [{ start, end }], direction
    });
    expect(["noop", "none"]).toContain(intent.kind);
  });

  const matrix = [
    { lines: ["module M() {", '  text L = label(text: "Size + 42 + cm", size: 11(step: 0.1))', "}"], token: "42", kind: "none" },
    { lines: ["module M() {", '  text L = label(text: "Size + 42 + cm", size: 11(step: 0.1))', "}"], token: "11", kind: "edit", replacement: "11.1" },
    { lines: ["module M() {", '  text L = label(text: "Size + 42 + cm", size: 11)', "}"], token: "42", kind: "none" },
    { lines: ["module M() {", '  text L = label(text: "Size + 42 + cm", size: 11)', "}"], token: "11", kind: "native" },
    { lines: ["const N: number? = 42"], token: "42", kind: "native" },
    { lines: ["record R(width: number?)", "const N: R = R(width: 42)"], token: "42", kind: "native" },
    { lines: ["module M(width: number?) {", "}", "instance N = M(width: 42)"], token: "42", kind: "native" },
    { lines: ["record R(width: number)", "record S(r: R)", "const N: S = S(r: R(width: 42))"], token: "42", kind: "native" },
    { lines: ["record R(width: number)", "record S(r: R)", "const N: S = S(r: R(width: 42(step: 0.1)))"], token: "42", kind: "edit", replacement: "42.1" },
    { lines: ["module M() {", "  point P = coordinate(x: 41(step: 0.1), y: 42)", "}"], token: "42", kind: "native" },
    { lines: ["module M() {", "  point P = coordinate(x: 41(step: 0.1), y: 42)", "}"], token: "41", kind: "edit", replacement: "41.1" },
    { lines: ["const N: boolean = true"], token: "true", kind: "edit", replacement: "false" },
    { lines: ["const N: choice(left, right) = @left"], token: "@left", kind: "edit", replacement: "@right" },
    { lines: ["const N: number = 4.25"], token: "4.25", kind: "native" },
    { lines: ["const N: number = 4(max: 4)"], token: "= 4", offset: 2, kind: "noop" },
    { lines: ["const N: number = 4(step: 0.1)"], token: "= 4", offset: 2, kind: "edit", replacement: "4.1" },
    { lines: ["const N: number = 4(step: 0.1)"], token: "0.1", kind: "none" },
    { lines: ["const N: number = 2 // 42"], token: "42", kind: "none" },
    { lines: ['const N: string = "42"'], token: "42", kind: "none" },
    { lines: ["point P = coordinate(x: 4(step: 0.1), y: -2)"], token: "x: 4", offset: 3, kind: "edit", replacement: "4.1" },
    { lines: ["point P = coordinate(x: 4(step: 0.1), y: -2)"], token: "-2", kind: "native" },
    { lines: ["point P = coordinate(x: 4(step: 0.1), y: -2)"], token: "0.1", kind: "none" },
    { lines: ["style S {", "  width: 1.5px,", "}"], token: "1.5", kind: "native" },
    { lines: ["style S {", "  color: #336699,", "}"], token: "336699", kind: "none" },
    { lines: ["record R(width: number)", "const V: R = R(width: 42)"], token: "42", kind: "native" },
    { lines: ["record R(width: number)", "const V: R = R(width: 42(step: 0.1))"], token: "42", kind: "edit", replacement: "42.1" },
    { lines: ["module M(width: number) {", "  const N: number = 17", "}", "instance V = M(width: 42)"], token: "42", kind: "native" },
    { lines: ["module M(width: number) {", "}", "instance V = M(width: 42(step: 0.1))"], token: "42", kind: "edit", replacement: "42.1" },
    { lines: ["for i in range(min: 0, max: 15, step: 1) {", "}"], token: "15", kind: "native" },
    { lines: ["for i in range(min: 0, max: 2, step: 1) carry carryValue: number = 21 {", "  next carryValue = 22", "}"], token: "21", kind: "native" },
    { lines: ["for i in range(min: 0, max: 2, step: 1) carry carryValue: number = 21 {", "  next carryValue = 22", "}"], token: "22", kind: "native" },
    { lines: ["group G=[]", "layout L(scale: 2.4) {", "  place G(at: (7, 8), scale: 3.2)", "}", "svg V(layout: L, layers: [default], margin: 18)", "print P(layout: L, layers: [default], paper: a4, orientation: portrait, overlap: 19)"], token: "2.4", kind: "native" },
    { lines: ["group G=[]", "layout L {", "  place G(at: (7, 8), scale: 3.2)", "}"], token: "7", kind: "native" },
    { lines: ["group G=[]", "layout L {", "  place G(at: (7, 8))", "}", "svg V(layout: L, layers: [default], margin: 18)"], token: "18", kind: "native" }
  ];
  it.each(matrix)("classifies $token as $kind in $lines", ({ lines, token, offset = 0, kind, replacement }) => {
    const source = ["nui 1", ...lines].join("\n");
    const compiled = compile(source);
    expect(compiled.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
    const start = source.indexOf(token) + offset;
    const intent = queryDslSourceValueStepIntent({
      source: { normalizedSource: source, sourceRevision: 1 },
      semantic: { sourceRevision: 1, compiled }, selections: [{ start, end: start }], direction: 1
    });
    expect(intent.kind).toBe(kind);
    if (replacement) expect(intent).toMatchObject({ plan: { edit: { newText: replacement } } });
  });
});

describe("#1831 final literal Step regressions", () => {
  const intentAt = (source: string, token: string, direction: 1 | -1 = 1) => {
    const compiled = compile(source);
    expect(compiled.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
    const start = source.indexOf(token);
    expect(start).toBeGreaterThanOrEqual(0);
    return queryDslSourceValueStepIntent({
      source: { normalizedSource: source, sourceRevision: 1 },
      semantic: { sourceRevision: 1, compiled },
      selections: [{ start, end: start + token.length }],
      direction
    });
  };

  it.each([
    { statement: "const V: number = 10.0(max: 10)", token: "10.0", direction: 1 as const },
    { statement: "const V: number = +10(max: 10)", token: "+10", direction: 1 as const },
    { statement: "const V: number = 0.00(min: 0)", token: "0.00", direction: -1 as const },
    { statement: "style S {\n  width: 1.50px(max: 1.5),\n}", token: "1.50", direction: 1 as const }
  ])("leaves the authored spelling at an outward bound ($token)", ({ statement, token, direction }) => {
    expect(intentAt(`nui 1\n${statement}`, token, direction)).toEqual({ kind: "noop" });
  });

  it("edits the whole exponent or trailing-dot literal, but not the option or a partial selection", () => {
    const source = [
      "nui 1", "point P = coordinate(x: 0, y: 0)", "group G=[P]",
      "layout L(scale: 1e2(step: 5)) {", "  place G(at: (0, 0), scale: 2.(step: 0.1))", "}"
    ].join("\n");
    expect(intentAt(source, "1e2")).toMatchObject({
      kind: "edit", plan: { edit: { from: source.indexOf("1e2"), to: source.indexOf("1e2") + 3, expectedText: "1e2", newText: "105" } }
    });
    expect(intentAt(source, "2.")).toMatchObject({
      kind: "edit", plan: { edit: { from: source.indexOf("2."), to: source.indexOf("2.") + 2, expectedText: "2.", newText: "2.1" } }
    });
    expect(intentAt(source, "1e").kind).toBe("none");
    expect(intentAt(source, "0.1").kind).toBe("none");
  });

  it.each(["number[]", "number?[]", "number[]?"])("delegates a plain numeric array member of %s", (type) => {
    const source = `nui 1\nconst Values: ${type} = [4, 9]`;
    const from = source.indexOf("4");
    expect(intentAt(source, "4")).toMatchObject({ kind: "native", range: { from, to: from + 1 } });
    const annotated = source.replace("[4,", "[4(step: 0.1),");
    expect(intentAt(annotated, "4")).toMatchObject({ kind: "edit", plan: { edit: { expectedText: "4", newText: "4.1" } } });
    expect(intentAt(annotated, "0.1").kind).toBe("none");
  });
  it.each([
    ["module M(values: number[]) {", "}", "instance Item = M(values: [48, 9])"],
    ["record R(values: number[])", "const Item: R = R(values: [48, 9])"]
  ])("delegates only after resolving the numeric collection owner (%s)", (...lines) => {
    const source = ["nui 1", ...lines].join("\n");
    expect(intentAt(source, "48")).toMatchObject({ kind: "native" });
    expect(intentAt(source.replace("48", "48(step: 0.1)"), "48")).toMatchObject({
      kind: "edit", plan: { edit: { expectedText: "48", newText: "48.1" } }
    });
  });

  it("uses the evaluator's zero value without expanding an extreme exponent", () => {
    const source = [
      "nui 1", "point P = coordinate(x: 0, y: 0)", "group G=[P]",
      "layout L {", "  place G(at: (0, 0), angle: 0e999999999(step: 5))", "}"
    ].join("\n");
    expect(intentAt(source, "0e999999999")).toMatchObject({
      kind: "edit", plan: { edit: { expectedText: "0e999999999", newText: "5" } }
    });
  });

});

describe("#2095 retired Instance activity options", () => {
  const makeSource = (invocation: string) => [
    "nui 1", "style Ink {", "  width: 2px,", "}", "layer finished",
    "module Shape(y: number, enabled: boolean = true) {",
    "  line Mark = segment(start: (0, y), end: (20, y))", "}", invocation
  ].join("\n");
  it.each([
    ["enabled", "true", 1, "inside"], ["enabled", "false", -1, "after"],
    ["enabled", "true", -1, "exact"], ["enabled", "false", 1, "inside"],
    ["visible", "true", 1, "after"], ["visible", "false", -1, "inside"],
    ["visible", "true", -1, "inside"], ["visible", "false", 1, "exact"],
  ] as const)("refuses the retired %s %s literal (step %s, %s)", (option, literal, direction, mode) => {
    const invocation = option === "enabled"
      ? `instance One[Ink](enabled: ${literal}, visible: false) in finished = Shape(y: 30, enabled: false)`
      : `instance One[Ink](\n enabled: true,\n visible: ${literal}, // keep this\n) in finished = Shape(y: 30, enabled: false)`;
    const normalizedSource = makeSource(invocation);
    const compiled = compile(normalizedSource, 11);
    expect(compiled.diagnostics.map(d=>d.code)).toContain("retired-activity-moduleInstance-"+option);
    expect(compiled.document).toBeNull();
    const start = normalizedSource.indexOf(literal, normalizedSource.indexOf(option + ":", normalizedSource.indexOf("instance One")));
    const end = start + literal.length;
    const target = mode === "after" ? { start: end, end } : mode === "exact" ? { start, end } : { start: start + 1, end: start + 1 };
    const intent = queryDslSourceValueStepIntent({
      source: { normalizedSource, sourceRevision: 11 },
      semantic: { sourceRevision: 11, compiled },
      selections: [target], direction
    });
    expect(intent).toEqual({kind:"noop"});
  });

  it.each([
    ['instance One(enabled: "true") = Shape(y: 30)', '"true"'],
    ["instance One(enabled: @yes) = Shape(y: 30)", "@yes"],
    ["instance One(visible: 1 == 1) = Shape(y: 30)", "1 =="],
    ["instance One(visible: true, visible: false) = Shape(y: 30)", "true"],
    ["instance One(other: true) = Shape(y: 30)", "true"],
    ["instance One(enabled: true) = Missing()", "true"]
  ])("refuses invalid, referenced, quoted, or unresolved options (%s)", (invocation, token) => {
    const normalizedSource = makeSource(invocation);
    const start = normalizedSource.indexOf(token, normalizedSource.indexOf("instance One"));
    const out = queryDslSourceValueStepIntent({
      source: { normalizedSource, sourceRevision: 1 },
      semantic: { sourceRevision: 1, compiled: compile(normalizedSource) },
      selections: [{ start, end: start }], direction: 1
    });
    expect(["none", "noop"]).toContain(out.kind);
  });

  it("keeps partial, multi and stale selections distinct for ordinary same-name callee arguments", () => {
    const normalizedSource=makeSource("instance One[Ink] in finished = Shape(y: 30, enabled: false)");
    const from=normalizedSource.lastIndexOf("false");
    const compiled=compile(normalizedSource,4);
    expect(compiled.diagnostics).toEqual([]);
    const input={source:{normalizedSource,sourceRevision:4},semantic:{sourceRevision:4,compiled},direction:1 as const};
    expect(queryDslSourceValueStepIntent({...input,selections:[{start:from,end:from+2}]}).kind).not.toMatch(/edit|native/);
    expect(queryDslSourceValueStepIntent({...input,selections:[{start:from,end:from},{start:from,end:from}]})).toEqual({kind:"none"});
    expect(queryDslSourceValueStepIntent({...input,source:{...input.source,sourceRevision:5},selections:[{start:from,end:from}]})).toEqual({kind:"none"});
    expect(queryDslSourceValueStepIntent({...input,selections:[{start:from,end:from}]})).toMatchObject({kind:"edit",plan:{edit:{from,expectedText:"false",newText:"true"}}});

  });
});

it.each([
  "instance One(enabled: true, visible:) = M()",
  "instance One(\n  enabled: true,\n  visible:\n) = M()",
  "instance One(enabled:, visible: true) = M()",
])("#2095 refuses a valid gate in the same incomplete statement (%s)", invocation => {
  const normalizedSource = ["nui 1", "module M() {", "}", invocation].join("\n");
  const compiled = compile(normalizedSource, 8);
  const errors = compiled.diagnostics.filter(diagnostic => diagnostic.severity === "error");
  expect(errors).toEqual(expect.arrayContaining([
    expect.objectContaining({ code: "missing-attribute-value" })
  ]));
  const start = normalizedSource.indexOf("true") + 1;
  expect(queryDslSourceValueStepIntent({
    source: { normalizedSource, sourceRevision: 8 },
    semantic: { sourceRevision: 8, compiled },
    selections: [{ start, end: start }], direction: 1
  }).kind).not.toMatch(/edit|native/);
});

it("#2095 still steps a complete ordinary value beside an unrelated incomplete statement", () => {
  const normalizedSource = "nui 1\nmodule M() {\n}\ninstance Broken(visible:) = M()\nconst Good:boolean=true";
  const compiled = compile(normalizedSource, 8);
  expect(compiled.diagnostics).toEqual(expect.arrayContaining([
    expect.objectContaining({ code: "missing-attribute-value" })
  ]));
  const start = normalizedSource.indexOf("true");
  expect(queryDslSourceValueStepIntent({
    source: { normalizedSource, sourceRevision: 8 },
    semantic: { sourceRevision: 8, compiled },
    selections: [{ start, end: start + 4 }], direction: -1
  })).toMatchObject({ kind: "edit", plan: { edit: { from: start, to: start + 4, expectedText: "true", newText: "false" } } });
});

it("#2141 steps author-proven values at the exact terminal without consuming neighboring syntax", () => {
  const source = [
    "nui 1", "const B: boolean = true  // comment",
    "const Side: choice(left, right) = @left",
    "const N: number = -12",
    "const Protected: number = 12(step: 1)"
  ].join("\n");
  const compiled = compile(source);
  const intent = (position: number) => queryDslSourceValueStepIntent({
    source: { normalizedSource: source, sourceRevision: 1 },
    semantic: { sourceRevision: 1, compiled },
    selections: [{ start: position, end: position }], direction: 1
  });
  const terminal = (t: string) => source.indexOf(t) + t.length;
  expect(intent(terminal("true"))).toMatchObject({ kind: "edit", plan: { edit: { expectedText: "true", newText: "false" } } });
  expect(intent(terminal("@left"))).toMatchObject({ kind: "edit", plan: { edit: { expectedText: "@left", newText: "@right" } } });
  expect(intent(terminal("-12"))).toMatchObject({ kind: "native", range: { from: source.indexOf("-12"), to: terminal("-12") } });
  expect(intent(terminal("true") + 1).kind).not.toBe("edit");
  expect(intent(source.indexOf("(step")).kind).not.toBe("edit");
});


it("#2949 rejects a stale compiled Source even when the semantic wrapper claims the current revision and bytes",()=>{
  const normalizedSource="nui 1\npoint P = coordinate(x: 10, y: 20)";
  const old=compile(normalizedSource.replace("10","30"),11);
  const at=normalizedSource.indexOf("10");
  expect(queryDslSourceValueStep({source:{normalizedSource,sourceRevision:11},
    semantic:{compiled:old,sourceText:normalizedSource,sourceRevision:11},
    selections:[{start:at,end:at}],direction:1})).toBeNull();
  const mismatched=compile(normalizedSource,10);
  expect(queryDslSourceValueStep({source:{normalizedSource,sourceRevision:11},
    semantic:{compiled:mismatched,sourceText:normalizedSource,sourceRevision:11},
    selections:[{start:at,end:at}],direction:1})).toBeNull();
});

it("#2949 steps only the selected argument when both arguments have the same value",()=>{
  const normalizedSource="nui 1\npoint P = coordinate(x: 8, y: 8) // keep";
  const at=normalizedSource.lastIndexOf("8");
  const out=queryDslSourceValueStep({source:{normalizedSource,sourceRevision:5},semantic:{compiled:compile(normalizedSource,5),sourceRevision:5},
    selections:[{start:at,end:at}],direction:1});
  expect(out?.edit).toEqual({from:at,to:at+1,expectedText:"8",newText:"9"});
});
