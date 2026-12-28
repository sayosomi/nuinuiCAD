import { afterEach, describe, expect, it, vi } from "vitest";

const vscodeMocks = vi.hoisted(() => ({
  CompletionItemKind: {
    Keyword: 1,
    Function: 2,
    Property: 3,
    Variable: 4,
    Reference: 5,
    Module: 6,
    Value: 7,
    Operator: 8
  },
  multiDocumentHost: null as { completionSemanticSnapshotFor: ReturnType<typeof vi.fn> } | null
}));

vi.mock("vscode", () => {
  class Position {
    constructor(public readonly line: number, public readonly character: number) {}
  }
  class Range {
    constructor(public readonly start: Position, public readonly end: Position) {}
  }
  class SnippetString {
    constructor(public readonly value: string) {}
  }
  class MarkdownString {
    isTrusted?: boolean;
    supportHtml?: boolean;

    constructor(public readonly value: string) {}
  }
  class CompletionItem {
    detail?: string;
    documentation?: MarkdownString;
    filterText?: string;
    sortText?: string;
    preselect?: boolean;
    range?: Range;
    insertText?: string | SnippetString;

    constructor(public readonly label: string | { label: string; detail?: string }, public readonly kind: number) {}
  }
  class CompletionList {
    constructor(public readonly items: CompletionItem[], public readonly isIncomplete: boolean) {}
  }
  return {
    CompletionItemKind: vscodeMocks.CompletionItemKind,
    Position,
    Range,
    SnippetString,
    MarkdownString,
    CompletionItem,
    CompletionList,
    env: { language: "en" }
  };
// @ts-expect-error Vitest's runtime supports the virtual-module options used here.
}, { virtual: true });

vi.mock("./multiDocumentHost", () => ({
  activeVscodeMultiDocumentHost: () => vscodeMocks.multiDocumentHost
}));

import * as vscode from "vscode";
import { compileDslDocument } from "@nuinuicad/nui-language";
import { queryDslCompletion } from "@nuinuicad/nui-language";
import { createModuleRuntimeContext } from "@nuinuicad/nui-language";
import {
  analyzeMultiDocumentModuleSemantics,
  moduleDeclarationContributor
} from "@nuinuicad/nui-language/workspace";
import { buildMultiDocumentImportGraph } from "@nuinuicad/nui-language/workspace";
import {
  documentIdFromHost,
  savedSourceFingerprintFromHost
} from "@nuinuicad/nui-language/workspace";
import {
  createLanguageAnalysisSession,
  currentCompiledSemanticSnapshotFor
} from "./languageAnalysisSession";
import {
  createNuiCompletionProvider,
  normalizedOffsetAt,
  normalizedPositionAt,
  nuiCompletionTriggerCharacters,
  projectDslCompletionItems
} from "./completionProvider";

type TestDocument = {
  fileName: string;
  uri: { scheme: string; toString: () => string };
  getText: () => string;
};

const documentFor = (source: string, fileName = "/tmp/pattern.nui"): TestDocument => ({
  fileName,
  uri: { scheme: "file", toString: () => `file://${fileName}` },
  getText: () => source
});

const itemsFor = (source: string, line = source.split(/\r?\n/).length - 1, character?: number, stagedRootScalarReferenceRoles?: true) => {
  const document = documentFor(source);
  const normalized = source.replace(/\r\n/g, "\n");
  const session = createLanguageAnalysisSession(source, { stagedRootScalarReferenceRoles });
  const provider = createNuiCompletionProvider(() => session);
  const position = new vscode.Position(line, character ?? normalized.split("\n")[line]!.length);
  const result = provider.provideCompletionItems(document as vscode.TextDocument, position, undefined as never, undefined as never) as vscode.CompletionItem[] | vscode.CompletionList;
  return Array.isArray(result) ? result : result.items;
};

const completionName = (item: vscode.CompletionItem): string =>
  typeof item.label === "string" ? item.label : item.label.label;

describe("native Style completion (#1776)", () => {
  it("inserts at the CRLF empty slot before an existing selector entry", () => {
    const text = [
      "nui 1", "// 🧵", "module Shape() {", "  point Tip = coordinate(x: 0, y: 0)", "}",
      "namespace G {", "  style Ink {", "    width: 2px,", "  }", "  style Other {", "    width: 3px,", "  }",
      "  instance Use[", "    ", "    , Other] = Shape()", "}"
    ].join("\r\n");
    const items = itemsFor(text, 13, 4);
    expect(items.map(completionName)).toEqual(["Ink", "Other"]);
    const ink = items.find(item => completionName(item) === "Ink");
    expect(ink?.insertText).toBe("Ink");
    expect(ink?.range).toEqual(new vscode.Range(new vscode.Position(13, 4), new vscode.Position(13, 4)));
  });

  it.each([["\r\n  ] = Shape()\r\n}", "closed"], ["", "unfinished at EOF"]])(
    "projects a zero-width insertion into an empty selector slot (%s, %s)", (suffix) => {
      const prefix = [
        "nui 1", "// 🧵", "module Shape() {", "  point Tip = coordinate(x: 0, y: 0)", "}",
        "namespace G {", "  style Ink {", "    width: 2px,", "  }", "  instance Use[", "    "
      ].join("\r\n");
      const items = itemsFor(prefix + suffix, 10, 4);
      expect(items.map(completionName)).toEqual(["Ink"]);
      expect(items[0]?.insertText).toBe("Ink");
      expect(items[0]?.range).toEqual(new vscode.Range(new vscode.Position(10, 4), new vscode.Position(10, 4)));
    }
  );

  it("completes a named instance selector with the closest visible Style only", () => {
    const source = [
      "nui 1", "// 🧵", "style Ink {", "  width: 1px,", "}",
      "module Shape() {", "  point Origin = coordinate(x: 1, y: 0)", "}",
      "namespace Front {", "  style Ink {", "    width: 2px,", "  }",
      "  instance Use[Ink] = Shape()", "}"
    ].join("\r\n");
    const draft = source.replace("Use[Ink]", "Use[In]");
    const start = "  instance Use[".length;
    const items = itemsFor(draft, 12, start + 2);
    expect(items.map(completionName)).toEqual(["Ink"]);
    expect(items[0]?.range).toEqual(new vscode.Range(new vscode.Position(12, start), new vscode.Position(12, start + 2)));
  });
});

describe("native Layer completion (#1581)", () => {
  it.each([
    "line L in | = segment(start: (0, 0), end: (10, 0))",
    "extract E in |(source: L, parts: [p: start..end])",
    "extract E(source: L, parts: [p in |: start..end])",
    "print P(layers: [|], layout: Layout, paper: a4, overlap: 10)",
    "svg S(\n layers: [outline,\n |\n ]\n)"
  ])("projects an unmarked layer and exact UTF-16/CRLF ranges: %s", marked => {
    const source = ("nui 1\n// 😀\nlayer outline\nlayer seam\nlayer guide\n" + marked).replaceAll("\n", "\r\n");
    const normalized = source.replaceAll("\r\n", "\n");
    const cursor = normalized.indexOf("|");
    const position = normalizedPositionAt(normalized, cursor);
    const items = itemsFor(source.replace("|", ""), position.line, position.character);
    expect(nuiCompletionTriggerCharacters).toContain("@");
    expect(items.map(completionName)).toEqual(["default", "outline", "seam", "guide"]);
    const seam = items.find(i => completionName(i) === "seam")!;
    expect(seam.insertText).toBe("seam");
    expect(seam.kind).toBe(vscode.CompletionItemKind.Reference);
    expect(seam.range).toEqual(new vscode.Range(position, position));
    expect(normalized.slice(0, cursor) + seam.insertText + normalized.slice(cursor + 1))
      .toBe(normalized.replace("|", "seam"));
  });

  it("filters inaccessible names and replaces a Japanese partial name", () => {
    const source = 'nui 1\nlayer outside\nmodule M() {\nlayer 縫い線\nline L in 縫い線 = segment(start: (0, 0), end: (10, 0))\n}';
    const cursor = source.lastIndexOf('縫い') + '縫い'.length;
    const position = normalizedPositionAt(source, cursor);
    const items = itemsFor(source, position.line, position.character);
    expect(items.map(completionName)).toEqual(["縫い線"]);
    expect(items[0]?.insertText).toBe('縫い線');
    expect(items[0]?.filterText).toBe('縫い');
    const range = items[0]!.range as vscode.Range;
    expect(source.slice(normalizedOffsetAt(source, range.start), normalizedOffsetAt(source, range.end))).toBe('縫い線');
  });

  it("reads source changes and Undo/Redo from the current native document", () => {
    const initial = "nui 1\nlayer seam\nline L in ";
    let source = initial;
    const doc = { ...documentFor(initial), getText: () => source };
    const session = createLanguageAnalysisSession(initial);
    const provider = createNuiCompletionProvider(() => session);
    for (const next of [initial, initial.replace("seam", "guide"), initial, initial.replace("seam", "guide")]) {
      source = next;
      const list = provider.provideCompletionItems(doc as vscode.TextDocument, new vscode.Position(2, "line L in ".length), undefined as never, undefined as never) as vscode.CompletionList;
      expect(list.isIncomplete).toBe(true);
      expect(list.items.map(completionName)).toEqual(["default", next.includes("seam") ? "seam" : "guide"]);
    }
  });

  it("rejects an async publication after the native buffer changes", async () => {
    const initial = "nui 1\nlayer seam\nline L in ";
    let source = initial;
    const doc = { ...documentFor(initial), getText: () => source };
    const session = createLanguageAnalysisSession(initial);
    let resolve!: (snapshot: null) => void;
    vscodeMocks.multiDocumentHost = { completionSemanticSnapshotFor: vi.fn(() => new Promise(r => { resolve = r; })) };
    try {
      const pending = createNuiCompletionProvider(() => session).provideCompletionItems(doc as vscode.TextDocument, new vscode.Position(2, "line L in ".length), undefined as never, undefined as never);
      source = initial.replace("seam", "guide");
      resolve(null);
      expect(await pending).toEqual([]);
    } finally {
      vscodeMocks.multiDocumentHost = null;
    }
  });

  it("rejects async results from an older document version after text is restored", async () => {
    const source = "nui 1\nlayer seam\nline L in ";
    let version = 1;
    const doc = { ...documentFor(source), get version() { return version; } };
    const session = createLanguageAnalysisSession(source);
    let resolve!: (snapshot: null) => void;
    vscodeMocks.multiDocumentHost = { completionSemanticSnapshotFor: vi.fn(() => new Promise(r => { resolve = r; })) };
    try {
      const pending = createNuiCompletionProvider(() => session).provideCompletionItems(doc as vscode.TextDocument, new vscode.Position(2, "line L in ".length), undefined as never, undefined as never);
      version = 3;
      resolve(null);
      expect(await pending).toEqual([]);
    } finally {
      vscodeMocks.multiDocumentHost = null;
    }
  });
});

