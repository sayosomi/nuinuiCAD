import { describe, expect, it } from "vitest";
import { compileDslDocument, parseDslSnapshot } from "@nuinuicad/nui-language";
import { queryDslReferenceSpellingEdits } from "@nuinuicad/nui-language";

const fixture = (reference: string) => `nui 1
point A = coordinate(x: 0, y: 0)
namespace Front {
  point A = coordinate(x: 2, y: 0)
  point B = coordinate(x: 5, y: 0)
  line AB = segment(start: A, end: B)
  namespace Sub {
    point A = coordinate(x: 3, y: 0)
  }
  line Probe = segment(
    start: ${reference}, // leave this comment unchanged
    end: B
  )
}
`;

const sourceFor = (normalizedSource: string, sourceRevision = 17) => ({ normalizedSource, sourceRevision });
const compile = (source: ReturnType<typeof sourceFor>, authoredRoles?: true) => {
  if (!authoredRoles) return compileDslDocument(source.normalizedSource, { sourceRevision: source.sourceRevision });
  const preparsed = parseDslSnapshot(source, authoredRoles);
  return compileDslDocument(source.normalizedSource, { preparsed, stagedRootScalarReferenceRoles: authoredRoles,
    assignedStatementIds: new Map(preparsed.statements.map((_, index) => [index, `spelling:${index}`])) });
};
const proof = (compiled: ReturnType<typeof compile>, declarationIndex: number, point: string | null) => {
  expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
  const probe = compiled.sourceElementsByStatementIndex.get(9);
  const target = compiled.sourceElementsByStatementIndex.get(declarationIndex);
  expect(probe?.type).toBe("line");
  expect(target?.id).toBeDefined();
  if (probe?.type !== "line") throw new Error("Missing compiler line product");
  expect(probe.startPoint).toEqual(point === null
    ? { mode: "reference", pointId: target!.id }
    : { mode: "derived", elementId: target!.id, pointKey: point });
  expect(probe.endPoint).toEqual({ mode: "reference", pointId: compiled.sourceElementsByStatementIndex.get(4)?.id });
};

describe("#1838 S1 reference spelling: compiler-owned anchor and exact source span", () => {
  it.each([
    ["::Front::A", "A", "shorten", 3, null],
    ["A", "::Front::A", "expand", 3, null],
    ["::Front::Sub::A", "Sub::A", "shorten", 7, null],
    ["Sub::A", "::Front::Sub::A", "expand", 7, null],
    ["::Front::AB#start", "AB#start", "shorten", 5, "start"],
    ["AB#end", "::Front::AB#end", "expand", 5, "end"]
  ] as const)("%s → %s preserves the independently fixed declaration and endpoint", (before, after, direction, target, point) => {
    const source = sourceFor(fixture(before));
    const authored = point !== null ? true : undefined;
    const original = compile(source, authored);
    proof(original, target, point);
    const offset = source.normalizedSource.indexOf(`start: ${before}, //`) + "start: ".length;
    const edit = queryDslReferenceSpellingEdits(source, original, offset + before.length - 1)[direction];
    const path = before.split("#")[0]!;
    expect(edit).toEqual({ from: offset, to: offset + path.length, expectedText: path, newText: after.split("#")[0] });
    if (!edit) throw new Error("Missing edit");
    const candidate = source.normalizedSource.slice(0, edit.from) + edit.newText + source.normalizedSource.slice(edit.to);
    expect(candidate).toBe(fixture(after));
    proof(compile(sourceFor(candidate), authored), target, point);
  });

  it("refuses a spelling when the current physical owner no longer contains the selected path",()=>{
    const source=sourceFor(fixture("::Front::A")), compiled=compile(source,true);
    const at=source.normalizedSource.indexOf("start: ::Front::A")+"start: ".length;
    expect(queryDslReferenceSpellingEdits(source,compiled,at+1).shorten?.newText).toBe("A");
    const index=compiled.statements.findIndex(statement=>statement.kind==="element"&&statement.name==="Probe");
    const owner=compiled.statements[index]!;
    const statements=[...compiled.statements];
    // Text, revision and semantic carrier still match; only the compiler's
    // purported authored physical owner no longer covers the path.
    statements[index]={...owner,physicalSpan:{...owner.physicalSpan,segments:owner.physicalSpan.segments.filter(segment=>segment.to<=at||segment.from>=at+10)}};
    expect(queryDslReferenceSpellingEdits(source,{...compiled,statements},at+1)).toEqual({});
  });

  it("cannot shorten an absolute root reference to the Group's shadowing point", () => {
    const source = sourceFor(fixture("::A"));
    const compiled = compile(source);
    proof(compiled, 1, null);
    proof(compile(sourceFor(fixture("A"))), 3, null);
    expect(queryDslReferenceSpellingEdits(source, compiled, source.normalizedSource.lastIndexOf("::A"))).toEqual({});
  });

  it("changes only the selected operand when the same spelling occurs twice on one line", () => {
    const s = "nui 1\npoint A = coordinate(x: 0, y: 0)\nline L = segment(start: A, end: A)\n";
    const source = sourceFor(s);
    const offset = s.lastIndexOf("A");
    expect(queryDslReferenceSpellingEdits(source, compile(source), offset)).toEqual({
      expand: { from: offset, to: offset + 1, expectedText: "A", newText: "::A" }
    });
  });

  it("does not edit declarations, comments, coordinate literals, invalid references or stale snapshots", () => {
    for (const reference of ["A", "(2, 3)", "A[1]", "Unknown", '"A"', "AB.length"]) {
      const s = fixture(reference);
      const source = sourceFor(s);
      const compiled = compile(source);
      const atReference = s.lastIndexOf(`start: ${reference}, //`) + "start: ".length;
      const positions = [s.indexOf("point A") + 6, s.indexOf("leave this"), s.indexOf("start: (") + 1];
      if (reference !== "A") positions.push(atReference);
      for (const pos of positions.filter(x => x > 0)) expect(queryDslReferenceSpellingEdits(source, compiled, pos)).toEqual({});
      expect(queryDslReferenceSpellingEdits({ ...source, sourceRevision: 18 }, compiled, atReference)).toEqual({});
      expect(queryDslReferenceSpellingEdits({ ...source, normalizedSource: s + "\n" }, compiled, atReference)).toEqual({});
    }
  });

  it("bounds statement lookup on a large current Source", () => {
    const s = "nui 1\npoint A = coordinate(x: 0, y: 0)\n" +
      Array.from({ length: 2048 }, (_, i) => `point P${i} = coordinate(x: 1, y: 0)\n`).join("") +
      "line L = segment(start: A, end: P0)\n";
    const source = sourceFor(s);
    const compiled = compile(source);
    let statementReads = 0;
    const statements = new Proxy(compiled.statements, {
      get(target, key, receiver) {
        if (typeof key === "string" && /^\d+$/.test(key)) statementReads += 1;
        return Reflect.get(target, key, receiver);
      }
    });
    const caret = s.lastIndexOf("A");
    expect(queryDslReferenceSpellingEdits(source, { ...compiled, statements }, caret).expand?.newText).toBe("::A");
    expect(statementReads).toBeLessThan(20);
  });
});

