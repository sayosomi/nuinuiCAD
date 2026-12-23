import { analyzeMultiDocumentModuleSemantics, buildMultiDocumentImportGraph, documentIdFromHost,
  moduleDeclarationContributor, savedSourceFingerprintFromHost } from "@nuinuicad/nui-language/workspace";
import { compileDslDocument, createModuleRuntimeContext, queryDslCompletion, queryDslDefinition, queryDslReferences, planDslRenameEditsResult } from "@nuinuicad/nui-language";
import { compileFreshCanonicalText, isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { describe, expect, it } from "vitest";
import { evaluateElementsReference } from "../geometry/evaluationEngine";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";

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
  const renamed = planDslRenameEditsResult(context, style + 1, "shade");
  expect(renamed).toMatchObject({status: "ok"});
  if (renamed.status !== "ok") throw new Error("Expected admitted rename");
  expect(renamed.plan.edits).toEqual([definition, style, argument].map(from => ({
    ...range(from), expectedText: "hair", newText: "shade"
  })));
  const edited = renamed.plan.edits.reduceRight((current, edit) =>
    current.slice(0, edit.from) + edit.newText + current.slice(edit.to), text);
  expect(edited).toBe(source("shade").replace("hair: string", "shade: string").replace('hair: "#D0FBB2"', 'shade: "#D0FBB2"'));
  expect(planDslRenameEditsResult(context, style + 1, "accent")).toMatchObject({status: "rejected"});
  const stale = {...context, source: {...context.source, sourceRevision: sourceRevision + 1}};
  expect(queryDslDefinition({...stale, position: style + 1})).toBeNull();
  expect(planDslRenameEditsResult(stale, style + 1, "shade")).toMatchObject({status: "rejected"});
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
    .replace("  style Hair {", '  namespace Inner {\n    const hair: string = "#FFC9C9"\n  style Hair {')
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
  expect(alias.diagnostics.some(item => item.code === "style-const-not-literal")).toBe(true);
});

it("does not open width or optional background and preserves the existing fixed const route", () => {
  for (const [text, property] of [
    [source("hair").replace("width: 0px", "width: hair"), "width"],
    ...["background"].map(property => [
      source("hair").replace('hair: string = "#6F2F00"', "hair: string? = none")
        .replace("fill: hair", `${property}: hair`), property
    ])
  ]) {
    const result = compileFreshCanonicalText(text);
    expect(result.status, property).toBe("fatal");
    expect(result.diagnostics).toContainEqual(expect.objectContaining({
      severity: "error", code: property === "width" ? "style-const-unresolved" : "style-const-invalid-type",
      presentation: expect.objectContaining({ parameters: expect.objectContaining({ property }) })
    }));
  }
  const existing = compileFreshCanonicalText(
    source("HairAtRoot").replace("nui 1", 'nui 1\nconst HairAtRoot: string = "#FFC9C9"')
  );
  expect(existing.diagnostics).toEqual([]);
  expect(existing.doc.document?.modifiers).toEqual([
    expect.objectContaining({ fill: { kind: "fixed", hex: "#ffc9c9" } })
  ]);
});

it("#2834 resolves both operand tokens and the bare optional stroke to their authored parameters", () => {
  const text = source("hair ?? shade")
    .replace('hair: string = "#6F2F00"', "hair: string?, shade: string?")
    .replace("    width: 0px,", "    color: hair,");
  const result = compileFreshCanonicalText(text);
  expect(result.status).toBe("valid");
  const compiled = result.currentCompiled;
  const sourceRevision = compiled.spans.sourceMap.sourceRevision;
  const context = { source: { normalizedSource: text, sourceRevision }, semantic: { compiled, sourceRevision } };
  for (const [reference, declaration, name] of [
    ["hair ??", "hair: string?", "hair"], ["shade,", "shade: string?", "shade"], ["hair,", "hair: string?", "hair"]
  ] as const) {
    const from = text.indexOf(reference);
    const target = text.indexOf(declaration);
    expect(queryDslDefinition({ ...context, position: from + 1 })).toMatchObject({
      referenceRange: { from, to: from + name.length }, declarationRange: { from: target, to: target + name.length }
    });
  }
});

