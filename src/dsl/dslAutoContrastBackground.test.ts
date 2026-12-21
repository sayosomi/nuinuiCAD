import { describe, expect, it } from "vitest";
import { compileFreshCanonicalText, isLastGoodDslDocument } from "@nuinuicad/nui-language/document";

const input = (operand: string, prelude = "", property = "background") =>
  ["nui 1", prelude, "style Label {", `  ${property}: ${operand},`, "}", 'text Caption[Label] = label(text: "Test", anchor: (2, 3), size: 4)', ""].join("\n");
const compile = (source: string) => compileFreshCanonicalText(source, true).currentCompiled;

describe("autoContrast text backdrop authoring", () => {
  it.each([
    ['autoContrast("#F2D8BE")', "", "#F2D8BE"],
    ["autoContrast(Accent)", 'const Accent: string = "#C72B3B"', "#C72B3B"],
  ])("keeps a valid string as a destination-dependent background recipe", (operand, prelude, foreground) => {
    const got = compile(input(operand, prelude));
    expect(got.diagnostics).toEqual([]);
    if (!isLastGoodDslDocument(got)) throw new Error("Rejected valid backdrop");
    expect(got.document.modifiers!).toEqual([expect.objectContaining({
      name: "Label", background: { kind: "autoContrast", foreground }
    })]);
  });

  it("warns at the argument and keeps the backdrop for rendering", () => {
    const source = input("autoContrast(Accent)", 'const Accent: string = "DMC300"');
    const got = compile(source);
    expect(got.diagnostics).toEqual([expect.objectContaining({
      severity: "warning", code: "style-auto-contrast-non-color",
      physicalSpan: expect.objectContaining({ segments: [{ from: source.lastIndexOf("Accent"), to: source.lastIndexOf("Accent") + 6 }] })
    })]);
    if (!isLastGoodDslDocument(got)) throw new Error("Warning prevented backdrop");
    expect(got.document.modifiers![0]?.background).toEqual({ kind: "autoContrast", foreground: "DMC300" });
  });

  it.each([
    ["autoContrast()", "", "background", "style-auto-contrast-invalid"],
    ['autoContrast(color: "#000000")', "", "background", "style-auto-contrast-invalid"],
    ["autoContrast(4)", "", "background", "style-auto-contrast-invalid-argument"],
    ["autoContrast(Accent)", "const Accent: number = 4", "background", "style-const-invalid-type"],
    ["autoContrast(Unknown)", "", "background", "style-const-unresolved"],
    ['autoContrast("#000000")', "", "fill", "style-fill-invalid"],
    ["Accent", 'const Accent: string = "DMC300"', "background", "style-const-invalid-color"],
  ])("does not hide invalid syntax, type, scope or fixed paints", (operand, prelude, property, code) => {
    expect(compile(input(operand, prelude, property)).diagnostics)
      .toContainEqual(expect.objectContaining({ severity: "error", code }));
  });
});

it.each(["#C72B3B", "DMC300"])("reads a typed record or palette value %s without forcing it to be hex", (color) => {
  const typedPrelude = [
    "module PaletteSource() {", `  const Ink: string = "${color}"`, "  export { Ink }", "}",
    "instance Palette = PaletteSource()",
    "record Colors(ink: string = Palette.Ink)", "const Labels: Colors = Colors()"
  ].join("\n");
  for (const source of ["Palette.Ink", "Labels.ink"]) {
    const got = compile(input(`autoContrast(${source})`, typedPrelude));
    expect(got.diagnostics.map(row => row.code)).toEqual(color[0] === "#" ? [] : ["style-auto-contrast-non-color"]);
    if (!isLastGoodDslDocument(got)) throw new Error("Rejected backed string");
    expect(got.document.modifiers![0]?.background).toEqual({ kind: "autoContrast", foreground: color });
  }
});

it("uses each Module instance's argument and reports a non-color once at the authored use", () => {
  const text = [
    "nui 1", "module Caption(ink: string) {",
    "  style Backdrop {", "    background: autoContrast(ink),", "  }",
    '  text Label[Backdrop] = label(text: "Text", anchor: (2, 3), size: 4)', "}",
    'instance One = Caption(ink: "#FFFFFF")', 'instance Two = Caption(ink: "DMC300")',
    'instance Three = Caption(ink: "DMC740")', ""
  ].join("\n");
  const got = compile(text);
  expect(got.diagnostics).toEqual([expect.objectContaining({ code: "style-auto-contrast-non-color", severity: "warning",
    physicalSpan: expect.objectContaining({ segments: [{ from: text.indexOf("autoContrast(ink)") + 13, to: text.indexOf("autoContrast(ink)") + 16 }] })
  })]);
  if (!isLastGoodDslDocument(got)) throw new Error("Rejected Module backdrop");
  expect(got.document.modifiers!.map(style => style.background)).toEqual([
    { kind: "autoContrast", foreground: "#FFFFFF" },
    { kind: "autoContrast", foreground: "DMC300" },
    { kind: "autoContrast", foreground: "DMC740" }
  ]);
});

it("uses a saved palette through a typed record without exposing a private slot", async () => {
  const { buildRecordImport } = await import("../../test/issue1439Support");
  const saved = [
    "nui 1", "export module PaletteSource() {", '  const Ink: string = "#F2D8BE"',
    '  const Hidden: string = "#010203"', "  export { Ink }", "}"
  ].join("\n");
  const prelude = [
    'import "./palette.nui" as saved', "instance Palette = saved::PaletteSource()",
    "record Colors(ink: string = Palette.Ink)", "const Labels: Colors = Colors()"
  ].join("\n");
  const valid = await buildRecordImport(input("autoContrast(Labels.ink)", prelude), { "palette.nui": saved }, undefined, true);
  expect(valid.errors).toEqual([]);
  expect(valid.compiled.document?.modifiers?.[0]?.background)
    .toEqual({ kind: "autoContrast", foreground: "#F2D8BE" });
  const invalid = await buildRecordImport(input("autoContrast(Palette.Hidden)", prelude), { "palette.nui": saved }, undefined, true);
  expect(invalid.errors).toContainEqual(expect.objectContaining({ severity: "error", code: "style-const-unresolved" }));
});
