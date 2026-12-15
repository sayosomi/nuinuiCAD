import { describe, expect, it } from "vitest";
import { compileDslDocument, createNuiLanguageSession, parseDslSnapshot, queryDslReferenceNameBuiltinHoverTarget } from "@nuinuicad/nui-language";

const options = { stagedRootScalarReferenceRoles: true as const };

describe("#2417 language service for reference name builtins", () => {
  it("shows the actual builtin signatures and does not mistake a declaration or string for a call", () => {
    const text = [
      "nui 1", "const nameOf: number = 10", 'const Literal: string = "sourceName(Width)"',
      "const Width: number = 14", "const A: string = nameOf(Width)",
      "const B: string? = sourceName(Width)"
    ].join("\n");
    const source = { normalizedSource: text, sourceRevision: 1 };
    const at = (token: string, from = 0) => queryDslReferenceNameBuiltinHoverTarget({
      source, position: text.indexOf(token, from) + 1
    });
    expect(at("nameOf:")).toBeNull();
    expect(at("sourceName(Width)", text.indexOf("const Literal"))).toBeNull();
    expect(at("nameOf(Width)", text.indexOf("const A"))).toMatchObject({ signature: "nameOf(ref) -> string" });
    expect(at("sourceName(Width)", text.indexOf("const B"))).toMatchObject({ signature: "sourceName(ref) -> string?" });
    const session = createNuiLanguageSession(text, options);
    expect(session.signatureHelp(text.lastIndexOf("sourceName(") + "sourceName(".length)?.signatures[0])
      .toMatchObject({ name: "sourceName", returnType: "string?", parameters: [{ type: "ref" }] });
  });

  it("completes sourceName for an optional string and declaration identities for nameOf, not literals", () => {
    const first = ["nui 1", "const Width: number = 14", "const A: string? = sour"].join("\n");
    const candidate = createNuiLanguageSession(first, options).completion(first.length)?.candidates;
    expect(candidate).toContainEqual(expect.objectContaining({ kind: "builtin", label: "sourceName", detail: "sourceName(ref) -> string?" }));
    const second = [
      "nui 1", "const Width: number = 14", "point Guide = coordinate(x: 0, y: 0, enabled: false)",
      "const A: string = nameOf(Width)"
    ].join("\n");
    const start = second.lastIndexOf("nameOf(") + "nameOf(".length;
    const names = createNuiLanguageSession(second, options).completion(start)?.candidates ?? [];
    expect(names).toContainEqual(expect.objectContaining({ kind: "binding", label: "Width" }));
    expect(names).toContainEqual(expect.objectContaining({ kind: "geometry", label: "Guide" }));
    expect(names.some(value => value.kind === "literal")).toBe(false);
  });

  it("renames the real binding and both name/provenance reads, leaving strings alone", () => {
    const text = [
      "nui 1", "const Width: number = 14", 'const Literal: string = "Width"',
      "const Name: string = nameOf(Width)", 'const Origin: string = sourceName(Width) ?? "none"'
    ].join("\n");
    const session = createNuiLanguageSession(text, options);
    const from = text.indexOf("nameOf(Width)") + "nameOf(".length;
    const result = session.rename(from, "Waist");
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    const ranges = result.plan.edits;
    const expected = [text.indexOf("Width"), from, text.indexOf("sourceName(Width)") + "sourceName(".length];
    expect(ranges.map(range => range.from).sort((a, b) => a - b)).toEqual(expected);
  });
});

it.each([
  'nameOf("Width")', "nameOf(Width + 1)", "nameOf(Missing)", "nameOf(Widths[0])",
  "sourceName(Width + 1)", "sourceName(Missing)"
])("#2417 refuses %s rather than returning a misleading string or none", expression => {
  const text = ["nui 1", "const Width: number = 14", "const Widths: number[] = [14]",
    `const Result: string? = ${expression}`].join("\n");
  const snapshot = { normalizedSource: text, sourceRevision: 1 };
  const parsed = parseDslSnapshot(snapshot, true);
  const compiled = compileDslDocument(text, { ...options, preparsed: parsed,
    assignedStatementIds: new Map(parsed.statements.map((_, index) => [index, `invalid-name:${index}`])) });
  expect(compiled.diagnostics.some(diagnostic => diagnostic.severity === "error" && diagnostic.line === 4)).toBe(true);
});
