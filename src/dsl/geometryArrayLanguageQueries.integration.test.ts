import { describe, expect, it } from "vitest";
import { compileDslDocument, type CompiledDslDocument } from "@nuinuicad/nui-language";
import { parseDslSnapshot } from "@nuinuicad/nui-language";
import { queryDslDefinition } from "@nuinuicad/nui-language";
import { queryDslReferences } from "@nuinuicad/nui-language";
import { planDslRenameEdits, planDslRenameEditsResult } from "@nuinuicad/nui-language";

const revision = 7;

const compile = (source: string, authored?: true): CompiledDslDocument => {
  const parsed = parseDslSnapshot({ normalizedSource: source, sourceRevision: revision }, authored);
  return compileDslDocument(source, {
    preparsed: parsed,
    stagedRootScalarReferenceRoles: authored,
    assignedStatementIds: new Map(parsed.statements.map((_, index) => [index, `array-query:${index}`]))
  });
};

const semantic = (source: string, authored?: true) => ({ sourceRevision: revision, sourceText: source, compiled: compile(source, authored) });
const sourceSnapshot = (source: string) => ({ normalizedSource: source, sourceRevision: revision });
const positionAt = (source: string, token: string, occurrence = 0) => {
  let index = -1;
  for (let count = 0; count <= occurrence; count += 1) index = source.indexOf(token, index + 1);
  if (index < 0) throw new Error(`missing token ${token}`);
  return index + token.length;
};

const source = [
  "nui 1",
  "point A = coordinate(x: 0, y: 0)",
  "point B = coordinate(x: 10, y: 0)",
  "line L = segment(start: A, end: B)",
  "const lines: line[] = [L, L]",
  "const paths: path[] = lines",
  "module M(items: path[]) {",
  "  const local: path[] = items",
  "  export { local: local }",
  "}"
].join("\n");

