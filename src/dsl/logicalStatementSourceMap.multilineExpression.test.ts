import { scanDslNumericLiteralMetadata } from "../../packages/nui-language/src/dsl/dslNumericLiteralMetadata";
import { modifierPropertyAuthoringTokens } from "../../packages/nui-language/src/dsl/dslModifierAuthoring";
import { describe, expect, it } from "vitest";
import { createLogicalStatementSourceMap, logicalOffsetToPhysical, physicalToLogicalOffset, physicalSpanForLogicalRange, parseDslSnapshot } from "@nuinuicad/nui-language";

import { findAuthoredNumericExpressionLiteralSpans } from "../../packages/nui-language/src/geometry/numericExpressionLiteralSpan";

it("#1831 maps literal number, unary sign and options to only physical code in CRLF Source", () => {
  const source = "const result: number = 100 - 11(step: 0.1, /* gap */\r\n  max: 12) + -5(min: -10) // tail";
  const map = mapFor(source.replaceAll("\r\n", "\n")), statement = map.statements[0];
  const start = statement.logicalText.indexOf("100");
  const literals = findAuthoredNumericExpressionLiteralSpans(statement.logicalText.slice(start))!;
  const physical = (s: { start: number; end: number }) =>
    physicalSpanForLogicalRange(map, statement, { start: start + s.start, end: start + s.end })!.segments;
  const rawOffset = (offset: number) => offset + (offset > source.indexOf("\r") ? 1 : 0);
  const fragments = (s: { start: number; end: number }) => physical(s).map(span => source.slice(rawOffset(span.from), rawOffset(span.to)));
  const [, subtracted, negative] = literals;
  expect(subtracted.signSpan).toBeNull();
  expect(physical(subtracted.numberSpan)).toEqual([{ from: source.indexOf("11("), to: source.indexOf("11(") + 2 }]);
  expect(fragments(subtracted.metadata!.span)).toEqual(["(step: 0.1,", "max: 12)"]);
  expect(subtracted.metadata!.optionSpans.map(option => [option.key, fragments(option.keySpan), fragments(option.valueSpan)]))
    .toEqual([["step", ["step"], ["0.1"]], ["max", ["max"], ["12"]]]);
  expect(fragments(negative.signSpan!)).toEqual(["-"]);
  expect(fragments(negative.numberSpan)).toEqual(["5"]);
  expect(fragments(negative.metadata!.optionSpans[0].valueSpan)).toEqual(["-10"]);
});

it("#1831 maps Style number, unit, and separate option tokens across a continued property", () => {
  const source = "style S {\n  width: 1.5px(step: /* gap */\n    0.1),\n}";
  const map = mapFor(source);
  const statement = map.statements.find(s => s.logicalText.includes("width"))!;
  const logical = statement.logicalText;
  const start = logical.indexOf("1.5");
  const open = logical.indexOf("(", start);
  const result = scanDslNumericLiteralMetadata(logical, open, logical.length);
  if (result?.kind !== "valid") throw new Error(logical);
  const toPhysical = (range: { start: number; end: number }) =>
    physicalSpanForLogicalRange(map, statement, range)!.segments;
  const exact = (value: string, offset = 0) => [{ from: source.indexOf(value, offset), to: source.indexOf(value, offset) + value.length }];
  const authoredWidth = logical.slice(start, result.metadata.span.end);
  const [number, unit] = modifierPropertyAuthoringTokens("width", authoredWidth, { start, end: result.metadata.span.end });
  expect(toPhysical(number.span)).toEqual(exact("1.5"));
  expect(toPhysical(unit.span)).toEqual(exact("px"));
  expect(toPhysical(result.metadata.span)).toEqual([...exact("(step:"), ...exact("0.1)")]);
  expect(toPhysical(result.metadata.optionSpans[0].keySpan)).toEqual(exact("step"));
  expect(toPhysical(result.metadata.optionSpans[0].valueSpan)).toEqual(exact("0.1"));
});

