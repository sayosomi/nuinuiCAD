import { describe, expect, it } from "vitest";
import { compileDslDocument, type CompiledDslDocument } from "@nuinuicad/nui-language";
import { parseDslSnapshot } from "@nuinuicad/nui-language";
import {
  queryDslReferences,
  type DslReferencesQueryResult,
  type DslReferencesSemanticSnapshot
} from "@nuinuicad/nui-language";
import { createDslSemanticOccurrenceIndex, dslSemanticIdentityKey, queryDslDefinition } from "@nuinuicad/nui-language";

const compile = (source: string, sourceRevision = 7): CompiledDslDocument => {
  const parsed = parseDslSnapshot({ normalizedSource: source, sourceRevision }, true);
  return compileDslDocument(source, {
    preparsed: parsed,
    stagedRootScalarReferenceRoles: true,
    assignedStatementIds: new Map(parsed.statements.map((_, index) => [index, `references-test:${index}`]))
  });
};

const snapshot = (source: string, sourceRevision = 7, compiled = compile(source, sourceRevision)): DslReferencesSemanticSnapshot => ({
  sourceRevision,
  sourceText: source,
  compiled
});

const queryAt = (source: string, token: string, occurrence = 0): DslReferencesQueryResult | null => {
  let offset = -1;
  for (let index = 0; index <= occurrence; index += 1) offset = source.indexOf(token, offset + 1);
  if (offset < 0) throw new Error(`missing token ${token} occurrence ${occurrence}`);
  return queryDslReferences({
    source: { normalizedSource: source, sourceRevision: 7 },
    position: offset + token.length,
    semantic: snapshot(source)
  });
};

const slices = (
  source: string,
  ranges: { from: number; to: number } | readonly { from: number; to: number }[]
) => {
  const list = Array.isArray(ranges) ? ranges : [ranges];
  return list.map((range) => source.slice(range.from, range.to));
};

