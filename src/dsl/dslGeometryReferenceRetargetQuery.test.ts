import { describe, expect, it, vi } from "vitest";
import { dslDocument } from "@nuinuicad/nui-language";
import { compileDslDocument, type CompiledDslDocument } from "@nuinuicad/nui-language";
import { parseDslSnapshot } from "@nuinuicad/nui-language";
import {
  canRetargetGeometryReferenceAtSource,
  setDslReferencePickProbeObserverForTest,
  planDslGeometryReferenceRetargetEditsResult,
  queryDslGeometryReferenceRetargetTarget,
  type DslGeometryReferenceRetargetCandidate,
  type DslGeometryReferenceRetargetSnapshot
} from "@nuinuicad/nui-language";

const REVISION = 29;

const compileWithIds = (source: string, sourceRevision = REVISION, authoredRoles?: true): CompiledDslDocument => {
  const parsed = parseDslSnapshot({ normalizedSource: source, sourceRevision }, authoredRoles);
  return compileDslDocument(source, {
    preparsed: parsed,
    stagedRootScalarReferenceRoles: authoredRoles,
    assignedStatementIds: new Map(parsed.statements.map((_, index) => [index, `retarget-test:${index}`]))
  });
};

const snapshotFor = (source: string, sourceRevision = REVISION, compiled = compileWithIds(source, sourceRevision)): DslGeometryReferenceRetargetSnapshot => ({
  source: { normalizedSource: source, sourceRevision },
  semantic: { sourceRevision, sourceText: source, compiled }
});

const targetAt = (source: string, token: string, occurrence = 0, snapshot = snapshotFor(source)) => {
  let offset = -1;
  for (let index = 0; index <= occurrence; index += 1) offset = source.indexOf(token, offset + 1);
  if (offset < 0) throw new Error(`missing token ${token} occurrence ${occurrence}`);
  return queryDslGeometryReferenceRetargetTarget(snapshot, offset + token.length);
};

const candidateNamed = (target: NonNullable<ReturnType<typeof targetAt>>, name: string): DslGeometryReferenceRetargetCandidate => {
  const candidate = target.candidates.find((entry) => entry.name === name);
  if (!candidate) throw new Error(`missing candidate ${name}`);
  return candidate;
};

const planFor = (source: string, token: string, candidateName: string, occurrence = 0, snapshot = snapshotFor(source)) => {
  const target = targetAt(source, token, occurrence, snapshot);
  expect(target).not.toBeNull();
  const candidate = candidateNamed(target!, candidateName);
  return planDslGeometryReferenceRetargetEditsResult(snapshot, source.indexOf(token, occurrence === 0 ? 0 : source.indexOf(token) + 1) + token.length, candidate.identity);
};

