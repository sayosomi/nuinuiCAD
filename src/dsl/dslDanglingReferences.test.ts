import { describe, expect, it } from "vitest";
import { evaluateElements } from "../geometry/evaluate";
import { runtimeGeometryDiagnostics } from "../geometry/runtimeGeometryDiagnostics";
import { compileFreshCanonicalText } from "@nuinuicad/nui-language/document";
import type { CadElement } from "../types/geometry";
import { buildSourceLexicalNamespaceIndex, compileDslDocument, parseDsl, serializeDocumentToDsl } from "@nuinuicad/nui-language";
import { createNameIndex, resolveId } from "@nuinuicad/nui-language";

const compileRecoverable = (source: string) => {
  const compiled = compileDslDocument(source, { stagedRootScalarReferenceRoles: true });
  expect(compiled.diagnostics.filter((item) => item.severity === "error")).toEqual([]);
  expect(compiled.document).not.toBeNull();
  expect(compiled.statementMap).not.toBeNull();
  return compiled;
};

const warningMessages = (source: string) =>
  compileRecoverable(source).diagnostics
    .filter((item) => item.severity === "warning")
    .map((item) => item.message);

const resolveLexicalReference = (source: string, token: string) => {
  const parsed = parseDsl(source);
  const stableIds = new Map(parsed.statements.map((_, index) => [index, `stable-${index}`] as const));
  const sourceNamespace = buildSourceLexicalNamespaceIndex(parsed.statements, stableIds);
  const statementIndex = parsed.statements.findIndex((statement) => statement.kind === "element" && statement.name === "Use");
  if (statementIndex < 0) throw new Error("missing Use source statement");
  const currentElement: CadElement = {
    id: "runtime-use",
    name: "Use",
    type: "offsetPoint",
    activity: "visible",
    fromPoint: { mode: "coordinate", x: 0, y: 0 },
    dx: 1,
    dy: 0
  };
  const index = createNameIndex([currentElement], {
    sourceNamespace,
    elementIdByStatementIndex: new Map([[statementIndex, currentElement.id]])
  });
  const diagnostics: Parameters<typeof resolveId>[3] = [];
  const result = resolveId(token, index, 7, diagnostics, currentElement, { start: 0, end: token.length });
  return { result, diagnostics };
};

const sourceWithAllDanglingKinds = [
  "nui 1",
  "point A = coordinate(x: 0, y: 0)",
  "point AnchorUser = offset(from: MissingPoint, dx: 1, dy: 2)",
  'point DotAnchorUser = offset(from: Missing_Point, dx: 1, dy: 2)',
  'line DerivedAnchorUser = segment(start: Outer_Group::Missing_Shape_1#start, end: A)',
  'point NormalRefUser = intersection(line1: MissingLine, line2: Missing_Line_2, index: 0, extensions: false)',
  'line ListRefUser = mirrorCopy(axis1: A, axis2: A, baseLines: [MissingLine, Missing_Line_2, Outer_Group::Missing_Line])',
  'point ParentUser = coordinate(x: 1, y: 1, parent: Outer_Group::Missing_Parent_1)',
].join("\n");

