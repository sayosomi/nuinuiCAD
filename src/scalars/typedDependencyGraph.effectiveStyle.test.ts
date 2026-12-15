import { expect, it } from "vitest";
import { buildTypedDependencyGraph, compileDslDocument, styleReadPropertyType, type TypedScalarGeometryPropertyReferenceNode } from "@nuinuicad/nui-language";

it("#2418 distinguishes Style property cycles from harmless reads of another property on the same geometry", () => {
  const compiled = compileDslDocument([
    "nui 1",
    "style First {", "  color: accent,", "  fill: muted,", "}",
    "style Second {", "  fill: accent,", "}",
    "line A[First] = segment(start: (0, 0), end: (10, 0))",
    "line B[Second] = segment(start: (0, 5), end: (10, 5))"
  ].join("\n"));
  expect(compiled.diagnostics).toEqual([]);
  const document = compiled.document!;
  const [a, b] = ["A", "B"].map(name => document.elements.find(element => element.name === name)!);
  const ids = new Map(compiled.statements.flatMap((statement, index) =>
    statement.name === "A" ? [[index, a!.id] as const] : statement.name === "B" ? [[index, b!.id] as const] : []));
  const read = (element: typeof a, property: "style.color" | "style.fill"): TypedScalarGeometryPropertyReferenceNode => ({
    kind: "geometryProperty",
    span: { start: 0, end: 1 }, elementNameSpan: { start: 0, end: 1 }, propertySpan: { start: 0, end: 1 },
    elementId: element!.id, elementName: element!.name, property, targetSourceOrder: [...ids].find(([, id]) => id === element!.id)![0],
    stagePath: ["final"], type: styleReadPropertyType(property)
  });
  const graph = (cyclic: boolean) => buildTypedDependencyGraph({
    elements: document.elements,
    elementIdByStatementIndex: ids,
    drawingModifiers: document.modifiers!.map(modifier => modifier.name === "First"
      ? { ...modifier, paintReads: { color: { read: read(cyclic ? b : a, "style.fill") } } }
      : { ...modifier, paintReads: { fill: { read: read(a, "style.color") } } })
  })!;
  const healthy = graph(false);
  expect(healthy.cycles).toEqual([]);
  const linksFor = (value: typeof healthy) => value.edges.flatMap(edge =>
    edge.from.kind === "style-property" && edge.to.kind === "style-property" ? [[edge.from.name, edge.to.name]] : []);
  expect(linksFor(healthy)).toEqual([["B#style#fill", "A#style#color"]]);
  const cycle = graph(true);
  expect(linksFor(cycle)).toEqual([
    ["A#style#color", "B#style#fill"], ["B#style#fill", "A#style#color"]
  ]);
  expect(cycle.cycles[0]?.names).toEqual(["A#style#color", "B#style#fill", "A#style#color"]);
});