const optionalModuleSource = [
  "nui 1",
  "module M(",
  "  value: number?,",
  ") {",
  "  const probe: number = value ?? 0",
  "}",
  "instance Use = M()"
].join("\n");

const transientOptionalModuleSource = optionalModuleSource.replace(
  "instance Use = M()",
  "instance Use = M(\n  v\n)"
);

const importedModuleSnapshotFor = async (source: string, librarySource: string, stagedRootScalarReferenceRoles?: true) => {
  const library = {
    kind: "dependency-saved" as const,
    documentId: documentIdFromHost("provider-library"),
    savedSourceFingerprint: savedSourceFingerprintFromHost("sha256:provider-library"),
    normalizedSource: librarySource
  };
  const root = {
    kind: "root-current" as const,
    documentId: documentIdFromHost("provider-root"),
    normalizedSource: source,
    sourceRevision: 1
  };
  const graph = await buildMultiDocumentImportGraph({
    root,
    stagedAuthoredEndpoint: stagedRootScalarReferenceRoles,
    loader: {
      loadSavedDependency: async () => ({ status: "loaded" as const, snapshot: library })
    },
    declarationContributors: [moduleDeclarationContributor]
  });
  const analysis = analyzeMultiDocumentModuleSemantics(graph, { stagedRootScalarReferenceRoles });
  const context = createModuleRuntimeContext(graph, analysis);
  const rootNode = graph.nodes.get(root.documentId)!;
  const compiled = compileDslDocument(source, {
    preparsed: rootNode.artifact.parsed,
    sourceRevision: root.sourceRevision,
    assignedStatementIds: rootNode.artifact.statementIdByStatementIndex,
    moduleRuntimeContext: context,
    stagedRootScalarReferenceRoles
  });
  return { sourceDocumentUri:"file:///tmp/pattern.nui",sourceRevision: 1, sourceText: source, compiled };
};

const incompleteImportedModuleSnapshotFor = async (source: string, librarySource: string) => {
  const library = {
    kind: "dependency-saved" as const,
    documentId: documentIdFromHost("provider-incomplete-library"),
    savedSourceFingerprint: savedSourceFingerprintFromHost("sha256:provider-incomplete-library"),
    normalizedSource: librarySource
  };
  const root = {
    kind: "root-current" as const,
    documentId: documentIdFromHost("provider-incomplete-root"),
    normalizedSource: source,
    sourceRevision: 1
  };
  const graph = await buildMultiDocumentImportGraph({
    root,
    loader: {
      loadSavedDependency: async () => ({ status: "loaded" as const, snapshot: library })
    },
    declarationContributors: [moduleDeclarationContributor]
  });
  const completionGraph = {
    ...graph,
    nodes: new Map(
      [...graph.nodes].map(([documentId, node]) => [
        documentId,
        documentId === root.documentId ? { ...node, valid: true } : node
      ])
    ),
    valid: true
  };
  const analysis = analyzeMultiDocumentModuleSemantics(completionGraph);
  const rootAnalysis = analysis.analysesByDocument.get(root.documentId);
  if (!rootAnalysis) {
    throw new Error("Expected an incomplete imported Module root analysis");
  }
  const completionAnalysis = { ...analysis, valid: true, diagnostics: [] };
  const context = createModuleRuntimeContext(completionGraph, completionAnalysis);
  const rootNode = graph.nodes.get(root.documentId)!;
  const compiled = compileDslDocument(source, {
    preparsed: rootNode.artifact.parsed,
    sourceRevision: root.sourceRevision,
    assignedStatementIds: rootNode.artifact.statementIdByStatementIndex,
    moduleRuntimeContext: context
  });

  return {
    sourceDocumentUri:"file:///tmp/pattern.nui",
    sourceRevision: root.sourceRevision,
    sourceText: source,
    compiled: {
      ...compiled,
      moduleSemanticAnalysis: rootAnalysis,
      moduleRuntimeContext: context
    }
  };
};

afterEach(() => {
  vscodeMocks.multiDocumentHost = null;
});