it.each([
  ["fill", "hair ?? shade", "shade: number?", "style-fill-invalid"],
  ["color", "hair ?? shade", "shade: string", "style-color-invalid"],
  ["color", "none", "shade: string?", "style-color-invalid"],
  ["width", "hair ?? shade", "shade: string?", "style-width-invalid"],
  ["background", "hair ?? shade", "shade: string?", "style-background-invalid"]
])("#2834 does not widen Style %s to unsupported expressions", (key, expression, other, code) => {
  const text = source("hair", "").replace('hair: string = "#6F2F00"', `hair: string?, ${other}`)
    .replace("    fill: hair,\n    width: 0px,", `    ${key}: ${expression},`);
  const result = compileFreshCanonicalText(text);
  expect(result.status).toBe("fatal");
  expect(result.diagnostics).toContainEqual(expect.objectContaining({ code, severity: "error" }));
});

it("#2817 admits optional strings for fill; explicit and omitted none both clear paint", () => {
  const authored = source("hair").replace('hair: string = "#6F2F00"', "hair: string? = none") +
    "\ninstance Clear = Colored(hair: none)";
  const result = compileFreshCanonicalText(authored);
  expect(result.status).toBe("valid");
  expect(result.diagnostics).toEqual([]);
  const compiled = result.currentCompiled;
  if (!isLastGoodDslDocument(compiled)) throw new Error("expected compiled optional fill");
  const model = compiled.document;
  const evaluation = evaluateElementsReference(model.elements, buildEvaluationOptions({
    compiledDocument: compiled, evaluationLimitIndex: undefined
  }));
  expect(evaluation.errors).toEqual([]);
  for (const [name, expected] of [
    ["Lime", { kind: "fixed", hex: "#d0fbb2" }],
    ["Brown", { kind: "none" }],
    ["Clear", { kind: "none" }]
  ] as const) {
    const instance = model.elements.find(element => element.type === "moduleInstance" && element.name === name);
    const child = model.elements.find(element => element.name === "Closed" && element.parentGroupId === instance?.id);
    expect(instance).toBeDefined();
    expect(child).toBeDefined();
    expect(evaluation.effectiveDrawingModifierResolutions?.get(child!.id)?.fill.value).toEqual(expected);
  }
});

const savedPaint = async (specialization: string, definition: string) => {
  const root = { kind: "root-current" as const, sourceRevision: 7,
    documentId: documentIdFromHost("file:///style-module/root.nui"),
    normalizedSource: ["nui 1", 'import "./lib.nui" as use', specialization].join("\n") };
  const dependency = { kind: "dependency-saved" as const,
    documentId: documentIdFromHost("file:///style-module/lib.nui"),
    savedSourceFingerprint: savedSourceFingerprintFromHost("saved-style-1"),
    normalizedSource: "nui 1\n" + definition };
  const graph = await buildMultiDocumentImportGraph({root, stagedAuthoredEndpoint: true,
    declarationContributors: [moduleDeclarationContributor],
    loader: { loadSavedDependency: async () => ({status: "loaded", snapshot: dependency}) }
  });
  const analysis = analyzeMultiDocumentModuleSemantics(graph, {stagedRootScalarReferenceRoles: true});
  const artifact = graph.nodes.get(root.documentId)!.artifact;
  const compiled = compileDslDocument(root.normalizedSource, {
    sourceRevision: root.sourceRevision, preparsed: artifact.parsed,
    assignedStatementIds: artifact.statementIdByStatementIndex, stagedRootScalarReferenceRoles: true,
    moduleRuntimeContext: createModuleRuntimeContext(graph, analysis)
  });
  return {compiled, root, dependency};
};

it("validates a saved callee's unused Style even if the instance has no drawable body", async () => {
  const definition = ['export module Wrapper(hair: string) {', "  style Paint {",
    "    fill: hair,", "  }", "}"].join("\n");
  const valid = await savedPaint('instance A = use::Wrapper(hair: "#D0FBB2")', definition);
  expect(valid.compiled.diagnostics).toEqual([]);
  expect(valid.compiled.document?.modifiers).toEqual([expect.objectContaining({
    fill: {kind: "fixed", hex: "#d0fbb2"}
  })]);
  const invalid = await savedPaint('instance A = use::Wrapper(hair: "#123")', definition);
  expect(invalid.compiled.document).toBeNull();
  const from = invalid.root.normalizedSource.indexOf('"#123"');
  expect(invalid.compiled.diagnostics).toContainEqual(expect.objectContaining({
    code: "style-const-invalid-color", physicalSpan: {sourceRevision: 7, segments: [{from, to: from + 6}]}
  }));
});

