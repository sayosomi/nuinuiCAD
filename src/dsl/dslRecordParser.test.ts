import { describe, expect, it } from "vitest";
import { parseDsl, parseDslSnapshot } from "@nuinuicad/nui-language";
import { compileFreshCanonicalText } from "@nuinuicad/nui-language/document";
import { parseDslRecordDefinitionStatement } from "@nuinuicad/nui-language";

const spanText = (source: string, span: { start: number; end: number } | null) =>
  span ? source.slice(span.start, span.end) : null;

const physicalText = (
  source: string,
  span: { segments: readonly { from: number; to: number }[] } | null | undefined
) => span ? span.segments.map((segment) => source.slice(segment.from, segment.to)).join("") : null;

const extractDeclaration = (declaration: "extract" | "transformCopy", name: string, parts: string) =>
  declaration === "extract"
    ? `extract ${name}(source: L, parts: [${parts}])`
    : `transformCopy ${name}(startPoint: (0, 0), endPoint: (20, 0), parts: [${parts}])`;

const assertMemberOwners = (
  source: string,
  expected: readonly { head: string; declaration: "extract" | "transformCopy"; part: string; partIndex: number }[]
) => {
  const parsed = parseDslSnapshot({ normalizedSource: source, sourceRevision: 9 });
  const members = parsed.statements.filter((statement) => statement.kind === "element" && statement.extractPart);
  expect(members).toHaveLength(expected.length);

  for (const item of expected) {
    const memberIndex = parsed.statements.findIndex((statement) =>
      statement.kind === "element" && statement.extractPart?.declaration === item.declaration &&
      statement.extractPart.partIndex === item.partIndex && statement.name === item.part
    );
    const member = parsed.statements[memberIndex];
    expect(member?.kind).toBe("element");
    if (member?.kind !== "element" || !member.extractPart) throw new Error("extract member not parsed");
    const head = parsed.statements[member.extractPart.declarationIndex];

    expect(member.enclosing?.statementIndex).toBe(member.extractPart.declarationIndex);
    expect(member.enclosing?.branch).toBe("then");
    expect(member.extractPart).toMatchObject({ declaration: item.declaration, partIndex: item.partIndex });
    expect(head).toMatchObject({ kind: "extract", name: item.head, declaration: item.declaration });
    expect(physicalText(source, member.physicalSpan)).toBe(physicalText(source, head?.physicalSpan));
    expect(source.slice(member.documentRange.from, member.documentRange.to)).toBe(
      source.slice(head!.documentRange.from, head!.documentRange.to)
    );
  }
};