describe("VS Code native nui completion provider", () => {
  it("completes place mirror values with exact multiline replacement ranges", () => {
    const source = [
      "nui 1",
      "layout L {",
      "  place G(",
      "    mirror: bo",
      "  )",
      "}"
    ].join("\n");
    const lineIndex = 3;
    const cursor = source.split("\n")[lineIndex]!.length;
    const items = itemsFor(source, lineIndex, cursor);
    expect(items.map(({ label }) => label)).toEqual(["false", "true", "both"]);
    for (const item of items) {
      const range = item.range as vscode.Range;
      expect(source.slice(normalizedOffsetAt(source, range.start), normalizedOffsetAt(source, range.end))).toBe("bo");
    }
    const both = items.find(({ label }) => label === "both")!;
    expect(both.insertText).toBe("both");
    const bothRange = both.range as vscode.Range;
    const from = normalizedOffsetAt(source, bothRange.start);
    const to = normalizedOffsetAt(source, bothRange.end);
    expect(source.slice(0, from) + both.insertText + source.slice(to)).toContain("mirror: both");

    const emptySource = "nui 1\nlayout L {\n  place G(mirror: )\n}";
    const emptyLine = 2;
    const emptyItems = itemsFor(emptySource, emptyLine, emptySource.split("\n")[emptyLine]!.indexOf(" )") + 1);
    expect(emptyItems.map(({ label }) => label)).toEqual(["false", "true", "both"]);

    for (const [otherSource, marker] of [
      ['nui 1\nconst enabled: boolean = true', "true"],
      ['nui 1\ntext T = label(text: "mirror: bo", anchor: (0, 0))', "bo"],
      ['nui 1\n// place G(mirror: bo)', "bo"]
    ] as const) {
      const otherPosition = otherSource.lastIndexOf(marker) + marker.length;
      const position = normalizedPositionAt(otherSource, otherPosition);
      const otherItems = itemsFor(otherSource, position.line, position.character);
      expect(otherItems.some(({ label }) => label === "both")).toBe(false);
    }
  });

  it("offers and inserts lineAngle endpoints in either argument after a geometry #", () => {
    const validSource = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 10, y: 0)",
      "line Horizontal = segment(start: A, end: B)",
      "const value: number = lineAngle(Horizontal#start, Horizontal#end)"
    ].join("\n");
    for (const reference of ["Horizontal#start", "Horizontal#end"]) {
      const source = validSource.replace(reference, "Horizontal#");
      const session = createLanguageAnalysisSession(validSource, { stagedRootScalarReferenceRoles: true });
      session.replaceSource(source);
      const provider = createNuiCompletionProvider(() => session);
      const document = documentFor(source);
      const line = source.split("\n")[4]!;
      const position = line.indexOf("Horizontal#" + (reference.endsWith("#start") ? "," : ")")) + "Horizontal#".length;
      const absolutePosition = source.indexOf(line) + position;
      const items = provider.provideCompletionItems(
        document as vscode.TextDocument,
        new vscode.Position(4, position),
        undefined as never,
        undefined as never
      ) as vscode.CompletionItem[];
      const start = items.find((item) => item.label === "start");

      expect(items.map((item) => item.label)).toEqual(expect.arrayContaining(["start", "end"]));
      expect(start?.range).toMatchObject({
        start: { line: 4, character: position },
        end: { line: 4, character: position }
      });
      expect(start?.insertText).toBe("start");
      const applied = source.slice(0, absolutePosition) + start?.insertText + source.slice(absolutePosition);
      expect(applied).toBe(validSource.replace(reference, "Horizontal#start"));
    }
  });

  it("uses the current authored expression across CRLF continuations for the exact endpoint replacement", () => {
    const raw = [
      "nui 1", "line L = segment(start: (0, 0), end: (10, 5))",
      "const theta: number =", "  lineAngle(L#start, L#end)", "  - lineAngle(L#start, L#end)"
    ].join("\r\n");
    const normalized = raw.replaceAll("\r\n", "\n");
    const line = normalized.split("\n")[4]!;
    const index = line.indexOf("#start") + 1;
    const items = itemsFor(raw, 4, index, true);
    const end = items.find(item => item.label === "end");
    expect(end).toMatchObject({ insertText: "end", range: {
      start: { line: 4, character: index }, end: { line: 4, character: index + "start".length }
    } });
    const range = end!.range as vscode.Range;
    const after = normalized.slice(0, normalizedOffsetAt(normalized, range.start)) + end!.insertText +
      normalized.slice(normalizedOffsetAt(normalized, range.end));
    expect(after.split("\n")[3]).toBe("  lineAngle(L#start, L#end)");
    expect(after.split("\n")[4]).toBe("  - lineAngle(L#end, L#end)");
    const recompiled = createLanguageAnalysisSession(after, { stagedRootScalarReferenceRoles: true });
    expect(recompiled.diagnostics().filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
  });

  it("inserts a partial endpoint after a selected reverse stage in either lineAngle argument", () => {
    const validSource = [
      "nui 1",
      "line Horizontal = segment(start: (0, 0), end: (10, 0))",
      "reverse Horizontal()",
      "const Horizontal_reversed: line = Horizontal",
      "const value: number = lineAngle(Horizontal_reversed#start, Horizontal_reversed#end)"
    ].join("\n");
    for (const completedReference of ["Horizontal_reversed#start", "Horizontal_reversed#end"]) {
      const source = validSource.replace(completedReference, "Horizontal_reversed#st");
      const session = createLanguageAnalysisSession(validSource, { stagedRootScalarReferenceRoles: true });
      session.replaceSource(source);
      const provider = createNuiCompletionProvider(() => session);
      const document = documentFor(source);
      const lineIndex = source.split("\n").findIndex(line => line.startsWith("const value:"));
      const line = source.split("\n")[lineIndex]!;
      const memberStart = line.indexOf(completedReference.endsWith("#start") ? "Horizontal_reversed#st," : "Horizontal_reversed#st)") + "Horizontal_reversed#".length;
      const position = memberStart + 2;
      const items = provider.provideCompletionItems(
        document as vscode.TextDocument,
        new vscode.Position(lineIndex, position),
        undefined as never,
        undefined as never
      ) as vscode.CompletionItem[];
      const start = items.find((item) => item.label === "start");

      expect(items.map((item) => item.label)).toEqual(expect.arrayContaining(["start", "end"]));
      expect(start?.range).toMatchObject({
        start: { line: lineIndex, character: memberStart },
        end: { line: lineIndex, character: position }
      });
      expect(start?.insertText).toBe("start");
      const absoluteMemberStart = source.indexOf(line) + memberStart;
      const absolutePosition = source.indexOf(line) + position;
      const applied = source.slice(0, absoluteMemberStart) + start?.insertText + source.slice(absolutePosition);
      expect(applied).toBe(validSource.replace(completedReference, "Horizontal_reversed#start"));
    }
  });

  it("keeps endpoint completion after a reverse-stage # and rejects an invalid stage prefix", () => {
    const validSource = [
      "nui 1",
      "line Horizontal = segment(start: (0, 0), end: (10, 0))",
      "reverse Horizontal()",
      "const Horizontal_reversed: line = Horizontal",
      "const value: number = lineAngle(Horizontal_reversed#start, Horizontal_reversed#end)"
    ].join("\n");
    const source = validSource.replace("Horizontal_reversed#start", "Horizontal_reversed#");
    const session = createLanguageAnalysisSession(validSource, { stagedRootScalarReferenceRoles: true });
    session.replaceSource(source);
    const provider = createNuiCompletionProvider(() => session);
    const document = documentFor(source);
    const lineIndex = source.split("\n").findIndex(line => line.startsWith("const value:"));
      const line = source.split("\n")[lineIndex]!;
    const position = line.indexOf("Horizontal_reversed#") + "Horizontal_reversed#".length;
    const items = provider.provideCompletionItems(
      document as vscode.TextDocument,
      new vscode.Position(lineIndex, position),
      undefined as never,
      undefined as never
    ) as vscode.CompletionItem[];
    const start = items.find((item) => item.label === "start");

    expect(items.map((item) => item.label)).toEqual(expect.arrayContaining(["start", "end"]));
    expect(start?.range).toMatchObject({
      start: { line: lineIndex, character: position },
      end: { line: lineIndex, character: position }
    });
    const applied = source.slice(0, source.indexOf(line) + position) + start?.insertText + source.slice(source.indexOf(line) + position);
    expect(applied).toBe(validSource);

    const invalidSource = validSource.replace("Horizontal_reversed#start", "Horizontal#missing#st");
    const invalidSession = createLanguageAnalysisSession(validSource, { stagedRootScalarReferenceRoles: true });
    invalidSession.replaceSource(invalidSource);
    const invalidProvider = createNuiCompletionProvider(() => invalidSession);
    const invalidLine = invalidSource.split("\n")[lineIndex]!;
    const invalidPosition = invalidLine.indexOf("Horizontal#missing#st") + "Horizontal#missing#st".length;
    const invalidItems = invalidProvider.provideCompletionItems(
      documentFor(invalidSource) as vscode.TextDocument,
      new vscode.Position(lineIndex, invalidPosition),
      undefined as never,
      undefined as never
    ) as vscode.CompletionItem[];

    expect(invalidItems.filter(item => item.label === "start" || item.label === "end")).toEqual([]);
  });

  it("does not offer endpoints for unresolved or point references", () => {
    const validSource = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 10, y: 0)",
      "line Horizontal = segment(start: A, end: B)",
      "const value: number = lineAngle(Horizontal#start, Horizontal#end)"
    ].join("\n");
    for (const target of ["Missing", "A"]) {
      const source = validSource.replace("Horizontal#start", `${target}#`);
      const session = createLanguageAnalysisSession(validSource, { stagedRootScalarReferenceRoles: true });
      session.replaceSource(source);
      const provider = createNuiCompletionProvider(() => session);
      const line = source.split("\n")[4]!;
      const position = line.indexOf(`${target}#`) + `${target}#`.length;
      const items = provider.provideCompletionItems(
        documentFor(source) as vscode.TextDocument,
        new vscode.Position(4, position),
        undefined as never,
        undefined as never
      ) as vscode.CompletionItem[];

      expect(items.map((item) => item.label)).not.toEqual(expect.arrayContaining(["start", "end"]));
    }
  });

  it("preserves Module path parameter endpoint completion", () => {
    const validSource = [
      "nui 1",
      "module Consumer(target: path) {",
      "  const value: number = lineAngle(target#start, target#end)",
      "}"
    ].join("\n");
    const source = validSource.replace("target#start", "target#");
    const session = createLanguageAnalysisSession(validSource, { stagedRootScalarReferenceRoles: true });
    session.replaceSource(source);
    const provider = createNuiCompletionProvider(() => session);
    const line = source.split("\n")[2]!;
    const position = line.indexOf("target#") + "target#".length;
    const items = provider.provideCompletionItems(
      documentFor(source) as vscode.TextDocument,
      new vscode.Position(2, position),
      undefined as never,
      undefined as never
    ) as vscode.CompletionItem[];

    expect(items.map((item) => item.label)).toEqual(expect.arrayContaining(["start", "end"]));
  });

  it("preserves indexed Module collection identity in endpoint completion", () => {
    const validSource = [
      "nui 1",
      "line Axis = segment(start: (30, 30), end: (40, 30))",
      "line Diagonal = segment(start: (0, 0), end: (10, 10))",
      "const Paths: path[] = [Axis, Diagonal]",
      "const selected: number = 1",
      "module Forward(paths: path[]) {",
      "  const out: path[] = paths",
      "  export { out: out }",
      "}",
      "instance Use = Forward(paths: Paths)",
      "const result: number = lineAngle(Use.out[1]#start, Axis#end)"
    ].join("\n");
    const session = createLanguageAnalysisSession(validSource, { stagedRootScalarReferenceRoles: true });
    const provider = createNuiCompletionProvider(() => session);
    const terminal = "Use.out[1]#start";
    const candidatesFor = (receiver: string) => {
      const source = validSource.replace(terminal, receiver);
      session.replaceSource(source);
      const line = source.split("\n")[10]!;
      const position = line.indexOf(receiver) + receiver.length;
      expect(line.indexOf(receiver)).toBeGreaterThan(0);
      const raw = provider.provideCompletionItems(
        documentFor(source) as vscode.TextDocument, new vscode.Position(10, position), undefined as never, undefined as never
      ) as vscode.CompletionItem[] | vscode.CompletionList;
      return { source, position, items: Array.isArray(raw) ? raw : raw.items };
    };
    for (const receiver of ["Use.out[1]#", "Use.out[selected]#"]) {
      const { source, position, items } = candidatesFor(receiver);
      expect(items.map(item => item.label)).toEqual(expect.arrayContaining(["start", "end"]));
      const start = items.find(item => item.label === "start");
      expect(start).toMatchObject({
        insertText: "start",
        range: { start: { line: 10, character: position }, end: { line: 10, character: position } }
      });
      const offset = normalizedOffsetAt(source, new vscode.Position(10, position));
      const completed = source.slice(0, offset) + start!.insertText + source.slice(offset);
      expect(completed).toBe(validSource.replace(terminal, receiver + "start"));
      session.replaceSource(completed);
      expect(session.diagnostics().filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
    }
    for (const receiver of ["Use::out[1]#", "Use.out#", "Use.out[-1]#", "Use.missing[1]#"]) {
      const { items } = candidatesFor(receiver);
      expect(items.filter(item => item.label === "start" || item.label === "end")).toEqual([]);
    }
  });

  it("completes endpoints on a qualified Module geometry export", () => {
    const source = [
      "nui 1",
      "module Maker() {",
      "  line Output = segment(start: (0, 0), end: (10, 0))",
      "  export { Output: Output }",
      "}",
      "instance use = Maker()",
      "const value: number = lineAngle(use.Output#start, use.Output#end)"
    ].join("\n");
    const session = createLanguageAnalysisSession(source, { stagedRootScalarReferenceRoles: true });
    const provider = createNuiCompletionProvider(() => session);
    const line = source.split("\n")[6]!;
    const position = line.indexOf("use.Output#") + "use.Output#".length;
    const items = provider.provideCompletionItems(
      documentFor(source) as vscode.TextDocument,
      new vscode.Position(6, position),
      undefined as never,
      undefined as never
    ) as vscode.CompletionItem[];

    expect(items.map((item) => item.label)).toEqual(expect.arrayContaining(["start", "end"]));
  });

  it("routes exact imported Module candidates through the native provider", async () => {
    const source = [
      "nui 1",
      "import \"./library.nui\" as lib",
      "instance use = lib::Panel()"
    ].join("\n");
    const snapshot = await importedModuleSnapshotFor(source, [
      "nui 1",
      "export module Panel() {",
      "}"
    ].join("\n"));
    const host = {
      completionSemanticSnapshotFor: vi.fn(async () => snapshot)
    };
    vscodeMocks.multiDocumentHost = host;
    const session = createLanguageAnalysisSession(source);
    const provider = createNuiCompletionProvider(() => session);
    const document = documentFor(source);
    const items = await provider.provideCompletionItems(
      document as vscode.TextDocument,
      new vscode.Position(2, source.split("\n")[2]!.indexOf("lib::Pa") + "lib::Pa".length),
      undefined as never,
      undefined as never
    ) as vscode.CompletionItem[];

    expect(host.completionSemanticSnapshotFor).toHaveBeenCalledWith(document);
    expect(items.map((item) => item.label)).toContain("Panel");
    expect(items.find((item) => item.label === "Panel")?.kind).toBe(vscodeMocks.CompletionItemKind.Module);
  });

  it("routes an actually incomplete imported Module callee through the tolerant host snapshot", async () => {
    const source = [
      "nui 1",
      "import \"./library.nui\" as lib",
      "instance use = lib::Pa"
    ].join("\n");
    const snapshot = await incompleteImportedModuleSnapshotFor(source, [
      "nui 1",
      "export module Panel() {",
      "}"
    ].join("\n"));
    const host = {
      completionSemanticSnapshotFor: vi.fn(async () => snapshot)
    };
    vscodeMocks.multiDocumentHost = host;
    const session = createLanguageAnalysisSession(source);
    const provider = createNuiCompletionProvider(() => session);
    const document = documentFor(source);
    const line = source.split("\n")[2]!;
    const items = await provider.provideCompletionItems(
      document as vscode.TextDocument,
      new vscode.Position(2, line.length),
      undefined as never,
      undefined as never
    ) as vscode.CompletionItem[];
    const panel = items.find((item) => item.label === "Panel");

    expect(snapshot.sourceText).toBe(source);
    expect(snapshot.sourceRevision).toBe(1);
    expect(host.completionSemanticSnapshotFor).toHaveBeenCalledWith(document);
    expect(panel?.kind).toBe(vscodeMocks.CompletionItemKind.Module);
    expect(panel?.range).toMatchObject({
      start: { line: 2, character: line.indexOf("lib::") + "lib::".length },
      end: { line: 2, character: line.length }
    });
  });

  it("uses the graph-root semantic snapshot for static Module path properties", async () => {
    const source = [
      "nui 1",
      "module Consumer(target: path) {",
      "  const probe: number = target#startAngleDeg",
      "}"
    ].join("\n");
    const snapshot = await importedModuleSnapshotFor(source, "nui 1", true);
    const host = {
      completionSemanticSnapshotFor: vi.fn(async () => snapshot)
    };
    vscodeMocks.multiDocumentHost = host;
    const session = createLanguageAnalysisSession(source, { stagedRootScalarReferenceRoles: true });
    const provider = createNuiCompletionProvider(() => session);
    const document = documentFor(source);
    const line = source.split("\n")[2]!;
    const prefix = "target#sta";
    const items = await provider.provideCompletionItems(
      document as vscode.TextDocument,
      new vscode.Position(2, line.indexOf(prefix) + prefix.length),
      undefined as never,
      undefined as never
    ) as vscode.CompletionItem[];
    const labels = items.map((item) => item.label);

    expect(host.completionSemanticSnapshotFor).toHaveBeenCalledWith(document);
    expect(labels).toEqual(expect.arrayContaining([
      "length",
      "startAngleDeg",
      "endAngleDeg",
      "start#x",
      "start#y",
      "end#x",
      "end#y"
    ]));
    for (const unrelated of ["radius", "startRadiusAngleDeg", "startHandleAngleDeg", "endHandleAngleDeg",
      "startHandleLength", "endHandleLength"]) {
      expect(labels).not.toContain(unrelated);
    }
  });

  it("#2365 offers common endpoints and handle lengths, never old Bézier angle aliases", async () => {
    const expression = "const angle: number = C#";
    const source = ["nui 1",
      "curve C = bezier(start: (0,0), end: (10,0), startAngle: 0, startLength: 3, endAngle: 0, endLength: 3)",
      expression
    ].join("\n");
    const session = createLanguageAnalysisSession(source, { stagedRootScalarReferenceRoles: true });
    const provider = createNuiCompletionProvider(() => session);
    const items = await provider.provideCompletionItems(
      documentFor(source) as vscode.TextDocument, new vscode.Position(2, expression.length),
      undefined as never, undefined as never
    ) as vscode.CompletionItem[];
    const labels = items.map(item => item.label);
    for (const publicKey of ["startAngleDeg", "endAngleDeg", "startHandleLength", "endHandleLength"]) {
      expect(labels).toContain(publicKey);
    }
    expect(labels).not.toContain("startHandleAngleDeg");
    expect(labels).not.toContain("endHandleAngleDeg");
  });

  it("keeps the established local completion path when the host snapshot is unavailable", async () => {
    const source = "nui 1\nconst value: number = ab";
    const host = {
      completionSemanticSnapshotFor: vi.fn(async () => null)
    };
    vscodeMocks.multiDocumentHost = host;
    const session = createLanguageAnalysisSession(source);
    const provider = createNuiCompletionProvider(() => session);
    const items = await provider.provideCompletionItems(
      documentFor(source) as vscode.TextDocument,
      new vscode.Position(1, source.split("\n")[1]!.length),
      undefined as never,
      undefined as never
    ) as vscode.CompletionItem[];

    expect(host.completionSemanticSnapshotFor).toHaveBeenCalledOnce();
    expect(items.map((item) => item.label)).toContain("abs");
  });

  it("projects style authoring candidates through the native provider", () => {
    const source = [
      "nui 1",
      'style GuideLine {',
      "  ",
      "}",
      "point A = coordinate(x: 0, y: 0)",
      "line L [Gui] = segment(start: A, end: A)"
    ].join("\n");
    const items = itemsFor(source, 5, "line L [Gui".length);
    const guide = items.find((item) => completionName(item) === "GuideLine");
    expect(guide?.insertText).toBe('GuideLine');
    expect(guide?.range).toMatchObject({
      start: { line: 5, character: "line L [".length },
      end: { line: 5, character: "line L [Gui".length }
    });
  });

  it("projects query candidates, kinds, details, and absolute replacement ranges", () => {
    const source = "nui 1\nconst value: number = ab";
    const items = itemsFor(source);
    const abs = items.find((item) => item.label === "abs")!;

    expect(abs.kind).toBe(vscodeMocks.CompletionItemKind.Function);
    expect(abs.detail).toContain("abs");
    expect(abs.range).toMatchObject({
      start: { line: 1, character: "nui 1\nconst value: number = ".length - "nui 1\n".length },
      end: { line: 1, character: "const value: number = ab".length }
    });
    expect(abs.filterText).toBeUndefined();
    expect(abs.sortText).toBeUndefined();
    expect(abs.preselect).toBeUndefined();
  });

  it("projects a query-selected choice geometry property through the native provider", () => {
    const source = [
      "nui 1",
      "arc A = arc(center: (0, 0), radius: 10, start: 0, end: 90, direction: @clockwise)",
      "const direction: choice(counterclockwise, clockwise) = A#"
    ].join("\n");
    const line = source.split("\n")[2]!;
    const items = itemsFor(source, undefined, undefined, true);
    const direction = items.find((item) => item.label === "direction")!;

    expect(direction.kind).toBe(vscodeMocks.CompletionItemKind.Property);
    expect(direction.insertText).toBe("direction");
    expect(direction.range).toMatchObject({
      start: { line: 2, character: line.length },
      end: { line: 2, character: line.length }
    });
  });

  it("inserts named arguments with a trailing colon and space", () => {
    const source = "nui 1\nconst value: number = spreadAngle(";
    const items = itemsFor(source);

    expect(items.filter((item) => item.label === "length" || item.label === "spread").map((item) => item.insertText)).toEqual([
      "length: ",
      "spread: "
    ]);
  });

  it("maps bare RHS reference completion to the physical continuation (#1535)", () => {
    const source = "nui 1\nconst amount: number = 8\nconst result: number =\n  am";
    const items = itemsFor(source, 3, 4);
    const amount = items.find(item => item.label === "amount")!;
    expect(amount).toBeDefined();
    expect(amount.range).toMatchObject({ start: { line: 3, character: 2 }, end: { line: 3, character: 4 } });
  });

  it("maps multiline argument ranges to the physical line", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point P = offset(",
      "  from: A",
      "  d",
      ")"
    ].join("\n");
    const items = itemsFor(source, 4, 3);

    expect(items[0]?.range).toMatchObject({
      start: { line: 4, character: 2 },
      end: { line: 4, character: 3 }
    });
    expect(items.map((item) => item.label)).toEqual(expect.arrayContaining(["dx", "dy"]));
  });

  it("offers tolerant call arguments across a blank line with physical insertion ranges", () => {
    const constructionSource = "nui 1\npoint P = coordinate(\n  \n)";
    const constructionItems = itemsFor(constructionSource, 2, 2);
    expect(constructionItems.map((item) => item.label)).toEqual(expect.arrayContaining(["x", "y"]));

    const builtinSource = "nui 1\nconst a: number = spreadAngle(\n  \n)";
    const builtinItems = itemsFor(builtinSource, 2, 2);
    expect(builtinItems.map((item) => item.label)).toEqual(["length", "spread"]);

    const liveSource = optionalModuleSource.replace("instance Use = M()", "instance Use = M(\n  \n)");
    const session = createLanguageAnalysisSession(optionalModuleSource);
    const provider = createNuiCompletionProvider(() => session);
    session.replaceSource(liveSource);
    const argumentLine = liveSource.split("\n").findIndex((line) => line === "  ");
    const moduleItems = provider.provideCompletionItems(
      documentFor(liveSource) as vscode.TextDocument,
      new vscode.Position(argumentLine, 2),
      undefined as never,
      undefined as never
    ) as vscode.CompletionItem[];
    const value = moduleItems.find((item) => item.label === "value")!;
    expect(moduleItems.map((item) => item.label)).toContain("value");
    expect(value.insertText).toBe("value: ");
    expect(value.range).toMatchObject({
      start: { line: argumentLine, character: 2 },
      end: { line: argumentLine, character: 2 }
    });
  });

  it("offers current-source Module labels when the incomplete call is opened cold", () => {
    const source = [
      "nui 1",
      "",
      "module M(",
      "value: number,",
      "optional: number?,",
      ") {",
      "}",
      "",
      "instance Use = M(",
      "",
      ")"
    ].join("\n");
    const statementLine = source.split("\n").findIndex((line) => line === "instance Use = M(");
    const sameLineItems = itemsFor(source, statementLine, "instance Use = M(".length);
    const sameLineValue = sameLineItems.find((item) => item.label === "value")!;

    expect(sameLineItems.map((item) => item.label)).toEqual(expect.arrayContaining(["value", "optional"]));
    expect(sameLineValue.insertText).toBe("value: ");
    expect(sameLineValue.range).toMatchObject({
      start: { line: statementLine, character: "instance Use = M(".length },
      end: { line: statementLine, character: "instance Use = M(".length }
    });

    const callLine = statementLine + 1;
    const items = itemsFor(source, callLine, 0);
    const value = items.find((item) => item.label === "value")!;

    expect(items.map((item) => item.label)).toEqual(expect.arrayContaining(["value", "optional"]));
    expect(value.insertText).toBe("value: ");
    expect(value.range).toMatchObject({
      start: { line: callLine, character: 0 },
      end: { line: callLine, character: 0 }
    });

    const unresolvedSource = source.replace("instance Use = M(\n", "instance Use = Other(\n");
    const unresolvedStatementLine = unresolvedSource.split("\n").findIndex((line) => line === "instance Use = Other(");
    const unresolvedSameLineItems = itemsFor(unresolvedSource, unresolvedStatementLine, "instance Use = Other(".length);
    expect(unresolvedSameLineItems.map((item) => item.label)).not.toContain("value");
    expect(unresolvedSameLineItems.map((item) => item.label)).not.toContain("optional");

    const unresolvedCallLine = unresolvedSource.split("\n").findIndex((line) => line === "instance Use = Other(") + 1;
    const unresolvedItems = itemsFor(unresolvedSource, unresolvedCallLine, 0);
    expect(unresolvedItems.map((item) => item.label)).not.toContain("value");
    expect(unresolvedItems.map((item) => item.label)).not.toContain("optional");
  });

  it("filters a later in-call argument without changing the blank-line range", () => {
    const source = [
      "nui 1",
      "point P = coordinate(",
      "",
      "y: 20",
      ")"
    ].join("\n");
    const items = itemsFor(source, 2, 0);

    expect(items.map((item) => item.label)).toContain("x");
    expect(items.map((item) => item.label)).not.toContain("y");
    const x = items.find((item) => item.label === "x")!;
    expect(x.range).toMatchObject({
      start: { line: 2, character: 0 },
      end: { line: 2, character: 0 }
    });
  });

  it("supports the manual E2E cases for incomplete argument, qualified member, and property completion", () => {
    const argumentSource = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point P = offset(",
      "  from: A,",
      "  d",
      ")"
    ].join("\n");
    const argumentItems = itemsFor(argumentSource, 4, 3);
    const argument = argumentItems.find((item) => item.label === "dx")!;
    expect(argumentItems.map((item) => item.label)).toEqual(expect.arrayContaining(["dx", "dy"]));
    expect(argument.range).toMatchObject({
      start: { line: 4, character: 2 },
      end: { line: 4, character: 3 }
    });

    const qualifiedSource = [
      "nui 1",
      "namespace 前身頃 {",
      "  point か = coordinate(x: 0, y: 0)",
      "}",
      "point 使用 = offset(from: 前身頃::, dx: 0, dy: 0)"
    ].join("\n");
    const qualifiedLine = qualifiedSource.split("\n")[4]!;
    const qualifiedPosition = qualifiedLine.indexOf("前身頃::") + "前身頃::".length;
    const qualified = itemsFor(qualifiedSource, 4, qualifiedPosition).find((item) => item.label === "か")!;
    expect(qualified.insertText).toBe("か");
    expect(qualified.range).toMatchObject({
      start: { line: 4, character: qualifiedPosition },
      end: { line: 4, character: qualifiedPosition }
    });

    const propertySource = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "line AB = segment(start: A, end: A)",
      "const value: number = AB#le"
    ].join("\n");
    const propertyLine = propertySource.split("\n")[3]!;
    const propertyPosition = propertyLine.indexOf("AB#le") + "AB#le".length;
    const property = itemsFor(propertySource, 3, propertyPosition, true).find((item) => item.label === "length")!;
    expect(property.insertText).toBe("length");
    expect(property.range).toMatchObject({
      start: { line: 3, character: propertyPosition - 2 },
      end: { line: 3, character: propertyPosition }
    });
  });

  it("keeps Group :: and property # prefixes outside the replacement", () => {
    const referenceSource = [
      "nui 1",
      "const width: number = 1",
      "const value: number = wi"
    ].join("\n");
    const reference = itemsFor(referenceSource).find((item) => item.label === "width")!;
    expect(reference.insertText).toBe("width");
    expect(reference.range).toMatchObject({ start: { line: 2, character: 22 }, end: { line: 2, character: 24 } });

    const qualifiedSource = [
      "nui 1",
      "namespace G {",
      "  point P = coordinate(x: 0, y: 0)",
      "}",
      "point X = offset(from: G::P, dx: 0, dy: 0)"
    ].join("\n");
    const qualifiedLine = qualifiedSource.split("\n")[4]!;
    const qualified = itemsFor(qualifiedSource, 4, qualifiedLine.indexOf("G::P") + "G::P".length).find((item) => item.label === "P")!;
    expect(qualified.insertText).toBe("P");
    expect(qualified.range).toMatchObject({ start: { line: 4, character: 26 }, end: { line: 4, character: 27 } });

    const propertySource = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "line AB = segment(start: A, end: A)",
      "const value: number = AB#length"
    ].join("\n");
    const propertyLine = propertySource.split("\n")[3]!;
    const property = itemsFor(propertySource, 3, propertyLine.indexOf("AB#length") + "AB#length".length, true).find((item) => item.label === "length")!;
    expect(property.insertText).toBe("length");
    expect(property.range).toMatchObject({ start: { line: 3, character: 25 }, end: { line: 3, character: 31 } });
  });

  it("preserves UTF-16 Japanese ranges and removes CRLF only for the query", () => {
    const normalized = [
      "nui 1",
      "point 前身頃 = coordinate(x: 0, y: 0)",
      "point 使用 = offset(from: 前身頃, dx: 0, dy: 0)"
    ].join("\n");
    const source = normalized.replace(/\n/g, "\r\n");
    const japaneseLine = normalized.split("\n")[2]!;
    const items = itemsFor(source, 2, japaneseLine.indexOf("前身頃") + "前身頃".length);
    const candidate = items.find((item) => item.label === "前身頃")!;
    const line = normalized.split("\n")[2]!;
    const from = line.indexOf("前身頃");
    expect(candidate.range).toMatchObject({
      start: { line: 2, character: from },
      end: { line: 2, character: from + "前身頃".length }
    });
  });

  it("uses a snippet for the choice type", () => {
    const choice = itemsFor("nui 1\nconst value: cho").find((item) => item.label === "choice")!;
    expect(choice.insertText).toBeInstanceOf(vscode.SnippetString);
    expect((choice.insertText as vscode.SnippetString).value).toBe("choice($0)");

  });

  it("inserts bare binding and geometry references", () => {
    const result = {
      context: {} as never,
      category: "typedInitializer" as const,
      replacementRange: { from: 10, to: 10 },
      candidates: [
        { kind: "binding" as const, label: "width" },
        { kind: "geometry" as const, label: "A" }
      ]
    };
    const items = projectDslCompletionItems("const x = ", result);
    expect(items.map((item) => item.insertText)).toEqual(["width", "A"]);
  });

  it("does not add call parentheses and does not truncate query results", () => {
    const construction = itemsFor("nui 1\npoint P = co").find((item) => item.label === "coordinate")!;
    expect(construction.insertText).toBe("coordinate");

    const points = Array.from({ length: 12 }, (_, index) => `point P${index} = coordinate(x: ${index}, y: 0)`);
    const source = [
      "nui 1",
      ...points,
      "line L = segment(start: P0, end: P1)"
    ].join("\n");
    const manyLine = source.split("\n")[13]!;
    const items = itemsFor(source, 13, manyLine.indexOf("P0") + "P0".length);
    expect(items.filter((item) => /^P\d+$/.test(String(item.label)))).toHaveLength(12);
    expect(items.find((item) => item.label === "P11")?.insertText).toBe("P11");
    for (const item of items) {
      expect(item.filterText).toBeUndefined();
      expect(item.sortText).toBeUndefined();
      expect(item.preselect).toBeUndefined();
    }
  });

  it("offers transformCopy declaration arguments through the native provider", () => {
    const constructionItems = itemsFor("nui 1\nline L = tran");
    expect(constructionItems.map((item) => item.label)).not.toContain("transformCopy");
    expect(constructionItems.map((item) => item.label)).not.toContain("copy");

    const argumentItems = itemsFor("nui 1\ntransformCopy C(");
    expect(argumentItems.map((item) => item.label)).toEqual(expect.arrayContaining([
      "startPoint", "endPoint", "scale", "angleDeg", "mirrorX", "parts"
    ]));
  });

  it("keeps Module template-hole completion scoped to Module parameters and locals", () => {
    const source = [
      "nui 1",
      "const outer: number = 10",
      "module M(width: number) {",
      "  const local: number = 1",
      "  text Label = label(text: \"width=${}\", anchor: (0, 0))",
      "}"
    ].join("\n");
    const lines = source.split("\n");
    const line = lines.findIndex((value) => value.includes('text Label = label(text: "width='));
    const lineText = lines[line]!;
    const items = itemsFor(source, line, lineText.indexOf("${") + 2);

    expect(items.map((item) => item.label)).toEqual(expect.arrayContaining(["width", "local"]));
    expect(items.map((item) => item.label)).not.toContain("outer");
  });

  it("returns syntax candidates for incomplete source and does not require Rust", () => {
    const source = "nui 1\npoint P = co";
    const session = createLanguageAnalysisSession(source);
    const provider = createNuiCompletionProvider(() => session);
    const result = provider.provideCompletionItems(
      documentFor(source) as vscode.TextDocument,
      new vscode.Position(1, source.split("\n")[1]!.length),
      undefined as never,
      undefined as never
    ) as vscode.CompletionItem[];

    expect(result.map((item) => item.label)).toContain("coordinate");
    expect(session.getSource()).toBe(source);
  });

  it("projects normalized offsets in both directions without CRLF drift", () => {
    const source = "nui 1\r\n日本語";
    const normalized = source.replace(/\r\n/g, "\n");
    expect(normalizedOffsetAt(normalized, new vscode.Position(1, 2))).toBe(8);
    expect(normalizedPositionAt(normalized, 8)).toMatchObject({ line: 1, character: 2 });
  });

  it("does not use stale semantic candidates after a fatal edit", () => {
    const source = "nui 1\nconst old: number = 1\nconst value: number = old";
    const session = createLanguageAnalysisSession(source);
    const provider = createNuiCompletionProvider(() => session);
    session.replaceSource("nui 1\npoint Broken = coordinate(");
    const items = provider.provideCompletionItems(
      documentFor("nui 1\npoint Broken = coordinate(") as vscode.TextDocument,
      new vscode.Position(1, "point Broken = coordinate(".length),
      undefined as never,
      undefined as never
    ) as vscode.CompletionItem[];

    expect(items.map((item) => item.label)).not.toContain("old");
  });

  it("#2208 completes the existing Boolean binding in a current dirty initializer", () => {
    const before = "nui 1\nconst flagA: boolean = true\nconst target: boolean = true";
    const source = before + "  and  fla";
    const line = source.split("\n")[2]!;
    const session = createLanguageAnalysisSession(before);
    const provider = createNuiCompletionProvider(() => session);
    const raw = provider.provideCompletionItems(documentFor(source) as vscode.TextDocument,
      new vscode.Position(2, line.length), undefined as never, undefined as never
    ) as vscode.CompletionItem[] | vscode.CompletionList;
    const items = Array.isArray(raw) ? raw : raw.items;
    const flag = items.find(item => item.label === "flagA");
    expect(flag).toMatchObject({ insertText: "flagA", range: {
      start: { line: 2, character: line.length - 3 }, end: { line: 2, character: line.length }
    } });
    expect(session.getSource()).toBe(source);
  });

  it("#2324 inserts the root numeric binding from an empty live initializer", () => {
    const before = "nui 1\nconst outer: number = 10\npoint P = coordinate(x: 0, y: 0)";
    const prefix = "const inside: number = ";
    const live = before + "\n" + prefix;
    const session = createLanguageAnalysisSession(before);
    const provider = createNuiCompletionProvider(() => session);
    for (const partial of ["o", ""]) {
      const source = live + partial;
      session.replaceSource(source);
      const raw = provider.provideCompletionItems(documentFor(source) as vscode.TextDocument,
        new vscode.Position(3, prefix.length + partial.length), undefined as never, undefined as never
      ) as vscode.CompletionItem[] | vscode.CompletionList;
      const list = Array.isArray(raw) ? raw : raw.items;
      const outer = list.find(item => item.label === "outer");
      expect(outer).toMatchObject({ insertText: "outer", range: {
        start: { line: 3, character: prefix.length }, end: { line: 3, character: prefix.length + partial.length }
      } });
      expect(list.some(item => item.label === "inside")).toBe(false);
      const range = outer!.range as vscode.Range;
      const from = normalizedOffsetAt(source, range.start);
      const completed = source.slice(0, from) + outer!.insertText + source.slice(normalizedOffsetAt(source, range.end));
      expect(completed).toBe(live + "outer");
      session.replaceSource(completed);
      const declaration = completed.indexOf("outer");
      expect(session.definition(from)).toMatchObject({ declarationRange: { from: declaration, to: declaration + 5 } });
    }
  });

  it("#2324 suppresses root bindings when an empty live initializer hides an independent type error", () => {
    const before = "nui 1\nconst outer: number = 10";
    const slot = "const inside: number = ";
    const live = ['nui 1', 'const outer: number = "not numeric"', slot].join("\n");
    const session = createLanguageAnalysisSession(before);
    const provider = createNuiCompletionProvider(() => session);
    session.replaceSource(live);
    const raw = provider.provideCompletionItems(documentFor(live) as vscode.TextDocument,
      new vscode.Position(2, slot.length), undefined as never, undefined as never
    ) as vscode.CompletionItem[] | vscode.CompletionList;
    const items = Array.isArray(raw) ? raw : raw.items;
    expect(items.map(item => item.label)).not.toContain("outer");
    expect(items.map(item => item.label)).toContain("round");
  });

  it("#2322 inserts an exact current forward Module binding from a new empty initializer", () => {
    const before = [
      "nui 1", "const outer: number = 10", "module M(width: number) {",
      "  const first: number = 1", "  const later: number = 2", "}"
    ].join("\n");
    const prefix = "  const second: number = ";
    const source = before.replace("  const later", prefix + "\n  const later");
    const session = createLanguageAnalysisSession(before);
    session.replaceSource(source);
    const provider = createNuiCompletionProvider(() => session);
    const raw = provider.provideCompletionItems(documentFor(source) as vscode.TextDocument,
      new vscode.Position(4, prefix.length), undefined as never, undefined as never
    ) as vscode.CompletionItem[] | vscode.CompletionList;
    const items = Array.isArray(raw) ? raw : raw.items;
    const names = items.map(item => item.label);
    expect(names).toEqual(expect.arrayContaining(["first", "later", "width"]));
    expect(names).not.toContain("second");
    expect(names).not.toContain("outer");
    const item = items.find(candidate => candidate.label === "later");
    expect(item).toMatchObject({ insertText: "later", range: {
      start: { line: 4, character: prefix.length }, end: { line: 4, character: prefix.length }
    } });
    const range = item!.range as vscode.Range;
    const from = normalizedOffsetAt(source, range.start);
    const to = normalizedOffsetAt(source, range.end);
    const after = source.slice(0, from) + item!.insertText + source.slice(to);
    expect(after).toBe(before.replace("  const later", "  const second: number = later\n  const later"));
    session.replaceSource(after);
    expect(session.diagnostics().filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
    const declaration = after.indexOf("const later") + "const ".length;
    expect(session.definition(from)).toMatchObject({ declarationRange: { from: declaration, to: declaration + "later".length } });
  });

  it("#2040 inserts the current forward Module binding at the exact CRLF slot despite same-name Layer and Style", () => {
    const prefix = "  const inside: number = ";
    const lines = ["nui 1", "layer Garment", "style Garment {", "  width: 2px,", "}",
      "module Garment(width: number) {", "  const first: number = 1",
      prefix, "  const later: number = 2", "}"
    ];
    const source = lines.join("\r\n");
    const items = itemsFor(source, 7, prefix.length);
    expect(items.map(item => item.label).filter(label => ["first", "later", "width"].includes(String(label))))
      .toEqual(["first", "later", "width"]);
    const later = items.find(item => item.label === "later");
    expect(later).toMatchObject({ insertText: "later", range: {
      start: { line: 7, character: prefix.length }, end: { line: 7, character: prefix.length }
    } });
    const range = later!.range as vscode.Range;
    const physical = (position: vscode.Position) => lines.slice(0, position.line).join("\r\n").length +
      (position.line > 0 ? 2 : 0) + position.character;
    const after = source.slice(0, physical(range.start)) + later!.insertText + source.slice(physical(range.end));
    expect(after).toBe(source.replace(prefix, prefix + "later"));
    const compiled = createLanguageAnalysisSession(after);
    expect(compiled.diagnostics().filter(item => item.severity === "error")).toEqual([]);
    const normalized = after.replaceAll("\r\n", "\n");
    const declaration = normalized.indexOf("const later") + "const ".length;
    expect(compiled.definition(normalized.indexOf(prefix) + prefix.length))
      .toMatchObject({ declarationRange: { from: declaration, to: declaration + "later".length } });
  });

  it("recovers Module argument labels from the last-good call identity while typing", () => {
    const session = createLanguageAnalysisSession(optionalModuleSource);
    const provider = createNuiCompletionProvider(() => session);
    session.replaceSource(transientOptionalModuleSource);
    const argumentLine = transientOptionalModuleSource.split("\n").findIndex((line) => line === "  v");

    const items = provider.provideCompletionItems(
      documentFor(transientOptionalModuleSource) as vscode.TextDocument,
      new vscode.Position(argumentLine, 3),
      undefined as never,
      undefined as never
    ) as vscode.CompletionItem[];
    const value = items.find((item) => item.label === "value")!;

    expect(items.map((item) => item.label)).toContain("value");
    expect(value.insertText).toBe("value: ");
    expect(value.range).toMatchObject({
      start: { line: argumentLine, character: 2 },
      end: { line: argumentLine, character: 3 }
    });
  });

  it("does not recover stale Module labels after the callee loses its proven identity", () => {
    const session = createLanguageAnalysisSession(optionalModuleSource);
    const provider = createNuiCompletionProvider(() => session);
    const changedCalleeSource = transientOptionalModuleSource.replace("M(\n  v", "Other(\n  v");
    session.replaceSource(changedCalleeSource);

    const items = provider.provideCompletionItems(
      documentFor(changedCalleeSource) as vscode.TextDocument,
      new vscode.Position(9, 3),
      undefined as never,
      undefined as never
    ) as vscode.CompletionItem[];

    expect(items.map((item) => item.label)).not.toContain("value");
  });

  it("keeps the provider limited to the query result", () => {
    const source = "nui 1\nconst value: number = mi";
    const session = createLanguageAnalysisSession(source);
    const provider = createNuiCompletionProvider(() => session);
    const normalized = source.replace(/\r\n/g, "\n");
    const semantic = currentCompiledSemanticSnapshotFor(session, {
      normalizedSource: normalized,
      sourceRevision: session.getSourceRevision()
    });
    const query = queryDslCompletion({
      source: { normalizedSource: normalized, sourceRevision: session.getSourceRevision() },
      position: normalized.length,
      semantic
    });
    const items = provider.provideCompletionItems(
      documentFor(source) as vscode.TextDocument,
      new vscode.Position(1, "const value: number = mi".length),
      undefined as never,
      undefined as never
    ) as vscode.CompletionItem[];
    expect(items).toHaveLength(query?.candidates.length ?? 0);
  });
});