describe("queryDslReferences", () => {
  it("#2040 returns only usages of the exact same-name declaration", () => {
    const lines = [
      "nui 1", "style Outline {", "  width: 2px,", "}", "layer Outline",
      "line Outline[Outline] in Outline = segment(start: (0, 0), end: (30, 0))",
      "line Copy = segment(start: Outline#start, end: (0, 10))",
      "namespace Detail {", "  layer Outline", "}",
      "layout L {", "}", "svg Preview(layout: L, layers: [Detail::Outline, ::Outline])"
    ];
    const source = lines.join("\n");
    const semantic = snapshot(source);
    const range = (line: number, prefix: string, name = "Outline") => {
      const from = lines.slice(0, line).join("\n").length + 1 + prefix.length;
      return { from, to: from + name.length };
    };
    const cases = [
      [range(1, "style "), [range(5, "line Outline[")]],
      [range(4, "layer "), [range(5, "line Outline[Outline] in "), range(12, "svg Preview(layout: L, layers: [Detail::Outline, ::")]],
      [range(5, "line "), [range(6, "line Copy = segment(start: ")]],
      [range(7, "namespace ", "Detail"), [range(12, "svg Preview(layout: L, layers: [", "Detail")]],
      [range(8, "  layer "), [range(12, "svg Preview(layout: L, layers: [Detail::")]]
    ] as const;
    for (const [declarationRange, referenceRanges] of cases) {
      for (const token of [declarationRange, ...referenceRanges]) {
        const result = queryDslReferences({
          source: { normalizedSource: source, sourceRevision: 7 },
          position: token.from + 1,
          semantic
        });
        expect(result).toMatchObject({ declarationRange, referenceRanges });
        expect(result?.referenceRanges).toHaveLength(referenceRanges.length);
      }
    }
  });

  it("indexes statement-for carry declarations, next targets, and escaped references", () => {
    const source = [
      "nui 1",
      "for i in range(min: 0, max: 0, step: 1) carry total: number = 0 {",
      "  next total = i",
      "}",
      "const result: number = total"
    ].join("\n");
    const declaration = queryAt(source, "total");
    const escaped = queryAt(source, "= total");
    expect(declaration).not.toBeNull();
    expect(escaped).toEqual(declaration);
    expect(slices(source, declaration!.declarationRange)).toEqual(["total"]);
    expect(slices(source, declaration!.referenceRanges)).toEqual(["total", "total"]);
  });

  it("returns one declaration and ordered usages from either declaration or reference", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = offset(from: A, dx: 1, dy: 0)",
      "point C = offset(from: A, dx: 2, dy: 0)"
    ].join("\n");
    const declaration = queryAt(source, "A");
    const fromReference = queryAt(source, "from: A");

    expect(declaration).not.toBeNull();
    expect(fromReference).toEqual(declaration);
    expect(slices(source, declaration!.declarationRange)).toEqual(["A"]);
    expect(slices(source, declaration!.referenceRanges)).toEqual(["A", "A"]);
    expect(declaration!.referenceRanges.every((range) =>
      range.from !== declaration!.declarationRange.from || range.to !== declaration!.declarationRange.to
    )).toBe(true);
  });

  it("keeps value-for binder references local to the mapped body", () => {
    const source = [
      "nui 1",
      "const values: number[] = [1, 2]",
      "const doubled: number[] = for item in values { item * 2 }"
    ].join("\n");
    const result = queryAt(source, "{ item");
    expect(result).not.toBeNull();
    expect(slices(source, result!.declarationRange)).toEqual(["item"]);
    expect(slices(source, result!.referenceRanges)).toEqual(["item"]);
  });

  it("keeps geometry value-for property references local to the mapped body", () => {
    const source = [
      "nui 1",
      "point item = coordinate(x: 9, y: 9)",
      "const points: point[] = [(1, 2), (3, 4)]",
      "const mapped: point[] = for item in points { coordinate(x: item#x, y: item#y) }"
    ].join("\n");
    const result = queryAt(source, "x: item");
    expect(result).not.toBeNull();
    expect(slices(source, result!.declarationRange)).toEqual(["item"]);
    expect(slices(source, result!.referenceRanges)).toEqual(["item", "item"]);
    expect(result!.declarationRange.from).toBe(source.indexOf("for item") + "for ".length);
  });

  it("indexes geometry value-for builtin operands with the binder and preserves ordinary operands", () => {
    const source = [
      "nui 1",
      'const note: string = "🧵"',
      "point Origin = coordinate(x: 0, y: 0)",
      "const points: point[] = [(1, 2), (3, 4)]",
      "const mapped: point[] = for item in points { if (distance(item, Origin) > 0) { item } else { coordinate(x: 0, y: 0) } }"
    ].join("\n");
    const compiled = compile(source);
    const binder = queryAt(source, "distance(item");
    const origin = queryAt(source, ", Origin");

    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(binder).not.toBeNull();
    expect(slices(source, binder!.declarationRange)).toEqual(["item"]);
    expect(slices(source, binder!.referenceRanges)).toEqual(["item", "item"]);
    const binderReferenceStarts = [
      source.indexOf("distance(item") + "distance(".length,
      source.indexOf("{ item }", source.indexOf("distance(")) + "{ ".length
    ];
    expect(binder!.referenceRanges).toEqual(binderReferenceStarts.map((from) => ({ from, to: from + "item".length })));
    expect(binder!.declarationRange.from).toBe(source.indexOf("for item") + "for ".length);
    expect(origin).not.toBeNull();
    expect(slices(source, origin!.declarationRange)).toEqual(["Origin"]);
    expect(slices(source, origin!.referenceRanges)).toEqual(["Origin"]);
    const originReferenceFrom = source.indexOf(", Origin)") + 2;
    expect(origin!.referenceRanges).toEqual([{ from: originReferenceFrom, to: originReferenceFrom + "Origin".length }]);
    expect(origin!.declarationRange).not.toEqual(binder!.declarationRange);
  });

  it("keeps an ordinary qualified scalar export identity separate from the value-for binder", () => {
    const source = [
      "nui 1",
      "const values: number[] = [1, 2]",
      "module Config(offset: number) {",
      "  const value: number = offset",
      "  export { value: value }",
      "}",
      "instance A = Config(offset: 5)",
      "const mapped: number[] = for x in values { x + A.value }"
    ].join("\n");
    const ordinary = queryAt(source, "A.value");
    expect(ordinary).not.toBeNull();
    expect(slices(source, ordinary!.declarationRange)).toEqual(["value"]);
    expect(ordinary!.referenceRanges).toEqual(expect.arrayContaining([
      { from: source.indexOf("A.value") + "A.".length, to: source.indexOf("A.value") + "A.value".length }
    ]));
    const binder = queryAt(source, "{ x");
    const binderReference = source.indexOf("{ x") + "{ ".length;
    expect(binder).not.toBeNull();
    expect(slices(source, binder!.declarationRange)).toEqual(["x"]);
    expect(binder!.referenceRanges).toEqual([{ from: binderReference, to: binderReference + 1 }]);
    expect(ordinary!.declarationRange).not.toEqual(binder!.declarationRange);
  });

  it("keeps root immutable geometry aliases on one declaration identity", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "const P: point = A",
      "const P2: point = P",
      "point Use = offset(from: P, dx: 1, dy: 0)"
    ].join("\n");
    const declaration = queryAt(source, "P");
    const reference = queryAt(source, "= P");

    expect(declaration).not.toBeNull();
    expect(reference).toEqual(declaration);
    expect(slices(source, declaration!.declarationRange)).toEqual(["P"]);
    expect(slices(source, declaration!.referenceRanges)).toEqual(["P", "P"]);
  });

  it("indexes a named broad-path array consumed by Join", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 10, y: 0)",
      "line First = segment(start: A, end: B)",
      "const parts: path[] = [First]",
      "line Joined = join(paths: parts, closed: false)"
    ].join("\n");
    const declaration = queryAt(source, "parts");
    const reference = queryAt(source, "paths: parts");

    expect(declaration).not.toBeNull();
    expect(reference).toEqual(declaration);
    expect(slices(source, declaration!.declarationRange)).toEqual(["parts"]);
    expect(slices(source, declaration!.referenceRanges)).toEqual(["parts"]);
  });

  it("indexes root geometry value-if scalar and branch references", () => {
    const source = [
      "nui 1",
      "const flag: boolean = true",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 10, y: 0)",
      "const Selected: point = if (flag) { A } else { B }"
    ].join("\n");
    const flag = queryAt(source, "if (flag");
    const fromCondition = queryAt(source, "if (flag");
    const a = queryAt(source, "{ A");
    const b = queryAt(source, "{ B");

    expect(flag).not.toBeNull();
    expect(fromCondition).toEqual(flag);
    expect(slices(source, flag!.declarationRange)).toEqual(["flag"]);
    expect(slices(source, flag!.referenceRanges)).toEqual(["flag"]);
    expect(slices(source, a!.declarationRange)).toEqual(["A"]);
    expect(slices(source, a!.referenceRanges)).toEqual(["A"]);
    expect(slices(source, b!.declarationRange)).toEqual(["B"]);
    expect(slices(source, b!.referenceRanges)).toEqual(["B"]);
  });

  it("indexes root geometry value-match scrutinee on the ordinary choice identity", () => {
    const source = [
      "nui 1",
      "const side: choice(left, right) = @left",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 10, y: 0)",
      "const Selected: point = match side { @left => A @right => B }"
    ].join("\n");
    const side = queryAt(source, "side");
    const fromScrutinee = queryAt(source, "match side");

    expect(side).not.toBeNull();
    expect(fromScrutinee).toEqual(side);
    expect(slices(source, side!.declarationRange)).toEqual(["side"]);
    expect(slices(source, side!.referenceRanges)).toEqual(["side"]);
  });

  it("indexes collection value-if conditions and branch references", () => {
    const source = [
      "nui 1",
      "const flag: boolean = true",
      "const leftValues: number[] = [1, 2]",
      "const rightValues: number[] = [3]",
      "const selected: number[] = if (flag) { leftValues } else { rightValues }",
      "const item: number = selected[0]"
    ].join("\n");
    const flag = queryAt(source, "if (flag");
    const left = queryAt(source, "{ leftValues");
    const right = queryAt(source, "{ rightValues");
    const selected = queryAt(source, "= selected");

    expect(flag).not.toBeNull();
    expect(slices(source, flag!.declarationRange)).toEqual(["flag"]);
    expect(slices(source, flag!.referenceRanges)).toEqual(["flag"]);
    expect(slices(source, left!.declarationRange)).toEqual(["leftValues"]);
    expect(slices(source, left!.referenceRanges)).toEqual(["leftValues"]);
    expect(slices(source, right!.declarationRange)).toEqual(["rightValues"]);
    expect(slices(source, right!.referenceRanges)).toEqual(["rightValues"]);
    expect(slices(source, selected!.declarationRange)).toEqual(["selected"]);
    expect(slices(source, selected!.referenceRanges)).toEqual(["selected"]);
  });

  it("indexes construction references through the existing geometry identity", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 10, y: 0)",
      "const L: line = segment(start: A, end: B)"
    ].join("\n");
    const result = queryAt(source, "A");

    expect(result).not.toBeNull();
    expect(slices(source, result!.declarationRange)).toEqual(["A"]);
    expect(slices(source, result!.referenceRanges)).toEqual(["A"]);
  });

  it("resolves source namespaces, collection selectors, and geometry properties", () => {
    const parentSource = [
      "nui 1",
      "namespace Outer {",
      "  point P = coordinate(x:0,y:0)",
      "}",
      "group Inner = Outer::*"
    ].join("\n");
    const parent = queryDslReferences({source:{normalizedSource:parentSource,sourceRevision:7},position:parentSource.lastIndexOf("Outer::*")+1,semantic:snapshot(parentSource)});
    expect(parent).not.toBeNull();
    expect(slices(parentSource, parent!.declarationRange)).toEqual(["Outer"]);
    expect(slices(parentSource, parent!.referenceRanges)).toEqual(["Outer"]);

    const propertySource = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "const width: number = A#x + 1",
      "const height: number = A#x + 2"
    ].join("\n");
    const property = queryAt(propertySource, "= A");
    expect(property).not.toBeNull();
    expect(slices(propertySource, property!.declarationRange)).toEqual(["A"]);
    expect(slices(propertySource, property!.referenceRanges)).toEqual(["A", "A"]);
  });

  it("keeps qualified root typed geometry-property references at path-segment identity", () => {
    const source = [
      "nui 1",
      "namespace Outer {",
      "  point A = coordinate(x: 0, y: 0)",
      "}",
      "const first: number = Outer::A#x",
      "const second: number = Outer::A#x"
    ].join("\n");
    const qualifiedStarts = [source.indexOf("Outer::A#x"), source.indexOf("Outer::A#x", source.indexOf("const second"))];
    const a = queryAt(source, "A");
    const outer = queryAt(source, "Outer");

    expect(a).not.toBeNull();
    expect(a!.referenceRanges).toEqual(qualifiedStarts.map((start) => ({
      from: start + "Outer::".length,
      to: start + "Outer::A".length
    })));
    expect(a!.referenceRanges.every((range) => source.slice(range.from, range.to) === "A")).toBe(true);
    expect(a!.referenceRanges.some((range) => source.slice(range.from, range.to) === "Outer::A")).toBe(false);

    expect(outer).not.toBeNull();
    expect(outer!.referenceRanges).toEqual(qualifiedStarts.map((start) => ({
      from: start,
      to: start + "Outer".length
    })));
    expect(outer!.referenceRanges.every((range) => source.slice(range.from, range.to) === "Outer")).toBe(true);
  });

  it("indexes choice geometry properties across typed expression consumers", () => {
    const source = [
      "nui 1",
      "namespace Outer {",
      "  arc A = arc(center: (0, 0), radius: 40, start: 15, end: 155, direction: @clockwise)",
      "}",
      "const direction: choice(counterclockwise, clockwise) = Outer::A#direction",
      "arc B = arc(center: (0, 0), radius: 20, start: 10, end: 90, direction: Outer::A#direction)",
      "if (Outer::A#direction == @clockwise) {",
      "  point Marker = coordinate(x: 0, y: 0)",
      "}",
      "const copied: choice(counterclockwise, clockwise) = Outer::A#direction",
      "text Label = label(text: \"🧵 Outer::A#direction @clockwise ${Outer::A#direction == @clockwise}\", anchor: none, size: 3)"
    ].join("\n");
    const declaration = queryAt(source, "A");
    const referenceStarts = [
      source.indexOf("Outer::A#direction"),
      source.indexOf("Outer::A#direction", source.indexOf("arc B")),
      source.indexOf("Outer::A#direction", source.indexOf("if (")),
      source.indexOf("Outer::A#direction", source.indexOf("const copied")),
      source.indexOf("${Outer::A#direction") + 2
    ];

    expect(declaration).not.toBeNull();
    expect(slices(source, declaration!.declarationRange)).toEqual(["A"]);
    expect(declaration!.referenceRanges).toEqual(referenceStarts.map((start) => ({
      from: start + "Outer::".length,
      to: start + "Outer::A".length
    })));
    expect(declaration!.referenceRanges.every((range) => source.slice(range.from, range.to) === "A")).toBe(true);
    const compiled = compile(source);
    expect(compiled.diagnostics.filter(({ severity }) => severity === "error")).toEqual([]);
    const arcIndex = compiled.statements.findIndex((statement) => statement.kind === "element" && statement.name === "B");
    const targetIndex = compiled.statements.findIndex((statement) => statement.kind === "element" && statement.name === "A");
    const resolvedArcId = compiled.statementMap?.elementIdByStatementIndex.get(targetIndex);
    expect(resolvedArcId).toBeDefined();
    expect(compiled.propertyBindings?.get(`${arcIndex}:direction`)).toMatchObject({
      kind: "expression",
      expression: { kind: "geometryProperty", elementId: resolvedArcId, property: "direction", type: { kind: "choice" } }
    });
    expect([...(compiled.conditionalGroupConditions?.values() ?? [])]).toEqual([
      expect.objectContaining({
        left: expect.objectContaining({ kind: "geometryProperty", elementId: resolvedArcId }),
        right: expect.objectContaining({ kind: "choiceLiteral", value: "clockwise", type: { kind: "choice", options: ["counterclockwise", "clockwise"] } })
      })
    ]);
    const query = (position: number) => queryDslReferences({
      source: { normalizedSource: source, sourceRevision: 7 }, position, semantic: snapshot(source, 7, compiled)
    });
    const outer = queryAt(source, "Outer");
    expect(outer?.referenceRanges).toEqual(referenceStarts.map((start) => ({
      from: start, to: start + "Outer".length
    })));
    for (const start of referenceStarts) {
      const receiver = start + "Outer::".length;
      expect(query(receiver)).toEqual(declaration);
      expect(queryDslDefinition({
        source: { normalizedSource: source, sourceRevision: 7 },
        position: receiver, semantic: snapshot(source, 7, compiled)
      })).toEqual({
        referenceRange: { from: receiver, to: receiver + 1 },
        declarationRange: declaration!.declarationRange
      });
      expect(query(start + 1)).toEqual(outer);
      expect(query(start + "Outer::A#".length + 1)).toBeNull();
    }
    expect(query(source.indexOf("@clockwise", source.indexOf("if (")) + 1)).toBeNull();
    expect(query(source.indexOf("Outer::A#direction", source.indexOf("text Label")) + "Outer::".length)).toBeNull();
  });

  it("keeps nominal-record value-for binder references separate from fields and shadowed names", () => {
    const source = [
      "nui 1",
      "record Pair(x: number, label: string)",
      "const first: Pair = Pair(x: 1, label: \"🧵one\")",
      "const pairs: Pair[] = [first]",
      "const item: number = 7",
      "const mapped: Pair[] = for item in pairs { Pair(x: item.x + 1, label: item.label) }",
      "const outside: number = item"
    ].join("\n");
    const receiverStarts = ["item.x", "item.label"].map((token) => source.indexOf(token));
    const compiled = compile(source);
    const query = (position: number) => queryDslReferences({
      source: { normalizedSource: source, sourceRevision: 7 }, position, semantic: snapshot(source, 7, compiled)
    });
    const declarationStart = source.indexOf("item in");
    expect(query(declarationStart + 1)).toEqual({
      declarationRange: { from: declarationStart, to: declarationStart + "item".length },
      referenceRanges: receiverStarts.map(from => ({ from, to: from + "item".length }))
    });
    for (const start of receiverStarts) expect(query(start + 1)).toEqual(query(declarationStart + 1));
    expect(query(receiverStarts[0]! + "item.".length)?.declarationRange.from).toBe(source.indexOf("Pair(x:") + "Pair(".length);
    expect(queryAt(source, "= item")?.declarationRange.from).toBe(source.indexOf("const item") + "const ".length);
  });

  it("uses BindingId identity and preserves typed shadowing", () => {
    const source = [
      "nui 1",
      "const value: number = 1",
      "const rootUse: number = value",
      "namespace Inner {",
      "  const value: number = 2",
      "  const innerUse: number = value",
      "}"
    ].join("\n");
    const root = queryAt(source, "value");
    const inner = queryAt(source, "value", 2);
    const innerReference = queryAt(source, "= value", 1);

    expect(root).not.toBeNull();
    expect(inner).not.toBeNull();
    expect(slices(source, root!.referenceRanges)).toEqual(["value"]);
    expect(slices(source, inner!.referenceRanges)).toEqual(["value"]);
    expect(innerReference).toEqual(inner);
  });

  it("enumerates Module definitions, callees, parameters, and source symbols", () => {
    const source = [
      "nui 1",
      "module Measure(width: number) {",
      "  point P = coordinate(x: width, y: 0)",
      "  point Q = offset(from: P, dx: 1, dy: 0)",
      "}",
      "instance Call = Measure(width: 10)"
    ].join("\n");
    const definition = queryAt(source, "Measure");
    const parameter = queryAt(source, "width");
    const sourceSymbol = queryAt(source, "P");
    const instance = queryAt(source, "Call");

    expect(definition).not.toBeNull();
    expect(slices(source, definition!.referenceRanges)).toEqual(["Measure"]);
    expect(parameter).not.toBeNull();
    expect(slices(source, parameter!.referenceRanges)).toEqual(["width", "width"]);
    expect(sourceSymbol).not.toBeNull();
    expect(slices(source, sourceSymbol!.referenceRanges)).toEqual(["P"]);
    expect(instance).not.toBeNull();
    expect(instance!.referenceRanges).toEqual([]);
  });

  it("keeps nominal record fields separate while including Module and qualified usages", () => {
    const source = [
      "nui 1",
      "record Pair(x: number)",
      "record Other(x: number)",
      "const input: Pair = Pair(x: 1)",
      "const other: Other = Other(x: 2)",
      "module Inner(input: Pair) {",
      "  const copy: Pair = input",
      "  const member: number = input.x",
      "  const output: Pair = copy",
      "  export { output: output }",
      "}",
      "instance Use = Inner(input: input)",
      "const exported: number = Use.output.x"
    ].join("\n");
    const pairField = queryAt(source, "x");
    const moduleParameter = queryAt(source, "input", 1);

    expect(pairField).not.toBeNull();
    expect(slices(source, pairField!.declarationRange)).toEqual(["x"]);
    expect(pairField!.referenceRanges).toEqual(expect.arrayContaining([
      { from: source.indexOf("Pair(x: 1") + "Pair(".length, to: source.indexOf("Pair(x: 1") + "Pair(x".length },
      { from: source.indexOf("input.x") + "input.".length, to: source.indexOf("input.x") + "".length + "input.".length + 1 },
      { from: source.indexOf("Use.output.x") + "Use.output.".length, to: source.indexOf("Use.output.x") + "Use.output.".length + 1 }
    ]));
    expect(pairField!.referenceRanges).not.toContain({
      from: source.indexOf("Other(x: 2") + "Other(".length,
      to: source.indexOf("Other(x: 2") + "Other(x".length
    });

    expect(moduleParameter).not.toBeNull();
    expect(slices(source, moduleParameter!.declarationRange)).toEqual(["input"]);
    expect(slices(source, moduleParameter!.referenceRanges)).toEqual(expect.arrayContaining(["input", "input"]));
  });

  it("indexes optional record receivers and member identities with exact spans", () => {
    const source = [
      "nui 1",
      "record Pair(label: string)",
      "const input: Pair? = none",
      "const output: string? = input?.label"
    ].join("\n");
    const field = queryAt(source, "label");
    const receiver = queryAt(source, "input", 1);

    expect(field).not.toBeNull();
    expect(slices(source, field!.declarationRange)).toEqual(["label"]);
    expect(field!.referenceRanges).toEqual([{
      from: source.indexOf("input?.label") + "input?.".length,
      to: source.indexOf("input?.label") + "input?.label".length
    }]);
    expect(receiver).not.toBeNull();
    expect(slices(source, receiver!.declarationRange)).toEqual(["input"]);
    expect(slices(source, receiver!.referenceRanges)).toEqual(["input"]);
  });

  it("keeps nested record field identities through generalized constructors and member access", () => {
    const source = [
      "nui 1",
      "record Metadata(label: string)",
      "record Piece(metadata: Metadata)",
      'const piece: Piece = Piece(metadata: Metadata(label: "body"))',
      "const label: string = piece.metadata.label"
    ].join("\n");
    const result = queryAt(source, "label");

    expect(result).not.toBeNull();
    expect(slices(source, result!.declarationRange)).toEqual(["label"]);
    expect(slices(source, result!.referenceRanges)).toEqual(["label", "label"]);
  });

  it("projects qualified whole-record aliases to the exact Module instance and export owners", () => {
    const source = [
      "nui 1",
      "record Pair(x: number)",
      "module Provider() {",
      "  const output: Pair = Pair(x: 3)",
      "  export { output: output }",
      "}",
      "instance Source = Provider()",
      "const alias: Pair = Source.output",
      "const value: number = alias.x"
    ].join("\n");
    const compiled = compile(source);
    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);

    const sourceInstance = compiled.moduleSemanticAnalysis!.instances.find((instance) => instance.name === "Source")!;
    const definition = compiled.moduleSemanticAnalysis!.definitionsByStatementId.get(sourceInstance.callee!.definitionStatementId)!;
    const exported = definition.exports.find((entry) => entry.kind === "record" && entry.name === "output");
    if (!exported || exported.kind !== "record") throw new Error("missing record export");
    const index = createDslSemanticOccurrenceIndex(compiled);
    const referenceStart = source.indexOf("Source.output");
    const sourceReference = index.occurrences.find((occurrence) =>
      occurrence.kind === "reference" && occurrence.from === referenceStart && occurrence.to === referenceStart + "Source".length
    );
    const exportReference = index.occurrences.find((occurrence) =>
      occurrence.kind === "reference" && occurrence.from === referenceStart + "Source.".length && occurrence.to === referenceStart + "Source.output".length
    );
    expect(sourceReference).toBeDefined();
    expect(exportReference).toBeDefined();
    expect(sourceReference && dslSemanticIdentityKey(sourceReference.identity)).toBe(
      `module:moduleInstance:${sourceInstance.statementId}`
    );
    expect(exported.exportedStatementId).toBe("references-test:3");
    expect(exportReference?.identity).toEqual({ kind: "module", target: {
      kind: "moduleExportSlot", statementId: "references-test:4", moduleStatementId: "references-test:2", entryIndex: 0
    } });
    const references = queryAt(source, "output", 3);
    expect(references).toEqual(queryAt(source, "output", 1));
    const privateReferences = queryAt(source, "output");
    const rhs = source.indexOf("output: output") + "output: ".length;
    expect(privateReferences?.referenceRanges).toEqual([{ from: rhs, to: rhs + "output".length }]);
    expect(references?.referenceRanges).toEqual([{
      from: referenceStart + "Source.".length, to: referenceStart + "Source.output".length
    }]);
  });

  it("indexes record control-flow leaves without exposing projected field bindings", () => {
    const source = [
      "nui 1",
      "record Pair(x: number, label: string)",
      "const flag: boolean = true",
      'const fallback: Pair = Pair(x: 2, label: "fallback")',
      'const selected: Pair = if (flag) { Pair(x: 10, label: "left") } else { fallback }',
      "const value: number = selected.x"
    ].join("\n");
    const compiled = compile(source);
    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);

    const index = createDslSemanticOccurrenceIndex(compiled);
    const recordValueReference = index.occurrences.find((occurrence) =>
      occurrence.kind === "reference" && source.slice(occurrence.from, occurrence.to) === "fallback"
    );
    expect(recordValueReference?.identity).toEqual({
      kind: "recordValue",
      statementId: "references-test:3"
    });
    expect(index.occurrences.some((occurrence) => source.slice(occurrence.from, occurrence.to) === "fallback.x")).toBe(false);
    expect(index.occurrences.some((occurrence) => source.slice(occurrence.from, occurrence.to) === "selected.x")).toBe(false);
  });

  it("keeps qualified export path segments as separate identities", () => {
    const source = [
      "nui 1",
      "module Producer() {",
      "  point Public = coordinate(x: 0, y: 0)",
      "  export { Public: Public }",
      "}",
      "instance Source = Producer()",
      "point Use = offset(from: Source.Public, dx: 1, dy: 0)"
    ].join("\n");
    const sourceSegment = queryAt(source, "Source", 1);
    const publicSegment = queryAt(source, "Public", 3);
    const publicDeclaration = queryAt(source, "Public", 1);
    const backing = queryAt(source, "Public");
    const rhs = source.indexOf("Public: Public") + "Public: ".length;
    expect(backing?.referenceRanges).toEqual([{ from: rhs, to: rhs + "Public".length }]);

    expect(sourceSegment).not.toBeNull();
    expect(slices(source, sourceSegment!.declarationRange)).toEqual(["Source"]);
    expect(slices(source, sourceSegment!.referenceRanges)).toEqual(["Source"]);
    expect(publicSegment).not.toBeNull();
    expect(slices(source, publicSegment!.declarationRange)).toEqual(["Public"]);
    expect(slices(source, publicSegment!.referenceRanges)).toEqual(["Public"]);
    expect(publicDeclaration).toEqual(publicSegment);
  });

  it("keeps indexed collection bases on the declaration identity and indexes remain ordinary bindings", () => {
    const source = [
      "nui 1",
      "const index: number = 1",
      "const values: number[] = [2, 4]",
      "const selected: number = values[index]"
    ].join("\n");
    const compiled = compile(source);
    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    const index = createDslSemanticOccurrenceIndex(compiled);
    const valueDeclaration = index.occurrences.find((occurrence) =>
      occurrence.kind === "declaration" && source.slice(occurrence.from, occurrence.to) === "values"
    );
    const valueReference = index.occurrences.find((occurrence) =>
      occurrence.kind === "reference" && occurrence.from === source.indexOf("values[index]")
    );
    const indexReference = index.occurrences.find((occurrence) =>
      occurrence.kind === "reference" && occurrence.from === source.indexOf("values[index]") + "values[".length
    );
    expect(valueDeclaration?.identity).toEqual({ kind: "typed", bindingId: "binding:references-test:2" });
    expect(valueReference?.identity).toEqual(valueDeclaration?.identity);
    expect(indexReference?.identity.kind).toBe("typed");
    expect(indexReference?.identity).not.toEqual(valueDeclaration?.identity);
  });

  it("keeps an indexed geometry-property index binding in the semantic rename pipeline", () => {
    const source = [
      "nui 1",
      "const i: number = 0",
      "for j in range(min: 0, max: 1, step: 1) {",
      "  line Mark = segment(start: (0, 0), end: (10, 0))",
      "  line Out = offset(sources: [Mark[0]], distance: 1, side: @left, closed: Mark[i]#length > 0, suppressTrimWarnings: false)",
      "}"
    ].join("\n");
    const compiled = compile(source);
    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);

    const result = queryAt(source, "Mark[i");
    expect(result).not.toBeNull();
    expect(slices(source, result!.declarationRange)).toEqual(["i"]);
    expect(slices(source, result!.referenceRanges)).toEqual(["i"]);
  });

  it("does not reinterpret a nonexistent member as a generated index on its receiver", () => {
    const source = [
      "nui 1", "const i: number = 0",
      "for j in range(min: 0, max: 1, step: 1) {",
      "  line Mark = segment(start: (0, 0), end: (10, 0))",
      "  line Out = offset(sources: [Mark[0]], distance: 1, side: @left, closed: Mark.missing[i]#length > 0)",
      "}"
    ].join("\n");
    const compiled = compile(source);
    expect(compiled.diagnostics).toContainEqual(expect.objectContaining({ severity: "error", line: 5 }));
    expect(compiled.document).toBeNull();
  });

  it("does not match comments, literals, punctuation, or unresolved and ambiguous references", () => {
    const source = [
      "nui 1",
      "// @A comment",
      "point A = coordinate(x: 0, y: 0)",
      "text Label = label(text: \"@A\", anchor: none, size: 3)",
      "point B = offset(from: A, dx: 1, dy: 0)"
    ].join("\n");
    expect(queryAt(source, "@A", 0)).toBeNull();
    expect(queryAt(source, "@A", 1)).toBeNull();
    expect(queryDslReferences({
      source: { normalizedSource: source, sourceRevision: 7 },
      position: source.indexOf("from: A") + "from:".length - 1,
      semantic: snapshot(source)
    })).toBeNull();

    const unresolved = "nui 1\npoint B = offset(from: Missing, dx: 1, dy: 0)";
    expect(queryAt(unresolved, "Missing")).toBeNull();

    const ambiguous = [
      "nui 1",
      "namespace One {}",
      "namespace One {}",
      "point Use = offset(from: One, dx: 1, dy: 0)"
    ].join("\n");
    expect(queryAt(ambiguous, "from: One")).toBeNull();
  });

  it("fails closed for stale revision, source text, and source-map mismatches", () => {
    const source = "nui 1\npoint A = coordinate(x: 0, y: 0)\npoint B = offset(from: A, dx: 1, dy: 0)";
    const compiled = compile(source, 7);
    const query = (liveSource: string, sourceRevision: number, semantic: DslReferencesSemanticSnapshot) => queryDslReferences({
      source: { normalizedSource: liveSource, sourceRevision },
      position: liveSource.indexOf("from: ") + "from: A".length,
      semantic
    });

    expect(query(source, 8, snapshot(source))).toBeNull();
    expect(query(source.replace("from: A", "from: B"), 7, snapshot(source))).toBeNull();
    expect(query(source, 7, {
      sourceRevision: 7,
      sourceText: source,
      compiled: {
        ...compiled,
        spans: {
          ...compiled.spans,
          sourceMap: { ...compiled.spans.sourceMap, source: `${source} ` }
        }
      }
    })).toBeNull();
  });

  it("keeps a safe resolved target available with an unrelated compiler diagnostic", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = offset(from: A, dx: 1, dy: 0)",
      "const broken: number = Missing"
    ].join("\n");
    const result = queryAt(source, "A");
    expect(result).not.toBeNull();
    expect(slices(source, result!.referenceRanges)).toEqual(["A"]);
  });

  it("returns an unused declaration with no references and dedupes duplicate semantic reports", () => {
    const unused = "nui 1\nconst unused: number = 1";
    const unusedResult = queryAt(unused, "unused");
    expect(unusedResult).toEqual({
      declarationRange: { from: unused.indexOf("unused"), to: unused.indexOf("unused") + "unused".length },
      referenceRanges: []
    });

    const typed = [
      "nui 1",
      "const width: number = 10",
      "const result: number = width + width"
    ].join("\n");
    const typedResult = queryAt(typed, "width");
    expect(typedResult).not.toBeNull();
    expect(typedResult!.referenceRanges).toHaveLength(2);
    expect(typedResult!.referenceRanges[0]!.from).toBeLessThan(typedResult!.referenceRanges[1]!.from);
  });

  it("returns multiline output and qualified placement references by source identity", () => {
    const source = [
      "nui 1",
      "layer OutputLayer",
      "namespace Outer {",
      "  namespace Inner {",
      "    point Origin = coordinate(x: 0, y: 0)",
      "    group Geometry = [Origin]",
      "  }",
      "}",
      "layout Layout {",
      "  place Outer::Inner::Geometry(",
      "    origin: Outer::Inner::Origin,",
      "    at: (0, 0),",
      "  )",
      "}",
      "print PrintOutput(",
      "  layout: Layout,",
      "  layers: [OutputLayer],",
      "  paper: a4,",
      "  overlap: 0,",
      ")",
      "svg SvgOutput(",
      "  layout: Layout,",
      "  layers: [OutputLayer],",
      ")"
    ].join("\n");
    const layout = queryAt(source, "Layout");
    const layer = queryAt(source, "OutputLayer");
    const outer = queryAt(source, "Outer");
    const inner = queryAt(source, "Inner");
    const origin = queryAt(source, "Inner::Origin", 0);

    expect(layout).not.toBeNull();
    expect(slices(source, layout!.declarationRange)).toEqual(["Layout"]);
    expect(slices(source, layout!.referenceRanges)).toEqual(["Layout", "Layout"]);

    expect(layer).not.toBeNull();
    expect(slices(source, layer!.declarationRange)).toEqual(["OutputLayer"]);
    expect(slices(source, layer!.referenceRanges)).toEqual(["OutputLayer", "OutputLayer"]);

    expect(outer).not.toBeNull();
    expect(slices(source, outer!.referenceRanges)).toEqual(["Outer", "Outer"]);
    expect(inner).not.toBeNull();
    expect(slices(source, inner!.referenceRanges)).toEqual(["Inner", "Inner"]);
    expect(origin).not.toBeNull();
    expect(slices(source, origin!.referenceRanges)).toEqual(["Origin","Origin"]);
    expect(outer!.referenceRanges.every((range) => source.slice(range.from, range.to) !== "Outer::Inner")).toBe(true);
    expect(inner!.referenceRanges.every((range) => source.slice(range.from, range.to) !== "Outer::Inner")).toBe(true);
  });
});

