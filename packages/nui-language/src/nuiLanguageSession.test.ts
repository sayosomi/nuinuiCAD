import { afterEach, describe, expect, it, vi } from "vitest";
import * as typoSuggestionQuery from "./dsl/dslTypoSuggestionQuery";
import type { DslTypoSuggestionQueryResult } from "./dsl/dslTypoSuggestionQuery";
import {
  createNuiLanguageSession,
  type NuiQuickFixInput
} from "./nuiLanguageSession";

const validSource = [
  "nui 1",
  "point A = coordinate(x: 0, y: 0)",
  "point B = coordinate(x: 10, y: 10)",
  "line L = segment(start: A, end: B)"
].join("\n");

const sourceWithModule = [
  "nui 1",
  "module Box(width: number) {",
  "  point A = coordinate(x: width, y: 0)",
  "}",
  "const Width: number = 10",
  "instance Use = Box(width: Width)"
].join("\n");

const fingerprintFor = (session: ReturnType<typeof createNuiLanguageSession>, code: string): NuiQuickFixInput => {
  const diagnostic = session.diagnostics().find((candidate) => candidate.code === code);
  if (!diagnostic || !diagnostic.code) throw new Error(`missing ${code}`);
  return { source: diagnostic.source, code: diagnostic.code, range: diagnostic.range };
};

const explicitUndefinedBindingFixes = (session: ReturnType<typeof createNuiLanguageSession>) =>
  session.diagnostics().flatMap(diagnostic => diagnostic.code === "undefined-binding"
    ? session.quickFixes({ source: diagnostic.source, code: diagnostic.code, range: diagnostic.range })
    : []);

