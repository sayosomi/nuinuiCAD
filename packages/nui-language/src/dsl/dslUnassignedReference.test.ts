import { describe, expect, it } from "vitest";
import { parseDsl } from "./dslParser";
import { UNASSIGNED_GEOMETRY_REFERENCE_TOKEN } from "./dslUnassignedReference";

const marked = (text: string) => parseDsl(text).statements.flatMap(statement =>
  statement.attrs.flatMap(attr => attr.unassignedReference ? [{
    name: statement.name, key: attr.key, text: attr.value,
    physical: attr.physicalSpan?.segments.map(span => text.slice(span.from, span.to)),
    ...attr.unassignedReference
  }] : []));
const fixture = "nui 1\n";
const token = UNASSIGNED_GEOMETRY_REFERENCE_TOKEN;

describe("#2561 authored single geometry slots", () => {
  it("retains exact Source in ordinary root and Group marker slots and derives the type", () => {
    const text = fixture + [
      "line S = segment(start: <?>, end: <?>)",
      "group G {",
      "  line L = from(source: <?>)",
      "  path M = from(source: <?>)",
      "  point E = onLine(from: <?>, distance: 2)",
      "  point Later = coordinate(x: 4, y: 5)",
      "}"
    ].join("\n");
    expect(marked(text)).toEqual([
      ["S", "start", "point", "geometry"], ["S", "end", "point", "geometry"],
      ["L", "source", "line", "geometry"], ["M", "source", "path", "geometry"],
      ["E", "from", "point", "endpoint"]
    ].map(([name, key, geometryInterface, role]) => ({
      name, key, geometryInterface, role, kind: "unassignedReference", text: token, physical: [token]
    })));
  });

  it.each([
    "point P = coordinate(x: <?>, y: 3)",
    'text T = text(at: (0, 0), text: "<?>")',
    "line S = segment(start: <?>foo, end: (0, 0))",
    "line S = segment(start: (0, 0), end: (<?>, 2))",
    "path P = polyline(points: [<?>])",
    "path P = polyline(points: <?>)",
    "// <?>",
    "module Sample() {\n  line L = from(source: <?>)\n}",
    "example {\n  line L = from(source: <?>)\n}"
  ])("does not classify lexically or semantically unrelated source: %s", line => {
    expect(marked(fixture + line)).toEqual([]);
  });
});

it("#2561 exposes typed current targets and the original lexical dependency without publishing incomplete execution", async () => {
  const { compileDslDocument } = await import("./dslDocument");
  const { queryDslReferencePickTarget } = await import("./dslReferencePickQuery");
  const text = [
    "nui 1", "point X = coordinate(x: 99, y: 99)", "group G {",
    "  line H = segment(start: (0, 0), end: (20, 0))",
    "  point X = intersection(line1: <?>, line2: <?>)",
    "  point Dep = offset(from: X, dx: 2, dy: 2)",
    "  point Tail = coordinate(x: 22, y: 22)", "}"
  ].join("\n");
  const source = { normalizedSource: text, sourceRevision: 18 };
  const compiled = compileDslDocument(text, { sourceRevision: 18 });
  expect(compiled.document).toBeNull();
  expect(compiled.diagnostics.map(item => item.code)).toEqual([
    "unassigned-geometry-reference", "unassigned-geometry-reference"
  ]);
  const owner = compiled.statements.findIndex(s => s.name === "X" && s.enclosing);
  const dependent = compiled.statements.findIndex(s => s.name === "Dep");
  expect(compiled.typedDependencyGraph?.edges.some(edge =>
    !edge.reason && edge.from.statementIndex === dependent && edge.to.statementIndex === owner)).toBe(true);
  const draft = compiled.unassignedReferenceDraft;
  expect(draft?.compiled.document?.elements.map(element => element.name)).toEqual(["X", "G", "H", "Tail"]);
  expect(draft?.compiled.spans.sourceMap).toBe(compiled.spans.sourceMap);
  expect(draft?.excludedStatementIds).toEqual(new Set([
    compiled.statementMap?.statementIdByStatementIndex?.get(owner),
    compiled.statementMap?.statementIdByStatementIndex?.get(dependent)
  ]));
  for (const found of text.matchAll(/<\?>/g)) {
    const from = found.index!;
    const target = queryDslReferencePickTarget({ source, position: from + 1, semantic: { compiled, sourceRevision: 18 } });
    expect(target).toMatchObject({ range: { from, to: from + 3 }, multiplicity: "single",
      expectedGeometryInterface: "path", role: "geometry",
      sourceAnchor: { statementIndex: owner, statementId: compiled.statementMap?.statementIdByStatementIndex?.get(owner) }
    });
  }
});

it("#2561 never publishes an incomplete formal output or an unproved authoring draft", async () => {
  const { compileDslDocument } = await import("./dslDocument");
  const text = fixture + "line L = segment(start: <?>, end: (0, 0))";
  const output = compileDslDocument(text, { sourcePurpose: "formal-output" });
  expect(output.document).toBeNull();
  expect(output.unassignedReferenceDraft).toBeUndefined();
  expect(output.diagnostics.some(item => item.code === "unassigned-geometry-reference")).toBe(true);
  const unproved = compileDslDocument(text + "\npoint Broken = coordinate(x: , y: 0)");
  expect(unproved.document).toBeNull();
  expect(unproved.unassignedReferenceDraft).toBeUndefined();
  expect(unproved.diagnostics.some(item => item.code === "missing-attribute-value")).toBe(true);
});
