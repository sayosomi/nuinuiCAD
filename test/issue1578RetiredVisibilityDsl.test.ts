import { describe, expect, it } from "vitest";
import { compileDslDocument, parseDsl } from "@nuinuicad/nui-language";

describe("#1578 retired Canvas visibility source syntax", () => {
  const role = 'role seam (name: "Seam")';

  it.each([
    ["role declaration", [role], 2, "role"],
    ["view declaration", [role, "view Pattern (default: true, seam: false)"], 3, "view"],
    ["active view", [role, "view Pattern (default: true, seam: false)", "activeView Pattern"], 4, "activeView"],
    ["drawable membership", [role, "point P = coordinate(x: 1, y: 2, roles: [seam])"], 3, "roles"],
    ["group membership", [role, "group G (roles: [seam]) {", "  point P = coordinate(x: 1, y: 2)", "}"], 3, "roles"],
    ["module-local drawable membership", [role, "module Template() {", "  point P = coordinate(x: 1, y: 2, roles: [seam])", "}"], 4, "roles"]
  ] as const)("rejects %s at the legacy token", (_name, lines, line, token) => {
    const source = ["nui 1", ...lines].join("\n");
    const errors = compileDslDocument(source).diagnostics.filter(diagnostic =>
      diagnostic.severity === "error" && diagnostic.line === line
    );
    expect(errors.some(({ physicalSpan }) => physicalSpan?.segments.some(segment =>
      source.slice(segment.from, segment.to) === token
    ))).toBe(true);
  });

  it("does not reserve retired names in ordinary declarations or string values", () => {
    const source = [
      "nui 1",
      "const role: number = 4",
      "const view: number = role + 1",
      "point activeView = coordinate(x: view, y: role)",
      'text note = label(text: "role view activeView roles:", anchor: activeView)'
    ].join("\n");
    expect(parseDsl(source).diagnostics).toEqual([]);
    const preparsed = parseDsl(source);
    const ids = new Map(preparsed.statements.map((_, index) => [index, `retired-visibility:${index}`]));
    expect(compileDslDocument(source, { preparsed, assignedStatementIds: ids, assignedElementIds: ids }).diagnostics).toEqual([]);
  });
});
