import { describe, expect, it } from "vitest";
import { AutomationDocument } from "@nuinuicad/nui-language/document";
import { analyzeDslLintDiagnostics, compileDslDocument, compileDslToElements, nuiDiagnosticsFor } from "@nuinuicad/nui-language";
import type { DslDiagnostic } from "@nuinuicad/nui-language";
import { compilerDiagnosticsForState, toCompilerDiagnostic } from "./compilerDiagnostics";
import {
  diagnosticTranslationCatalog,
  diagnosticMessageFor,
  diagnosticRelatedTextFor,
  diagnosticTextFor
} from "./diagnosticLocalization";
import { webviewPresentationFor } from "./webviewPresentationLocalization";
import { webviewDiagnosticTextFor } from "../../src/vscode/webviewPresentation";

const documentDiagnosticsFor = (source: string) => {
  const compiled = compileDslDocument(source);
  return nuiDiagnosticsFor(source, compiled.diagnostics, []);
};

const automationDiagnosticsFor = (source: string, authored?: true) => {
  const document = AutomationDocument.fromSource(source, authored);
  return compilerDiagnosticsForState(document.getSource(), document.getState());
};

const legacyCompilerDiagnosticsFor = (source: string) => {
  const compiled = compileDslToElements(source, {
    elements: [],
    mode: "document",
    majorVersion: 1
  });
  return nuiDiagnosticsFor(source, compiled.diagnostics, []);
};

it("#2320 tells the author how to spell a proven geometry endpoint (UX03)", () => {
  const source = [
    "nui 1", "point Base = coordinate(x: 0, y: 0)",
    "line Edge = segment(start: Base, end: (30, 0))",
    "point Mark = from(source: Edge.end)"
  ].join("\n");
  const rejected = automationDiagnosticsFor(source, true);
  expect(rejected).toContainEqual(expect.objectContaining({
    code: "invalid-source-reference",
    presentation: {
      key: "diagnostic.reference-separator-geometry-property",
      parameters: { reference: "Edge.end", correction: "Edge#end" }
    }
  }));
  const problem = rejected.find(entry => entry.presentation?.key === "diagnostic.reference-separator-geometry-property")!;
  expect(diagnosticTextFor(problem, "en")).toBe("Use '#' for geometry properties: Edge.end → Edge#end.");
  expect(diagnosticTextFor(problem, "ja-JP")).toBe("図形の属性には「#」を使います。Edge.end → Edge#end");
  expect(automationDiagnosticsFor(source.replace("Edge.end", "Edge#end"), true)).toEqual([]);
});

describe("#2320 reference separator guidance", () => {
  const basis = [
    "nui 1", "line Edge = segment(start: (0, 0), end: (30, 0))",
    "namespace Front {", "  line seam = segment(start: (0, 0), end: (15, 0))", "}",
    "module Ear() {", "  point Core = coordinate(x: 9, y: 3)",
    "  point Private = coordinate(x: 3, y: 4)", "  export { center: Core }", "}",
    "instance ear = Ear()", "extract Cut(source: Edge, parts: [Part: start..end])",
    "record Size(wide: number)", "const S: Size = Size(wide: 7)",
    "const Maybe: Size? = none", "const items: number[] = [7, 8]"
  ];
  const diagnose = (row: string) => automationDiagnosticsFor([...basis, row].join("\n"), true);
  it.each([
    ["const n: number = %s", "Edge.length", "Edge#length", "geometry-property", "geometry-property-invalid", 4, "."],
    ["point Mark = coordinate(x: %s, y: 0)", "Edge.length", "Edge#length", "geometry-property", "numeric-binding-unresolved", 4, "."],
    ["const n: number = %s", "Edge.start.x", "Edge#start#x", "geometry-property", "geometry-property-invalid", 4, "."],
    ["line mark = from(source: %s)", "Front.seam", "Front::seam", "namespace", "invalid-source-reference", 0, "Front"],
    ["point mark = from(source: %s)", "ear::center", "ear.center", "member", "geometry-member-requires-dot", 3, "::"],
    ["path mark = from(source: %s)", "Cut::Part", "Cut.Part", "member", "geometry-member-requires-dot", 3, "::"],
    ["const n: number = %s", "S#wide", "S.wide", "record-field", "geometry-property-invalid", 0, "S"]
  ] as const)("diagnoses the verified separator in %s for %s", (row, reference, correction, kind, code, offset, spanText) => {
    const source = row.replace("%s", reference);
    const diagnostics = diagnose(source);
    const diagnostic = diagnostics.find(item => item.presentation?.key === `diagnostic.reference-separator-${kind}`);
    expect(diagnostic).toMatchObject({ code, presentation: { parameters: { reference, correction } } });
    const start = source.indexOf(reference) + offset;
    expect(diagnostic!.range).toEqual({
      start: { line: basis.length, character: start },
      end: { line: basis.length, character: start + spanText.length }
    });
    for (const locale of ["en", "ja-JP"]) {
      expect(diagnosticTextFor(diagnostic!, locale)).toContain(`${reference} → ${correction}`);
      for (const item of diagnostics) expect(diagnosticTextFor(item, locale)).not.toMatch(/\{[A-Za-z0-9_.-]+\}/);
    }
    expect(diagnose(row.replace("%s", correction))).toEqual([]);
  });

  it.each([
    "point mark = from(source: Missing.end)",
    "point mark = from(source: Front.missing)",
    "point mark = from(source: ear::Private)",
    "point mark = from(source: ear::Absent)",
    "point mark = from(source: ear.center.end)",
    "const n: number = S#missing",
    "const n: number = Edge.missing",
    "const n: number = Maybe#wide",
    "const n: number = Edge?.length"
  ])("does not guess a correction for %s", row => {
    const diagnostics = diagnose(row);
    expect(diagnostics.some(item => item.severity === "error")).toBe(true);
    expect(diagnostics.some(item => item.presentation?.key.startsWith("diagnostic.reference-separator-"))).toBe(false);
    for (const locale of ["en", "ja-JP"]) for (const item of diagnostics) {
      expect(diagnosticTextFor(item, locale)).not.toMatch(/\{[A-Za-z0-9_.-]+\}/);
    }
  });

  it.each([
    {
      name: "a property used in a parent expression",
      declaration: "const n: number = ",
      authored: "Edge.length + 1",
      canonicalControl: "Edge#length + 1"
    },
    {
      name: "an unsupported indexed receiver",
      declaration: "const n: number = ",
      authored: "Edge[0].length",
      canonicalControl: "Edge#length"
    }
  ])("withholds a correction for $name", ({ declaration, authored, canonicalControl }) => {
    const diagnostics = diagnose(declaration + authored);
    expect(diagnostics).toContainEqual(expect.objectContaining({
      severity: "error",
      range: expect.objectContaining({ start: expect.objectContaining({ line: basis.length }) })
    }));
    for (const item of diagnostics) {
      expect(item.presentation?.key ?? "").not.toMatch(/^diagnostic\.reference-separator-/);
      expect(item.presentation?.parameters ?? {}).not.toHaveProperty("correction");
      for (const locale of ["en", "ja-JP"]) {
        const text = diagnosticTextFor(item, locale);
        expect(text).not.toMatch(/\{[A-Za-z0-9_.-]+\}/);
        expect(text).not.toContain("→");
      }
    }
    expect(diagnose(declaration + canonicalControl)).toEqual([]);
  });

  it("does not borrow an endpoint or a length from a same-named receiver in another scope", () => {
    const lines = [
      "nui 1", "line Edge = segment(start: (0, 0), end: (30, 0))", "namespace Scope {",
      "  point Edge = coordinate(x: 4, y: 1)",
      "  point Local = from(source: Edge.end)",
      "  const length: number = Edge.length",
      "  point Root = from(source: ::Edge.end)", "}"
    ];
    const diagnostics = automationDiagnosticsFor(lines.join("\n"), true);
    for (const shadowed of [4, 5]) {
      const errors = diagnostics.filter(item => item.range.start.line === shadowed && item.severity === "error");
      expect(errors.length).toBeGreaterThan(0);
      expect(errors.some(item => item.presentation?.key.startsWith("diagnostic.reference-separator-"))).toBe(false);
    }
    const root = diagnostics.find(item => item.range.start.line === 6);
    expect(root?.presentation).toEqual({
      key: "diagnostic.reference-separator-geometry-property",
      parameters: { reference: "::Edge.end", correction: "::Edge#end" }
    });
    expect(diagnosticTextFor(root!, "en")).toContain("::Edge.end → ::Edge#end");
    const corrected = lines.map(line => line.replace("source: Edge.end", "source: Edge")
      .replace("Edge.length", "Edge#x").replace("::Edge.end", "::Edge#end"));
    expect(automationDiagnosticsFor(corrected.join("\n"), true)).toEqual([]);
  });

  it.each([
    ["const measurement: number = S#maybe", "S.maybe"],
    ["const measurement: number = S#ready", "S.ready"],
    ["const measurement: boolean = Edge.length", "Edge#length"]
  ])("withholds a spelling whose value cannot satisfy %s", (read, correction) => {
    const rows = [
      "nui 1", "line Edge = segment(start: (0, 0), end: (30, 0))",
      "record Size(maybe: number?, ready: boolean, wide: number)",
      "const S: Size = Size(maybe: none, ready: true, wide: 9)"
    ];
    const diagnostics = automationDiagnosticsFor([...rows, read].join("\n"), true);
    expect(diagnostics.some(item => item.severity === "error")).toBe(true);
    expect(diagnostics.some(item => item.presentation?.key.startsWith("diagnostic.reference-separator-"))).toBe(false);
    const applied = read.slice(0, read.indexOf(" = ") + 3) + correction;
    expect(automationDiagnosticsFor([...rows, applied].join("\n"), true).some(item => item.code === "scalar-type-mismatch")).toBe(true);
    const good = automationDiagnosticsFor([...rows, "const flag: boolean = S#ready"].join("\n"), true);
    expect(good).toContainEqual(expect.objectContaining({
      presentation: { key: "diagnostic.reference-separator-record-field", parameters: { reference: "S#ready", correction: "S.ready" } }
    }));
    expect(automationDiagnosticsFor([...rows, "const flag: boolean = S.ready"].join("\n"), true)).toEqual([]);
  });

  it("reports a proven private member rather than suggesting a separator", () => {
    const actual = diagnose("point mark = from(source: ear::Private)").find(item =>
      item.presentation?.key === "diagnostic.module-private-member"
    );
    expect(actual).toBeDefined();
    expect(diagnosticTextFor(actual!, "en")).toBe("Module member 'ear::Private' is not exported.");
  });

  it.each(["const n: number = items.length", "const n: number = Maybe?.wide ?? 0"])("does not misdiagnose %s", row => {
    expect(diagnose(row)).toEqual([]);
  });
});

it("#2386 localizes the const Style type diagnostic without treating it as an unknown type", () => {
  const source = ["nui 1", "style Guide {", "  width: 2px,", "}", "const A: point[][Guide] = []"].join("\n");
  const diagnostic = documentDiagnosticsFor(source).find(entry =>
    entry.presentation?.key === "diagnostic.style-reference-const-type-ineligible"
  );
  expect(diagnostic).toBeDefined();
  expect(diagnosticTextFor(diagnostic!, "en")).toBe("Only a singular, non-optional point, line, or path const can select a Style.");
  expect(diagnosticTextFor(diagnostic!, "ja-JP")).toBe("const のStyle指定は単一の point・line・path 型に限られます。");
});