describe("queryDslGeometryReferenceRetargetTarget", () => {
  it("resolves a reference occurrence but never a definition, comment, or string", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = offset(from: A, dx: 1, dy: 0)",
      "text Label = label(text: \"@A\", anchor: A, size: 1)",
      "// @A"
    ].join("\n");
    const snapshot = snapshotFor(source);

    expect(queryDslGeometryReferenceRetargetTarget(snapshot, source.indexOf("point A") + "point ".length + 1)).toBeNull();
    expect(queryDslGeometryReferenceRetargetTarget(snapshot, source.indexOf('"@A"') + 2)).toBeNull();
    expect(queryDslGeometryReferenceRetargetTarget(snapshot, source.lastIndexOf("// @A") + 4)).toBeNull();
    expect(queryDslGeometryReferenceRetargetTarget(snapshot, source.indexOf("from: A") + "from: ".length)).not.toBeNull();
    expect(canRetargetGeometryReferenceAtSource(snapshot, source.indexOf("point A") + "point ".length)).toBe(false);
    expect(canRetargetGeometryReferenceAtSource(snapshot, source.indexOf('"@A"') + 2)).toBe(false);
    expect(canRetargetGeometryReferenceAtSource(snapshot, source.lastIndexOf("// @A") + 4)).toBe(false);
    expect(canRetargetGeometryReferenceAtSource(snapshot, source.indexOf("from: A") + "from: ".length)).toBe(true);
  });

  it.each([0, 1000])("lists Replace for the selected endpoint with %i characters of line padding", spaces => {
    const padding = spaces ? " ".repeat(spaces) + "// p" : "";
    const source = [
      "nui 1",
      "point Alpha = coordinate(x: 0, y: 0)",
      "point Beta = coordinate(x: 20, y: 0)",
      "point C = coordinate(x: 10, y: 0)",
      "line Segment = segment(start: Alpha, end: Beta)" + padding
    ].join("\n");
    const snapshot = snapshotFor(source);
    const from = source.indexOf("Alpha,");
    const beta = source.indexOf("Beta)");
    const probes = vi.fn();
    setDslReferencePickProbeObserverForTest(probes);
    try {
      const listed = canRetargetGeometryReferenceAtSource(snapshot, from + 1);
      expect.soft(listed).toBe(true);
      expect.soft(probes.mock.calls.filter(([kind]) => kind === "broadResolution")).toHaveLength(0);
      expect.soft(probes.mock.calls.filter(([kind, at]) =>
        kind === "targetCandidateAt" && at >= beta && at < beta + "Beta".length)).toHaveLength(0);
      expect.soft(probes.mock.calls.filter(([kind]) => kind === "targetCandidateAt"))
        .toEqual([["targetCandidateAt", from + 1]]);
    } finally {
      setDslReferencePickProbeObserverForTest();
    }
    for (const at of [from, from + 2, from + "Alpha".length]) {
      expect(canRetargetGeometryReferenceAtSource(snapshot, at)).toBe(true);
    }
    expect(canRetargetGeometryReferenceAtSource(snapshot, source.indexOf("Beta)"))).toBe(true);
    expect(canRetargetGeometryReferenceAtSource(snapshot, source.indexOf("start:"))).toBe(false);
    const target = queryDslGeometryReferenceRetargetTarget(snapshot, from);
    expect(target?.occurrences).toMatchObject([{ semanticRange: { from, to: from + 5 } }]);
    expect(target?.candidates.map(candidate => candidate.name)).toContain("C");
  });

  it("uses semantic identity, excluding a same-name shadow and the declaration", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "namespace Inner {",
      "  point A = coordinate(x: 10, y: 0)",
      "  point InnerUse = offset(from: A, dx: 1, dy: 0)",
      "}",
      "point B = coordinate(x: 20, y: 0)",
      "point RootUse = offset(from: A, dx: 1, dy: 0)"
    ].join("\n");
    const rootReference = source.lastIndexOf("from: A") + "from: ".length;
    const target = queryDslGeometryReferenceRetargetTarget(snapshotFor(source), rootReference + 1);

    expect(target).not.toBeNull();
    expect(target!.occurrences).toHaveLength(1);
    expect(source.slice(target!.occurrences[0]!.semanticRange.from, target!.occurrences[0]!.semanticRange.to)).toBe("A");
    expect(source.slice(target!.declarationRange.from, target!.declarationRange.to)).toBe("A");
    expect(target!.candidates.map((candidate) => candidate.name)).toContain("B");
  });

  it("retargets ordinary point references and leaves the declaration text untouched", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 20, y: 0)",
      "point Use = offset(from: A, dx: 1, dy: 0)"
    ].join("\n");
    const result = planFor(source, "from: A", "B");

    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.plan.edits).toEqual([{
      from: source.indexOf("from: A") + "from: ".length,
      to: source.indexOf("from: A") + "from: A".length,
      expectedText: "A",
      newText: "B"
    }]);
    expect(result.plan.proposedSource).toContain("point A = coordinate(x: 0, y: 0)");
    expect(result.plan.proposedSource).toContain("from: B");
  });

  it("retargets path references and preserves a numeric property suffix", () => {
    const pathSource = [
      "nui 1",
      "point P = coordinate(x: 0, y: 0)",
      "point Q = coordinate(x: 20, y: 0)",
      "line A = segment(start: P, end: Q)",
      "line B = segment(start: Q, end: P)",
      "line Use = offset(sources: [A], distance: 1, side: @left, closed: false, suppressTrimWarnings: false)"
    ].join("\n");
    const arraySource = pathSource.replace("sources: [A]", "sources: [\n  A,\n  B\n]");
    const array = snapshotFor(arraySource);
    for (const name of ["A", "B"]) {
      const from = arraySource.indexOf("\n  " + name) + 3;
      expect(canRetargetGeometryReferenceAtSource(array, from)).toBe(true);
      expect(canRetargetGeometryReferenceAtSource(array, from + 1)).toBe(true);
    }
    expect(canRetargetGeometryReferenceAtSource(array, arraySource.indexOf("[\n"))).toBe(false);
    const pathResult = planFor(pathSource, "sources: [A", "B");
    expect(pathResult.status).toBe("ok");
    if (pathResult.status === "ok") expect(pathResult.plan.proposedSource).toContain("sources: [B]");

    const numericSource = [
      "nui 1",
      "point P = coordinate(x: 0, y: 0)",
      "point Q = coordinate(x: 20, y: 0)",
      "line A = segment(start: P, end: Q)",
      "line B = segment(start: Q, end: P)",
      "point Use = offset(from: P, dx: A#length, dy: 0)"
    ].join("\n");
    const staged = snapshotFor(numericSource, REVISION, compileWithIds(numericSource, REVISION, true));
    expect(canRetargetGeometryReferenceAtSource(staged, numericSource.indexOf("A#length"))).toBe(true);
    const numericResult = planFor(numericSource, "dx: A", "B", 0, staged);
    expect(numericResult.status).toBe("ok");
    if (numericResult.status === "ok") {
      expect(numericResult.plan.proposedSource).toContain("dx: B#length");
      expect(numericResult.plan.edits[0]!.expectedText).toBe("A");
      expect(numericResult.plan.edits[0]!.newText).toBe("B");
    }
  });

  it("qualifies a replacement when required and keeps same-scope replacements short", () => {
    const qualifiedSource = [
      "nui 1",
      "namespace Outer {",
      "  point A = coordinate(x: 0, y: 0)",
      "}",
      "namespace Other {",
      "  point B = coordinate(x: 20, y: 0)",
      "}",
      "point Use = offset(from: Outer::A, dx: 1, dy: 0)"
    ].join("\n");
    const qualifiedTarget = targetAt(qualifiedSource, "Outer::A");
    expect(qualifiedTarget).not.toBeNull();
    const qualified = candidateNamed(qualifiedTarget!, "B");
    expect(qualified.referencePaths).toEqual(["Other::B"]);
    const qualifiedPlan = planDslGeometryReferenceRetargetEditsResult(
      snapshotFor(qualifiedSource),
      qualifiedSource.indexOf("Outer::A") + "Outer::A".length,
      qualified.identity
    );
    expect(qualifiedPlan.status).toBe("ok");
    if (qualifiedPlan.status === "ok") {
      expect(qualifiedPlan.plan.proposedSource).toContain("from: Other::B");
      expect(qualifiedPlan.plan.edits[0]).toMatchObject({ expectedText: "Outer::A", newText: "Other::B" });
    }

    const sameScopeSource = [
      "nui 1",
      "namespace G {",
      "  point A = coordinate(x: 0, y: 0)",
      "  point B = coordinate(x: 20, y: 0)",
      "  point Use = offset(from: A, dx: 1, dy: 0)",
      "}"
    ].join("\n");
    const sameScopeTarget = targetAt(sameScopeSource, "from: A");
    expect(sameScopeTarget).not.toBeNull();
    expect(candidateNamed(sameScopeTarget!, "B").referencePaths).toEqual(["B"]);
  });

  it("retargets a qualified Module export through an existing instance alias", () => {
    const source = [
      "nui 1",
      "module M() {",
      "  point P = coordinate(x: 0, y: 0)",
      "  point Q = coordinate(x: 20, y: 0)",
      "  line A = segment(start: P, end: Q)",
      "  line B = segment(start: Q, end: P)",
      "  line LocalCopy = from(source: A)",
      "  export { LeftEdge: A, RightEdge: B }",
      "}",
      "instance I = M()",
      "instance J = M()",
      "line Use = offset(sources: [I.LeftEdge], distance: 1, side: @left, closed: false, suppressTrimWarnings: false)",
      "point End = offset(from: J.LeftEdge#end, dx: 1, dy: 0)"
    ].join("\n");
    const staged = snapshotFor(source, REVISION, compileWithIds(source, REVISION, true));
    expect(canRetargetGeometryReferenceAtSource(staged, source.indexOf("I.LeftEdge") + 2)).toBe(true);
    expect(canRetargetGeometryReferenceAtSource(staged, source.indexOf("I.LeftEdge"))).toBe(false);
    const target = targetAt(source, "I.LeftEdge", 0, staged);
    expect(target).not.toBeNull();
    expect(target?.identity).toMatchObject({ kind: "module", target: { kind: "moduleExportSlot", entryIndex: 0 } });
    const candidate = candidateNamed(target!, "RightEdge");
    expect(candidate.referencePaths).toEqual(["I.RightEdge", "J.RightEdge"]);
    const result = planDslGeometryReferenceRetargetEditsResult(staged, source.indexOf("I.LeftEdge") + "I.LeftEdge".length, candidate.identity);
    expect(result.status).toBe("ok");
    if (result.status === "ok") {
      expect(result.plan.proposedSource).toBe(source.replace("sources: [I.LeftEdge]", "sources: [I.RightEdge]").replace("from: J.LeftEdge#end", "from: J.RightEdge#end"));
      expect(result.plan.edits.map(edit => [edit.expectedText, edit.newText])).toEqual([["I.LeftEdge", "I.RightEdge"], ["J.LeftEdge", "J.RightEdge"]]);
    }
  });

  it("requires one candidate to be reachable and compatible at every occurrence", () => {
    const source = [
      "nui 1",
      "point P = coordinate(x: 0, y: 0)",
      "point Q = coordinate(x: 20, y: 0)",
      "line A = segment(start: P, end: Q)",
      "point B = coordinate(x: 30, y: 0)",
      "line PathUse = offset(sources: [A], distance: 1, side: @left, closed: false, suppressTrimWarnings: false)",
      "point PointUse = onLine(from: A#start, distance: 1)"
    ].join("\n");
    const target = targetAt(source, "sources: [A", 0, snapshotFor(source, REVISION, compileWithIds(source, REVISION, true)));
    expect(target).not.toBeNull();
    expect(target!.occurrences).toHaveLength(2);
    expect(target!.candidates.some((candidate) => candidate.name === "B")).toBe(false);
  });

  it("rejects a candidate made unavailable by lexical scope", () => {
    const forwardSource = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point Use = offset(from: A, dx: 1, dy: 0)",
      "point B = coordinate(x: 20, y: 0)"
    ].join("\n");
    expect(targetAt(forwardSource, "from: A")!.candidates.some((candidate) => candidate.name === "B")).toBe(true);

    const scopeSource = [
      "nui 1",
      "module M(a: point) {",
      "  point Use = offset(from: a, dx: 1, dy: 0)",
      "}",
      "point B = coordinate(x: 20, y: 0)"
    ].join("\n");
    const scopeReference = scopeSource.indexOf("from: a") + "from: ".length;
    expect(canRetargetGeometryReferenceAtSource(snapshotFor(scopeSource), scopeReference)).toBe(true);
    const scopeTarget = queryDslGeometryReferenceRetargetTarget(snapshotFor(scopeSource), scopeReference + 1);
    expect(scopeTarget).not.toBeNull();
    expect(scopeTarget!.candidates.some((candidate) => candidate.name === "B")).toBe(false);
  });

  it("excludes an inactive scoped geometry candidate from current compiler availability", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "if (false) {", "  point B = coordinate(x: 10, y: 0)", "}",
      "point C = coordinate(x: 20, y: 0)",
      "point Use = offset(from: A, dx: 1, dy: 0)"
    ].join("\n");
    const target = targetAt(source, "from: A");

    expect(target).not.toBeNull();
    expect(target!.candidates.map((candidate) => candidate.name)).toContain("C");
    expect(target!.candidates.map((candidate) => candidate.name)).not.toContain("B");
  });

  it("does not compile while enumerating candidates but verifies the final plan", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 10, y: 0)",
      "point C = coordinate(x: 20, y: 0)",
      "point D = coordinate(x: 30, y: 0)",
      "point Use = offset(from: A, dx: 1, dy: 0)"
    ].join("\n");
    const compiled = compileWithIds(source);
    const snapshot = snapshotFor(source, REVISION, compiled);
    const compileSpy = vi.spyOn(dslDocument, "compileDslDocument");
    try {
      const target = queryDslGeometryReferenceRetargetTarget(snapshot, source.indexOf("from: A") + "from: A".length);
      expect(target).not.toBeNull();
      expect(target!.candidates.map((candidate) => candidate.name)).toEqual(["B", "C", "D"]);
      expect(compileSpy).not.toHaveBeenCalled();

      const candidate = candidateNamed(target!, "B");
      const result = planDslGeometryReferenceRetargetEditsResult(snapshot, source.indexOf("from: A") + "from: A".length, candidate.identity);
      expect(result.status).toBe("ok");
      expect(compileSpy).toHaveBeenCalledTimes(1);
      expect(compileSpy.mock.calls[0]?.[0]).toBe(source.replace("from: A", "from: B"));
    } finally {
      compileSpy.mockRestore();
    }
  });

  it("retargets all references of a Module parameter in its body", () => {
    const source = [
      "nui 1",
      "module M(a: path, b: path) {",
      "  namespace One {",
      "    line First = offset(sources: [a], distance: 1, side: @left, closed: false, suppressTrimWarnings: false)",
      "  }",
      "  namespace Two {",
      "    line Second = offset(sources: [a], distance: 2, side: @left, closed: false, suppressTrimWarnings: false)",
      "  }",
      "}"
    ].join("\n");
    expect(canRetargetGeometryReferenceAtSource(snapshotFor(source), source.indexOf("sources: [a") + "sources: [".length)).toBe(true);
    const target = targetAt(source, "sources: [a");
    expect(target).not.toBeNull();
    expect(target!.occurrences).toHaveLength(2);
    const candidate = candidateNamed(target!, "b");
    expect(candidate.referencePaths).toEqual(["b", "b"]);
    const result = planDslGeometryReferenceRetargetEditsResult(snapshotFor(source), source.indexOf("sources: [a") + "sources: [a".length, candidate.identity);
    expect(result.status).toBe("ok");
    if (result.status === "ok") expect(result.plan.proposedSource.match(/sources: \[b\]/g)).toHaveLength(2);
  });

  it("fails closed for stale source and failed proposed-source semantic verification", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 20, y: 0)",
      "point Use = offset(from: A, dx: 1, dy: 0)"
    ].join("\n");
    const compiled = compileWithIds(source);
    const stale = planDslGeometryReferenceRetargetEditsResult({
      source: { normalizedSource: source, sourceRevision: REVISION + 1 },
      semantic: { sourceRevision: REVISION, sourceText: source, compiled }
    }, source.indexOf("from: A") + "from: A".length, { kind: "element", elementId: "missing" });
    expect(stale).toEqual({ status: "rejected", rejection: { reason: "stale-source" } });

    const target = targetAt(source, "from: A");
    const candidate = candidateNamed(target!, "B");
    const snapshot = snapshotFor(source);
    const compileSpy = vi.spyOn(dslDocument, "compileDslDocument").mockImplementationOnce(() => compiled);
    try {
      const result = planDslGeometryReferenceRetargetEditsResult(snapshot, source.indexOf("from: A") + "from: A".length, candidate.identity);
      expect(result).toEqual({ status: "rejected", rejection: { reason: "proposed-source-verification-failed" } });
    } finally {
      compileSpy.mockRestore();
    }
  });

  it("returns no applicable plan when there is no compatible candidate", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point Use = offset(from: A, dx: 1, dy: 0)"
    ].join("\n");
    const target = targetAt(source, "from: A");
    expect(target).not.toBeNull();
    expect(target!.candidates.map((candidate) => candidate.name)).toEqual([]);
    expect(planDslGeometryReferenceRetargetEditsResult(snapshotFor(source), source.indexOf("from: A") + "from: A".length, { kind: "element", elementId: "missing" })).toEqual({
      status: "rejected",
      rejection: { reason: "candidate-not-found" }
    });
  });
});