describe("Bezier knot native completion projection (#1537)", () => {
  it.each(["B", ""]) ("projects each conditional branch's point range, including incomplete values (%s)", second => {
    const call = (point: string) => `  bezier(start: A, end: D, intermediates: [knot(point: ${point}, angle: 90, incoming: 2, outgoing: 4)])`;
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 4, y: 3)",
      "point D = coordinate(x: 10, y: 0)",
      "const Path: path = if (true) {",
      call("A"),
      "} else {",
      call(second),
      "}"
    ].join("\n");
    for (const [line, value] of [[5, "A"], [7, second]] as const) {
      const character = source.split("\n")[line]!.indexOf("point: ") + "point: ".length + value.length;
      const items = itemsFor(source, line, character);
      expect(items.map(item => item.label)).toEqual(["A", "B", "D"]);
      expect(items[0]!.range).toMatchObject({
        start: { line, character: character - value.length },
        end: { line, character }
      });
    }
  });

  it("projects the canonical four fields as ordinary argument names without dedicated Tab snippets", () => {
    const source = "nui 1\ncurve C = bezier(start: (0, 0), end: (10, 0), intermediates: [knot()])";
    const character = source.split("\n")[1]!.indexOf("knot(") + 5;
    const items = itemsFor(source, 1, character);
    expect(items.map(item => item.label)).toEqual(["point", "angle", "incoming", "outgoing"]);
    expect(items.map(item => item.insertText)).toEqual(["point: ", "angle: ", "incoming: ", "outgoing: "]);
  });
});