it.each([false, true] as const)("describes expected endpoints without suggesting a retired separator (Module: %s)", (insideModule) => {
  const body = [
    "line A = segment(start: (0, 0), end: (3, 4))",
    "line B = segment(start: (1, 0), end: (5, 0))",
    "const result: number = lineAngle(A, B#end)"
  ];
  const source = ["nui 1", ...(insideModule
    ? ["module M() {", ...body.map(line => `  ${line}`), "}"]
    : body)].join("\n");
  const diagnostic = automationDiagnosticsFor(source, true).find(entry =>
    entry.presentation?.key === "diagnostic.builtin-geometry-argument-invalid-endpoint"
  );

  expect(diagnostic).toBeDefined();
  expect(diagnostic!.message).not.toMatch(/\.(?:start|end)/);
  expect(diagnosticTextFor(diagnostic!, "en")).toBe("Argument to 'lineAngle' must explicitly select a geometry start or end endpoint.");
  expect(diagnosticTextFor(diagnostic!, "ja-JP")).toBe("「lineAngle」の引数には図形の始点または終点を明示してください。");
});


// SAY-369 post-parse compiler/semantic owner inventory. A new user-visible
// identity in one of these owners must update this inventory.
const say369DiagnosticOwnerInventory = {
  "rootNumericConstructionInputs.ts": [
    "construction-input-unknown",
    "construction-input-unsupported",
    "construction-input-omitted"
  ],
  "dslDocument.ts": [
    "missing-version-declaration",
    "version-declaration-not-first",
    "invalid-dsl-version",
    "unsupported-dsl-version",
    "duplicate-version-declaration",
    "invalid-for-source-reference",
    "carry-collection-expression-invalid",
    "carry-geometry-type-mismatch",
    "dependency-cycle"
  ],
  "dslCompiler.ts": [
    "invalid-source-reference",
    "source-reference-forward",
    "source-reference-ambiguous",
    "source-reference-invalid-traversal",
    "source-reference-undefined",
    "source-reference-kind-mismatch",
    "unresolved-transformation-target",
    "malformed-transformation-target",
    "invalid-final-transformation-target",
    "transformation-target-kind-incompatible",
    "generated-occurrence-unavailable",
    "unresolved-transformation-stage",
    "reserved-transformation-stage-name",
    "transformation-stage-property-collision",
    "duplicate-transformation-stage",
    "invalid-transformation-enabled",
    "module-geometry-parameter-mutation",
    "retired-visibility-statement",
    "place-target-not-group",
    "place-origin-namespace-unavailable",
    "place-origin-unresolved",
    "place-origin-not-point",
    "place-origin-outside-instance-scope",
    "place-origin-outside-target-group",
    "invalid-layout-scale",
    "place-position-required",
    "invalid-place-mirror",
    "invalid-place-scale",
    "invalid-place-angle",
    "output-layout-unavailable",
    "invalid-print-paper",
    "invalid-print-orientation",
    "invalid-print-overlap",
    "print-overlap-too-large",
    "invalid-svg-margin",
    "undefined-drawing-style",
    "unused-drawing-style",
    "ignored-parent-in-block"
  ],
  "dslApplyArgs.ts": [
    "geometry-value-mutation-target-unsupported",
    "geometry-reference-type-mismatch",
    "optional-value-required",
    "invalid-boolean-parameter-value",
    "join-empty-paths"
  ],
  "geometryArraySemanticAnalysis.ts": [
    "array-parameter-default",
    "array-invalid-member",
    "array-invalid-reference",
    "array-reference-forward",
    "array-reference-ambiguous",
    "array-reference-undefined",
    "array-reference-invalidTraversal",
    "array-reference-not-array",
    "array-member-forward",
    "array-member-ambiguous",
    "array-member-undefined",
    "array-member-invalidTraversal",
    "array-member-invalid-type",
    "array-member-not-value",
    "array-member-type-mismatch",
    "nested-array-member",
    "array-value-for-source-invalid",
    "array-value-for-source-forward",
    "array-value-for-source-unsupported",
    "array-argument-invalid",
    "array-argument-type-mismatch",
    "geometry-array-parameter-default",
    "geometry-array-member-forward",
    "geometry-array-member-ambiguous",
    "geometry-array-member-undefined",
    "geometry-array-member-invalidTraversal",
    "geometry-array-member-type-mismatch",
    "geometry-array-member-not-geometry",
    "geometry-array-invalid-member",
    "geometry-array-nested-array",
    "geometry-array-invalid-reference",
    "geometry-array-reference-forward",
    "geometry-array-reference-ambiguous",
    "geometry-array-reference-undefined",
    "geometry-array-reference-invalidTraversal",
    "geometry-array-reference-not-array",
    "geometry-array-value-for-source-invalid",
    "geometry-array-value-for-source-forward"
  ],
  "geometryArraySemantics.ts": [
    "array-member-type-mismatch",
    "optional-value-required",
    "value-if-missing-else",
    "array-value-for-unsupported",
    "coalesce-left-not-optional",
    "array-assignability-mismatch",
    "geometry-array-member-type-mismatch",
    "geometry-array-expected-array",
    "geometry-array-value-for-unsupported",
    "geometry-array-assignability-mismatch"
  ],
  "recordSemanticAnalysis.ts": [
    "record-type-not-record",
    "record-type-forward-reference",
    "record-type-ambiguous",
    "record-type-undefined",
    "record-constructor-invalid-argument",
    "record-constructor-positional-argument",
    "record-constructor-duplicate-field",
    "record-constructor-unknown-field",
    "record-constructor-missing-field",
    "record-reference-invalid",
    "record-reference-not-record",
    "record-value-ambiguous",
    "record-value-forward-reference",
    "record-nominal-type-mismatch",
    "record-constructor-invalid",
    "record-constructor-not-record",
    "record-constructor-forward-reference",
    "record-constructor-ambiguous",
    "record-constructor-undefined",
    "record-definition-not-top-level",
    "record-parameter-default-unsupported",
    "coalesce-type-mismatch"
  ],
  "dslReferences.ts": [
    "undefined-geometry-reference",
    "invalid-source-reference",
    "source-reference-forward",
    "source-reference-ambiguous",
    "source-reference-invalid-traversal",
    "source-reference-undefined"
  ],
  "moduleExecutionCompiler.ts": [
    "ignored-parent-in-block"
  ]
} as const satisfies Readonly<Record<string, readonly string[]>>;

const geometryCollectionCatalogInventory = [
  { code: "array-empty-member", parameters: undefined, english: "An array member is empty.", japanese: "array memberが空です。" },
  { code: "array-expression-empty", parameters: undefined, english: "The array expression is empty.", japanese: "array式が空です。" },
  { code: "array-invalid-expression", parameters: undefined, english: "Invalid array expression.", japanese: "array式が不正です。" },
  { code: "array-invalid-member", parameters: undefined, english: "Invalid array member.", japanese: "array memberが不正です。" },
  { code: "array-nested-array", parameters: undefined, english: "Arrays cannot contain nested arrays.", japanese: "arrayを入れ子にできません。" },
  { code: "array-trailing-token", parameters: undefined, english: "Unexpected token after the array.", japanese: "arrayの後に余分なtokenがあります。" },
  { code: "array-unclosed-literal", parameters: undefined, english: "The array literal is not closed.", japanese: "array literalが閉じられていません。" },
  { code: "array-parameter-default", parameters: undefined, english: "Array Module parameters cannot have defaults.", japanese: "array 型 Module parameter に default は指定できません。" },
  { code: "array-invalid-reference", parameters: undefined, english: "Invalid array alias reference.", japanese: "array alias の参照が不正です。" },
  { code: "array-reference-forward", parameters: { reference: "later" }, english: "Array 'later' is declared later.", japanese: "array「later」はこの位置より後で宣言されています。" },
  { code: "array-reference-ambiguous", parameters: { reference: "same" }, english: "Array reference 'same' is ambiguous.", japanese: "array 参照が曖昧です: same" },
  { code: "array-reference-undefined", parameters: { reference: "missing" }, english: "Array reference 'missing' could not be resolved.", japanese: "未解決の array 参照です: missing" },
  { code: "array-reference-invalidTraversal", parameters: { reference: "value.member" }, english: "Array reference traversal 'value.member' is invalid.", japanese: "array 参照「value.member」の traversal が不正です。" },
  { code: "array-reference-not-array", parameters: { reference: "scalar" }, english: "Reference 'scalar' is not an array compatible with this collection type.", japanese: "参照先「scalar」はこの collection 型と互換性のある array ではありません。" },
  { code: "array-member-forward", parameters: { member: "later" }, english: "Array member 'later' is declared later.", japanese: "array member「later」はこの位置より後で宣言されています。" },
  { code: "array-member-ambiguous", parameters: { member: "same" }, english: "Array member reference 'same' is ambiguous.", japanese: "array member 参照が曖昧です: same" },
  { code: "array-member-undefined", parameters: { member: "missing" }, english: "Array member 'missing' could not be resolved.", japanese: "未解決の array member です: missing" },
  { code: "array-member-invalidTraversal", parameters: { member: "value.member" }, english: "Array member traversal 'value.member' is invalid.", japanese: "array member「value.member」の traversal が不正です。" },
  { code: "array-member-invalid-type", parameters: { member: "broken" }, english: "The type of reference 'broken' could not be resolved.", japanese: "参照先「broken」の型を解決できません。" },
  { code: "array-member-not-value", parameters: { member: "Module" }, english: "Reference 'Module' cannot be used as an array member value.", japanese: "参照先「Module」は array member に使用できる value ではありません。" },
  { code: "array-member-type-mismatch", parameters: { member: "\"wrong\"" }, english: "Array member '\"wrong\"' does not match the declared element type.", japanese: "array member「\"wrong\"」の型が宣言型と一致しません。" },
  { code: "nested-array-member", parameters: undefined, english: "Array literals cannot contain nested arrays.", japanese: "配列を array literal member として入れ子にすることはできません。" },
  { code: "array-argument-invalid", parameters: { parameter: "values" }, english: "Array parameter 'values' requires a compatible collection value.", japanese: "array parameter「values」には compatible な collection value が必要です。" },
  { code: "array-argument-type-mismatch", parameters: { argument: "labels", parameter: "values" }, english: "Array argument 'labels' does not match parameter 'values'.", japanese: "array argument「labels」の型が parameter「values」と一致しません。" },
  { code: "array-assignability-mismatch", parameters: { actual: "string[]", expected: "number[]" }, english: "Array type 'string[]' is not assignable to 'number[]'.", japanese: "array型「string[]」を「number[]」に代入できません。" },
  { code: "array-value-for-unsupported", parameters: undefined, english: "This collection does not support value-for.", japanese: "この collection では value-for を使用できません。" },
  { code: "geometry-array-expected-array", parameters: undefined, english: "The expected geometry-array type is invalid.", japanese: "geometry array の期待型が不正です。" },
  { code: "coalesce-left-not-optional", parameters: undefined, english: "The left operand of ?? must have an optional type.", japanese: "?? の左辺は optional 型である必要があります。" },
  { code: "value-if-missing-else", parameters: undefined, english: "A value-if without else requires an optional result type.", japanese: "else を省略できる value-if の結果型は optional である必要があります。" },
  { code: "geometry-array-value-for-source-invalid", parameters: { source: "scalar" }, english: "Value-for source 'scalar' must resolve to a whole-value geometry collection.", japanese: "value-for source「scalar」には解決可能な whole-value geometry collection reference が必要です。" },
  { code: "geometry-array-value-for-source-forward", parameters: { source: "later" }, english: "Geometry collection value-for source 'later' is declared later.", japanese: "value-for source「later」はこの位置より後で宣言されています。" },
  { code: "geometry-array-member-undefined", parameters: { member: "missing" }, english: "Geometry array member 'missing' could not be resolved.", japanese: "geometry array member「missing」を解決できません。" },
  { code: "geometry-array-reference-undefined", parameters: { reference: "missing" }, english: "Geometry array reference 'missing' could not be resolved.", japanese: "未解決のgeometry array参照です: missing" }
] as const;

