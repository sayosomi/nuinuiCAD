import { describe, expect, it } from "vitest";
import { numericLiteralOptionCompletionContextAt } from "@nuinuicad/nui-language";
import { dslCompletionContextAt } from "@nuinuicad/nui-language";

const atEnd = (source: string) => numericLiteralOptionCompletionContextAt(source, source.length);

describe("numericLiteralOptionCompletionContextAt", () => {
  it("offers all settings immediately inside an incomplete literal annotation", () => {
    const source = "const width: number = 20(";
    expect(atEnd(source)).toEqual({ from: source.length, to: source.length, options: ["step", "min", "max"] });
  });

  it("replaces a partial key and excludes settings already present", () => {
    const source = "const width: number = 20(step: 5, m";
    expect(atEnd(source)).toEqual({ from: source.length - 1, to: source.length, options: ["min", "max"] });
  });

  it("offers only the remaining setting after a comma", () => {
    expect(atEnd("const width: number = 20(step: 5, min: 0, ")).toEqual({
      from: "const width: number = 20(step: 5, min: 0, ".length,
      to: "const width: number = 20(step: 5, min: 0, ".length,
      options: ["max"]
    });
  });

  it("stays inactive inside a value, initializer, non-number type, or after all settings", () => {
    expect(numericLiteralOptionCompletionContextAt("const width: number = 20(step: 5", "const width: number = 20(step: ".length)).toBeNull();
    expect(atEnd("const width: number = 20(step: 5) + 20")).toBeNull();
    expect(atEnd("const label: string = ")).toBeNull();
    expect(atEnd("const width: number = 20(step: 1, min: 0, max: 2")).toBeNull();
  });

  it("recognizes nested geometry and width suffixes, not legacy type options", () => {
    for (const source of ["point P = coordinate(x: 5(m", "width: 1.5px(m"]) {
      expect(dslCompletionContextAt(source, source.length)).toMatchObject({
        kind: "numericLiteralOption", options: ["step", "min", "max"], from: source.length - 1, to: source.length
      });
    }
    for (const source of ["const V: number(", "const V: number = pi(", 'const X: string = "5(', "point P = coordinate(x: ref5("]) {
      expect(atEnd(source)).toBeNull();
    }
  });

  it("gives an explicit suffix priority inside a conditional, Record, and authored template hole", () => {
    for (const source of [
      "if (5(m) < 10) {",
      "const V: R = R(width: 5(m))",
      'text T = label(text: "${5(m)}", anchor: none, size: 3)'
    ]) {
      const start = source.indexOf("(m") + 1;
      expect(dslCompletionContextAt(source, start + 1), source).toMatchObject({
        kind: "numericLiteralOption", options: ["step", "min", "max"], from: start, to: start + 1
      });
    }
    const quoted = 'text T = label(text: "inert 5(m)", anchor: none, size: 3)';
    expect(dslCompletionContextAt(quoted, quoted.indexOf("(m") + 2)?.kind).not.toBe("numericLiteralOption");
  });

  it("does not complete inside a trailing comment", () => {
    const source = "const width: number = 20( // settings";
    expect(dslCompletionContextAt(source, source.length)).toBeNull();
  });
});
