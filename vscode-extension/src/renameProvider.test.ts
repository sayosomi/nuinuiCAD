import { describe, expect, it, vi } from "vitest";

vi.mock("vscode", () => {
  class Position {
    constructor(public readonly line: number, public readonly character: number) {}
  }
  class Range {
    constructor(public readonly start: Position, public readonly end: Position) {}
  }
  class WorkspaceEdit {
    readonly edits: Array<{ uri: unknown; range: Range; newText: string }> = [];

    replace(uri: unknown, range: Range, newText: string): void {
      this.edits.push({ uri, range, newText });
    }
  }
  return { Position, Range, WorkspaceEdit };
// @ts-expect-error Vitest's runtime supports the virtual-module options used here.
}, { virtual: true });

import * as vscode from "vscode";
import { evaluateElements } from "../../src/geometry/evaluate";
import { buildEvaluationOptions } from "../../src/geometry/productionEvaluationContext";
import { compileDslDocument, createDslSemanticOccurrenceIndex, parseDslSnapshot } from "@nuinuicad/nui-language";
import { createLanguageAnalysisSession, currentCompiledSemanticSnapshotFor } from "./languageAnalysisSession";
import {
  createNuiRenameProvider,
  renameRejectionMessage
} from "./renameProvider";

type TestDocument = {
  fileName: string;
  version: number;
  uri: { scheme: string; toString: () => string };
  getText: () => string;
  offsetAt: (position: vscode.Position) => number;
  positionAt: (offset: number) => vscode.Position;
  setSourceText: (text: string) => void;
  onGetText?: () => void;
};

type TestWorkspaceEdit = {
  edits: Array<{ uri: unknown; range: vscode.Range; newText: string }>;
};

type QualifiedProviderRenameCase = {
  label: string;
  source: string;
  expectedSource: string;
  oldName: string;
  newName: string;
  sourceReference: string;
  expectedReference: string;
};

const qualifiedProviderRenameCases: readonly QualifiedProviderRenameCase[] = [
  {
    label: "A group-qualified reference",
    source: [
      "nui 1",
      "namespace Front {",
      "  const dart_close_angle: number = 15",
      "}",
      "const outside_angle: number = Front::dart_close_angle + 30"
    ].join("\n"),
    expectedSource: [
      "nui 1",
      "namespace Front {",
      "  const chest_dart_angle: number = 15",
      "}",
      "const outside_angle: number = Front::chest_dart_angle + 30"
    ].join("\n"),
    oldName: "dart_close_angle",
    newName: "chest_dart_angle",
    sourceReference: "Front::dart_close_angle",
    expectedReference: "Front::chest_dart_angle"
  },
  {
    label: "B absolute root without a shadow",
    source: [
      "nui 1",
      "const dart_close_angle: number = 15",
      "namespace Inside {",
      "  const outside_angle: number = ::dart_close_angle + 30",
      "}"
    ].join("\n"),
    expectedSource: [
      "nui 1",
      "const chest_dart_angle: number = 15",
      "namespace Inside {",
      "  const outside_angle: number = ::chest_dart_angle + 30",
      "}"
    ].join("\n"),
    oldName: "dart_close_angle",
    newName: "chest_dart_angle",
    sourceReference: "::dart_close_angle",
    expectedReference: "::chest_dart_angle"
  },
  {
    label: "C absolute root with a same-named group shadow",
    source: [
      "nui 1",
      "const dart_close_angle: number = 15",
      "namespace Inside {",
      "  const chest_dart_angle: number = 99",
      "  const outside_angle: number = ::dart_close_angle + 30",
      "}"
    ].join("\n"),
    expectedSource: [
      "nui 1",
      "const chest_dart_angle: number = 15",
      "namespace Inside {",
      "  const chest_dart_angle: number = 99",
      "  const outside_angle: number = ::chest_dart_angle + 30",
      "}"
    ].join("\n"),
    oldName: "dart_close_angle",
    newName: "chest_dart_angle",
    sourceReference: "::dart_close_angle",
    expectedReference: "::chest_dart_angle"
  },
  {
    label: "C renamed to test",
    source: [
      "nui 1",
      "const dart_close_angle: number = 15",
      "namespace Inside {",
      "  const chest_dart_angle: number = 99",
      "  const outside_angle: number = ::dart_close_angle + 30",
      "}"
    ].join("\n"),
    expectedSource: [
      "nui 1",
      "const test: number = 15",
      "namespace Inside {",
      "  const chest_dart_angle: number = 99",
      "  const outside_angle: number = ::test + 30",
      "}"
    ].join("\n"),
    oldName: "dart_close_angle",
    newName: "test",
    sourceReference: "::dart_close_angle",
    expectedReference: "::test"
  }
];

const unrelatedModuleSource = [
  "module Unrelated() {",
  "  const marker: number = 1",
  "  export { marker: marker }",
  "}"
].join("\n");

const qualifiedProviderRenameCasesWithModule = qualifiedProviderRenameCases.map((testCase) => ({
  ...testCase,
  label: `${testCase.label} with unrelated Module`,
  source: testCase.source.replace("nui 1\n", `nui 1\n${unrelatedModuleSource}\n`),
  expectedSource: testCase.expectedSource.replace("nui 1\n", `nui 1\n${unrelatedModuleSource}\n`)
}));

const documentFor = (
  initialSource: string,
  fileName = "/tmp/pattern.nui",
  scheme = "file"
): TestDocument => {
  let source = initialSource;
  const document: TestDocument = {
    fileName,
    version: 1,
    uri: { scheme, toString: () => `${scheme}://${fileName}` },
    getText: () => {
      document.onGetText?.();
      return source;
    },
    offsetAt: (position) => {
      const starts = lineStartsFor(source);
      const line = Math.min(Math.max(position.line, 0), starts.length - 1);
      const lineEnd = line + 1 < starts.length ? starts[line + 1]! - 1 : source.length;
      const character = Math.min(Math.max(position.character, 0), lineEnd - starts[line]!);
      return starts[line]! + character;
    },
    positionAt: (offset) => {
      const starts = lineStartsFor(source);
      const clampedOffset = Math.min(Math.max(offset, 0), source.length);
      let line = 0;
      while (line + 1 < starts.length && starts[line + 1]! <= clampedOffset) line += 1;
      return new vscode.Position(line, clampedOffset - starts[line]!);
    },
    setSourceText: (nextSource) => { source = nextSource; }
  };
  return document;
};

