import { describe, expect, it } from "vitest";
import { compileDslDocument, parseDslSnapshot, queryDslReferenceSpellingEdits } from "@nuinuicad/nui-language";

const compile = (normalizedSource: string) => {
  const source = { normalizedSource, sourceRevision: 17 };
  const preparsed = parseDslSnapshot(source);
  const assignedStatementIds = new Map(preparsed.statements.map((_, index) => [index, `site:${index}`]));
  return { source, compiled: compileDslDocument(normalizedSource, { sourceRevision: 17, preparsed, assignedStatementIds }) };
};
type Compiled = ReturnType<typeof compile>["compiled"];
const noErrors = (compiled: Compiled) =>
  expect(compiled.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);

const local = [
  "point A = coordinate(x: 0, y: 0)",
  "point B = coordinate(x: 10, y: 0)",
  "point C = coordinate(x: 10, y: 10)",
  "line AB = segment(start: A, end: B)",
  "line BC = segment(start: B, end: C)",
  "arc ArcA = arc(center: A, radius: 2, start: 0, end: 90)",
  "arc ArcB = arc(center: C, radius: 2, start: 0, end: 90)",
  "curve Bend = bezier(start: A, end: C, startAngle: 0, startLength: 2, endAngle: 0, endLength: 2)"
];
const fixture = (statement: string) => `nui 1
point A = coordinate(x: 0, y: 0)
group Front {
  ${local.join("\n  ")}
  ${statement} // retain
}
`;
const element = (compiled: Compiled, name: string) => {
  const matches = [...compiled.sourceElementsByStatementIndex.entries()].filter(([, value]) => value.name === name);
  const result = matches.at(-1);
  expect(result, `Missing compiled ${name}`).toBeDefined();
  return result!;
};