describe("dangling reference diagnostics and retention", () => {
  it("keeps every supported dangling reference kind in a compilable document", () => {
    const compiled = compileRecoverable(sourceWithAllDanglingKinds);
    const document = compiled.document!;
    const byName = new Map(document.elements.map((element) => [element.name, element]));
    expect(compiled.diagnostics.every((item) => item.severity === "warning")).toBe(true);
    expect(compiled.diagnostics.every((item) => item.line > 0 && item.message.length > 0)).toBe(true);
    expect((byName.get("AnchorUser") as Extract<CadElement, { type: "offsetPoint" }>).fromPoint)
      .toEqual({ mode: "reference", pointId: "MissingPoint" });
    expect((byName.get("DotAnchorUser") as Extract<CadElement, { type: "offsetPoint" }>).fromPoint)
      .toEqual({ mode: "reference", pointId: 'Missing_Point' });
    expect((byName.get("DerivedAnchorUser") as Extract<CadElement, { type: "line" }>).startPoint)
      .toEqual({ mode: "derived", elementId: 'Outer_Group::Missing_Shape_1', pointKey: "start" });
    expect((byName.get("NormalRefUser") as Extract<CadElement, { type: "intersectionPoint" }>).line1Id)
      .toBe("MissingLine");
    expect((byName.get("ListRefUser") as Extract<CadElement, { type: "symmetricCopyLine" }>).baseLineIds)
      .toEqual(["MissingLine", 'Missing_Line_2', 'Outer_Group::Missing_Line']);
    expect(byName.get("ParentUser")?.parentGroupId).toBe('Outer_Group::Missing_Parent_1');
  });

  it("does not use dangling recovery to admit an unknown authored point selector", () => {
    const source = sourceWithAllDanglingKinds.replace("Missing_Shape_1#start", "Missing_Shape_1#pivot");
    const invalid = compileDslDocument(source, { stagedRootScalarReferenceRoles: true });
    expect(invalid.document).toBeNull();
    expect(invalid.diagnostics).toContainEqual(expect.objectContaining({
      severity: "error", code: "invalid-source-reference", exactSpanOnly: true
    }));
  });

  it("preserves all dangling semantics across compile -> serialize -> recompile", () => {
    const first = compileRecoverable(sourceWithAllDanglingKinds);
    const serialized = serializeDocumentToDsl(first.document!, 1, { stagedAuthoredEndpoints: true });
    const second = compileRecoverable(serialized);

    expect(serialized).toContain('Outer_Group::Missing_Shape_1#start');
    expect(serialized).toContain('from: Missing_Point');
    expect(serialized).toContain('baseLines: [MissingLine, Missing_Line_2, Outer_Group::Missing_Line]');
    expect(serialized).not.toContain('"Outer_Group::Missing');
    expect(serializeDocumentToDsl(second.document!, 1, { stagedAuthoredEndpoints: true })).toBe(serialized);
  });

  it("reports ambiguous resolveId references as recoverable warnings", () => {
    const duplicate = (id: string): CadElement => ({
      id,
      name: "Same",
      type: "freePoint",
      activity: "visible",
      x: 0,
      y: 0
    });
    const diagnostics: Parameters<typeof resolveId>[3] = [];
    expect(resolveId("Same", createNameIndex([duplicate("a"), duplicate("b")]), 7, diagnostics))
      .toBe("Same");
    expect(diagnostics).toEqual([
      expect.objectContaining({
        severity: "warning",
        line: 7,
        code: "source-reference-ambiguous",
        presentation: { key: "diagnostic.source-reference-ambiguous", parameters: { reference: "Same" } },
        message: "参照名が曖昧です: Same"
      })
    ]);
  });

  it.each([
    {
      kind: "ambiguous",
      source: [
        "nui 1",
        "namespace A {",
        "}",
        "namespace A {",
        "}",
        "point Use = coordinate(x: 0, y: 0)"
      ].join("\n"),
      token: "A",
      code: "source-reference-ambiguous",
      message: "参照名が曖昧です: A",
      parameters: { reference: "A" }
    },
    {
      kind: "invalid traversal",
      source: [
        "nui 1",
        "const Scalar: number = 1",
        "point Use = coordinate(x: 0, y: 0)"
      ].join("\n"),
      token: "Scalar::member",
      code: "source-reference-invalid-traversal",
      message: "参照先「Scalar」はnamespace/containerではありません: Scalar::member",
      parameters: { reference: "Scalar::member", declaration: "Scalar" }
    },
    {
      kind: "undefined",
      source: [
        "nui 1",
        "point Use = coordinate(x: 0, y: 0)"
      ].join("\n"),
      token: "Missing::Child",
      code: "source-reference-undefined",
      message: "参照先が見つかりません: Missing::Child",
      parameters: { reference: "Missing::Child" }
    }
  ] as const)("maps source lexical $kind outcomes onto structured warnings", ({ source, token, code, message, parameters }) => {
    const { result, diagnostics } = resolveLexicalReference(source, token);

    expect(result).toBe(token);
    expect(diagnostics).toEqual([
      expect.objectContaining({
        severity: "warning",
        line: 7,
        code,
        presentation: { key: `diagnostic.${code}`, parameters },
        message
      })
    ]);
  });

  it("keeps the geometry-only undefined warning when source lexical resolution is unavailable", () => {
    const diagnostics: Parameters<typeof resolveId>[3] = [];

    expect(resolveId("Missing", createNameIndex([]), 4, diagnostics)).toBe("Missing");
    expect(diagnostics).toEqual([
      expect.objectContaining({
        severity: "warning",
        code: "undefined-geometry-reference",
        presentation: { key: "diagnostic.undefined-geometry-reference", parameters: { reference: "Missing" } },
        message: "参照先が見つかりません: Missing"
      })
    ]);
  });

  it("classifies canonical dotted geometry properties in ID-only roles", () => {
    const line: CadElement = {
      id: "line-a",
      name: "A",
      type: "line",
      activity: "visible",
      startPoint: { mode: "coordinate", x: 0, y: 0 },
      endPoint: { mode: "coordinate", x: 10, y: 0 }
    };
    const diagnostics: Parameters<typeof resolveId>[3] = [];
    expect(resolveId("A.startPoint.x", createNameIndex([line]), 3, diagnostics)).toBe("A.startPoint.x");
    expect(diagnostics).toEqual([
      expect.objectContaining({
        code: "invalid-source-reference",
        message: expect.stringContaining("property")
      })
    ]);
  });
});

