import { expect, it } from "vitest";
import { compileDslDocument, parseDslSnapshot, queryDslFormatting } from "@nuinuicad/nui-language";

const compile = (rows: readonly string[]) => {
  const normalizedSource = ["nui 1", ...rows].join("\n");
  const sourceRevision = 8;
  const preparsed = parseDslSnapshot({ normalizedSource, sourceRevision }, true);
  return compileDslDocument(normalizedSource, {
    sourceRevision, preparsed, stagedRootScalarReferenceRoles: true,
    assignedStatementIds: new Map(preparsed.statements.map((_, index) => [index, `source:${index}`]))
  });
};

const straight = "line Target = segment(start: (0,0), end: (10,0))";
const curve = "curve Target = bezier(start: (0,0), end: (10,0), startAngle: 0, startLength: 2, endAngle: 180, endLength: 2)";
const arc = "arc Target = arc(center: (0,0), radius: 5, start: 0, end: 90)";
const path = "path Target = from(source: Back)";
const point = "point Target = coordinate(x: 0, y: 0)";

it.each([
  { shape: "straight", declaration: straight, strict: true },
  { shape: "curve", declaration: curve, strict: false },
  { shape: "arc", declaration: arc, strict: false },
  { shape: "path", declaration: path, strict: false },
  { shape: "point", declaration: point, strict: false }
])("matches existing strict line and broad path compatibility for $shape", ({ declaration, strict, shape }) => {
  for (const spelling of ["Target", "module::Target"]) {
    for (const type of ["line", "path"] as const) {
      const outcome = compile([
        `module Receiver(source: ${type}) {`,
        `${type} Echo = from(source: source)`, "}",
        "module Shape() {",
        ...(shape === "path" ? ["line Back = polyline(points: [(0,0),(10,0),(10,3)], closed: false)"] : []),
        declaration,
        "group Near {", "group Deep {",
        `instance Read = Receiver(source: ${spelling})`, "}", "}", "}",
        "instance Draw = Shape()"
      ]);
      if (type === "line" ? strict : shape !== "point") {
        expect(outcome.diagnostics).toEqual([]);
        expect(outcome.document).not.toBeNull();
      } else {
        expect(outcome.document).toBeNull();
        expect(outcome.diagnostics).toEqual(expect.arrayContaining([
          expect.objectContaining({ code: "module-geometry-type-mismatch", severity: "error" })
        ]));
      }
    }
  }
});

it("does not capture a nearer line that would introduce a dependency cycle", () => {
  const fixture = (reference: string) => [
    "module Shape() {", curve, "group G {", "group Deep {",
    "line Target = segment(start: Crossing, end: (5, 10))", "line Axis = segment(start: (5,-5), end: (5,5))",
    `point Crossing = intersection(line1: ${reference}, line2: Axis, index: 0, extensions: false)`,
    "}", "}", "}", "instance Draw = Shape()"
  ];
  const qualified = compile(fixture("module::Target"));
  expect(qualified.diagnostics).toEqual([]);
  expect(qualified.document).not.toBeNull();
  const bare = compile(fixture("Target"));
  expect(bare.diagnostics).toEqual(expect.arrayContaining([
    expect.objectContaining({ code: expect.stringMatching(/cycl/), severity: "error" })
  ]));
  expect(bare.document).toBeNull();
});

it.each([
  "module::Target#start", "module::Target.unknown", "module::Target#unknown", "module::Target[1 + 1]",
  "module::Group::Target", "module::Copy.Part"
])("rejects the unsupported whole-geometry spelling %s", (spelling) => {
  const outcome = compile([
    "module Shape() {", straight,
    "group Group {", straight, "}",
    "transformCopy Copy(startPoint: (0,0), endPoint: (0,5), parts: [Part: Target])",
    `path Use = from(source: ${spelling})`, "}", "instance Draw = Shape()"
  ]);
  expect(outcome.document).toBeNull();
  expect(outcome.diagnostics).toEqual(expect.arrayContaining([
    expect.objectContaining({ code: "module-body-root-requires-whole-geometry", severity: "error" })
  ]));
});

it("keeps the qualifier through formatting and rejects a non-drawable const target", () => {
  const rows = ["module Shape() {", curve, "path P = from(source: module::Target)", "export { Curve: module::Target }", "}"];
  const normalizedSource = ["nui 1", ...rows].join("\n");
  const edits = queryDslFormatting({ normalizedSource, options: { tabSize: 2, insertSpaces: true } });
  const formatted = [...edits].sort((a, b) => b.range.from - a.range.from)
    .reduce((text, { range, newText }) => text.slice(0, range.from) + newText + text.slice(range.to), normalizedSource);
  expect(formatted.match(/module::Target/g)).toHaveLength(2);
  expect(compileDslDocument(formatted).diagnostics).toEqual([]);
  const invalid = compile(["module Shape() {", "const Target: line = segment(start: (0,0), end: (10,0))",
    "path P = from(source: module::Target)", "}", "instance Draw = Shape()"]);
  expect(invalid.diagnostics).toEqual(expect.arrayContaining([
    expect.objectContaining({ code: "module-body-geometry-not-found", severity: "error" })
  ]));
  expect(invalid.document).toBeNull();
});
it("keeps the existing #2711 point operand inside Module control flow", () => {
  const result = compile([
    "module Shape() {", "point Top = coordinate(x: 1, y: 2)",
    "if (true) {", "point Dot = offset(from: module::Top, dx: 1, dy: 2)", "}", "}", "instance Draw = Shape()"
  ]);
  expect(result.diagnostics).toEqual([]);
  expect(result.document).not.toBeNull();
});

it.each(["if (true) {", "for i in range(min: 0, max: 1, step: 1) {"])(
  "does not introduce a whole-curve root operand inside %s", control => {
    const result = compile(["module Shape() {", curve, control, "path Use = from(source: module::Target)", "}", "}",
      "instance Draw = Shape()"]);
    expect(result.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "module-body-root-requires-static-group", severity: "error" })
    ]));
    expect(result.document).toBeNull();
  }
);

it.each([false, true])("rejects a curve operand outside any defining Module (Example=%s)", inExample => {
  const operand = "path Read = from(source: module::Target)";
  const rows = [curve, ...(inExample ? ["example {", operand, "}"] : [operand])];
  const source = ["nui 1", ...rows].join("\n");
  const prefix = source.indexOf("module::");
  const result = compile(rows);
  expect(result.document).toBeNull();
  expect(result.diagnostics).toEqual(expect.arrayContaining([
    expect.objectContaining({
      code: "module-body-root-outside-module", severity: "error",
      physicalSpan: expect.objectContaining({ segments: [{ from: prefix, to: prefix + "module::".length }] })
    })
  ]));
});

it("does not make the Module root a scalar geometry property lookup", () => {
  const result = compile(["module Shape() {", curve,
    "const Measured: number = module::Target#length", "}",
    "instance Draw = Shape()"]);
  expect(result.document).toBeNull();
  expect(result.diagnostics.some(item => item.severity === "error")).toBe(true);
});