it("#2257 keeps the authored output slot, backing Layer, Group and receiver as separate identities", () => {
  const source = [
    "nui 1", "module Piece() {", "  layer Seam",
    "  line Edge in Seam = segment(start: (0, 0), end: (20, 0))",
    "  export { layer publicSeam: layer Seam }", "}",
    "namespace Placed {", "  instance A = Piece()", "  instance B = Piece()", "}",
    "group PlacedGeometry = Placed::*", "layout L {", "  place PlacedGeometry(at: (0, 0))", "}",
    "print P(layout: L, layers: [Placed::A.publicSeam], paper: a4, overlap: 0)",
    "svg S(layout: L, layers: [Placed::B.publicSeam], margin: 0)",
    "svg S2(layout: L, layers: [::Placed::A.publicSeam], margin: 1)"
  ].join("\n");
  const doc = compile(source);
  expect(doc.diagnostics).toEqual([]);
  const range = (text: string, offset: number, length: number) => {
    const from = source.indexOf(text) + offset;
    return { from, to: from + length };
  };
  const a = "Placed::A.publicSeam", b = "Placed::B.publicSeam";
  const publicName = range("publicSeam:", 0, 10);
  const references = [
    range(a, "Placed::A.".length, 10), range(b, "Placed::B.".length, 10),
    range("layers: [::Placed::A.publicSeam", "layers: [::Placed::A.".length, 10)
  ];
  const query = (position: number) => ({
    source: { normalizedSource: source, sourceRevision: 7 }, position, semantic: snapshot(source, 7, doc)
  });
  for (const ref of references) {
    expect(queryDslDefinition(query(ref.from + 1))).toEqual({ referenceRange: ref, declarationRange: publicName });
    expect(queryDslReferences(query(ref.from + 1))).toMatchObject({ declarationRange: publicName, referenceRanges: references });
  }
  const backing = range("  layer Seam", "  layer ".length, 4);
  const rhs = range("publicSeam: layer Seam", "publicSeam: layer ".length, 4);
  expect(queryDslDefinition(query(rhs.from + 1))).toEqual({ referenceRange: rhs, declarationRange: backing });
  expect(queryDslReferences(query(rhs.from + 1))?.referenceRanges).toEqual([
    range("Edge in Seam", "Edge in ".length, 4), rhs
  ]);
  const group = range("namespace Placed", "namespace ".length, 6);
  expect(queryDslDefinition(query(source.indexOf(a) + 1))).toEqual({
    referenceRange: range(a, 0, 6), declarationRange: group
  });
  const instance = range("instance A =", "instance ".length, 1);
  expect(queryDslDefinition(query(source.indexOf(a) + "Placed::".length))).toEqual({
    referenceRange: range(a, "Placed::".length, 1), declarationRange: instance
  });
});

