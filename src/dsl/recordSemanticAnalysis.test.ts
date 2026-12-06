import { describe, expect, it } from "vitest";
import { parseDsl } from "@nuinuicad/nui-language";
import { buildSourceLexicalNamespaceIndex } from "@nuinuicad/nui-language";

const analyze = (source: string) => {
  const parsed = parseDsl(source);
  const stableIds = new Map(parsed.statements.map((_, index) => [index, `stable-${index}`]));
  const namespace = buildSourceLexicalNamespaceIndex(parsed.statements, stableIds);
  return { parsed, stableIds, namespace, records: namespace.recordSemanticAnalysis! };
};

describe("record nominal semantic analysis", () => {
  it("#1659 separates readonly computed identities from constructor inputs", () => {
    const { parsed, records, namespace } = analyze([
      "nui 1",
      "record Seam(wide: number) { const notch: number = self.wide + 5 }",
      "const ok: Seam = Seam(wide: 7)",
      "const bad: Seam = Seam(wide: 7, notch: 99)"
    ].join("\n"));
    expect(parsed.diagnostics).toEqual([]);
    const definition = records.definitionsByStatementId.get("stable-1");
    expect(definition?.fields.map(field => field.name)).toEqual(["wide"]);
    expect(definition?.computedFields?.map(field => [field.name, field.identity.fieldIndex])).toEqual([["notch", 1]]);
    expect(namespace.diagnostics.map(diagnostic => diagnostic.code)).toEqual(["record-constructor-readonly-field"]);
  });

  it("derives nominal record/field/value identities and preserves declaration field order", () => {
    const { parsed, records, namespace } = analyze([
      "nui 1",
      "record Pair(left: number, right: string)",
      'const pair: Pair = Pair(right: "R", left: 1)'
    ].join("\n"));

    expect(parsed.diagnostics).toEqual([]);
    expect(namespace.diagnostics).toEqual([]);
    const definition = records.definitionsByStatementId.get("stable-1");
    expect(definition?.fields.map((field) => ({
      name: field.name,
      identity: field.identity,
      type: field.type.kind
    }))).toEqual([
      { name: "left", identity: { recordStatementId: "stable-1", fieldIndex: 0 }, type: "number" },
      { name: "right", identity: { recordStatementId: "stable-1", fieldIndex: 1 }, type: "string" }
    ]);

    const value = records.valuesByStatementId.get("stable-2");
    expect(value).toMatchObject({
      statementId: "stable-2",
      typeIdentity: "stable-1",
      constructor: { targetTypeIdentity: "stable-1" }
    });
    expect(value?.constructor?.fields.map((field) => field.fieldName)).toEqual(["left", "right"]);
    expect(value?.constructor?.fields.map((field) => field.expectedType.kind)).toEqual(["number", "string"]);
  });

  it("materializes omitted optional constructor fields as ordinary none values", () => {
    const { records, namespace } = analyze([
      "nui 1",
      "record Piece(name: string, note: string?, outline: path?, marks: number[]?)",
      'const a: Piece = Piece(name: "body")',
      'const b: Piece = Piece(name: "body", note: none)'
    ].join("\n"));
    expect(namespace.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    const omitted = records.valuesByStatementId.get("stable-2")?.constructor;
    const explicit = records.valuesByStatementId.get("stable-3")?.constructor;
    expect(omitted?.fields.map((field) => [field.fieldName, field.value])).toEqual([
      ["name", '"body"'],
      ["note", "none"],
      ["outline", "none"],
      ["marks", "none"]
    ]);
    expect(explicit?.fields.find((field) => field.fieldName === "note")?.value).toBe("none");
    expect(namespace.diagnostics.some((diagnostic) => diagnostic.code === "record-constructor-missing-field")).toBe(false);
  });

  it("still requires omitted non-optional fields", () => {
    const { namespace } = analyze([
      "nui 1",
      "record Piece(name: string, note: string?)",
      'const bad: Piece = Piece(note: "hello")'
    ].join("\n"));
    expect(namespace.diagnostics.map((diagnostic) => diagnostic.code)).toContain("record-constructor-missing-field");
  });

  it("keeps geometry, collection, and nested record field identities nominal", () => {
    const { records, namespace } = analyze([
      "nui 1",
      "record Metadata(label: string)",
      "record Piece(outline: path, points: point[], metadata: Metadata)",
      'const piece: Piece = Piece(outline: outline, points: [origin], metadata: Metadata(label: "body"))'
    ].join("\n"));

    expect(namespace.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    const piece = records.definitionsByStatementId.get("stable-2")!;
    expect(piece.fields.map((field) => field.type)).toEqual([
      { kind: "path" },
      { kind: "array", elementType: { kind: "point" } },
      { kind: "record", name: "Metadata", identity: "stable-1" }
    ]);
  });

  it("preserves nominal identity through optional and array record field wrappers", () => {
    const { records, namespace } = analyze([
      "nui 1",
      "record Inner(x: number)",
      "record Box(inner: Inner?, related: Inner?[], collection: Inner[]?)"
    ].join("\n"));

    expect(namespace.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    const fields = records.definitionsByStatementId.get("stable-2")?.fields;
    expect(fields?.find((field) => field.name === "inner")?.type).toEqual({
      kind: "optional",
      valueType: { kind: "record", name: "Inner", identity: "stable-1" }
    });
    expect(fields?.find((field) => field.name === "related")?.type).toEqual({
      kind: "array",
      elementType: {
        kind: "optional",
        valueType: { kind: "record", name: "Inner", identity: "stable-1" }
      }
    });
    expect(fields?.find((field) => field.name === "collection")?.type).toEqual({
      kind: "optional",
      valueType: {
        kind: "array",
        elementType: { kind: "record", name: "Inner", identity: "stable-1" }
      }
    });
  });

  it("resolves record type and constructor names declared later", () => {
    const { namespace } = analyze([
      "nui 1",
      "const before: Later = Later(value: 1)",
      "record Later(value: number)"
    ].join("\n"));

    expect(namespace.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
  });

  it("validates constructor named arguments and nominal constructor type", () => {
    const { namespace } = analyze([
      "nui 1",
      "record A(x: number, y: string)",
      "record B(x: number)",
      "const bad: A = B(x: 1, x: 2, extra: 3)"
    ].join("\n"));
    const codes = namespace.diagnostics.map((diagnostic) => diagnostic.code);

    expect(codes).toEqual(expect.arrayContaining([
      "record-nominal-type-mismatch",
      "record-constructor-duplicate-field",
      "record-constructor-unknown-field"
    ]));
    expect(namespace.diagnostics.filter((diagnostic) => diagnostic.code === "record-constructor-missing-field")).toHaveLength(0);
  });

  it("accepts same-type whole-record references and rejects cross-nominal aliases", () => {
    const { records, namespace } = analyze([
      "nui 1",
      "record A(x: number)",
      "record B(x: number)",
      "const a: A = A(x: 1)",
      "const same: A = a",
      "const b: B = B(x: 2)",
      "const bad: A = b"
    ].join("\n"));

    expect(records.valuesByStatementId.get("stable-4")?.reference).toMatchObject({
      name: "a",
      targetTypeIdentity: "stable-1"
    });
    expect(namespace.diagnostics.filter((diagnostic) => diagnostic.code === "record-nominal-type-mismatch")).toHaveLength(1);
  });

  it("retains the structured coalesce record type mismatch identity and fallback", () => {
    const { namespace } = analyze([
      "nui 1",
      "record Pair(value: number)",
      "record Other(value: number)",
      "const maybe: Pair? = none",
      "const other: Other = Other(value: 1)",
      "const bad: Pair = maybe ?? other"
    ].join("\n"));
    const diagnostic = namespace.diagnostics.find((item) => item.code === "coalesce-type-mismatch");

    expect(diagnostic).toMatchObject({
      code: "coalesce-type-mismatch",
      presentation: { key: "diagnostic.coalesce-type-mismatch" },
      message: "?? の record operands は optional な同一 nominal record 型と、その underlying record 型である必要があります。"
    });
  });

  it("keeps whole records out of the scalar lexical catalog", () => {
    const { namespace } = analyze([
      "nui 1",
      "record Pair(x: number)",
      "const pair: Pair = Pair(x: 1)"
    ].join("\n"));
    const codes = namespace.diagnostics.map((diagnostic) => diagnostic.code);

    expect(codes).not.toEqual(expect.arrayContaining(["record-let-unsupported", "record-set-unsupported"]));
    expect(namespace.allDeclarations.find((declaration) => declaration.name === "pair")?.kind).toBe("recordValue");
    expect(namespace.scopeIndex.allDeclarations.map((declaration) => declaration.name)).not.toContain("pair");
  });

  it("assigns Module record parameter identity and permits same-type whole-record parameter references", () => {
    const { records, namespace } = analyze([
      "nui 1",
      "record Pair(x: number)",
      "module Copy(input: Pair) {",
      "  const copy: Pair = input",
      "}"
    ].join("\n"));

    expect(namespace.diagnostics).toEqual([]);
    expect(records.moduleParameters).toEqual([
      expect.objectContaining({
        definitionStatementId: "stable-2",
        parameterIndex: 0,
        name: "input",
        typeIdentity: "stable-1"
      })
    ]);
    expect(records.valuesByStatementId.get("stable-3")?.reference).toMatchObject({
      name: "input",
      targetTypeIdentity: "stable-1"
    });
  });

  it("lets a visible local declaration shadow a record Module parameter", () => {
    const { records, namespace } = analyze([
      "nui 1",
      "record Pair(x: number)",
      "module Copy(input: Pair) {",
      "  const input: number = 1",
      "  const copy: Pair = input",
      "  const other: number = 2",
      "}"
    ].join("\n"));

    expect(namespace.diagnostics.map((diagnostic) => diagnostic.code)).toContain("record-reference-not-record");
    expect(records.valuesByStatementId.get("stable-4")?.reference).toMatchObject({
      name: "input",
      targetTypeIdentity: null
    });
  });

  it("keeps a later same-scope local distinct from a record Module parameter", () => {
    const { records, namespace } = analyze([
      "nui 1",
      "record Pair(x: number)",
      "module Copy(input: Pair) {",
      "  const copy: Pair = input",
      "  const input: number = 1",
      "}"
    ].join("\n"));

    expect(namespace.diagnostics.filter((diagnostic) => diagnostic.code?.startsWith("record-reference"))).toHaveLength(1);
    expect(records.valuesByStatementId.get("stable-3")?.reference).toMatchObject({
      name: "input",
      targetTypeIdentity: null
    });
  });
});