describe("dangling automatic recovery and evaluation", () => {
  const dangling = [
    "nui 1",
    "point UsesMissing = offset(from: Missing, dx: 1, dy: 0)",
    "point Downstream = offset(from: UsesMissing, dx: 1, dy: 0)"
  ].join("\n");

  it("recovers after adding the target and clears direct and downstream dependency errors", () => {
    const before = compileRecoverable(dangling);
    const beforeEvaluation = evaluateElements(before.document!.elements);
    const usesMissingId = before.document!.elements.find((element) => element.name === "UsesMissing")!.id;
    expect(beforeEvaluation.errors).toEqual(expect.arrayContaining([
      expect.objectContaining({ missingDependencyId: "Missing" }),
      expect.objectContaining({ missingDependencyId: usesMissingId })
    ]));

    const repaired = dangling.replace("nui 1", "nui 1\npoint Missing = coordinate(x: 0, y: 0)");
    const after = compileRecoverable(repaired);
    const targetId = after.document!.elements.find((element) => element.name === "Missing")!.id;
    const usesMissing = after.document!.elements.find((element) => element.name === "UsesMissing") as Extract<CadElement, { type: "offsetPoint" }>;
    expect(usesMissing.fromPoint).toEqual({ mode: "reference", pointId: targetId });
    expect(after.diagnostics.filter((item) => item.message.includes("参照先"))).toEqual([]);
    expect(evaluateElements(after.document!.elements).errors).toEqual([]);
  });

  it("recovers after renaming an existing target", () => {
    const before = compileRecoverable(`nui 1\npoint Old = coordinate(x: 0, y: 0)\npoint User = offset(from: Missing, dx: 1, dy: 0)`);
    expect(warningMessages(`nui 1\npoint Old = coordinate(x: 0, y: 0)\npoint User = offset(from: Missing, dx: 1, dy: 0)`))
      .toEqual(expect.arrayContaining([expect.stringContaining("Missing")]));
    expect(evaluateElements(before.document!.elements).errors).not.toEqual([]);

    const after = compileRecoverable(`nui 1\npoint Missing = coordinate(x: 0, y: 0)\npoint User = offset(from: Missing, dx: 1, dy: 0)`);
    expect(after.diagnostics).toEqual([]);
    expect(evaluateElements(after.document!.elements).errors).toEqual([]);
  });

  it("preserves the physical token of a qualified missing reference in current source", () => {
    const normalized = [
      "nui 1", "namespace 形 {", "  point Good = coordinate(x: 0, y: 0)", "}",
      "point User = offset(", "  from: 形::Missing,", "  dx: 1,", "  dy: 0,", ")"
    ].join("\n");
    const compiled = compileFreshCanonicalText(normalized.replaceAll("\n", "\r\n")).currentCompiled;
    const from = normalized.indexOf("形::Missing");
    expect(compiled.diagnostics).toContainEqual(expect.objectContaining({
      code: "source-reference-undefined", severity: "warning", exactSpanOnly: true,
      physicalSpan: { sourceRevision: compiled.spans.sourceMap.sourceRevision, segments: [{ from, to: from + "形::Missing".length }] }
    }));
    const evaluation = evaluateElements(compiled.document!.elements);
    expect(evaluation.errors).toHaveLength(1);
    expect(runtimeGeometryDiagnostics({ compiledDocument: compiled, errors: evaluation.errors })).toContainEqual(expect.objectContaining({
      severity: "error", origin: "runtime", exactSpanOnly: true,
      physicalSpan: { sourceRevision: compiled.spans.sourceMap.sourceRevision, segments: [{ from, to: from + "形::Missing".length }] }
    }));
  });

  it("resolves a qualified target with a nested path after it is added", () => {
    const before = compileRecoverable(
      'nui 1\npoint User = offset(from: Outer_Group::Target_Point, dx: 1, dy: 0)'
    );
    expect(before.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({ severity: "warning", message: expect.stringContaining('Outer_Group::Target_Point') })
    ]));

    const after = compileRecoverable([
      "nui 1",
      'namespace Outer_Group {',
      '  point Target_Point = coordinate(x: 0, y: 0)',
      "}",
      'point User = offset(from: Outer_Group::Target_Point, dx: 1, dy: 0)'
    ].join("\n"));
    const target = after.document!.elements.find((element) => element.name === "Target_Point")!;
    const user = after.document!.elements.find((element) => element.name === "User") as Extract<CadElement, { type: "offsetPoint" }>;
    expect(user.fromPoint).toEqual({ mode: "reference", pointId: target.id });
    expect(after.diagnostics.filter((item) => item.message.includes("参照先"))).toEqual([]);
    expect(evaluateElements(after.document!.elements).errors).toEqual([]);
  });
});

describe("fatal diagnostic boundary", () => {
  it.each([
    ["mode", "nui 1\nvar V = 0 mode=invalid"],
    ["boolean", "nui 1\npoint A = (0, 0) visible=invalid"],
  ])("keeps invalid non-reference %s values fatal", (_name, source) => {
    const compiled = compileDslDocument(source);
    expect(compiled.document).toBeNull();
    expect(compiled.diagnostics.some((item) => item.severity === "error")).toBe(true);
  });
});
