import { expect, it } from "vitest";
import { modifierPropertyAuthoringTokens } from "./dslModifierAuthoring";
import { scanDslNumericLiteralMetadata } from "./dslNumericLiteralMetadata";
import { createLogicalStatementSourceMap, physicalSpanForLogicalRange } from "./logicalStatementSourceMap";

it("#1831 maps Style number, unit, and separate option tokens across a continued property", () => {
  const source = "style S {\n  width: 1.5px(step: /* gap */\n    0.1),\n}";
  const map = createLogicalStatementSourceMap({ normalizedSource: source, sourceRevision: 1535 });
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