const semanticOwnerCatalogInventory = [
  { code: "invalid-boolean-parameter-value", parameters: { parameter: "visible" }, english: "Parameter 'visible' must be true or false.", japanese: "visible は true/false で指定してください。" },
  { code: "none-requires-optional-type", parameters: undefined, english: "The 'none' value requires a known optional type context.", japanese: "none は基底型が確定した optional 型の文脈でのみ使用できます。" },
  { code: "geometry-value-mutation-target-unsupported", parameters: undefined, english: "An immutable geometry value cannot be used as a mutation target.", japanese: "immutable geometry value は mutation target にできません。" },
  { code: "join-empty-paths", parameters: undefined, english: "The join paths argument must contain at least one path.", japanese: "join の paths には少なくとも1つの path を指定してください。" },
  { code: "coalesce-type-mismatch", parameters: undefined, english: "The ?? record operands must be the same optional nominal record type and its underlying record type.", japanese: "?? の record operands は optional な同一 nominal record 型と、その underlying record 型である必要があります。" },
  { code: "unterminated-index", parameters: undefined, english: "A collection index is missing its closing ']'.", japanese: "閉じ括弧 ']' がありません。" },
  { code: "empty-index", parameters: undefined, english: "A collection index requires an expression.", japanese: "collection index の式が必要です。" },
  { code: "unterminated-string", parameters: undefined, english: "A string literal is missing its closing quote.", japanese: "string literalの閉じ引用符がありません。" },
  { code: "physical-newline-in-string", parameters: undefined, english: "String literals cannot contain a physical newline; use \\n or \\r.", japanese: "string literalには物理的な改行を含められません。\\n または \\r を使用してください。" }
] as const;

