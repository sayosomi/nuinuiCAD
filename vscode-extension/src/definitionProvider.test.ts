import { beforeEach, describe, expect, it, vi } from "vitest";

const definitionProviderMocks = vi.hoisted(() => ({
  multiDocumentHost: null as null | {
    provideDefinition: (document: vscode.TextDocument, position: vscode.Position) => Promise<{ handled: boolean; value?: unknown }>
  },
  textDocuments: [] as Array<unknown>
}));

vi.mock("vscode", () => {
  const disposable = () => ({ dispose: vi.fn() });
  const fileUri = (filePath: string) => {
    const normalized = filePath.startsWith("/") ? filePath : `/${filePath}`;
    return {
      scheme: "file",
      fsPath: normalized,
      toString: () => `file://${normalized}`
    };
  };
  class Position {
    constructor(public readonly line: number, public readonly character: number) {}
  }
  class Range {
    constructor(public readonly start: Position, public readonly end: Position) {}
  }
  return {
    Position,
    Range,
    Uri: {
      file: fileUri,
      parse: (value: string) => value.startsWith("file://")
        ? fileUri(value.slice("file://".length))
        : { scheme: value.split(":", 1)[0] ?? "", fsPath: "", toString: () => value }
    },
    workspace: {
      get textDocuments() {
        return definitionProviderMocks.textDocuments;
      },
      fs: { readFile: vi.fn(async () => { throw new Error("no saved imports in this fixture"); }) },
      findFiles: vi.fn(async () => []),
      onDidOpenTextDocument: vi.fn(() => disposable()),
      onDidChangeTextDocument: vi.fn(() => disposable()),
      onDidSaveTextDocument: vi.fn(() => disposable()),
      onDidCloseTextDocument: vi.fn(() => disposable()),
      createFileSystemWatcher: vi.fn(() => ({
        dispose: vi.fn(),
        onDidChange: vi.fn(() => disposable()),
        onDidCreate: vi.fn(() => disposable()),
        onDidDelete: vi.fn(() => disposable())
      }))
    }
  };
// @ts-expect-error Vitest's runtime supports the virtual-module options used here.
}, { virtual: true });

vi.mock("./multiDocumentHost", async (importOriginal) => ({
  ...await importOriginal<typeof import("./multiDocumentHost")>(),
  activeVscodeMultiDocumentHost: () => definitionProviderMocks.multiDocumentHost
}));

import * as vscode from "vscode";
import { createLanguageAnalysisSession } from "./languageAnalysisSession";
import { createVscodeModuleMultiDocumentHost } from "./moduleMultiDocumentHost";
import {
  createNuiDefinitionProvider,
  nuiDefinitionSelector
} from "./definitionProvider";

type TestDocument = {
  fileName: string;
  version: number;
  isDirty: boolean;
  uri: { scheme: string; fsPath: string; toString: () => string };
  getText: () => string;
  offsetAt: (position: vscode.Position) => number;
  positionAt: (offset: number) => vscode.Position;
  lineAt: (line: number) => { range: vscode.Range };
};

const documentFor = (
  source: string,
  fileName = "/tmp/pattern.nui",
  scheme = "file"
): TestDocument => {
  const lines = source.split(/\r\n|\n/);
  const starts = [0];
  for (let index = 0; index < source.length; index += 1) {
    if (source[index] === "\n") starts.push(index + 1);
  }

  return {
    fileName,
    version: 1,
    isDirty: false,
    uri: { scheme, fsPath: fileName, toString: () => `${scheme}://${fileName}` },
    getText: () => source,
    offsetAt: (position) => {
      const line = Math.min(Math.max(position.line, 0), lines.length - 1);
      const character = Math.min(Math.max(position.character, 0), lines[line]!.length);
      return starts[line]! + character;
    },
    positionAt: (offset) => {
      const clampedOffset = Math.min(Math.max(offset, 0), source.length);
      let line = 0;
      while (line + 1 < starts.length && starts[line + 1]! <= clampedOffset) line += 1;
      return new vscode.Position(line, clampedOffset - starts[line]!);
    },
    lineAt: (line) => new class {
      readonly range = new vscode.Range(
        new vscode.Position(line, 0),
        new vscode.Position(line, lines[line]!.length)
      );
    }()
  };
};