const lineStartsFor = (source: string): number[] => {
  const starts = [0];
  for (let index = 0; index < source.length; index += 1) {
    if (source[index] === "\n") starts.push(index + 1);
  }
  return starts;
};

const positionAtText = (document: TestDocument, source: string, token: string, offset = 0): vscode.Position =>
  document.positionAt(source.indexOf(token) + offset);

const providerFor = (source: string, document: TestDocument = documentFor(source), authored?: true) => {
  const session = createLanguageAnalysisSession(source, { stagedRootScalarReferenceRoles: authored });
  return { document, provider: createNuiRenameProvider(() => session), session };
};

const prepareAt = (provider: vscode.RenameProvider, document: TestDocument, position: vscode.Position) =>
  provider.prepareRename!(document as unknown as vscode.TextDocument, position, undefined as never);

const editsAt = (
  provider: vscode.RenameProvider,
  document: TestDocument,
  position: vscode.Position,
  newName: string
) => provider.provideRenameEdits!(
  document as unknown as vscode.TextDocument,
  position,
  newName,
  undefined as never
) as TestWorkspaceEdit | undefined;

const applyWorkspaceEdits = (
  source: string,
  document: TestDocument,
  edits: TestWorkspaceEdit["edits"]
) => [...edits]
  .map((edit) => ({
    from: document.offsetAt(edit.range.start),
    to: document.offsetAt(edit.range.end),
    newText: edit.newText
  }))
  .sort((left, right) => right.from - left.from || right.to - left.to)
  .reduce((text, edit) => text.slice(0, edit.from) + edit.newText + text.slice(edit.to), source);

const compileRenameOracle = (source: string) => {
  const parsed = parseDslSnapshot({ normalizedSource: source, sourceRevision: 1 });
  return compileDslDocument(source, {
    preparsed: parsed,
    assignedStatementIds: new Map(parsed.statements.map((_, index) => [index, "provider-rename-oracle:" + index]))
  });
};

