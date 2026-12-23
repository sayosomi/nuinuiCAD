import { describe, expect, it } from "vitest";
import { parseDslSnapshot } from "@nuinuicad/nui-language";
import { queryDslFolding, type DslFoldingRange } from "@nuinuicad/nui-language";

const foldsFor = (source: string): DslFoldingRange[] => {
  const normalizedSource = source.replace(/\r\n/g, "\n");
  const parsed = parseDslSnapshot({ normalizedSource, sourceRevision: 1 });
  return queryDslFolding({
    source: { normalizedSource, sourceRevision: 1 },
    statements: parsed.statements,
    sourceMap: parsed.sourceMap
  });
};

const syntaxFoldsFor = (source: string) =>
  foldsFor(source).filter((range) => range.kind === "syntax");

describe("DSL structural folding query", () => {
  it("folds bare const/next expressions without swallowing following declarations (#1535)", () => {
    expect(syntaxFoldsFor("nui 1\nconst value: number =\n  8 +\n  2\nfor i in range(min: 0, max: 0, step: 1) carry state: number = 0 {\n  next state = 8\n   + 2\n}\nconst intact: number = 20")).toEqual([
      { kind: "syntax", startLine: 2, endLine: 4 },
      { kind: "syntax", startLine: 5, endLine: 8 },
      { kind: "syntax", startLine: 6, endLine: 7 }
    ]);
  });
  it("folds a simple multiline brace block", () => {
    expect(syntaxFoldsFor([
      "namespace A {",
      "  point P = coordinate(x: 0, y: 0)",
      "}"
    ].join("\n"))).toEqual([
      { kind: "syntax", startLine: 1, endLine: 3 }
    ]);
  });

  it("folds style blocks through generic opensBlock semantics", () => {
    expect(syntaxFoldsFor([
      "style 元袖ぐり {",
      "  visible: false,",
      "}"
    ].join("\n"))).toEqual([
      { kind: "syntax", startLine: 1, endLine: 3 }
    ]);
  });

  it("folds nested multiline brace blocks independently", () => {
    expect(syntaxFoldsFor([
      "namespace Outer {",
      "  namespace Inner {",
      "    point P = coordinate(x: 0, y: 0)",
      "  }",
      "}"
    ].join("\n"))).toEqual([
      { kind: "syntax", startLine: 1, endLine: 5 },
      { kind: "syntax", startLine: 2, endLine: 4 }
    ]);
  });

  it("anchors a multiline header at its standalone opening brace", () => {
    expect(syntaxFoldsFor([
      "if (true)",
      "{",
      "  point P = coordinate(x: 0, y: 0)",
      "}"
    ].join("\n"))).toEqual([
      { kind: "syntax", startLine: 2, endLine: 4 }
    ]);
  });

  it("anchors an inline brace block at the header line", () => {
    expect(syntaxFoldsFor([
      "namespace A {",
      "  point P = coordinate(x: 0, y: 0)",
      "}"
    ].join("\n"))).toEqual([
      { kind: "syntax", startLine: 1, endLine: 3 }
    ]);
  });

  it("folds valid if then and else branches independently", () => {
    expect(syntaxFoldsFor([
      "if (true) {",
      "  point A = coordinate(x: 0, y: 0)",
      "} else {",
      "  point B = coordinate(x: 1, y: 1)",
      "}"
    ].join("\n"))).toEqual([
      { kind: "syntax", startLine: 1, endLine: 2 },
      { kind: "syntax", startLine: 3, endLine: 5 }
    ]);
  });

  it("folds nested and simple parenthesis pairs inside logical boundaries", () => {
    expect(syntaxFoldsFor([
      "foo(",
      "  bar(",
      "    value",
      "  )",
      ")"
    ].join("\n"))).toEqual([
      { kind: "syntax", startLine: 1, endLine: 5 },
      { kind: "syntax", startLine: 2, endLine: 4 }
    ]);
  });

  it("folds nested and mixed array delimiters", () => {
    expect(syntaxFoldsFor([
      "foo([",
      "  bar([",
      "    value",
      "  ])",
      "])"
    ].join("\n"))).toEqual([
      { kind: "syntax", startLine: 1, endLine: 5 },
      { kind: "syntax", startLine: 1, endLine: 5 },
      { kind: "syntax", startLine: 2, endLine: 4 },
      { kind: "syntax", startLine: 2, endLine: 4 }
    ]);
  });

  it("ignores quoted and trailing-comment delimiters", () => {
    expect(syntaxFoldsFor([
      "foo(\"( [ ) ]\", // ) ]",
      "  value // ( [",
      ")"
    ].join("\n"))).toEqual([
      { kind: "syntax", startLine: 1, endLine: 3 }
    ]);
  });

  it("ignores delimiters in full-line comments within a logical statement", () => {
    expect(syntaxFoldsFor([
      "foo(",
      "  // ) ]",
      "  value",
      ")"
    ].join("\n"))).toEqual([
      { kind: "syntax", startLine: 1, endLine: 4 }
    ]);
  });

  it("folds two or more consecutive full-line comments as one comment range", () => {
    expect(foldsFor([
      "// 前身頃",
      "  // 縫い代込み",
      "// 更新済み",
      "point A = coordinate(x: 0, y: 0)"
    ].join("\n"))).toEqual([
      { kind: "comment", startLine: 1, endLine: 3 }
    ]);
  });

  it("does not fold a single or trailing comment", () => {
    expect(foldsFor([
      "// single",
      "point A = coordinate(x: 0, y: 0) // trailing"
    ].join("\n"))).toEqual([]);
  });

  it("does not create an EOF-sized fold for an unclosed brace", () => {
    expect(syntaxFoldsFor([
      "namespace A {",
      "  point P = coordinate(x: 0, y: 0)"
    ].join("\n"))).toEqual([]);
  });

  it("fails closed for an invalid else in a non-conditional block", () => {
    expect(syntaxFoldsFor([
      "}",
      "namespace A {",
      "  point P = coordinate(x: 0, y: 0)",
      "} else {",
      "  point Q = coordinate(x: 1, y: 1)",
      "}"
    ].join("\n"))).toEqual([]);
  });

  it("fails closed for a second invalid else in a conditional block", () => {
    expect(syntaxFoldsFor([
      "if (true) {",
      "  point A = coordinate(x: 0, y: 0)",
      "} else {",
      "  point B = coordinate(x: 1, y: 1)",
      "} else {",
      "  point C = coordinate(x: 2, y: 2)",
      "}"
    ].join("\n"))).toEqual([]);
  });

  it("keeps independent valid blocks around an invalid else", () => {
    expect(syntaxFoldsFor([
      "namespace Before {",
      "  point A = coordinate(x: 0, y: 0)",
      "}",
      "namespace Broken {",
      "  point B = coordinate(x: 1, y: 1)",
      "} else {",
      "  point C = coordinate(x: 2, y: 2)",
      "}",
      "namespace After {",
      "  point D = coordinate(x: 3, y: 3)",
      "}"
    ].join("\n"))).toEqual([
      { kind: "syntax", startLine: 1, endLine: 3 },
      { kind: "syntax", startLine: 9, endLine: 11 }
    ]);
  });

  it("folds multiline block comments and ignores their delimiters", () => {
    expect(foldsFor([
      "/* comment { [ (",
      "   still comment } ] ) */",
      "point A = coordinate(x: 0, y: 0)"
    ].join("\n"))).toEqual([
      { kind: "comment", startLine: 1, endLine: 2 }
    ]);
  });

  it("fails closed for mismatched and unclosed delimiters", () => {
    expect(syntaxFoldsFor([
      "foo([",
      "  value",
      ")",
      "]"
    ].join("\n"))).toEqual([]);
    expect(syntaxFoldsFor([
      "foo(",
      "  bar()",
      "",
      "namespace A {",
      "  point P = coordinate(x: 0, y: 0)",
      "}"
    ].join("\n"))).toEqual([
      { kind: "syntax", startLine: 4, endLine: 6 }
    ]);
  });

  it("keeps independent valid structure around a malformed area", () => {
    expect(syntaxFoldsFor([
      "namespace Before {",
      "  point A = coordinate(x: 0, y: 0)",
      "}",
      "foo([",
      "  value",
      ")",
      "",
      "namespace After {",
      "  point B = coordinate(x: 1, y: 1)",
      "}"
    ].join("\n"))).toEqual([
      { kind: "syntax", startLine: 1, endLine: 3 },
      { kind: "syntax", startLine: 8, endLine: 10 }
    ]);
  });

  it("does not fold delimiters for an invalid source-map continuation", () => {
    expect(syntaxFoldsFor([
      "foo(",
      "  \"unterminated",
      "  \" )",
      "",
      "bar(",
      "  value",
      ")"
    ].join("\n"))).toEqual([
      { kind: "syntax", startLine: 5, endLine: 7 }
    ]);
  });

  it("resets quote handling at each physical line", () => {
    expect(syntaxFoldsFor([
      "foo(",
      "  \"value",
      "  ) \""
    ].join("\n"))).toEqual([
      { kind: "syntax", startLine: 1, endLine: 3 }
    ]);
  });
});