it("#2310 binds visibility references to the exact boolean rather than the Layer name or a same-name Group local", () => {
  const source = [
    "nui 1",
    "const Gate: boolean = false",
    "layer Gate", "const Read: boolean = Gate",
    "namespace G {",
    "  const Gate: boolean = true",
    "  const Mark: boolean = Gate",
    "  const Outer: boolean = ::Gate",
    "}",
    "const Tail: boolean = Gate"
  ].join("\n");
  const doc = compile(source);
  expect(doc.diagnostics).toEqual([]);
  const range = (text: string, offset: number) => {
    const from = source.indexOf(text) + offset;
    return { from, to: from + 4 };
  };
  const root = range("const Gate", "const ".length);
  const local = range("  const Gate", "  const ".length);
  const rootReferences = [
    range("const Read: boolean = Gate", "const Read: boolean = ".length),
    range("boolean = ::Gate", "boolean = ::".length),
    range("const Tail: boolean = Gate", "const Tail: boolean = ".length)
  ];
  const localReference = range("const Mark: boolean = Gate", "const Mark: boolean = ".length);
  const query = (position: number) => ({
    source: { normalizedSource: source, sourceRevision: 7 }, position, semantic: snapshot(source, 7, doc)
  });
  for (const referenceRange of rootReferences) {
    expect(queryDslDefinition(query(referenceRange.from + 1))).toEqual({ referenceRange, declarationRange: root });
    expect(queryDslReferences(query(referenceRange.from + 1))).toMatchObject({
      declarationRange: root, referenceRanges: rootReferences
    });
  }
  expect(queryDslDefinition(query(localReference.from + 1))).toEqual({ referenceRange: localReference, declarationRange: local });
  expect(queryDslReferences(query(localReference.from + 1))).toMatchObject({
    declarationRange: local, referenceRanges: [localReference]
  });
});
