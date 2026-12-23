import { describe, expect, it } from "vitest";
import { compileDslDocument, type CompiledDslDocument } from "@nuinuicad/nui-language";
import { parseDslSnapshot } from "@nuinuicad/nui-language";
import { projectDslRevealRuntimeTarget, queryDslCanvasRevealSourceTarget } from "@nuinuicad/nui-language";

const compileWithIds = (source: string, sourceRevision = 11): CompiledDslDocument => {
  const parsed = parseDslSnapshot({ normalizedSource: source, sourceRevision }, true);
  return compileDslDocument(source, {
    preparsed: parsed,
    stagedRootScalarReferenceRoles: true,
    assignedStatementIds: new Map(parsed.statements.map((_, index) => [index, `reveal-test:${index}`]))
  });
};

const queryAt = (source: string, token: string, offset = 1, sourceRevision = 11) => {
  const compiled = compileWithIds(source, sourceRevision);
  return queryDslCanvasRevealSourceTarget({
    source: { normalizedSource: source, sourceRevision },
    compiled,
    position: source.lastIndexOf(token) + offset
  });
};

describe("queryDslCanvasRevealSourceTarget", () => {
  it("prefers an ordinary geometry reference over its statement owner", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = offset(from: A, dx: 1, dy: 0)"
    ].join("\n");
    const result = queryAt(source, "A");

    expect(result.status).toBe("resolved");
    if (result.status !== "resolved") return;
    expect(result.target.kind).toBe("semantic");
    if (result.target.kind !== "semantic") return;
    expect(result.target.semantic.kind).toBe("geometry-reference");
    expect(result.target.semantic.referenceText).toBe("A");
    expect(result.target.ownerSourceStatementIndex).not.toBeNull();
  });

  it("keeps a geometry reference semantic at the pre-comma terminal", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = offset(from: A, dx: 1, dy: 0)"
    ].join("\n");
    const compiled = compileWithIds(source);
    const snapshot = { normalizedSource: source, sourceRevision: 11 };
    const token = "A";
    const tokenStart = source.lastIndexOf(token);
    const queryAtPosition = (position: number) => queryDslCanvasRevealSourceTarget({
      source: snapshot,
      compiled,
      position
    });

    for (const position of [tokenStart + token.length - 1, tokenStart + token.length]) {
      const result = queryAtPosition(position);
      expect(result.status).toBe("resolved");
      if (result.status !== "resolved") throw new Error("Expected a resolved geometry reference target");
      expect(result.target.kind).toBe("semantic");
      if (result.target.kind !== "semantic") throw new Error("Expected a semantic geometry reference target");
      expect(result.target.semantic).toMatchObject({ kind: "geometry-reference", referenceText: token });
    }

    expect(queryAtPosition(tokenStart + token.length + 1)).toEqual({
      status: "resolved",
      target: { kind: "statement-owner", sourceStatementIndex: 2 }
    });
  });

  it("does not treat a typed scalar reference as a geometry semantic target", () => {
    const source = [
      "nui 1",
      "const dx: number = 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = offset(from: A, dx: dx, dy: 0)"
    ].join("\n");
    const result = queryAt(source, "dx");

    expect(result.status).toBe("resolved");
    if (result.status !== "resolved") return;
    expect(result.target).toEqual({ kind: "statement-owner", sourceStatementIndex: 3 });
  });

  it("keeps a module geometry parameter semantic identity for later materialization", () => {
    const source = [
      "nui 1",
      "module Shift(input: point) {",
      "  point Out = offset(from: input, dx: 1, dy: 0)",
      "}",
      "point P1 = coordinate(x: 0, y: 0)",
      "point P2 = coordinate(x: 10, y: 0)",
      "instance S1 = Shift(input: P1)",
      "instance S2 = Shift(input: P2)"
    ].join("\n");
    const result = queryAt(source, "from: input", "from: ".length);

    expect(result.status).toBe("resolved");
    if (result.status !== "resolved" || result.target.kind !== "semantic") return;
    expect(result.target.semantic.kind).toBe("geometry-reference");
    if (result.target.semantic.kind !== "geometry-reference") return;
    expect(result.target.semantic.reference.target?.kind).toBe("parameter");
    expect(result.target.ownerSourceStatementIndex).toBe(2);
  });

  it("uses the whole qualified module export reference as the semantic hit area", () => {
    const source = [
      "nui 1",
      "module Producer() {",
      "  point Public = coordinate(x: 0, y: 0)",
      "  export { Public: Public }",
      "}",
      "instance Source = Producer()",
      "point Use = offset(from: Source.Public, dx: 1, dy: 0)"
    ].join("\n");
    const compiled = compileWithIds(source);
    const tokenStart = source.indexOf("Source.Public");
    for (const offset of [0, 3, "Source.".length, "Source.Public".length - 1]) {
      const result = queryDslCanvasRevealSourceTarget({
        source: { normalizedSource: source, sourceRevision: 11 },
        compiled,
        position: tokenStart + offset
      });
      expect(result.status).toBe("resolved");
      if (result.status !== "resolved" || result.target.kind !== "semantic") continue;
      expect(result.target.semantic.referenceText).toBe("Source.Public");
    }
  });

  it("recognizes geometry properties and keeps the base geometry target", () => {
    const source = [
      "nui 1",
      "line L = segment(start: (0, 0), end: (10, 0))",
      "const width: number = L#length"
    ].join("\n");
    const result = queryAt(source, "L#length", 3);

    expect(result.status).toBe("resolved");
    if (result.status !== "resolved" || result.target.kind !== "semantic") return;
    expect(result.target.semantic.kind).toBe("geometry-property");
    if (result.target.semantic.kind !== "geometry-property") return;
    expect(result.target.semantic.referenceText).toBe("L#length");
    expect(result.target.semantic.reference.target?.kind).toBe("sourceGeometryProperty");
  });

  it("recognizes a geometry property in a root numeric element parameter across the full authored span", () => {
    const source = [
      "nui 1",
      "const distance: number = 5",
      "line Guide = segment(start: (0, 0), end: (10, 0))",
      "point P = coordinate(x: Guide#length, y: distance)"
    ].join("\n");
    const token = "Guide#length";
    const tokenStart = source.lastIndexOf(token);

    for (let offset = 0; offset < token.length; offset += 1) {
      const result = queryDslCanvasRevealSourceTarget({
        source: { normalizedSource: source, sourceRevision: 11 },
        compiled: compileWithIds(source),
        position: tokenStart + offset
      });

      expect(result.status).toBe("resolved");
      if (result.status !== "resolved" || result.target.kind !== "semantic") continue;
      expect(result.target.semantic.kind).toBe("geometry-property");
      if (result.target.semantic.kind !== "geometry-property") continue;
      expect(result.target.semantic.referenceText).toBe(token);
      expect(result.target.semantic.reference).toMatchObject({
        geometryName: "Guide",
        property: "length",
        target: {
          kind: "sourceGeometryProperty",
          statementIndex: 2,
          category: "line",
          property: "length"
        }
      });
    }
  });

  it("keeps a geometry property semantic at a pre-comma endpoint and falls back after the comma", () => {
    const source = [
      "nui 1",
      "const distance: number = 5",
      "line Guide = segment(start: (0, 0), end: (10, 0))",
      "point P = coordinate(x: Guide#length, y: distance)"
    ].join("\n");
    const compiled = compileWithIds(source);
    const snapshot = { normalizedSource: source, sourceRevision: 11 };
    const token = "Guide#length";
    const tokenStart = source.lastIndexOf(token);
    const queryAtPosition = (position: number) => queryDslCanvasRevealSourceTarget({
      source: snapshot,
      compiled,
      position
    });

    for (const position of [tokenStart + token.length - 1, tokenStart + token.length]) {
      const result = queryAtPosition(position);
      expect(result.status).toBe("resolved");
      if (result.status !== "resolved") throw new Error("Expected a resolved geometry property target");
      expect(result.target.kind).toBe("semantic");
      if (result.target.kind !== "semantic") throw new Error("Expected a semantic geometry property target");
      expect(result.target.semantic).toMatchObject({ kind: "geometry-property", referenceText: token });
    }

    expect(queryAtPosition(tokenStart + token.length + 1)).toEqual({
      status: "resolved",
      target: { kind: "statement-owner", sourceStatementIndex: 3 }
    });
  });

  it("keeps reference semantics at the exact terminal before a close paren", () => {
    const source = [
      "nui 1",
      "module Shift(input: point) {",
      "  point Out = offset(from: input, dx: 1, dy: 0)",
      "}",
      "point P1 = coordinate(x: 0, y: 0)",
      "instance S1 = Shift(input: P1)"
    ].join("\n");
    const compiled = compileWithIds(source);
    const snapshot = { normalizedSource: source, sourceRevision: 11 };
    const token = "P1";
    const tokenStart = source.lastIndexOf(token);

    const result = queryDslCanvasRevealSourceTarget({
      source: snapshot,
      compiled,
      position: tokenStart + token.length
    });

    expect(result).toMatchObject({ status: "resolved", target: { kind: "semantic",
      semantic: { kind: "geometry-reference", referenceText: "P1" }, ownerSourceStatementIndex: 5 } });
  });

  it("keeps a normal scalar reference in a root numeric element parameter on statement-owner fallback", () => {
    const source = [
      "nui 1",
      "const distance: number = 5",
      "line Guide = segment(start: (0, 0), end: (10, 0))",
      "point P = coordinate(x: Guide#length, y: distance)"
    ].join("\n");
    const result = queryAt(source, "distance");

    expect(result).toEqual({ status: "resolved", target: { kind: "statement-owner", sourceStatementIndex: 3 } });
  });

  it("keeps a scalar reference and its comma endpoint on statement-owner fallback", () => {
    const source = [
      "nui 1",
      "const dx: number = 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = offset(from: A, dx: dx, dy: 0)"
    ].join("\n");
    const compiled = compileWithIds(source);
    const snapshot = { normalizedSource: source, sourceRevision: 11 };
    const token = "dx";
    const tokenStart = source.lastIndexOf(token);

    for (const position of [tokenStart + 1, tokenStart + token.length]) {
      expect(queryDslCanvasRevealSourceTarget({ source: snapshot, compiled, position })).toEqual({
        status: "resolved",
        target: { kind: "statement-owner", sourceStatementIndex: 3 }
      });
    }
  });

  it("owns same-line whitespace and EOL without inheriting across a newline", () => {
    const source = [
      "nui 1",
      "point Spaces = coordinate(x: 10, y: 20)   ",
      "point Tabs = coordinate(x: 30, y: 40)\t\t",
      "",
      "point Next = coordinate(x: 50, y: 60)   "
    ].join("\n");
    const compiled = compileWithIds(source);
    const snapshot = { normalizedSource: source, sourceRevision: 11 };
    const spacesLineStart = source.indexOf("point Spaces");
    const tabsLineStart = source.indexOf("point Tabs");
    const blankLineStart = source.indexOf("\n\n") + 1;
    const nextLineStart = source.indexOf("point Next");
    const spacesEol = source.indexOf("\n", spacesLineStart);
    const tabsEol = source.indexOf("\n", tabsLineStart);

    for (const position of [spacesEol - 1, spacesEol]) {
      expect(queryDslCanvasRevealSourceTarget({ source: snapshot, compiled, position })).toEqual({
        status: "resolved",
        target: { kind: "statement-owner", sourceStatementIndex: 1 }
      });
    }
    for (const position of [tabsEol - 1, tabsEol]) {
      expect(queryDslCanvasRevealSourceTarget({ source: snapshot, compiled, position })).toEqual({
        status: "resolved",
        target: { kind: "statement-owner", sourceStatementIndex: 2 }
      });
    }

    expect(queryDslCanvasRevealSourceTarget({ source: snapshot, compiled, position: tabsLineStart })).toEqual({
      status: "resolved",
      target: { kind: "statement-owner", sourceStatementIndex: 2 }
    });
    expect(queryDslCanvasRevealSourceTarget({ source: snapshot, compiled, position: blankLineStart })).toEqual({
      status: "failed",
      reason: "no-target"
    });
    expect(queryDslCanvasRevealSourceTarget({ source: snapshot, compiled, position: nextLineStart })).toEqual({
      status: "resolved",
      target: { kind: "statement-owner", sourceStatementIndex: 3 }
    });
  });

  it("recognizes a choice-valued geometry property in a compiled property binding", () => {
    const source = [
      "nui 1",
      "const marker: number = 1",
      "arc Guide = arc(center: (0, 0), radius: 10, start: 0, end: 90, direction: @clockwise)",
      "arc Result = arc(center: (0, 0), radius: 10, start: 0, end: 90, direction: Guide.direction)"
    ].join("\n");
    const token = "Guide.direction";
    const tokenStart = source.lastIndexOf(token);
    const compiled = compileWithIds(source);

    expect(compiled.propertyBindings).toBeDefined();
    for (let offset = 0; offset < token.length; offset += 1) {
      const result = queryDslCanvasRevealSourceTarget({
        source: { normalizedSource: source, sourceRevision: 11 },
        compiled,
        position: tokenStart + offset
      });

      expect(result.status).toBe("resolved");
      if (result.status !== "resolved" || result.target.kind !== "semantic") continue;
      expect(result.target.semantic.kind).toBe("geometry-property");
      if (result.target.semantic.kind !== "geometry-property") continue;
      expect(result.target.semantic.referenceText).toBe(token);
      expect(result.target.semantic.reference).toMatchObject({
        geometryName: "Guide",
        property: "direction",
        type: { kind: "choice", options: ["counterclockwise", "clockwise"] },
        target: { kind: "sourceGeometryProperty", statementIndex: 2, category: "arc", property: "direction" }
      });
    }
  });

  it("keeps multiline in-progress punctuation, indentation, and comments inside the owner envelope", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = offset(",
      "  // choose source",
      "  from: A,",
      "  dx: 1,",
      "  dy: 0",
      ")   "
    ].join("\n");
    const compiled = compileWithIds(source);
    const snapshot = { normalizedSource: source, sourceRevision: 11 };
    for (const position of [
      source.indexOf("// choose source") + 3,
      source.indexOf("  dx: 1") + 1,
      source.indexOf("dx: 1") + "dx: 1".length
    ]) {
      const result = queryDslCanvasRevealSourceTarget({ source: snapshot, compiled, position });
      expect(result).toEqual({ status: "resolved", target: { kind: "statement-owner", sourceStatementIndex: 2 } });
    }

    const trailingWhitespace = source.lastIndexOf("   ") + 1;
    expect(queryDslCanvasRevealSourceTarget({ source: snapshot, compiled, position: trailingWhitespace }))
      .toEqual({ status: "resolved", target: { kind: "statement-owner", sourceStatementIndex: 2 } });
    expect(queryDslCanvasRevealSourceTarget({ source: snapshot, compiled, position: source.length }))
      .toEqual({ status: "resolved", target: { kind: "statement-owner", sourceStatementIndex: 2 } });
  });

  it("fails closed for a stale revision or same-revision source mismatch", () => {
    const source = "nui 1\npoint A = coordinate(x: 0, y: 0)";
    const compiled = compileWithIds(source, 4);

    expect(queryDslCanvasRevealSourceTarget({
      source: { normalizedSource: source, sourceRevision: 5 },
      compiled,
      position: source.indexOf("point A")
    })).toEqual({ status: "failed", reason: "source-mismatch" });

    const changed = source.replace("A", "B");
    expect(queryDslCanvasRevealSourceTarget({
      source: { normalizedSource: changed, sourceRevision: 4 },
      compiled,
      position: changed.indexOf("point B")
    })).toEqual({ status: "failed", reason: "source-mismatch" });
  });
});

