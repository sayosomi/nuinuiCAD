import { queryDslCompletion, queryDslDefinition, queryDslReferences, planDslRenameEditsResult } from "@nuinuicad/nui-language";
import { compileFreshCanonicalText } from "@nuinuicad/nui-language/document";
import { describe, expect, it } from "vitest";

const source = (style: string, argument = 'hair: "#D0FBB2"') => [
  "nui 1",
  'module Colored(hair: string = "#6F2F00") {',
  "  style Hair {",
  `    fill: ${style},`,
  "    width: 0px,",
  "  }",
  "  line Closed[Hair] = polyline(points: [(0,0),(20,0),(20,20)], closed: true)",
  "}",
  `instance Lime = Colored(${argument})`,
  "instance Brown = Colored()"
].join("\n");

describe("#2405 Module parameter Style paint", () => {
  it("keeps a fixed Style shared across concrete instances", () => {
    const result = compileFreshCanonicalText(source("#6F2F00"));
    expect(result.status).toBe("valid");
    expect(result.doc.document?.modifiers).toEqual([
      expect.objectContaining({ name: "Hair", widthPx: 0, fill: { kind: "fixed", hex: "#6f2f00" } })
    ]);
  });

  it("binds explicit and default colors to different concrete instances", () => {
    const result = compileFreshCanonicalText(source("hair"));
    expect(result.diagnostics).toEqual([]);
    expect(result.status).toBe("valid");
    const model = result.doc.document!;
    const paints = (model.modifiers ?? []).filter(style => style.name === "Hair");
    expect(paints).toHaveLength(2);
    expect(new Set(paints.map(paint => paint.sourceIdentity)).size).toBe(2);
    for (const [instanceName, hex] of [["Lime", "#d0fbb2"], ["Brown", "#6f2f00"]]) {
      const instance = model.elements.find(element => element.type === "moduleInstance" && element.name === instanceName);
      expect(instance).toBeDefined();
      const child = model.elements.find(element => element.name === "Closed" && element.parentGroupId === instance!.id);
      expect(child).toBeDefined();
      const paint = paints.find(item => item.sourceIdentity === child!.modifierSourceIdentities?.[0]);
      expect(paint).toMatchObject({ name: "Hair", widthPx: 0, fill: { kind: "fixed", hex } });
    }
  });
});


it.each([
  ['"#123"', "short hex"], ['"#11223344"', "alpha hex"], ['"accent"', "theme-role string"],
  ['"#D0F" + "BB2"', "computed expression"], ['none', "none"], ['5', "wrong scalar type"]
])("rejects an explicit invalid %s (%s) without using the default", (argument) => {
  const result = compileFreshCanonicalText(source("hair", `hair: ${argument}`));
  expect(result.status).toBe("fatal");
  expect(result.diagnostics.some(item => item.severity === "error")).toBe(true);
});

it("keeps nested forwarding and earlier-default color proof tied to the concrete caller", () => {
  const text = [
    "nui 1",
    'module Color(first: string = "#6F2F00", second: string = first) {',
    "  style Paint {", "    fill: first,", "    color: second,", "  }",
    "  line Edge[Paint] = segment(start: (0,0), end: (20,0))",
    "}",
    'module Wrapper(tone: string = "#FFC9C9") {',
    "  instance Inner = Color(first: tone)",
    "}",
    'instance A = Wrapper(tone: "#D0FBB2")',
    "instance B = Wrapper()"
  ].join("\n");
  const result = compileFreshCanonicalText(text);
  expect(result.diagnostics).toEqual([]);
  expect(result.status).toBe("valid");
  const paints = result.doc.document?.modifiers?.filter(style => style.name === "Paint") ?? [];
  expect(paints.map(item => [item.fill, item.color])).toEqual([
    [{kind: "fixed", hex: "#d0fbb2"}, {kind: "fixed", hex: "#d0fbb2"}],
    [{kind: "fixed", hex: "#ffc9c9"}, {kind: "fixed", hex: "#ffc9c9"}]
  ]);
});

