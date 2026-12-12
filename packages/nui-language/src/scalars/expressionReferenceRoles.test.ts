import { describe, expect, it } from "vitest";
import { tokenizeScalarExpression } from "./expressionTokenizer";

const tokenize = (source: string, start = 0, end = source.length) =>
  tokenizeScalarExpression(source, { start, end }, { rolePostfix: true });

describe("#2320 scalar reference token roles", () => {
  it("preserves namespace, member and geometry markers separately at absolute source offsets", () => {
    const source = "xx::G::part.upper#start#x+1.5;";
    const result = tokenize(source, 2, source.length - 1);
    expect(result.error).toBeNull();
    expect(result.tokens.slice(0, 4)).toEqual([
      { kind: "reference", name: "::G::part", nameSpan: { start: 2, end: 11 }, span: { start: 2, end: 11 } },
      { kind: "rolePostfixProperty", role: "member", optional: false, property: "upper",
        operatorSpan: { start: 11, end: 12 }, propertySpan: { start: 12, end: 17 }, span: { start: 11, end: 17 } },
      { kind: "rolePostfixProperty", role: "geometry", optional: false, property: "start",
        operatorSpan: { start: 17, end: 18 }, propertySpan: { start: 18, end: 23 }, span: { start: 17, end: 23 } },
      { kind: "rolePostfixProperty", role: "geometry", optional: false, property: "x",
        operatorSpan: { start: 23, end: 24 }, propertySpan: { start: 24, end: 25 }, span: { start: 23, end: 25 } }
    ]);
    expect(result.tokens.slice(4)).toMatchObject([{ kind: "operator", value: "+" }, { kind: "literal", literal: { value: 1.5 } }]);
  });

  it("retains complete nested indices, optional operators and coalesce without flattening them", () => {
    const source = "items[indices[i]].edge?#intermediatePoints[1]?#x ?? .5";
    const result = tokenize(source);
    expect(result.error).toBeNull();
    expect(result.tokens.map(token => token.kind === "rolePostfixProperty"
      ? source.slice(token.operatorSpan.start, token.propertySpan.end) : token.kind)).toEqual([
      "reference", "leftBracket", "reference", "leftBracket", "reference", "rightBracket", "rightBracket",
      ".edge", "?#intermediatePoints", "leftBracket", "literal", "rightBracket", "?#x", "operator", "literal"
    ]);
    expect(result.tokens.at(-2)).toMatchObject({ kind: "operator", value: "??" });
    expect(result.tokens.at(-1)).toMatchObject({ kind: "literal", literal: { value: 0.5 } });
  });

  it("uses the shared postfix grammar after grouped receivers and not in a choice or a color-like operand", () => {
    const source = "(R?.outline)?#length ?? @fallback";
    const result = tokenize(source);
    expect(result.error).toBeNull();
    expect(result.tokens.filter(token => token.kind === "rolePostfixProperty")).toMatchObject([
      { role: "member", optional: true, property: "outline" },
      { role: "geometry", optional: true, property: "length" }
    ]);
    expect(result.tokens.at(-1)).toMatchObject({ kind: "literal", choiceMarker: true, literal: { raw: "fallback" } });
    expect(tokenize("#aabbcc").error).not.toBeNull();
    expect(tokenize("P + #aabbcc").error).not.toBeNull();
    expect(tokenize("P#").error?.span).toEqual({ start: 1, end: 2 });
  });
});

it.each([["R", "?."], ["(R)", "?."], ["L", "?#"], ["(L)", "?#"]] as const)(
  "keeps the exact marker and name offsets after receiver trivia: %s %s",
  (receiver, marker) => {
    const source = `${receiver} \t${marker}width ?? 0`;
    const start = source.indexOf(marker);
    const result = tokenize(source);
    expect(result.error).toBeNull();
    expect(result.tokens.find(token => token.kind === "rolePostfixProperty")).toMatchObject({
      role: marker === "?." ? "member" : "geometry", optional: true, property: "width",
      operatorSpan: { start, end: start + 2 }, propertySpan: { start: start + 2, end: start + 7 }
    });
  }
);