describe("#1648 native numeric construction-input completion", () => {
  it.each([false, true])("restores the complete token through the actual provider (live=%s)", async live => {
    const complete = ["nui 1",
      "line Center = segment(start: (0, 0), end: (100, 0))",
      "point Lower = onLine(from: Center#end, distance: 10)",
      "point Upper = onLine(from: Center#end, distance: Lower#input#distance + 28)"].join("\n");
    const incomplete = complete.replace("Lower#input#distance + 28", "Lower#input# + 28");
    const source = live ? complete : incomplete;
    const session = createLanguageAnalysisSession(source, { stagedRootScalarReferenceRoles: true });
    const provider = createNuiCompletionProvider(() => session);
    const prefix = "Lower#input#";
    const caret = incomplete.indexOf(prefix) + prefix.length;
    const provides = (text: string) => provider.provideCompletionItems(
      documentFor(text) as vscode.TextDocument, normalizedPositionAt(text, caret), undefined as never, undefined as never
    );
    if (live) {
      await provides(complete);
      session.replaceSource(incomplete);
    }
    const result = await provides(incomplete);
    const items = Array.isArray(result) ? result : result?.items ?? [];
    const candidate = items.find(item => item.label === "distance");
    expect(candidate).toBeDefined();
    expect(candidate?.range).toEqual(new vscode.Range(normalizedPositionAt(incomplete, caret), normalizedPositionAt(incomplete, caret)));
    expect(candidate?.insertText).toBe("distance");
    expect(incomplete.slice(0, caret) + candidate!.insertText + incomplete.slice(caret)).toBe(complete);
  });
});


