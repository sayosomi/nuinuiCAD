import { describe, expect, it } from "vitest";
import { compileDslDocument, createModuleRuntimeContext, parseDslSnapshot, queryDslReferenceSpellingEdits, type GeometryInputTarget } from "@nuinuicad/nui-language";
import { analyzeMultiDocumentModuleSemantics, buildMultiDocumentImportGraph, documentIdFromHost,
  moduleDeclarationContributor, savedSourceFingerprintFromHost } from "@nuinuicad/nui-language/workspace";

const compile = (normalizedSource: string, authored: true = true) => {
  const source = { normalizedSource, sourceRevision: 17 };
  const preparsed = parseDslSnapshot(source, authored);
  const assignedStatementIds = new Map(preparsed.statements.map((_, index) => [index, `site:${index}`]));
  return { source, compiled: compileDslDocument(normalizedSource, { sourceRevision: 17, preparsed, assignedStatementIds, stagedRootScalarReferenceRoles: authored }) };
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
namespace Front {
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
  ["point Probe = onLine(from: $, distance: 2)", "AB#end", "endpoint", "endpoint"],
  ["arc Probe = corner(end1: $, end2: BC#start, radius: 2)", "AB#end", "endpoint1", "endpoint"],
  ["arc Probe = corner(end1: AB#end, end2: $, radius: 2)", "BC#start", "endpoint2", "endpoint"],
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
  ["point Probe = offset(from: $, dx: 1, dy: 2)", "Bend#start", "fromPoint", "derived"],
  ["point Probe = offset(from: $, dx: 1, dy: 2)", "ArcA#center", "fromPoint", "derived"]
] as const;

const slotOracle = (compiled: Compiled, ref: string, slot: string, kind: (typeof cases)[number][3]) => {
  noErrors(compiled);
  const [name, property] = ref.split("#");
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
namespace Front {
  point A = coordinate(x: 3, y: 4)
  ${declaration.replace("$", token)}
}
`);
    noErrors(compiled);
    const semantic = compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis;
    const useIndex = 4;
    const targetIndex = targetScope === "root" ? 1 : 3;
    const semanticTarget = declaration.startsWith("const")
      ? semantic?.geometryValuesByStatementIndex.get(useIndex)?.initializer?.target
      : semantic?.rootGeometryReferencesByStatementId.get(`site:${useIndex}`)?.find(site => site.parameterKey === "source")?.reference.target;
    expect(semanticTarget).toMatchObject({ kind: "sourceGeometry", statementIndex: targetIndex, statementId: `site:${targetIndex}` });
    assertLoweredProducer(compiled, useIndex, targetIndex, declaration.startsWith("const"));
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
  it.each([["::Front::A", 2], ["Front.A", null]] as const)(
    "resolves %s across a nearer instance with the same name",
    (reference, expected) => {
      const { source, compiled } = compile(`nui 1
namespace Front {
  point A = coordinate(x: 3, y: 4)
}
module Shape() {
  point A = coordinate(x: 3, y: 4)
  export { A: A }
}
namespace Outer {
  instance Front = Shape()
  point Probe = offset(from: ${reference}, dx: 1, dy: 2)
}
`);
      noErrors(compiled);
      const sem = compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis;
      const probe = compiled.statements.findIndex(s => "name" in s && s.name === "Probe");
      const site = sem?.rootGeometryReferencesByStatementId.get(`site:${probe}`)?.find(s => s.parameterKey === "fromPoint");
      const drawable = compiled.sourceElementsByStatementIndex.get(probe);
      const rootA = compiled.sourceElementsByStatementIndex.get(2);
      if (drawable?.type !== "offsetPoint" || !rootA) throw new Error("Expected root and receiver artifacts");
      const overlay = effective(compiled, drawable.id, "fromPoint");
      const anchor = drawable.fromPoint;
      const effectiveId = overlay && "elementId" in overlay ? overlay.elementId
        : anchor?.mode === "reference" ? anchor.pointId : undefined;
      if (expected === 2) {
        expect(site?.reference.target).toMatchObject({ kind: "sourceGeometry", statementIndex: 2 });
        expect(effectiveId).toBe(rootA.id);
      } else {
        expect(site?.reference.target).toMatchObject({ kind: "deferredModuleExport", instanceName: "Front", exportName: "A" });
        expect(effectiveId).toBeDefined();
        expect(effectiveId).not.toBe(rootA.id);
        const origin = compiled.moduleMaterialization?.originByRuntimeElementId.get(effectiveId!);
        expect(origin).toMatchObject({ kind: "moduleBody", sourceStatementIndex: 5, sourceStatementId: "site:5",
          instancePath: ["site:9"] });
      }
      expect(queryDslReferenceSpellingEdits(source, compiled, source.normalizedSource.lastIndexOf(reference))).toEqual({});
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
          ? semantic?.geometryValuesByStatementIndex.get(2)?.initializer?.target
          : semantic?.rootGeometryReferencesByStatementId.get("site:2")?.find(site => site.parameterKey === "source")?.reference.target;
        expect(target).toMatchObject({ kind: "sourceGeometry", statementIndex: 1, statementId: "site:1" });
        assertLoweredProducer(compiled, 2, 1, lhs.startsWith("const"));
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
      const [oldPath] = before.split(/[.#]/);
      const [newPath] = after.split(/[.#]/);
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
    ["const Probe: point = $", "AB#start"],
    ["const Probe: line = $", "AB"],
    ["const Probe: path = $", "Bend"],
    ["extract Split(source: $, parts: [First: start..B, Second: B..end])", "AB"],
    ["extract Split(source: AB, parts: [First: start..$, Second: B..end])", "B"],
    ["extract Split(source: AB, parts: [First: start..B, Second: $..end])", "B"],
    ["transformCopy Shift(startPoint: $, endPoint: B, parts: [First: AB, Second: BC])", "A"],
    ["transformCopy Shift(startPoint: A, endPoint: $, parts: [First: AB, Second: BC])", "B"],
    ["transformCopy Shift(startPoint: A, endPoint: B, parts: [First: $, Second: BC])", "AB"],
    ["transformCopy Shift(startPoint: A, endPoint: B, parts: [First: AB, Second: $])", "BC"],
    ["extract Split(source: AB, parts: [First: start..B])\n  point Probe = offset(from: $, dx: 1, dy: 2)", "Split.First#start"],
    ["transformCopy Shift(startPoint: A, endPoint: B, parts: [First: AB, Second: BC])\n  point Probe = offset(from: $, dx: 1, dy: 2)", "Shift.Second#end"],
  ] as const)("preserves just the authored path: %s / %s", (template, ref) => {
    const placeholder = fixture(template);
    const from = placeholder.indexOf("$");
    const root = `::Front::${ref}`;
    for (const [before, after, direction] of [[root, ref, "shorten"], [ref, root, "expand"]] as const) {
      const { source, compiled } = compile(placeholder.replace("$", before));
      directAndNamedOracle(compiled, template, ref);
      const [oldPath] = before.split(/[.#]/);
      const [newPath] = after.split(/[.#]/);
      const edit = queryDslReferenceSpellingEdits(source, compiled, from + Math.floor(oldPath!.length / 2))[direction];
      expect(edit, direction).toEqual({ from, to: from + oldPath!.length, expectedText: oldPath, newText: newPath });
      const altered = source.normalizedSource.slice(0, edit!.from) + edit!.newText + source.normalizedSource.slice(edit!.to);
      expect(altered).toBe(placeholder.replace("$", after));
      directAndNamedOracle(compile(altered).compiled, template, ref);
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
    const candidate = (sidecar: readonly GeometryInputTarget[]) =>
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

// Reconcile the compiler's authored site with its actual lowered runtime key,
// rather than treating successful compilation or equal coordinates as proof.
const targetAt = (compiled: Compiled, name: string, property?: string) => {
  const [statementIndex] = element(compiled, name);
  const statementId = compiled.statementMap?.statementIdByStatementIndex?.get(statementIndex);
  expect(statementId).toBeDefined();
  return { statementIndex, statementId, ...(property !== undefined ? { pointKey: property } : {}) };
};
const effective = (compiled: Compiled, elementId: string, key: string) =>
  compiled.moduleGeometryRuntime?.geometryInputTargetsByRuntimeElementId.get(elementId)?.get(key) ??
  compiled.geometryInputTargetsByElementId?.get(elementId)?.get(key);
// Lowered statementIndex is an execution/source-order position, not the parsed
// index. Reconcile the stable StatementMap ID independently in each compile.
const programTargetAt = (compiled: Compiled, name: string, property?: string) => {
  const { statementId, pointKey } = targetAt(compiled, name, property);
  return { statementId, ...(pointKey !== undefined ? { pointKey } : {}) };
};
const programAt = (compiled: Compiled, statementIndex: number) => {
  const entries = compiled.geometryValueProgram?.filter(entry => entry.sourceStatementIndex === statementIndex &&
    entry.occurrence.instancePath.length === 0);
  expect(entries).toHaveLength(1);
  return entries![0]!.construction;
};
// The parsed index and evaluator position differ. Use the stable statement
// ID or actual drawable ID for the lowered proof; never the coordinates.
const assertLoweredProducer = (compiled: Compiled, useIndex: number, targetIndex: number, typed: boolean) => {
  const targetId = compiled.statementMap?.statementIdByStatementIndex?.get(targetIndex);
  const drawableId = compiled.statementMap?.elementIdByStatementIndex.get(targetIndex);
  expect(targetId).toBe(`site:${targetIndex}`);
  expect(drawableId).toBeDefined();
  expect(compiled.sourceElementsByStatementIndex.get(targetIndex)?.id).toBe(drawableId);
  if (typed) {
    expect(programAt(compiled, useIndex)).toMatchObject({ kind: "reference", target: { statementId: targetId } });
  } else {
    const consumer = compiled.sourceElementsByStatementIndex.get(useIndex);
    expect(consumer?.id).toBeDefined();
    expect(effective(compiled, consumer!.id, "source")).toMatchObject({ kind: "drawable", elementId: drawableId });
  }
};
const sourceSemantic = (compiled: Compiled) => compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis;
const sourceProof = (compiled: Compiled, declName: string, property?: string) =>
  ({ kind: "sourceGeometry", ...targetAt(compiled, declName, property) });
const materializedSourceOracle = (compiled: Compiled, declared: string, target: string) => {
  const [index, probe] = element(compiled, declared);
  const [, drawable] = element(compiled, target);
  const statementId = compiled.statementMap?.statementIdByStatementIndex?.get(index);
  expect(statementId).toBeDefined();
  const site = sourceSemantic(compiled)?.rootGeometryReferencesByStatementId.get(statementId!)?.find(entry => entry.parameterKey === "source");
  expect(site?.reference.target).toMatchObject(sourceProof(compiled, target));
  expect(effective(compiled, probe.id, "source")).toMatchObject({ kind: "drawable", elementId: drawable.id });
};
const directAndNamedOracle = (compiled: Compiled, template: string, ref: string) => {
  noErrors(compiled);
  const [target, property] = ref.split("#");
  if (template.startsWith("const Probe:")) {
    const index = compiled.statements.findIndex(statement => statement.kind === "typedDeclaration" && statement.name === "Probe");
    expect(index).toBeGreaterThan(0);
    expect(sourceSemantic(compiled)?.geometryValuesByStatementIndex.get(index)?.initializer?.target)
      .toMatchObject(sourceProof(compiled, target!, property));
    expect(programAt(compiled, index)).toMatchObject({ kind: "reference", target: programTargetAt(compiled, target!, property) });
    return;
  }
  if (/^(point|line|path) Probe = from/.test(template)) {
    materializedSourceOracle(compiled, "Probe", target!);
    return;
  }
  const copy = template.startsWith("transformCopy");
  const hasSecond = template.includes("Second:");
  for (const name of hasSecond ? ["First", "Second"] : ["First"]) {
    const [index, drawable] = element(compiled, name);
    const value = sourceSemantic(compiled)?.geometryValuesByStatementIndex.get(index);
    expect(value?.statementId).toBe(compiled.statementMap?.statementIdByStatementIndex?.get(index));
    const runtime = effective(compiled, drawable.id, "source");
    expect(runtime).toMatchObject({ kind: "geometryValue", occurrence: { sourceStatementId: value?.statementId, instancePath: [] } });
    if (copy) {
      const sourceName = name === "First" ? "AB" : "BC";
      expect(value?.construction).toMatchObject({
        kind: "transformCopy", source: { target: sourceProof(compiled, sourceName) },
        startPoint: { target: sourceProof(compiled, "A") }, endPoint: { target: sourceProof(compiled, "B") }
      });
      expect(programAt(compiled, index)).toMatchObject({
        kind: "transformCopy", source: { kind: "target", target: programTargetAt(compiled, sourceName) },
        startPoint: { kind: "target", target: programTargetAt(compiled, "A") },
        endPoint: { kind: "target", target: programTargetAt(compiled, "B") }
      });
    } else {
      expect(value?.construction).toMatchObject({
        kind: "extractInterval", source: { target: sourceProof(compiled, "AB") },
        left: name === "First" ? "start" : { target: sourceProof(compiled, "B") },
        right: name === "First" ? { target: sourceProof(compiled, "B") } : "end"
      });
      expect(programAt(compiled, index)).toMatchObject({
        kind: "extractInterval", source: { kind: "target", target: programTargetAt(compiled, "AB") },
        left: name === "First" ? "start" : { kind: "target", target: programTargetAt(compiled, "B") },
        right: name === "First" ? { kind: "target", target: programTargetAt(compiled, "B") } : "end"
      });
    }
  }
  if (template.includes("point Probe = offset")) {
    const part = target!.split(".").at(-1)!;
    const [, drawable] = element(compiled, part);
    const [, probe] = element(compiled, "Probe");
    expect(probe).toMatchObject({ fromPoint: { mode: "derived", elementId: drawable.id, pointKey: property } });
  }
};

const compileGraph = async (normalizedSource: string) => {
  const source = { normalizedSource, sourceRevision: 17 };
  const root = { ...source, kind: "root-current" as const, documentId: documentIdFromHost("file:///spelling/root.nui") };
  const graph = await buildMultiDocumentImportGraph({
    root, declarationContributors: [moduleDeclarationContributor], stagedAuthoredEndpoint: true,
    loader: { loadSavedDependency: async (_importer, path) => path === "./lib.nui"
      ? { status: "loaded", snapshot: {
        kind: "dependency-saved", documentId: documentIdFromHost("file:///spelling/lib.nui"),
        savedSourceFingerprint: savedSourceFingerprintFromHost("site-saved-shape"),
        normalizedSource: "nui 1\nexport module Shape() {\n  point A = coordinate(x: 3, y: 4)\n  export { A: A }\n}\n"
      } }
      : { status: "failed", reason: "missing" } }
  });
  const artifact = graph.nodes.get(root.documentId)!.artifact;
  const runtime = createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph, { stagedRootScalarReferenceRoles: true }));
  expect(runtime.valid).toBe(true);
  const compiled = compileDslDocument(normalizedSource, {
    preparsed: artifact.parsed, assignedStatementIds: artifact.statementIdByStatementIndex,
    sourceRevision: source.sourceRevision, moduleRuntimeContext: runtime, stagedRootScalarReferenceRoles: true
  });
  noErrors(compiled);
  expect(compiled.moduleRuntimeContext?.rootDocumentId).toBe(root.documentId);
  return { source, compiled };
};
const graphFixture = (statement: string) => fixture(statement)
  .replace("nui 1\n", 'nui 1\nimport "./lib.nui" as lib\ninstance External = lib::Shape()\n');

describe("#2211 review: actual knot ordinal canonical and overlay proof", () => {
  const textFor = (statement: string) => "curve Probe = bezier(start: A, end: C, intermediates: [" +
    "knot(point: ::Front::B, angle: 0, incoming: 1, outgoing: 2), " +
    `knot(point: ${statement}, angle: 0, incoming: 1, outgoing: 2)])`;
  it.each([false, true])("receives selected canonical knot site and refuses contradictions (graph=%s)", async graph => {
    const raw = "::Front::B";
    const text = graph ? graphFixture(textFor(raw)) : fixture(textFor(raw));
    const { source, compiled } = graph ? await compileGraph(text) : compile(text);
    noErrors(compiled);
    const [index, probe] = element(compiled, "Probe");
    const [, correct] = element(compiled, "B");
    const [, wrong] = element(compiled, "C");
    const statementId = compiled.statementMap?.statementIdByStatementIndex?.get(index);
    expect(statementId).toBeDefined();
    const semantics = sourceSemantic(compiled)!;
    const authored = semantics.rootGeometryReferencesByStatementId.get(statementId!)!;
    const key = "intermediates:1:point";
    const site = authored.find(candidate => candidate.parameterKey === key)!;
    expect(site.reference.target).toMatchObject(sourceProof(compiled, "B"));
    expect(site.span.start).toBeGreaterThan(authored.find(candidate => candidate.parameterKey === "intermediates:0:point")!.span.start);
    if (graph) expect(effective(compiled, probe.id, key)).toMatchObject({ kind: "drawable", elementId: correct.id });
    const first = text.indexOf(raw);
    const selected = text.lastIndexOf(raw);
    const run = (snapshot: Compiled = compiled) => queryDslReferenceSpellingEdits(source, snapshot, selected + 4);
    expect(run().shorten).toEqual({ from: selected, to: selected + raw.length, expectedText: raw, newText: "B" });
    const applySelected = text.slice(0, selected) + "B" + text.slice(selected + raw.length);
    expect(applySelected.slice(first, first + raw.length)).toBe(raw);
    const good = { kind: "drawable", elementId: correct.id, geometryType: "point", stagePath: ["final"] } as const;
    const bad = { ...good, elementId: wrong.id };
    const staged = { ...good, stagePath: ["base"] };
    const runtime = compiled.moduleGeometryRuntime;
    if (graph) expect(runtime).toBeDefined();
    for (const forbidden of [bad, staged]) {
      const root = new Map(compiled.geometryInputTargetsByElementId);
      root.set(probe.id, new Map([...(root.get(probe.id) ?? []), [key, forbidden]]));
      if (!runtime?.geometryInputTargetsByRuntimeElementId.get(probe.id)?.has(key)) {
        expect(run({ ...compiled, geometryInputTargetsByElementId: root })).toEqual({});
      }
      if (runtime) {
        const lowered = new Map(runtime.geometryInputTargetsByRuntimeElementId);
        lowered.set(probe.id, new Map([...(lowered.get(probe.id) ?? []), [key, forbidden]]));
        expect(run({ ...compiled, moduleGeometryRuntime: { ...runtime, geometryInputTargetsByRuntimeElementId: lowered } })).toEqual({});
        const pending = new Map(runtime.geometryInputTargetSourcesByRuntimeElementId);
        pending.set(probe.id, new Map([...(pending.get(probe.id) ?? []), [key, forbidden]]));
        expect(run({ ...compiled, moduleGeometryRuntime: { ...runtime, geometryInputTargetSourcesByRuntimeElementId: pending } })).toEqual({});
      }
    }
    const replaced = new Map(semantics.rootGeometryReferencesByStatementId);
    replaced.set(statementId!, authored.map(candidate => candidate === site
      ? { ...candidate, reference: { ...candidate.reference, target: {
          ...site.reference.target!, ...targetAt(compiled, "C")
        } as typeof site.reference.target } } : candidate));
    const patched = { ...semantics, rootGeometryReferencesByStatementId: replaced };
    expect(run({ ...compiled, sourceSemanticAnalysis: patched, moduleSemanticAnalysis: patched })).toEqual({});
  });
});

describe("#2211 review: actual graph Root versus saved Module shadowing", () => {
  it.each(["::Front::A", "Front.A"])("preserves effective drawable choice for %s", async reference => {
    const text = `nui 1