const assertProviderRenameIdentityOracle = (testCase: QualifiedProviderRenameCase) => {
  const before = compileRenameOracle(testCase.source);
  const expected = compileRenameOracle(testCase.expectedSource);
  expect(before.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
  expect(expected.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
  const target = before.bindingAnalysis?.catalog.bindings.find((binding) => binding.kind === "typed" && binding.name === testCase.oldName);
  expect(target).toBeDefined();
  if (!target) return;
  const renamedTarget = expected.bindingAnalysis?.catalog.bindings.find((binding) =>
    binding.kind === "typed" && binding.name === testCase.newName && binding.statementIndex === target.statementIndex
  );
  expect(renamedTarget?.id).toBe(target.id);
  const referenceFrom = testCase.expectedSource.indexOf(testCase.expectedReference) + testCase.expectedReference.length - testCase.newName.length;
  const reference = createDslSemanticOccurrenceIndex(expected).occurrences.find((occurrence) =>
    occurrence.kind === "reference" && occurrence.from === referenceFrom && occurrence.to === referenceFrom + testCase.newName.length && occurrence.identity.kind === "typed"
  );
  expect(reference?.identity).toEqual({ kind: "typed", bindingId: target.id });
};

describe("VS Code native nui rename provider", () => {
  it("changes only the named instance Style and its enclosing definition", async () => {
    const source = [
      "nui 1", "// 🧵", "style Ink {", "  width: 1px,", "}",
      "module Shape() {", "  point Origin = coordinate(x: 1, y: 0)", "}",
      "namespace Front {", "  style Ink {", "    width: 2px,", "  }",
      "  instance Use[Ink] = Shape()", "}"
    ].join("\r\n");
    const { document, provider } = providerFor(source);
    const at = positionAtText(document, source, "Use[Ink]", "Use[".length + 1);
    const result = await editsAt(provider, document, at, "NewInk");
    expect(result?.edits.map(({ range }) => range.start.line)).toEqual([9, 12]);
    expect(applyWorkspaceEdits(source, document, result!.edits)).toBe(source
      .replace("  style Ink", "  style NewInk").replace("Use[Ink]", "Use[NewInk]"));
  });

  it("projects F2 from a bare Module shorthand through the native rename provider", async () => {
    const source = [
      "nui 1",
      '/// @en "😀"',
      "const width: number = 4",
      "module Foo(width: number) {",
      "  const copied: number = width",
      "}",
      "instance Use = Foo(width)"
    ].join("\r\n");
    const { document, provider } = providerFor(source);
    const invocation = positionAtText(document, source, "= Foo(width)", "= Foo(".length);
    const token = new vscode.Range(invocation, document.positionAt(document.offsetAt(invocation) + "width".length));
    expect.soft(await prepareAt(provider, document, invocation)).toEqual({ range: token, placeholder: "width" });
    const result = await editsAt(provider, document, invocation, "outerWidth");
    expect(result?.edits.map(({ range, newText }) => [
      source.slice(document.offsetAt(range.start), document.offsetAt(range.end)), newText
    ])).toEqual([["width", "outerWidth"], ["width", "width: outerWidth"]]);
    expect(applyWorkspaceEdits(source, document, result!.edits)).toBe(source
      .replace("const width:", "const outerWidth:")
      .replace("Foo(width)", "Foo(width: outerWidth)"));
  });

  it.each([...qualifiedProviderRenameCases, ...qualifiedProviderRenameCasesWithModule])("preserves only the terminal leaf for $label", (testCase) => {
    assertProviderRenameIdentityOracle(testCase);
    const { document, provider } = providerFor(testCase.source);
    const declarationFrom = testCase.source.indexOf("const " + testCase.oldName) + "const ".length;
    let observed: {
      status: "ok" | "rejected" | "unavailable";
      rejection: string | null;
      edits: Array<{ from: number; to: number; oldText: string; newText: string }>;
      candidateSource: string | null;
    };
    try {
      const workspaceEdit = editsAt(provider, document, document.positionAt(declarationFrom), testCase.newName);
      if (!workspaceEdit) {
        observed = { status: "unavailable", rejection: null, edits: [], candidateSource: null };
      } else {
        const edits = workspaceEdit.edits.map((edit) => {
          const from = document.offsetAt(edit.range.start);
          const to = document.offsetAt(edit.range.end);
          return { from, to, oldText: testCase.source.slice(from, to), newText: edit.newText };
        }).sort((left, right) => left.from - right.from);
        observed = {
          status: "ok",
          rejection: null,
          edits,
          candidateSource: applyWorkspaceEdits(testCase.source, document, workspaceEdit.edits)
        };
      }
    } catch (error) {
      observed = {
        status: "rejected",
        rejection: error instanceof Error ? error.message : String(error),
        edits: [],
        candidateSource: null
      };
    }

    const referenceFrom = testCase.source.indexOf(testCase.sourceReference) + testCase.sourceReference.length - testCase.oldName.length;
    const expectedEdits = [
      { from: declarationFrom, to: declarationFrom + testCase.oldName.length, oldText: testCase.oldName, newText: testCase.newName },
      { from: referenceFrom, to: referenceFrom + testCase.oldName.length, oldText: testCase.oldName, newText: testCase.newName }
    ].sort((left, right) => left.from - right.from);
    expect(observed).toEqual({
      status: "ok",
      rejection: null,
      edits: expectedEdits,
      candidateSource: testCase.expectedSource
    });
  });

  it("renames nested qualified and unqualified uses and leaves comments and strings alone", () => {
    const source = [
      "nui 1",
      "namespace Front {",
      "  namespace Inner {",
      "    const dart_close_angle: number = 15",
      "    const inside_use: number = dart_close_angle + 1",
      "  }",
      "}",
      "const first_use: number = Front::Inner::dart_close_angle + 2",
      "const second_use: number = Front::Inner::dart_close_angle + 3",
      "// @Front::Inner::dart_close_angle in a comment stays authored",
      "const note: string = \"@Front::Inner::dart_close_angle\"",
      "namespace Other {",
      "  const dart_close_angle: number = 99",
      "}"
    ].join("\n");
    const expectedSource = [
      "nui 1",
      "namespace Front {",
      "  namespace Inner {",
      "    const chest_dart_angle: number = 15",
      "    const inside_use: number = chest_dart_angle + 1",
      "  }",
      "}",
      "const first_use: number = Front::Inner::chest_dart_angle + 2",
      "const second_use: number = Front::Inner::chest_dart_angle + 3",
      "// @Front::Inner::dart_close_angle in a comment stays authored",
      "const note: string = \"@Front::Inner::dart_close_angle\"",
      "namespace Other {",
      "  const dart_close_angle: number = 99",
      "}"
    ].join("\n");
    const { document, provider } = providerFor(source);
    const declarationFrom = source.indexOf("const dart_close_angle") + "const ".length;
    const workspaceEdit = editsAt(provider, document, document.positionAt(declarationFrom), "chest_dart_angle");
    expect(workspaceEdit).toBeDefined();
    expect(workspaceEdit && applyWorkspaceEdits(source, document, workspaceEdit.edits)).toBe(expectedSource);
    expect(workspaceEdit?.edits.map((edit) => {
      const from = document.offsetAt(edit.range.start);
      const to = document.offsetAt(edit.range.end);
      return { from, to, oldText: source.slice(from, to), newText: edit.newText };
    })).toEqual([
      { from: declarationFrom, to: declarationFrom + "dart_close_angle".length, oldText: "dart_close_angle", newText: "chest_dart_angle" },
      { from: source.indexOf("= dart_close_angle") + "= ".length, to: source.indexOf("= dart_close_angle") + "= dart_close_angle".length, oldText: "dart_close_angle", newText: "chest_dart_angle" },
      ...[...source.matchAll(/Front::Inner::dart_close_angle/g)].slice(0, 2).map((match) => {
        const from = match.index! + "Front::Inner::dart_close_angle".length - "dart_close_angle".length;
        return { from, to: from + "dart_close_angle".length, oldText: "dart_close_angle", newText: "chest_dart_angle" };
      })
    ].sort((left, right) => left.from - right.from));
  });

  it("projects style declaration and reference edits as one WorkspaceEdit", () => {
    const source = [
      "nui 1",
      'style GuideLine {',
      "  width: 2px,",
      "}",
      "point A = coordinate(x: 0, y: 0)",
      'line L [GuideLine] = segment(start: A, end: A)'
    ].join("\n");
    const { document, provider } = providerFor(source);
    const reference = source.lastIndexOf("GuideLine") + 1;
    expect(prepareAt(provider, document, document.positionAt(reference))).toMatchObject({ placeholder: "GuideLine" });
    const edits = editsAt(provider, document, document.positionAt(reference), "Guide");
    expect(edits?.edits.map((edit) => edit.newText)).toEqual(["Guide", "Guide"]);
  });

  it("rejects unsupported documents", () => {
    const source = "nui 1\npoint A = coordinate(x: 0, y: 0)";
    const unsupportedCase = providerFor(source, documentFor(source, "/tmp/pattern.txt"));
    const untitledCase = providerFor(source, documentFor(source, "/tmp/pattern.nui", "untitled"));

    expect(prepareAt(unsupportedCase.provider, unsupportedCase.document, new vscode.Position(1, 6))).toBeUndefined();
    expect(prepareAt(untitledCase.provider, untitledCase.document, new vscode.Position(1, 6))).toBeUndefined();
  });

  it("prepares declaration and reference renames with exact identifier ranges", () => {
    const source = [
      "nui 1",
      "point Base = coordinate(x: 0, y: 0)",
      "point Use = offset(from: Base, dx: 1, dy: 0)"
    ].join("\n");
    const { document, provider } = providerFor(source);

    const declaration = prepareAt(provider, document, positionAtText(document, source, "Base"));
    const reference = prepareAt(provider, document, positionAtText(document, source, "from: Base", "from: ".length));

    expect(declaration).toMatchObject({
      range: {
        start: { line: 1, character: "point ".length },
        end: { line: 1, character: "point Base".length }
      },
      placeholder: "Base"
    });
    expect(reference).toMatchObject({
      range: {
        start: { line: 2, character: source.split("\n")[2]!.indexOf("Base") },
        end: { line: 2, character: source.split("\n")[2]!.indexOf("Base") + "Base".length }
      },
      placeholder: "Base"
    });
  });

  it("keeps ::, #, and property names outside rename ranges", () => {
    const source = [
      "nui 1",
      "namespace Front {",
      "  point Shoulder = coordinate(x: 0, y: 0)",
      "}",
      "point Use = offset(from: Front::Shoulder, dx: 1, dy: 0)",
      "point WithProperty = coordinate(x: Front::Shoulder#x, y: 0)"
    ].join("\n");
    const { document, provider } = providerFor(source, undefined, true);
    const qualified = "Front::Shoulder";
    const frontOffset = source.indexOf(qualified);
    const shoulderOffset = source.indexOf(qualified) + "Front::".length;
    const propertyOffset = source.indexOf("#x") + 1;

    expect(prepareAt(provider, document, document.positionAt(frontOffset))).toMatchObject({ placeholder: "Front" });
    expect(prepareAt(provider, document, document.positionAt(frontOffset))).toMatchObject({
      range: { start: document.positionAt(frontOffset), end: document.positionAt(frontOffset + "Front".length) }
    });
    expect(prepareAt(provider, document, document.positionAt(shoulderOffset))).toMatchObject({ placeholder: "Shoulder" });
    expect(() => prepareAt(provider, document, document.positionAt(propertyOffset))).toThrow(
      "Rename is not available at this position."
    );
  });

  it("projects every Task 7 edit into one same-document WorkspaceEdit", () => {
    const source = [
      "nui 1",
      "point Base = coordinate(",
      "  x: 0,",
      "  y: 0,",
      ")",
      "// Base remains unrelated text",
      "point Use = offset(",
      "  from: Base,",
      "  dx: 1,",
      "  dy: 0,",
      ")",
      "point BaseCopy = coordinate(",
      "  x: 2,",
      "  y: 0,",
      ")"
    ].join("\n");
    const { document, provider } = providerFor(source);
    const position = positionAtText(document, source, "from: Base", "from: ".length);
    const edit = editsAt(provider, document, position, "Renamed");

    expect(edit).toBeDefined();
    expect(edit?.edits).toHaveLength(2);
    expect(edit?.edits.every((entry) => entry.uri === document.uri && entry.newText === "Renamed")).toBe(true);
    expect(edit?.edits.map((entry) => source.slice(
      document.offsetAt(entry.range.start),
      document.offsetAt(entry.range.end)
    ))).toEqual(["Base", "Base"]);
    expect(source).toContain("// Base remains unrelated text");
    expect(source).toContain("BaseCopy");
  });

  it("projects Module parameter declaration, references, and call labels", () => {
    const source = [
      "nui 1",
      "module Measure(width: number) {",
      "  point P = coordinate(x: width, y: 0)",
      "}",
      "instance Call = Measure(width: 10)"
    ].join("\n");
    const { document, provider } = providerFor(source);
    const edit = editsAt(provider, document, positionAtText(document, source, "width: number"), "length");

    expect(edit).toBeDefined();
    expect(edit?.edits).toHaveLength(3);
    expect(edit?.edits.map((entry) => source.slice(
      document.offsetAt(entry.range.start),
      document.offsetAt(entry.range.end)
    ))).toEqual(["width", "width", "width"]);
    expect(edit?.edits.every((entry) => entry.uri === document.uri)).toBe(true);
  });

  it("keeps UTF-16 ranges exact for CRLF, Japanese identifiers, and an earlier surrogate pair", () => {
    const normalized = [
      "nui 1",
      "// 😀",
      "point 前身頃 = coordinate(",
      "  x: 0,",
      "  y: 0,",
      ")",
      "point 使用 = offset(",
      "  from: 前身頃,",
      "  dx: 1,",
      "  dy: 0,",
      ")"
    ].join("\n");
    const source = normalized.replace(/\n/g, "\r\n");
    const document = documentFor(source);
    const { provider } = providerFor(source, document);
    const referenceLine = normalized.split("\n")[7]!;
    const referenceStart = referenceLine.indexOf("前身頃");
    const prepared = prepareAt(provider, document, new vscode.Position(7, referenceStart + 1));
    const edit = editsAt(provider, document, new vscode.Position(7, referenceStart + 1), "後身頃");

    expect(prepared).toMatchObject({
      range: {
        start: { line: 7, character: referenceStart },
        end: { line: 7, character: referenceStart + "前身頃".length }
      },
      placeholder: "前身頃"
    });
    expect(edit?.edits).toHaveLength(2);
    expect(edit?.edits.map((entry) => ({
      start: entry.range.start,
      end: entry.range.end,
      text: entry.newText
    }))).toEqual([
      {
        start: { line: 2, character: "point ".length },
        end: { line: 2, character: "point 前身頃".length },
        text: "後身頃"
      },
      {
        start: { line: 7, character: referenceStart },
        end: { line: 7, character: referenceStart + "前身頃".length },
        text: "後身頃"
      }
    ]);
  });

  it("synchronizes an existing session from the current unsaved TextDocument", () => {
    const initialSource = "nui 1\npoint Old = coordinate(x: 0, y: 0)";
    const currentSource = [
      "nui 1",
      "point Current = coordinate(x: 0, y: 0)",
      "point Use = offset(from: Current, dx: 1, dy: 0)"
    ].join("\n");
    const session = createLanguageAnalysisSession(initialSource);
    const document = documentFor(currentSource);
    const provider = createNuiRenameProvider(() => session);
    const prepared = prepareAt(provider, document, positionAtText(document, currentSource, "from: Current", "from: ".length));

    expect(session.getSource()).toBe(currentSource);
    expect(prepared).toMatchObject({ placeholder: "Current" });
  });

  it.each([
    ["en", 3, "Rename rejected: 'S' already exists in this scope on line 3. Choose a different name."],
    ["en", undefined, "Rename rejected: 'S' already exists in this scope. Choose a different name."],
    ["ja", 3, "名前を変更できませんでした。'S' はこのスコープの 3 行目にすでに存在します。別の名前を指定してください。"],
    ["ja", undefined, "名前を変更できませんでした。'S' はこのスコープですでに存在します。別の名前を指定してください。"]
  ] as const)("#2275 formats the exact rejection in %s (line %s)", (locale, line, expected) => {
    expect(renameRejectionMessage({
      reason: "same-scope-collision", conflictingName: "S", ...(line === undefined ? {} : { conflictingLine: line })
    }, locale)).toBe(expected);
  });

  it.each([
    ["en", "Rename rejected: 'S' already exists in this scope on line 3. Choose a different name."],
    ["ja", "名前を変更できませんでした。'S' はこのスコープの 3 行目にすでに存在します。別の名前を指定してください。"]
  ] as const)("#2275 real single-document Rename rejects collisions in %s", (locale, expected) => {
    const source = "nui 1\nrecord seamSize(wide: number = 7)\nconst S: seamSize = seamSize()";
    const document = documentFor(source);
    const session = createLanguageAnalysisSession(source);
    const provider = createNuiRenameProvider(() => session, () => locale);
    expect(() => editsAt(provider, document, positionAtText(document, source, "seamSize", 1), "S"))
      .toThrow(new Error(expected));
    expect(document.getText()).toBe(source);
  });

  it("explains semantic rename rejections and fails closed for unavailable renames", () => {
    const valid = "nui 1\npoint A = coordinate(x: 0, y: 0)";
    const fatalDocument = documentFor("nui 1\npoint A = coordinate(x: 0, y: ");
    const fatalSession = createLanguageAnalysisSession(valid);
    fatalSession.replaceSource(fatalDocument.getText());
    const fatalProvider = createNuiRenameProvider(() => fatalSession);
    expect(() => prepareAt(fatalProvider, fatalDocument, new vscode.Position(1, 6))).toThrow(
      "Rename is unavailable because the current Source has errors. Fix them and try again."
    );
    expect(() => editsAt(fatalProvider, fatalDocument, new vscode.Position(1, 6), "Renamed")).toThrow(
      "Rename is unavailable because the current Source has errors. Fix them and try again."
    );

    const collisionSource = [
      "nui 1",
      "const width: number = 10",
      "const result: number = width + 5"
    ].join("\n");
    const { document: collisionDocument, provider: collisionProvider } = providerFor(collisionSource);
    expect(() => editsAt(
      collisionProvider,
      collisionDocument,
      positionAtText(collisionDocument, collisionSource, "= width", "= ".length),
      "result"
    )).toThrow(new Error("Rename rejected: 'result' already exists in this scope on line 3. Choose a different name."));
    expect(() => editsAt(
      collisionProvider,
      collisionDocument,
      positionAtText(collisionDocument, collisionSource, "= width", "= ".length),
      ""
    )).toThrow("Enter a valid name.");

    const captureSource = [
      "nui 1",
      "const outer: number = 1",
      "namespace G {",
      "  const inner: number = 2",
      "  const use: number = outer",
      "}"
    ].join("\n");
    const { document: captureDocument, provider: captureProvider } = providerFor(captureSource);
    const qualifiedEdit=editsAt(captureProvider,captureDocument,positionAtText(captureDocument,captureSource,"= outer","= ".length),"inner");
    expect(applyWorkspaceEdits(captureSource,captureDocument,qualifiedEdit!.edits)).toBe(captureSource.replace("const outer:","const inner:").replace("= outer","= ::inner"));

    const moduleCollisionSource = [
      "nui 1",
      "module Measure(width: number, length: number) {",
      "  point P = coordinate(x: width, y: 0)",
      "}",
      "instance Call = Measure(width: 10, length: 20)"
    ].join("\n");
    const { document: moduleCollisionDocument, provider: moduleCollisionProvider } = providerFor(moduleCollisionSource);
    expect(() => editsAt(
      moduleCollisionProvider,
      moduleCollisionDocument,
      positionAtText(moduleCollisionDocument, moduleCollisionSource, "width: number"),
      "length"
    )).toThrow(new Error("Rename rejected: 'length' already exists in this scope on line 2. Choose a different name."));

    const elementCollisionSource = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 1, y: 0)"
    ].join("\n");
    const { document: elementCollisionDocument, provider: elementCollisionProvider } = providerFor(elementCollisionSource);
    expect(() => editsAt(
      elementCollisionProvider,
      elementCollisionDocument,
      positionAtText(elementCollisionDocument, elementCollisionSource, "A ="),
      "B"
    )).toThrow(new Error("Rename rejected: 'B' already exists in this scope on line 3. Choose a different name."));

    expect(renameRejectionMessage({
      reason: "same-scope-collision",
      conflictingName: "result"
    })).toBe("Rename rejected: 'result' already exists in this scope. Choose a different name.");

    expect(renameRejectionMessage({
      reason: "same-scope-collision",
      conflictingName: "result"
    }, "ja-JP")).toBe("名前を変更できませんでした。'result' はこのスコープですでに存在します。別の名前を指定してください。");

    expect(renameRejectionMessage({
      reason: "same-scope-collision",
      conflictingName: "result",
      conflictingLine: 3
    }, "ja-JP")).toBe("名前を変更できませんでした。'result' はこのスコープの 3 行目にすでに存在します。別の名前を指定してください。");

    const iterationSource = [
      "nui 1",
      "for i in range(min: 0, max: 0, step: 1) {",
      "  point P = coordinate(x: 0, y: 0)",
      "}"
    ].join("\n");
    const { document: iterationDocument, provider: iterationProvider } = providerFor(iterationSource);
    // #2163 makes even an unused statement-for binder an authored rename
    // target. No other Source token may change.
    const iterationPosition = positionAtText(iterationDocument, iterationSource, "i in");
    const iterationRange = new vscode.Range(iterationPosition, new vscode.Position(iterationPosition.line, iterationPosition.character + 1));
    expect(prepareAt(iterationProvider, iterationDocument, iterationPosition)).toEqual({
      placeholder: "i", range: iterationRange
    });
    const iterationEdit = editsAt(iterationProvider, iterationDocument, iterationPosition, "j");
    expect(iterationEdit?.edits).toHaveLength(1);
    expect(iterationEdit?.edits[0]).toMatchObject({ range: iterationRange, newText: "j" });
    expect(applyWorkspaceEdits(iterationSource, iterationDocument, iterationEdit!.edits)).toBe(iterationSource.replace("for i in", "for j in"));
    const literalPosition = positionAtText(iterationDocument, iterationSource, "x: 0", "x: ".length);
    expect(() => prepareAt(iterationProvider, iterationDocument, literalPosition)).toThrow("Rename is not available at this position.");
    expect(() => editsAt(iterationProvider, iterationDocument, literalPosition, "j")).toThrow("Rename could not be applied.");
  });

  it("#2163 registered rename follows the exact binder from .loop, preserving an independent sibling", () => {
    const source = ["nui 1", "for i in range(min:0,max:1,step:1) {", "  for j in range(min:0,max:1,step:1) {",
      "    point Mark=coordinate(x:i,y:j)", "  }", "}", "for i in range(min:0,max:1,step:1) {",
      "  point Other=coordinate(x:i,y:0)", "}", "const V:number=Mark[1].loop.i", "const W:number=Other[1].loop.i"].join("\n");
    const { document, provider } = providerFor(source, documentFor(source), true);
    const target = positionAtText(document, source, "Mark[1].loop.i", "Mark[1].loop.".length);
    expect(prepareAt(provider, document, target)).toEqual({ placeholder: "i", range: new vscode.Range(target,new vscode.Position(target.line,target.character+1)) });
    const edits = editsAt(provider, document, target, "outer");
    expect(edits?.edits).toHaveLength(3);
    expect(applyWorkspaceEdits(source,document,edits!.edits)).toBe(source
      .replace("for i in","for outer in").replace("x:i,y:j","x:outer,y:j").replace("Mark[1].loop.i","Mark[1].loop.outer"));
    expect(() => editsAt(provider,document,target,"j")).toThrow("Rename would change the reference resolved by 'j'.");
  });

  describe("#2329 ordinary typed binding rename", () => {
    const source = "nui 1\nconst base: number = 1\nconst result: number = base";
    const expectedSource = "nui 1\nconst renamedBase: number = 1\nconst result: number = renamedBase";
    it.each([
      ["declaration", 1, 6], ["reference", 2, 23]
    ] as const)("returns an empty WorkspaceEdit from the same-name %s and preserves prepareRename", (_origin, line, column) => {
      const { document, provider } = providerFor(source);
      const position = new vscode.Position(line, column);
      expect(prepareAt(provider, document, position)).toEqual({
        placeholder: "base",
        range: new vscode.Range(new vscode.Position(line, column), new vscode.Position(line, column + 4))
      });
      expect(editsAt(provider, document, position, "base")).toMatchObject({ edits: [] });
      expect(document.getText()).toBe(source);
    });

    it("still applies exact declaration/reference edits and preserves compiler identity for a different name", () => {
      const { document, provider } = providerFor(source);
      const edit = editsAt(provider, document, new vscode.Position(2, 23), "renamedBase")!;
      expect(edit.edits.map(({ range, newText }) => [range.start.line, range.start.character, range.end.character, newText]))
        .toEqual([[1, 6, 10, "renamedBase"], [2, 23, 27, "renamedBase"]]);
      expect(applyWorkspaceEdits(source, document, edit.edits)).toBe(expectedSource);
      assertProviderRenameIdentityOracle({
        label: "ordinary typed reference", source, expectedSource,
        oldName: "base", newName: "renamedBase", sourceReference: "= base", expectedReference: "= renamedBase"
      });
    });

    it.each(["version", "text"] as const)("rejects an otherwise empty plan when the document %s changes", (change) => {
      const { document, provider, session } = providerFor(source);
      const plan = session.rename.bind(session);
      const duringPlan = vi.spyOn(session, "rename").mockImplementation((...args) => {
        const result = plan(...args);
        if (change === "version") document.version += 1;
        else document.setSourceText(source + "\n// changed during rename");
        return result;
      });
      try {
        expect(() => editsAt(provider, document, new vscode.Position(1, 6), "base"))
          .toThrow("Rename could not be applied.");
        expect(duringPlan).toHaveBeenCalledOnce();
      } finally {
        duringPlan.mockRestore();
      }
    });

    it("rejects same-name rename on invalid current Source", () => {
      const { document, provider } = providerFor(source + "\npoint Broken = coordinate(");
      expect(() => editsAt(provider, document, new vscode.Position(1, 6), "base")).toThrow();
    });
  });

  it("rejects a stale document and a plan whose expected source text is not exact", () => {
    const source = "nui 1\npoint Base = coordinate(x: 0, y: 0)\npoint Use = offset(from: Base, dx: 1, dy: 0)";
    const staleDocument = documentFor(source);
    const stale = providerFor(source, staleDocument);
    let reads = 0;
    staleDocument.onGetText = () => {
      reads += 1;
      if (reads === 2) {
        staleDocument.version = 2;
        staleDocument.setSourceText(`${source}\n// changed during rename`);
      }
    };
    expect(() => editsAt(
      stale.provider,
      staleDocument,
      positionAtText(staleDocument, source, "from: Base", "from: ".length),
      "Renamed"
    )).toThrow("Rename could not be applied.");

    const exactnessDocument = documentFor(source);
    const exactness = providerFor(source, exactnessDocument);
    const planSpy = vi.spyOn(exactness.session, "rename").mockReturnValue({
      status: "ok",
      plan: {
        sourceRevision: 1,
        target: { sourceRevision: 1, oldName: "Base", range: { from: 0, to: 4 } },
        edits: [{ from: 0, to: 4, expectedText: "wrong", newText: "Renamed" }]
      }
    });
    try {
      expect(() => editsAt(
        exactness.provider,
        exactnessDocument,
        positionAtText(exactnessDocument, source, "from: Base", "from: ".length),
        "Renamed"
      )).toThrow("Rename could not be applied.");
    } finally {
      planSpy.mockRestore();
    }
  });

  it("renames ordinary and typed source targets in a mixed Module document", () => {
    const source = [
      "nui 1",
      "const width: number = 10",
      "const result: number = width + 5",
      "point 前身頃 = coordinate(x: 0, y: 0)",
      "point 使用点 = offset(from: 前身頃, dx: 10, dy: 0)",
      "const 前身頃X: number = 前身頃#x",
      "module Measure(input: point) {",
      "  point P = offset(from: input, dx: 10, dy: 0)",
      "}",
      "instance Call = Measure(input: 前身頃)"
    ].join("\n");
    const { document, provider } = providerFor(source, undefined, true);
    const elementEdit = editsAt(provider, document, positionAtText(document, source, "from: 前身頃", "from: ".length), "後身頃");
    const widthEdit = editsAt(provider, document, positionAtText(document, source, "= width", "= ".length), "renamedWidth");

    expect(elementEdit?.edits).toHaveLength(4);
    expect(elementEdit?.edits.map((entry) => source.slice(
      document.offsetAt(entry.range.start),
      document.offsetAt(entry.range.end)
    ))).toEqual(["前身頃", "前身頃", "前身頃", "前身頃"]);
    expect(widthEdit?.edits).toHaveLength(2);
    expect(widthEdit?.edits.map((entry) => source.slice(
      document.offsetAt(entry.range.start),
      document.offsetAt(entry.range.end)
    ))).toEqual(["width", "width"]);
  });

  it("does not expose unexpected core errors from prepareRename", () => {
    const source = "nui 1\npoint Base = coordinate(x: 0, y: 0)";
    const { document, session } = providerFor(source);
    const provider = createNuiRenameProvider(() => session);
    const querySpy = vi.spyOn(session, "prepareRename").mockImplementation(() => {
      throw new Error("bindingResolution: internal invariant");
    });
    try {
      expect(() => prepareAt(provider, document, positionAtText(document, source, "Base"))).toThrow(
        "Rename is not available at this position."
      );
      expect(() => prepareAt(provider, document, positionAtText(document, source, "Base"))).not.toThrow(
        "bindingResolution: internal invariant"
      );
    } finally {
      querySpy.mockRestore();
    }
  });

  it("does not expose unexpected core errors from provideRenameEdits", () => {
    const source = "nui 1\npoint Base = coordinate(x: 0, y: 0)";
    const { document, session } = providerFor(source);
    const provider = createNuiRenameProvider(() => session);
    const planSpy = vi.spyOn(session, "rename").mockImplementation(() => {
      throw new Error("bindingResolution: internal invariant");
    });
    try {
      expect(() => editsAt(provider, document, positionAtText(document, source, "Base"), "Renamed")).toThrow(
        "Rename could not be applied."
      );
      expect(() => editsAt(provider, document, positionAtText(document, source, "Base"), "Renamed")).not.toThrow(
        "bindingResolution: internal invariant"
      );
    } finally {
      planSpy.mockRestore();
    }
  });

  it("#2257 renames a public Layer slot and both selectors without editing the backing Layer", () => {
    const lines = [
      "nui 1", "// 🧵", "module Piece() {", "  layer 縫い目",
      "  line 縫い目 = segment(start: (0, 0), end: (3, 4))",
      "  line Stitch in 縫い目 = segment(start: (0, 0), end: (1, 2))",
      "  export { layer seam: layer 縫い目, edge: 縫い目 } // retained", "}",
      "namespace Pieces {", "  instance A = Piece()", "  instance B = Piece()", "}",
      "layout L {", "  place PiecesPrint(at: (10, 10))", "}",
      "svg One(layout: L, layers: [Pieces::A.seam])",
      "svg Two(layout: L, layers: [Pieces::B.seam])","group PiecesPrint=Pieces::*"
    ];
    const source = lines.join("\r\n");
    const { document, provider } = providerFor(source, undefined, true);
    const at = positionAtText(document, source, "A.seam", "A.s".length);
    const edit = editsAt(provider, document, at, "hem");
    expect(edit?.edits.map(({ range, newText }) => [
      range.start.line, range.start.character, range.end.character, newText
    ])).toEqual([6, 15, 16].map(line => {
      const start = lines[line]!.indexOf("seam");
      return [line, start, start + 4, "hem"];
    }));
  });
});