describe("diagnostic presentation localization", () => {
  it("keeps every SAY-369 owner identity in the English and Japanese catalog", () => {
    for (const [owner, codes] of Object.entries(say369DiagnosticOwnerInventory)) {
      for (const code of codes) {
        const entry = diagnosticTranslationCatalog[
          `diagnostic.${code}` as keyof typeof diagnosticTranslationCatalog
        ];
        expect(entry, `${owner} diagnostic.${code}`).toBeDefined();
        expect(entry?.en.trim(), `${owner} diagnostic.${code} English`).not.toBe("");
        expect(entry?.ja.trim(), `${owner} diagnostic.${code} Japanese`).not.toBe("");
        const diagnostic = {
          message: "owner fallback",
          presentation: { key: `diagnostic.${code}` }
        };
        expect(diagnosticTextFor(diagnostic, "en"), `${owner} diagnostic.${code} English rendering`).toBe(entry?.en);
        expect(diagnosticTextFor(diagnostic, "ja-JP"), `${owner} diagnostic.${code} Japanese rendering`).toBe(entry?.ja);
      }
    }
  });

  it("keeps the current geometry and collection diagnostic owner inventory cataloged", () => {
    for (const entry of geometryCollectionCatalogInventory) {
      const diagnostic = {
        message: "owner fallback",
        presentation: {
          key: `diagnostic.${entry.code}`,
          ...(entry.parameters ? { parameters: entry.parameters } : {})
        }
      };
      expect(diagnosticTextFor(diagnostic, "en")).toBe(entry.english);
      expect(diagnosticTextFor(diagnostic, "ja-JP")).toBe(entry.japanese);
    }
  });

  it("keeps the remaining semantic owner identities and mechanically forwarded parser identities cataloged", () => {
    for (const entry of semanticOwnerCatalogInventory) {
      const diagnostic = {
        message: "owner fallback",
        presentation: {
          key: `diagnostic.${entry.code}`,
          ...(entry.parameters ? { parameters: entry.parameters } : {})
        }
      };
      expect(diagnosticTextFor(diagnostic, "en")).toBe(entry.english);
      expect(diagnosticTextFor(diagnostic, "ja-JP")).toBe(entry.japanese);
    }
  });

  it("localizes production transformation diagnostics from structured parameters without changing identity", () => {
    const cases = [
      {
        family: "unresolved target",
        source: "nui 1\nline A = segment(start: (0, 0), end: (10, 0))\nreverse Missing ()",
        code: "unresolved-transformation-target",
        parameters: { target: "Missing" },
        fallback: "transformation target「Missing」を解決できません。",
        english: "Transformation target 'Missing' could not be resolved as a geometry.",
        japanese: "transformation target「Missing」を geometry として解決できません。"
      },
      {
        family: "incompatible operation target",
        source: "nui 1\nline A = segment(start: (0, 0), end: (10, 0))\nmove A#start (from: (0, 0), to: (1, 0))",
        code: "transformation-target-kind-incompatible",
        parameters: { operation: "move", target: "A#start" },
        fallback: "move は endpoint ではなく owner / stage を対象にします。",
        english: "The transformation target is incompatible with operation 'move'.",
        japanese: "transformation target は operation「move」と互換性がありません。"
      },
      {
        family: "unavailable generated occurrence",
        source: "nui 1\nline A = segment(start: (0, 0), end: (10, 0))\nreverse A[2] ()",
        code: "generated-occurrence-unavailable",
        parameters: { target: "A[2]" },
        fallback: "明示された generated occurrence「A[2]」は利用できません。",
        english: "Generated occurrence 'A[2]' is unavailable.",
        japanese: "generated occurrence「A[2]」は利用できません。"
      },
      {
        family: "unsupported writable stage selector",
        source: "nui 1\nline A = segment(start: (0, 0), end: (10, 0))\nreverse A#missing ()",
        code: "malformed-transformation-target",
        parameters: { target: "A#missing" },
        fallback: "transformation target が不正です: A#missing",
        english: "Invalid transformation header. Use a bare target or target list, such as reverse AB(), extend AB#end(...), or move [AB, CD](...).",
        japanese: "transformation header が不正です。reverse AB()、extend AB#end(...)、move [AB, CD](...) のように target を裸で指定してください。"
      },
      {
        family: "removed stage syntax",
        source: "nui 1\nline A = segment(start: (0, 0), end: (10, 0))\nreverse A as base ()",
        code: "malformed-transformation-target",
        parameters: undefined,
        fallback: "transformation の `as` stage は廃止されました。",
        english: "Invalid transformation header. Use a bare target or target list, such as reverse AB(), extend AB#end(...), or move [AB, CD](...).",
        japanese: "transformation header が不正です。reverse AB()、extend AB#end(...)、move [AB, CD](...) のように target を裸で指定してください。"
      }
    ] as const;

    for (const testCase of cases) {
      const diagnostic = automationDiagnosticsFor(testCase.source, true).find((candidate) => candidate.code === testCase.code);
      if (!diagnostic) throw new Error(`missing production ${testCase.family} diagnostic ${testCase.code}`);
      expect(diagnostic.message).toBe(testCase.fallback);
      expect(diagnostic.presentation).toEqual({ key: `diagnostic.${testCase.code}`, parameters: testCase.parameters });
      const identity = { severity: diagnostic.severity, code: diagnostic.code, source: diagnostic.source, range: diagnostic.range };
      expect(identity.severity).toBe("error");
      expect(identity.source).toBe("nuinuiCAD");
      expect(identity.range).toBeDefined();
      expect(diagnosticTextFor(diagnostic, "en")).toBe(testCase.english);
      expect(diagnosticTextFor(diagnostic, "ja-JP")).toBe(testCase.japanese);
      expect({ severity: diagnostic.severity, code: diagnostic.code, source: diagnostic.source, range: diagnostic.range }).toEqual(identity);
    }
  });

  it("localizes parameterized geometry and collection diagnostics without changing producer identity", () => {
    const cases = [
      {
        family: "array member mismatch",
        source: "nui 1\nconst mismatch: number[] = [\"wrong\"]",
        code: "array-member-type-mismatch",
        parameters: { member: "\"wrong\"" },
        fallback: "array member「\"wrong\"」の型が宣言型と一致しません。",
        english: "Array member '\"wrong\"' does not match the declared element type.",
        japanese: "array member「\"wrong\"」の型が宣言型と一致しません。"
      },
      {
        family: "array reference undefined",
        source: "nui 1\nconst alias: number[] = missing",
        code: "array-reference-undefined",
        parameters: { reference: "missing" },
        fallback: "未解決の array 参照です: missing",
        english: "Array reference 'missing' could not be resolved.",
        japanese: "未解決の array 参照です: missing"
      },
      {
        family: "array reference not array",
        source: "nui 1\nconst scalar: number = 1\nconst bad: number[] = scalar",
        code: "array-reference-not-array",
        parameters: { reference: "scalar" },
        fallback: "参照先「scalar」はこの collection 型と互換性のある array ではありません。",
        english: "Reference 'scalar' is not an array compatible with this collection type.",
        japanese: "参照先「scalar」はこの collection 型と互換性のある array ではありません。"
      },
      {
        family: "array argument invalid",
        source: "nui 1\nmodule M(values: number[]) {\n}\ninstance use = M(values: 1)",
        code: "array-argument-invalid",
        parameters: { parameter: "values" },
        fallback: "array parameter「values」には compatible な collection value が必要です。",
        english: "Array parameter 'values' requires a compatible collection value.",
        japanese: "array parameter「values」には compatible な collection value が必要です。"
      },
      {
        family: "array argument type mismatch",
        source: "nui 1\nconst labels: string[] = [\"a\"]\nmodule M(values: number[]) {\n}\ninstance use = M(values: labels)",
        code: "array-argument-type-mismatch",
        parameters: { argument: "labels", parameter: "values" },
        fallback: "array argument「labels」の型が parameter「values」と一致しません。",
        english: "Array argument 'labels' does not match parameter 'values'.",
        japanese: "array argument「labels」の型が parameter「values」と一致しません。"
      },
      {
        family: "geometry value-for source",
        source: "nui 1\nconst scalar: number = 1\nconst bad: point[] = for item in scalar { item }",
        code: "geometry-array-value-for-source-invalid",
        parameters: { source: "scalar" },
        fallback: "value-for source「scalar」は解決できない geometry collection です。",
        english: "Value-for source 'scalar' must resolve to a whole-value geometry collection.",
        japanese: "value-for source「scalar」には解決可能な whole-value geometry collection reference が必要です。"
      },
      {
        family: "geometry array member undefined",
        source: "nui 1\nconst bad: point[] = [missing]",
        code: "geometry-array-member-undefined",
        parameters: { member: "missing" },
        fallback: "未解決の geometry array member です: missing",
        english: "Geometry array member 'missing' could not be resolved.",
        japanese: "geometry array member「missing」を解決できません。"
      },
      {
        family: "geometry array reference undefined",
        source: "nui 1\nconst bad: point[] = missing",
        code: "geometry-array-reference-undefined",
        parameters: { reference: "missing" },
        fallback: "未解決の geometry array 参照です: missing",
        english: "Geometry array reference 'missing' could not be resolved.",
        japanese: "未解決のgeometry array参照です: missing"
      },
    ] as const;

    for (const testCase of cases) {
      const document = AutomationDocument.fromSource(testCase.source);
      const diagnostic = compilerDiagnosticsForState(document.getSource(), document.getState()).find(
        (candidate) => candidate.code === testCase.code
      );
      if (!diagnostic) throw new Error(`missing production ${testCase.family} diagnostic ${testCase.code}`);
      expect(diagnostic.message).toBe(testCase.fallback);
      expect(diagnostic.presentation).toEqual({ key: `diagnostic.${testCase.code}`, parameters: testCase.parameters });
      const identity = { severity: diagnostic.severity, code: diagnostic.code, source: diagnostic.source, range: diagnostic.range };
      expect(diagnosticTextFor(diagnostic, "en")).toBe(testCase.english);
      expect(diagnosticTextFor(diagnostic, "ja-JP")).toBe(testCase.japanese);
      expect({ severity: diagnostic.severity, code: diagnostic.code, source: diagnostic.source, range: diagnostic.range }).toEqual(identity);
    }
  });

  it("localizes a production unresolved geometry reference from dslReferences without changing identity", () => {
    const source = "nui 1\npoint P = offset(from: Missing, dx: 1, dy: 0)\n";
    const diagnostic = automationDiagnosticsFor(source).find(
      (candidate) => candidate.code === "undefined-geometry-reference"
    );
    if (!diagnostic) throw new Error("missing production undefined geometry reference diagnostic");

    expect(diagnostic.severity).toBe("warning");
    expect(diagnostic.message).toBe("参照先が見つかりません: Missing");
    expect(diagnostic.presentation).toEqual({
      key: "diagnostic.undefined-geometry-reference",
      parameters: { reference: "Missing" }
    });
    const identity = {
      severity: diagnostic.severity,
      code: diagnostic.code,
      source: diagnostic.source,
      range: diagnostic.range
    };
    const english = diagnosticTextFor(diagnostic, "en");
    const japanese = diagnosticTextFor(diagnostic, "ja-JP");
    expect(english).toBe("Geometry reference 'Missing' could not be resolved.");
    expect(japanese).toBe("geometry参照「Missing」を解決できません。");
    expect({ severity: diagnostic.severity, code: diagnostic.code, source: diagnostic.source, range: diagnostic.range }).toEqual(identity);
  });

  const missingValue = () => {
    const source = "nui 1\npoint A = coordinate(x: 0, y: )\n";
    const document = AutomationDocument.fromSource(source);
    const diagnostic = compilerDiagnosticsForState(document.getSource(), document.getState()).find(
      (candidate) => candidate.code === "missing-attribute-value"
    );
    if (!diagnostic) throw new Error("missing production diagnostic");
    return diagnostic;
  };

  it("renders a production diagnostic in English, Japanese, and English for unsupported locales", () => {
    const diagnostic = missingValue();
    expect(diagnosticTextFor(diagnostic, "en")).toBe("Argument 'y' has no value.");
    expect(diagnosticTextFor(diagnostic, "ja-JP")).toBe("引数「y」の値がありません。");
    expect(diagnosticTextFor(diagnostic, "fr-FR")).toBe("Argument 'y' has no value.");
  });

  it("localizes an incomplete layout through the production parser/compiler path without changing identity or range", () => {
    const source = "nui 1\nlayout A4 (scale: 1)\n";
    const document = AutomationDocument.fromSource(source);
    const diagnostic = compilerDiagnosticsForState(document.getSource(), document.getState()).find(
      (candidate) => candidate.code === "settings-layout-block-required"
    );
    if (!diagnostic) throw new Error("missing production settings diagnostic");

    expect(diagnostic.message).toBe("layout にはブロックが必要です。");
    expect(diagnostic.presentation).toEqual({
      key: "diagnostic.settings-layout-block-required",
      parameters: { keyword: "layout" }
    });

    const identity = { code: diagnostic.code, source: diagnostic.source, range: diagnostic.range };
    expect(diagnosticTextFor(diagnostic, "en")).toBe("The layout statement requires a block.");
    expect(diagnosticTextFor(diagnostic, "ja-JP")).toBe("layout にはブロックが必要です。");
    expect({ ...identity, message: diagnosticTextFor(diagnostic, "en") }).toMatchObject(identity);
    expect({ ...identity, message: diagnosticTextFor(diagnostic, "ja-JP") }).toMatchObject(identity);
    expect(diagnostic.range).toEqual({
      start: { line: 1, character: 0 },
      end: { line: 1, character: 6 }
    });
  });

  it("localizes an unnamed layout block through Problems and the existing Webview path", () => {
    const source = "nui 1\nlayout {\n}\n";
    const document = AutomationDocument.fromSource(source);
    const diagnostic = compilerDiagnosticsForState(document.getSource(), document.getState()).find(
      (candidate) => candidate.code === "settings-missing-statement-name"
    );
    if (!diagnostic) throw new Error("missing production unnamed layout diagnostic");

    expect(diagnostic.message).toBe("layoutには名前が必要です。");
    expect(diagnostic.presentation).toEqual({
      key: "diagnostic.settings-missing-statement-name",
      parameters: { keyword: "layout" }
    });
    expect(diagnostic.range).toEqual({
      start: { line: 1, character: 0 },
      end: { line: 1, character: 6 }
    });

    const identity = { code: diagnostic.code, source: diagnostic.source, range: diagnostic.range };
    expect(identity).toEqual({
      code: "settings-missing-statement-name",
      source: "nuinuiCAD",
      range: {
        start: { line: 1, character: 0 },
        end: { line: 1, character: 6 }
      }
    });
    const englishProblems = diagnosticTextFor(diagnostic, "en");
    const japaneseProblems = diagnosticTextFor(diagnostic, "ja-JP");
    expect(englishProblems).toBe("The layout statement requires a name.");
    expect(japaneseProblems).toBe("layoutには名前が必要です。");
    expect({ ...identity, message: englishProblems }).toEqual({ ...identity, message: "The layout statement requires a name." });
    expect({ ...identity, message: japaneseProblems }).toEqual({ ...identity, message: "layoutには名前が必要です。" });

    expect(webviewDiagnosticTextFor(webviewPresentationFor("en"), diagnostic)).toBe("The layout statement requires a name.");
    expect(webviewDiagnosticTextFor(webviewPresentationFor("ja-JP"), diagnostic)).toBe("layoutには名前が必要です。");
  });

  it("interpolates structured parameters without inspecting the fallback message", () => {
    const diagnostic = {
      severity: "error" as const,
      message: "旧メッセージ",
      range: {
        start: { line: 0, character: 0 },
        end: { line: 0, character: 1 }
      },
      source: "nuinuiCAD",
      presentation: {
        key: "diagnostic.unknown-type",
        parameters: { type: "TailoredRecord" }
      }
    };
    expect(diagnosticTextFor(diagnostic, "en")).toBe("Unknown type annotation 'TailoredRecord'.");
    expect(diagnosticTextFor(diagnostic, "ja")).toBe("不明な型注釈です: TailoredRecord");
  });

  it("interpolates dynamic import facts in both display languages", () => {
    const diagnostic = {
      message: "legacy import fallback",
      presentation: {
        key: "diagnostic.import-missing",
        parameters: { path: "./tailored.nui" }
      }
    };
    expect(diagnosticTextFor(diagnostic, "en")).toBe("The imported file './tailored.nui' was not found.");
    expect(diagnosticTextFor(diagnostic, "ja-JP")).toBe("import先「./tailored.nui」が見つかりません。");
  });

  it("keeps a producer-owned Style name in translated Problems text", () => {
    const source = "nui 1\nstyle TailoredStyle {\n  visible: true,\n}\n";
    const document = AutomationDocument.fromSource(source);
    const diagnostic = compilerDiagnosticsForState(document.getSource(), document.getState()).find(
      (candidate) => candidate.code === "unused-drawing-style"
    );
    if (!diagnostic) throw new Error("missing production Style diagnostic");
    expect(diagnostic.presentation).toEqual({
      key: "diagnostic.unused-drawing-style",
      parameters: { name: "TailoredStyle" }
    });
    expect(diagnosticTextFor(diagnostic, "en")).toBe("Style 'TailoredStyle' is not used anywhere.");
    expect(diagnosticTextFor(diagnostic, "ja-JP")).toBe("Style「TailoredStyle」はどこからも使用されていません。");
  });

  it("localizes source lint declaration names", () => {
    const source = "nui 1\nconst Unused: number = 1\n";
    const document = AutomationDocument.fromSource(source);
    const lint = analyzeDslLintDiagnostics(document.getState().currentCompiled).find(
      (candidate) => candidate.code === "unused-typed-declaration"
    );
    const diagnostic = lint && toCompilerDiagnostic(source, lint);
    if (!diagnostic) throw new Error("missing production lint diagnostic");
    expect(diagnosticTextFor(diagnostic, "en")).toBe("Declaration 'Unused' is not used anywhere.");
    expect(diagnosticTextFor(diagnostic, "ja-JP")).toBe("宣言「Unused」はどこからも使用されていません。");
  });

  it("keeps a Module parameter name through semantic projection in both display languages", () => {
    const source = [
      "nui 1",
      "record TailoredRecord(amount: number)",
      "module TailoredModule(value: TailoredRecord?) {",
      "  const copy: number = value.amount",
      "}"
    ].join("\n");
    const document = AutomationDocument.fromSource(source);
    const diagnostic = compilerDiagnosticsForState(document.getSource(), document.getState()).find(
      (candidate) => candidate.code === "module-optional-value-required"
    );
    if (!diagnostic) throw new Error("missing production Module diagnostic");
    expect(diagnostic.presentation).toEqual({
      key: "diagnostic.module-optional-value-required",
      parameters: { name: "value" }
    });
    expect(diagnosticTextFor(diagnostic, "en")).toBe("Resolve optional Module value 'value' before using it.");
    expect(diagnosticTextFor(diagnostic, "ja-JP")).toBe("optional Module value「value」を解決してから使用してください。");
  });

  it("localizes construction none rejection through the general optional diagnostic", () => {
    const document = AutomationDocument.fromSource([
      "nui 1",
      "point Rejected = offset(from: none, dx: 1, dy: 1)"
    ].join("\n"));
    const diagnostic = compilerDiagnosticsForState(document.getSource(), document.getState()).find(
      (candidate) => candidate.code === "optional-value-required"
    );
    if (!diagnostic) throw new Error("missing construction optional diagnostic");
    expect(diagnostic.presentation).toEqual({ key: "diagnostic.optional-value-required" });
    expect(diagnosticTextFor(diagnostic, "en")).toBe("The absence literal 'none' is only valid where an optional value is expected.");
    expect(diagnosticTextFor(diagnostic, "ja-JP")).toBe("absence値「none」はoptional valueが期待される場所でのみ使用できます。");
  });

  it("localizes exhaustive match diagnostics through the production compiler path", () => {
    const invalidMatch = AutomationDocument.fromSource([
      "nui 1",
      "const size: choice(small, large) = @small",
      "const amount: number = match size { @small => 1 @small => 2 @extra => 3 }"
    ].join("\n"));
    const invalidDiagnostics = compilerDiagnosticsForState(invalidMatch.getSource(), invalidMatch.getState());
    const find = (key: string) => {
      const diagnostic = invalidDiagnostics.find((candidate) => candidate.presentation?.key === key);
      if (!diagnostic) throw new Error(`missing production diagnostic ${key}`);
      return diagnostic;
    };

    const impossible = find("diagnostic.impossible-match-case");
    expect(impossible.presentation).toEqual({
      key: "diagnostic.impossible-match-case",
      parameters: { option: "extra", expected: "choice(small, large)" }
    });
    expect(diagnosticTextFor(impossible, "en")).toBe("Match case 'extra' does not exist in choice(small, large).");
    expect(diagnosticTextFor(impossible, "ja-JP")).toBe("match ケース「extra」はchoice(small, large)には存在しません。");

    const duplicate = find("diagnostic.duplicate-match-case");
    expect(diagnosticTextFor(duplicate, "en")).toBe("Match case 'small' is duplicated.");
    expect(diagnosticTextFor(duplicate, "ja-JP")).toBe("match ケース「small」が重複しています。");

    const missing = find("diagnostic.missing-match-case");
    expect(diagnosticTextFor(missing, "en")).toBe("Match is missing required choice cases: large.");
    expect(diagnosticTextFor(missing, "ja-JP")).toBe("match に必要なchoiceケースがありません: large。");

    const nonChoice = AutomationDocument.fromSource([
      "nui 1",
      "const flag: boolean = true",
      "const amount: number = match flag { @yes => 1 @no => 2 }"
    ].join("\n"));
    const nonChoiceDiagnostic = compilerDiagnosticsForState(nonChoice.getSource(), nonChoice.getState()).find(
      (candidate) => candidate.presentation?.key === "diagnostic.non-choice-match-scrutinee"
    );
    if (!nonChoiceDiagnostic) throw new Error("missing production diagnostic diagnostic.non-choice-match-scrutinee");
    expect(nonChoiceDiagnostic.presentation).toEqual({
      key: "diagnostic.non-choice-match-scrutinee",
      parameters: { actual: "boolean" }
    });
    expect(diagnosticTextFor(nonChoiceDiagnostic, "en")).toBe("Match scrutinee must have a choice(...) type (got boolean).");
    expect(diagnosticTextFor(nonChoiceDiagnostic, "ja-JP")).toBe("match のscrutineeはchoice(...)型である必要があります（実際: boolean）。");
  });

  it("localizes scalar collection value-for diagnostics through the production compiler path", () => {
    const document = AutomationDocument.fromSource([
      "nui 1",
      "const scalar: number = 1",
      "const bad: number[] = for item in scalar { item }"
    ].join("\n"));
    const diagnostic = compilerDiagnosticsForState(document.getSource(), document.getState()).find(
      (candidate) => candidate.code === "array-value-for-source-invalid"
    );
    if (!diagnostic) throw new Error("missing production diagnostic array-value-for-source-invalid");
    expect(diagnostic.presentation).toEqual({ key: "diagnostic.array-value-for-source-invalid" });
    expect(diagnosticTextFor(diagnostic, "en")).toBe("The value-for source must be a visible whole-value collection.");
    expect(diagnosticTextFor(diagnostic, "ja-JP")).toBe("value-forのsourceには可視のwhole-value collectionが必要です。");
  });

  it("localizes omitted numeric construction inputs through the production compiler path", () => {
    const diagnostic = automationDiagnosticsFor([
      "nui 1",
      "line Center = segment(start: (0, 0), end: (100, 0))",
      "point Lower = onLine(from: Center#end, ratio: 0.5)",
      "const Read: number = Lower#input#distance"
    ].join("\n"), true).find(candidate => candidate.code === "construction-input-omitted");
    if (!diagnostic) throw new Error("missing production construction input diagnostic");
    expect(diagnostic.presentation).toEqual({
      key: "diagnostic.construction-input-omitted",
      parameters: { target: "Lower#input#distance" }
    });
    expect(diagnosticTextFor(diagnostic, "en")).toBe("Construction argument 'Lower#input#distance' is not explicitly specified.");
    expect(diagnosticTextFor(diagnostic, "ja-JP")).toBe("構築引数「Lower#input#distance」は明示的に指定されていません。");
  });

  it("keeps a property binding reference name through the production compiler path", () => {
    const source = [
      "nui 1",
      "for i in range(min: 0, max: 0, step: 1, visible: Missing) {",
      "}"
    ].join("\n");
    const document = AutomationDocument.fromSource(source);
    const diagnostic = compilerDiagnosticsForState(document.getSource(), document.getState()).find(
      (candidate) => candidate.code === "property-binding-unresolved"
    );
    if (!diagnostic) throw new Error("missing production property binding diagnostic");
    expect(diagnostic.presentation).toEqual({
      key: "diagnostic.property-binding-unresolved",
      parameters: { name: "Missing" }
    });
    expect(diagnosticTextFor(diagnostic, "en")).toBe("Property binding reference 'Missing' could not be resolved.");
    expect(diagnosticTextFor(diagnostic, "ja-JP")).toBe("property bindingの参照「Missing」を解決できません。");
  });

  it("uses the raw message when metadata is absent or not supported", () => {
    const raw: Pick<DslDiagnostic, "message"> = { message: "そのままのfallback" };
    expect(diagnosticTextFor(raw, "en")).toBe("そのままのfallback");
    expect(diagnosticTextFor({
      message: "別のfallback",
      presentation: { key: "diagnostic.not-yet-migrated" }
    }, "ja")).toBe("別のfallback");
  });

  it("localizes related information and composes the typo suffix after the base text", () => {
    expect(diagnosticRelatedTextFor({
      message: "First export with this name",
      presentation: { key: "diagnostic.related.first-export" }
    }, "en")).toBe("First export with this name");
    expect(diagnosticRelatedTextFor({
      message: "First export with this name",
      presentation: { key: "diagnostic.related.first-export" }
    }, "ja")).toBe("この名前の最初のexport");

    const diagnostic = {
      message: "fallback base",
      presentation: { key: "diagnostic.undefined-binding", parameters: { referencedName: "widht" } },
      suffixPresentation: {
        key: "typoSuggestion.diagnosticSuffix",
        parameters: { candidate: "width" }
      }
    };
    expect(diagnosticMessageFor(diagnostic, "en")).toBe("Undefined binding 'widht'. Did you mean 'width'?");
    expect(diagnosticMessageFor(diagnostic, "ja")).toBe("未定義の変数「widht」を参照しています。 「width」のことですか？");
  });

  it("keeps diagnostic identity independent from the display locale", () => {
    const diagnostic = missingValue();
    const identity = {
      severity: diagnostic.severity,
      code: diagnostic.code,
      source: diagnostic.source,
      range: diagnostic.range
    };
    expect({
      ...identity,
      message: diagnosticTextFor(diagnostic, "en")
    }).toMatchObject(identity);
    expect({
      ...identity,
      message: diagnosticTextFor(diagnostic, "ja")
    }).toMatchObject(identity);
    expect(diagnosticTextFor(diagnostic, "en")).not.toBe(diagnosticTextFor(diagnostic, "ja"));
  });

  it("accepts zero style width through the production compiler path", () => {
    const diagnostics = automationDiagnosticsFor("nui 1\nstyle Guide {\n  width: 0px,\n}\n");

    expect(diagnostics.some((diagnostic) => diagnostic.code === "style-width-invalid")).toBe(false);
  });

  it.each([
    {
      family: "Module parser",
      source: "nui 1\nmodule (A: number) {\n}",
      code: "module-definition-missing-name",
      english: "A Module definition requires a name.",
      japanese: "module definition には名前が必要です。"
    },
    {
      family: "call parser",
      source: "nui 1\nmove (from: A, to: B)",
      code: "malformed-transformation-target",
      english: "Invalid transformation header. Use a bare target or target list, such as reverse AB(), extend AB#end(...), or move [AB, CD](...).",
      japanese: "transformation header が不正です。reverse AB()、extend AB#end(...)、move [AB, CD](...) のように target を裸で指定してください。"
    },
    {
      family: "declaration parser",
      source: "nui 1\nconst : number = 1",
      code: "missing-declaration-name",
      english: "A declaration requires a name.",
      japanese: "const には名前が必要です。"
    },
    {
      family: "next parser",
      source: "nui 1\nnext",
      code: "missing-next-target",
      english: "The next statement requires a carry target.",
      japanese: "next には対象の carry 名が必要です。"
    },
    {
      family: "type parser",
      source: "nui 1\nconst x: choice(none, left) = left",
      code: "reserved-none-choice-option",
      english: "The reserved word 'none' cannot be used as a choice option.",
      japanese: "予約語 none は choice option に使用できません。"
    },
    {
      family: "export parser",
      source: "nui 1\nexport nope",
      code: "invalid-export-statement",
      english: "An export must be followed by a geometry or typed scalar declaration.",
      japanese: "export の後には geometry または typed scalar declaration が必要です。"
    },
    {
      family: "geometry-array expression",
      source: "nui 1\nconst xs: point[] = if (condition) point",
      code: "value-if-malformed-branch",
      english: "A value-if branch must use the form `{ expression }`.",
      japanese: "value-if のbranchは「{ 式 }」の形で指定してください。"
    }
  ] as const)("localizes the $family identity through the production parser/compiler path", (testCase) => {
    const document = AutomationDocument.fromSource(testCase.source);
    const diagnostic = compilerDiagnosticsForState(document.getSource(), document.getState()).find(
      (candidate) => candidate.code === testCase.code
    );
    if (!diagnostic) throw new Error(`missing production ${testCase.family} diagnostic ${testCase.code}`);

    expect(diagnostic.presentation?.key).toBe(`diagnostic.${testCase.code}`);
    if (testCase.code === "malformed-transformation-target") {
      expect(diagnostic.presentation).toEqual({ key: "diagnostic.malformed-transformation-target" });
    }
    const identity = { code: diagnostic.code, source: diagnostic.source, range: diagnostic.range };
    expect(diagnosticTextFor(diagnostic, "en")).toBe(testCase.english);
    expect(diagnosticTextFor(diagnostic, "ja-JP")).toBe(testCase.japanese);
    expect({ ...identity, message: diagnosticTextFor(diagnostic, "en") }).toMatchObject(identity);
    expect({ ...identity, message: diagnosticTextFor(diagnostic, "ja-JP") }).toMatchObject(identity);
  });

  it.each([
    {
      family: "style missing name",
      source: "nui 1\nstyle {\n}\n",
      code: "style-missing-name",
      english: "A style definition requires a name.",
      japanese: "style には名前が必要です。"
    },
    {
      family: "style invalid name",
      source: "nui 1\nstyle bad name {\n  width: 1px,\n}\n",
      code: "style-invalid-name",
      english: "The style name must be an unquoted identifier.",
      japanese: "style の名前には引用符なしの識別子を指定してください。"
    },
    {
      family: "style missing block",
      source: "nui 1\nstyle Guide\n",
      code: "missing-block",
      parameters: { category: "style" },
      english: "The style statement requires a block.",
      japanese: "style にはブロックが必要です。"
    },
    {
      family: "style property missing comma",
      source: "nui 1\nstyle Guide {\n  width: 1px\n  color: accent\n}\n",
      code: "style-property-missing-trailing-comma",
      english: "Style properties require a trailing comma.",
      japanese: "style のプロパティには末尾の「,」が必要です。"
    },
    {
      family: "style property multiple per line",
      source: "nui 1\nstyle Guide {\n  width: 1px, color: accent,\n}\n",
      code: "style-property-multiple-per-line",
      english: "Only one style property may be specified on each line.",
      japanese: "style ブロックでは1行に1つのプロパティだけ指定できます。"
    },
    {
      family: "style property missing value",
      source: "nui 1\nstyle Guide {\n  width: ,\n}\n",
      code: "style-property-missing-value",
      parameters: { property: "width" },
      english: "Style property 'width' has no value.",
      japanese: "style プロパティ「width」の値がありません。"
    },
    {
      family: "style width",
      source: "nui 1\nstyle Guide {\n  width: -0.1px,\n}\n",
      code: "style-width-invalid",
      english: "Style width must be a finite, non-negative decimal pixel literal ending in px (for example, 0px or 1.5px).",
      japanese: "style の width は末尾に px を付けた有限な非負の10進数リテラルで指定してください(例: 0px、1.5px)。"
    },
    {
      family: "style lineType",
      source: "nui 1\nstyle Guide {\n  lineType: stripe,\n}\n",
      code: "style-line-type-invalid",
      english: "Style lineType must be solid, dashed, or dotted.",
      japanese: "style の lineType は solid / dashed / dotted のいずれかで指定してください。"
    },
    {
      family: "style visible",
      source: "nui 1\nstyle Guide {\n  visible: maybe,\n}\n",
      code: "style-visible-invalid",
      english: "Style visible must be true or false.",
      japanese: "style の visible は true / false のいずれかで指定してください。"
    },
    {
      family: "style fixed color",
      source: "nui 1\nstyle Guide {\n  color: #12,\n}\n",
      code: "style-color-fixed-invalid",
      english: "A fixed style color must use the form #RRGGBB.",
      japanese: "style の color 固定色は #RRGGBB の形式で指定してください。"
    },
    {
      family: "style color",
      source: "nui 1\nstyle Guide {\n  color: brand(),\n}\n",
      code: "style-color-invalid",
      english: "Style color must be foreground, muted, accent, info, warning, error, or #RRGGBB.",
      japanese: "style の color は foreground / muted / accent / info / warning / error または #RRGGBB で指定してください。"
    },
    {
      family: "style fill",
      source: "nui 1\nstyle Guide {\n  fill: brand(),\n}\n",
      code: "style-fill-invalid",
      english: "Style fill must be foreground, muted, accent, info, warning, error, #RRGGBB, or none.",
      japanese: "style の fill は foreground / muted / accent / info / warning / error、#RRGGBB、または none で指定してください。"
    },
    {
      family: "style background",
      source: "nui 1\nstyle Guide {\n  background: #123,\n}\n",
      code: "style-background-invalid",
      english: "Style background must be foreground, muted, accent, info, warning, error, #RRGGBB, or none.",
      japanese: "style の background は foreground / muted / accent / info / warning / error、#RRGGBB、または none で指定してください。"
    },
    {
      family: "style fillOpacity number",
      source: "nui 1\nstyle Guide {\n  fillOpacity: nope(),\n}\n",
      code: "style-fill-opacity-invalid-number",
      english: "Style fillOpacity must be a finite number.",
      japanese: "style の fillOpacity は有限な数値で指定してください。"
    },
    {
      family: "style fillOpacity range",
      source: "nui 1\nstyle Guide {\n  fillOpacity: 1.1,\n}\n",
      code: "style-fill-opacity-out-of-range",
      english: "Style fillOpacity must be between 0 and 1 inclusive.",
      japanese: "style の fillOpacity は 0 以上 1 以下で指定してください。"
    },
    {
      family: "legacy profile declaration",
      source: "nui 1\nprofile Print\n",
      code: "unknown-dsl-keyword",
      english: "Unknown DSL keyword.",
      japanese: "不明なDSLキーワードです。"
    },
    {
      family: "legacy style profile override",
      source: "nui 1\nstyle Guide {\n  for @Print {\n    width: 1px,\n  }\n}\n",
      code: "drawing-profile-syntax-removed",
      english: "Drawing Profile declarations and style for @Profile overrides are not supported.",
      japanese: "Drawing Profile 宣言と style の for @Profile 構文はサポートされていません。"
    },
    {
      family: "missing statement keyword",
      source: "nui 1\n= nope\n",
      code: "missing-statement-keyword",
      english: "A statement must begin with a keyword.",
      japanese: "文はキーワードから始めてください。"
    },
    {
      family: "invalid else placement",
      source: "nui 1\n} else {\n",
      code: "invalid-else-placement",
      english: "`else` is allowed only immediately after the then branch of an if block.",
      japanese: "「} else {」は if ブロックの then 部の直後にのみ書けます。"
    },
    {
      family: "unmatched block end",
      source: "nui 1\n}\n",
      code: "unmatched-block-end",
      english: "This closing brace has no matching block opener.",
      japanese: "対応するブロックの開きがない「}」です。"
    },
    {
      family: "statement top level",
      source: "nui 1\nnamespace G {\n  layout L {\n  }\n}\n",
      code: "statement-top-level-only",
      parameters: { keyword: "layout" },
      english: "layout statements are allowed only at the document top level.",
      japanese: "layout は文書のトップレベルにのみ書けます。"
    },
    {
      family: "style property outside style",
      source: "nui 1\nwidth: 1px,\n",
      code: "style-property-outside-style",
      english: "Style properties are allowed only inside a style block.",
      japanese: "style プロパティは style ブロック内にのみ書けます。"
    },
    {
      family: "nested style",
      source: "nui 1\nstyle Outer {\n  style Guide {\n    width: 1px,\n  }\n  width: 1px,\n}\n",
      code: "style-nested-definition",
      english: "A style definition cannot be nested inside another block.",
      japanese: "style 定義を別のブロック内にネストできません。"
    },
    {
      family: "style in a non-declaration scope",
      source: "nui 1\nfor i in range(min: 0, max: 1, step: 1) {\n  style Guide {\n    width: 1px,\n  }\n}\n",
      code: "style-declaration-invalid-scope",
      english: "Style declarations are allowed only at the document root, in a Group, or in a Module.",
      japanese: "style 定義は文書ルート、group body、module body にだけ書けます。"
    },
    {
      family: "style block statement",
      source: "nui 1\nstyle Guide {\n  point A = coordinate(x: 0, y: 0)\n}\n",
      code: "style-block-invalid-statement",
      english: "A style block may contain only visible, width, lineType, color, fill, fillOpacity, and background.",
      japanese: "style ブロック内には visible / width / lineType / color / fill / fillOpacity / background だけを書けます。"
    },
    {
      family: "layout block statement",
      source: "nui 1\nlayout L {\n  point A = coordinate(x: 0, y: 0)\n}\n",
      code: "layout-block-invalid-statement",
      english: "A layout block may contain only place statements.",
      japanese: "layout ブロック内には place のみ書けます。"
    },
    {
      family: "place outside layout",
      source: "nui 1\nplace G(at: (0, 0))\n",
      code: "place-outside-layout",
      english: "Place statements are allowed only inside a layout block.",
      japanese: "place は layout ブロック内にのみ書けます。"
    },
    {
      family: "unclosed block",
      source: "nui 1\nnamespace G {\n",
      code: "unclosed-block",
      english: "The block is not closed. Close it with '}'.",
      japanese: "ブロックが閉じられていません。「}」で閉じてください。"
    },
    {
      family: "duplicate style name",
      source: "nui 1\nstyle Guide {\n  width: 1px,\n}\nstyle Guide {\n  width: 2px,\n}\n",
      code: "style-duplicate-name",
      parameters: { name: "Guide", previousLine: 2, firstLine: 2, firstKind: "style", secondKind: "style" },
      english: "Style name 'Guide' is duplicated (also declared on line 2).",
      japanese: "style 名「Guide」が重複しています（行 2 と重複）。"
    },
    {
      family: "duplicate style property",
      source: "nui 1\nstyle Guide {\n  width: 1px,\n  width: 2px,\n}\n",
      code: "style-duplicate-property",
      parameters: { property: "width" },
      english: "Style property 'width' may be specified only once.",
      japanese: "style の width プロパティは1つだけ指定できます。"
    },
    {
      family: "unknown style property",
      source: "nui 1\nstyle Guide {\n  mystery: 1,\n}\n",
      code: "style-unknown-property",
      parameters: { property: "mystery" },
      english: "Style has an unknown property 'mystery'.",
      japanese: "style に未知のプロパティ「mystery」があります。"
    },
    {
      family: "empty style",
      source: "nui 1\nstyle Guide {\n}\n",
      code: "style-empty",
      english: "A style requires at least one property.",
      japanese: "style にはプロパティが1つ以上必要です。"
    },
    {
      family: "duplicate element name",
      source: "nui 1\npoint A = coordinate(x: 0, y: 0)\npoint A = coordinate(x: 1, y: 1)\n",
      code: "duplicate-element-name",
      parameters: { name: "A", previousLine: 2 },
      english: "Element name 'A' is duplicated in the same scope (also declared on line 2).",
      japanese: "同名の要素が同じスコープにあります: A(行 2 と重複)"
    },
    {
      family: "unterminated block comment",
      source: "nui 1\n/* not closed",
      code: "unterminated-block-comment",
      english: "The block comment is not closed. Close it with '*/'.",
      japanese: "ブロックコメントが閉じられていません。「*/」で閉じてください。"
    },
    {
      family: "next outside for",
      source: "nui 1\nnext total = 1\n",
      code: "next-outside-for",
      english: "next is allowed only inside a statement-for carry scope.",
      japanese: "next は statement-for の carry scope 内でのみ使用できます。"
    }
  ] as const)("localizes the $family parser-core identity through the production compiler path", (testCase) => {
    const document = AutomationDocument.fromSource(testCase.source);
    const diagnostic = compilerDiagnosticsForState(document.getSource(), document.getState()).find(
      (candidate) => candidate.code === testCase.code && candidate.presentation?.key === `diagnostic.${testCase.code}`
    );
    if (!diagnostic) throw new Error(`missing production ${testCase.family} diagnostic ${testCase.code}`);

    expect(diagnostic.presentation).toEqual({
      key: `diagnostic.${testCase.code}`,
      ...(testCase.parameters ? { parameters: testCase.parameters } : {})
    });
    const identity = { code: diagnostic.code, source: diagnostic.source, range: diagnostic.range };
    expect(diagnosticTextFor(diagnostic, "en")).toBe(testCase.english);
    expect(diagnosticTextFor(diagnostic, "ja-JP")).toBe(testCase.japanese);
    expect({ ...identity, message: diagnosticTextFor(diagnostic, "en") }).toMatchObject(identity);
    expect({ ...identity, message: diagnosticTextFor(diagnostic, "ja-JP") }).toMatchObject(identity);
  });

  it.each([
    {
      family: "empty document",
      source: "",
      code: "missing-version-declaration",
      fallback: "文書が空です。先頭に `nui 1` が必要です。",
      english: "The document is empty. Add `nui 1` at the beginning.",
      japanese: "文書が空です。先頭に `nui 1` が必要です。",
      diagnostics: documentDiagnosticsFor
    },
    {
      family: "version not first",
      source: "point A = coordinate(x: 0, y: 0)",
      code: "version-declaration-not-first",
      fallback: "文書の先頭は `nui <バージョン>` である必要があります。",
      english: "The document must begin with `nui <version>`.",
      japanese: "文書の先頭は `nui <バージョン>` である必要があります。",
      diagnostics: documentDiagnosticsFor
    },
    {
      family: "invalid DSL version",
      source: "nui nope",
      code: "invalid-dsl-version",
      parameters: { version: "nope" },
      fallback: "不正なDSLバージョンです: nope",
      english: "Invalid DSL version: nope",
      japanese: "不正なDSLバージョンです: nope",
      diagnostics: documentDiagnosticsFor
    },
    {
      family: "unsupported DSL version",
      source: "nui 2",
      code: "unsupported-dsl-version",
      parameters: { version: "2", supported: "1" },
      fallback: "未対応のDSLバージョンです: 2(対応: 1)",
      english: "Unsupported DSL version: 2 (supported: 1)",
      japanese: "未対応のDSLバージョンです: 2(対応: 1)",
      diagnostics: documentDiagnosticsFor
    },
    {
      family: "duplicate version",
      source: "nui 1\nnui 1",
      code: "duplicate-version-declaration",
      fallback: "`nui` は文書の先頭に1つだけ書けます。",
      english: "The `nui` declaration may appear only once at the beginning of the document.",
      japanese: "`nui` は文書の先頭に1つだけ書けます。",
      diagnostics: documentDiagnosticsFor
    },
    {
      family: "invalid statement-for source",
      source: "nui 1\nfor item in (scalar) {\n}",
      code: "invalid-for-source-reference",
      fallback: "statement-for の collection source は通常の参照で指定してください。",
      english: "A statement-for collection source must use an ordinary reference.",
      japanese: "statement-for の collection source は通常の参照で指定してください。",
      diagnostics: automationDiagnosticsFor
    },
    {
      family: "geometry carry initializer",
      source: [
        "nui 1",
        "curve C = bezier(start: (0, 0), end: (10, 0))",
        "for i in range(min: 0, max: 1, step: 1) carry lineValue: line = C {",
        "  next lineValue = C",
        "}"
      ].join("\n"),
      code: "carry-geometry-type-mismatch",
      parameters: { name: "lineValue", position: "initializer" },
      fallback: "carry「lineValue」の geometry initializer は宣言された型と一致する必要があります。",
      english: "carry 'lineValue' geometry initializer must match the declared type.",
      japanese: "carry「lineValue」の geometry initializer は宣言された型と一致する必要があります。",
      diagnostics: automationDiagnosticsFor
    },
    {
      family: "geometry carry next",
      source: [
        "nui 1",
        "curve C = bezier(start: (0, 0), end: (10, 0))",
        "for i in range(min: 0, max: 1, step: 1) carry lineValue: line = C {",
        "  next lineValue = C",
        "}"
      ].join("\n"),
      code: "carry-geometry-type-mismatch",
      parameters: { name: "lineValue", position: "next" },
      fallback: "carry「lineValue」の geometry next は宣言された型と一致する必要があります。",
      english: "carry 'lineValue' geometry next must match the declared type.",
      japanese: "carry「lineValue」の geometry next は宣言された型と一致する必要があります。",
      diagnostics: automationDiagnosticsFor
    },
    {
      family: "geometry collection carry",
      source: [
        "nui 1",
        "curve C = bezier(start: (0, 0), end: (10, 0))",
        "const paths: path[] = [C]",
        "for i in range(min: 0, max: 1, step: 1) carry lines: line[] = paths {",
        "  next lines = paths",
        "}"
      ].join("\n"),
      code: "carry-collection-expression-invalid",
      parameters: { name: "lines", collectionKind: "geometry collection" },
      fallback: "carry「lines」の geometry collection initializer/next は宣言された collection 型と一致する必要があります。",
      english: "carry 'lines' geometry collection initializer/next must match the declared collection type.",
      japanese: "carry「lines」の geometry collection initializer/next は宣言された collection 型と一致する必要があります。",
      diagnostics: automationDiagnosticsFor
    },
    {
      family: "dependency cycle",
      source: "nui 1\nconst a: number = b\nconst b: number = a",
      code: "dependency-cycle",
      parameters: { names: "a -> b -> a" },
      fallback: "依存関係 cycle: a -> b -> a",
      english: "Dependency cycle: a -> b -> a",
      japanese: "依存関係 cycle: a -> b -> a",
      diagnostics: automationDiagnosticsFor
    },
    {
      family: "invalid source reference",
      source: "nui 1\nlayout L {\n  place G.foo(at: (0, 0))\n}",
      code: "invalid-source-reference",
      parameters: { reference: "G.foo" },
      fallback: "参照が不正です: G.foo",
      english: "Invalid source reference 'G.foo'.",
      japanese: "参照「G.foo」が不正です。",
      diagnostics: automationDiagnosticsFor
    },
    {
      family: "source reference ambiguous",
      source: "nui 1\npoint P = coordinate(x: 0, y: 0)\nlayout L {\n  place P(at: (0, 0))\n}",
      code: "source-reference-kind-mismatch",
      parameters: { reference: "P", expected: "group / moduleInstance" },
      fallback: "参照先「P」は group / moduleInstance ではありません。",
      english: "Reference 'P' is not one of the expected declaration kinds: group / moduleInstance.",
      japanese: "参照先「P」は group / moduleInstance ではありません。",
      diagnostics: automationDiagnosticsFor
    },
    {
      family: "source reference invalid traversal",
      source: "nui 1\npoint P = coordinate(x: 0, y: 0)\nlayout L {\n  place P::X(at: (0, 0))\n}",
      code: "source-reference-invalid-traversal",
      parameters: { reference: "P::X" },
      fallback: "参照先「P::X」はこの種類の宣言を辿れません。",
      english: "Reference 'P::X' cannot traverse this kind of declaration.",
      japanese: "参照先「P::X」はこの種類の宣言を辿れません。",
      diagnostics: automationDiagnosticsFor
    },
    {
      family: "source reference undefined",
      source: "nui 1\nlayout L {\n  place Missing(at: (0, 0))\n}",
      code: "source-reference-undefined",
      parameters: { reference: "Missing" },
      fallback: "未定義の参照です: Missing",
      english: "Reference 'Missing' is undefined.",
      japanese: "未定義の参照です: Missing",
      diagnostics: automationDiagnosticsFor
    },
    {
      family: "retired Canvas visibility syntax",
      source: "nui 1\nactiveView Missing",
      code: "retired-visibility-statement",
      parameters: { keyword: "activeView" },
      fallback: "「activeView」は廃止されました。Canvas の表示分類には layer と in を使用してください。",
      english: "activeView was removed. Use layer and in for Canvas visibility grouping.",
      japanese: "「activeView」は廃止されました。Canvas の表示分類には layer と in を使用してください。",
      diagnostics: automationDiagnosticsFor
    },
    {
      family: "place target not group",
      source: "nui 1\npoint P = coordinate(x: 0, y: 0)\nlayout L {\n  place P(at: (0, 0))\n}",
      code: "place-target-not-group",
      parameters: { reference: "P" },
      fallback: "place の参照先はグループではありません: P",
      english: "Place target 'P' is not a group.",
      japanese: "place の参照先はグループではありません: P",
      diagnostics: legacyCompilerDiagnosticsFor
    },
    {
      family: "place origin namespace unavailable",
      source: "nui 1\nnamespace G {\n}\nlayout L {\n  place G(origin: G, at: (0, 0))\n}",
      code: "place-origin-namespace-unavailable",
      parameters: { reference: "G" },
      fallback: "place origin は source lexical namespace で解決できません: G",
      english: "Place origin 'G' cannot be resolved without the source lexical namespace.",
      japanese: "place origin は source lexical namespace で解決できません: G",
      diagnostics: legacyCompilerDiagnosticsFor
    },
    {
      family: "place origin unresolved",
      source: "nui 1\nnamespace G {\n}\nlayout L {\n  place G(origin: Missing, at: (0, 0))\n}",
      code: "place-origin-unresolved",
      parameters: { reference: "Missing" },
      fallback: "origin の参照先を解決できません: Missing",
      english: "Place origin reference 'Missing' could not be resolved.",
      japanese: "origin の参照先を解決できません: Missing",
      diagnostics: automationDiagnosticsFor
    },
    {
      family: "place origin not point",
      source: "nui 1\nnamespace G {\n}\nnamespace H {\n}\nlayout L {\n  place G(origin: H, at: (0, 0))\n}",
      code: "place-origin-not-point",
      parameters: { reference: "H" },
      fallback: "origin の参照先は点ではありません: H",
      english: "Place origin reference 'H' is not a point.",
      japanese: "origin の参照先は点ではありません: H",
      diagnostics: automationDiagnosticsFor
    },
    {
      family: "place origin outside instance scope",
      source: "nui 1\nmodule Part() {\n}\npoint Q = coordinate(x: 1, y: 1)\nnamespace G {\n  instance A = Part()\n}\nlayout L {\n  place G::A(origin: Q, at: (0, 0))\n}",
      code: "place-origin-outside-instance-scope",
      parameters: { reference: "Q" },
      fallback: "origin の点は配置対象インスタンスと同じスコープに宣言されていません: Q",
      english: "Place origin point 'Q' must be declared in the same scope as the placed instance.",
      japanese: "origin の点は配置対象インスタンスと同じスコープに宣言されていません: Q",
      diagnostics: automationDiagnosticsFor
    },
    {
      family: "place origin outside group",
      source: "nui 1\nnamespace G {\n  point P = coordinate(x: 0, y: 0)\n}\npoint Q = coordinate(x: 1, y: 1)\nlayout L {\n  place G(origin: Q, at: (0, 0))\n}",
      code: "place-origin-outside-target-group",
      parameters: { reference: "Q" },
      fallback: "origin の点は配置対象グループの内部にありません: Q",
      english: "Place origin point 'Q' is not inside the placed group.",
      japanese: "origin の点は配置対象グループの内部にありません: Q",
      diagnostics: automationDiagnosticsFor
    },
    {
      family: "invalid layout scale",
      source: "nui 1\nlayout L(scale: 0) {\n}",
      code: "invalid-layout-scale",
      fallback: "layout scale は有限の正の値で指定してください。",
      english: "Layout scale must be a finite positive value.",
      japanese: "layout scale は有限の正の値で指定してください。",
      diagnostics: automationDiagnosticsFor
    },
    {
      family: "place position required",
      source: "nui 1\nnamespace G {\n}\nlayout L {\n  place G(at: nope)\n}",
      code: "place-position-required",
      fallback: "place には `at: (x, y)` が必要です。",
      english: "Place requires `at: (x, y)`.",
      japanese: "place には `at: (x, y)` が必要です。",
      diagnostics: automationDiagnosticsFor
    },
    {
      family: "invalid place mirror",
      source: "nui 1\nnamespace G {\n}\nlayout L {\n  place G(at: (0, 0), mirror: maybe)\n}",
      code: "invalid-place-mirror",
      fallback: "place mirror は false / true / both で指定してください。",
      english: "Place mirror must be false, true, or both.",
      japanese: "place mirror は false / true / both で指定してください。",
      diagnostics: automationDiagnosticsFor
    },
    {
      family: "invalid place scale",
      source: "nui 1\nnamespace G {\n}\nlayout L {\n  place G(at: (0, 0), scale: 0)\n}",
      code: "invalid-place-scale",
      fallback: "place scale は有限の正の値で指定してください。",
      english: "Place scale must be a finite positive value.",
      japanese: "place scale は有限の正の値で指定してください。",
      diagnostics: automationDiagnosticsFor
    },
    {
      family: "invalid place angle",
      source: "nui 1\nnamespace G {\n}\nlayout L {\n  place G(at: (0, 0), angle: 1e9999)\n}",
      code: "invalid-place-angle",
      fallback: "place angle は有限の値で指定してください。",
      english: "Place angle must be finite.",
      japanese: "place angle は有限の値で指定してください。",
      diagnostics: automationDiagnosticsFor
    },
    {
      family: "invalid print paper",
      source: "nui 1\nprint P(layout: Missing, layers: [default], paper: a5, overlap: 0)",
      code: "invalid-print-paper",
      fallback: "print paper は a4 または a3 で指定してください。",
      english: "Print paper must be a4 or a3.",
      japanese: "print paper は a4 または a3 で指定してください。",
      diagnostics: automationDiagnosticsFor
    },
    {
      family: "invalid print orientation",
      source: "nui 1\nprint P(layout: Missing, layers: [default], paper: a4, orientation: side, overlap: 0)",
      code: "invalid-print-orientation",
      fallback: "orientation は portrait / landscape で指定してください。",
      english: "Orientation must be portrait or landscape.",
      japanese: "orientation は portrait / landscape で指定してください。",
      diagnostics: automationDiagnosticsFor
    },
    {
      family: "invalid print overlap",
      source: "nui 1\nprint P(layout: Missing, layers: [default], paper: a4, overlap: -1)",
      code: "invalid-print-overlap",
      fallback: "print overlap は 0 以上で指定してください。",
      english: "Print overlap must be at least 0.",
      japanese: "print overlap は 0 以上で指定してください。",
      diagnostics: automationDiagnosticsFor
    },
    {
      family: "print overlap too large",
      source: "nui 1\nnamespace G {\n}\nlayout L {\n}\nprint P(layout: L, layers: [default], paper: a4, orientation: portrait, overlap: 200)",
      code: "print-overlap-too-large",
      parameters: { paper: "A4", orientation: "portrait", maximum: 105 },
      fallback: "print の overlap が大きすぎます。A4 portrait では overlap を 105mm 未満にしてください。",
      english: "Print overlap is too large. For A4 portrait, overlap must be less than 105mm.",
      japanese: "print の overlap が大きすぎます。A4 portrait では overlap を 105mm 未満にしてください。",
      diagnostics: automationDiagnosticsFor
    },
    {
      family: "invalid SVG margin",
      source: "nui 1\nsvg S(layout: Missing, layers: [default], margin: -1)",
      code: "invalid-svg-margin",
      fallback: "svg margin は 0 以上で指定してください。",
      english: "SVG margin must be at least 0.",
      japanese: "svg margin は 0 以上で指定してください。",
      diagnostics: automationDiagnosticsFor
    },
    {
      family: "undefined drawing style",
      source: "nui 1\npoint P [Missing] = coordinate(x: 0, y: 0)",
      code: "undefined-drawing-style",
      parameters: { name: "Missing" },
      fallback: "未定義の style です: Missing",
      english: "Style 'Missing' is undefined.",
      japanese: "未定義の style です: Missing",
      diagnostics: automationDiagnosticsFor
    },
    {
      family: "invalid boolean parameter value",
      source: "nui 1\npoint P = coordinate(x: 0, y: 0, visible: \"maybe\")",
      code: "invalid-boolean-parameter-value",
      parameters: { parameter: "visible" },
      fallback: "visible は true/false で指定してください。",
      english: "Parameter 'visible' must be true or false.",
      japanese: "visible は true/false で指定してください。",
      diagnostics: automationDiagnosticsFor
    },
    {
      family: "invalid numeric literal options",
      source: "nui 1\npoint P = coordinate(x: 0(step: 0), y: 0)",
      code: "invalid-number-literal-options",
      fallback: "step には 0 より大きい数値を指定してください。",
      english: "The numeric literal options are invalid.",
      japanese: "数値リテラルの設定が不正です。",
      diagnostics: automationDiagnosticsFor
    },
    {
      family: "none without an optional numeric type",
      source: "nui 1\npoint P = coordinate(x: 1 ?? none, y: 0)",
      code: "none-requires-optional-type",
      fallback: "none は基底型が確定した optional 型の文脈でのみ使用できます。",
      english: "The 'none' value requires a known optional type context.",
      japanese: "none は基底型が確定した optional 型の文脈でのみ使用できます。",
      diagnostics: automationDiagnosticsFor
    },
    {
      family: "join empty paths",
      source: "nui 1\nline Joined = join(paths: [])",
      code: "join-empty-paths",
      fallback: "join の paths には少なくとも1つの path を指定してください。",
      english: "The join paths argument must contain at least one path.",
      japanese: "join の paths には少なくとも1つの path を指定してください。",
      diagnostics: automationDiagnosticsFor
    },
    {
      family: "record coalesce type mismatch",
      source: [
        "nui 1",
        "record Pair(value: number)",
        "record Other(value: number)",
        "const maybe: Pair? = none",
        "const other: Other = Other(value: 1)",
        "const bad: Pair = maybe ?? other"
      ].join("\n"),
      code: "coalesce-type-mismatch",
      fallback: "?? の record operands は optional な同一 nominal record 型と、その underlying record 型である必要があります。",
      english: "The ?? record operands must be the same optional nominal record type and its underlying record type.",
      japanese: "?? の record operands は optional な同一 nominal record 型と、その underlying record 型である必要があります。",
      diagnostics: automationDiagnosticsFor
    },
    {
      family: "source reference invalid traversal",
      source: "nui 1\nconst Scalar: number = 1\npoint Use = offset(from: Scalar::member, dx: 1, dy: 0)",
      code: "source-reference-invalid-traversal",
      parameters: { reference: "Scalar::member", declaration: "Scalar" },
      fallback: "参照先「Scalar」はnamespace/containerではありません: Scalar::member",
      english: "Reference 'Scalar::member' cannot traverse this kind of declaration.",
      japanese: "参照先「Scalar::member」はこの種類の宣言を辿れません。",
      diagnostics: automationDiagnosticsFor
    },
    {
      family: "ignored parent in block",
      source: "nui 1\nif (true) {\n  point P = coordinate(x: 0, y: 0, parent: G)\n}",
      code: "ignored-parent-in-block",
      fallback: "ブロック内の parent= 属性は無視されます。",
      english: "The parent= attribute is ignored inside a block.",
      japanese: "ブロック内の parent= 属性は無視されます。",
      diagnostics: automationDiagnosticsFor
    },
    {
      family: "ignored parent in materialized module block",
      source: "nui 1\nmodule M() {\n  if (true) {\n    point P = coordinate(x: 10, y: 20, parent: IgnoredParent)\n  }\n}\ninstance A = M()",
      code: "ignored-parent-in-block",
      fallback: "ブロック内の parent= 属性は無視されます。",
      english: "The parent= attribute is ignored inside a block.",
      japanese: "ブロック内の parent= 属性は無視されます。",
      diagnostics: automationDiagnosticsFor
    }
  ] as const)("localizes the $family document/compiler owner identity", (testCase) => {
    const diagnostic = testCase.diagnostics(testCase.source).find(
      (candidate) => candidate.code === testCase.code &&
        JSON.stringify(candidate.presentation?.parameters) === JSON.stringify(testCase.parameters)
    );
    if (!diagnostic) throw new Error(`missing production ${testCase.family} diagnostic ${testCase.code}`);

    expect(diagnostic.message).toBe(testCase.fallback);
    expect(diagnostic.presentation).toEqual({
      key: `diagnostic.${testCase.code}`,
      ...(testCase.parameters ? { parameters: testCase.parameters } : {})
    });
    const identity = {
      severity: diagnostic.severity,
      code: diagnostic.code,
      source: diagnostic.source,
      range: diagnostic.range
    };
    const english = diagnosticTextFor(diagnostic, "en");
    const japanese = diagnosticTextFor(diagnostic, "ja-JP");
    expect(english).toBe(testCase.english);
    expect(japanese).toBe(testCase.japanese);
    expect({ ...identity, message: english }).toMatchObject(identity);
    expect({ ...identity, message: japanese }).toMatchObject(identity);
  });

  it.each([
    {
      code: "source-reference-ambiguous",
      parameters: { reference: "Same" },
      english: "Reference 'Same' is ambiguous.",
      japanese: "参照が曖昧です: Same"
    },
    {
      code: "source-reference-forward",
      parameters: { reference: "Later" },
      english: "Reference 'Later' is declared later and is not available here.",
      japanese: "参照先「Later」はこの位置より後で宣言されています。"
    },
    {
      code: "source-reference-undefined",
      parameters: { reference: "Missing" },
      english: "Reference 'Missing' is undefined.",
      japanese: "未定義の参照です: Missing"
    },
    {
      code: "output-layout-unavailable",
      parameters: undefined,
      english: "The print/svg layout declaration could not be resolved.",
      japanese: "print/svg layout の宣言を取得できません。"
    }
  ] as const)("keeps the $code catalog entry available for deferred compiler branches", (testCase) => {
    const diagnostic = {
      message: "legacy compiler fallback",
      presentation: {
        key: `diagnostic.${testCase.code}`,
        ...(testCase.parameters ? { parameters: testCase.parameters } : {})
      }
    };
    expect(diagnosticTextFor(diagnostic, "en")).toBe(testCase.english);
    expect(diagnosticTextFor(diagnostic, "ja-JP")).toBe(testCase.japanese);
  });
});
