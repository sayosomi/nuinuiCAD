import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createNuiLanguageSession, queryDslReferencePickTarget } from "@nuinuicad/nui-language";
import { createRustStdioParityClient, fixtureFromSource as compileFixtureFromSource, optionsFor } from "../../test/evaluationParitySupport";
import { evaluateElements } from "../geometry/evaluate";
import { evaluationPayloadToResult } from "../geometry/evaluationPayload";
import { referencePickCandidates as productionPickCandidates } from "./referencePickCandidates";
import { hitTestReferencePickPoints, filterReferencePickGeometryHits } from "./referencePickHitTest";
import { hitTestCanvasGeometryAll } from "../components/DrawingCanvasHitTest";
import { referencePickCanvasEvaluationFor } from "../vscode/referencePickCanvasSession";
import { referencePickTargetProofFor } from "../vscode/referencePickProtocol";
import { planVscodeReferencePickSourceEdit } from "../vscode/referencePickSourceEdit";

const fixtureFromSource = (source: string) => compileFixtureFromSource(source, true);
const referencePickCandidates = (input: Parameters<typeof productionPickCandidates>[0]) =>
  productionPickCandidates({ ...input, stagedAuthoredMembers: true });

let rust: ReturnType<typeof createRustStdioParityClient>;
beforeAll(() => { rust = createRustStdioParityClient(process.cwd()); }, 30_000);
afterAll(() => rust?.dispose());
const both = async (fixture: ReturnType<typeof fixtureFromSource>) => [
  evaluateElements(fixture.elements, optionsFor(fixture)),
  evaluationPayloadToResult(await rust.evaluate(fixture.elements, optionsFor(fixture)))
];

const pickAt = (source: string, fragment: string) => {
  const fixture = fixtureFromSource(source);
  const compiled = fixture.compiled!.doc;
  const snapshot = { normalizedSource: source, sourceRevision: compiled.spans.sourceMap.sourceRevision };
  const position = source.indexOf(fragment) + (fragment.includes("source: ") ? fragment.indexOf("source: ") + "source: ".length : fragment.startsWith("reverse ") ? "reverse ".length : 0);
  const target = queryDslReferencePickTarget({ source: snapshot, position,
    semantic: { sourceRevision: snapshot.sourceRevision, sourceText: source, compiled } });
  if (!target) throw new Error(`missing production pick target: ${fragment}`);
  const evaluation = evaluateElements(fixture.elements, optionsFor(fixture));
  expect(evaluation.errors).toEqual([]);
  const candidates = referencePickCandidates({ compiled, evaluation, target });
  return { fixture, compiled, snapshot, position, target, evaluation, candidates };
};

