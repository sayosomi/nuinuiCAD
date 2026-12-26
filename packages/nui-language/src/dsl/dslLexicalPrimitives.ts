/** Quote and symbolic-token primitives shared by Source and scalar scanners. */
export const quoteDslString = (value: string) =>
  `"${value
    .replace(/\\/g, "\\\\")
    .replace(/\n/g, "\\n")
    .replace(/\r/g, "\\r")
    .replace(/\t/g, "\\t")
    .replace(/"/g, "\\\"")}"`;

export const unquoteDslString = (value: string) => {
  const trimmed = value.trim();
  if (trimmed.length < 2) return trimmed;
  const quote = trimmed[0];
  if ((quote !== "\"" && quote !== "'") || trimmed.at(-1) !== quote) return trimmed;
  for (let index = 1; index < trimmed.length - 1; index += 1) {
    if (trimmed[index] === quote && trimmed[index - 1] !== "\\") return trimmed;
  }
  const source = trimmed.slice(1, -1);
  let result = "";
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (char !== "\\" || index === source.length - 1) {
      result += char;
      continue;
    }
    index += 1;
    const escaped = source[index];
    result +=
      escaped === "n" ? "\n" :
      escaped === "r" ? "\r" :
      escaped === "t" ? "\t" :
      escaped === "\\" || escaped === "\"" || escaped === "'" ? escaped :
      `\\${escaped}`;
  }
  return result;
};

/** Symbolic scalar operators delimit authored identifiers, never internal IDs. */
export const isDslSymbolicOperatorChar = (value: string): boolean =>
  value.length === 1 && "+-*/%^<>=!&|?".includes(value);