const cases = [
  ["point Probe = offset(from: $, dx: 1, dy: 2)", "A", "fromPoint", "point"],
  ["point Probe = polar(from: $, angle: 0, distance: 1)", "A", "fromPoint", "point"],
  ["point Probe = between(start: $, end: B, ratio: 0.5)", "A", "startPoint", "point"],
  ["point Probe = between(start: A, end: $, ratio: 0.5)", "B", "endPoint", "point"],
  ["line Probe = segment(start: $, end: B)", "A", "startPoint", "point"],
  ["line Probe = segment(start: A, end: $)", "B", "endPoint", "point"],
  ["line Probe = polar(start: $, angle: 45, length: 8)", "A", "startPoint", "point"],
  ["line Probe = split(source: AB, at: $)", "B", "splitPoint", "point"],
  ["line Probe = mirrorCopy(axis1: $, axis2: B, baseLines: [AB])", "A", "axisPoint1", "point"],
  ["line Probe = mirrorCopy(axis1: A, axis2: $, baseLines: [AB])", "B", "axisPoint2", "point"],
  ["arc Probe = arc(center: $, radius: 2, start: 0, end: 90)", "A", "centerPoint", "point"],
  ["arc Probe = through(point1: $, point2: B, point3: C)", "A", "point1", "point"],
  ["arc Probe = through(point1: A, point2: $, point3: C)", "B", "point2", "point"],
  ["arc Probe = through(point1: A, point2: B, point3: $)", "C", "point3", "point"],
  ['text Probe = label(text: "A", anchor: $)', "A", "anchor", "point"],
  ['image Probe = image(source: "guide.png", origin: $)', "A", "originPoint", "point"],
  ["point Probe = onLine(from: $, distance: 2)", "AB.end", "endpoint", "endpoint"],
  ["arc Probe = corner(end1: $, end2: BC.start, radius: 2)", "AB.end", "endpoint1", "endpoint"],
  ["arc Probe = corner(end1: AB.end, end2: $, radius: 2)", "BC.start", "endpoint2", "endpoint"],
  ["point Probe = intersection(line1: $, line2: BC)", "AB", "line1Id", "id"],
  ["point Probe = intersection(line1: AB, line2: $)", "BC", "line2Id", "id"],
  ["point Probe = tangentOffset(line: $, base: A, angle: 0, distance: 1)", "AB", "baseLineId", "id"],
  ["point Probe = tangentOffset(line: AB, base: $, angle: 0, distance: 1)", "A", "basePoint", "point"],
  ["point Probe = bezierExtremePoint(source: $, direction: 90)", "Bend", "baseLineId", "id"],
  ["point Probe = bezierBulgePoint(source: $)", "Bend", "baseLineId", "id"],
  ["line Probe = commonTangent(first: $, second: ArcB, kind: @external, side: @left)", "ArcA", "firstLineId", "id"],
  ["line Probe = commonTangent(first: ArcA, second: $, kind: @external, side: @left)", "ArcB", "secondLineId", "id"],
  ["line Probe = split(source: $, at: B)", "AB", "baseLineId", "id"],
  ["line Probe = offset(sources: [$, BC], distance: 2)", "AB", "baseLineIds.0", "id"],
  ["line Probe = join(paths: [AB, $])", "BC", "pathIds.1", "id"],
  ["line Probe = mirrorCopy(axis1: A, axis2: B, baseLines: [AB, $])", "BC", "baseLineIds.1", "id"],
  ["line Probe = polyline(points: [A, (2, 5), $, A,])", "B", "points.2", "point"],
  ["line Probe = polyline(points: [A, (2, 5), B, $,])", "A", "points.3", "point"],
  ["curve Probe = bezier(start: $, end: C)", "A", "startPoint", "point"],
  ["curve Probe = bezier(start: A, end: $)", "C", "endPoint", "point"],
  ["curve Probe = bezier(start: A, end: C, intermediates: [knot(angle: 0, point: $, incoming: 1, outgoing: 2), knot(point: B, angle: 0, incoming: 1, outgoing: 2)])", "B", "intermediatePoints.0.point", "point"],
  ["curve Probe = bezier(start: A, end: C, intermediates: [knot(point: B, angle: 0, incoming: 1, outgoing: 2), knot(angle: 0, point: $, incoming: 1, outgoing: 2)])", "B", "intermediatePoints.1.point", "point"],
  ["point Probe = offset(from: $, dx: 1, dy: 2)", "Bend.start", "fromPoint", "derived"],
  ["point Probe = offset(from: $, dx: 1, dy: 2)", "ArcA.center", "fromPoint", "derived"]
] as const;

const slotOracle = (compiled: Compiled, ref: string, slot: string, kind: (typeof cases)[number][3]) => {
  noErrors(compiled);
  const [name, property] = ref.split(".");
  const [, target] = element(compiled, name!);
  const [, probe] = element(compiled, "Probe");
  const selected = slot.split(".").reduce<unknown>((at, key) => (at as Record<string, unknown>)[key], probe);
  const expected = kind === "id" ? target.id
    : kind === "point" ? { mode: "reference", pointId: target.id }
    : kind === "endpoint" ? { lineId: target.id, endpointKey: property }
    : { mode: "derived", elementId: target.id, pointKey: property };
  expect(selected).toEqual(expected);
};

describe("#2119 fixed ordinary-slot compiler matrix", () => {
  it.each(cases)("%s / %s → %s", (template, ref, slot, kind) => {
    for (const spelling of [ref, `::Front::${ref}`]) {
      slotOracle(compile(fixture(template.replace("$", spelling))).compiled, ref, slot, kind);
    }
  });
});

