import { describe, expect, it } from "vitest";
import { compileDslDocument } from "@nuinuicad/nui-language";
import { parseDslSnapshot } from "@nuinuicad/nui-language";
import { propertyBindingOccurrenceKey } from "@nuinuicad/nui-language";

const compileAuthored = (source: string, options?: Parameters<typeof compileDslDocument>[1]) =>
  compileDslDocument(source, { ...options, stagedRootScalarReferenceRoles: true });

const errorsOf = (source: string) =>
  compileAuthored(source).diagnostics.filter((diagnostic) => diagnostic.severity === "error");

const assignedStatementIds = (source: string) =>
  new Map(parseDslSnapshot({ normalizedSource: source, sourceRevision: 0 }, true).statements.map((_, index) => [index, `test:${index}`]));

describe("nui 1 element-property reference spelling", () => {
  it("accepts a bare geometry property in a coordinate() numeric attribute", () => {
    const source = [
      "nui 1",
      "line AB = segment(start: (0, 0), end: (10, 0))",
      "point C = coordinate(x: AB#length, y: 0)"
    ].join("\n");
    const result = compileAuthored(source);
    expect(result.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(result.document).not.toBeNull();
    const point = result.document!.elements.find((element) => element.name === "C" && element.type === "freePoint");
    expect(point).toMatchObject({ x: { kind: "expression", expression: expect.stringContaining("length") } });
  });

  it("rejects a marked Element#property reference in a number attribute", () => {
    const source = [
      "nui 1",
      "line AB = segment(start: (0, 0), end: (10, 0))",
      "point C = coordinate(x: @AB#length, y: 0)"
    ].join("\n");
    const errors = errorsOf(source);
    expect(errors).toHaveLength(1);
    expect(errors[0].code).toBe("invalid-source-reference");
    expect(errors[0].message).toContain("@AB#length");
  });

  it("rejects a marked reference in a conditional condition", () => {
    const source = [
      "nui 1",
      "line AB = segment(start: (0, 0), end: (10, 0))",
      "if (@AB#length > 0) {",
      "  point C = coordinate(x: 0, y: 0)",
      "}"
    ].join("\n");
    const errors = errorsOf(source);
    expect(errors.some((error) => error.code === "invalid-source-reference")).toBe(true);
  });

  it("accepts a bare property reference in a conditional condition", () => {
    const source = [
      "nui 1",
      "line AB = segment(start: (0, 0), end: (10, 0))",
      "if (AB#length > 0) {",
      "  point C = coordinate(x: 0, y: 0)",
      "}"
    ].join("\n");
    const errors = errorsOf(source);
    expect(errors).toEqual([]);
  });

  it("accepts a geometry property reference in a const number initializer", () => {
    const source = [
      "nui 1",
      "line AB = segment(start: (0, 0), end: (10, 0))",
      "const x: number = AB#length"
    ].join("\n");
    const errors = compileAuthored(source, { assignedStatementIds: new Map([[2, "test:x"]]) }).diagnostics.filter(
      (diagnostic) => diagnostic.severity === "error"
    );
    expect(errors).toEqual([]);
  });

  it("accepts a geometry property reference in a const initializer", () => {
    const source = [
      "nui 1",
      "line AB = segment(start: (0, 0), end: (10, 0))",
      "const x: number = AB#length"
    ].join("\n");
    const errors = compileAuthored(source, { assignedStatementIds: new Map([[2, "test:x"]]) }).diagnostics.filter(
      (diagnostic) => diagnostic.severity === "error"
    );
    expect(errors).toEqual([]);
  });

  it("accepts proven intermediate Bezier handle properties and rejects unsupported indexes or names", () => {
    const base = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 20, y: 0)",
      "point C = coordinate(x: 10, y: 10)",
      "curve Curve = bezier(start: A, end: B, startAngle: 0, startLength: 5, endAngle: 180, endLength: 5, intermediates: [knot(point: C, angle: 45, incoming: 5, outgoing: 5)])"
    ];
    for (const property of [
      "x",
      "y",
      "incomingHandleAngleDeg",
      "incomingHandleLength",
      "outgoingHandleAngleDeg",
      "outgoingHandleLength"
    ]) {
      const source = [...base, `const value: number = Curve#intermediatePoints[1]#${property}`].join("\n");
      expect(
        compileAuthored(source, { assignedStatementIds: assignedStatementIds(source) }).diagnostics
          .filter((diagnostic) => diagnostic.severity === "error"),
        property
      ).toEqual([]);
    }

    const invalidIndex = [...base, "const value: number = Curve#intermediatePoints[2]#x"].join("\n");
    expect(compileAuthored(invalidIndex, { assignedStatementIds: assignedStatementIds(invalidIndex) }).diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "geometry-property-invalid" })
    ]));
    const invalidProperty = [...base, "const value: number = Curve#intermediatePoints[1]#tangentAngleDeg"].join("\n");
    expect(compileAuthored(invalidProperty, { assignedStatementIds: assignedStatementIds(invalidProperty) }).diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "geometry-property-invalid" })
    ]));
  });

  it("accepts scoped geometry properties in const and let initializers", () => {
    const oneLevel = [
      "nui 1",
      "namespace G {",
      "  line AB = segment(start: (0, 0), end: (10, 0))",
      "}",
      "const x: number = G::AB#length"
    ].join("\n");
    const nested = [
      "nui 1",
      "namespace G {",
      "  namespace H {",
      "    line AB = segment(start: (0, 0), end: (10, 0))",
      "  }",
      "}",
      "const x: number = G::H::AB#length"
    ].join("\n");

    expect(compileAuthored(oneLevel, { assignedStatementIds: assignedStatementIds(oneLevel) }).diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(compileAuthored(nested, { assignedStatementIds: assignedStatementIds(nested) }).diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
  });

  it("accepts a scoped reference without a geometry property at the frontend boundary", () => {
    const source = ["nui 1", "const x: number = G::AB"].join("\n");
    const errors = compileAuthored(source, { assignedStatementIds: assignedStatementIds(source) }).diagnostics.filter(
      (diagnostic) => diagnostic.severity === "error"
    );
    expect(errors).toEqual([]);
  });

  it("keeps unresolved scoped paths as precise geometry-property diagnostics", () => {
    const source = ["nui 1", "const x: number = G::Missing#length"].join("\n");
    const error = compileAuthored(source, { assignedStatementIds: assignedStatementIds(source) }).diagnostics.find(
      (diagnostic) => diagnostic.severity === "error" && diagnostic.code === "geometry-property-invalid"
    );
    expect(error).toMatchObject({ code: "geometry-property-invalid", column: source.split("\n")[1].indexOf("G") + 1 });
    const segment = error?.physicalSpan?.segments[0];
    expect(segment && source.slice(segment.from, segment.to)).toBe("G::Missing");
  });

  it("compiles public choice geometry properties through declarations and equality", () => {
    const source = [
      "nui 1",
      "arc A = arc(center: (0, 0), radius: 40, start: 15, end: 155, direction: @clockwise)",
      "const direction: choice(counterclockwise, clockwise) = A#direction",
      "const isClockwise: boolean = A#direction == @clockwise",
      "if (A#direction == @clockwise) {",
      "  point Marker = coordinate(x: 0, y: 0)",
      "}",
      "const copied: choice(counterclockwise, clockwise) = A#direction"
    ].join("\n");
    const result = compileAuthored(source, { assignedStatementIds: assignedStatementIds(source) });
    expect(result.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(result.scalarProgram).toBeDefined();
  });

  it("carries an exact non-arc choice geometry property into a compatible property binding", () => {
    const source = [
      "nui 1",
      "const _unused: number = 0",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 10, y: 0)",
      "line Base = segment(start: A, end: B)",
      "line Off = offset(sources: [Base], distance: 10, side: @right, closed: false, suppressTrimWarnings: false)",
      "line Off2 = offset(sources: [Base], distance: 20, side: Off#side, closed: false, suppressTrimWarnings: false)"
    ].join("\n");
    const result = compileAuthored(source, { assignedStatementIds: assignedStatementIds(source) });
    expect(result.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(result.propertyBindings?.get(propertyBindingOccurrenceKey(6, "side"))).toMatchObject({
      kind: "expression",
      type: { kind: "choice", options: ["right", "left"] },
      expression: {
        kind: "geometryProperty",
        property: "side",
        targetSourceOrder: 5,
        type: { kind: "choice", options: ["right", "left"] }
      }
    });
  });

  it("rejects a choice geometry property in a number-only property context", () => {
    const source = [
      "nui 1",
      "arc A = arc(center: (0, 0), radius: 40, start: 15, end: 155, direction: @clockwise)",
      "point P = coordinate(x: A#direction, y: 0)"
    ].join("\n");
    const errors = errorsOf(source);
    expect(errors.some((error) => error.message.includes("choice"))).toBe(true);
  });

  it("reports an unknown typed geometry property target at compile time", () => {
    const source = ["nui 1", "const x: number = Missing#length"].join("\n");
    const errors = compileAuthored(source, { assignedStatementIds: new Map([[1, "test:x"]]) }).diagnostics.filter(
      (diagnostic) => diagnostic.severity === "error"
    );
    expect(errors.map(error => error.code)).toEqual(["scalar-type-mismatch", "geometry-property-invalid"]);
    const segment = errors[1].physicalSpan?.segments[0];
    expect(segment && source.slice(segment.from, segment.to)).toBe("Missing");
  });

  it("reports an unknown typed geometry property at compile time", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "const x: number = A#notAProperty"
    ].join("\n");
    const errors = compileAuthored(source, { assignedStatementIds: new Map([[2, "test:x"]]) }).diagnostics.filter(
      (diagnostic) => diagnostic.severity === "error"
    );
    expect(errors.map(error => error.code)).toEqual(["scalar-type-mismatch", "geometry-property-invalid"]);
    const segment = errors[1].physicalSpan?.segments[0];
    expect(segment && source.slice(segment.from, segment.to)).toBe("notAProperty");
  });

  it("accepts the same bare spelling in a typed initializer", () => {
    const source = [
      "nui 1",
      "line AB = segment(start: (0, 0), end: (10, 0))",
      "const x: number = AB#length"
    ].join("\n");
    const errors = compileAuthored(source, { assignedStatementIds: new Map([[2, "test:x"]]) }).diagnostics.filter(
      (diagnostic) => diagnostic.severity === "error"
    );
    expect(errors).toEqual([]);
  });

  it("returns no document for a marked geometry property", () => {
    const source = [
      "nui 1",
      "line AB = segment(start: (0, 0), end: (10, 0))",
      "point C = coordinate(x: @AB#length, y: 0)"
    ].join("\n");
    expect(compileAuthored(source).document).toBeNull();
  });

  it.each([
    "line Q = segment(start: (A#x + @width, 0), end: (1, 0))",
    "move L(from: (0, 0), to: (A#x + @width, 0))"
  ])("typechecks a marked name in a nested numeric input without scalar declarations: %s", statement => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 2, y: 0)",
      "line L = segment(start: (0, 0), end: (10, 0))",
      statement
    ].join("\n");
    const compiled = compileAuthored(source);
    expect(compiled.document).toBeNull();
    const error = compiled.diagnostics.find(diagnostic => diagnostic.code === "invalid-choice-literal");
    const range = error?.physicalSpan?.segments[0];
    expect(range && source.slice(range.from, range.to)).toBe("@width");
    expect(errorsOf(source.replace("@width", "1"))).toEqual([]);
  });
});