it("completes a Bezier label after the dot without replacing the dot or trailing expression", () => {
  const line = "curve C = bezier(start: (0, 0), end: (20, 0), endLength: 6, startLength: .en * 2)";
  const from = line.indexOf(".en") + 1;
  const matches = itemsFor("nui 1\n" + line, 1, from + 2);
  expect(matches).toMatchObject([{ label: "endLength", insertText: "endLength", range: {
    start: { line: 1, character: from }, end: { line: 1, character: from + 2 }
  } }]);
});

it("#2268 completes only the earlier parent slot in a direct knot", () => {
  const begin = "curve C = bezier(start: (0, 0), end: (20, 0), startLength: 3, ";
  const list = "intermediates: [knot(point: (10, 0), angle: 0, incoming: .startLe + 2, outgoing: 4)]";
  for (const [line, eligible] of [[begin + list + ")", true],
    [begin.replace("startLength: 3, ", "") + list + ", startLength: 3)", false]] as const) {
    const from = line.indexOf(".startLe") + 1;
    const candidate = itemsFor("nui 1\n" + line, 1, from + 7).find(item => item.label === "startLength");
    if (eligible) expect(candidate).toMatchObject({ insertText: "startLength", range: {
      start: { line: 1, character: from }, end: { line: 1, character: from + 7 }
    } });
    else expect(candidate).toBeUndefined();
  }
});