it("projects exact named geometry operands and both drawable export sides within authored groups", () => {
  const source = [
    "nui 1",
    "namespace Root {",
    "  line RootHorizontal = segment(start: (0, 0), end: (60, 0))",
    "  line RootVertical = segment(start: (30, -10), end: (30, 10))",
    "  point RootCross = intersection(line1: RootHorizontal, line2: RootVertical)",
    "}",
    "module Panel() {",
    "  namespace Outline {",
    "    line Horizontal = segment(start: (0, 0), end: (60, 0))",
    "    line Vertical = segment(start: (30, -10), end: (30, 10))",
    "    point Cross = intersection(line1: Horizontal, line2: Vertical)",
    "  }",
    "  const Width: number = 60",
    "  export { Top: Outline::Horizontal, Size: Width }",
    "}",
    "example {",
    "  instance A = Panel()",
    "}",
  ].join("\n");
  const compiled = compileWithIds(source);
  const elements = compiled.document?.elements ?? [];
  const revealAt = (fragment: string, offset: number, doc = compiled, text = source) => {
    const result = queryDslCanvasRevealSourceTarget({
      compiled: doc, source: { normalizedSource: text, sourceRevision: 11 },
      position: text.lastIndexOf(fragment) + offset
    });
    return result.status === "resolved" ? projectDslRevealRuntimeTarget({
      target: result.target, compiled: doc, moduleGeometryRuntime: doc.moduleGeometryRuntime,
      elements: doc.document?.elements ?? []
    }) : null;
  };
  for (const [fragment, valueOffset, targetName] of [
    ["line1: RootHorizontal", 8, "RootHorizontal"],
    ["line2: RootVertical", 8, "RootVertical"],
    ["line1: Horizontal", 8, "Horizontal"],
    ["line2: Vertical", 8, "Vertical"],
    ["Top: Outline::Horizontal", 8, "Horizontal"],
  ] as const) {
    const label = revealAt(fragment, 1);
    const value = revealAt(fragment, valueOffset);
    expect(label?.ownerCandidates, fragment).toEqual([]);
    expect(label?.candidates).toEqual(value?.candidates);
    expect(label?.candidates.map(id => elements.find(element => element.id === id)?.name)).toEqual([targetName]);
  }
  expect(revealAt("Size: Width", 1)).toBeNull();
  expect(queryAt(source, "point Cross", 7)).toMatchObject({ status: "resolved", target: { kind: "statement-owner" } });
  const ambiguous = source.replace("instance A = Panel()", "instance A = Panel()\n  instance B = Panel()");
  const duplicate = compileWithIds(ambiguous);
  for (const label of ["Top: Outline::Horizontal", "line1: Horizontal"]) {
    expect(revealAt(label, 1, duplicate, ambiguous)).toEqual({ candidates: [null], ownerCandidates: [] });
  }
});