it.each([false, true])("#2393 expands only the selected export identity at exact native CRLF ranges (public=%s)", renamePublic => {
  const source = [
    "nui 1", "module Piece() {", "  // 😀 keep",
    "  point 前身頃 = coordinate(x: 2, y: 3)", "  export { 前身頃 }", "}",
    "instance Front = Piece()", "point Probe = from(source: Front.前身頃)"
  ].join("\r\n");
  const document = documentFor(source);
  const { provider } = providerFor(source, document, true);
  const slot = source.indexOf("export { 前身頃") + "export { ".length;
  const use = source.indexOf("Front.前身頃") + "Front.".length;
  const at = document.positionAt((renamePublic ? use : slot) + 1);
  expect(prepareAt(provider, document, at)).toMatchObject({ placeholder: "前身頃" });
  const edits = editsAt(provider, document, at, "後身頃");
  expect(edits?.edits.map(row => source.slice(document.offsetAt(row.range.start), document.offsetAt(row.range.end))))
    .toEqual(["前身頃", "前身頃"]);
  const expected = renamePublic
    ? source.replace("export { 前身頃 }", "export { 後身頃: 前身頃 }").replace("Front.前身頃", "Front.後身頃")
    : source.replace("point 前身頃", "point 後身頃").replace("export { 前身頃 }", "export { 前身頃: 後身頃 }");
  expect(applyWorkspaceEdits(source, document, edits!.edits)).toBe(expected);
  expect(compileDslDocument(expected, { stagedRootScalarReferenceRoles: true }).diagnostics).toEqual([]);
});