describe("geometry array language queries", () => {
  it("renames a numeric geometry range binder without capturing its outer bound", () => {
    const source = [
      "nui 1",
      "const i: number = 0",
      "const points: point[] = for i in range(min: i, max: 4, step: 1) { coordinate(x: i * 10, y: 0) }"
    ].join("\n");
    const input = { source: sourceSnapshot(source), semantic: semantic(source, true) };
    const outer = source.indexOf("const i") + "const ".length;
    const declaration = source.indexOf("for i") + "for ".length;
    const bound = source.indexOf("min: i") + "min: ".length;
    const body = source.indexOf("x: i") + "x: ".length;
    expect(queryDslDefinition({ ...input, position: body })?.declarationRange.from).toBe(declaration);
    expect(queryDslDefinition({ ...input, position: bound })?.declarationRange.from).toBe(outer);
    const plan = planDslRenameEdits(input, body, "member");
    expect(plan?.edits.map(edit => edit.from)).toEqual([declaration, body]);
  });


  it("uses the existing Definition/References index for named array aliases", () => {
    const compiled = compile(source);
    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    const definition = queryDslDefinition({
      source: sourceSnapshot(source),
      position: positionAt(source, "= lines"),
      semantic: { sourceRevision: revision, sourceText: source, compiled }
    });
    expect(definition).not.toBeNull();
    expect(source.slice(definition!.referenceRange.from, definition!.referenceRange.to)).toBe("lines");
    expect(source.slice(definition!.declarationRange.from, definition!.declarationRange.to)).toBe("lines");

    const references = queryDslReferences({
      source: sourceSnapshot(source),
      position: source.indexOf("const lines") + "const ".length + 1,
      semantic: { sourceRevision: revision, sourceText: source, compiled }
    });
    expect(references).not.toBeNull();
    expect(source.slice(references!.declarationRange.from, references!.declarationRange.to)).toBe("lines");
    expect(references!.referenceRanges.map((range) => source.slice(range.from, range.to))).toEqual(["lines"]);
  });

  it("maps array members and Module array parameters to their existing semantic declarations", () => {
    const compiled = compile(source);
    const member = queryDslDefinition({
      source: sourceSnapshot(source),
      position: positionAt(source, "[L", 0),
      semantic: { sourceRevision: revision, sourceText: source, compiled }
    });
    expect(member).not.toBeNull();
    expect(source.slice(member!.declarationRange.from, member!.declarationRange.to)).toBe("L");

    const parameter = queryDslDefinition({
      source: sourceSnapshot(source),
      position: positionAt(source, "= items"),
      semantic: { sourceRevision: revision, sourceText: source, compiled }
    });
    expect(parameter).not.toBeNull();
    expect(source.slice(parameter!.declarationRange.from, parameter!.declarationRange.to)).toBe("items");
  });

  it("feeds named array occurrences into the existing Rename planner", () => {
    const plan = planDslRenameEdits(
      { source: sourceSnapshot(source), semantic: semantic(source) },
      source.indexOf("const lines") + "const ".length + 1,
      "edges"
    );
    expect(plan).not.toBeNull();
    expect(plan!.edits.map((edit) => source.slice(edit.from, edit.to))).toEqual(["lines", "lines"]);
    expect(plan!.edits.every((edit) => edit.newText === "edges")).toBe(true);
  });
  it.each([
    ["path", "boolean", "if (flag) { [A] } else { [] }", "true", "line A = segment(start: (0, 0), end: (1, 0))"],
    ["point", "boolean", "if (flag) { [A] } else { [] }", "true", "point A = coordinate(x: 0, y: 0)"],
    ["path", "choice(first, second)", "match flag { @first => [A] @second => [] }", "@first", "line A = segment(start: (0, 0), end: (1, 0))"]
  ])("resolves and renames a %s[] controller through its parameter slot", (type, parameterType, expression, argument, element) => {
    const text = `nui 1
module Draft(flag: ${parameterType}) {
  ${element}
  const members: ${type}[] = ${expression}
  point Count = coordinate(x: members.length, y: 0)
}
instance Use = Draft(flag: ${argument})`;
    const snapshot = { source: sourceSnapshot(text), semantic: semantic(text) };
    const [declaration, reference, label] = Array.from(text.matchAll(/flag/g), match => ({
      from: match.index, to: match.index + match[0].length
    }));
    expect(snapshot.semantic.compiled.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
    expect(queryDslDefinition({ ...snapshot, position: reference!.from + 1 })).toMatchObject({
      referenceRange: reference, declarationRange: declaration
    });
    expect(queryDslReferences({ ...snapshot, position: reference!.from + 1 })).toMatchObject({
      declarationRange: declaration, referenceRanges: [reference, label]
    });
    const plan = planDslRenameEdits(snapshot, reference!.from + 1, "selected");
    expect(plan?.edits.map(({ from, to }) => ({ from, to }))).toEqual([declaration, reference, label]);
    expect(plan?.edits.every(edit => edit.newText === "selected")).toBe(true);
  });

  it("uses the resolved array identity for a pure Join collection reference", () => {
    const text = `nui 1
line A = segment(start: (0, 0), end: (10, 0))
const edges: path[] = if (true) { [A] } else { [] }
const joined: path = join(paths: edges, closed: false)
point Read = coordinate(x: joined#length, y: 0)`;
    const snapshot = { source: sourceSnapshot(text), semantic: semantic(text, true) };
    const position = positionAt(text, "paths: edges");
    expect(queryDslDefinition({ ...snapshot, position })).toMatchObject({
      declarationRange: { from: text.indexOf("edges"), to: text.indexOf("edges") + 5 },
      referenceRange: { from: position - 5, to: position }
    });
    const result = planDslRenameEditsResult(snapshot, position - 1, "outline");
    expect(result, JSON.stringify(result)).toMatchObject({ status: "ok" });
    if (result.status === "ok") expect(result.plan.edits.map(edit => text.slice(edit.from, edit.to))).toEqual(["edges", "edges"]);
  });

});

it("#1967 keeps public drawable array members distinct from the exported array alias", () => {
  const text = [
    "nui 1", "module Provider() {",
    "  namespace Inner {", "    point Hidden = coordinate(x: 2, y: 3)", "  }",
    "  point Local = coordinate(x: 4, y: 5)",
    "  const hiddenPins: point[] = [Local]",
    "  export { tip: Inner::Hidden, pins: hiddenPins }", "}",
    "instance A = Provider()", "instance B = Provider()",
    "const Flat: point[] = [A.tip, B.tip]",
    "const Conditional: point[] = if (true) { [A.tip] } else { [B.tip] }",
    "const Alias: point[] = A.pins"
  ].join("\n");
  const snapshot = { source: sourceSnapshot(text), semantic: semantic(text, true) };
  expect(snapshot.semantic.compiled.diagnostics.filter(row => row.severity === "error")).toEqual([]);
  const range = (from: number, length = 3) => ({ from, to: from + length });
  const declaration = range(text.indexOf("tip:"));
  const members = [...text.matchAll(/[AB]\.tip/g)].map(match => range(match.index + 2));
  for (const member of members) {
    const position = member.from + 1;
    expect(queryDslDefinition({ ...snapshot, position })).toMatchObject({
      referenceRange: member, declarationRange: declaration
    });
    expect(queryDslReferences({ ...snapshot, position })).toMatchObject({ declarationRange: declaration, referenceRanges: members });
  }
  const alias = range(text.lastIndexOf("A.pins") + 2, 4);
  expect(queryDslDefinition({ ...snapshot, position: alias.from + 1 })).toMatchObject({
    referenceRange: alias, declarationRange: range(text.indexOf("pins:"), 4)
  });
  const plan = planDslRenameEdits(snapshot, members[0]!.from + 1, "visibleTip");
  expect(plan?.edits).toEqual([declaration, ...members].map(span => ({ ...span, expectedText: "tip", newText: "visibleTip" })));
});

describe("typed coordinate collection operand references", () => {
  it("keeps root scalar identity across named and inline point arrays", () => {
    const source = [
      "nui 1",
      "module Relay(input:point[]) {",
      "const alias:point[]=input",
      "export {out:alias}",
      "}",
      "const val:number=13",
      "const points:point[]=[(val*2,val+1)]",
      "instance A=Relay(input:[(val,0)])",
      "point Marker=coordinate(x:points[0]#x,y:A.out[0]#y)"
    ].join("\n");
    const input={source:sourceSnapshot(source),semantic:semantic(source,true)};
    const declaration=source.indexOf("const val")+"const ".length;
    const uses=[source.indexOf("val*2"),source.indexOf("val+1"),source.indexOf("val,0")];
    for(const position of uses){
      expect(queryDslDefinition({...input,position})?.declarationRange.from).toBe(declaration);
    }
    const rename=planDslRenameEdits(input,declaration,"size");
    expect(rename?.edits.map(edit=>edit.from).sort((a,b)=>a-b)).toEqual([declaration,...uses]);
  });

  it("keeps a caller Module parameter distinct from the same name in a callee", () => {
    const source=[
      "nui 1",
      "module Relay(input:point[],n:number) {",
      "point Local=coordinate(x:n,y:0)",
      "const alias:point[]=input",
      "export {out:alias}",
      "}",
      "module Host(n:number) {",
      "const own:point[]=[(n+1,n)]",
      "instance A=Relay(input:[(n,n*2)],n:99)",
      "point Marker=coordinate(x:A.out[0]#x,y:own[0]#y)",
      "export {Marker}",
      "}",
      "instance H=Host(n:13)"
    ].join("\n");
    const input={source:sourceSnapshot(source),semantic:semantic(source,true)};
    const declaration=source.indexOf("Host(n:")+"Host(".length;
    const uses=[source.indexOf("n+1"),source.indexOf("n)]"),source.indexOf("(n,n*2)")+1,source.indexOf("n*2")];
    for(const position of uses){
      expect(queryDslDefinition({...input,position})?.declarationRange.from).toBe(declaration);
    }
    const rename=planDslRenameEdits(input,declaration,"width");
    expect(rename?.edits.map(edit=>edit.from).sort((a,b)=>a-b)).toEqual([declaration,...uses,source.indexOf("Host(n:13)")+"Host(".length]);
  });
});
