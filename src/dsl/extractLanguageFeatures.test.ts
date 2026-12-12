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