it.each(["backing", "public"] as const)("#2398 applies exact native CRLF edits and retains identities after a %s split", async role => {
  const source = [
    "nui 1", "module Palette() {", "  const 起点: number = 10", "  export {",
    "    const Cap: number = 1,",
    "    /// @ja", "    /// 縫い幅。🧵",
    "    const 縫幅: number = (",
    "      起点 + 2", "    ), const Shade: number = 7, // keep",
    "  }", "  point Local = coordinate(x: 縫幅, y: 0)", "}",
    "instance Use = Palette()", "point Read = coordinate(x: Use.縫幅, y: 0)"
  ].join("\r\n");
  const { document, provider, session } = providerFor(source, documentFor(source), true);
  const position = role === "backing" ? positionAtText(document, source, "縫幅: number")
    : positionAtText(document, source, "Use.縫幅", "Use.".length);
  const snapshot = () => currentCompiledSemanticSnapshotFor(session, { normalizedSource: session.getSource().replace(/\r\n/g, "\n"), sourceRevision: session.getSourceRevision() })?.compiled;
  const ids = (name: string) => {
    const compiled = snapshot();
    const declaration = compiled?.statements.findIndex(statement => statement.kind === "typedDeclaration" && statement.name === name) ?? -1;
    const table = compiled?.statements.findIndex(statement => statement.kind === "moduleExportBlock") ?? -1;
    const map = compiled?.statementMap?.statementIdByStatementIndex;
    const definition = compiled?.moduleSemanticAnalysis?.definitions[0];
    return { backing: map?.get(declaration), table: map?.get(table),
      slot: definition?.sourceExportEntries?.[1]?.targetStatementId };
  };
  const before = ids("縫幅");
  expect(before.backing).toBeDefined();
  expect(before.table).toBeDefined();
  expect(before.slot).toBe(before.backing);
  expect((await prepareAt(provider, document, position) as { placeholder: string }).placeholder).toBe("縫幅");
  const edit = await editsAt(provider, document, position, "新幅");
  expect(edit?.edits).toHaveLength(3);
  // VS Code's text model adopts the existing document EOL for inserted text.
  const applied = applyWorkspaceEdits(source, document, edit!.edits.map(item => ({
    ...item, newText: item.newText.replace(/\r?\n/g, "\r\n")
  })));
  const backing = role === "backing" ? "新幅" : "縫幅";
  const after = source.replace("  export {", `  const ${backing}: number = (\r\n      起点 + 2\r\n    )\r\n  export {`)
    .replace("const 縫幅: number = (\r\n      起点 + 2\r\n    ),",
      role === "backing" ? "縫幅: 新幅," : "新幅: 縫幅,")
    .replace(role === "backing" ? "x: 縫幅" : "Use.縫幅", role === "backing" ? "x: 新幅" : "Use.新幅");
  expect(applied).toBe(after);
  document.setSourceText(applied);
  session.replaceSource(applied);
  expect(session.diagnostics().filter(d => d.severity === "error")).toEqual([]);
  expect(ids(backing)).toEqual(before);
});

