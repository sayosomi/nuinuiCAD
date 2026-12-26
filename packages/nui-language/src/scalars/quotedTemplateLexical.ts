/** Structural quote tokens shared by template cooking and the source-level
 * comment/nesting scanners. Escapes are recognized before interpolation,
 * while their validity and cooked value remain the literal scanner's job. */
export type QuotedTemplateState = { quote: "'" | '"'; inHole: boolean; innerQuote?: boolean; hadHole?: boolean; recoveringLiteral?: boolean };

export const quotedTemplateTokenAt = (
  source: string, index: number, state: QuotedTemplateState, end = source.length
): "escape" | "quote" | "newline" | "openHole" | "nestedHole" | "closeHole" | "innerQuote" | "ordinary" => {
  const char = source[index];
  if (char === "\\") return "escape";
  if (char === "\n" || char === "\r") return "newline";
  if (char === state.quote) return "quote";
  if (state.inHole && (char === "'" || char === '"')) return "innerQuote";
  if (char === "$" && index + 1 < end && source[index + 1] === "{") return state.inHole ? "nestedHole" : "openHole";
  if (char === "}" && state.inHole) return "closeHole";
  return "ordinary";
};