it.each([
  ["point Probe = offset(from: Old#center, dx: 1, dy: 0)", "#center"],
  ["point Probe = offset(from: Old#end, dx: 1, dy: 0)", "#end"],
  ["point Probe = coordinate(x: Old#end#x + 1, y: 0)", "#end#x"]
] as const)("#2320 retargets the exact ordinary owner without rewriting %s", (statement, selector) => {
  const source = [
    "nui 1",
    "arc Old = arc(center: (7, 8), radius: 4, start: 0, end: 90, direction: @counterclockwise)",
    "arc New = arc(center: (20, 8), radius: 5, start: 0, end: 90, direction: @counterclockwise)",
    "line Other = segment(start: (0, 0), end: (5, 0))",
    statement
  ].join("\n");
  const preparsed = parseDslSnapshot({ normalizedSource: source, sourceRevision: REVISION }, true);
  const compiled = compileDslDocument(source, { preparsed, stagedRootScalarReferenceRoles: true,
    assignedStatementIds: new Map(preparsed.statements.map((_, index) => [index, `authored-retarget:${index}`])) });
  expect(compiled.diagnostics).toEqual([]);
  const snapshot = snapshotFor(source, REVISION, compiled);
  const from = source.indexOf(`Old${selector}`);
  expect(canRetargetGeometryReferenceAtSource(snapshot, from + 1)).toBe(true);
  const target = queryDslGeometryReferenceRetargetTarget(snapshot, from + 1);
  if (!target) throw new Error("Expected a checked authored retarget site");
  if (selector === "#center") expect(target.candidates.some(candidate => candidate.name === "Other")).toBe(false);
  const candidate = candidateNamed(target, "New");
  const edited = planDslGeometryReferenceRetargetEditsResult(snapshot, from + 1, candidate.identity);
  expect(edited.status).toBe("ok");
  if (edited.status !== "ok") throw new Error("Expected authored candidate readback");
  expect(edited.plan.edits).toEqual([{ from, to: from + 3, expectedText: "Old", newText: "New" }]);
  expect(edited.plan.proposedSource).toBe(source.replace(`Old${selector}`, `New${selector}`));
  expect(canRetargetGeometryReferenceAtSource(snapshotFor(source, REVISION + 1, compiled), from + 1)).toBe(false);
});

