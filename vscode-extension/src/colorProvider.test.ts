import { describe, expect, it, vi } from "vitest";

vi.mock("vscode", () => {
  class Position {
    constructor(public readonly line: number, public readonly character: number) {}
  }
  class Range {
    constructor(public readonly start: Position, public readonly end: Position) {}
  }
  class Color {
    constructor(
      public readonly red: number,
      public readonly green: number,
      public readonly blue: number,
      public readonly alpha: number
    ) {}
  }
  class ColorInformation {
    constructor(public readonly range: Range, public readonly color: Color) {}
  }
  class ColorPresentation {
    textEdit?: TextEdit;

    constructor(public readonly label: string) {}
  }
  class TextEdit {
    constructor(public readonly range: Range, public readonly newText: string) {}

    static replace(range: Range, newText: string) {
      return new TextEdit(range, newText);
    }
  }
  return { Position, Range, Color, ColorInformation, ColorPresentation, TextEdit };
// @ts-expect-error Vitest's runtime supports the virtual-module options used here.
}, { virtual: true });

import * as vscode from "vscode";
import { LEGACY_CANVAS_THEME } from "../../src/components/canvasTheme";
import { createLanguageAnalysisSession } from "./languageAnalysisSession";
import { createNuiColorProvider } from "./colorProvider";

const token: vscode.CancellationToken = {
  isCancellationRequested: false,
  onCancellationRequested: () => ({ dispose: () => undefined })
};

const documentFor = (initialSource: string, fileName = "/tmp/guide.nui") => {
  let source = initialSource;
  const positionAt = (offset: number) => {
    const before = source.slice(0, offset);
    const line = before.split("\n").length - 1;
    return new vscode.Position(line, before.length - (before.lastIndexOf("\n") + 1));
  };
  const offsetAt = (position: vscode.Position) => {
    const lines = source.split("\n");
    return lines.slice(0, position.line).reduce((total, line) => total + line.length + 1, 0) + position.character;
  };
  const document = {
    uri: { scheme: "file", toString: () => `file://${fileName}` },
    fileName,
    getText: () => source,
    positionAt,
    offsetAt,
    version: 1,
    setSourceText: (nextSource: string) => {
      source = nextSource;
      document.version += 1;
    }
  };
  return document as unknown as vscode.TextDocument & { setSourceText: (nextSource: string) => void; version: number };
};