it("joins Style use, declared parameter and named argument in native Source queries", () => {
  const text = source("hair");
  const compiled = compileFreshCanonicalText(text).currentCompiled;
  const sourceRevision = compiled.spans.sourceMap.sourceRevision;
  const context = { source: { normalizedSource: text, sourceRevision }, semantic: { compiled, sourceRevision } };
  const definition = text.indexOf("hair:");
  const style = text.indexOf("hair,");
  const argument = text.lastIndexOf("hair:");
  const range = (from: number) => ({ from, to: from + 4 });
  expect(queryDslDefinition({ ...context, position: style + 1 })).toMatchObject({
    referenceRange: range(style), declarationRange: range(definition)
  });
  expect(queryDslReferences({ ...context, position: definition + 1 })?.referenceRanges)
    .toEqual([range(style), range(argument)]);
  expect(planDslRenameEditsResult(context, style + 1, "shade")).toMatchObject({status: "ok"});
  expect(queryDslCompletion({ ...context, position: style + 2 })?.candidates).toEqual(expect.arrayContaining([
      expect.objectContaining({kind: "binding", label: "hair"})
    ]));
});

it("leaves an uninstantiated required parameter as an authored declaration, not a missing paint error", () => {
  const text = source("hair").split("\n").slice(0, 8).join("\n")
    .replace('hair: string = "#6F2F00"', "hair: string");
  const compiled = compileFreshCanonicalText(text);
  expect(compiled.status).toBe("valid");
  expect(compiled.diagnostics.filter(item => item.severity === "error")).toEqual([]);
  expect(compiled.doc.document?.modifiers).toEqual([]);
});

it("does not fall through to a parameter when a nearer Group const owns the same name", () => {
  const text = source("hair")
    .replace("  style Hair {", '  group Inner {\n    const hair: string = "#FFC9C9"\n  style Hair {')
    .replace("\n}\ninstance Lime", "\n  }\n}\ninstance Lime");
  const compiled = compileFreshCanonicalText(text);
  expect(compiled.diagnostics.filter(item => item.severity === "error")).toEqual([]);
  expect(compiled.doc.document?.modifiers).toEqual([expect.objectContaining({
    name: "Hair", fill: {kind: "fixed", hex: "#ffc9c9"}
  })]);
});

it("accepts a directly initialized caller const, but not an alias initializer", () => {
  const text = source("hair", "hair: Shared")
    .replace("nui 1", 'nui 1\nconst Direct: string = "#D0FBB2"\nconst Shared: string = "#D0FBB2"');
  const direct = compileFreshCanonicalText(text);
  expect(direct.diagnostics).toEqual([]);
  expect(direct.doc.document?.modifiers).toEqual(expect.arrayContaining([
    expect.objectContaining({ fill: {kind: "fixed", hex: "#d0fbb2"} })
  ]));
  const alias = compileFreshCanonicalText(text.replace('const Shared: string = "#D0FBB2"', "const Shared: string = Direct"));
  expect(alias.status).toBe("fatal");
  expect(alias.diagnostics.some(item => item.code === "style-const-invalid-color")).toBe(true);
});

it("does not open width or optional strings, and preserves the existing fixed const route", () => {
  for (const text of [
    source("hair").replace("width: 0px", "width: hair"),
    source("hair").replace('hair: string = "#6F2F00"', "hair: string?")
  ]) {
    const result = compileFreshCanonicalText(text);
    expect(result.status, text).toBe("fatal");
    expect(result.diagnostics.some(item => item.severity === "error")).toBe(true);
  }
  const existing = compileFreshCanonicalText(
    source("HairAtRoot").replace("nui 1", 'nui 1\nconst HairAtRoot: string = "#FFC9C9"')
  );
  expect(existing.diagnostics).toEqual([]);
  expect(existing.doc.document?.modifiers).toEqual([
    expect.objectContaining({ fill: { kind: "fixed", hex: "#ffc9c9" } })
  ]);
});
