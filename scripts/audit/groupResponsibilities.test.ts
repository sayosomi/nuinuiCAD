import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { groupOperationFamily, groupOperationFamilies, reviewedNativeRegistrationSites } from "./groupOperationReview";
import { reviewedGroupDepthGuards } from "./groupDepthReview";
import { candidateRoles, extractGroupAuditSources, parsedGroupResponsibilities, fixedGroupDepthGuards, groupAuditFilePaths, unclassifiedGroupDepthGuards, semanticGroupDocument, nativeRegistrationSites } from "./groupResponsibilities";

describe("group responsibility census", () => {
  it("does not elevate a comment or display string into a parsed declaration", () => {
    const text = [
      "nui 1",
      "// group Fake { visible: false }",
      "group Real {",
      "  point namespace = coordinate(x: 1, y: 2)",
      "  point Q = offset(from: ::P, dx: 1, dy: 0)",
      "  text T = label(text: \"group Hidden visible\", anchor: namespace, size: 10)",
      "}",
      "layout Layout {",
      "  place Real(at: (0, 0))",
      "}"
    ].join("\n");
    const source = extractGroupAuditSources("sample.nui", text)[0]!;
    const rows = parsedGroupResponsibilities(source).statements;
    expect(rows.filter(row => row.roles.includes("named-group")).map(row => row.name)).toEqual(["Real"]);
    expect(rows.filter(row => row.roles.includes("new-keyword-collision")).map(row => row.name)).toEqual(["namespace"]);
    expect(rows.find(row => row.name === "Q")?.roles).toContain("absolute-reference");
    expect(rows.filter(row => row.roles.includes("place"))).toHaveLength(1);
    expect(rows.some(row => row.name === "Fake" || row.roles.includes("visible"))).toBe(false);
    expect(candidateRoles("// group Fake { visible: false }")).toContain("gates");
  });
  it("discovers independently encoded fixtures and leaves dynamic construction as search candidates", () => {
    const tsFixture = [
      'const a = ["nui 1", "group G {", "}"].join("\\n");',
      'const b = `nui 1\\ngroup Other {}`;',
      'const dynamic = ["nui 1", generate()].join("\\n");'
    ].join("\n");
    const sources = extractGroupAuditSources("fixture.ts", tsFixture);
    expect(sources.filter(source => source.source.includes("group")).map(source => source.kind)).toEqual(["join", "literal"]);
    expect(extractGroupAuditSources("fixture.json", JSON.stringify({ example: "nui 1\ngroup G {}" }))[0]?.location).toEqual("fixture.json#/example");
    expect(extractGroupAuditSources("fixture.rs", 'let a = r#"nui 1\ngroup G {}"#;')[0]?.kind).toEqual("rust-raw");
    expect(extractGroupAuditSources("fixture.md", ' ```nui\ngroup G {}\n```')[0]?.kind).toEqual("fence");
    expect(candidateRoles("if (groupPath.length <= 2)")).toContain("fixedDepthCandidate");
  });
});

describe("legacy Group-depth guard census", () => {
  it("reports a newly introduced guard and a duplicate rather than silently accepting it", () => {
    const path = "src/commands/example.ts";
    const content = "if (groupDepth > 2) return null; if (groupDepth > 2) return null; if (physicalSpan.segments.length !== 1) return null; if (groupDepth === 0) return null; if (groupPath.length > 2) return null; if (++groupDepth > 5) return null; if (group.enclosing) return null; if (owner.parentGroupId && (!parent || parent.parentGroupId)) return null;";
    const guards = fixedGroupDepthGuards(path, content);
    expect(guards).toEqual([
      ...Array(2).fill({ path, expression: "groupDepth > 2" }),
      { path, expression: "groupDepth === 0" }, { path, expression: "groupPath.length > 2" },
      { path, expression: "++groupDepth > 5" }, { path, expression: "group.enclosing" },
      { path, expression: "parent.parentGroupId" }
    ]);
    expect(unclassifiedGroupDepthGuards(guards, [])).toEqual(guards);
    expect(unclassifiedGroupDepthGuards(guards, [guards[0]!])).toEqual(guards.slice(1));
  });
  it("retains reversed comparisons and generic depth with Group context after the safe source prefilter", () => {
    const path = "src/commands/sample.ts";
    const cases = [
      ["if (2 < groupDepth) return null", "2 < groupDepth"],
      ["if (depth > 3 && group) return null", "depth > 3"],
      ['if (items.filter(x => x.kind === "group").length > 4) return null', 'items.filter(x => x.kind === "group").length > 4'],
      ["if (parent.parentGroupId) return null", "parent.parentGroupId"],
      ["if (group.enclosing) return null", "group.enclosing"]
    ];
    for (const [source, expression] of cases) expect(fixedGroupDepthGuards(path, source)).toEqual([{ path, expression }]);
    expect(fixedGroupDepthGuards(path, "// groupDepth > 2\nif (counter > 3) return null")).toEqual([]);
    expect(fixedGroupDepthGuards(path, "if (depth > 3) return null")).toEqual([]);
  });
  it("keeps actual production Group-depth checks classified", () => {
    const actual = groupAuditFilePaths(process.cwd()).flatMap(path =>
      /^(?:packages\/nui-language\/src|src|vscode-extension\/src)\/.+\.[cm]?tsx?$/.test(path) && !/\.(?:test|spec)\./.test(path)
        ? fixedGroupDepthGuards(path, readFileSync(path, "utf8")) : []);
    expect(unclassifiedGroupDepthGuards(actual, reviewedGroupDepthGuards)).toEqual([]);
  });
});