describe("NuiLanguageSession", () => {
  afterEach(() => vi.restoreAllMocks());

  const moduleSource = [
    "nui 1",
    "module Bodice(width: number) {",
    "  point A = coordinate(x: width, y: 0)",
    "}",
    "instance Use = Bodcie(width: 10)"
  ].join("\n");
  const editedModuleSource = moduleSource.replace("Bodice", "Sleeve").replace("Bodcie", "Sleevee");
  const importSource = [
    "nui 1",
    "import \"./dependency.nui\" as dependency",
    "const width: number = 10",
    "const result: number = widht"
  ].join("\n");
  const editedImportSource = importSource.replace("width", "height").replace("widht", "heigth");

  it.each([[], ["  const first: number = 1"]].map(declarations => ({ declarations })))(
    "#2322 resolves a new empty initializer before the closing brace (earlier declarations: %j)",
    ({ declarations }) => {
      const before = ["nui 1", "const outer: number = 10", "module M(width: number) {",
        ...declarations, "}", "module Other(width: number) {", "  const unrelated: number = 3", "}"].join("\n");
      const authoringLine = "  const second: number = ";
      const live = before.replace("\n}", `\n${authoringLine}\n}`);
      const session = createNuiLanguageSession(before);
      session.replaceSource(live);
      const result = session.completion(live.indexOf(authoringLine) + authoringLine.length);
      const labels = result?.candidates.filter(candidate => candidate.kind === "binding").map(candidate => candidate.label);
      expect(labels).toEqual(declarations.length ? ["first", "width"] : ["width"]);
      expect(result?.replacementRange).toEqual({
        from: live.indexOf(authoringLine) + authoringLine.length, to: live.indexOf(authoringLine) + authoringLine.length
      });
      for (const invalid of [
        live.replace("M(width: number) {", "M(width: number)"),
        live.replace("M(width: number) {", "M(width:) {"),
        live.replace("\n}\nmodule Other", "\nmodule Other")
      ]) {
        session.replaceSource(invalid);
        const result = session.completion(invalid.indexOf(authoringLine) + authoringLine.length);
        expect(result?.candidates.some(candidate => candidate.kind === "binding")).toBe(false);
        expect(result?.candidates.some(candidate => candidate.label === "round")).toBe(true);
      }
      const renamed = live.replace("width: number", "height: number").replace("const first: number = 1\n", "");
      session.replaceSource(renamed);
      const fresh = session.completion(renamed.indexOf(authoringLine) + authoringLine.length);
      expect(fresh?.candidates.filter(candidate => candidate.kind === "binding")).toEqual([
        expect.objectContaining({ label: "height", identity: "module-parameter:height" })
      ]);
    }
  );

  it("reuses the exact-current typo query across diagnostics and Quick Fixes", () => {
    const session = createNuiLanguageSession([
      "nui 1",
      "const width: number = 10",
      "const result: number = widht"
    ].join("\n"));
    const querySpy = vi.spyOn(typoSuggestionQuery, "queryDslTypoSuggestions");
    const firstDiagnostics = session.diagnostics();
    const diagnostic = firstDiagnostics.find((candidate) => candidate.code === "undefined-binding");
    if (!diagnostic || !diagnostic.code) throw new Error("missing undefined-binding diagnostic");
    const fingerprint: NuiQuickFixInput = {
      source: diagnostic.source,
      code: diagnostic.code,
      range: diagnostic.range
    };

    expect(session.diagnostics()).toEqual(firstDiagnostics);
    expect(session.diagnostics()).toEqual(firstDiagnostics);
    const plans = session.quickFixes(fingerprint);
    expect(session.quickFixes(fingerprint)).toEqual(plans);

    expect(plans).toEqual(expect.arrayContaining([
      expect.objectContaining({
        kind: "typo-suggestion",
        candidate: expect.objectContaining({ label: "width" }),
        edit: { expectedText: "widht", newText: "width", from: expect.any(Number), to: expect.any(Number) }
      })
    ]));
    expect(querySpy).toHaveBeenCalledTimes(1);
  });

  it("reuses typo suggestions after an exact-source no-op replacement", () => {
    const source = [
      "nui 1",
      "const width: number = 10",
      "const result: number = widht"
    ].join("\n");
    const session = createNuiLanguageSession(source);
    const querySpy = vi.spyOn(typoSuggestionQuery, "queryDslTypoSuggestions");
    const initialRevision = session.getSourceRevision();
    const initialCompiled = (session as unknown as {
      document: { state: { currentCompiled: object } };
    }).document.state.currentCompiled;
    const initialDiagnostics = session.diagnostics();
    const diagnostic = initialDiagnostics.find((candidate) => candidate.code === "undefined-binding");
    if (!diagnostic || !diagnostic.code) throw new Error("missing undefined-binding diagnostic");
    const fingerprint: NuiQuickFixInput = {
      source: diagnostic.source,
      code: diagnostic.code,
      range: diagnostic.range
    };
    const plans = session.quickFixes(fingerprint);

    expect(diagnostic).toMatchObject({
      range: {
        start: { line: 2, character: 23 },
        end: { line: 2, character: 28 }
      }
    });
    expect(diagnostic?.suffixPresentation).toBeUndefined();
    expect(plans).toEqual([
      expect.objectContaining({
        kind: "typo-suggestion",
        candidate: expect.objectContaining({ label: "width" }),
        edit: { from: source.indexOf("widht"), to: source.indexOf("widht") + 5, expectedText: "widht", newText: "width" }
      })
    ]);
    expect(querySpy).toHaveBeenCalledTimes(1);

    session.replaceSource(source);

    expect(session.getSource()).toBe(source);
    expect(session.getSourceRevision()).toBe(initialRevision);
    expect((session as unknown as {
      document: { state: { currentCompiled: object } };
    }).document.state.currentCompiled).toBe(initialCompiled);
    expect(session.diagnostics()).toEqual(initialDiagnostics);
    expect(session.quickFixes(fingerprint)).toEqual(plans);
    expect(querySpy).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["null", null],
    ["zero candidates", {
      targetKind: "bindingReference",
      typedText: "widht",
      replacementRange: { from: 0, to: 5 },
      candidates: []
    }]
  ] as const)("memoizes a %s typo-query result", (_name, result) => {
    const session = createNuiLanguageSession([
      "nui 1",
      "const width: number = 10",
      "const result: number = widht"
    ].join("\n"));
    const querySpy = vi.spyOn(typoSuggestionQuery, "queryDslTypoSuggestions");
    querySpy.mockReturnValue(result as DslTypoSuggestionQueryResult | null);

    const diagnostics = session.diagnostics();
    const diagnostic = diagnostics.find((candidate) => candidate.code === "undefined-binding");
    if (!diagnostic || !diagnostic.code) throw new Error("missing undefined-binding diagnostic");
    const fingerprint: NuiQuickFixInput = {
      source: diagnostic.source,
      code: diagnostic.code,
      range: diagnostic.range
    };

    expect(diagnostic.suffixPresentation).toBeUndefined();
    expect(session.quickFixes(fingerprint)).toEqual([]);
    expect(session.quickFixes(fingerprint)).toEqual([]);
    expect(querySpy).toHaveBeenCalledTimes(1);
  });

  it("recomputes after invalid-to-valid edits and undo/redo source revisions", () => {
    const invalidSource = "nui 1\npoint A = coordinate(";
    const typoSource = [
      "nui 1",
      "const width: number = 10",
      "const result: number = widht"
    ].join("\n");
    const nextTypoSource = typoSource.replace("width", "height").replace("widht", "heigth");
    const session = createNuiLanguageSession(invalidSource);
    const querySpy = vi.spyOn(typoSuggestionQuery, "queryDslTypoSuggestions");
    const revisions = [session.getSourceRevision()];

    expect(session.diagnostics().some((diagnostic) => diagnostic.code === "undefined-binding")).toBe(false);
    expect(querySpy).not.toHaveBeenCalled();

    session.replaceSource(typoSource);
    revisions.push(session.getSourceRevision());
    expect(explicitUndefinedBindingFixes(session).map(plan => plan.edit.newText)).toEqual(["width"]);
    session.replaceSource(nextTypoSource);
    revisions.push(session.getSourceRevision());
    expect(explicitUndefinedBindingFixes(session).map(plan => plan.edit.newText)).toEqual(["height"]);
    session.replaceSource(typoSource);
    revisions.push(session.getSourceRevision());
    expect(explicitUndefinedBindingFixes(session).map(plan => plan.edit.newText)).toEqual(["width"]);
    session.replaceSource(nextTypoSource);
    revisions.push(session.getSourceRevision());
    expect(explicitUndefinedBindingFixes(session).map(plan => plan.edit.newText)).toEqual(["height"]);

    expect(querySpy).toHaveBeenCalledTimes(4);
    expect(new Set(revisions).size).toBe(revisions.length);
  });

  it("does not present cached typo suggestions while the current source is incomplete", () => {
    const typoSource = [
      "nui 1",
      "const width: number = 10",
      "const result: number = widht"
    ].join("\n");
    const incompleteSource = "nui 1\npoint Broken = coordinate(";
    const session = createNuiLanguageSession(typoSource);
    const querySpy = vi.spyOn(typoSuggestionQuery, "queryDslTypoSuggestions");

    expect(explicitUndefinedBindingFixes(session).map(plan => plan.edit.newText)).toEqual(["width"]);
    expect(querySpy).toHaveBeenCalledTimes(1);

    session.replaceSource(incompleteSource);

    expect(session.getSource()).toBe(incompleteSource);
    expect(session.diagnostics().some((diagnostic) => diagnostic.suffixPresentation !== undefined)).toBe(false);
    expect(querySpy).toHaveBeenCalledTimes(1);

    session.replaceSource(typoSource);

    expect(explicitUndefinedBindingFixes(session).map(plan => plan.edit.newText)).toEqual(["width"]);
    expect(querySpy).toHaveBeenCalledTimes(2);
  });

  it("recomputes for raw CRLF and LF source changes even when normalized text matches", () => {
    const lfSource = [
      "nui 1",
      "const width: number = 10",
      "const result: number = widht"
    ].join("\n");
    const crlfSource = lfSource.replace(/\n/g, "\r\n");
    const session = createNuiLanguageSession(crlfSource);
    const querySpy = vi.spyOn(typoSuggestionQuery, "queryDslTypoSuggestions");

    expect(explicitUndefinedBindingFixes(session).map(plan => plan.edit.newText)).toEqual(["width"]);
    expect(querySpy).toHaveBeenCalledTimes(1);
    const crlfRevision = session.getSourceRevision();

    session.replaceSource(lfSource);

    expect(session.getSource()).toBe(lfSource);
    expect(session.getSourceRevision()).not.toBe(crlfRevision);
    expect(explicitUndefinedBindingFixes(session).map(plan => plan.edit.newText)).toEqual(["width"]);
    expect(querySpy).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["module", moduleSource, "Bodice", "Bodcie", editedModuleSource, "Sleeve", "Sleevee"],
    ["import", importSource, "width", "widht", editedImportSource, "height", "heigth"]
  ])("invalidates typo suggestions correctly for %s source edits", (
    _name,
    source,
    candidate,
    typedText,
    editedSource,
    editedCandidate,
    editedTypedText
  ) => {
    const session = createNuiLanguageSession(source);
    const querySpy = vi.spyOn(typoSuggestionQuery, "queryDslTypoSuggestions");

    const diagnostics = session.diagnostics();
    const typo = diagnostics.find((diagnostic) => diagnostic.message.includes(typedText));
    if (!typo?.code) throw new Error(`missing ${candidate} typo diagnostic`);
    const fingerprint: NuiQuickFixInput = { source: typo.source, code: typo.code, range: typo.range };
    expect(session.quickFixes(fingerprint)).toEqual(expect.arrayContaining([
      expect.objectContaining({
        kind: "typo-suggestion",
        candidate: expect.objectContaining({ label: candidate }),
        edit: {
          from: source.indexOf(typedText),
          to: source.indexOf(typedText) + typedText.length,
          expectedText: typedText,
          newText: candidate
        }
      })
    ]));
    expect(session.diagnostics()).toEqual(diagnostics);
    expect(querySpy).toHaveBeenCalledTimes(1);

    session.replaceSource(source);

    expect(session.diagnostics()).toEqual(diagnostics);
    expect(querySpy).toHaveBeenCalledTimes(1);

    session.replaceSource(editedSource);

    const editedDiagnostics = session.diagnostics();
    const editedTypo = editedDiagnostics.find((diagnostic) =>
      diagnostic.message.includes(editedTypedText)
    );
    if (!editedTypo?.code) throw new Error(`missing ${editedCandidate} typo diagnostic after edit`);
    expect(editedDiagnostics.some((diagnostic) =>
      diagnostic.suffixPresentation !== undefined
    )).toBe(false);
    expect(session.quickFixes(fingerprint)).toEqual([]);

    const editedFingerprint: NuiQuickFixInput = {
      source: editedTypo.source,
      code: editedTypo.code,
      range: editedTypo.range
    };
    expect(session.quickFixes(editedFingerprint)).toEqual(expect.arrayContaining([
      expect.objectContaining({
        kind: "typo-suggestion",
        candidate: expect.objectContaining({ label: editedCandidate }),
        edit: {
          from: editedSource.indexOf(editedTypedText),
          to: editedSource.indexOf(editedTypedText) + editedTypedText.length,
          expectedText: editedTypedText,
          newText: editedCandidate
        }
      })
    ]));
    expect(session.diagnostics()).toEqual(editedDiagnostics);
    expect(querySpy).toHaveBeenCalledTimes(2);
  });

  it("recomputes when typo diagnostics are removed or added", () => {
    const twoTypos = [
      "nui 1",
      "const width: number = 10",
      "const height: number = 20",
      "const first: number = widht",
      "const second: number = heigth"
    ].join("\n");
    const oneTypo = twoTypos.replace("widht", "width");
    const session = createNuiLanguageSession(twoTypos);
    const querySpy = vi.spyOn(typoSuggestionQuery, "queryDslTypoSuggestions");

    expect(session.diagnostics().filter((diagnostic) => diagnostic.code === "undefined-binding")).toHaveLength(2);
    expect(querySpy).not.toHaveBeenCalled();
    expect(explicitUndefinedBindingFixes(session).map(p => p.edit.newText)).toEqual(["width", "height"]);
    expect(querySpy).toHaveBeenCalledTimes(2);

    session.replaceSource(oneTypo);
    expect(session.diagnostics().filter((diagnostic) => diagnostic.code === "undefined-binding")).toHaveLength(1);
    expect(explicitUndefinedBindingFixes(session).map(p => p.edit.newText)).toEqual(["height"]);
    expect(querySpy).toHaveBeenCalledTimes(3);

    session.replaceSource(twoTypos);
    expect(session.diagnostics().filter((diagnostic) => diagnostic.code === "undefined-binding")).toHaveLength(2);
    expect(explicitUndefinedBindingFixes(session).map(p => p.edit.newText)).toEqual(["width", "height"]);
    expect(querySpy).toHaveBeenCalledTimes(5);
  });

  it("keeps typo-query cache state per session and replaces it for a new compiled identity", () => {
    const source = [
      "nui 1",
      "const width: number = 10",
      "const result: number = widht"
    ].join("\n");
    const first = createNuiLanguageSession(source);
    const second = createNuiLanguageSession(source);
    const querySpy = vi.spyOn(typoSuggestionQuery, "queryDslTypoSuggestions");

    explicitUndefinedBindingFixes(first);
    explicitUndefinedBindingFixes(first);
    explicitUndefinedBindingFixes(second);
    expect(querySpy).toHaveBeenCalledTimes(2);

    const internal = first as unknown as {
      document: { state: { currentCompiled: Record<string, unknown> } };
    };
    internal.document.state.currentCompiled = { ...internal.document.state.currentCompiled };

    explicitUndefinedBindingFixes(first);
    expect(querySpy).toHaveBeenCalledTimes(3);
  });

  it("does not expose a cached typo result when exact-current semantic proof fails", () => {
    const source = [
      "nui 1",
      "const width: number = 10",
      "const result: number = widht"
    ].join("\n");
    const session = createNuiLanguageSession(source);
    expect(explicitUndefinedBindingFixes(session)).toHaveLength(1);
    const internal = session as unknown as { document: { state: { sourceText: string } } };
    internal.document.state.sourceText = source.replace("widht", "width");

    expect(session.diagnostics().find((diagnostic) => diagnostic.code === "undefined-binding")?.suffixPresentation)
      .toBeUndefined();
    expect(explicitUndefinedBindingFixes(session)).toEqual([]);
  });

  it("rejects a stale diagnostic fingerprint after the source no longer contains that diagnostic", () => {
    const source = [
      "nui 1",
      "const width: number = 10",
      "const result: number = widht"
    ].join("\n");
    const session = createNuiLanguageSession(source);
    const diagnostic = session.diagnostics().find((candidate) => candidate.code === "undefined-binding");
    if (!diagnostic || !diagnostic.code) throw new Error("missing undefined-binding diagnostic");

    session.replaceSource(source.replace("widht", "width"));

    expect(session.quickFixes({
      source: diagnostic.source,
      code: diagnostic.code,
      range: diagnostic.range
    })).toEqual([]);
  });

  it("owns source revisions and never serves the previous source after replacement", () => {
    const session = createNuiLanguageSession(validSource);
    const initialRevision = session.getSourceRevision();
    expect(session.getSource()).toBe(validSource);
    expect(session.definition(validSource.indexOf("start: A") + "start: ".length)).toBeTruthy();

    const nextSource = validSource.replace("point B", "point C");
    session.replaceSource(nextSource);

    expect(session.getSource()).toBe(nextSource);
    expect(session.getSourceRevision()).toBeGreaterThan(initialRevision);
    expect(session.diagnostics().some(({ message }) => message.includes("point B"))).toBe(false);
    expect(session.definition(nextSource.indexOf("start: A") + "start: ".length)).toBeTruthy();
  });

  it("keeps completion recovery behind the direct completion operation", () => {
    const session = createNuiLanguageSession(sourceWithModule);
    // A completed call's closing delimiter is not a scalar operand; exercise
    // the direct operation on an actual compatible name instead.
    const queryPosition = sourceWithModule.lastIndexOf("Width") + 2;
    expect(session.completion(queryPosition)?.candidates.filter(candidate=>candidate.kind==="binding").map(candidate=>candidate.label)).toContain("Width");
    expect(session.completion(sourceWithModule.length)?.candidates.filter(candidate=>candidate.kind==="binding")).toEqual([]);

    const incomplete = sourceWithModule.replace("width: Width)","width: )");
    session.replaceSource(incomplete);
    expect(session.completion(incomplete.lastIndexOf(")"))).toBeDefined();
  });

  it("projects diagnostics with exact ranges and codes without a typo suffix", () => {
    const session = createNuiLanguageSession([
      "nui 1",
      "const width: number = 10",
      "const result: number = widht"
    ].join("\n"));
    const diagnostic = session.diagnostics().find((candidate) => candidate.code === "undefined-binding");
    expect(diagnostic).toMatchObject({
      source: "nuinuiCAD",
      code: "undefined-binding",
      range: {
        start: { line: 2, character: 23 },
        end: { line: 2, character: 28 }
      }
    });
    expect(diagnostic?.suffixPresentation).toBeUndefined();
  });

  it("exposes direct navigation, hover, references, rename, and signature queries", () => {
    const session = createNuiLanguageSession(validSource);
    const referenceOffset = validSource.indexOf("start: A") + "start: A".length;
    expect(session.definition(referenceOffset)).toMatchObject({ referenceRange: expect.any(Object) });
    const elementId = [...session.runtimeEvaluationSnapshot()!.compiled.sourceElementsByStatementIndex.values()]
      .find((element) => element.name === "A")!.id;
    expect(session.hover(referenceOffset)).toMatchObject({ elementId });
    expect(session.references(referenceOffset)).toMatchObject({ declarationRange: expect.any(Object) });

    const rename = session.prepareRename(validSource.indexOf("A ="));
    expect(rename).toMatchObject({ oldName: "A" });
    expect(session.rename(validSource.indexOf("A ="), "Shoulder")).toMatchObject({
      status: "ok",
      plan: {
        edits: expect.arrayContaining([
          expect.objectContaining({ expectedText: "A", newText: "Shoulder" })
        ])
      }
    });

    const signatureSource = "nui 1\npoint P = coordinate(";
    const signatureSession = createNuiLanguageSession(signatureSource);
    expect(signatureSession.signatureHelp(signatureSource.length)).toBeTruthy();
  });

  it("provides place mirror documentation through the host-neutral session", () => {
    const source = "nui 1\nlayout L {\n  place G(at: (0, 0), mirror: both)\n}";
    const session = createNuiLanguageSession(source);
    const hover = session.placeMirrorHover(source.indexOf("both") + 1);
    expect(hover?.range).toEqual({ from: source.indexOf("both"), to: source.indexOf("both") + 4 });
    expect(hover?.markdown).toContain("ordinary side followed by mirrored side");
  });

  it("#2254 serves swatches from the existing compiled session and refreshes them on source change", () => {
    const source = 'nui 1\nconst Unused: string = "#445566"';
    const session = createNuiLanguageSession(source);
    const before = session.quickFixCompilationIdentity();
    const revision = session.getSourceRevision();
    expect(session.sourceColorSwatches().map(({ hex }) => hex)).toEqual(["#445566"]);
    expect(session.fixedColors()).toEqual([]);
    expect(session.sourceColorSwatches().map(({ hex }) => hex)).toEqual(["#445566"]);
    expect(session.quickFixCompilationIdentity()).toBe(before);
    expect(session.getSourceRevision()).toBe(revision);
    session.replaceSource(source.replace("#445566", "#22bbee"));
    expect(session.sourceColorSwatches().map(({ hex }) => hex)).toEqual(["#22bbee"]);
    expect(session.fixedColors()).toEqual([]);
  });

  it("projects folding, document symbols, fixed/theme colors, and source value steps", () => {
    const source = [
      "nui 1",
      "style Guide {",
      "  color: #336699,",
      "  ",
      "}",
      "point Count = coordinate(x: 1.50, y: 0)"
    ].join("\n");
    const session = createNuiLanguageSession(source);
    expect(session.foldingRanges().length).toBeGreaterThan(0);
    expect(session.documentSymbols().length).toBeGreaterThan(0);
    expect(session.fixedColors()).toHaveLength(1);
    expect(session.themeRoleColors()).toEqual([]);
    expect(session.sourceValueStep(source.lastIndexOf("1.50"))).toMatchObject({
      forward: { edit: { expectedText: "1.50" } }
    });
  });

  it("returns random-number source edits through the exact-current session boundary", () => {
    const source = "nui 1\nconst count: number = 12.34";
    const session = createNuiLanguageSession(source);
    const firstStart = source.indexOf("12.34");
    const first = session.randomNumberSourceEditForSelections(
      [{ start: firstStart + 2, end: firstStart + 2 }],
      "0.625"
    );
    expect(first).toMatchObject({
      edit: { from: firstStart, to: firstStart + 5, expectedText: "12.34", newText: "0.625" }
    });

    const nextSource = source.replace("12.34", "56.78");
    session.replaceSource(nextSource);
    const nextStart = nextSource.indexOf("56.78");
    const next = session.randomNumberSourceEditForSelections(
      [{ start: nextStart + 2, end: nextStart + 2 }],
      "0.125"
    );
    expect(next?.sourceRevision).toBeGreaterThan(first!.sourceRevision);
    expect(next?.edit).toEqual({
      from: nextStart,
      to: nextStart + 5,
      expectedText: "56.78",
      newText: "0.125"
    });
  });

  it("returns quick-fix plans with exact expected text for typo, choice, type, and category repairs", () => {
    const typo = createNuiLanguageSession([
      "nui 1",
      "const width: number = 10",
      "const result: number = widht"
    ].join("\n"));
    const typoPlans = typo.quickFixes(fingerprintFor(typo, "undefined-binding"));
    expect(typoPlans[0]).toMatchObject({
      kind: "typo-suggestion",
      edit: { expectedText: "widht", newText: "width" }
    });

    const choice = createNuiLanguageSession("nui 1\nconst side: choice(left, right) = @center\n");
    expect(choice.quickFixes(fingerprintFor(choice, "invalid-choice-literal"))).toEqual(
      expect.arrayContaining([expect.objectContaining({ kind: "typed-variable", edit: expect.objectContaining({
        expectedText: "center", newText: "left"
      }) })])
    );

    const missing = createNuiLanguageSession("nui 1\nconst width = 10\n");
    expect(missing.quickFixes(fingerprintFor(missing, "missing-declared-type"))).toEqual(
      expect.arrayContaining([expect.objectContaining({ kind: "typed-variable" })])
    );

    const category = createNuiLanguageSession("nui 1\npoint P = segment(start: A, end: B)\n");
    expect(category.quickFixes(fingerprintFor(category, "construction-category-mismatch"))).toEqual(
      expect.arrayContaining([expect.objectContaining({ kind: "construction-category" })])
    );
  });

  it("keeps runtime snapshots exact-current and evaluator-free", () => {
    const session = createNuiLanguageSession(validSource);
    expect(session.runtimeEvaluationSnapshot()).toMatchObject({
      sourceText: validSource,
      documentRevision: 0,
      compiledDocumentRevision: 0,
      compiled: expect.any(Object)
    });

    session.replaceSource("nui 1\npoint A = coordinate(");
    expect(session.runtimeEvaluationSnapshot()).toBeNull();
  });

  it("keeps an exact-current runtime snapshot for recoverable current errors", () => {
    const source = "nui 1\nconst width: number = missing\npoint A = coordinate(x: 0, y: 0)\n";
    const session = createNuiLanguageSession(source);
    const diagnostics = session.diagnostics();
    const snapshot = session.runtimeEvaluationSnapshot();

    expect(diagnostics.some((diagnostic) => diagnostic.severity === "error")).toBe(true);
    expect(snapshot).toMatchObject({
      sourceText: source,
      sourceRevision: session.getSourceRevision(),
      documentRevision: 0,
      compiledDocumentRevision: 0,
      compiled: expect.any(Object)
    });
    expect(snapshot?.compiled.spans.sourceMap).toMatchObject({
      source,
      sourceRevision: session.getSourceRevision()
    });

    session.replaceSource("nui 1\npoint A = coordinate(");
    expect(session.runtimeEvaluationSnapshot()).toBeNull();
    expect(session.runtimeEvaluationSnapshot()?.sourceText).not.toBe(source);
  });
});