it.each([false, true])("#2398 refreshes a dependent direct backing rename (unrelated edit: %s)", async unrelated => {
  const source = [
    "nui 1", "module Values() {", "  export {",
    "    const Flag: boolean = true,", "    const Cap: number = 7,",
    "    const OtherPoints: number[] = [1,4],",
    "    const Points: number[] = [3,7],",
    "    const Count: number = Points.length", "  }", "}",
    "instance Use = Values()", "point Read = coordinate(x: Use.Points.length, y: Use.Count)"
  ].join("\r\n");
  const { document, provider, session } = providerFor(source, documentFor(source), true);
  const current = () => currentCompiledSemanticSnapshotFor(session, {
      normalizedSource: session.getSource().replace(/\r\n/g, "\n"),
      sourceRevision: session.getSourceRevision()
    })?.compiled;
  const ids = (backing: string) => {
    const compiled = current();
    if (!compiled) throw new Error("Expected current canonical compilation");
    const map = compiled.statementMap?.statementIdByStatementIndex;
    const id = (name: string) =>
      map?.get(compiled.statements.findIndex(s => s.kind === "typedDeclaration" && s.name === name));
    return {
      backing: id(backing),
      table: map?.get(compiled.statements.findIndex(s => s.kind === "moduleExportBlock")),
      siblings: ["Flag", "Cap", "OtherPoints", "Count"].map(id),
      slots: compiled.moduleSemanticAnalysis?.definitions[0]?.sourceExportEntries?.map(entry =>
        [entry.name, entry.targetStatementId])
    };
  };
  const assertValues = () => {
    const compiled = current();
    if (!compiled?.document) throw new Error("Expected canonical geometry");
    const result = evaluateElements(compiled.document.elements, buildEvaluationOptions({
      compiledDocument: compiled as Parameters<typeof buildEvaluationOptions>[0]["compiledDocument"],
      evaluationLimitIndex: compiled.document.evaluationLimitIndex
    }));
    expect(result.errors).toEqual([]);
    const point = compiled.document.elements.find(element => element.name === "Read");
    expect(point).toBeDefined();
    expect(result.computedGeometry.get(point!.id)).toMatchObject({ kind: "point", x: 2, y: 2 });
  };
  assertValues();
  const before = ids("Points");
  expect(before.backing).toBeDefined();
  expect(before.table).toBeDefined();
  expect(before.siblings).not.toContain(undefined);
  expect(before.slots).toHaveLength(5);
  expect(before.slots?.[3]).toEqual(["Points", before.backing]);
  const position = positionAtText(document, source, "Points: number[] = [3,7]");
  const edit = await editsAt(provider, document, position, "NewPoints");
  expect(edit?.edits).toHaveLength(3);
  const applied = applyWorkspaceEdits(source, document, edit!.edits.map(item => ({
    ...item, newText: item.newText.replace(/\r?\n/g, "\r\n")
  })));
  expect(applied).toBe(source
    .replace("  export {", "  const NewPoints: number[] = [3,7]\r\n  export {")
    .replace("const Points: number[] = [3,7]", "Points: NewPoints")
    .replace("= Points.length", "= NewPoints.length"));
  const refreshed = unrelated ? applied.replace("Cap: number = 7", "Cap: number = 8") : applied;
  document.setSourceText(refreshed);
  session.replaceSource(refreshed);
  expect(session.diagnostics().filter(d => d.severity === "error")).toEqual([]);
  assertValues();
  if (unrelated) expect(ids("NewPoints").backing).not.toBe(before.backing);
  else expect(ids("NewPoints")).toEqual(before);
});