it("#2320 projects authored # completion from the native provider without touching its receiver or CRLF suffix", async () => {
  const raw = [
    "nui 1", "line L = segment(start: (0, 0), end: (20, 4))",
    "const value: number = L#start#x"
  ].join("\r\n");
  const normalized = raw.replaceAll("\r\n", "\n");
  const document = documentFor(raw);
  const session = createLanguageAnalysisSession(raw);
  const sourceRevision = session.getSourceRevision();
  const compiled = compileDslDocument(normalized, { sourceRevision, stagedRootScalarReferenceRoles: true,
    assignedStatementIds: new Map(normalized.split("\n").map((_, index) => [index, `native-authored-${index}`])) });
  expect(compiled.diagnostics).toEqual([]);
  vscodeMocks.multiDocumentHost = { completionSemanticSnapshotFor: vi.fn(async () => ({ sourceDocumentUri:"file:///tmp/pattern.nui",sourceText: normalized, sourceRevision, compiled })) };
  const provider = createNuiCompletionProvider(() => session);
  const start = raw.split("\r\n")[2]!.lastIndexOf("#") + 1;
  const position = new vscode.Position(2, start);
  const result = await provider.provideCompletionItems(document as vscode.TextDocument, position, undefined as never,
    { triggerCharacter: "#" } as vscode.CompletionContext);
  expect(nuiCompletionTriggerCharacters).toContain("#");
  const items = Array.isArray(result) ? result : result?.items ?? [];
  expect(items).toContainEqual(expect.objectContaining({ label: "x", insertText: "x",
    range: new vscode.Range(position, new vscode.Position(2, start + 1)) }));
  expect(items.map(item => item.label)).not.toContain("startPoint.x");
});

it("#2320 does not offer an automatic geometry completion for # inside a color literal", async () => {
  const raw = 'nui 1\nconst shade: string = "#8abc"';
  const document = documentFor(raw);
  const provider = createNuiCompletionProvider(() => createLanguageAnalysisSession(raw));
  const result = await provider.provideCompletionItems(document as vscode.TextDocument, new vscode.Position(1, 'const shade: string = "#'.length),
    undefined as never, { triggerCharacter: "#" } as vscode.CompletionContext);
  expect(result).toEqual([]);
});

it.each([
  ["Maybe ?#length", ["const Maybe: path? = Edge"]],
  ["Maybe?.outline?#length", ["record Piece(outline: path)", "const Maybe: Piece? = Piece(outline: Edge)"]]
] as const)("#2320 replaces only the name after a guarded geometry selector in the native provider: %s", async (expression, declarations) => {
  const raw = [
    "nui 1", "line Edge = segment(start: (0, 0), end: (3, 4))", ...declarations,
    `const value: number = ${expression} ?? 0`
  ].join("\r\n");
  const normalized = raw.replaceAll("\r\n", "\n");
  const document = documentFor(raw);
  const session = createLanguageAnalysisSession(raw);
  const sourceRevision = session.getSourceRevision();
  const compiled = compileDslDocument(normalized, { sourceRevision,
    assignedStatementIds: new Map(normalized.split("\n").map((_, index) => [index, `native-guarded-${index}`])) });
  expect(compiled.diagnostics).toEqual([]);
  vscodeMocks.multiDocumentHost = { completionSemanticSnapshotFor: vi.fn(async () => ({ sourceDocumentUri:"file:///tmp/pattern.nui",sourceText: normalized, sourceRevision, compiled })) };
  const provider = createNuiCompletionProvider(() => session);
  const row = 2 + declarations.length;
  const start = raw.split("\r\n")[row]!.indexOf("?#") + 2;
  const position = new vscode.Position(row, start);
  const result = await provider.provideCompletionItems(document as vscode.TextDocument, position, undefined as never,
    { triggerCharacter: "#" } as vscode.CompletionContext);
  const items = Array.isArray(result) ? result : result?.items ?? [];
  expect(items).toContainEqual(expect.objectContaining({ label: "length", insertText: "length",
    range: new vscode.Range(position, new vscode.Position(row, start + "length".length)) }));
});

it.each(["", "end"] as const)("#2320 automatically completes # on a mutation header and applies an exact selector: %s", async (existing) => {
  const row = "extend A#" + existing + "(to: (25, 0))";
  const raw = ["nui 1", "line A = segment(start: (0, 0), end: (20, 0))", row].join("\r\n");
  const normalized = raw.replaceAll("\r\n", "\n");
  const document = documentFor(raw);
  const session = createLanguageAnalysisSession(raw);
  const sourceRevision = session.getSourceRevision();
  const compiled = compileDslDocument(normalized, { sourceRevision });
  vscodeMocks.multiDocumentHost = { completionSemanticSnapshotFor: vi.fn(async () => ({ sourceDocumentUri:"file:///tmp/pattern.nui",sourceText: normalized, sourceRevision, compiled })) };
  const pos = "extend A#".length;
  const result = await createNuiCompletionProvider(() => session).provideCompletionItems(
    document as vscode.TextDocument, new vscode.Position(2, pos), undefined as never, { triggerCharacter: "#" } as vscode.CompletionContext);
  const items = Array.isArray(result) ? result : result?.items ?? [];
  expect(items).toContainEqual(expect.objectContaining({ label: "A#end", insertText: "A#end",
    range: new vscode.Range(new vscode.Position(2, "extend ".length), new vscode.Position(2, pos + existing.length)) }));
  const edited = normalized.slice(0, normalized.lastIndexOf(row)) + row.slice(0, "extend ".length) +
    "A#end" + row.slice(pos + existing.length);
  expect(compileDslDocument(edited).diagnostics).toEqual([]);
});

it("#2320 accepts the native # trigger for a proven construction-input operand, not a comment", async () => {
  const raw = [
    "nui 1",
    "point P = coordinate(x: 0, y: 0)",
    "line A = segment(start: P, end: (20, 0))",
    "point Copy = offset(from: A#input#start, dx: 2, dy: 0)",
    "// extend A#"
  ].join("\n");
  const document = documentFor(raw);
  const session = createLanguageAnalysisSession(raw);
  const provider = createNuiCompletionProvider(() => session);
  const request = (line: number, column: number) => provider.provideCompletionItems(document as vscode.TextDocument,
    new vscode.Position(line, column), undefined as never, { triggerCharacter: "#" } as vscode.CompletionContext);
  const result = await request(3, "point Copy = offset(from: A#input#".length);
  const items = Array.isArray(result) ? result : result?.items ?? [];
  expect(items).toContainEqual(expect.objectContaining({ label: "start", insertText: "A#input#start" }));
  expect(await request(4, "// extend A#".length)).toEqual([]);
});