describe("#2119 bounded semantic producer proof", () => {
  it.each([
    ["point B = from(source: $)", "local"],
    ["const B: point = $", "local"],
    ["point B = from(source: $)", "root"],
    ["const B: point = $", "root"],
  ])("%s resolves the exact %s A under shadowing", (declaration, targetScope) => {
    const token = targetScope === "root" ? "::A" : "A";
    const { compiled } = compile(`nui 1
point A = coordinate(x: 3, y: 4)
group Front {
  point A = coordinate(x: 3, y: 4)
  ${declaration.replace("$", token)}
}
`);
    noErrors(compiled);
    const semantic = compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis;
    const useIndex = 4;
    const targetIndex = targetScope === "root" ? 1 : 3;
    const semanticTarget = declaration.startsWith("const")
      ? semantic?.geometryValuesByStatementIndex.get(useIndex)?.initializer.target
      : semantic?.rootGeometryReferencesByStatementId.get(`site:${useIndex}`)?.find(site => site.parameterKey === "source")?.reference.target;
    expect(semanticTarget).toMatchObject({ kind: "sourceGeometry", statementIndex: targetIndex, statementId: `site:${targetIndex}` });
  });

  it("ordinary point-offset exact patch: segment-only Base must not already implement it", () => {
    const template = cases[0][0];
    const { source, compiled } = compile(fixture(template.replace("$", "::Front::A")));
    const from = source.normalizedSource.indexOf("::Front::A");
    expect(queryDslReferenceSpellingEdits(source, compiled, from).shorten).toEqual({
      from, to: from + "::Front::A".length, expectedText: "::Front::A", newText: "A"
    });
  });
});

describe("#2119 relative and absolute namespace controls", () => {
  it.each([["::Front::A", 2], ["Front::A", null]] as const)(
    "resolves %s across a nearer instance with the same name",
    (reference, expected) => {
      const { compiled } = compile(`nui 1
group Front {
  point A = coordinate(x: 3, y: 4)
}
module Shape() {
  export point A = coordinate(x: 3, y: 4)
}
group Outer {
  instance Front = Shape()
  point Probe = offset(from: ${reference}, dx: 1, dy: 2)
}
`);
      noErrors(compiled);
      const sem = compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis;
      const probe = compiled.statements.findIndex(s => "name" in s && s.name === "Probe");
      const site = sem?.rootGeometryReferencesByStatementId.get(`site:${probe}`)?.find(s => s.parameterKey === "fromPoint");
      if (expected === 2) {
        expect(site?.reference.target).toMatchObject({ kind: "sourceGeometry", statementIndex: 2 });
      } else {
        expect(site?.reference.target).toMatchObject({ kind: "deferredModuleExport", instanceName: "Front", exportName: "A" });
      }
    }
  );

  it.each(["point", "line", "path"] as const)("resolves simple typed and materialized %s roots", category => {
    const producer = category === "point" ? "point Root = coordinate(x: 0, y: 0)"
      : "line Root = segment(start: (0, 0), end: (10, 0))";
    for (const reference of ["Root", "::Root"]) {
      for (const lhs of [`const Probe: ${category} = ${reference}`, `${category} Probe = from(source: ${reference})`]) {
        const { compiled } = compile(`nui 1\n${producer}\n${lhs}\n`);
        noErrors(compiled);
        const semantic = compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis;
        const target = lhs.startsWith("const")
          ? semantic?.geometryValuesByStatementIndex.get(2)?.initializer.target
          : semantic?.rootGeometryReferencesByStatementId.get("site:2")?.find(site => site.parameterKey === "source")?.reference.target;
        expect(target).toMatchObject({ kind: "sourceGeometry", statementIndex: 1, statementId: "site:1" });
      }
    }
  });
});

describe("#2119 named authored parts compiler controls", () => {
  it.each(["AB", "::Front::AB"])("preserves a single head operand for both extract parts: %s", sourceRef => {
    const { compiled } = compile(fixture(`extract Split(source: ${sourceRef}, parts: [First: start..B, Second: B..end])`));
    noErrors(compiled);
    const [targetIndex] = element(compiled, "AB");
    const semantic = compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis;
    for (const name of ["First", "Second"]) {
      const part = semantic?.geometryValues.find(value => value.name === name);
      expect(part?.construction).toMatchObject({ kind: "extractInterval", source: { target: { kind: "sourceGeometry", statementIndex: targetIndex } } });
    }
  });

  it.each(["AB", "::Front::AB"])("preserves the selected transformCopy part source: %s", sourceRef => {
    const { compiled } = compile(fixture(`transformCopy Shift(startPoint: A, endPoint: B, parts: [First: ${sourceRef}, Second: BC])`));
    noErrors(compiled);
    const [targetIndex] = element(compiled, "AB");
    const semantic = compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis;
    const part = semantic?.geometryValues.find(value => value.name === "First");
    expect(part?.construction).toMatchObject({ kind: "transformCopy", source: { target: { kind: "sourceGeometry", statementIndex: targetIndex } } });
  });
});