const mapFor = (normalizedSource: string) => createLogicalStatementSourceMap({ normalizedSource, sourceRevision: 1535 });
describe("#1535 bare RHS logical boundaries", () => {
  it.each(["+", "-", "*", "/", "%", "^", "<", "<=", ">", ">=", "==", "!=", "??", "and", "or"])("uses tokenized binary %s", op => {
    expect(mapFor(`const result: number = 1\n  ${op} 2`).statements.map(s => s.logicalText)).toEqual([`const result: number = 1 ${op} 2`]);
    expect(mapFor(`next result = 1 ${op}\n2`).statements.map(s => s.logicalText)).toEqual([`next result = 1 ${op} 2`]);
  });
  it.each([
    ["\t ", "\t  ", true], [" \t", " \t\t", true], ["\t", "  ", false], ["  ", "\t  ", false], ["  ", "  ", false]
  ])("compares exact declaration prefix %j with %j", (owner, continuation, joins) => {
    const map = mapFor(`${owner}const result: number = 1\n${continuation}+ 2`);
    expect(map.statements.length).toBe(joins ? 1 : 2);
  });
  it("compares every continuation to its declaration, not the preceding line", () => {
    expect(mapFor("  const result: number =\n8\n   + 2\n    * 3").statements).toHaveLength(1);
  });
  it.each(["const next: number = 2", "bogus statement", "=", "+", "}", "/// doc", "", "andromeda 2"])("preserves containment at %j", boundary => {
    const map = mapFor(`const bad: number = 1 +\n${boundary}\nconst intact: number = 20`);
    expect(map.statements[0].logicalText).toBe("const bad: number = 1 +");
    expect(map.statements.at(-1)?.logicalText).toBe("const intact: number = 20");
  });
  it("does not treat unary operators or literal contents as continuation triggers", () => {
    for (const rhs of ["-", "not", '"+"', '"and"', "brand"]) {
      expect(mapFor(`const result: number = ${rhs}\n2`).statements).toHaveLength(2);
    }
  });
  it("does not consume comments unless code really continues, or cross a blank/doc barrier", () => {
    for (const gap of ["\n\n", "\n/// doc\n", "\n// ordinary\n\n"]) {
      expect(mapFor(`const result: number = 1${gap}  + 2`).statements[0].range.endLine).toBe(1);
    }
    expect(mapFor("const result: number = 1\n// keep separate\nconst intact: number = 20").statements[0].range.endLine).toBe(1);
  });
  it("maps only real code through ordinary comments, including block comment fragments", () => {
    const source = "const result: number = // equals\n// ordinary\n  8 /* inline */ +\n  2";
    const map = mapFor(source), statement = map.statements[0];
    expect(statement.logicalText).toBe("const result: number = 8 + 2");
    expect(statement.range).toMatchObject({ startLine: 1, endLine: 4, sourceRevision: 1535 });
    expect(statement.continuationLines).toEqual([1, 2, 3]);
    for (const segment of statement.segments) for (let physical = segment.from; physical < segment.to; physical++) {
      const logical = physicalToLogicalOffset(map, statement, physical)!;
      expect(logicalOffsetToPhysical(map, statement, logical, 1)).toBe(physical);
      expect(statement.logicalText[logical]).toBe(source[physical]);
    }
    for (const text of ["equals", "ordinary", "inline", "\n", "  2"]) expect(physicalToLogicalOffset(map, statement, source.indexOf(text))).toBeNull();
    const span = physicalSpanForLogicalRange(map, statement, { start: 0, end: statement.logicalText.length })!;
    expect(span.segments).toEqual(statement.segments);
    expect(logicalOffsetToPhysical({ ...map, sourceRevision: 1536 }, statement, 0)).toBeNull();
  });
  it("retains dedicated control flow, array and Module ownership after equals", () => {
    const source = "nui 1\nmodule M() {\n  const result: number =\n    if (true) {\n      1\n    } else {\n      2\n    }\n  const values: number[] =\n    [1,\n     2]\n}";
    const parsed = parseDslSnapshot({ normalizedSource: source, sourceRevision: 1535 });
    expect(parsed.diagnostics).toEqual([]);
    expect(parsed.statements.filter(s => s.kind === "typedDeclaration").map(s => [s.line, s.endLine])).toEqual([[3, 8], [9, 11]]);
  });
});