describe("#2527 immutable geometry retarget",()=>{
  const fixture = [
    "nui 1",
    "point D = coordinate(x: 30, y: 0)",
    "const A: point = coordinate(x: 1, y: 0)",
    "const B: point = coordinate(x: 21, y: 0)",
    "namespace G {",
    "  const A: point = coordinate(x: 10, y: 0)",
    "  point Shadow = from(source: A)",
    "  point Root = from(source: ::A)",
    "}",
    "const Alias: point = A",
    "point Use = offset(from: A, dx: 1, dy: 0)",
    "point N = coordinate(x: A#x, y: 0)",
    "point ViaAlias = from(source: Alias)"
  ].join("\n");
  it("uses the const identity rather than its drawable backing, retaining shadow and alias ownership",()=>{
    const compiled=compileWithIds(fixture,REVISION,true);
    expect(compiled.diagnostics).toEqual([]);
    const snapshot=snapshotFor(fixture,REVISION,compiled);
    const selected=fixture.indexOf("from: A, dx:")+6;
    expect(canRetargetGeometryReferenceAtSource(snapshot,selected)).toBe(true);
    const aliasCaret=fixture.indexOf("Alias: point = A")+"Alias: point = ".length;
    expect(canRetargetGeometryReferenceAtSource(snapshot,aliasCaret)).toBe(true);
    expect(queryDslGeometryReferenceRetargetTarget(snapshot,aliasCaret)?.identityKey)
      .toBe(queryDslGeometryReferenceRetargetTarget(snapshot,selected)?.identityKey);
    const target=queryDslGeometryReferenceRetargetTarget(snapshot,selected)!;
    expect(target).toBeTruthy();
    expect(target.identity.kind).toBe("module");
    expect(target.occurrences).toHaveLength(4);
    expect(target.candidates.some(candidate=>candidate.name==="Alias")).toBe(false);
    const replacement=target.candidates.find(candidate=>candidate.name==="B")!;
    const result=planDslGeometryReferenceRetargetEditsResult(snapshot,selected,replacement.identity);
    expect(result.status).toBe("ok");
    if(result.status!=="ok")return;
    expect(result.plan.edits).toHaveLength(4);
    expect(result.plan.proposedSource).toBe(fixture.replace("source: ::A","source: B")
      .replace("Alias: point = A","Alias: point = B").replace("from: A, dx:","from: B, dx:").replace("x: A#x","x: B#x"));
    expect(planDslGeometryReferenceRetargetEditsResult({...snapshot,source:{...snapshot.source,sourceRevision:REVISION+1}},selected,replacement.identity))
      .toMatchObject({status:"rejected",rejection:{reason:"stale-source"}});
    expect(canRetargetGeometryReferenceAtSource(snapshot,fixture.indexOf("const A:")+6)).toBe(false);
    // A second same-name declaration is not the selected declaration.
    const sameName=target.candidates.find(candidate=>candidate.name==="A")!;
    expect(sameName.identityKey).not.toBe(target.identityKey);
    const other=planDslGeometryReferenceRetargetEditsResult(snapshot,selected,sameName.identity);
    expect(other.status).toBe("ok");
    if(other.status==="ok")expect(other.plan.proposedSource).toContain("from: G::A, dx:");
  });
  it("keeps directional strict-line alias and endpoint uses compatible",()=>{
    const source=[
      "nui 1","const L: line = segment(start: (0,0), end: (10,0))",
      "const M: line = segment(start: (20,0), end: (30,0))",
      "const C: path = segment(start: (40,0), end: (50,0))",
      "const Strict: line = L","const Broad: path = L","point P = from(source: L#end)",
      "const PathAlias: path = C","point Q = from(source: PathAlias#end)"
    ].join("\n");
    const compiled=compileWithIds(source,REVISION,true);
    expect(compiled.diagnostics).toEqual([]);
    const snap=snapshotFor(source,REVISION,compiled);
    const caret=source.indexOf("L#end");
    const target=queryDslGeometryReferenceRetargetTarget(snap,caret)!;
    expect(target.occurrences).toHaveLength(3);
    expect(target.candidates.map(c=>c.name)).toContain("M");
    expect(target.candidates.map(c=>c.name)).not.toContain("C");
    const plan=planDslGeometryReferenceRetargetEditsResult(snap,caret,candidateNamed(target,"M").identity);
    expect(plan.status).toBe("ok");
    if(plan.status==="ok")expect(plan.plan.proposedSource).toContain("const Strict: line = M");
    const pathCaret=source.indexOf("PathAlias: path = C")+18;
    const pathTarget=queryDslGeometryReferenceRetargetTarget(snap,pathCaret)!;
    expect(pathTarget.candidates.map(c=>c.name)).toContain("M");
  });
  it("uses the existing concrete geometry-value attribute authority",()=>{
    const source=[
      "nui 1","const A: path = arc(center: (7,8), radius: 4, start: 0, end: 90, direction: @counterclockwise)",
      "const B: path = arc(center: (20,8), radius: 5, start: 0, end: 90, direction: @counterclockwise)",
      "const C: path = B","const D: path = segment(start: (0,0), end: (5,0))",
      "point Center = offset(from: A#center, dx: 1, dy: 0)","point Radius = coordinate(x: A#radius, y: 0)"
    ].join("\n");
    const compiled=compileWithIds(source,REVISION,true);
    expect(compiled.diagnostics).toEqual([]);
    const snap=snapshotFor(source,REVISION,compiled);
    const caret=source.indexOf("A#center");
    const target=queryDslGeometryReferenceRetargetTarget(snap,caret)!;
    expect(target.candidates.map(c=>c.name)).toEqual(["B"]);
    const plan=planDslGeometryReferenceRetargetEditsResult(snap,caret,candidateNamed(target,"B").identity);
    expect(plan.status).toBe("ok");
    if(plan.status==="ok")expect(plan.plan.proposedSource).toBe(source.replace("A#center","B#center").replace("A#radius","B#radius"));
  });
  it("never silently removes an unsupported reference or accepts an incomplete document",()=>{
    const source=fixture+"\nexample {\n  point ExampleUse = from(source: A)\n}";
    const compiled=compileWithIds(source,REVISION,true);
    expect(compiled.diagnostics).toEqual([]);
    const caret=source.indexOf("from: A, dx:")+6;
    expect(queryDslGeometryReferenceRetargetTarget(snapshotFor(source,REVISION,compiled),caret)).toBeNull();
    const incomplete=fixture+"\npoint Bad = from(source: <?>)";
    expect(queryDslGeometryReferenceRetargetTarget(snapshotFor(incomplete,REVISION,compileWithIds(incomplete,REVISION,true)),caret)).toBeNull();
  });
});