describe("#2141 exact terminal caret", () => {
  it.each([
    ["A", "::Front::A", "expand", 3, null],
    ["::Front::A", "A", "shorten", 3, null],
    ["AB#end", "::Front::AB#end", "expand", 5, "end"],
    ["::Front::AB#start", "AB#start", "shorten", 5, "start"]
  ] as const)("preserves the bound endpoint when %s ends at the caret", (before, after, direction, target, property) => {
    const s = fixture(before);
    const source = sourceFor(s);
    const authored = property !== null ? true : undefined;
    const compiled = compile(source, authored);
    proof(compiled, target, property);
    const start = s.indexOf(`start: ${before}, //`) + "start: ".length;
    const terminal = start + before.length;
    const expected = { from: start, to: start + before.split("#")[0]!.length, expectedText: before.split("#")[0], newText: after.split("#")[0] };
    expect(queryDslReferenceSpellingEdits(source, compiled, start)[direction]).toEqual(expected);
    const edit = queryDslReferenceSpellingEdits(source, compiled, terminal)[direction];
    expect(edit).toEqual(expected);
    if (!edit) throw new Error("Missing terminal-caret edit");
    const candidate = s.slice(0, edit.from) + edit.newText + s.slice(edit.to);
    expect(candidate).toBe(fixture(after));
    proof(compile(sourceFor(candidate), authored), target, property);
    expect(queryDslReferenceSpellingEdits(source, compiled, terminal + 1)).toEqual({});
  });

  it("admits the exact end before padding or a close paren, not adjacent trivia", () => {
    const s = "nui 1\npoint A = coordinate(x: 0, y: 0)\nline L = segment(start: A  , end: A)";
    const source = sourceFor(s);
    const compiled = compile(source);
    const first = s.indexOf("A  ,");
    const last = s.lastIndexOf("A)");
    for (const at of [first, last]) {
      expect(queryDslReferenceSpellingEdits(source, compiled, at + 1).expand).toEqual({
        from: at, to: at + 1, expectedText: "A", newText: "::A"
      });
      expect(queryDslReferenceSpellingEdits(source, compiled, at + 2)).toEqual({});
    }
  });
});

it.each([
  ["::Front::AB#start", "AB#start", "shorten", 5],
  ["AB#end", "::Front::AB#end", "expand", 5],
  ["::Front::Arc#center", "Arc#center", "shorten", 6]
] as const)("#2320 changes the lexical head without rewriting the selector %s", (before, after, direction, ownerIndex) => {
  const normalizedSource = fixture(before).replace("  namespace Sub {", [
    "  arc Arc = arc(center: (7, 8), radius: 4, start: 0, end: 90, direction: @counterclockwise)",
    "  namespace Sub {"
  ].join("\n"));
  const source = sourceFor(normalizedSource, 31);
  const compileAuthored = (text: string) => compileDslDocument(text, { sourceRevision: 31, stagedRootScalarReferenceRoles: true });
  const compiled = compileAuthored(normalizedSource);
  expect(compiled.diagnostics).toEqual([]);
  const caret = normalizedSource.indexOf(before) + before.length - 1;
  const edit = queryDslReferenceSpellingEdits(source, compiled, caret)[direction];
  const marker = before.indexOf("#");
  expect(edit).toMatchObject({
    from: normalizedSource.indexOf(before), to: normalizedSource.indexOf(before) + marker,
    expectedText: before.slice(0, marker), newText: after.slice(0, after.indexOf("#"))
  });
  const patchedText = normalizedSource.slice(0, edit!.from) + edit!.newText + normalizedSource.slice(edit!.to);
  expect(patchedText).toBe(normalizedSource.replace(before, after));
  const patched = compileAuthored(patchedText);
  expect(patched.diagnostics).toEqual([]);
  const probe = patched.sourceElementsByStatementIndex.get(10);
  expect(probe).toMatchObject({ type: "line", startPoint: {
    mode: "derived", elementId: patched.sourceElementsByStatementIndex.get(ownerIndex)?.id, pointKey: after.split("#")[1]
  } });
  expect(queryDslReferenceSpellingEdits({ ...source, sourceRevision: 32 }, compiled, caret)).toEqual({});
});