describe("registered command migration census", () => {
  it("classifies the actual manifest independently of menu visibility", () => {
    const manifest = JSON.parse(readFileSync("vscode-extension/package.json", "utf8")) as {
      contributes: { commands: { command: string }[] }
    };
    const commands = manifest.contributes.commands.map(item => item.command);
    expect(commands.flatMap(command => groupOperationFamily(command).length === 1 ? [] : [command])).toEqual([]);
    expect(Object.values(groupOperationFamilies).flat().map(id => "nuinuiCAD." + id).sort()).toEqual(commands.sort());
    expect(groupOperationFamily("nuinuiCAD.futureCommand")).toEqual([]);
  });
});


describe("actual saved document semantic census", () => {
  it("attributes an imported declaration to the saved document and detects an omitted dependency", async () => {
    const root = process.cwd();
    const path = "test/fixtures/group-responsibility-baseline/root.nui";
    const library = "test/fixtures/group-responsibility-baseline/lib.nui";
    const text = readFileSync(path, "utf8");
    const tracked = new Set([path, library]);
    const result = await semanticGroupDocument(root, path, text, tracked);
    expect(result.graphValid).toBe(true);
    expect(result.executable).toBe(true);
    expect(result.documents).toEqual([path, library]);
    expect(result.runtime.filter(row => row.origin?.sourceDocumentId === library && row.type === "line")).toHaveLength(2);
    expect(result.declarations.filter(row => row.name === "P" && row.kind === "geometry")).toHaveLength(5);
    const omitted = await semanticGroupDocument(root, path, text, new Set([path]));
    expect(omitted.graphValid).toBe(false);
    expect(omitted.documents).toEqual([path]);
    expect(omitted.graphDiagnostics.length).toBeGreaterThan(0);
  });
});

describe("native registration coverage", () => {
  it("checks the actual hidden commands, native providers and dynamic registration call sites in both directions", () => {
    const actual = groupAuditFilePaths(process.cwd()).flatMap(path =>
      path.startsWith("vscode-extension/src/") && /\.tsx?$/.test(path)
        ? nativeRegistrationSites(path, readFileSync(path, "utf8")) : []);
    const key = ({ path, method, argument }: { path: string; method: string; argument: string }) =>
      JSON.stringify([path, method, argument]);
    expect(actual.map(key).sort()).toEqual(reviewedNativeRegistrationSites.map(key).sort());
    const newSites = nativeRegistrationSites("vscode-extension/src/new.ts",
      'vscode.commands.registerCommand("nuinuiCAD.hidden", handler); vscode.languages.registerRenameProvider(selector, provider);');
    expect(newSites.map(site => site.method)).toEqual(["registerCommand", "registerRenameProvider"]);
    expect(newSites.some(site => reviewedNativeRegistrationSites.some(existing => key(existing) === key(site)))).toBe(false);
  });
});

it("classifies record-field collisions and qualified operands inside scalar calls", () => {
  const result = parsedGroupResponsibilities({ location: "test", kind: "document",
    source: "nui 1\nrecord R(apply: number)\nconst D: number = distance(::P, ::Q)\nconst Endpoint: number = distance(::Axis#start, ::Axis#end)\nconst Label: string = \"::P\"\nconst Labels: string[] = [\"::P\"]" });
  expect(result.statements.find(row => row.name === "R")?.roles).toContain("new-keyword-collision");
  expect(result.statements.find(row => row.name === "D")?.roles).toContain("absolute-reference");
  expect(result.statements.find(row => row.name === "Endpoint")?.roles).toContain("absolute-reference");
  expect(result.statements.find(row => row.name === "Label")).toBeUndefined();
  expect(result.statements.find(row => row.name === "Labels")).toBeUndefined();
});

it("classifies unnamed for containers by their real iteration slot, and separates Module gates from Layer and Style visibility", () => {
  const result = parsedGroupResponsibilities({ location: "test", kind: "document", source: [
    "nui 1",
    "for apply in range(min: 1, max: 2, step: 1) {",
    " point P = coordinate(x: apply, y: 0)", "}",
    "const Values: number[] = for namespace in range(min: 1, max: 2, step: 1) { namespace }",
    "const Choice: number = match Maybe { none => 0 some apply => 1 }",
    "module M() {", " point P = coordinate(x: 0, y: 0)", "}",
    "instance I(visible: false, enabled: true) = M()",
    "layer L(visible: false)", "style S {", " visible: false,", "}"
  ].join("\n") });
  expect(result.statements.find(row => row.roles.includes("for"))?.roles).toContain("new-keyword-collision");
  expect(result.statements.find(row => row.name === "Values")?.roles).toEqual(expect.arrayContaining(["value-for", "new-keyword-collision"]));
  expect(result.statements.find(row => row.name === "Choice")?.roles).toEqual(expect.arrayContaining(["value-match", "new-keyword-collision"]));
  expect(result.statements.find(row => row.name === "I")?.roles).toEqual(expect.arrayContaining(["module-boundary", "enabled", "visible"]));
  expect(result.statements.find(row => row.name === "L")?.roles).toContain("layer-visibility");
  expect(result.statements.find(row => row.name === "S")?.roles).toContain("style-visibility");
});