it.each(["line","const-line"] as const)("#2527 retargets the exact bare endpoint initializer and other endpoint use %s",mode=>{
 const source=["nui 1",`${mode==="line"?"line A":"const A: line"} = segment(start: (0,0), end: (1,0))`,
  "const B: line = segment(start: (2,0), end: (3,0))","const End: point = A#end","point P = from(source: A#end)"].join("\n");
 const compiled=compileWithIds(source,REVISION,true),snap=snapshotFor(source,REVISION,compiled);
 expect(compiled.diagnostics).toEqual([]);
 const caret=source.lastIndexOf("A#end");
 const target=queryDslGeometryReferenceRetargetTarget(snap,caret)!;
 expect(target?.occurrences).toHaveLength(2);
 expect(canRetargetGeometryReferenceAtSource(snap,source.indexOf("A#end"))).toBe(true);
 const plan=planDslGeometryReferenceRetargetEditsResult(snap,caret,candidateNamed(target,"B").identity);
 expect(plan.status).toBe("ok");
 if(plan.status==="ok")expect(plan.plan.proposedSource).toBe(source.replaceAll("A#end","B#end"));
});
it("#2527 excludes direct and indirect const alias cycles from the replacement catalogue",()=>{
 const source=["nui 1","const A: point = coordinate(x: 1,y: 2)","const Middle: point = A",
  "const Cycle: point = Middle","const Safe: point = coordinate(x: 4,y: 5)","point P = from(source: A)"].join("\n");
 const snap=snapshotFor(source,REVISION,compileWithIds(source,REVISION,true));
 const target=queryDslGeometryReferenceRetargetTarget(snap,source.lastIndexOf("A)"))!;
 expect(target.candidates.map(c=>c.name)).not.toContain("Middle");
 expect(target.candidates.map(c=>c.name)).not.toContain("Cycle");
 expect(target.candidates.map(c=>c.name)).toContain("Safe");
});

it.each(["reverse A()","move A(from:(0,0),to:(0,1))"])("#2527 excludes const when another use is a drawable-only mutation target: %s",mutation=>{
  const source=["nui 1","line A=segment(start:(0,0),end:(10,0))",
    "line C=segment(start:(20,0),end:(30,0))",
    "const B:line=segment(start:(40,0),end:(50,0))",mutation,"point Test=from(source:A#end)"].join("\n");
  const compiled=compileWithIds(source,REVISION,true);
  expect(compiled.diagnostics).toEqual([]);
  const snapshot=snapshotFor(source,REVISION,compiled);
  const target=queryDslGeometryReferenceRetargetTarget(snapshot,source.indexOf("A#end"))!;
  expect(target).toBeTruthy();
  expect(target.candidates.map(c=>c.name)).not.toContain("B");
  expect(target.candidates.map(c=>c.name)).toContain("C");
  expect(planDslGeometryReferenceRetargetEditsResult(snapshot,source.indexOf("A#end"),candidateNamed(target,"C").identity).status).toBe("ok");
});