import "./lib.nui" as lib
namespace Front {
  point A = coordinate(x: 3, y: 4)
}
namespace Inner {
  instance Front = lib::Shape()
  point Probe = offset(from: ${reference}, dx: 1, dy: 2)
}
`;
    const { source, compiled } = await compileGraph(text);
    const [index, probe] = element(compiled, "Probe");
    const [, rootPoint] = element(compiled, "A");
    const statementId = compiled.statementMap?.statementIdByStatementIndex?.get(index);
    const site = sourceSemantic(compiled)?.rootGeometryReferencesByStatementId.get(statementId!)?.find(candidate => candidate.parameterKey === "fromPoint");
    const actual = effective(compiled, probe.id, "fromPoint");
    if (reference.startsWith("::")) {
      expect(site?.reference.target).toMatchObject(sourceProof(compiled, "A"));
      expect(actual).toMatchObject({ kind: "drawable", elementId: rootPoint.id });
      // Removing the root qualifier would choose the nearer instance, not the same A.
      expect(queryDslReferenceSpellingEdits(source, compiled, text.lastIndexOf(reference))).toEqual({});
    } else {
      expect(site?.reference.target).toMatchObject({ kind: "deferredModuleExport", instanceName: "Front", exportName: "A" });
      const anchor = probe.type === "offsetPoint" ? probe.fromPoint : undefined;
      const effectiveId = actual && "elementId" in actual ? actual.elementId
        : anchor?.mode === "reference" ? anchor.pointId : undefined;
      const origin = effectiveId ? compiled.moduleMaterialization?.originByRuntimeElementId.get(effectiveId) : undefined;
      expect({ probe, actual, effectiveId, origin }).toMatchObject({
        effectiveId: expect.any(String), origin: { kind: "moduleBody", sourceStatementIndex: 2,
          sourceDocumentId: documentIdFromHost("file:///spelling/lib.nui") }
      });
      expect(effectiveId).not.toBe(rootPoint.id);
      // #2985: the namespace-qualified receiver is now proved, while the
      // identically named root namespace is still not a legal substitute.
      const from=text.lastIndexOf(reference),expanded="::Inner::Front";
      expect(queryDslReferenceSpellingEdits(source,compiled,from).expand)
        .toEqual({from,to:from+"Front".length,expectedText:"Front",newText:expanded});
      const qualified=await compileGraph(text.slice(0,from)+expanded+text.slice(from+"Front".length));
      const [nextIndex,nextProbe]=element(qualified.compiled,"Probe");
      const nextId=qualified.compiled.statementMap?.statementIdByStatementIndex?.get(nextIndex);
      expect(sourceSemantic(qualified.compiled)?.rootGeometryReferencesByStatementId.get(nextId!)?.find(s=>s.parameterKey==="fromPoint")?.reference.target)
        .toMatchObject({kind:"deferredModuleExport",instanceStatementIndex:site?.reference.target?.kind==="deferredModuleExport"?site.reference.target.instanceStatementIndex:undefined});
      const nextActual=effective(qualified.compiled,nextProbe.id,"fromPoint");
      const nextAnchor=nextProbe.type==="offsetPoint"?nextProbe.fromPoint:undefined;
      const nextEffectiveId=nextActual&&"elementId" in nextActual?nextActual.elementId:nextAnchor?.mode==="reference"?nextAnchor.pointId:undefined;
      const nextOrigin=nextEffectiveId?qualified.compiled.moduleMaterialization?.originByRuntimeElementId.get(nextEffectiveId):undefined;
      expect(nextOrigin?.sourceDocumentId).toBe(origin?.sourceDocumentId);
      expect(nextOrigin?.sourceStatementIndex).toBe(origin?.sourceStatementIndex);
      expect(queryDslReferenceSpellingEdits(qualified.source,qualified.compiled,from+expanded.length-1).shorten?.newText).toBe("Front");
    }
  });
});

describe("#2211 review: ordered member correspondence and shared authority", () => {
  it.each([false, true])("refuses same-sized but unproved list mappings (graph=%s)", async graph => {
    const path = "::Front::B";
    const use = `line Probe = polyline(points: [A, (2, 5), ${path}, A,])`;
    const text = graph ? graphFixture(use) : fixture(use);
    const { source, compiled } = graph ? await compileGraph(text) : compile(text);
    const [, a] = element(compiled, "A");
    const [, b] = element(compiled, "B");
    const [, c] = element(compiled, "C");
    const [index, probe] = element(compiled, "Probe");
    const id = compiled.statementMap!.statementIdByStatementIndex!.get(index)!;
    const sites = sourceSemantic(compiled)?.rootGeometryReferencesByStatementId.get(id) ?? [];
    expect(sites.filter(site => site.parameterKey === "points")).toEqual([]);
    const from = text.lastIndexOf(path);
    const rootTarget = (elementId: string) => ({ kind: "drawable", elementId, geometryType: "point" } as const);
    const coordinate = { kind: "coordinate", anchor: { mode: "coordinate", x: 2, y: 5 } } as const;
    const members = [rootTarget(a.id), coordinate, rootTarget(b.id), rootTarget(a.id)] as const;
    const conflicted = [
      [rootTarget(c.id), ...members.slice(1)],
      [members[0], { ...coordinate, anchor: { ...coordinate.anchor, y: 999 } }, members[2], members[3]],
      [...members.slice(0, 3), rootTarget(c.id)]
    ];
    const run = (snapshot: Compiled) => queryDslReferenceSpellingEdits(source, snapshot, from + 3);
    const withRoot = (targets: readonly GeometryInputTarget[]) =>
      ({ ...compiled, geometryInputTargetsByElementId: new Map([[probe.id, new Map([["points", targets]])]]) });
    expect(run(withRoot(members)).shorten?.newText).toBe("B");
    for (const wrong of conflicted) {
      expect(run(withRoot(wrong))).toEqual({});
      const runtime = compiled.moduleGeometryRuntime;
      if (graph) {
        expect(runtime).toBeDefined();
        const lowered = new Map(runtime!.geometryInputTargetsByRuntimeElementId);
        lowered.set(probe.id, new Map([...(lowered.get(probe.id) ?? []), ["points", wrong]]));
        expect(run({ ...withRoot(members), moduleGeometryRuntime: { ...runtime!, geometryInputTargetsByRuntimeElementId: lowered } })).toEqual({});
        const pending = new Map(runtime!.geometryInputTargetSourcesByRuntimeElementId);
        pending.set(probe.id, new Map([...(pending.get(probe.id) ?? []), ["points", wrong]]));
        expect(run({ ...withRoot(members), moduleGeometryRuntime: { ...runtime!, geometryInputTargetSourcesByRuntimeElementId: pending } })).toEqual({});
      }
    }
  });

  it("refuses a shared transformCopy point if just one member's proof conflicts", () => {
    const { source, compiled } = compile(fixture("transformCopy Shift(startPoint: ::Front::A, endPoint: B, parts: [First: AB, Second: BC])"));
    const caret = source.normalizedSource.lastIndexOf("::Front::A");
    expect(queryDslReferenceSpellingEdits(source, compiled, caret).shorten?.newText).toBe("A");
    const semantic = sourceSemantic(compiled)!;
    const index = element(compiled, "Second")[0];
    const member = semantic.geometryValuesByStatementIndex.get(index)!;
    expect(member.construction?.kind).toBe("transformCopy");
    if (member.construction?.kind !== "transformCopy") throw new Error("Missing second member");
    const values = new Map(semantic.geometryValuesByStatementIndex);
    const start = member.construction.startPoint;
    expect(start.target?.kind).toBe("sourceGeometry");
    if (start.target?.kind !== "sourceGeometry") throw new Error("Missing shared start proof");
    values.set(index, { ...member, construction: { ...member.construction,
      startPoint: { ...start, target: { ...start.target, ...targetAt(compiled, "C"),
        statementId: targetAt(compiled, "C").statementId! } }
    } });
    const patched = { ...semantic, geometryValuesByStatementIndex: values };
    expect(queryDslReferenceSpellingEdits(source, { ...compiled, moduleSemanticAnalysis: patched }, caret)).toEqual({});
  });

  it("materialization cannot rely on its Source string after effective override drift", () => {
    const { source, compiled } = compile(fixture("point Probe = from(source: ::Front::A)"));
    const caret = source.normalizedSource.lastIndexOf("::Front::A");
    const [, probe] = element(compiled, "Probe");
    const [, wrong] = element(compiled, "C");
    expect(queryDslReferenceSpellingEdits(source, compiled, caret).shorten?.newText).toBe("A");
    const runtime = compiled.moduleGeometryRuntime;
    const targets = new Map(runtime?.geometryInputTargetsByRuntimeElementId ?? compiled.geometryInputTargetsByElementId);
    targets.set(probe.id, new Map([["source", { kind: "drawable", elementId: wrong.id, geometryType: "point" }]]));
    const changed = runtime
      ? { ...compiled, moduleGeometryRuntime: { ...runtime, geometryInputTargetsByRuntimeElementId: targets } }
      : { ...compiled, geometryInputTargetsByElementId: targets };
    expect(queryDslReferenceSpellingEdits(source, changed, caret)).toEqual({});
  });
});

describe("#2320 authored spelling edits keep member and endpoint suffixes", () => {
  it.each([
    ["point Probe = onLine(from: $, distance: 2)", "AB", "#end"],
    ["extract Split(source: AB, parts: [First: start..B])\n  point Probe = offset(from: $, dx: 1, dy: 2)", "Split", ".First#start"],
    ["transformCopy Shift(startPoint: A, endPoint: B, parts: [First: AB, Second: BC])\n  point Probe = onLine(from: $, distance: 2)", "Shift", ".Second#end"]
  ] as const)("edits only the qualified receiver for %s", (template, receiver, suffix) => {
    const placeholder = fixture(template);
    const qualified = `::Front::${receiver}`;
    for (const [before, after, direction] of [[qualified, receiver, "shorten"], [receiver, qualified, "expand"]] as const) {
      const { source, compiled } = compile(placeholder.replace("$", before + suffix), true);
      noErrors(compiled);
      const from = source.normalizedSource.indexOf(before + suffix);
      expect(from).toBeGreaterThanOrEqual(0);
      const edit = queryDslReferenceSpellingEdits(source, compiled, from)[direction];
      expect(edit).toEqual({ from, to: from + before.length, expectedText: before, newText: after });
      expect(edit).toBeDefined();
      const next = source.normalizedSource.slice(0, edit!.from) + edit!.newText + source.normalizedSource.slice(edit!.to);
      expect(next).toBe(placeholder.replace("$", after + suffix));
      const recompiled = compile(next, true).compiled;
      noErrors(recompiled);
      const [beforeIndex, beforeElement] = element(compiled, "Probe");
      const [afterIndex, afterElement] = element(recompiled, "Probe");
      expect(afterIndex).toBe(beforeIndex);
      expect(afterElement).toEqual(beforeElement);
      const member = suffix.startsWith(".") ? suffix.slice(1).split("#")[0] : undefined;
      if (member) {
        const [, part] = element(compiled, member);
        const key = template.includes("onLine") ? "endpoint" : "fromPoint";
        const pointKey = suffix.split("#")[1];
        const proof = (text: string) => ({ kind: "drawable", elementId: part.id, geometryType: "line", pointKey,
          stagePath: ["final"], sourceText: text });
        expect(compiled.geometryInputTargetsByElementId?.get(beforeElement.id)?.get(key)).toEqual(proof(before + suffix));
        expect(recompiled.geometryInputTargetsByElementId?.get(afterElement.id)?.get(key)).toEqual(proof(after + suffix));
        const wrongTarget = { ...proof(before + suffix), kind: "drawable" as const,
          geometryType: "line" as const, elementId: element(compiled, "AB")[1].id };
        const conflicting = new Map(compiled.geometryInputTargetsByElementId);
        conflicting.set(beforeElement.id, new Map([[key, wrongTarget]]));
        const runtime = compiled.moduleGeometryRuntime;
        const runtimeTargets = new Map(runtime?.geometryInputTargetsByRuntimeElementId);
        runtimeTargets.set(beforeElement.id, new Map([[key, wrongTarget]]));
        const broken = { ...compiled, geometryInputTargetsByElementId: conflicting,
          ...(runtime ? { moduleGeometryRuntime: { ...runtime, geometryInputTargetsByRuntimeElementId: runtimeTargets } } : {}) };
        expect(queryDslReferenceSpellingEdits(source, broken, from)).toEqual({});
      }
    }
  });
});

it("#2608 shortens an exact generated endpoint receiver in a closed Module with a saved import", async () => {
  const long = "Outer::Closed::Copy";
  const short = "Closed::Copy";
  const sourceFor = (receiver: string, shadow = false) => [
    "nui 1", 'import "./lib.nui" as lib', "instance External = lib::Shape()",
    "module Draft() {", "namespace Outer {", ...local.slice(0, 4),
    ...(shadow ? ["transformCopy Copy(startPoint: A, endPoint: C, parts: [Part: AB])"] : []),
    "namespace Closed {", "transformCopy Copy(startPoint: A, endPoint: B, parts: [Part: AB])", "}",
    "curve Probe = bezier(start: " + receiver + ".Part#start, end: C, startAngle: 0, startLength: 2, endAngle: 0, endLength: 2)",
    "}", "export { Probe: Outer::Probe }", "}", "instance Cut = Draft()"
  ].join("\n");
  const partTarget = (compiled: Compiled) => {
    const owner = compiled.moduleSemanticAnalysis?.definitions.find(x => x.name === "Draft");
    const slot = owner?.bodyStatements.flatMap(x => x.geometryReferences)
      .find(x => x.parameterKey === "startPoint" && x.reference.source.endsWith(".Part#start"));
    const target = slot?.reference.target;
    expect(target).toMatchObject({ kind: "sourceGeometry", pointKey: "start", stagePath: ["final"] });
    if (target?.kind !== "sourceGeometry") throw new Error("expected the generated source part");
    const part = compiled.statements[target.statementIndex];
    expect(part?.kind).toBe("element");
    if (part?.kind !== "element") throw new Error("missing source part");
    expect(part.extractPart?.declaration).toBe("transformCopy");
    return { index: target.statementIndex, head: part.extractPart?.declarationIndex };
  };
  const { source, compiled } = await compileGraph(sourceFor(long, true));
  const from = source.normalizedSource.indexOf(long + ".Part#start");
  const expected = { from, to: from + long.length, expectedText: long, newText: short };
  for (const caret of [from + 1, from + long.length + 2, from + long.length + 8]) {
    expect(queryDslReferenceSpellingEdits(source, compiled, caret).shorten).toEqual(expected);
  }
  const edited = source.normalizedSource.slice(0, expected.from) + short + source.normalizedSource.slice(expected.to);
  expect(edited).toBe(sourceFor(short, true));
  const { compiled: recompiled } = await compileGraph(edited);
  const { compiled: wrong } = await compileGraph(sourceFor("Copy", true));
  expect(partTarget(recompiled)).toEqual(partTarget(compiled));
  expect(partTarget(wrong)).not.toEqual(partTarget(compiled));
  expect(queryDslReferenceSpellingEdits({ ...source, sourceRevision: 18 }, compiled, from)).toEqual({});
});

it.each([
  ["reverse E()","reverse E","E"],["move E(from: P,to:(10,1))","from: P","P"],
  ["for i in range(min: N,max:3,step:1) {\npoint Temp=coordinate(x:i,y:0)\n}","min: N","N"]
])("#2985 root header with a current saved graph %s",async(body,marker,name)=>{
  const text=["nui 1",'import "./lib.nui" as lib',"instance Decoy=lib::Shape()","const N:number=2",
    "point P=coordinate(x:0,y:0)","line E=segment(start:P,end:(10,0))",body].join("\n");
  const {source,compiled}=await compileGraph(text);
  const from=text.lastIndexOf(marker)+marker.length-name.length;
  const long="::"+name;
  expect(queryDslReferenceSpellingEdits(source,compiled,from+1).expand)
    .toEqual({from,to:from+name.length,expectedText:name,newText:long});
  const qualified=await compileGraph(text.slice(0,from)+long+text.slice(from+name.length));
  expect(queryDslReferenceSpellingEdits(qualified.source,qualified.compiled,from+long.length-1).shorten)
    .toEqual({from,to:from+long.length,expectedText:long,newText:name});

});