it("#2257 projects native CRLF completion ranges for public selectors and typed Layer RHS", () => {
  const lines = [
    "nui 1", "// 🧵", "module Piece() {", "  layer Seam",
    "  line Seam = segment(start: (0, 0), end: (20, 0))",
    "  export { layer publicSeam: layer Seam, publicLine: Seam }", "}",
    "namespace Placed {", "  instance A = Piece()", "}",
    "layout L {", "  place Placed::A(at: (0, 0))", "}",
    "svg S(layout: L, layers: [Placed::A.publicSeam, default], margin: 0)"
  ];
  const source = lines.join("\r\n");
  const exact = (line: number, token: string, expected: string, from: number) => {
    const got = itemsFor(source, line, from + 1, true);
    expect(got.map(completionName)).toEqual([expected]);
    expect(got[0]?.range).toEqual(new vscode.Range(new vscode.Position(line, from), new vscode.Position(line, from + token.length)));
    expect(got[0]?.insertText).toBe(expected);
  };
  exact(13, "publicSeam", "publicSeam", lines[13]!.indexOf("publicSeam"));
  exact(5, "Seam", "Seam", lines[5]!.indexOf("layer Seam") + "layer ".length);
  const open = source.replace("A.publicSeam, default", "A., default");
  const at = lines[13]!.indexOf("publicSeam");
  const choices = itemsFor(open, 13, at, true);
  expect(choices.map(completionName)).toEqual(["publicSeam"]);
  expect(choices[0]?.range).toEqual(new vscode.Range(new vscode.Position(13, at), new vscode.Position(13, at)));
  const emptyRhs = source.replace("layer Seam, publicLine:", "layer  , publicLine:");
  const rhs = lines[5]!.indexOf("layer Seam") + "layer ".length;
  const emptyChoices = itemsFor(emptyRhs, 5, rhs, true);
  expect(emptyChoices.map(completionName)).toEqual(["Seam"]);
  expect(emptyChoices[0]?.range).toEqual(new vscode.Range(new vscode.Position(5, rhs), new vscode.Position(5, rhs)));
});

it.each([
  ["en", "Layer", "Style"], ["ja-JP", "レイヤー", "スタイル"]
])("#2379 displays Layer and Style types without changing the identifier (%s)", async (locale, layer, style) => {
  const source = [
    "nui 1", "layer Common", "style Common {", "  width: 2px,", "}",
    "module M() {", "  layer Inner", "  point Inner = coordinate(x: 8, y: 9)",
    "  line Stitch in Inner = segment(start: (0, 10), end: (20, 10))",
    "  export { Common: Inner, layer Common: layer Inner }", "}",
    "namespace Placed {", "  instance A = M()", "  line Styled[Common] in Common = segment(start: (0, 0), end: (3, 3))", "}",
    "group All=Placed::*", "layout Sheet {", "  place All(at: (0, 0))", "}",
    "line Use = segment(start: (0, 0), end: Placed::A.Common)",
    "svg Page(layout: Sheet, layers: [Placed::A.Common], margin: 0)"
  ].join("\r\n");
  const session = createLanguageAnalysisSession(source, { stagedRootScalarReferenceRoles: true });
  const provider = createNuiCompletionProvider(() => session, () => locale);
  const rows = source.split("\r\n");
  for (const [line, anchor, suffix, prefix] of [
    [rows.findIndex(row => row.includes("line Styled")), "[Common", style, undefined],
    [rows.findIndex(row => row.includes("line Styled")), "in Common", layer, "Com"],
    [rows.findIndex(row => row.startsWith("svg Page")), ".Common", layer, undefined],
    [rows.findIndex(row => row.startsWith("line Use")), ".Common", null, undefined]
  ] as const) {
    const start = rows[line]!.indexOf(anchor) + anchor.indexOf("Common");
    const position = new vscode.Position(line, start + 3);
    const raw = await provider.provideCompletionItems(documentFor(source) as vscode.TextDocument, position,
      undefined as never, undefined as never);
    const items = Array.isArray(raw) ? raw : raw?.items ?? [];
    if (prefix === undefined) {
      expect(Array.isArray(raw)).toBe(true);
    } else {
      expect(raw).toMatchObject({ isIncomplete: true });
    }
    const candidate = items.find(item => completionName(item) === "Common");
    expect(candidate).toBeDefined();
    expect(candidate?.label, `line ${line + 1}`).toEqual(suffix === null ? "Common" : { label: "Common", detail: ` · ${suffix}` });
    expect(candidate?.insertText).toBe("Common");
    expect(candidate?.filterText).toBe(prefix);
    expect(candidate?.detail).toBeUndefined();
    expect(candidate?.documentation).toBeUndefined();
    expect(candidate?.kind).toBe(vscode.CompletionItemKind.Reference);
    expect(candidate?.range).toEqual(new vscode.Range(new vscode.Position(line, start), new vscode.Position(line, start + 6)));
  }
});

it.each([["en", "Layer"], ["ja-JP", "レイヤー"]])(
  "#2379 saved public Layer and its same-spelling ordinary export keep distinct presentation (%s)", async (locale, layer) => {
  const library = [
    "nui 1", "export module Piece() {", "  layer Inside", "  point Inside = coordinate(x: 7, y: 8)",
    "  line Mark in Inside = segment(start: (0, 0), end: (20, 0))",
    "  export { Common: Inside, layer Common: layer Inside }", "}"
  ].join("\n");
  const rows = [
    "nui 1", 'import "./library.nui" as lib', "namespace G {", "  instance A = lib::Piece()", "}",
    "layout L {", "  place G::A(at: (0, 0))", "}",
    "line Use = segment(start: (0, 0), end: G::A.Common)", "svg Page(layout: L, layers: [G::A.Common], margin: 0)"
  ];
  const normalized = rows.join("\n");
  const source = rows.join("\r\n");
  const snapshot = await importedModuleSnapshotFor(normalized, library, true);
  expect(snapshot.compiled.diagnostics).toEqual([]);
  const session = createLanguageAnalysisSession(source, { stagedRootScalarReferenceRoles: true });
  vscodeMocks.multiDocumentHost = { completionSemanticSnapshotFor: vi.fn(async () => snapshot) };
  const provider = createNuiCompletionProvider(() => session, () => locale);
  const document = documentFor(source) as vscode.TextDocument;
  for (const [line, expected] of [[8, "Common"], [9, { label: "Common", detail: " · " + layer }]] as const) {
    const start = rows[line]!.indexOf("Common");
    const result = await provider.provideCompletionItems(document, new vscode.Position(line, start + 1),
      undefined as never, undefined as never);
    const items = Array.isArray(result) ? result : result?.items ?? [];
    expect(Array.isArray(result)).toBe(true);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      label: expected, insertText: "Common", kind: vscode.CompletionItemKind.Reference,
      range: new vscode.Range(new vscode.Position(line, start), new vscode.Position(line, start + 6))
    });
    expect(items[0]?.filterText).toBeUndefined();
    expect(items[0]?.detail).toBeUndefined();
    expect(items[0]?.documentation).toBeUndefined();
  }
});

it("#2379 keeps quoted and escaped ordinary Layer references unavailable in the native list", async () => {
  const rows = ["nui 1", "layer Guide", 'line Use in "Gui\\"de" = segment(start: (0, 0), end: (3, 0))'];
  const source = rows.join("\r\n");
  const provider = createNuiCompletionProvider(() => createLanguageAnalysisSession(source));
  const cursor = rows[2]!.indexOf("de\"") + 1;
  const raw = await provider.provideCompletionItems(documentFor(source) as vscode.TextDocument,
    new vscode.Position(2, cursor), undefined as never, undefined as never);
  expect(raw).toMatchObject({ isIncomplete: true, items: [] });
});

it.each([["en", "Layer", "English help"], ["ja", "レイヤー", "日本語の説明"]])(
  "#2379 keeps existing detail, Markdown and the authored escaped prefix on projected Layer rows (%s)",
  (locale, layer, markdown) => {
    // The live grammar rejects quoted Layer references. This synthetic projector
    // input tests preservation of an already-admitted range and existing metadata,
    // not a newly supported authored Layer name.
    const prefix = '"Gui\\"';
    const spelling = '"Gui\\"de"';
    const source = "// 😀\n" + spelling;
    const from = "// 😀\n".length;
    const projected = projectDslCompletionItems(source, {
      context: {} as never,
      category: "layerReference",
      replacementRange: { from, to: from + spelling.length },
      candidates: [{
        kind: "layer", label: 'Gui"de', sourceText: spelling, detail: "existing detail",
        documentation: { variants: [{ locale: "en", markdown: "English help" }, { locale: "ja", markdown: "日本語の説明" }] }
      }]
    }, locale, from + prefix.length);
    expect(projected).toHaveLength(1);
    expect(projected[0]).toMatchObject({
      label: { label: 'Gui"de', detail: " · " + layer },
      insertText: spelling,
      filterText: prefix,
      kind: vscode.CompletionItemKind.Reference,
      detail: "existing detail",
      documentation: { value: markdown, isTrusted: false, supportHtml: false },
      range: new vscode.Range(new vscode.Position(1, 0), new vscode.Position(1, 9))
    });
    expect(projected[0]?.documentation).toBeInstanceOf(vscode.MarkdownString);
  });

it("#3325 replaces just the section after a piece in a CRLF sewing document", () => {
  const lines = [
    "nui 1", "// 🧵", "line Base=segment(start:(0,0),end:(10,0))", "panel Cut(outline:[外周:Base],marks:[印:Base#end])",
    "fabric Cloth(weftDeg:0,weftStiffness:40,warpStiffness:60,shearStiffness:25,bend:0,densityKgM2:0.3,roughness:0.8)",
    "assembly Toy(fabric:Cloth,front:A) {", "  piece A(panel:Cut)", "  piece B(panel:Cut)",
    "  sew Join(a:[A.外],b:[B.外周])", "  chamber Main(parts:[A,B],pressurePa:100)", "}"
  ];
  const start = lines[8].indexOf("外");
  const items = itemsFor(lines.join("\r\n"), 8, start + 1, true);
  expect(items.map(completionName)).toEqual(["外周"]);
  expect(items[0]).toMatchObject({insertText:"外周",range:{
    start:{line:8,character:start},end:{line:8,character:start+1}
  }});
});
