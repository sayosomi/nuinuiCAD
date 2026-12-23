import { describe, expect, it } from "vitest";
import { compileDslDocument } from "@nuinuicad/nui-language";
import { parseDsl } from "@nuinuicad/nui-language";
import { emptyDocument } from "@nuinuicad/nui-language";
import { regenerateCanonicalFromModel } from "@nuinuicad/nui-language/document";

describe("nui 1 cutover", () => {
  it("does not recognize the removed var surface syntax", () => {
    const parsed = parseDsl("nui 1\nvar width = 10");
    expect(parsed.statements.some((statement) => (statement as { kind: string }).kind === "variable")).toBe(false);
    expect(parsed.diagnostics.some((diagnostic) => diagnostic.severity === "error")).toBe(true);
  });

  it("creates canonical nui 1 documents without authored activity gates", () => {
    const canonical = regenerateCanonicalFromModel(emptyDocument(), 1);
    expect(canonical.sourceText.trimEnd()).toBe("nui 1");
    expect(canonical.doc.majorVersion).toBe(1);
    const compiled = compileDslDocument("nui 1\npoint A = coordinate(x: 0, y: 0, visible: false)");
    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([expect.objectContaining({ code: "retired-activity-element-visible" })]);
    expect(compiled.document).toBeNull();
    expect(compileDslDocument("nui 1\npoint A = coordinate(x: 0, y: 0)").document?.elements[0]).toMatchObject({ activity: "visible" });
  });
});
