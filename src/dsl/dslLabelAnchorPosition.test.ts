import { expect, it } from "vitest";
import { serializeDocumentToDsl } from "@nuinuicad/nui-language";
import { compileFreshCanonicalText, isLastGoodDslDocument } from "@nuinuicad/nui-language/document";

const compile = (source: string) => compileFreshCanonicalText(source, true).currentCompiled;
const label = (position: string) => `text Caption = label(text: "AB", anchor: (7, 6), size: 4${position})`;

it.each(["topLeft", "bottomLeft", "topRight", "bottomRight", "topCenter", "bottomCenter"])(
  "keeps the approved @%s literal as an authored field through canonical source generation",
  position => {
    const parsed = compile(`nui 1\n${label(`, anchorPosition: @${position}`)}\n`);
    expect(parsed.diagnostics).toEqual([]);
    if (!isLastGoodDslDocument(parsed)) throw new Error("Expected a valid label");
    expect(parsed.document.elements[0]).toHaveProperty("anchorPosition", position);
    const regenerated = serializeDocumentToDsl(parsed.document, 1);
    expect(regenerated).toContain(`anchorPosition: @${position}`);
    const reparsed = compile(regenerated);
    expect(reparsed.diagnostics).toEqual([]);
    expect(reparsed.document?.elements[0]).toHaveProperty("anchorPosition", position);
  }
);

it("does not write an anchorPosition into old labels by default", () => {
  const parsed = compile(`nui 1\n${label("")}\n`);
  expect(parsed.diagnostics).toEqual([]);
  if (!isLastGoodDslDocument(parsed)) throw new Error("Expected a valid legacy label");
  expect(parsed.document.elements[0]).not.toHaveProperty("anchorPosition");
  expect(serializeDocumentToDsl(parsed.document, 1)).not.toContain("anchorPosition");
});

it.each(["@center", '"topRight"', "42", "Choice"])(
  "rejects a non-contract anchorPosition value %s",
  position => {
    const parsed = compile(`nui 1\n${label(`, anchorPosition: ${position}`)}\n`);
    expect(parsed.diagnostics).toContainEqual(expect.objectContaining({ severity: "error" }));
  }
);

it("keeps the literal inside a Module Group used by Example", () => {
  const source = `nui 1
module Pattern() {
  namespace G {
    ${label(", anchorPosition: @bottomCenter")}
  }
}
example {
  instance Demo = Pattern()
}
`;
  const parsed = compile(source);
  expect(parsed.diagnostics).toEqual([]);
  if (!isLastGoodDslDocument(parsed)) throw new Error("Expected a valid Example label");
  expect(parsed.document.elements).toContainEqual(expect.objectContaining({ type: "text", anchorPosition: "bottomCenter" }));
});

it("does not turn a Module choice-valued argument into an authored anchor-position literal", () => {
  const source = `nui 1
module Pattern(Position: choice(topLeft, bottomRight) = @bottomRight) {
  ${label(", anchorPosition: Position")}
}
instance Demo = Pattern()
`;
  const parsed = compile(source);
  expect(parsed.diagnostics).toContainEqual(expect.objectContaining({ severity: "error" }));
});
