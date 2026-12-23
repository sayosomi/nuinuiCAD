import { describe, expect, it } from "vitest";
import { createLogicalStatementSourceMap, physicalSpanForLogicalRange } from "./logicalStatementSourceMap";

const logicalMap = (source: string) => createLogicalStatementSourceMap({ normalizedSource: source, sourceRevision: 2560 });

describe("operator-leading continuation after a completed RHS", () => {
  it.each(["  ", "\t"])("accepts the exact owning indent %j and maps the operand to source", (indent) => {
    const source = ["nui 1", "namespace G {", indent + "const value: number =", indent + "  5", indent + "// comment",
      indent + "- other", indent + "const other: number = 3", "}"].join("\n");
    const map = logicalMap(source);
    const { statements } = map;
    const value = statements.find(s => s.logicalText.startsWith("const value:"))!;
    expect(value.logicalText).toBe("const value: number = 5 - other");
    expect(statements.some(s => s.logicalText === "const other: number = 3")).toBe(true);
    const start = value.logicalText.indexOf("other");
    const span = physicalSpanForLogicalRange(map, value, { start, end: start + "other".length });
    const physical = source.indexOf("other");
    expect(span?.segments).toEqual([{ from: physical, to: physical + "other".length }]);
  });

  it.each([" - 3", "\t- 3", "\n  - 3", "  /// not ordinary\n  - 3", "  !true", "  -", "  orElse"])(
    "does not absorb shallow, mismatched, separated, or invalid %j",
    (candidate) => {
      const source = ["nui 1", "namespace G {", "  const value: number = 5", candidate, "  const other: number = 3", "}"].join("\n");
      expect(logicalMap(source).statements.find(s => s.logicalText.startsWith("const value:"))?.logicalText).toBe("const value: number = 5");
      expect(logicalMap(source).statements.some(s => s.logicalText === "const other: number = 3")).toBe(true);
    }
  );
});