describe("#2119 ordinary-slot edit plans preserve exact compiler proof", () => {
  it.each(cases)("%s / %s preserves %s", (template, ref, slot, kind) => {
    const placeholder = fixture(template);
    const from = placeholder.indexOf("$");
    const root = `::Front::${ref}`;
    for (const [before, after, direction] of [[root, ref, "shorten"], [ref, root, "expand"]] as const) {
      const { source, compiled } = compile(placeholder.replace("$", before));
      const [oldPath] = before.split(".");
      const [newPath] = after.split(".");
      const edit = queryDslReferenceSpellingEdits(source, compiled, from + Math.floor(oldPath!.length / 2))[direction];
      expect(edit).toEqual({ from, to: from + oldPath!.length, expectedText: oldPath, newText: newPath });
      const altered = source.normalizedSource.slice(0, edit!.from) + edit!.newText + source.normalizedSource.slice(edit!.to);
      expect(altered).toBe(placeholder.replace("$", after));
      slotOracle(compile(altered).compiled, ref, slot, kind);
    }
  });
});

describe("#2119 named and direct geometry edits", () => {
  it.each([
    ["point Probe = from(source: $)", "A"],
    ["line Probe = from(source: $)", "AB"],
    ["path Probe = from(source: $)", "Bend"],
    ["const Probe: point = $", "A"],
    ["const Probe: point = $", "AB.start"],
    ["const Probe: line = $", "AB"],
    ["const Probe: path = $", "Bend"],
    ["extract Split(source: $, parts: [First: start..B, Second: B..end])", "AB"],
    ["extract Split(source: AB, parts: [First: start..$, Second: B..end])", "B"],
    ["extract Split(source: AB, parts: [First: start..B, Second: $..end])", "B"],
    ["transformCopy Shift(startPoint: $, endPoint: B, parts: [First: AB, Second: BC])", "A"],
    ["transformCopy Shift(startPoint: A, endPoint: $, parts: [First: AB, Second: BC])", "B"],
    ["transformCopy Shift(startPoint: A, endPoint: B, parts: [First: $, Second: BC])", "AB"],
    ["transformCopy Shift(startPoint: A, endPoint: B, parts: [First: AB, Second: $])", "BC"],
    ["extract Split(source: AB, parts: [First: start..B])\n  point Probe = offset(from: $, dx: 1, dy: 2)", "Split::First.start"],
    ["transformCopy Shift(startPoint: A, endPoint: B, parts: [First: AB, Second: BC])\n  point Probe = offset(from: $, dx: 1, dy: 2)", "Shift::Second.end"],
  ] as const)("preserves just the authored path: %s / %s", (template, ref) => {
    const placeholder = fixture(template);
    const from = placeholder.indexOf("$");
    const root = `::Front::${ref}`;
    for (const [before, after, direction] of [[root, ref, "shorten"], [ref, root, "expand"]] as const) {
      const { source, compiled } = compile(placeholder.replace("$", before));
      noErrors(compiled);
      const [oldPath] = before.split(".");
      const [newPath] = after.split(".");
      const edit = queryDslReferenceSpellingEdits(source, compiled, from + Math.floor(oldPath!.length / 2))[direction];
      expect(edit, direction).toEqual({ from, to: from + oldPath!.length, expectedText: oldPath, newText: newPath });
      const altered = source.normalizedSource.slice(0, edit!.from) + edit!.newText + source.normalizedSource.slice(edit!.to);
      expect(altered).toBe(placeholder.replace("$", after));
      noErrors(compile(altered).compiled);
    }
  });
});