it("uses the resolved named Module binding, without promoting scalar and shorthand arguments to exact labels", () => {
  const source = [
    "nui 1",
    "module Use(Guide: line, Width: number) {",
    "  point P = onLine(from: Guide#start, distance: Width)",
    "}",
    "line Horizontal = segment(start: (0, 0), end: (60, 0))",
    "instance A = Use(Guide: Horizontal, Width: 20)",
    "line Guide = segment(start: (0, 10), end: (60, 10))",
    "instance B = Use(Guide, Width: 21)",
  ].join("\n");
  const label = queryAt(source, "Guide: Horizontal");
  const value = queryAt(source, "Guide: Horizontal", 8);
  expect(label).toMatchObject({ status: "resolved", target: { kind: "semantic", semantic: {
    kind: "geometry-reference", exactOccurrence: "argument-label", reference: { target: { kind: "sourceGeometry" } }
  } } });
  if (label.status !== "resolved" || label.target.kind !== "semantic" ||
      value.status !== "resolved" || value.target.kind !== "semantic") throw Error("Expected both typed hits");
  expect(label.target.semantic.reference.target).toEqual(value.target.semantic.reference.target);
  expect(queryAt(source, "Width: 20")).toMatchObject({ status: "resolved", target: { kind: "statement-owner" } });
  const shorthand = queryAt(source, "Guide, Width");
  expect(shorthand).toMatchObject({ status: "resolved", target: { kind: "semantic", semantic: { kind: "geometry-reference" } } });
  if (shorthand.status === "resolved" && shorthand.target.kind === "semantic") {
    expect(shorthand.target.semantic).not.toHaveProperty("exactOccurrence");
  }
});