describe("VS Code fixed-color provider", () => {
  it("#2789 displays direct record default colors and edits just the chosen quoted token", () => {
    const source = "\uFEFF" + [
      "nui 1",
      'const Same: string = "#000000"',
      'record Theme(accent: string = "#aAbBcC")',
      "export record Colors(",
      '  face: string = "#000000",',
      '  rim: string = "#000000", // another literal, same RGB',
      '  caption: string = "color #000000",',
      '  short: string = "#FFF",',
      '  invalid: string = "#FAZ000",',
      ")",
      "// #112233"
    ].join("\r\n");
    const doc = documentFor(source);
    const session = createLanguageAnalysisSession(source);
    const provider = createNuiColorProvider(() => session);
    const colors = provider.provideDocumentColors(doc, token) as vscode.ColorInformation[];
    expect(colors.map(({ range, color }) => [
      range.start.line, source.slice(doc.offsetAt(range.start), doc.offsetAt(range.end)), color
    ])).toEqual([
      [1, "#000000", new vscode.Color(0, 0, 0, 1)],
      [2, "#aAbBcC", new vscode.Color(170 / 255, 187 / 255, 204 / 255, 1)],
      [4, "#000000", new vscode.Color(0, 0, 0, 1)],
      [5, "#000000", new vscode.Color(0, 0, 0, 1)]
    ]);
    const context = { document: doc, range: colors[2]!.range };
    const picked = new vscode.Color(1, 0, 128 / 255, 0.5);
    const options = provider.provideColorPresentations(picked, context, token) as vscode.ColorPresentation[];
    expect(options).toHaveLength(1);
    const edit = options[0]!.textEdit!;
    const updated = source.slice(0, doc.offsetAt(edit.range.start)) + edit.newText + source.slice(doc.offsetAt(edit.range.end));
    expect(updated).toBe(source.replace('face: string = "#000000"', 'face: string = "#ff0080"'));
    doc.setSourceText(updated);
    expect((provider.provideDocumentColors(doc, token) as vscode.ColorInformation[])[2]?.color)
      .toEqual(new vscode.Color(1, 0, 128 / 255, 1));
    expect(session.fixedColors()).toEqual([]);
    doc.setSourceText(updated.replace('face: string = "#ff0080"', 'face: string = "#ff0"'));
    expect(provider.provideColorPresentations(picked, context, token)).toEqual([]);
  });

  it("#2789 excludes nonliteral defaults, constructor arguments, and illegal nested records", () => {
    const source = [
      "nui 1",
      "module Palette() {",
      '  const Tone: string = "#ff00ff"',
      "  export { Tone }",
      "}",
      "instance P = Palette()",
      'export record Colors(face: string = "#000000", rim: string = P.Tone)',
      'const Override: Colors = Colors(face: "#123456")'
    ].join("\n");
    const doc = documentFor(source);
    const session = createLanguageAnalysisSession(source);
    const provider = createNuiColorProvider(() => session);
    const read = () => (provider.provideDocumentColors(doc, token) as vscode.ColorInformation[]).map(({ range }) =>
      doc.getText().slice(doc.offsetAt(range.start), doc.offsetAt(range.end)));
    expect(read()).toEqual(["#ff00ff", "#000000"]);
    doc.setSourceText(source + '\n' + [
      "namespace Part {",
      '  record Illegal(face: string = "#abcdef")',
      "}"
    ].join("\n"));
    expect(read()).toEqual(["#ff00ff", "#000000"]);
  });

  it("#2254 edits the shared string swatch in CRLF/BOM Source without changing its Style references", () => {
    const source = "\uFEFF" + [
      "nui 1",
      'const Bright: string = "#D0FBB2"',
      "namespace Part {",
      '  const Dark: string = "#6f2F00"',
      "}",
      "style Fill {",
      "  fill: Bright,",
      "}",
      "style Ink {",
      "  color: Bright,",
      "}"
    ].join("\r\n");
    const document = documentFor(source);
    const session = createLanguageAnalysisSession(source);
    const provider = createNuiColorProvider(() => session);
    const colors = provider.provideDocumentColors(document, token) as vscode.ColorInformation[];
    expect(colors.map(({ range, color }) => [
      source.slice(document.offsetAt(range.start), document.offsetAt(range.end)), color.red, color.green, color.blue, color.alpha
    ])).toEqual([["#D0FBB2", 208 / 255, 251 / 255, 178 / 255, 1], ["#6f2F00", 111 / 255, 47 / 255, 0, 1]]);
    const presentations = provider.provideColorPresentations(new vscode.Color(0, 128 / 255, 1, 0.25), {
      document, range: colors[0]!.range
    }, token) as vscode.ColorPresentation[];
    expect(presentations.map(presentation => presentation.label)).toEqual(["#0080ff"]);
    const edit = presentations[0]!.textEdit!;
    const updated = source.slice(0, document.offsetAt(edit.range.start)) + edit.newText +
      source.slice(document.offsetAt(edit.range.end));
    expect(updated).toBe(source.replace('"#D0FBB2"', '"#0080ff"'));
    document.setSourceText(updated);
    const next = provider.provideDocumentColors(document, token) as vscode.ColorInformation[];
    expect(next.map(({ range, color }) => ({
      hex: updated.slice(document.offsetAt(range.start), document.offsetAt(range.end)),
      color
    }))).toEqual([
      { hex: "#0080ff", color: new vscode.Color(0, 128 / 255, 1, 1) },
      { hex: "#6f2F00", color: new vscode.Color(111 / 255, 47 / 255, 0, 1) }
    ]);
    expect(session.fixedColors().map(({ hex }) => hex)).toEqual(["#0080ff"]);
  });

  it("projects independent exact style fixed colors through CRLF source offsets", () => {
    const source = [
      "nui 1",
      "style Guide {",
      "  color: #0a10ff",
      "}",
      "style Accent {",
      "  color: #ff8000",
      "}",
      "style Theme {",
      "  color: accent",
      "}"
    ].join("\r\n");
    const session = createLanguageAnalysisSession(source);
    const provider = createNuiColorProvider(() => session);

    const colors = provider.provideDocumentColors(documentFor(source), token) as vscode.ColorInformation[];

    expect(colors).toHaveLength(2);
    expect(colors[0]).toMatchObject({
      range: {
        start: { line: 2, character: "  color: ".length },
        end: { line: 2, character: "  color: #0a10ff".length }
      },
      color: { red: 10 / 255, green: 16 / 255, blue: 1, alpha: 1 }
    });
    expect(colors[1]).toMatchObject({
      range: {
        start: { line: 5, character: "  color: ".length },
        end: { line: 5, character: "  color: #ff8000".length }
      },
      color: { red: 1, green: 128 / 255, blue: 0, alpha: 1 }
    });
  });

  it("keeps fixed colors without a current Canvas theme and appends all current theme roles when available", () => {
    const source = [
      "nui 1",
      "style Fixed {",
      "  color: #0a10ff",
      "}",
      "style Foreground {",
      "  color: foreground",
      "}",
      "style Muted {",
      "  color: muted",
      "}",
      "style Accent {",
      "  color: accent",
      "}",
      "style Info {",
      "  color: info",
      "}",
      "style Warning {",
      "  color: warning",
      "}",
      "style Error {",
      "  color: error",
      "}"
    ].join("\n");
    const document = documentFor(source);
    const session = createLanguageAnalysisSession(source);
    const withoutTheme = createNuiColorProvider(() => session, () => null);
    expect(withoutTheme.provideDocumentColors(document, token)).toHaveLength(1);

    const theme = {
      ...LEGACY_CANVAS_THEME,
      foreground: "#010203",
      muted: "#111213",
      accent: "rgb(12 34 56 / 50%)",
      info: "#202122",
      warning: "#303132",
      error: "#404142"
    };
    const withTheme = createNuiColorProvider(() => session, () => theme);
    const colors = withTheme.provideDocumentColors(document, token) as vscode.ColorInformation[];

    expect(colors).toHaveLength(7);
    expect(colors.slice(1).map((entry) => entry.color)).toEqual([
      { red: 1 / 255, green: 2 / 255, blue: 3 / 255, alpha: 1 },
      { red: 17 / 255, green: 18 / 255, blue: 19 / 255, alpha: 1 },
      { red: 12 / 255, green: 34 / 255, blue: 56 / 255, alpha: 0.5 },
      { red: 32 / 255, green: 33 / 255, blue: 34 / 255, alpha: 1 },
      { red: 48 / 255, green: 49 / 255, blue: 50 / 255, alpha: 1 },
      { red: 64 / 255, green: 65 / 255, blue: 66 / 255, alpha: 1 }
    ]);
    expect(colors.slice(1).map(({ range }) => source.slice(
      document.offsetAt(range.start),
      document.offsetAt(range.end)
    ))).toEqual(["foreground", "muted", "accent", "info", "warning", "error"]);
  });

  it("converts the exact current theme-role color to a canonical fixed-color edit", () => {
    const source = ["nui 1", "style Guide {", "  color: accent", "}"].join("\n");
    const document = documentFor(source);
    const session = createLanguageAnalysisSession(source);
    const provider = createNuiColorProvider(() => session, () => ({
      ...LEGACY_CANVAS_THEME,
      accent: "#123456"
    }));
    const start = source.indexOf("accent");
    const range = new vscode.Range(document.positionAt(start), document.positionAt(start + "accent".length));

    const presentations = provider.provideColorPresentations(new vscode.Color(0x12 / 255, 0x34 / 255, 0x56 / 255, 1), {
      document,
      range
    }, token);

    expect(presentations).toEqual([expect.objectContaining({
      label: "#123456",
      textEdit: expect.objectContaining({ range, newText: "#123456" })
    })]);
  });

  it("uses the picker-selected RGB as the authored fixed color on every presentation", () => {
    const source = ["nui 1", "style Guide {", "  color: accent", "}"].join("\n");
    const document = documentFor(source);
    const session = createLanguageAnalysisSession(source);
    const provider = createNuiColorProvider(() => session);
    const start = source.indexOf("accent");
    const range = new vscode.Range(document.positionAt(start), document.positionAt(start + "accent".length));
    const context = { document, range };

    const first = provider.provideColorPresentations(new vscode.Color(1, 0, 0, 1), context, token);
    const second = provider.provideColorPresentations(new vscode.Color(0, 1, 0, 1), context, token);

    expect(first).toEqual([expect.objectContaining({
      label: "#ff0000",
      textEdit: expect.objectContaining({ range, newText: "#ff0000" })
    })]);
    expect(second).toEqual([expect.objectContaining({
      label: "#00ff00",
      textEdit: expect.objectContaining({ range, newText: "#00ff00" })
    })]);
    expect(document.getText()).toBe(source);
  });

  it("uses the same canonical fixed-color serialization for semantic picker edits", () => {
    const source = ["nui 1", "style Guide {", "  color: accent", "}"].join("\n");
    const document = documentFor(source);
    const session = createLanguageAnalysisSession(source);
    const provider = createNuiColorProvider(() => session);
    const start = source.indexOf("accent");
    const range = new vscode.Range(document.positionAt(start), document.positionAt(start + "accent".length));
    const context = { document, range };

    const presentations = provider.provideColorPresentations(
      new vscode.Color(18 / 255, 52 / 255, 86 / 255, 0.5),
      context, token
    );

    expect(presentations).toEqual([expect.objectContaining({
      label: "#123456",
      textEdit: expect.objectContaining({ range, newText: "#123456" })
    })]);
  });

  it("fails closed for a missing current theme, stale range, and source mutation", () => {
    const source = ["nui 1", "style Guide {", "  color: accent", "}"].join("\n");
    const document = documentFor(source);
    const session = createLanguageAnalysisSession(source);
    let theme: typeof LEGACY_CANVAS_THEME | null = null;
    const provider = createNuiColorProvider(() => session, () => theme);
    const start = source.indexOf("accent");
    const range = new vscode.Range(document.positionAt(start), document.positionAt(start + "accent".length));

    expect(provider.provideColorPresentations(new vscode.Color(1, 0, 0, 1), {
      document,
      range
    }, token)).toEqual([expect.objectContaining({ label: "#ff0000" })]);
    theme = LEGACY_CANVAS_THEME;
    const staleRange = new vscode.Range(document.positionAt(start - 1), document.positionAt(start + "accent".length));
    expect(provider.provideColorPresentations(new vscode.Color(1, 0, 0, 1), {
      document,
      range: staleRange
    }, token)).toEqual([]);

    const originalSnapshot = session.themeRoleColors.bind(session);
    vi.spyOn(session, "themeRoleColors").mockImplementation(() => {
      document.setSourceText(source.replace("accent", "warning"));
      return originalSnapshot();
    });
    expect(provider.provideColorPresentations(new vscode.Color(1, 0, 0, 1), {
      document,
      range
    }, token)).toEqual([]);
  });

  it("offers one canonical token-only edit after revalidating the exact current range", () => {
    const source = ["nui 1", "style Guide {", "  color: #0a10ff", "}"].join("\n");
    const document = documentFor(source);
    const provider = createNuiColorProvider(() => createLanguageAnalysisSession(source));
    const start = source.indexOf("#0a10ff");
    const range = new vscode.Range(document.positionAt(start), document.positionAt(start + "#0a10ff".length));

    const presentations = provider.provideColorPresentations(
      new vscode.Color(1.2, 0.5, -0.1, 0.25),
      { document, range }, token
    );

    expect(presentations).toEqual([expect.objectContaining({
      label: "#ff8000",
      textEdit: expect.objectContaining({ range, newText: "#ff8000" })
    })]);
  });

  it("rejects a stale presentation range, source change, and unsupported document", () => {
    const source = ["nui 1", "style Guide {", "  color: #0a10ff", "}"].join("\n");
    const document = documentFor(source);
    const session = createLanguageAnalysisSession(source);
    const provider = createNuiColorProvider(() => session);
    const start = source.indexOf("#0a10ff");
    const range = new vscode.Range(document.positionAt(start), document.positionAt(start + "#0a10ff".length));
    const staleRange = new vscode.Range(document.positionAt(start + 1), document.positionAt(start + "#0a10ff".length));

    expect(provider.provideColorPresentations(new vscode.Color(1, 0, 0, 1), {
      document,
      range: staleRange
    }, token)).toEqual([]);

    const originalSnapshot = session.sourceColorSwatches.bind(session);
    vi.spyOn(session, "sourceColorSwatches").mockImplementation(() => {
      document.setSourceText(source.replace("#0a10ff", "#00ff00"));
      return originalSnapshot();
    });
    expect(provider.provideColorPresentations(new vscode.Color(1, 0, 0, 1), {
      document,
      range
    }, token)).toEqual([]);

    const unsupported = documentFor(source, "/tmp/guide.txt");
    expect(provider.provideDocumentColors(unsupported, token)).toEqual([]);
    expect(provider.provideColorPresentations(new vscode.Color(1, 0, 0, 1), {
      document: unsupported,
      range
    }, token)).toEqual([]);
  });
});
