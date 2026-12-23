import { queryDslReferenceSpellingEdits } from "@nuinuicad/nui-language";
import { describe, expect, it } from "vitest";
import {
  compileDslDocument,
  parseDslSnapshot,
  planDslRenameEdits,
  queryDslCompletion,
  queryDslDefinition,
  queryDslFormatting,
  queryDslReferences,
  queryDslRenameTarget
} from "@nuinuicad/nui-language";
import type { LastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { evaluateElements } from "../geometry/evaluate";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";
import { referencePickCandidates } from "../model/referencePickCandidates";

const revision = 11;
const compile = (source: string, authored?: true) => {
  const parsed = parseDslSnapshot({ normalizedSource: source, sourceRevision: revision }, authored);
  return compileDslDocument(source, {
    preparsed: parsed,
    stagedRootScalarReferenceRoles: authored,
    assignedStatementIds: new Map(parsed.statements.map((_, index) => [index, `mirror-preview:${index}`]))
  });
};
const snapshot = (source: string) => ({ normalizedSource: source, sourceRevision: revision });
const semantic = (source: string, authored?: true) => ({ sourceRevision: revision, sourceText: source, compiled: compile(source, authored) });

describe("mirrorCopy preview language and pick boundaries", () => {
  it("keeps its owner out of geometry completion, Definition, References, Rename, and Reference Pick", () => {
    const validSource = [
      "nui 1",
      "line Base = segment(start: (2, 3), end: (7, 11))",
      "line Preview = mirrorCopy(axis1: (0, 0), axis2: (0, 10), baseLines: [Base])"
    ].join("\n");
    const compiled = compile(validSource, true);
    const preview = compiled.document!.elements.find((element) => element.name === "Preview")!;
    const useStart = validSource.indexOf("baseLines: [") + "baseLines: [".length;
    const completion = queryDslCompletion({ stagedAuthoredReferenceRoles: true, source: snapshot(validSource), position: useStart, semantic: semantic(validSource, true) });

    expect(completion?.candidates.map((candidate) => candidate.label)).toContain("Base");
    expect(completion?.candidates.map((candidate) => candidate.label)).not.toContain("Preview");
    const evaluation = evaluateElements(
      compiled.document!.elements,
      buildEvaluationOptions({ compiledDocument: compiled as LastGoodDslDocument, evaluationLimitIndex: undefined })
    );
    const candidates = referencePickCandidates({ compiled, evaluation, target: null });
    expect(candidates.map((candidate) => candidate.elementId)).not.toContain(preview.id);
    expect(evaluation.mirrorCopyPreviews?.has(preview.id)).toBe(true);
    expect(evaluation.computedGeometry.has(preview.id)).toBe(false);

    const invalidSource = `${validSource}\nline Use = segment(start: Preview#start, end: (20, 0))`;
    const invalidCompiled = compile(invalidSource, true);
    const previewUse = invalidSource.indexOf("Preview#start", invalidSource.indexOf("line Use"));
    expect(invalidCompiled.diagnostics.some((diagnostic) => diagnostic.code === "mirror-copy-preview-not-referenceable")).toBe(true);
    expect(queryDslDefinition({ source: snapshot(invalidSource), position: previewUse + 1, semantic: semantic(invalidSource, true) })).toBeNull();
    expect(queryDslReferences({ source: snapshot(invalidSource), position: previewUse + 1, semantic: semantic(invalidSource, true) })).toBeNull();
    expect(queryDslRenameTarget({ source: snapshot(invalidSource), semantic: semantic(invalidSource, true) }, previewUse + 1)).toBeNull();
    expect(planDslRenameEdits({ source: snapshot(invalidSource), semantic: semantic(invalidSource, true) }, previewUse + 1, "Renamed")).toBeNull();
  });

  it("rejects a mirrorCopy group selector in ordinary path-list consumers", () => {
    const compiled = compile([
      "nui 1",
      "namespace Piece {",
      "  line Base = segment(start: (0, 0), end: (10, 0))",
      "}",
      "line Preview = mirrorCopy(axis1: (0, 0), axis2: (0, 10), baseLines: [Piece])",
      "transformCopy Moved(startPoint: (0, 0), endPoint: (10, 0), parts: [moved: Piece])"
    ].join("\n"));

    expect(compiled.diagnostics.some((diagnostic) => diagnostic.code === "mirror-copy-group-undefined")).toBe(false);
    expect(compiled.diagnostics.some((diagnostic) => diagnostic.code === "mirror-copy-preview-not-referenceable")).toBe(false);
    const ordinaryConsumerError = compiled.diagnostics.find((diagnostic) =>
      diagnostic.severity === "error" && diagnostic.line === 6
    );
    expect(ordinaryConsumerError).toBeDefined();
    expect(ordinaryConsumerError?.code?.startsWith("mirror-copy-group-")).toBe(false);
  });
});

describe("#1741 bare mirrorCopy Group references", () => {
  const specimen = [
    "nui 1",
    "namespace Shell {",
    "  namespace Piece {",
    "    line First = segment(start: (2, 3), end: (7, 11))",
    "    namespace Inner {",
    "      line Second = segment(start: (4, 6), end: (8, 10))",
    "    }",
    "  }",
    "}",
    "line Extra = segment(start: (3, 0), end: (8, 0))",
    "line Copied = mirrorCopy(axis1: (0, 0), axis2: (0, 100), baseLines: [Shell::Piece, Extra])"
  ].join("\n");

  it("lowers a bare qualified Group in authored order without making a referenceable drawable", () => {
    const compiled = compile(specimen);
    expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
    const copied = compiled.document!.elements.find(element => element.name === "Copied")!;
    const evaluation = evaluateElements(
      compiled.document!.elements,
      buildEvaluationOptions({ compiledDocument: compiled as LastGoodDslDocument, evaluationLimitIndex: undefined })
    );
    expect(evaluation.errors).toEqual([]);
    expect(evaluation.computedGeometry.has(copied.id)).toBe(false);
    const groups = evaluation.mirrorCopyPreviews?.get(copied.id)?.groups;
    const sources = compiled.document!.elements.filter(element => ["First", "Second", "Extra"].includes(element.name));
    expect(groups?.map(group => group.sourceElementId)).toEqual(sources.map(element => element.id));
    expect(groups?.map(group => group.segments[0]?.start)).toEqual([
      { x: -2, y: 3 }, { x: -4, y: 6 }, { x: -3, y: 0 }
    ]);
  });

  it.each([false, true])("#2121 G2 proves the authored mixed list and unchanged expanded order (Module=%s)", inModule => {
    const group = [
      "  namespace Piece {",
      "    line First = segment(start: (2, 3), end: (7, 11))",
      "    line Second = segment(start: (4, 6), end: (8, 10))",
      "  }",
      "  point AxisA = coordinate(x: 0, y: 0)",
      "  point AxisB = coordinate(x: 0, y: 100)",
      "  line Extra = segment(start: (2, 3), end: (7, 11))",
    ];
    const relative = "Shell::Piece";
    const other = inModule ? "Piece" : "::Shell::Piece";
    const sourceFor = (first: string, neighbor: string) => ["nui 1",
      ...(inModule ? ["module Panel() {"] : []),
      "namespace Shell {", ...group,
      `  line Copied = mirrorCopy(axis1: AxisA, axis2: AxisB, baseLines: [${first}, ${neighbor}, ${relative}])`,
      "}", ...(inModule ? ["}", "instance One = Panel()"] : [])
    ].join("\n");
    const baseline = sourceFor(relative, "Extra");
    const variants = [baseline, sourceFor(other, "Extra"),
      sourceFor(relative, inModule ? "Shell::Extra" : "::Shell::Extra")];
    const proof = semantic(baseline, true);
    const firstSlot = baseline.indexOf("baseLines: [") + "baseLines: [".length;
    const secondSlot = firstSlot + relative.length + 2;
    for (const [offset, token, direction, expected] of [
      [firstSlot, relative, inModule ? "shorten" : "expand", variants[1]],
      [secondSlot, "Extra", "expand", variants[2]]
    ] as const) {
      const edit = queryDslReferenceSpellingEdits(snapshot(baseline), proof.compiled, offset + token.length)[direction];
      expect(edit, `exact authored ${token}`).toMatchObject({
        from: offset, to: offset + token.length, expectedText: token
      });
      const result = baseline.slice(0, edit!.from) + edit!.newText + baseline.slice(edit!.to);
      expect(result).toBe(expected);
    }
    if (inModule) {
      const unused = baseline.replace("\ninstance One = Panel()", "");
      const source = snapshot(unused);
      const edit = queryDslReferenceSpellingEdits(source, compile(unused, true), firstSlot + relative.length).shorten;
      expect(edit).toEqual({ from: firstSlot, to: firstSlot + relative.length, expectedText: relative, newText: "Piece" });
    }
    for (const text of variants) {
      const compiled = compile(text, true);
      expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
      const groupReference = text.indexOf("baseLines: [") + "baseLines: [".length;
      const definitionName = text.indexOf("group Piece") + "group ".length;
      const first = text === variants[1] ? other : relative;
      expect(queryDslDefinition({ source: snapshot(text), position: groupReference + first.length - 1, semantic: semantic(text, true) })?.declarationRange)
        .toEqual({ from: definitionName, to: definitionName + "Piece".length });
      const evaluated = evaluateElements(
        compiled.document!.elements,
        buildEvaluationOptions({ compiledDocument: compiled as LastGoodDslDocument, evaluationLimitIndex: undefined })
      );
      expect(evaluated.errors).toEqual([]);
      const outputs = [...(evaluated.mirrorCopyPreviews?.values() ?? [])];
      const idOf = (name: string) => compiled.document!.elements.find(element =>
        element.name === name || element.name.endsWith(" " + name))?.id;
      expect(outputs).toHaveLength(1);
      expect(outputs[0]!.groups.map(group => group.sourceElementId)).toEqual(
        ["First", "Second", "Extra", "First", "Second"].map(idOf));
      expect(new Set(outputs[0]!.groups.map(group => group.sourceElementId)).size).toBe(3);
    }
  });

  it("#2121 G2 refuses to shorten a Group reference into its same-name shadow", () => {
    const text = ["nui 1", "namespace Members {", "  line Root = segment(start: (2, 3), end: (8, 3))", "}",
      "namespace Local {", "  namespace Members {", "    line Inner = segment(start: (6, 7), end: (10, 7))", "  }",
      "  line Copy = mirrorCopy(axis1: (0, 0), axis2: (0, 100), baseLines: [::Members, Members])", "}"].join("\n");
    const compiled = compile(text, true);
    expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
    const selected = text.indexOf("::Members");
    expect(queryDslReferenceSpellingEdits(snapshot(text), compiled, selected + 4)).toEqual({});
    const local = text.lastIndexOf("Members]");
    expect(queryDslReferenceSpellingEdits(snapshot(text), compiled, local + 2).expand)
      .toMatchObject({ from: local, expectedText: "Members", newText: "::Local::Members" });
  });

  it("reports the deprecated spelling on its own source token", () => {
    const legacy = specimen.replace("Shell::Piece, Extra", "@Shell::Piece, Extra");
    const c = compile(legacy);
    const diagnostic = c.diagnostics.find(d => d.code === "mirror-copy-legacy-group-selector");
    const from = legacy.indexOf("@Shell::Piece");
    expect(diagnostic?.severity).toBe("error");
    expect(diagnostic?.physicalSpan?.segments).toEqual([{ from, to: from + "@Shell::Piece".length }]);
  });

  it("navigates the authored Group rather than its expanded member and completes bare names", () => {
    const qualified = specimen.indexOf("Shell::Piece") + "Shell::".length;
    const piece = specimen.indexOf("group Piece") + "group ".length;
    expect(queryDslDefinition({ source: snapshot(specimen), position: qualified + 1, semantic: semantic(specimen) })?.declarationRange)
      .toEqual({ from: piece, to: piece + "Piece".length });
    const qualifiedChoices = queryDslCompletion({ source: snapshot(specimen), position: qualified, semantic: semantic(specimen) });
    expect(qualifiedChoices?.candidates).toContainEqual(expect.objectContaining({ label: "Piece", sourceText: "Piece" }));
    const bare = specimen.replace("Shell::Piece, Extra", "Shell, Extra");
    const start = bare.lastIndexOf("baseLines: [") + "baseLines: [".length;
    const choices = queryDslCompletion({ source: snapshot(bare), position: start, semantic: semantic(bare) });
    expect(choices?.candidates).toEqual(expect.arrayContaining([
      expect.objectContaining({ label: "Shell", sourceText: "Shell" }),
      expect.objectContaining({ label: "Extra" })
    ]));
    expect(choices?.candidates.some(candidate => candidate.label === "Piece")).toBe(false);
  });


  it("preserves independent shadowed Group identities through formatting and reload", () => {
    const source = [
      "nui 1",
      "namespace Members {",
      "line Root = segment(start: (2, 3), end: (8, 3))",
      "}",
      "namespace Local {",
      "namespace Members {",
      "line Inner = segment(start: (6, 7), end: (10, 7))",
      "}",
      "line LocalMirror = mirrorCopy(axis1:(0,0), axis2:(0,100), baseLines:[Members])",
      "}",
      "line RootMirror = mirrorCopy(axis1:(0,0), axis2:(0,100), baseLines:[Members])"
    ].join("\n");
    const edits = queryDslFormatting({ normalizedSource: source, options: { tabSize: 2, insertSpaces: true } });
    const formatted = [...edits].sort((left, right) => right.range.from - left.range.from)
      .reduce((text, edit) => text.slice(0, edit.range.from) + edit.newText + text.slice(edit.range.to), source);
    expect(formatted.match(/baseLines:\s*\[Members\]/g)).toHaveLength(2);
    expect(formatted).not.toContain("@Members");

    const compiled = compile(formatted);
    expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
    const evaluation = evaluateElements(
      compiled.document!.elements,
      buildEvaluationOptions({ compiledDocument: compiled as LastGoodDslDocument, evaluationLimitIndex: undefined })
    );
    expect(evaluation.errors).toEqual([]);
    for (const [mirror, expected] of [["LocalMirror", "Inner"], ["RootMirror", "Root"]] as const) {
      const e = compiled.document!.elements.find(element => element.name === mirror)!;
      const sourceElement = compiled.document!.elements.find(element => element.name === expected)!;
      expect(evaluation.mirrorCopyPreviews?.get(e.id)?.groups.map(group => group.sourceElementId)).toEqual([sourceElement.id]);
    }
    const uses = [...formatted.matchAll(/\[Members\]/g)].map(match => match.index + 1);
    const declarations = [...formatted.matchAll(/group Members/g)].map(match => match.index + "group ".length);
    for (const [use, target] of [[uses[0]!, declarations[1]!], [uses[1]!, declarations[0]!]]) {
      const input = { source: snapshot(formatted), semantic: semantic(formatted), position: use + 1 };
      expect(queryDslDefinition(input)?.declarationRange).toEqual({ from: target, to: target + 7 });
      expect(queryDslReferences(input)?.referenceRanges).toEqual([{ from: use, to: use + 7 }]);
    }
  });


  it("rejects unresolved and non-path members rather than drawing a partial mirror", () => {
    for (const invalid of ["Unknown", "Count", "Shell[0]", "Paths[99]"]) {
      const source = specimen.replace("line Copied", "const Count: number = 3\nconst Paths: path[] = [Extra]\nline Copied")
        .replace("Shell::Piece, Extra", `Shell::Piece, ${invalid}`);
      const result = compile(source);
      if (!result.document) {
        expect(result.diagnostics.some(diagnostic => diagnostic.severity === "error"), invalid).toBe(true);
        continue;
      }
      const evaluation = evaluateElements(
        result.document.elements,
        buildEvaluationOptions({ compiledDocument: result as LastGoodDslDocument, evaluationLimitIndex: undefined })
      );
      const copied = result.document.elements.find(element => element.name === "Copied")!;
      expect(evaluation.errors.some(error => error.elementId === copied.id), invalid).toBe(true);
      expect(evaluation.mirrorCopyPreviews?.has(copied.id) ?? false, invalid).toBe(false);
    }
  });

});
