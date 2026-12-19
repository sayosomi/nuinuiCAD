import { describe, expect, it } from "vitest";
import { compileDslDocument } from "../dsl/dslDocument";
import { parseDslSnapshot } from "../dsl/dslParser";
import { untouchedBezierKnotIdsForCandidate } from "./bezierKnotReconciliation";

const first = "knot(point: B, angle: 32, incoming: 3, outgoing: 4)";
const second = "knot(point: C, angle: 42, incoming: 6, outgoing: 7)";
const textFor = (knots: string) => [
  "nui 1",
  "point A = coordinate(x: 0, y: 3)",
  "point B = offset(from: A, dx: 6, dy: 7)",
  "point C = coordinate(x: 12, y: 13)",
  "point D = coordinate(x: 18, y: 20)",
  "curve Main = bezier(",
  "  start: A, end: D, startAngle: 0, startLength: 5, endAngle: 20, endLength: 5,",
  `  intermediates: [${knots}],`,
  ")",
  "",
].join("\n");

const compile = (source: string) => {
  const preparsed = parseDslSnapshot({ normalizedSource: source, sourceRevision: 10 });
  const ids = new Map(preparsed.statements.map((_, index) => [index, `proof-knot:${index}`]));
  const compiled = compileDslDocument(source, { preparsed, assignedStatementIds: ids, sourceRevision: 10 });
  expect(compiled.diagnostics).toEqual([]);
  return { compiled, ids };
};
const replacement = (source: string) =>
  source.replace("offset(from: A, dx: 6, dy: 7)", "coordinate(x: A#x + 6, y: A#y + 7)");

describe("#2642 counterfactual point rewrite knot identity", () => {
  it.each(["untouched", "changed field", "changed reference", "reordered", "duplicate", "unproved range", "wrong statement identity"] as const)(
    "proves exact unchanged source and canonical owner: %s", scenario => {
      const source = textFor(`${first}, ${second}`);
      const { compiled, ids } = compile(source);
      const clean = replacement(source);
      const candidate = scenario === "changed field" ? clean.replace("angle: 32", "angle: 83")
        : scenario === "changed reference" ? clean.replace("point: B", "point: A")
        : scenario === "reordered" ? clean.replace(`${first}, ${second}`, `${second}, ${first}`)
        : scenario === "duplicate" ? clean.replace(second, first) : clean;
      const parsed = parseDslSnapshot({ normalizedSource: candidate, sourceRevision: 11 });
      const i = parsed.statements.findIndex(statement => statement.name === "Main");
      const assignment = untouchedBezierKnotIdsForCandidate(compiled, candidate, parsed.statements,
        scenario === "wrong statement identity" ? new Map(ids).set(i, "wrong") : ids, (from, to) =>
          scenario === "unproved range" ? null : { from: from + clean.length - source.length, to: to + clean.length - source.length });
      if (scenario !== "untouched") {
        expect(assignment.has(i)).toBe(false);
        return;
      }
      const before = compiled.document?.elements.find(element => element.name === "Main");
      expect(before?.type).toBe("bezierCurve");
      if (before?.type !== "bezierCurve") return;
      expect(assignment.get(i)).toEqual(before.intermediatePoints.map(point => point.id));
    }
  );

  it("does not invent a reciprocal match for unchanged duplicate knots", () => {
    const source = textFor(`${first}, ${first}`);
    const { compiled, ids } = compile(source);
    const candidate = replacement(source);
    const parsed = parseDslSnapshot({ normalizedSource: candidate, sourceRevision: 11 });
    const delta = candidate.length - source.length;
    expect(untouchedBezierKnotIdsForCandidate(compiled, candidate, parsed.statements, ids, (from, to) =>
      ({ from: from + delta, to: to + delta })).size).toBe(0);
  });
});