const definitionFor = (
  source: string, line: number, character: number, document = documentFor(source), authored?: true
) => {
  const session = createLanguageAnalysisSession(source, { stagedRootScalarReferenceRoles: authored });
  const provider = createNuiDefinitionProvider(() => session);
  return provider.provideDefinition(
    document as vscode.TextDocument,
    new vscode.Position(line, character),
    undefined as never
  ) as vscode.DefinitionLink[] | undefined;
};

beforeEach(() => {
  definitionProviderMocks.multiDocumentHost = null;
  definitionProviderMocks.textDocuments = [];
});

describe("VS Code native nui definition provider", () => {
  it("#2040 keeps the native definition link ranges bound to their namespace", () => {
    const lines = [
      "nui 1", "style Outline {", "  width: 2px,", "}", "layer Outline",
      "line Outline[Outline] in Outline = segment(start: (0, 0), end: (30, 0))",
      "line Copy = segment(start: Outline#start, end: (0, 10))",
      "group Detail {", "  layer Outline", "}",
      "layout L {", "}", "svg Preview(layout: L, layers: [Detail::Outline, ::Outline])"
    ];
    const source = lines.join("\r\n");
    for (const [line, prefix, targetLine, targetPrefix, name] of [
      [5, "line Outline[", 1, "style ", "Outline"],
      [5, "line Outline[Outline] in ", 4, "layer ", "Outline"],
      [6, "line Copy = segment(start: ", 5, "line ", "Outline"],
      [12, "svg Preview(layout: L, layers: [", 7, "group ", "Detail"],
      [12, "svg Preview(layout: L, layers: [Detail::", 8, "  layer ", "Outline"],
      [12, "svg Preview(layout: L, layers: [Detail::Outline, ::", 4, "layer ", "Outline"]
    ] as const) {
      const from = prefix.length;
      const targetFrom = targetPrefix.length;
      const links = definitionFor(source, line, from + 1);
      expect(links).toHaveLength(1);
      expect(links?.[0]).toMatchObject({
        originSelectionRange: { start: { line, character: from }, end: { line, character: from + name.length } },
        targetSelectionRange: {
          start: { line: targetLine, character: targetFrom },
          end: { line: targetLine, character: targetFrom + name.length }
        }
      });
    }
  });

  it("jumps from a call-local Bezier use to the exact earlier authored argument key", () => {
    const declaration = "  endAngle: 30,";
    const use = "  startAngle: (.endAngle / 2)";
    const source = ["nui 1", "curve C = bezier(start: (0, 0), end: (100, 0),", declaration, use, ")"].join("\r\n");
    const from = use.indexOf(".endAngle") + 1;
    const to = from + 8;
    for (const caret of [from, from + 2, to]) {
      const links = definitionFor(source, 3, caret);
      expect(links?.[0]?.originSelectionRange).toMatchObject({
        start: { line: 3, character: from }, end: { line: 3, character: to }
      });
      expect(links?.[0]?.targetSelectionRange).toMatchObject({ start: { line: 2, character: 2 }, end: { line: 2, character: 10 } });
    }
    expect(definitionFor(source, 3, from - 1)).toBeUndefined();
    expect(definitionFor(source, 3, to + 1)).toBeUndefined();
  });

  it("#2268 jumps from a knot to the Bezier parent key across CRLF", () => {
    const lines = ["nui 1", "// 🧵", "curve C = bezier(start: (0, 0), end: (20, 0),",
      "  startLength: 3,",
      "  intermediates: [knot(point: (10, 0), angle: 0, incoming: .startLength, outgoing: .incoming)]",
      ")"];
    const from = lines[4]!.indexOf(".startLength") + 1;
    const links = definitionFor(lines.join("\r\n"), 4, from + 4);
    expect(links?.[0]?.originSelectionRange).toMatchObject({
      start: { line: 4, character: from }, end: { line: 4, character: from + 11 }
    });
    expect(links?.[0]?.targetSelectionRange).toMatchObject({
      start: { line: 3, character: 2 }, end: { line: 3, character: 13 }
    });
    expect(definitionFor(lines.join("\r\n"), 4, from - 1)).toBeUndefined();
  });

  it("jumps from a named instance Style selector to the local definition", () => {
    const source = [
      "nui 1", "// 🧵", "style Ink {", "  width: 1px,", "}",
      "module Shape() {", "  point Origin = coordinate(x: 1, y: 0)", "}",
      "group Front[Ink] {", "  style Ink {", "    width: 2px,", "  }",
      "  instance Use[Ink] = Shape()", "}"
    ].join("\r\n");
    const start = "  instance Use[".length;
    const links = definitionFor(source, 12, start + 1);
    expect(links).toHaveLength(1);
    expect(links?.[0]?.originSelectionRange).toEqual(new vscode.Range(new vscode.Position(12, start), new vscode.Position(12, start + 3)));
    expect(links?.[0]?.targetSelectionRange).toEqual(new vscode.Range(new vscode.Position(9, 8), new vscode.Position(9, 11)));
  });

  it("projects the selected qualified segment through the native definition provider", () => {
    const source = [
      "nui 1",
      "group front {",
      "  line edge = segment(start: (0, 0), end: (10, 0))",
      "}",
      "const length: number = ::front::edge#length"
    ].join("\r\n");
    const start = "const length: number = ::".length;
    const expected = [
      { from: start, name: "front", targetLine: 1, targetColumn: "group ".length },
      { from: start + "front::".length, name: "edge", targetLine: 2, targetColumn: "  line ".length }
    ];
    for (const { from, name, targetLine, targetColumn } of expected) {
      const links = definitionFor(source, 4, from, undefined, true);
      expect.soft(links).toHaveLength(1);
      expect.soft(links?.[0]?.originSelectionRange).toEqual(new vscode.Range(
        new vscode.Position(4, from), new vscode.Position(4, from + name.length)
      ));
      expect.soft(links?.[0]?.targetSelectionRange).toEqual(new vscode.Range(
        new vscode.Position(targetLine, targetColumn), new vscode.Position(targetLine, targetColumn + name.length)
      ));
    }
  });

  it("projects a style reference to its exact declaration token", () => {
    const source = [
      "nui 1",
      'style Guide_Line {',
      "  ",
      "}",
      "point A = coordinate(x: 0, y: 0)",
      'line L [Guide_Line] = segment(start: A, end: A)'
    ].join("\n");
    const line = source.split("\n")[5]!;
    const links = definitionFor(source, 5, line.indexOf("Guide_Line") + 2);
    expect(links?.[0]?.originSelectionRange).toMatchObject({
      start: { line: 5, character: line.indexOf('Guide_Line') },
      end: { line: 5, character: line.indexOf('Guide_Line') + 'Guide_Line'.length }
    });
    expect(links?.[0]?.targetSelectionRange).toMatchObject({
      start: { line: 1, character: "style ".length },
      end: { line: 1, character: "style ".length + 'Guide_Line'.length }
    });
  });

  it("uses the file-scoped selector", () => {
    expect(nuiDefinitionSelector).toEqual({ language: "nui", scheme: "file" });
  });

  it("projects an exact reference and declaration into one same-document DefinitionLink", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = offset(from: A, dx: 1, dy: 0)"
    ].join("\n");
    const referenceLine = source.split("\n")[2]!;
    const links = definitionFor(source, 2, referenceLine.indexOf("A") + "A".length);
    if (!links?.[0]) throw new Error("expected a definition link");
    const link = links[0];

    expect(links).toHaveLength(1);
    expect(link.originSelectionRange).toMatchObject({
      start: { line: 2, character: referenceLine.indexOf("A") },
      end: { line: 2, character: referenceLine.indexOf("A") + 1 }
    });
    expect(link.targetUri.toString()).toBe("file:///tmp/pattern.nui");
    expect(link.targetSelectionRange).toMatchObject({
      start: { line: 1, character: "point ".length },
      end: { line: 1, character: "point A".length }
    });
    expect(link.targetRange).toMatchObject({
      start: { line: 1, character: 0 },
      end: { line: 1, character: source.split("\n")[1]!.length }
    });
  });

  it("keeps UTF-16 ranges exact for CRLF, Japanese identifiers, and an earlier surrogate pair", () => {
    const normalized = [
      "nui 1",
      "// 😀",
      "point 前身頃 = coordinate(x: 0, y: 0)",
      "point 使用 = offset(from: 前身頃, dx: 1, dy: 0)"
    ].join("\n");
    const source = normalized.replace(/\n/g, "\r\n");
    const referenceLine = normalized.split("\n")[3]!;
    const referenceStart = referenceLine.indexOf("前身頃");
    const links = definitionFor(source, 3, referenceStart + "前身頃".length);
    if (!links?.[0]) throw new Error("expected a definition link");
    const link = links[0];

    expect(links).toHaveLength(1);
    expect(link.originSelectionRange).toMatchObject({
      start: { line: 3, character: referenceStart },
      end: { line: 3, character: referenceStart + "前身頃".length }
    });
    expect(link.targetSelectionRange).toMatchObject({
      start: { line: 2, character: "point ".length },
      end: { line: 2, character: "point 前身頃".length }
    });
    expect(link.targetRange).toMatchObject({
      start: { line: 2, character: 0 },
      end: { line: 2, character: normalized.split("\n")[2]!.length }
    });
  });

  it("follows typed binding shadowing through the semantic identity", () => {
    const source = [
      "nui 1",
      "const value: number = 1",
      "group Inner {",
      "  const value: number = 2",
      "  const result: number = value",
      "}"
    ].join("\n");
    const referenceLine = source.split("\n")[4]!;
    const links = definitionFor(source, 4, referenceLine.indexOf("value") + "value".length);

    expect(links).toHaveLength(1);
    expect(links?.[0]?.targetSelectionRange).toMatchObject({
      start: { line: 3, character: "  const ".length },
      end: { line: 3, character: "  const value".length }
    });
  });

  it("projects a qualified reference to the resolved Module export declaration", () => {
    const source = [
      "nui 1",
      "module Producer() {",
      "  point Public = coordinate(x: 0, y: 0)",
      "  export { Public: Public }",
      "}",
      "instance Source = Producer()",
      "point Use = offset(from: Source.Public, dx: 1, dy: 0)"
    ].join("\n");
    const referenceLine = source.split("\n")[6]!;
    const memberOffset = referenceLine.indexOf("Public");
    const links = definitionFor(source, 6, memberOffset + "Public".length, undefined, true);

    expect(links).toHaveLength(1);
    expect(links?.[0]?.originSelectionRange).toMatchObject({
      start: { line: 6, character: memberOffset },
      end: { line: 6, character: memberOffset + "Public".length }
    });
    expect(links?.[0]?.targetSelectionRange).toMatchObject({
      start: { line: 3, character: "  export { ".length },
      end: { line: 3, character: "  export { Public".length }
    });
  });

  it("routes a non-public group/extract property reference through the single-document session query", async () => {
    const source = [
      "nui 1",
      "group face {",
      "  line original = segment(start: (0,0), end: (80,0))",
      "  extract Extract(source: original, parts: [side_line: start..end])",
      "}",
      "line Use = segment(start: face::Extract.side_line#start, end: (100,0))"
    ].join("\n");
    const host = createVscodeModuleMultiDocumentHost();
    const hostDefinition = vi.spyOn(host, "provideDefinition");
    definitionProviderMocks.multiDocumentHost = host;
    const session = createLanguageAnalysisSession(source, { stagedRootScalarReferenceRoles: true });
    const definition = vi.spyOn(session, "definition");
    const provider = createNuiDefinitionProvider(() => session);
    const document = documentFor(source);
    definitionProviderMocks.textDocuments = [document];
    const referenceLine = source.split("\n")[5]!;
    const position = new vscode.Position(5, referenceLine.indexOf("#start") + 2);
    host.start();
    let links: vscode.DefinitionLink[] | undefined;
    let hostResult: Awaited<ReturnType<typeof host.provideDefinition>>;
    try {
      links = await provider.provideDefinition(
        document as vscode.TextDocument,
        position,
        undefined as never
      ) as vscode.DefinitionLink[] | undefined;
      const result = hostDefinition.mock.results[0]?.value as Promise<Awaited<ReturnType<typeof host.provideDefinition>>> | undefined;
      if (!result) throw new Error("expected the real multi-document host to receive the definition query");
      hostResult = await result;
    } finally {
      host.dispose();
    }
    const declarationLine = source.split("\n")[3]!;
    const memberStart = declarationLine.indexOf("side_line:");

    expect(hostDefinition).toHaveBeenCalledWith(document, position);
    expect(hostResult).toEqual({ handled: false });
    expect(definition).toHaveBeenCalledWith(document.offsetAt(position));
    expect(links).toHaveLength(1);
    expect(links?.[0]?.targetUri.toString()).toBe("file:///tmp/pattern.nui");
    expect(links?.[0]?.originSelectionRange).toMatchObject({
      start: { line: 5, character: referenceLine.indexOf("#start") + 1 },
      end: { line: 5, character: referenceLine.indexOf("#start") + 1 + "start".length }
    });
    expect(links?.[0]?.targetSelectionRange).toMatchObject({
      start: { line: 3, character: memberStart },
      end: { line: 3, character: memberStart + "side_line".length }
    });
    expect(links?.[0]?.targetRange).toMatchObject({
      start: { line: 3, character: 0 },
      end: { line: 3, character: declarationLine.length }
    });
  });

  it("projects a Module callee to its declaration", () => {
    const source = [
      "nui 1",
      "module Measure(width: number) {",
      "}",
      "instance Call = Measure(width: 10)"
    ].join("\n");
    const referenceLine = source.split("\n")[3]!;
    const calleeOffset = referenceLine.indexOf("Measure");
    const links = definitionFor(source, 3, calleeOffset + "Measure".length);

    expect(links).toHaveLength(1);
    expect(links?.[0]?.targetSelectionRange).toMatchObject({
      start: { line: 1, character: "module ".length },
      end: { line: 1, character: "module Measure".length }
    });
  });

  it("returns undefined for unresolved and ambiguous references", () => {
    const unresolved = [
      "nui 1",
      "point B = offset(from: Missing, dx: 1, dy: 0)"
    ].join("\n");
    const unresolvedLine = unresolved.split("\n")[1]!;
    expect(definitionFor(
      unresolved,
      1,
      unresolvedLine.indexOf("Missing") + "Missing".length
    )).toBeUndefined();

    const ambiguous = [
      "nui 1",
      "group One {",
      "  point Same = coordinate(x: 0, y: 0)",
      "}",
      "group Two {",
      "  point Same = coordinate(x: 1, y: 0)",
      "}",
      "point Use = offset(from: Same, dx: 1, dy: 0)"
    ].join("\n");
    const ambiguousLine = ambiguous.split("\n")[7]!;
    expect(definitionFor(
      ambiguous,
      7,
      ambiguousLine.indexOf("Same") + "Same".length
    )).toBeUndefined();
  });

  it("does not jump to a last-good declaration after the current source becomes fatal", () => {
    const initialSource = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = offset(from: A, dx: 1, dy: 0)"
    ].join("\n");
    const fatalSource = "nui 1\npoint B = offset(from: A, dx: 1, dy: 0";
    const session = createLanguageAnalysisSession(initialSource);
    session.replaceSource(fatalSource);
    const provider = createNuiDefinitionProvider(() => session);
    const referenceLine = fatalSource.split("\n")[1]!;
    const links = provider.provideDefinition(
      documentFor(fatalSource) as vscode.TextDocument,
      new vscode.Position(1, referenceLine.indexOf("A") + "A".length),
      undefined as never
    ) as vscode.DefinitionLink[] | undefined;

    expect(links).toBeUndefined();
  });

  it("#2208 does not reuse the Module export target after its live reference token changes", () => {
    const reference = "const Read: number = I.Public";
    const before = [
      "nui 1",
      "module M(width: number) {",
      "  const Public: number = width",
      "  export { Public: Public }",
      "}",
      "instance I = M(width: 10)",
      reference
    ].join("\n");
    const after = before.replace("I.Public", "I.Replaced");
    const session = createLanguageAnalysisSession(before, { stagedRootScalarReferenceRoles: true });
    const provider = createNuiDefinitionProvider(() => session);
    const find = (source: string, column: number) => provider.provideDefinition(
      documentFor(source) as vscode.TextDocument,
      new vscode.Position(6, column),
      undefined as never
    ) as vscode.DefinitionLink[] | undefined;

    const initial = find(before, reference.length);
    expect(initial).toHaveLength(1);
    expect(initial?.[0]?.targetSelectionRange).toMatchObject({
      start: { line: 3, character: 11 },
      end: { line: 3, character: 17 }
    });
    expect(find(after, reference.length + 2)).toBeUndefined();
    expect(session.getSource()).toBe(after);
  });

  it("#2208 does not reuse the Module geometry export after its live member is replaced", () => {
    const reference = "point X = offset(from: I.Public, dx: 1, dy: 0)";
    const before = [
      "nui 1",
      "module M() {",
      "  point Public = coordinate(x: 0, y: 0)",
      "  export { Public: Public }",
      "}",
      "instance I = M()",
      reference
    ].join("\n");
    const after = before.replace("I.Public", "I.Replaced");
    const member = reference.indexOf("Public");
    const session = createLanguageAnalysisSession(before, { stagedRootScalarReferenceRoles: true });
    const provider = createNuiDefinitionProvider(() => session);
    const find = (source: string, token: string, dirty: boolean) => provider.provideDefinition(
      { ...documentFor(source), version: dirty ? 2 : 1, isDirty: dirty } as vscode.TextDocument,
      new vscode.Position(6, member + token.length),
      undefined as never
    ) as vscode.DefinitionLink[] | undefined;

    const initial = find(before, "Public", false);
    expect(initial).toHaveLength(1);
    expect(initial?.[0]).toMatchObject({
      originSelectionRange: {
        start: { line: 6, character: member },
        end: { line: 6, character: member + "Public".length }
      },
      targetSelectionRange: {
        start: { line: 3, character: "  export { ".length },
        end: { line: 3, character: "  export { Public".length }
      }
    });
    const sameCaret = find(before, "P", false);
    expect(sameCaret).toHaveLength(1);
    expect(sameCaret?.[0]?.targetSelectionRange).toEqual(initial?.[0]?.targetSelectionRange);
    expect(find(after, "R", true)).toBeUndefined();
    expect(find(after, "Replaced", true)).toBeUndefined();
    expect(session.getSource()).toBe(after);
  });

  it("synchronizes the session from the current TextDocument before querying", () => {
    const initialSource = "nui 1\npoint A = coordinate(x: 0, y: 0)";
    const currentSource = [
      "nui 1",
      "point B = coordinate(x: 0, y: 0)",
      "point C = offset(from: B, dx: 1, dy: 0)"
    ].join("\n");
    const session = createLanguageAnalysisSession(initialSource);
    const document = documentFor(currentSource);
    const provider = createNuiDefinitionProvider(() => session);
    const referenceLine = currentSource.split("\n")[2]!;
    const links = provider.provideDefinition(
      document as vscode.TextDocument,
      new vscode.Position(2, referenceLine.indexOf("B") + "B".length),
      undefined as never
    ) as vscode.DefinitionLink[] | undefined;

    expect(session.getSource()).toBe(currentSource);
    expect(links).toHaveLength(1);
    expect(links?.[0]?.targetSelectionRange).toMatchObject({
      start: { line: 1, character: "point ".length },
      end: { line: 1, character: "point B".length }
    });
  });

  it("returns no definition for declarations and unsupported documents", () => {
    const source = "nui 1\npoint A = coordinate(x: 0, y: 0)";
    const declaration = definitionFor(source, 1, "point ".length + 1);
    const unsupported = definitionFor(
      source,
      1,
      "point ".length + 1,
      documentFor(source, "/tmp/pattern.txt", "file")
    );
    const untitled = definitionFor(
      source,
      1,
      "point ".length + 1,
      documentFor(source, "/tmp/pattern.nui", "untitled")
    );

    expect(declaration).toBeUndefined();
    expect(unsupported).toBeUndefined();
    expect(untitled).toBeUndefined();
  });

  it("#2257 navigates a public Layer to its slot and the typed RHS to the backing Layer", () => {
    const lines = [
      "nui 1", "// 🧵", "module Piece() {", "  layer 縫い目",
      "  line 縫い目 = segment(start: (0, 0), end: (3, 4))",
      "  line Stitch in 縫い目 = segment(start: (0, 0), end: (1, 2))",
      "  export { layer seam: layer 縫い目, edge: 縫い目 } // retained", "}",
      "group Pieces {", "  instance A = Piece()", "  instance B = Piece()", "}",
      "layout L {", "  place Pieces(at: (10, 10))", "}",
      "svg One(layout: L, layers: [Pieces::A.seam])",
      "svg Two(layout: L, layers: [Pieces::B.seam])"
    ];
    const source = lines.join("\r\n");
    const use = lines[15]!.indexOf(".seam") + 1;
    const slot = lines[6]!.indexOf("seam");
    const typedTarget = lines[6]!.indexOf("縫い目");
    const backing = definitionFor(source, 6, typedTarget + 1);
    const external = definitionFor(source, 15, use + 1);
    expect(external).toHaveLength(1);
    expect(external?.[0]).toMatchObject({
      originSelectionRange: { start: { line: 15, character: use }, end: { line: 15, character: use + 4 } },
      targetSelectionRange: { start: { line: 6, character: slot }, end: { line: 6, character: slot + 4 } }
    });
    expect(backing).toHaveLength(1);
    expect(backing?.[0]?.targetSelectionRange).toMatchObject({
      start: { line: 3, character: 8 }, end: { line: 3, character: 11 }
    });
    const drawable = definitionFor(source, 6, lines[6]!.lastIndexOf("縫い目") + 1);
    expect(drawable?.[0]?.targetSelectionRange).toMatchObject({
      start: { line: 4, character: 7 }, end: { line: 4, character: 10 }
    });
  });
});
