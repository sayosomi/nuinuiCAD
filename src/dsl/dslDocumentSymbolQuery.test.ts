import { describe, expect, it } from "vitest";
import { parseDslSnapshot } from "@nuinuicad/nui-language";
import { queryDslDocumentSymbols, type DslDocumentSymbol } from "@nuinuicad/nui-language";

const symbolsFor = (source: string, sourceRevision = 1): DslDocumentSymbol[] => {
  const snapshot = {
    normalizedSource: source.replace(/\r\n/g, "\n"),
    sourceRevision
  };
  const parsed = parseDslSnapshot(snapshot);
  return queryDslDocumentSymbols({
    source: snapshot,
    statements: parsed.statements,
    sourceMap: parsed.sourceMap
  });
};

const symbolNamed = (symbols: readonly DslDocumentSymbol[], name: string): DslDocumentSymbol => {
  const symbol = symbols.flatMap((candidate) => [candidate, ...candidate.children.flatMap((child) => [child, ...child.children])])
    .find((candidate) => candidate.name === name);
  if (!symbol) throw new Error(`Missing symbol ${name}`);
  return symbol;
};

describe("DSL document symbol query", () => {
  it("places same-name Style declarations under their actual Group or Module", () => {
    const source = [
      "nui 1", "// 🧵", "style Ink {", "  width: 1px,", "}",
      "namespace Front {", "  style Ink {", "    width: 2px,", "  }", "}",
      "module Shape() {", "  style Ink {", "    width: 3px,", "  }", "}"
    ].join("\n");
    const root = symbolsFor(source);
    const group = root.find(item => item.name === "Front");
    const module = root.find(item => item.name === "Shape");
    const declarations = [root.find(item => item.name === "Ink"), group?.children[0], module?.children[0]];
    expect(declarations.map(item => item?.name)).toEqual(["Ink", "Ink", "Ink"]);
    expect(declarations.map(item => item?.selectionRange)).toEqual(
      [...source.matchAll(/style (Ink)/g)].map(match => ({ from: match.index + 6, to: match.index + 9 }))
    );
  });

  it("maps flat declarations to host-neutral kinds, details, and exact name ranges", () => {
    const source = [
      "nui 1",
      "const fixed: number = 1",
      "const changing: number = 2",
      "style Seam {",
      "  ",
      "}",
      "point A [Seam, Cutting] = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 10, y: 0)",
      "line AB [Seam] = segment(start: @A, end: @B)",
      "curve Curve = bezier(start: @A, end: @B)",
      "arc Arc = arc(center: @A, radius: 10, start: 0, end: 90)",
      "text Label = label(text: \"label\", anchor: none, size: 3)",
      "image Guide = image(source: \"guide.png\", origin: (0, 0), scale: 1, angleDeg: 0, mirrorX: false)"
    ].join("\n");

    const symbols = symbolsFor(source);

    expect(symbolNamed(symbols, "fixed")).toMatchObject({ kind: "constant", detail: "const" });
    expect(symbolNamed(symbols, "changing")).toMatchObject({ kind: "constant", detail: "const" });
    expect(symbolNamed(symbols, "Seam")).toMatchObject({ kind: "struct", detail: "style" });
    expect(symbolNamed(symbols, "A")).toMatchObject({ kind: "property", detail: "point [Seam, Cutting]" });
    expect(symbolNamed(symbols, "AB")).toMatchObject({ kind: "field", detail: "line [Seam]" });
    expect(symbolNamed(symbols, "Curve")).toMatchObject({ kind: "field", detail: "curve" });
    expect(symbolNamed(symbols, "Arc")).toMatchObject({ kind: "field", detail: "arc" });
    expect(symbolNamed(symbols, "Label")).toMatchObject({ kind: "string", detail: "text" });
    expect(symbolNamed(symbols, "Guide")).toMatchObject({ kind: "file", detail: "image" });

    const nameStart = source.indexOf("A [");
    expect(symbolNamed(symbols, "A").selectionRange).toEqual({ from: nameStart, to: nameStart + 1 });
  });

  it("excludes legacy Style profile blocks, style properties, anonymous geometry, mutations, and settings", () => {
    const source = [
      "nui 1",
      "style Seam {",
      "  ",
      "  for @Print {",
      "    color: accent,",
      "  }",
      "}",
      "point [Seam] = coordinate(x: 0, y: 0)",
      "edge(end1: @A, end2: @A)",
      "move(target: @A, dx: 1, dy: 1)",
      "role Draft",
      "view Main",
      "activeView Main",
      "layout Paper {",
      "  place @Draft(at: (0, 0))",
      "}",
      "point Named = coordinate(x: 0, y: 0)"
    ].join("\n");

    const symbols = symbolsFor(source);
    expect(symbols.map((symbol) => symbol.name)).toEqual(["Seam", "Named"]);
    expect(symbols.some((symbol) => symbol.name === "color")).toBe(false);
    expect(symbols.some((symbol) => symbol.name === "Draft")).toBe(false);
  });

  it("uses the matching closing brace for style ranges and excludes override rows", () => {
    const source = [
      "nui 1",
      "style Seam {",
      "  ",
      "  for @Print {",
      "    width: 1px,",
      "  }",
      "}",
    ].join("\n");

    const symbols = symbolsFor(source);
    const style = symbolNamed(symbols, "Seam");
    const closeStart = source.lastIndexOf("}");

    expect(style.range).toEqual({ from: source.indexOf("style Seam"), to: closeStart + 1 });
    expect(style.children).toEqual([]);
    expect(symbols.map((symbol) => symbol.name)).toEqual(["Seam"]);
  });

  it("extends an unclosed style range to the current EOF", () => {
    const source = [
      "nui 1",
      "style Seam {",
      "  ",
    ].join("\n");

    const style = symbolNamed(symbolsFor(source), "Seam");

    expect(style.range).toEqual({ from: source.indexOf("style Seam"), to: source.length });
  });

  it("never treats rejected Style profile syntax as an iteration namespace", () => {
    const source = [
      "nui 1",
      "style Seam {",
      "  for @Print {",
      "    width: 1px,",
      "  }",
      "}",
      "for i in range(min: 0, max: 1, step: 1) {",
      "  point P = coordinate(x: @i, y: 0)",
      "}"
    ].join("\n");

    const symbols = symbolsFor(source);
    expect(symbols.some((symbol) => symbol.name === "for Print")).toBe(false);
    expect(symbolNamed(symbols, "for i")).toMatchObject({ kind: "namespace", detail: "for" });
  });

  it("builds module, group, for, and conditional branch hierarchy from enclosing metadata", () => {
    const source = [
      "nui 1",
      "module Panel() {",
      "  namespace Outer {",
      "    if (@condition) {",
      "      namespace Inner {",
      "        point ThenPoint = coordinate(x: 0, y: 0)",
      "      }",
      "    } else {",
      "      line ElseLine = segment(start: @ThenPoint, end: @ThenPoint)",
      "    }",
      "    for i in range(min: 0, max: 1, step: 1) {",
      "      text LoopLabel = label(text: \"loop\", anchor: none, size: 3)",
      "    }",
      "  }",
      "}",
      "instance panel = Panel()"
    ].join("\n");

    const symbols = symbolsFor(source);
    const module = symbolNamed(symbols, "Panel");
    const outer = module.children.find((symbol) => symbol.name === "Outer")!;
    const conditional = outer.children.find((symbol) => symbol.name === "if (@condition)")!;
    const thenBranch = conditional.children.find((symbol) => symbol.name === "THEN")!;
    const elseBranch = conditional.children.find((symbol) => symbol.name === "ELSE")!;
    const forGroup = outer.children.find((symbol) => symbol.name === "for i")!;

    expect(module.kind).toBe("module");
    expect(outer.kind).toBe("namespace");
    expect(thenBranch.children.map((symbol) => symbol.name)).toEqual(["Inner"]);
    expect(symbolNamed(thenBranch.children, "Inner").children.map((symbol) => symbol.name)).toEqual(["ThenPoint"]);
    expect(elseBranch.children.map((symbol) => symbol.name)).toEqual(["ElseLine"]);
    expect(forGroup.children.map((symbol) => symbol.name)).toEqual(["LoopLabel"]);
    expect(symbolNamed(symbols, "panel")).toMatchObject({ kind: "object", children: [] });
  });

  it("keeps both source branches, omits absent ELSE, and uses branch range rules", () => {
    const withElse = [
      "if (@condition) {",
      "  point ThenPoint = coordinate(x: 0, y: 0)",
      "} else {",
      "  point ElsePoint = coordinate(x: 1, y: 1)",
      "}"
    ].join("\n");
    const withoutElse = [
      "if (@false) {",
      "  point OnlyPoint = coordinate(x: 0, y: 0)",
      "}"
    ].join("\n");

    const conditional = symbolsFor(withElse)[0]!;
    const thenBranch = conditional.children.find((symbol) => symbol.name === "THEN")!;
    const elseBranch = conditional.children.find((symbol) => symbol.name === "ELSE")!;
    const elseLineStart = withElse.indexOf("} else {");
    const closeStart = withElse.lastIndexOf("}");
    expect(conditional.children.map((symbol) => symbol.name)).toEqual(["THEN", "ELSE"]);
    expect(thenBranch.children.map((symbol) => symbol.name)).toEqual(["ThenPoint"]);
    expect(elseBranch.children.map((symbol) => symbol.name)).toEqual(["ElsePoint"]);
    expect(conditional.selectionRange).toEqual({ from: 0, to: 2 });
    expect(thenBranch.selectionRange).toEqual(conditional.selectionRange);
    expect(elseBranch.selectionRange).toEqual({ from: elseLineStart, to: elseLineStart + "} else {".length });
    expect(thenBranch.range.to).toBe(elseLineStart);
    expect(elseBranch.range.from).toBe(elseLineStart);
    expect(elseBranch.range.to).toBe(closeStart + 1);
    expect(symbolsFor(withoutElse)[0]!.children.map((symbol) => symbol.name)).toEqual(["THEN"]);
  });

  it("extends unclosed structural ranges to the current EOF", () => {
    const source = [
      "namespace Open {",
      "  point P = coordinate(x: 0, y: 0)"
    ].join("\n");
    const group = symbolsFor(source)[0]!;

    expect(group.range).toEqual({ from: 0, to: source.length });
  });

  it("omits a malformed nameless group while retaining its safely projectable descendant", () => {
    const source = [
      "group {",
      "  point P = coordinate(x: 0, y: 0)"
    ].join("\n");

    const symbols = symbolsFor(source);

    expect(symbols.map((symbol) => symbol.name)).toEqual(["P"]);
    expect(symbols[0]).toMatchObject({ kind: "property", children: [] });
  });

  it("fails closed for every stale source/map/revision combination", () => {
    const source = "point A = coordinate(x: 0, y: 0)";
    const snapshot = { normalizedSource: source, sourceRevision: 1 };
    const parsed = parseDslSnapshot(snapshot);

    expect(queryDslDocumentSymbols({ source: { normalizedSource: "point B = coordinate(x: 0, y: 0)", sourceRevision: 1 }, statements: parsed.statements, sourceMap: parsed.sourceMap })).toEqual([]);
    expect(queryDslDocumentSymbols({ source: { normalizedSource: source, sourceRevision: 2 }, statements: parsed.statements, sourceMap: parsed.sourceMap })).toEqual([]);
    expect(queryDslDocumentSymbols({ source: snapshot, statements: parsed.statements, sourceMap: { ...parsed.sourceMap, source: "stale" } })).toEqual([]);
    expect(queryDslDocumentSymbols({ source: snapshot, statements: parsed.statements, sourceMap: { ...parsed.sourceMap, sourceRevision: 2 } })).toEqual([]);
  });
});