describe("#2119 exact locality and fail-closed boundaries", () => {
  it.each([1024, 4096])("does bounded slot work with %d irrelevant statements", count => {
    const plain = fixture("point Probe = offset(from: ::Front::A, dx: 1, dy: 2)");
    const normalized = plain.replace("group Front", Array.from({ length: count }, (_, i) =>
      `point Spare${i} = coordinate(x: 7, y: 8)`).join("\n") + "\ngroup Front");
    const { source, compiled } = compile(normalized);
    let statementReads = 0;
    let compiledElementReads = 0;
    const statements = new Proxy(compiled.statements, {
      get(target, key, receiver) {
        if (typeof key === "string" && /^\d+$/.test(key)) statementReads += 1;
        if (key === Symbol.iterator) throw new Error("Reference spelling must not iterate the document");
        return Reflect.get(target, key, receiver);
      }
    });
    const elements = new Proxy(compiled.sourceElementsByStatementIndex, {
      get(target, key) {
        if (key !== "get") throw new Error(`Reference spelling must not scan elements (${String(key)})`);
        return (index: number) => { compiledElementReads += 1; return target.get(index); };
      }
    });
    const from = normalized.indexOf("::Front::A");
    expect(queryDslReferenceSpellingEdits(source, { ...compiled, statements, sourceElementsByStatementIndex: elements }, from)
      .shorten?.newText).toBe("A");
    expect(compiledElementReads).toBe(2);
    expect(statementReads).toBeLessThan(21);
  });

  it("accepts an equivalent final target but refuses reordered or staged list targets", () => {
    const path = "::Front::AB";
    const { source, compiled } = compile(fixture(`line Probe = join(paths: [${path}, BC])`));
    const from = source.normalizedSource.indexOf(path);
    const [, target] = element(compiled, "AB");
    const [, other] = element(compiled, "BC");
    const [, probe] = element(compiled, "Probe");
    const first = { kind: "drawable", elementId: target.id, geometryType: "line", stagePath: ["final"] } as const;
    const second = { kind: "drawable", elementId: other.id, geometryType: "line" } as const;
    const candidate = (sidecar: readonly import("../../packages/nui-language/src/model/cadDocumentTypes").GeometryInputTarget[]) =>
      queryDslReferenceSpellingEdits(source, { ...compiled, geometryInputTargetsByElementId:
        new Map([[probe.id, new Map([["pathIds", sidecar]])]]) }, from);
    expect(candidate([first, second]).shorten?.newText).toBe("AB");
    for (const bad of [[second, first], [first], [{ ...first, stagePath: ["base"] }, second]]) {
      expect(candidate(bad), "malformed ordinal or non-final stage").toEqual({});
    }
  });

  it("does not consult global diagnostics; refuses when compiler authority is absent", () => {
    const path = "::Front::A";
    const validText = fixture(`point Probe = offset(from: ${path}, dx: 1, dy: 2)`);
    const invalidText = fixture(`point Probe = offset(from: ${path}, dx: 1, dy: 2)\n  point Broken = coordinate(x: nowhere, y: 0)`);
    const valid = compile(validText);
    const invalid = compile(invalidText);
    expect(invalid.compiled.diagnostics.some(diagnostic => diagnostic.severity === "error")).toBe(true);
    expect(invalid.compiled.document).toBeNull();
    expect(queryDslReferenceSpellingEdits(invalid.source, invalid.compiled, invalidText.indexOf(path))).toEqual({});
    const independentlyCurrent = { ...valid.compiled, get diagnostics(): never { throw new Error("Target-only query must not read diagnostics"); } };
    expect(queryDslReferenceSpellingEdits(valid.source, independentlyCurrent, validText.indexOf(path)).shorten?.newText).toBe("A");
  });

  it("does not select literal interval boundaries or near-same authored tokens", () => {
    const { source, compiled } = compile(fixture("extract Split(source: AB, parts: [First: start..B, Second: B..end])"));
    const start = source.normalizedSource.lastIndexOf("start..") + 2;
    const end = source.normalizedSource.lastIndexOf("..end") + 3;
    expect(queryDslReferenceSpellingEdits(source, compiled, start)).toEqual({});
    expect(queryDslReferenceSpellingEdits(source, compiled, end)).toEqual({});
  });
});
