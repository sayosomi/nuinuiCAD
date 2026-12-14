import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  DocumentInspectInputError,
  inspectNuiDocument,
  type SourceRangeDto
} from "../src/documentSnapshot";

const temporaryDirectories: string[] = [];

const makeTempDocument = async (source: string, filename = "sample.nui") => {
  const directory = await mkdtemp(path.join(tmpdir(), "nuinuicad-mcp-"));
  temporaryDirectories.push(directory);
  const filePath = path.join(directory, filename);
  await writeFile(filePath, source, "utf8");
  return filePath;
};

const makeTempWorkspace = async (files: Readonly<Record<string, string>>) => {
  const directory = await mkdtemp(path.join(tmpdir(), "nuinuicad-mcp-workspace-"));
  temporaryDirectories.push(directory);
  const paths = new Map<string, string>();
  for (const [filename, source] of Object.entries(files)) {
    const filePath = path.join(directory, filename);
    await writeFile(filePath, source, "utf8");
    paths.set(filename, filePath);
  }
  return paths;
};

const rangeText = (source: string, range: SourceRangeDto): string => {
  const normalized = source.replace(/\r\n/g, "\n");
  return range.segments
    .map((segment) => normalized.slice(segment.from.offset, segment.to.offset))
    .join("");
};

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) =>
    rm(directory, { recursive: true, force: true })
  ));
});

