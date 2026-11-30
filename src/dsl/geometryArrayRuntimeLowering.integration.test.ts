import { describe, expect, it } from "vitest";
import { compileDslDocument } from "@nuinuicad/nui-language";
import { parseDsl } from "@nuinuicad/nui-language";

const compile = (source: string) => {
  const parsed = parseDsl(source);
  return compileDslDocument(source, {
    preparsed: parsed,
    assignedStatementIds: new Map(parsed.statements.map((_, index) => [index, `array-runtime:${index}`]))
  });
};

describe("geometry array runtime lowering", () => {
  it("lowers named line[] and path[] values only at existing line-list consumers", () => {
    const result = compile([
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 10, y: 0)",
      "line AB = segment(start: A, end: B)",
      "line BA = segment(start: B, end: A)",
      "const straight: line[] = [BA, AB, BA]",
      "const paths: path[] = straight",
      "line Offset = offset(sources: paths, distance: 1, side: @left, closed: false)"
    ].join("\n"));

    expect(result.diagnostics).toEqual([]);
    expect(result.document).not.toBeNull();
    const byName = new Map(result.document!.elements.map((element) => [element.name, element] as const));
    const ab = byName.get("AB")!;
    const ba = byName.get("BA")!;
    expect(byName.get("Offset")).toMatchObject({
      type: "offsetLine",
      baseLineIds: [ba.id, ab.id, ba.id]
    });
  });

  it("keeps point[] out of broad line-list consumers", () => {
    const result = compile([
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "const points: point[] = [A]",
      "line Offset = offset(sources: points, distance: 1, side: @left, closed: false)"
    ].join("\n"));

    expect(result.diagnostics.some((diagnostic) => diagnostic.severity === "error" || diagnostic.code === "invalid-source-reference")).toBe(true);
  });
  it("defers a typed dynamic collection and still rejects invalid named line-list operands", () => {
    const source = `nui 1
line A = segment(start: (0, 0), end: (50, 0))
const paths: path[] = if (true) { [A] } else { [] }
line Joined = join(paths: paths, closed: false)`;
    const valid = compile(source);
    expect(valid.diagnostics).toEqual([]);
    const joined = valid.document?.elements.find(element => element.name === "Joined");
    expect(joined).toBeDefined();
    expect(valid.moduleGeometryRuntime?.geometryInputTargetsByRuntimeElementId.get(joined!.id)?.get("pathIds"))
      .toMatchObject({ kind: "collectionValue", value: { kind: "if" } });
    for (const invalid of [
      source.replace("paths: paths", "paths: Missing").replace("[A]", "[Missing]"),
      source.replace("paths: path[]", "paths: point[]").replace("[A]", "[(0, 0)]"),
      source.replace("const paths: path[] = if (true) { [A] } else { [] }", "const paths: number = 3")
    ]) {
      const result = compile(invalid);
      expect(result.document).toBeNull();
      expect(result.diagnostics.some(diagnostic => diagnostic.severity === "error")).toBe(true);
    }
  });

  it.each(["Missing", "points"])("fails closed for an invalid pure Join paths operand (%s)", argument => {
    const source = `nui 1
const points: point[] = [(0, 0), (10, 0)]
const joined: path = join(paths: ${argument}, closed: false)`;
    const result = compile(source);
    expect(result.document).toBeNull();
    expect(result.diagnostics).toContainEqual(expect.objectContaining({
      severity: "error", code: "module-geometry-type-mismatch",
      presentation: { key: "diagnostic.module-geometry-type-mismatch", parameters: { target: "paths" } }
    }));
  });

});