it("attributes a forwarded refusal to the root argument, not the valid saved forwarding token", async () => {
  const definition = ["module Colored(hair: string) {", "  style Paint {",
    "    fill: hair,", "  }", "  line Edge[Paint] = segment(start: (0,0), end: (20,0))", "}",
    "export module Wrapper(tone: string) {", "  instance Inner = Colored(hair: tone)", "}"].join("\n");
  const bad = await savedPaint('instance A = use::Wrapper(tone: "#123")', definition);
  const diagnostic = bad.compiled.diagnostics.find(item => item.code === "style-const-invalid-color");
  const from = bad.root.normalizedSource.indexOf('"#123"');
  expect(diagnostic).toMatchObject({physicalSpan: {sourceRevision: 7, segments: [{from, to: from + 6}]}});
  expect(diagnostic?.location).toBeUndefined();
});

it("attributes a default forwarding refusal to the earlier default in the saved definition", async () => {
  const definition = ['export module Wrapper(first: string = "#123", second: string = first) {',
    "  style Paint {", "    fill: second,", "  }",
    "  line Edge[Paint] = segment(start: (0,0), end: (20,0))", "}"].join("\n");
  const bad = await savedPaint("instance A = use::Wrapper()", definition);
  const from = bad.dependency.normalizedSource.indexOf('"#123"');
  expect(bad.compiled.diagnostics).toContainEqual(expect.objectContaining({
    code: "style-const-invalid-color",
    location: {source: {kind: "dependency-saved", documentId: bad.dependency.documentId,
      savedSourceFingerprint: bad.dependency.savedSourceFingerprint}, range: {from, to: from + 6}}
  }));
});

it("refuses F2 rather than capturing a closer Group const used by a fixed Style", () => {
  const text = source("hair")
    .replace("  style Hair {", '  namespace Inner {\n    const shade: string = "#FFC9C9"\n  style Hair {')
    .replace("\n}\ninstance Lime", "\n  }\n}\ninstance Lime");
  const compiled = compileFreshCanonicalText(text).currentCompiled;
  expect(compiled.diagnostics).toEqual([]);
  const sourceRevision = compiled.spans.sourceMap.sourceRevision;
  const context = {source: {normalizedSource: text, sourceRevision}, semantic: {compiled, sourceRevision}};
  expect(planDslRenameEditsResult(context, text.indexOf("hair,") + 1, "shade")).toMatchObject({status: "rejected"});
});

it("#2416 uses the same concrete Module argument proof for text backgrounds", () => {
  const text = source("hair")
    .replace("fill: hair,", "background: hair,")
    .replace("line Closed[Hair] = polyline(points: [(0,0),(20,0),(20,20)], closed: true)",
      'text Closed[Hair] = label(text: "A", anchor: (0, 0), size: 4)');
  const compiled = compileFreshCanonicalText(text, true).currentCompiled;
  expect(compiled.diagnostics).toEqual([]);
  for (const [name, hex] of [["Lime","#d0fbb2"],["Brown","#6f2f00"]] as const) {
    const instance = compiled.document!.elements.find(element => element.name === name)!;
    const child = compiled.document!.elements.find(element => element.name === "Closed" && element.parentGroupId === instance.id)!;
    const modifier = compiled.document?.modifiers?.find(style => style.sourceIdentity === child.modifierSourceIdentities?.[0]);
    expect(modifier?.background).toEqual({kind:"fixed",hex});
    expect(modifier?.fill).toBeUndefined();
  }
  const revision = compiled.spans.sourceMap.sourceRevision;
  const context = { source:{normalizedSource:text,sourceRevision:revision}, semantic:{compiled,sourceRevision:revision} };
  const parameter = text.indexOf("hair:");
  const use = text.indexOf("background: hair") + "background: ".length;
  expect(queryDslDefinition({...context,position:use+1})).toMatchObject({
    referenceRange:{from:use,to:use+4}, declarationRange:{from:parameter,to:parameter+4}
  });
  expect(planDslRenameEditsResult(context,use+1,"paperTint")).toMatchObject({status:"ok"});
  expect(planDslRenameEditsResult(context,use+1,"accent").status).not.toBe("ok");
});