describe("inspectNuiDocument", () => {
  it("returns a valid exact-current snapshot with compact declarations and elements", async () => {
    const filePath = await makeTempDocument([
      "nui 1",
      "const width: number = 10",
      "point A = coordinate(x: 0, y: 0)"
    ].join("\n"));

    const result = await inspectNuiDocument(filePath);

    expect(result.path).toBe(await import("node:fs/promises").then(({ realpath }) => realpath(filePath)));
    expect(result.sourceIdentity.algorithm).toBe("sha256");
    expect(result.sourceIdentity.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(result.compileStatus).toBe("valid");
    expect(result.currentSemantics).toEqual({ available: true, sourceRevision: expect.any(Number) });
    expect(result.summary.declarations).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: "typedDeclaration", name: "width", bindingKind: "const" }),
      expect.objectContaining({ kind: "element", name: "A", category: "point", construction: "coordinate" })
    ]));
    expect(result.summary.elements).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: "A", type: "freePoint", activity: "visible" })
    ]));
  });

  it("keeps lint diagnostics separate and valid-only lint does not change compile status", async () => {
    const source = [
      "nui 1",
      "const unused: number = 1"
    ].join("\r\n");
    const filePath = await makeTempDocument(source);

    const result = await inspectNuiDocument(filePath);
    expect(result.compileStatus).toBe("valid");
    expect(result.diagnostics.compile).toEqual([]);
    expect(result.diagnostics.binding).toEqual([]);
    expect(result.diagnostics.lint).toEqual([
      expect.objectContaining({
        severity: "warning",
        code: "unused-typed-declaration",
        sourceRevision: result.lifecycle.sourceRevision,
        range: expect.objectContaining({
          sourceRevision: result.lifecycle.sourceRevision,
          segments: [expect.objectContaining({
            from: expect.objectContaining({ line: 2 }),
            to: expect.objectContaining({ line: 2 })
          })]
        })
      })
    ]);
    expect(rangeText(source, result.diagnostics.lint[0]!.range!)).toBe("unused");
  });

  it("reports an unused imported alias through lint without changing compile status", async () => {
    const files = await makeTempWorkspace({
      "root.nui": [
        "nui 1",
        "import \"./library.nui\" as library"
      ].join("\n"),
      "library.nui": [
        "nui 1",
        "export module Pocket() {",
        "}"
      ].join("\n")
    });

    const result = await inspectNuiDocument(files.get("root.nui")!);
    expect(result.compileStatus).toBe("valid");
    expect(result.diagnostics.compile).toEqual([]);
    expect(result.diagnostics.lint).toEqual([
      expect.objectContaining({
        severity: "warning",
        code: "unused-import",
        presentation: { key: "diagnostic.unused-import", parameters: { name: "library" } },
        range: expect.objectContaining({
          segments: [expect.objectContaining({
            from: expect.objectContaining({ line: 2 }),
            to: expect.objectContaining({ line: 2 })
          })]
        })
      })
    ]);
    expect(rangeText(
      await readFile(files.get("root.nui")!, "utf8"),
      result.diagnostics.lint[0]!.range!
    )).toBe("library");
  });

  it("does not report a valid direct imported Module use as unused", async () => {
    const files = await makeTempWorkspace({
      "root.nui": [
        "nui 1",
        "import \"./library.nui\" as library",
        "instance use = library::Pocket()"
      ].join("\n"),
      "library.nui": [
        "nui 1",
        "export module Pocket() {",
        "}"
      ].join("\n")
    });

    const result = await inspectNuiDocument(files.get("root.nui")!);
    expect(result.diagnostics.lint.some((diagnostic) => diagnostic.code === "unused-import")).toBe(false);
  });

  it("fails closed for a graph load failure without adding unused-import", async () => {
    const filePath = await makeTempDocument([
      "nui 1",
      "import \"./missing.nui\" as missing"
    ].join("\n"), "root.nui");

    const result = await inspectNuiDocument(filePath);
    expect(result.compileStatus).toBe("valid");
    expect(result.diagnostics.lint).toEqual([]);
  });

  it("leaves existing compile diagnostics unchanged when lint proof is unavailable", async () => {
    const filePath = await makeTempDocument([
      "nui 1",
      "const unused: number = 1",
      "this is not valid nui syntax"
    ].join("\n"));

    const result = await inspectNuiDocument(filePath);
    expect(result.compileStatus).toBe("fatal");
    expect(result.diagnostics.compile.some((diagnostic) => diagnostic.severity === "error")).toBe(true);
    expect(result.diagnostics.lint).toEqual([]);
  });

  it("keeps element IDs stable while exact source identity is unchanged", async () => {
    const filePath = await makeTempDocument([
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = offset(from: A, dx: 1, dy: 0)"
    ].join("\n"));

    const first = await inspectNuiDocument(filePath);
    const second = await inspectNuiDocument(filePath);

    expect(second.sourceIdentity).toEqual(first.sourceIdentity);
    expect(second.summary.elements.map((element) => element.id))
      .toEqual(first.summary.elements.map((element) => element.id));
  });

  it("keeps warning snapshots semantically available", async () => {
    const filePath = await makeTempDocument([
      "nui 1",
      "point UsesMissing = offset(from: Missing, dx: 1, dy: 0)"
    ].join("\n"));

    const result = await inspectNuiDocument(filePath);

    expect(result.compileStatus).toBe("warning");
    expect(result.currentSemantics.available).toBe(true);
    expect(result.diagnostics.compile).toEqual(expect.arrayContaining([
      expect.objectContaining({ severity: "warning", message: expect.stringContaining("Missing") })
    ]));
    expect(result.summary.elements).toHaveLength(1);
  });

  it("fails closed on fatal current source instead of exposing last-good semantics", async () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "this is not valid nui syntax"
    ].join("\n");
    const filePath = await makeTempDocument(source);

    const result = await inspectNuiDocument(filePath);

    expect(result.compileStatus).toBe("fatal");
    expect(result.currentSemantics).toEqual({ available: false, sourceRevision: null });
    expect(result.diagnostics.compile.some((diagnostic) => diagnostic.severity === "error")).toBe(true);
    expect(result.summary.elements).toEqual([]);
  });

  it("projects CRLF diagnostic ranges onto LF-normalized zero-based offsets", async () => {
    const source = [
      "nui 1",
      "module M(required: number) {",
      "}",
      "instance Use = M()"
    ].join("\r\n");
    const filePath = await makeTempDocument(source);

    const result = await inspectNuiDocument(filePath);
    const diagnostic = result.diagnostics.compile.find((item) => item.code === "module-missing-argument");

    expect(diagnostic).toBeDefined();
    expect(diagnostic!.relatedInformation).toHaveLength(1);
    const related = diagnostic!.relatedInformation![0]!;
    expect(related.physicalSpan.segments).toHaveLength(1);
    expect(rangeText(source, related.range)).toBe("required");
    expect(related.range.segments[0]!.from.line).toBe(2);
    expect(related.range.segments[0]!.from.column).toBeGreaterThan(1);
    expect(related.range.segments[0]!.from.offset).toBeGreaterThan(0);
  });

  it("preserves structured related diagnostic information", async () => {
    const source = [
      "nui 1",
      "module M(required: number) {",
      "}",
      "instance Use = M()"
    ].join("\n");
    const filePath = await makeTempDocument(source);

    const result = await inspectNuiDocument(filePath);
    const diagnostic = result.diagnostics.compile.find((item) => item.code === "module-missing-argument");

    expect(diagnostic).toMatchObject({
      severity: "error",
      code: "module-missing-argument",
      relatedInformation: [{ message: expect.any(String) }]
    });
    expect(rangeText(source, diagnostic!.relatedInformation![0]!.range)).toBe("required");
  });

  it("changes source identity when file content changes between calls", async () => {
    const filePath = await makeTempDocument("nui 1\npoint A = coordinate(x: 0, y: 0)");
    const first = await inspectNuiDocument(filePath);

    await writeFile(filePath, "nui 1\npoint A = coordinate(x: 1, y: 0)", "utf8");
    const second = await inspectNuiDocument(filePath);

    expect(second.sourceIdentity.hash).not.toBe(first.sourceIdentity.hash);
  });

  it("rejects relative, missing, and non-.nui paths cleanly", async () => {
    await expect(inspectNuiDocument("relative.nui")).rejects.toBeInstanceOf(DocumentInspectInputError);
    await expect(inspectNuiDocument(path.join(tmpdir(), "definitely-missing-nuinuicad-file.nui")))
      .rejects.toThrow(/does not exist/);
    const otherFile = await makeTempDocument("nui 1", "sample.txt");
    await expect(inspectNuiDocument(otherFile)).rejects.toThrow(/only \.nui/);
  });
});