describe("Reference Pick source-position values (#1567 MEDIUM-01)", () => {
  it("presents the endpoint read before reverse, rather than the final drawable endpoint", () => {
    const source = `nui 1
line L = segment(start: (0, 0), end: (100, 0))
point P = from(source: L#end)
reverse L()`;
    const pick = pickAt(source, "source: L#end");
    const line = pick.fixture.elements.find(element => element.name === "L")!;
    const point = pick.fixture.elements.find(element => element.name === "P")!;
    expect(pick.evaluation.computedGeometry.get(line.id)).toMatchObject({ end: { x: 0, y: 0 } });
    expect(pick.evaluation.computedGeometry.get(point.id)).toMatchObject({ x: 100, y: 0 });
    const option = pick.candidates.find(candidate => candidate.elementId === line.id)!.options.find(option =>
      option.kind === "point" && option.reference.pointKey === "end")!;
    expect(option).toMatchObject({ kind: "point", reference: { base: "L", pointKey: "end" }, point: { x: 100, y: 0 } });
    const edit = planVscodeReferencePickSourceEdit({ source: pick.snapshot, compiled: pick.compiled,
      normalizedSourceOffset: pick.position, targetProof: referencePickTargetProofFor(source, pick.target)!,
      references: [option.reference], allowedCandidateReferences: [option.reference] });
    expect(edit?.replacement).toBe("L#end");
  });

  it.each([
    { name: "before move and reverse", body: "point P = from(source: L#start)\nmove L(from: (0, 0), to: (10, 0))\nreverse L()", end: 100 },
    { name: "between move and reverse", body: "move L(from: (0, 0), to: (10, 0))\npoint P = from(source: L#start)\nreverse L()", end: 110 },
    { name: "after move and reverse", body: "move L(from: (0, 0), to: (10, 0))\nreverse L()\npoint P = from(source: L#start)", end: 10 },
    { name: "after disabled move", body: "if (false) {\nmove L(from: (0, 0), to: (10, 0))\n}\npoint P = from(source: L#start)\nreverse L()", end: 100 }
  ])("inserts the point shown $name in TS and Rust", async ({ body, end }) => {
    const source = `nui 1\nline L = segment(start: (0, 0), end: (100, 0))\n${body}`;
    const pick = pickAt(source, "source: L#start");
    for (const evaluation of await both(pick.fixture)) {
      const candidates = referencePickCandidates({ ...pick, evaluation });
      const option = candidates.flatMap(candidate => candidate.options).find(option => option.kind === "point" &&
        option.reference.base === "L" && option.reference.pointKey === "end")!;
      expect(option).toMatchObject({ kind: "point", point: { x: end, y: 0 } });
      const hits = hitTestReferencePickPoints({ screen: { x: end, y: 0 }, candidates,
        worldToScreen: point => point, hitRadiusPx: 0.1 });
      expect(hits.some(hit => hit.option === option)).toBe(true);
      const edit = planVscodeReferencePickSourceEdit({ source: pick.snapshot, compiled: pick.compiled,
        normalizedSourceOffset: pick.position, targetProof: referencePickTargetProofFor(source, pick.target)!,
        references: [option.reference], allowedCandidateReferences: candidates.flatMap(candidate => candidate.options.map(option => option.reference)) })!;
      expect(edit.replacement).toBe("L#end");
      const changedSource = source.slice(0, edit.range.from) + edit.replacement + source.slice(edit.range.to);
      const definition = createNuiLanguageSession(changedSource, { stagedRootScalarReferenceRoles: true }).definition(changedSource.indexOf("L#end") + 1);
      expect(definition?.declarationRange && changedSource.slice(definition.declarationRange.from, definition.declarationRange.to)).toBe("L");
      const changed = fixtureFromSource(changedSource);
      for (const result of await both(changed)) {
        expect(result.errors).toEqual([]);
        const point = changed.elements.find(element => element.name === "P")!;
        expect(result.computedGeometry.get(point.id)).toMatchObject({ x: end, y: 0 });
      }
    }
  });

  it("preserves a legitimate forward owner declaration", async () => {
    const source = `nui 1
point P = from(source: L#end)
line L = segment(start: (0, 0), end: (100, 0))
move L(from: (0, 0), to: (10, 0))`;
    const pick = pickAt(source, "source: L#end");
    for (const evaluation of await both(pick.fixture)) {
      expect(referencePickCandidates({ ...pick, evaluation }).flatMap(candidate => candidate.options))
        .toContainEqual(expect.objectContaining({ reference: { base: "L", pointKey: "end" }, point: expect.objectContaining({ x: 100, y: 0 }) }));
    }
  });

  it.each([
    ["Before", [10, 30]], ["Between", [15, 35]], ["After", [15, 25]]
  ] as const)("keeps generated ordinals and bulk/indexed prefixes at %s", async (name, ends) => {
    const source = `nui 1
for i in range(min: 0, max: 1, step: 1) {
 line L = segment(start: (i * 20, 0), end: (i * 20 + 10, 0))
point Before = from(source: L[i]#start)
move L(from: (0, 0), to: (5, 0))
point Between = from(source: L[i]#start)
reverse L[1]()
point After = from(source: L[i]#start)
}`;
    const pick = pickAt(source, `point ${name} = from(source: L[i]#start)`);
    for (const evaluation of await both(pick.fixture)) {
      expect(evaluation.errors).toEqual([]);
      // Map traversal order is not occurrence identity.
      const reordered = { ...evaluation, computedGeometry: new Map([...evaluation.computedGeometry].reverse()) };
      const candidates = referencePickCandidates({ ...pick, evaluation: reordered });
      const options = candidates.flatMap(candidate => candidate.options).filter(option => option.kind === "point" && option.reference.base === "L" && option.reference.pointKey === "end");
      expect(options.map(option => option.reference)).toEqual([{ base: "L", occurrenceIndex: 0, pointKey: "end" }, { base: "L", occurrenceIndex: 1, pointKey: "end" }]);
      expect(options.map(option => option.kind === "point" ? option.point.x : null)).toEqual(ends);
      for (const [index, option] of options.entries()) {
        const edit = planVscodeReferencePickSourceEdit({ source: pick.snapshot, compiled: pick.compiled,
          normalizedSourceOffset: pick.position, targetProof: referencePickTargetProofFor(source, pick.target)!,
          references: [option.reference], allowedCandidateReferences: options.map(option => option.reference) })!;
        expect(edit.replacement).toBe(`L[${index}]#end`);
        const changed = fixtureFromSource(source.slice(0, edit.range.from) + edit.replacement + source.slice(edit.range.to));
        for (const result of await both(changed)) {
          const template = changed.elements.find(element => element.name === name)!;
          const rows = result.forGroupGeneratedRows!.filter(row => row.templateElementId === template.id);
          expect(rows).toHaveLength(2);
          expect(result.computedGeometry.get(rows[1]!.generatedElementId)).toMatchObject({ x: ends[index], y: 0 });
          if (index === 0) {
            expect(result.errors).toEqual([]);
            expect(result.computedGeometry.get(rows[0]!.generatedElementId)).toMatchObject({ x: ends[0], y: 0 });
          } else {
            // A future occurrence is unavailable in the first frame; it must
            // report that error rather than silently resolving occurrence zero.
            expect(result.computedGeometry.has(rows[0]!.generatedElementId)).toBe(false);
            expect(result.errors.map(error => error.elementId)).toContain(rows[0]!.generatedElementId);
          }
        }
      }
    }
  });

  it("shares source-use geometry with body rendering, hit testing and Fit without changing final drawables", async () => {
    const source = `nui 1
line L = segment(start: (0, 0), end: (100, 0))
line Copy = from(source: L)
move L(from: (0, 0), to: (300, 0))`;
    const pick = pickAt(source, "source: L");
    const owner = pick.fixture.elements.find(element => element.name === "L")!;
    for (const evaluation of await both(pick.fixture)) {
      const candidates = referencePickCandidates({ ...pick, evaluation });
      const projected = referencePickCanvasEvaluationFor({ target: pick.target, candidates }, evaluation);
      const line = projected.computedGeometry.get(owner.id)!;
      expect(line).toMatchObject({ start: { x: 0, y: 0 }, end: { x: 100, y: 0 } });
      expect(evaluation.computedGeometry.get(owner.id)).toMatchObject({ start: { x: 300, y: 0 } });
      if (line.kind !== "line") throw new Error("expected line projection");
      const hit = (x: number) => filterReferencePickGeometryHits(hitTestCanvasGeometryAll({ screen: { x, y: 0 },
        lines: [{ line, start: line.start, end: line.end }], arcs: [], curves: [], offsetLines: [], joinedPaths: [], polylines: [], images: [], texts: [], points: [] }), candidates);
      expect(hit(50).map(hit => hit.elementId)).toEqual([owner.id]);
      expect(hit(350)).toEqual([]);
    }
  });

  it.each(["final", "base", "prefix"] as const)("#2916 refuses another drawable's %s row for an occupied list", async phase => {
    const use = "line Work = polyline(points: [L#start, L#end])";
    const move = "move L(from: (0, 0), to: (10, 0))";
    const source = ["nui 1", "line L = segment(start: (0, 0), end: (100, 0))",
      "line Other = segment(start: (0, 20), end: (200, 20))",
      ...(phase === "base" ? [use, move] : phase === "prefix" ? [move, use, "reverse L()"] : [use])].join("\n");
    const pick = pickAt(source, "[L#start");
    const owner = pick.fixture.elements.find(item => item.name === "L")!.id;
    const other = pick.fixture.elements.find(item => item.name === "Other")!.id;
    const field = phase === "base" ? "preMutationGeometry" : phase === "prefix" ? "transformationStageGeometry" : "computedGeometry";
    for (const evaluation of await both(pick.fixture)) {
      const options = (result: typeof evaluation) => referencePickCandidates({ ...pick, evaluation: result })
        .flatMap(candidate => candidate.options).filter(option => option.reference.pointKey === "end");
      expect(options(evaluation)).toContainEqual(expect.objectContaining({
        reference: { base: "L", pointKey: "end" }, point: expect.objectContaining({ x: phase === "prefix" ? 110 : 100 })
      }));
      const rows = new Map(evaluation[field]);
      const key = [...rows].find(([, row]) => row.elementId === owner && row.kind === "line" &&
        row.end.x === (phase === "prefix" ? 110 : 100))?.[0];
      if (!key) throw Error("Missing expected source-position geometry");
      rows.set(key, evaluation.computedGeometry.get(other)!);
      const actual = options({ ...evaluation, [field]: rows }).map(option => option.reference.base);
      expect(actual).not.toContain("L");
      expect(actual).toContain("Other");
    }
  });

  it("#2916 drops a mismatched generated list candidate without renumbering siblings", async () => {
    const source = ["nui 1", "for i in range(min: 0, max: 1, step: 1) {",
      " line L = segment(start: (i * 20, 0), end: (i * 20 + 10, 0))", "}",
      "point A = coordinate(x: 0, y: 5)", "point B = coordinate(x: 2, y: 3)", "line Work = polyline(points: [A, B])"].join("\n");
    const pick = pickAt(source, "[A, B]");
    for (const evaluation of await both(pick.fixture)) {
      const [first, second] = evaluation.forGroupGeneratedRows!.map(row => row.generatedElementId);
      const ends = (result: typeof evaluation) => referencePickCandidates({ ...pick, evaluation: result }).flatMap(candidate =>
        candidate.options.flatMap(option => option.kind === "point" && option.reference.base === "L" && option.reference.pointKey === "end"
          ? [[option.reference.occurrenceIndex, candidate.elementId, option.point.x]] : []));
      expect(ends(evaluation)).toEqual([[0, first, 10], [1, second, 30]]);
      const computedGeometry = new Map(evaluation.computedGeometry);
      computedGeometry.set(first!, computedGeometry.get(second!)!);
      expect(ends({ ...evaluation, computedGeometry })).toEqual([[1, second, 30]]);
      const references = referencePickCandidates({ ...pick, evaluation }).flatMap(candidate =>
        candidate.options.filter(option => option.reference.base === "L" && option.reference.pointKey === "end")
          .map(option => option.reference));
      const edit = planVscodeReferencePickSourceEdit({ source: pick.snapshot, compiled: pick.compiled,
        normalizedSourceOffset: pick.position, targetProof: referencePickTargetProofFor(source, pick.target),
        references, allowedCandidateReferences: references });
      expect(edit?.replacement).toBe("[L[0]#end, L[1]#end]");
      const changed = fixtureFromSource(source.slice(0, edit!.range.from) + edit!.replacement + source.slice(edit!.range.to));
      const work = changed.elements.find(element => element.name === "Work")!;
      for (const result of await both(changed)) {
        expect(result.errors).toEqual([]);
        expect(result.computedGeometry.get(work.id)).toMatchObject({ kind: "polyline", start: { x: 10 }, end: { x: 30 } });
      }
    }
  });

  it.each([0, 1, 2])("#2916 retains the mixed vertex ordinal and evaluates selector %i", async index => {
    const source = ["nui 1", "for i in range(min: 0, max: 1, step: 1) {",
      " point Mark = coordinate(x: i * 20, y: 4)", "}", `const choiceIndex: number = ${index}`,
      "line Work = polyline(points: [(0, 0), Mark[choiceIndex], (60, 0)])"].join("\n");
    const fixture = fixtureFromSource(source);
    const owner = fixture.elements.find(item => item.name === "Work")!.id;
    for (const result of await both(fixture)) {
      if (index === 2) {
        expect(result.computedGeometry.has(owner)).toBe(false);
        expect(result.errors.map(error => error.elementId)).toContain(owner);
      } else {
        expect(result.errors).toEqual([]);
        expect(result.computedGeometry.get(owner)).toMatchObject({ kind: "polyline",
          segments: [{ start: { x: 0, y: 0 }, end: { x: index * 20, y: 4 } },
            { start: { x: index * 20, y: 4 }, end: { x: 60, y: 0 } }] });
      }
    }
  });

  it("#2916 checks the bound Module parameter geometry at its call site", async () => {
    const source = ["nui 1", "module Draft(input: line) {",
      " line Use = offset(sources: [input], distance: 1, side: @left)", "}",
      "line L = segment(start: (0, 0), end: (100, 0))",
      "line Other = segment(start: (0, 20), end: (200, 20))",
      "instance Sample = Draft(input: L)", "move L(from: (0, 0), to: (10, 0))"].join("\n");
    const pick = pickAt(source, "[input]");
    const owner = pick.fixture.elements.find(item => item.name === "L")!.id;
    const other = pick.fixture.elements.find(item => item.name === "Other")!.id;
    for (const evaluation of await both(pick.fixture)) {
      const inputs = (result: typeof evaluation) => referencePickCandidates({ ...pick, evaluation: result })
        .filter(candidate => candidate.options.some(option => option.reference.base === "input"))
        .map(candidate => candidate.elementId);
      expect(inputs(evaluation)).toEqual([owner]);
      const preMutationGeometry = new Map(evaluation.preMutationGeometry);
      preMutationGeometry.set(owner, evaluation.computedGeometry.get(other)!);
      expect(inputs({ ...evaluation, preMutationGeometry })).toEqual([]);
    }
  });

  it("omits an unavailable prefix instead of substituting final geometry", () => {
    const source = `nui 1
line L = segment(start: (0, 0), end: (100, 0))
move L(from: (0, 0), to: (10, 0))
point P = from(source: L#end)
reverse L()`;
    const pick = pickAt(source, "source: L#end");
    expect(referencePickCandidates({ ...pick, evaluation: { ...pick.evaluation, transformationStageGeometry: new Map() } })
      .flatMap(candidate => candidate.options).some(option => option.reference.base === "L")).toBe(false);
  });

  it("keeps mutation-selector presentation distinct from a value read", () => {
    const source = `nui 1
line L = segment(start: (0, 0), end: (100, 0))
point P = from(source: L#end)
reverse L()`;
    const pick = pickAt(source, "reverse L");
    expect(pick.target.syntax).toBe("transformationTarget");
    expect(pick.candidates.flatMap(candidate => candidate.options).map(option => option.reference)).toEqual([{ base: "L" }]);
    expect(pick.candidates.every(candidate => candidate.geometry === undefined)).toBe(true);
    expect(referencePickCanvasEvaluationFor(pick, pick.evaluation).computedGeometry).toBe(pick.evaluation.computedGeometry);
  });

  it("keeps numeric properties and inserted coordinates on the selected prefix", async () => {
    const source = `nui 1
line L = segment(start: (0, 0), end: (100, 0))
move L(from: (0, 0), to: (10, 0), scale: 2)
point P = coordinate(x: L#length, y: 0)
reverse L()`;
    const pick = pickAt(source, "L#length");
    for (const evaluation of await both(pick.fixture)) {
      const candidate = referencePickCandidates({ ...pick, evaluation }).find(candidate => candidate.options.some(option => option.reference.base === "L"))!;
      expect(candidate.geometry).toMatchObject({ length: 200, end: { x: 210, y: 0 } });
      const option = candidate.options.find(option => option.kind === "numericProperty" && option.properties.includes("endPoint.x"))!;
      if (option.kind !== "numericProperty") throw new Error("missing endpoint numeric option");
      expect(option.point).toMatchObject({ x: 210, y: 0 });
      const edit = planVscodeReferencePickSourceEdit({ source: pick.snapshot, compiled: pick.compiled,
        normalizedSourceOffset: pick.position, targetProof: referencePickTargetProofFor(source, pick.target)!,
        references: [], allowedCandidateReferences: [], numericProperty: { reference: option.reference, property: "endPoint.x" },
        allowedNumericCandidates: [{ reference: option.reference, properties: option.properties }], requiresGraphDraftValidation: true })!;
      expect(edit.replacement).toBe("L#end#x");
      const changed = fixtureFromSource(source.slice(0, edit.range.from) + edit.replacement + source.slice(edit.range.to));
      for (const result of await both(changed)) {
        expect(result.errors).toEqual([]);
        expect(result.computedGeometry.get(changed.elements.find(element => element.name === "P")!.id)).toMatchObject({ x: 210, y: 0 });
      }
    }
  });

  it("uses definition-local prefixes per Module instance and completed prefixes across export ownership", async () => {
    const source = `nui 1
module M(width: number) {
 line L = segment(start: (0, 0), end: (width, 0))
 move L(from: (0, 0), to: (10, 0))
 point P = from(source: L#start)
 reverse L()
 line Out = from(source: L)
  export { Out: Out }
}
instance One = M(width: 100)
instance Two = M(width: 200)
point Outside = from(source: One.Out#start)`;
    const pick = pickAt(source, "source: L#start");
    for (const evaluation of await both(pick.fixture)) {
      const options = referencePickCandidates({ ...pick, evaluation }).flatMap(candidate => candidate.options)
        .filter(option => option.kind === "point" && option.reference.base === "L" && option.reference.pointKey === "end");
      expect(options.map(option => option.kind === "point" ? option.point.x : null)).toEqual([110, 210]);
      const edit = planVscodeReferencePickSourceEdit({ source: pick.snapshot, compiled: pick.compiled,
        normalizedSourceOffset: pick.position, targetProof: referencePickTargetProofFor(source, pick.target)!,
        references: [options[0]!.reference], allowedCandidateReferences: options.map(option => option.reference) })!;
      expect(edit.replacement).toBe("L#end");
      const changed = fixtureFromSource(source.slice(0, edit.range.from) + edit.replacement + source.slice(edit.range.to));
      for (const result of await both(changed)) {
        expect(result.errors).toEqual([]);
        expect(changed.elements.filter(element => element.name === "P").map(element => result.computedGeometry.get(element.id)))
          .toEqual([expect.objectContaining({ x: 110, y: 0 }), expect.objectContaining({ x: 210, y: 0 })]);
      }
      const outsideTarget = queryDslReferencePickTarget({ source: pick.snapshot,
        position: source.indexOf("One.Out#start") + 1,
        semantic: { sourceRevision: pick.snapshot.sourceRevision, sourceText: source, compiled: pick.compiled } })!;
      const outsideOptions = referencePickCandidates({ ...pick, target: outsideTarget, evaluation }).flatMap(candidate => candidate.options);
      const outsideOption = outsideOptions.find(option => option.kind === "point" &&
        option.reference.authoredMember?.receiver === "One" && option.reference.pointKey === "end");
      expect(outsideOption).toMatchObject({ reference: { base: "One::Out", pointKey: "end", authoredMember: { receiver: "One", name: "Out" } },
        point: { x: 10, y: 0 } });
      const outsideEdit = planVscodeReferencePickSourceEdit({ source: pick.snapshot, compiled: pick.compiled,
        normalizedSourceOffset: source.indexOf("One.Out#start") + 1, targetProof: referencePickTargetProofFor(source, outsideTarget)!,
        references: [outsideOption!.reference], allowedCandidateReferences: outsideOptions.map(option => option.reference) });
      expect(outsideEdit?.replacement).toBe("One.Out#end");
      const outsideChanged = fixtureFromSource(source.slice(0, outsideEdit!.range.from) + outsideEdit!.replacement + source.slice(outsideEdit!.range.to));
      for (const outsideResult of await both(outsideChanged)) {
        expect(outsideResult.errors).toEqual([]);
        const outsidePoint = outsideChanged.elements.find(element => element.name === "Outside")!;
        expect(outsideResult.computedGeometry.get(outsidePoint.id)).toMatchObject({ x: 10, y: 0 });
      }
    }
  });
});
