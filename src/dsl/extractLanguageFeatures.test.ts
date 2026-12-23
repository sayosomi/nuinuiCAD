import { describe, expect, it } from "vitest";
import { compileFreshCanonicalText, compileCanonicalText } from "@nuinuicad/nui-language/document";
import { createDslSemanticOccurrenceIndex, queryDslDefinition, queryDslReferences, planDslRenameEditsResult, queryDslCompletion } from "@nuinuicad/nui-language";

const text = `nui 1
line L = segment(start: (0,0), end: (100,0))
point Cut = coordinate(x: 40, y: 0)
extract E(source: L, parts: [lower: start..Cut, upper: Cut..end])
reverse E.upper()
const Value: number = E.upper#length
`;
const context = (source = text) => {
  const result = compileFreshCanonicalText(source, true);
  if (result.status === "fatal") throw new Error(JSON.stringify(result.diagnostics));
  return { result, source: { normalizedSource: source, sourceRevision: result.doc.spans.sourceMap.sourceRevision }, semantic: { sourceRevision: result.doc.spans.sourceMap.sourceRevision, compiled: result.doc } };
};

describe("extract source language features", () => {
  it("navigates and finds references to a part and its virtual namespace", () => {
    const c = context();
    const part = queryDslDefinition({ ...c, position: text.lastIndexOf("upper") + 2 });
    expect(part?.declarationRange).toEqual({
      from: text.indexOf("upper:"),
      to: text.indexOf("upper:") + "upper".length
    });
    const headStart = text.lastIndexOf("E.upper");
    const head = queryDslDefinition({ ...c, position: headStart });
    const extractStart = text.indexOf("extract E") + "extract ".length;
    expect(head).toEqual({
      referenceRange: { from: headStart, to: headStart + 1 },
      declarationRange: { from: extractStart, to: extractStart + 1 }
    });
    const refs = queryDslReferences({ ...c, position: text.indexOf("upper:") + 1 });
    expect(refs?.referenceRanges).toEqual([text.indexOf("E.upper"), text.lastIndexOf("E.upper")].map(head => ({
      from: head + "E.".length, to: head + "E.upper".length
    })));
    const original = queryDslDefinition({ ...c, position: text.indexOf("source: L") + "source: ".length });
    const originalStart = text.indexOf("line L") + "line ".length;
    expect(original?.declarationRange).toEqual({ from: originalStart, to: originalStart + "L".length });
  });
  it("#2389 binds only boundary receiver spans in Definition, References and Rename", () => {
    const source = [
      "nui 1", "line L = segment(start: (0,0), end: (100,0))",
      "line Guide = segment(start: (20,0), end: (70,0))",
      "extract E(source: L, parts: [middle: Guide#start..Guide#end])"
    ].join("\n");
    const c = context(source);
    const declaration = source.indexOf("line Guide") + "line ".length;
    const starts = [source.indexOf("Guide#start"), source.indexOf("Guide#end")];
    const range = (from: number) => ({ from, to: from + "Guide".length });
    expect(queryDslReferences({ ...c, position: declaration + 1 })?.referenceRanges).toEqual(starts.map(range));
    for (const from of starts) {
      expect(queryDslDefinition({ ...c, position: from + 1 })).toMatchObject({
        referenceRange: range(from), declarationRange: range(declaration)
      });
      const plan = planDslRenameEditsResult(c, from + 1, "Control");
      expect(plan.status).toBe("ok");
      if (plan.status !== "ok") throw Error(JSON.stringify(plan));
      expect(plan.plan.edits).toEqual([declaration, ...starts].map(position => ({
        ...range(position), expectedText: "Guide", newText: "Control"
      })));
    }
    const completionSource = source.replace("Guide#end", "Guide#");
    const draft = compileFreshCanonicalText(completionSource, true).currentCompiled;
    const completion = queryDslCompletion({
      source: { normalizedSource: completionSource, sourceRevision: draft.spans.sourceMap.sourceRevision },
      semantic: { compiled: draft, sourceRevision: draft.spans.sourceMap.sourceRevision },
      position: completionSource.lastIndexOf("Guide#") + "Guide#".length
    });
    expect(completion?.candidates.map(candidate => candidate.label)).toEqual(expect.arrayContaining(["start", "end"]));
    expect(completion?.replacementRange).toEqual({ from: starts[1]! + "Guide#".length, to: starts[1]! + "Guide#".length });
  });

  const line = (name: string) => `line ${name} = segment(start: (20,0), end: (70,0))`;
  const mainLine = "line L = segment(start: (0,0), end: (100,0))";
  const completeAtMarker = (lines: readonly string[]) => {
    const marked = ["nui 1", ...lines].join("\n");
    const position = marked.indexOf("|");
    const source = marked.slice(0, position) + marked.slice(position + 1);
    const compiled = compileFreshCanonicalText(source, true).currentCompiled;
    const sourceRevision = compiled.spans.sourceMap.sourceRevision;
    return { source, position, compiled, result: queryDslCompletion({
      source: { normalizedSource: source, sourceRevision }, semantic: { compiled, sourceRevision }, position
    }) };
  };
  it.each([
    { name: "left", lines: [mainLine, line("Guide"), "extract E(source: L, parts: [edge: Guide#|..end])"], fromDelta: 0, toDelta: 0, labels: ["start", "end"] },
    { name: "right, partial with tail", lines: [mainLine, line("Guide"), "extract E(source: L, parts: [edge: start..Guide#st|art])"], fromDelta: -2, toDelta: 3, labels: ["start", "end"] },
    { name: "later drawable", lines: [mainLine, "extract E(source: L, parts: [edge: Guide#|..end])", line("Guide")], fromDelta: 0, toDelta: 0, labels: ["start", "end"] },
    { name: "later generated part", lines: [mainLine, line("Guide"), "extract E(source: L, parts: [edge: Seed.inner#|..end])", "extract Seed(source: Guide, parts: [inner: start..end])"], fromDelta: 0, toDelta: 0, labels: ["start", "end"] },
    { name: "Group", lines: [mainLine, line("Guide"), "namespace G {", line("Guide"), "}", "extract E(source: L, parts: [edge: G::Guide#|..end])"], fromDelta: 0, toDelta: 0, labels: ["start", "end"] },
    { name: "Module argument", lines: ["module Piece(decoy: path, guide: path) {", mainLine, "extract E(source: L, parts: [edge: guide#|..end])", "}", line("Guide"), "instance A = Piece(decoy: Guide, guide: Guide)"], fromDelta: 0, toDelta: 0, labels: ["start", "end"] },
    { name: "public export", lines: [mainLine, "module Piece() {", line("Other"), line("Backing"), "export { Decoy: Other, Guide: Backing }", "}", "instance A = Piece()", "extract E(source: L, parts: [edge: A.Guide#|..end])"], fromDelta: 0, toDelta: 0, labels: ["start", "end"] },
    { name: "generated part", lines: [mainLine, line("Guide"), "extract Seed(source: Guide, parts: [inner: start..end])", "extract E(source: L, parts: [edge: Seed.inner#|..end])"], fromDelta: 0, toDelta: 0, labels: ["start", "end"] }
  ])("#2389 completes only a $name endpoint selector", ({ name, lines, fromDelta, toDelta, labels }) => {
    const { source, position, compiled, result } = completeAtMarker(lines);
    const from = position + fromDelta, to = position + toDelta;
    expect(result?.replacementRange).toEqual({ from, to });
    expect(result?.candidates.map(candidate => candidate.label).sort()).toEqual([...labels].sort());
    const receiverEnd = source.lastIndexOf("#", position) + 1;
    expect(from).toBe(receiverEnd);
    const statementIds = compiled.statementMap?.statementIdByStatementIndex;
    if (!statementIds) throw new Error("Expected canonical statement identities");
    const declarationId = (index: number) => {
      const id = statementIds.get(index);
      if (!id) throw new Error(`Expected the identity of authored statement ${index}`);
      return id;
    };
    let expectedIdentity: string;
    if (name === "Module argument" || name === "public export") {
      const owner = compiled.statements.findIndex(statement => statement.kind === "moduleDefinition" && statement.name === "Piece");
      const header = compiled.statements[owner];
      const ownerId = declarationId(owner);
      if (header?.kind !== "moduleDefinition") throw new Error("Expected authored Module header");
      if (name === "Module argument") {
        expect(compiled.moduleSemanticAnalysis).toBeUndefined();
        expect(header.parameters.map(parameter => parameter.name)).toEqual(["decoy", "guide"]);
        expect(header.parameters[1]?.valueType).toEqual({ kind: "path" });
        expectedIdentity = `module-parameter:${ownerId}:1`;
      } else {
        const table = compiled.statements.find(statement => statement.kind === "moduleExportBlock");
        expect(table?.entries.map(entry => entry.name)).toEqual(["Decoy", "Guide"]);
        expectedIdentity = `module-export-slot:${JSON.stringify([null, ownerId, 1])}`;
      }
    } else if (name.endsWith("generated part")) {
      const seed = compiled.statements.findIndex(statement => statement.kind === "extract" && statement.name === "Seed");
      expect(seed).toBeGreaterThanOrEqual(0);
      expectedIdentity = declarationId(compiled.statements.findIndex(statement =>
        statement.kind === "element" && statement.name === "inner" && statement.extractPart?.declarationIndex === seed));
    } else {
      const group = compiled.statements.findIndex(statement => statement.kind === "namespace" && statement.name === "G");
      expectedIdentity = declarationId(compiled.statements.findIndex(statement => statement.kind === "element" &&
        statement.name === "Guide" && (name === "Group" ? statement.enclosing?.statementIndex === group : !statement.enclosing)));
    }
    for (const candidate of result!.candidates) {
      expect(candidate).toMatchObject({ kind: "property", identity: `${expectedIdentity}:${candidate.label}` });
      const applied = source.slice(0, from) + (candidate.sourceText ?? candidate.label) + source.slice(to);
      const independent = ["nui 1", ...lines].join("\n").replace(/#(?:st)?\|(?:art)?/, `#${candidate.label}`);
      expect(applied).toBe(independent);
      expect(context(applied).result.doc.diagnostics).toEqual([]);
    }
  });

  it.each(["P#", "n#", "Missing#", "Guide?#", "Guide#start#",
    "Guide#st|art#x", "A.Backing#"])("#2389 offers no endpoint or destructive bare fallback for %s", (receiver) => {
    const { result } = completeAtMarker([mainLine, line("Guide"), "point P = coordinate(x: 20, y: 0)",
      "const n: number = 3", "module Piece() {", line("Backing"), "}", "instance A = Piece()",
      `extract E(source: L, parts: [edge: ${receiver.includes("|") ? receiver : receiver + "|"}..end])`]);
    expect(result?.candidates.some(candidate => candidate.label === "start" || candidate.label === "end") ?? false).toBe(false);
  });

  it("#2389 refuses an actual optional live Module parameter without a semantic catalog", () => {
    const { compiled, result, position } = completeAtMarker([
      "module Piece(guide: path?, control: path) {", mainLine,
      "extract E(source: L, parts: [edge: guide#|..control#end])", "}"
    ]);
    expect(compiled.moduleSemanticAnalysis).toBeUndefined();
    const header = compiled.statements.find(statement => statement.kind === "moduleDefinition");
    expect(header?.parameters.map(parameter => [parameter.name, parameter.valueType])).toEqual([
      ["guide", { kind: "optional", valueType: { kind: "path" } }], ["control", { kind: "path" }]
    ]);
    expect(result?.replacementRange).toEqual({ from: position, to: position });
    expect(result?.candidates).toEqual([]);
  });

  it("#2389 keeps bare sentinels and a named point without a geometry selector", () => {
    const { result, position } = completeAtMarker([mainLine, "point P = coordinate(x: 20, y: 0)",
      "extract E(source: L, parts: [edge: |start..end])"]);
    expect(result?.replacementRange).toEqual({ from: position, to: position });
    expect(result?.candidates.map(candidate => candidate.label)).toEqual(expect.arrayContaining(["start", "end", "P"]));
  });

  it("keeps an unqualified geometry reference on its existing declaration", () => {
    const source = `nui 1
line E = segment(start: (0,0), end: (10,0))
point Use = offset(from: E#start, dx: 1, dy: 0)
line UseBare = from(source: E)
`;
    const c = context(source);
    const direct = queryDslDefinition({ ...c, position: source.indexOf("E#start") });
    const declarationStart = source.indexOf("line E") + "line ".length;
    expect(direct?.declarationRange).toEqual({ from: declarationStart, to: declarationStart + "E".length });
    const bare = queryDslDefinition({ ...c, position: source.indexOf("E)") });
    expect(bare?.declarationRange).toEqual({ from: declarationStart, to: declarationStart + "E".length });
  });
  it.each([["upper:", "top", "E.top"], ["extract E", "Armhole", "Armhole.upper"]])("renames %s through the established F2 edit boundary", (token, name, expected) => {
    const c = context();
    const offset = token === "extract E" ? text.indexOf(token) + 8 : text.indexOf(token) + 1;
    const plan = planDslRenameEditsResult(c, offset, name);
    expect(plan.status).toBe("ok");
    if (plan.status !== "ok") throw new Error(JSON.stringify(plan));
    const renamed = [...plan.plan.edits].sort((a,b) => b.from-a.from).reduce((s,e) => s.slice(0,e.from)+e.newText+s.slice(e.to), text);
    expect(renamed).toContain(expected);
    const after = compileCanonicalText(c.result, renamed);
    expect(after.status).not.toBe("fatal");
    const beforeIds = c.result.doc.document.elements.filter(e => ["lower","upper"].includes(e.name)).map(e => e.id);
    expect(after.doc.document.elements.filter(e => ["lower","upper","top"].includes(e.name)).map(e => e.id)).toEqual(beforeIds);
  });
  it("uses the same extract head identity and edit set from its declaration and references", () => {
    const c = context();
    const declarationFrom = text.indexOf("extract E") + "extract ".length;
    const referenceOffsets = [text.indexOf("E.upper"), text.lastIndexOf("E.upper")];
    const occurrences = createDslSemanticOccurrenceIndex(c.result.doc).occurrences;
    const declarationIdentity = occurrences.find((occurrence) =>
      occurrence.kind === "declaration" && occurrence.from === declarationFrom && occurrence.to === declarationFrom + 1
    )?.identity;
    expect(declarationIdentity).toMatchObject({ kind: "source" });
    for (const referenceFrom of referenceOffsets) {
      const referenceIdentity = occurrences.find((occurrence) =>
        occurrence.kind === "reference" && occurrence.from === referenceFrom && occurrence.to === referenceFrom + 1
      )?.identity;
      expect(referenceIdentity).toEqual(declarationIdentity);
    }

    const fromDeclaration = planDslRenameEditsResult(c, declarationFrom, "Armhole");
    const fromReference = planDslRenameEditsResult(c, referenceOffsets[0]!, "Armhole");
    expect(fromDeclaration.status).toBe("ok");
    expect(fromReference.status).toBe("ok");
    if (fromDeclaration.status !== "ok" || fromReference.status !== "ok") return;
    expect(fromReference.plan.target).toMatchObject({ oldName: "E" });
    expect(fromDeclaration.plan.target).toMatchObject({ oldName: "E" });
    expect(fromReference.plan.edits).toEqual(fromDeclaration.plan.edits);
    expect(fromDeclaration.plan.edits.map((edit) => [edit.from, edit.to, edit.expectedText, edit.newText])).toEqual([
      [declarationFrom, declarationFrom + 1, "E", "Armhole"],
      ...referenceOffsets.map((from) => [from, from + 1, "E", "Armhole"])
    ]);
    const renamed = [...fromDeclaration.plan.edits].sort((a, b) => b.from - a.from)
      .reduce((source, edit) => source.slice(0, edit.from) + edit.newText + source.slice(edit.to), text);
    expect(renamed).toBe(text
      .replace("extract E(", "extract Armhole(")
      .replace("E.upper()", "Armhole.upper()")
      .replace("E.upper#length", "Armhole.upper#length"));
    expect(renamed).toContain("parts: [lower: start..Cut, upper: Cut..end]");
    expect(compileCanonicalText(c.result, renamed).status).toBe("valid");
  });
  it("offers qualified part completion", () => {
    const input = `${text}\nreverse E.`;
    const draft = compileFreshCanonicalText(input, true);
    const compiled = draft.currentCompiled;
    const c = { source: { normalizedSource: input, sourceRevision: compiled.spans.sourceMap.sourceRevision }, semantic: { sourceRevision: compiled.spans.sourceMap.sourceRevision, compiled } };
    const completion = queryDslCompletion({ ...c, position: input.length });
    expect(completion?.candidates.map(c => c.label)).toEqual(["E.lower", "E.upper"]);
    expect(completion?.replacementRange).toEqual({ from: input.length - "E.".length, to: input.length });
  });
  it("gives a moved part a new owner identity even when both extract heads remain", () => {
    const initial = `nui 1\nline L = segment(start: (0,0), end: (100,0))\nextract One(source: L, parts: [stay: start..end, moving: start..end])\nextract Two(source: L, parts: [stay: start..end])`;
    const before = compileFreshCanonicalText(initial, true);
    const after = compileCanonicalText(before, initial.replace("stay: start..end, moving: start..end", "stay: start..end").replace("extract Two(source: L, parts: [stay: start..end])", "extract Two(source: L, parts: [stay: start..end, moving: start..end])"));
    expect(after.status).toBe("valid");
    expect(after.doc.document.elements.find(e => e.name === "moving")!.id).not.toBe(before.doc.document.elements.find(e => e.name === "moving")!.id);
    expect(after.doc.document.elements.filter(e => e.name === "stay").map(e => e.id)).toEqual(before.doc.document.elements.filter(e => e.name === "stay").map(e => e.id));
  });
  it.each(["Common", "Local", "finished"])("renames authored head/part Style and layer %s once per token", name => {
    const input = `nui 1\nstyle Common {\n  color: #123456,\n}\nstyle Local {\n  width: 2px,\n}\nlayer finished\nline L = segment(start: (0,0), end: (100,0))\nextract E[Common] in finished(source: L, parts: [a: start..end, b[Local]: start..end])`;
    const c = context(input);
    const offset = name === "finished" ? input.indexOf("layer finished") + 8 : input.indexOf(`style ${name}`) + 7;
    const result = planDslRenameEditsResult(c, offset, `${name}New`);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error(JSON.stringify(result));
    expect(new Set(result.plan.edits.map(e => `${e.from}:${e.to}`)).size).toBe(result.plan.edits.length);
    const after = [...result.plan.edits].sort((a,b) => b.from-a.from).reduce((s,e) => s.slice(0,e.from)+e.newText+s.slice(e.to), input);
    expect(compileCanonicalText(c.result, after).status).toBe("valid");
  });
});

describe("#1813 independent source and generated member occurrences (F)", () => {
  it.each(["extract", "transformCopy"].flatMap(kind => ["L", "CopiedL"].map(part => [kind, part] as const)))(
    "%s / %s", (kind, part) => {
      const head = kind === "extract"
        ? `extract C(source: L, parts: [${part}: start..end])`
        : `transformCopy C(startPoint: (0, 0), parts: [${part}: L])`;
      const source = `nui 1
line L = segment(start: (0, 0), end: (10, 0))
${head}
move C.${part}(from: (0, 0), to: (0, 5))
`;
      const c = context(source);
      expect(c.result.diagnostics.filter(d => d.severity === "error")).toEqual([]);
      const original = source.indexOf("line L") + "line ".length;
      const input = kind === "extract" ? source.indexOf("source: L") + "source: ".length : source.indexOf(": L]") + 2;
      const member = source.indexOf("parts: [") + "parts: [".length;
      const qualified = source.indexOf("C.") + "C.".length;
      const range = (from: number, length: number) => ({ from, to: from + length });

      for (const [declaration, reference, name, renamed] of [
        [original, input, "L", "Original"],
        [member, qualified, part, "Copied"]
      ] as const) {
        expect(queryDslDefinition({ ...c, position: reference })?.declarationRange).toEqual(range(declaration, name.length));
        expect(queryDslReferences({ ...c, position: declaration })?.referenceRanges).toEqual([range(reference, name.length)]);
        const plan = planDslRenameEditsResult(c, reference, renamed);
        expect(plan.status).toBe("ok");
        if (plan.status !== "ok") throw new Error(JSON.stringify(plan));
        expect(plan.plan.edits.map(edit => [edit.from, edit.to, edit.newText])).toEqual([
          [declaration, declaration + name.length, renamed], [reference, reference + name.length, renamed]
        ]);
        const changed = [...plan.plan.edits].reverse()
          .reduce((text, edit) => text.slice(0, edit.from) + edit.newText + text.slice(edit.to), source);
        const after = compileCanonicalText(c.result, changed);
        expect(after.diagnostics.filter(d => d.severity === "error")).toEqual([]);
        expect(after.doc.document.elements.map(e => e.id)).toEqual(c.result.doc.document.elements.map(e => e.id));
      }
    }
  );
});