describe("#2351 example-scoped imports in document_inspect", () => {
  it("inspects both reciprocal examples and a normal importer with actual current compile results", async () => {
    const a = [
      "nui 1", "const SpareValue: number = 31", "export module A() {", "  line fromA = segment(start: (0, 0), end: (20, 0))", "}",
      "example {", '  import "./b.nui" as b', "  instance a = A()", "  instance sample = b::B()", "}"
    ].join("\r\n");
    const b = [
      "nui 1", "export module B() {", "  line fromB = segment(start: (0, 10), end: (30, 10))", "}",
      "example {", '  import "./a.nui" as a', "  instance b = B()", "  instance sample = a::A()", "}"
    ].join("\n");
    const files = await makeTempWorkspace({
      "a.nui": a, "b.nui": b, "peer.nui": ['nui 1', 'import "./a.nui" as a', 'instance peer = a::A()'].join("\n")
    });
    for (const [name, elements] of [
      ["a.nui", ["fromA", "fromB"]], ["b.nui", ["fromA", "fromB"]], ["peer.nui", ["fromA"]]
    ] as const) {
      const result = await inspectNuiDocument(files.get(name)!);
      expect(result.compileStatus).toBe("valid");
      expect(result.diagnostics.compile).toEqual([]);
      expect(result.diagnostics.binding).toEqual([]);
      if (name === "a.nui") {
        const rows = result.diagnostics.lint.filter(row => row.code === "unused-typed-declaration");
        expect(rows.map(row => [row.severity, row.range?.segments[0]?.from.line, rangeText(a, row.range!)])).toEqual([
          ["warning", 2, "SpareValue"]
        ]);
      }
      expect(result.currentSemantics).toEqual({ available: true, sourceRevision: result.lifecycle.sourceRevision });
      expect(result.lifecycle.currentCompiledSourceRevision).toBe(result.lifecycle.sourceRevision);
      expect(result.summary.elements.filter(element => element.type === "line").map(element => element.name).sort()).toEqual(elements);
      expect(new Set(result.summary.elements.map(element => element.id)).size).toBe(result.summary.elements.length);
    }
    await writeFile(files.get("b.nui")!, b.replace("line fromB", "line changedB"));
    const updated = await inspectNuiDocument(files.get("a.nui")!);
    expect(updated.summary.elements.filter(element => element.type === "line").map(element => element.name).sort())
      .toEqual(["changedB", "fromA"]);
  });

  it("reports only exact unused root aliases when an example shadows a root import", async () => {
    const source = [
      "nui 1", 'import "./root.nui" as shared', "example {",
      '  import "./used.nui" as shared', '  import "./spare.nui" as previewOnly',
      "  instance Sample = shared::Used()", "}"
    ].join("\r\n");
    const files = await makeTempWorkspace({
      "main.nui": source,
      "root.nui": ['nui 1', 'import "./spare.nui" as savedOnly', "export module Root() {", "}"].join("\n"),
      "used.nui": ["nui 1", "export module Used() {",
        "  line Visible = segment(start: (0, 0), end: (12, 0))", "}"].join("\n"),
      "spare.nui": ["nui 1", "export module Spare() {", "}"].join("\n")
    });
    const result = await inspectNuiDocument(files.get("main.nui")!);
    expect(result.compileStatus).toBe("valid");
    expect(result.diagnostics.compile).toEqual([]);
    expect(result.summary.elements.filter(element => element.type === "line").map(element => element.name))
      .toEqual(["Visible"]);
    const rows = result.diagnostics.lint.filter(diagnostic => diagnostic.code === "unused-import");
    expect(rows.map(row => [
      row.severity, row.presentation, row.sourceRevision, row.range?.segments[0]?.from.line,
      rangeText(source, row.range!)
    ])).toEqual([
      ["warning", { key: "diagnostic.unused-import", parameters: { name: "shared" } },
        result.lifecycle.sourceRevision, 2, "shared"],
      ["warning", { key: "diagnostic.unused-import", parameters: { name: "previewOnly" } },
        result.lifecycle.sourceRevision, 5, "previewOnly"]
    ]);
  });

  it("reports an example-only missing dependency on the authored import and refuses geometry", async () => {
    const source = ["nui 1", "example {", '  import "./missing.nui" as missing',
      "  point local = coordinate(x: 3, y: 4)", "}"].join("\r\n");
    const file = await makeTempDocument(source);
    const result = await inspectNuiDocument(file);
    expect(result.compileStatus).toBe("fatal");
    expect(result.currentSemantics).toEqual({ available: false, sourceRevision: null });
    expect(result.summary.elements).toEqual([]);
    const diagnostic = result.diagnostics.compile.find(item => item.code === "import-missing");
    expect(diagnostic).toMatchObject({ severity: "error", sourceRevision: result.lifecycle.sourceRevision });
    expect(rangeText(source, diagnostic!.range!)).toBe('  import "./missing.nui" as missing');
  });
  it("reports the exact root ordinary import error when the root also has a legal example import", async () => {
    const source = ["nui 1", 'import "./missing.nui" as ordinary', "const SpareValue: number = 31",
      "example {", '  import "./ok.nui" as preview', "  point local = coordinate(x: 3, y: 4)", "}"].join("\r\n");
    const files = await makeTempWorkspace({ "main.nui": source, "ok.nui": "nui 1" });
    const result = await inspectNuiDocument(files.get("main.nui")!);
    expect(result.currentSemantics).toEqual({ available: false, sourceRevision: null });
    expect(result.summary.elements).toEqual([]);
    const rows = result.diagnostics.compile.filter(row => row.code === "import-missing");
    expect(rows.map(row => [row.severity, row.sourceRevision, rangeText(source, row.range!)])).toEqual([
      ["error", result.lifecycle.sourceRevision, 'import "./missing.nui" as ordinary']
    ]);
    expect(result.diagnostics.lint.filter(row => row.code === "unused-typed-declaration")).toEqual([]);
  });

  it("reports the exact example-only re-export failure but accepts a root import re-export", async () => {
    const source = ["nui 1", "example {", '  import "./lib.nui" as demo', "}", "export demo::Part"].join("\r\n");
    const files = await makeTempWorkspace({
      "main.nui": source, "lib.nui": ["nui 1", "export module Part() {", "}"].join("\n")
    });
    const main = files.get("main.nui")!;
    const result = await inspectNuiDocument(main);
    expect(result.compileStatus).toBe("fatal");
    expect(result.currentSemantics.available).toBe(false);
    expect(result.diagnostics.compile.map(row => [row.code, row.severity, row.sourceRevision,
      row.range?.sourceRevision, rangeText(source, row.range!)]))
      .toEqual([["invalid-reexport-target", "error", result.lifecycle.sourceRevision,
        result.lifecycle.sourceRevision, "demo::Part"]]);
    expect(result.diagnostics.dependencies).toBeUndefined();
    const valid = source.replace("export demo::Part", 'import "./lib.nui" as publicLib\r\nexport publicLib::Part');
    await writeFile(main, valid);
    const repaired = await inspectNuiDocument(main);
    expect(repaired.compileStatus).toBe("valid");
    expect(repaired.currentSemantics.available).toBe(true);
    expect(repaired.diagnostics.compile).toEqual([]);
    expect(repaired.diagnostics.dependencies).toBeUndefined();
  });

  it("keeps root namespace and saved public API diagnostics on their exact documents", async () => {
    const importLine = 'import "./lib.nui" as same';
    const root = ["nui 1", "example {", "  " + importLine, "  " + importLine, "}"].join("\r\n");
    const saved = ["nui 1", importLine, "export same::Missing"].join("\r\n");
    const importer = ["nui 1", "example {", '  import "./saved.nui" as dep', "}"].join("\r\n");
    const files = await makeTempWorkspace({ "root.nui": root, "saved.nui": saved, "main.nui": importer, "lib.nui": "nui 1" });

    const atRoot = await inspectNuiDocument(files.get("root.nui")!);
    expect(atRoot.compileStatus).toBe("fatal");
    const rootRows = atRoot.diagnostics.compile.filter(row => row.code === "source-namespace-collision");
    expect(rootRows.map(row => [row.severity, row.sourceRevision, row.range?.sourceRevision,
      row.range?.segments[0]?.from.line, rangeText(root, row.range!)])).toEqual([
      ["error", atRoot.lifecycle.sourceRevision, atRoot.lifecycle.sourceRevision, 4, "same"]
    ]);
    expect(atRoot.diagnostics.dependencies).toBeUndefined();

    const from = saved.replaceAll("\r\n", "\n").lastIndexOf("same::Missing");
    const atSaved = await inspectNuiDocument(files.get("main.nui")!);
    expect(atSaved.compileStatus).toBe("fatal");
    expect(atSaved.diagnostics.compile.map(row => row.code)).not.toContain("missing-reexport-target");
    expect(atSaved.diagnostics.dependencies).toEqual([expect.objectContaining({
      code: "missing-reexport-target", severity: "error",
      location: {
        source: { kind: "dependency-saved", documentId: expect.stringContaining("/saved.nui"),
          savedSourceFingerprint: "sha256:" + createHash("sha256").update(saved).digest("hex") },
        range: { from, to: from + "same::Missing".length }
      }
    })]);

    // An imported saved node with an otherwise valid import reaches the bound
    // namespace pass. Its exact diagnostic follows the new saved fingerprint.
    const bound = ["nui 1", importLine, "point P in Missing = coordinate(x: 1, y: 2)"].join("\r\n");
    await writeFile(files.get("saved.nui")!, bound);
    const boundResult = await inspectNuiDocument(files.get("main.nui")!);
    expect(boundResult.compileStatus).toBe("fatal");
    expect(boundResult.diagnostics.compile.map(row => row.code)).not.toContain("layer-membership-undefined");
    const boundFrom = bound.replaceAll("\r\n", "\n").indexOf("Missing");
    expect(boundResult.diagnostics.dependencies).toEqual([expect.objectContaining({
      code: "layer-membership-undefined", severity: "error",
      location: {
        source: { kind: "dependency-saved", documentId: expect.stringContaining("/saved.nui"),
          savedSourceFingerprint: "sha256:" + createHash("sha256").update(bound).digest("hex") },
        range: { from: boundFrom, to: boundFrom + "Missing".length }
      }
    })]);
  });

  it("keeps a saved Module recursion diagnostic on its saved document rather than the root", async () => {
    const saved = ["nui 1", "export module Loop() {", "  instance Again = Loop()", "}"].join("\n");
    const source = ["nui 1", "example {", '  import "./saved.nui" as saved',
      "  instance Preview = saved::Loop()", "}"].join("\n");
    const files = await makeTempWorkspace({ "main.nui": source, "saved.nui": saved });
    const result = await inspectNuiDocument(files.get("main.nui")!);
    expect(result.compileStatus).toBe("fatal");
    expect(result.summary.elements).toEqual([]);
    expect(result.diagnostics.compile.map(row => row.code)).not.toContain("module-unresolved-callee");
    const from = saved.indexOf("Again");
    const to = from + "Again".length;
    expect(result.diagnostics.dependencies).toEqual([expect.objectContaining({
      code: "module-recursion", severity: "error",
      location: {
        source: { kind: "dependency-saved", documentId: expect.stringContaining("/saved.nui"),
          savedSourceFingerprint: "sha256:" + createHash("sha256").update(saved).digest("hex") },
        range: { from, to }
      }
    })]);
  });
});