describe("record definition parser", () => {
  it("#1659 keeps computed fields inside the record and preserves their authored spans", () => {
    const source = [
      "nui 1",
      "record Seam(wide: number) {",
      "  // This expression is owned by Seam.",
      "  const notch: number = self.wide + 5",
      "  const double: number = self.notch * 2",
      "}",
      "const notch: number = 99"
    ].join("\n");
    const parsed = parseDslSnapshot({ normalizedSource: source, sourceRevision: 17 });
    expect(parsed.diagnostics).toEqual([]);
    const record = parsed.statements.find(statement => statement.kind === "recordDefinition");
    expect(record).toMatchObject({ name: "Seam", opensBlock: true, fields: [{ name: "wide" }] });
    if (record?.kind !== "recordDefinition") throw new Error("record omitted");
    expect(record.computedFields?.map(field => field.name)).toEqual(["notch", "double"]);
    expect(record.computedFields?.map(field => physicalText(source, field.payloadPhysicalSpans?.initializer)))
      .toEqual(["self.wide + 5", "self.notch * 2"]);
    expect(parsed.statements.filter(statement => statement.kind === "typedDeclaration").map(statement => statement.name))
      .toEqual(["notch"]);
  });

  it("#1659 projects an inline computed initializer to the original source", () => {
    const source = "nui 1\nrecord Seam(wide: number) { const notch: number = self.wide + 5 }";
    const parsed = parseDsl(source);
    expect(parsed.diagnostics).toEqual([]);
    const record = parsed.statements.find(statement => statement.kind === "recordDefinition");
    if (record?.kind !== "recordDefinition") throw new Error("record omitted");
    const member = record.computedFields?.[0];
    expect(member?.name).toBe("notch");
    expect(physicalText(source, member?.payloadPhysicalSpans?.initializer)).toBe("self.wide + 5");
  });

  it.each(["notch-1", "notch+1"])("#2178 rejects inline computed authored name %s at its physical span", name => {
    const source = `nui 1\nrecord Seam(wide: number) { const ${name}: number = self.wide + 5 }`;
    const parsed = parseDslSnapshot({ normalizedSource: source, sourceRevision: 17 });
    const diagnostic = parsed.diagnostics.find(item => item.code === "operator-in-identifier");
    expect(diagnostic?.severity).toBe("error");
    const start = source.indexOf(name);
    expect(diagnostic?.physicalSpan).toEqual({ sourceRevision: 17, segments: [{ from: start, to: start + name.length }] });
    expect(compileFreshCanonicalText(source).status).toBe("fatal");
  });

  it.each([
    ["const wide: number = 1", "record-field-duplicate"],
    ["const wrong: string = \"str\"", "record-body-invalid-statement"],
    ["point P = coordinate(x: 1, y: 2)", "record-body-invalid-statement"]
  ])("#1659 rejects incompatible body statement %s", (body, code) => {
    const parsed = parseDsl(`nui 1\nrecord Seam(wide: number) {\n  ${body}\n}`);
    expect(parsed.diagnostics.map(diagnostic => diagnostic.code)).toContain(code);
  });

  it.each(["extract", "transformCopy"] as const)(
    "keeps %s member declaration indexes aligned with their heads across root record positions",
    (declaration) => {
      const head = extractDeclaration(declaration, "E", "part: start..end");
      const noRecords = ["nui 1", "line L = segment(start: (0, 0), end: (10, 0))", head].join("\n");
      const oneBefore = ["nui 1", "record Settings(width: number)", "line L = segment(start: (0, 0), end: (10, 0))", head].join("\n");
      const twoBefore = [
        "nui 1",
        "record Settings(width: number)",
        "record Ease(value: number)",
        "line L = segment(start: (0, 0), end: (10, 0))",
        head
      ].join("\n");
      const trailing = ["nui 1", "line L = segment(start: (0, 0), end: (10, 0))", head, "record Settings(width: number)"].join("\n");

      for (const source of [noRecords, oneBefore, twoBefore, trailing]) {
        assertMemberOwners(source, [{ head: "E", declaration, part: "part", partIndex: 0 }]);
      }
    }
  );

  it("remaps both coexisting declarations when root records are inserted between them", () => {
    const source = [
      "nui 1",
      "line L = segment(start: (0, 0), end: (10, 0))",
      extractDeclaration("extract", "First", "part: start..end, upper: start..end"),
      "record Settings(width: number)",
      extractDeclaration("transformCopy", "Second", "part: L, duplicate: L")
    ].join("\n");

    assertMemberOwners(source, [
      { head: "First", declaration: "extract", part: "part", partIndex: 0 },
      { head: "First", declaration: "extract", part: "upper", partIndex: 1 },
      { head: "Second", declaration: "transformCopy", part: "part", partIndex: 0 },
      { head: "Second", declaration: "transformCopy", part: "duplicate", partIndex: 1 }
    ]);
  });

  it("preserves root record indexes for extract members inside legal Group and Module bodies", () => {
    const source = [
      "nui 1",
      "record Settings(width: number)",
      "line L = segment(start: (0, 0), end: (10, 0))",
      "namespace G {",
      "  extract InGroup(source: L, parts: [part: start..end])",
      "}",
      "module M() {",
      "  transformCopy InModule(startPoint: (20, 0), endPoint: (30, 0), parts: [part: L])",
      "}"
    ].join("\n");
    const parsed = parseDslSnapshot({ normalizedSource: source, sourceRevision: 10 });
    const groupIndex = parsed.statements.findIndex((statement) => statement.kind === "namespace" && statement.name === "G");
    const moduleIndex = parsed.statements.findIndex((statement) => statement.kind === "moduleDefinition" && statement.name === "M");

    assertMemberOwners(source, [
      { head: "InGroup", declaration: "extract", part: "part", partIndex: 0 },
      { head: "InModule", declaration: "transformCopy", part: "part", partIndex: 0 }
    ]);
    expect(parsed.statements.find((statement) => statement.kind === "extract" && statement.name === "InGroup")?.enclosing)
      .toMatchObject({ statementIndex: groupIndex, branch: "then" });
    expect(parsed.statements.find((statement) => statement.kind === "extract" && statement.name === "InModule")?.enclosing)
      .toMatchObject({ statementIndex: moduleIndex, branch: "then" });
  });

  it("parses required immutable value fields with exact logical spans", () => {
    const source = "record Measurements(bust: number, note: string, active: boolean)";
    const parsed = parseDslRecordDefinitionStatement(source);

    expect(parsed.diagnostics).toEqual([]);
    expect(parsed.statement?.name).toBe("Measurements");
    expect(spanText(source, parsed.statement?.nameSpan ?? null)).toBe("Measurements");
    expect(parsed.statement?.fields.map((field) => ({
      name: field.name,
      nameText: spanText(source, field.nameSpan),
      typeText: spanText(source, field.typeSpan),
      typeKind: field.type?.kind
    }))).toEqual([
      { name: "bust", nameText: "bust", typeText: "number", typeKind: "number" },
      { name: "note", nameText: "note", typeText: "string", typeKind: "string" },
      { name: "active", nameText: "active", typeText: "boolean", typeKind: "boolean" }
    ]);
  });

  it("accepts immutable geometry, collection, and nested-record fields while retaining optional/empty-default/duplicate rejection", () => {
    const parsed = parseDslRecordDefinitionStatement(
      "record Invalid(a?: number, b: number =, p: point, nested: Other, values: number[], a: string)"
    );
    const codes = parsed.diagnostics.map((diagnostic) => diagnostic.code);

    expect(codes).toEqual(expect.arrayContaining([
      "record-field-optional-unsupported",
      "record-field-missing-default",
      "record-field-duplicate"
    ]));
    expect(parsed.statement?.fields.filter((field) => field.type).map((field) => [field.name, field.type?.kind])).toEqual([
      ["a", "number"],
      ["b", "number"],
      ["p", "point"],
      ["nested", "record"],
      ["values", "array"],
      ["a", "string"]
    ]);
  });

  it("preserves the canonical nested immutable value type shape", () => {
    const parsed = parseDslRecordDefinitionStatement(
      "record Piece(outline: path, points: point[], metadata: Metadata)"
    );
    expect(parsed.diagnostics).toEqual([]);
    expect(parsed.statement?.fields.map((field) => field.type)).toEqual([
      { kind: "path" },
      { kind: "array", elementType: { kind: "point" } },
      { kind: "record", name: "Metadata" }
    ]);
  });

  it("projects multiline record name/field/type spans back to exact physical source", () => {
    const source = [
      "nui 1",
      "record Measurements(",
      "  bust: number,",
      "  note: string",
      ")"
    ].join("\n");
    const parsed = parseDsl(source);
    const record = parsed.statements.find((statement) => statement.kind === "recordDefinition");

    expect(parsed.diagnostics).toEqual([]);
    expect(record?.kind).toBe("recordDefinition");
    if (!record || record.kind !== "recordDefinition") throw new Error("record statement not parsed");
    expect(physicalText(source, record.namePhysicalSpan)).toBe("Measurements");
    expect(record.fields.map((field) => ({
      name: physicalText(source, field.namePhysicalSpan),
      type: physicalText(source, field.typePhysicalSpan)
    }))).toEqual([
      { name: "bust", type: "number" },
      { name: "note", type: "string" }
    ]);
  });

  it("preserves the logical and physical #1658 initializer spans, independent of the type", () => {
    const source = [
      "nui 1",
      "record Defaults(",
      "  width: number = max(1, 2),",
      '  text: string = "a=b",',
      "  fallback: number? = none,",
      "  required: number,",
      ")"
    ].join("\n");
    const parsed = parseDsl(source);
    const record = parsed.statements.find((statement) => statement.kind === "recordDefinition");
    if (!record) throw new Error("record statement not parsed");
    expect(parsed.diagnostics).toEqual([]);
    expect(record.fields.map((field) => [
      physicalText(source, field.typePhysicalSpan),
      field.defaultInitializer?.text ?? null,
      physicalText(source, field.defaultInitializer?.physicalSpan)
    ])).toEqual([
      ["number", "max(1, 2)", "max(1, 2)"],
      ["string", '"a=b"', '"a=b"'],
      ["number?", "none", "none"],
      ["number", null, null]
    ]);
  });

  it("keeps named record annotations separate from ScalarType in const and Module parameters", () => {
    const source = [
      "nui 1",
      "record Measurements(bust: number)",
      "const m: Measurements = Measurements(bust: 90)",
      "module Draft(input: Measurements) {",
      "}"
    ].join("\n");
    const parsed = parseDsl(source);
    const declaration = parsed.statements.find(
      (statement) => statement.kind === "typedDeclaration" && statement.name === "m"
    );
    const module = parsed.statements.find((statement) => statement.kind === "moduleDefinition");

    expect(parsed.diagnostics).toEqual([]);
    expect(declaration).toMatchObject({
      kind: "typedDeclaration",
      valueType: { kind: "record", name: "Measurements" }
    });
    expect(module?.kind).toBe("moduleDefinition");
    if (!module || module.kind !== "moduleDefinition") throw new Error("module statement not parsed");
    expect(module.parameters[0]).toMatchObject({
      type: null,
      recordTypeReference: { kind: "record", name: "Measurements" }
    });
  });
});
