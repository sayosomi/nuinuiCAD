import { expect, it } from "vitest";
import { compileDslDocument, parseDslSnapshot } from "@nuinuicad/nui-language";
import { isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";
import { prepareRustEvaluation } from "../geometry/rustEvaluationRunner";

it.each(["root", "module"] as const)("preserves the exact authored index position of repeated generated operands in %s wire slots", scope => {
  const index = scope === "root" ? "1" : "I";
  const body = [
    "for n in range(min:10,max:30,step:10) {",
    "  point P=coordinate(x:n,y:20)",
    "}",
    `line Equal=segment(start:P[${index}],end:P[${index}])`,
    `curve Knots=bezier(start:(0,0),end:(40,40),startAngle:0,startLength:5,endAngle:180,endLength:5,intermediates:[knot(point:P[${index}],angle:0,incoming:1,outgoing:1),knot(point:P[${index}],angle:0,incoming:2,outgoing:2)])`
  ];
  const source = ["nui 1", ...(scope === "module" ? ["module M(I:number) {", ...body, "}",
    "instance A=M(I:0)", "instance B=M(I:2)"] : body)].join("\n");
  const preparsed = parseDslSnapshot({ normalizedSource: source, sourceRevision: 41 });
  const compiled = compileDslDocument(source, {
    preparsed, assignedStatementIds: new Map(preparsed.statements.map((_, i) => [i, `occurrence-site:${i}`]))
  });
  expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
  if (!isLastGoodDslDocument(compiled)) throw Error("Expected current compiled document");
  const prepared = prepareRustEvaluation(compiled.document.elements, buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined }));
  expect(prepared.rustEligible).toBe(true);
  const rows = prepared.input.geometryInputTargets ?? [];
  for (const name of ["Equal", "Knots"]) {
    const statementIndex = compiled.statements.findIndex(s => s.kind === "element" && s.name === name);
    const statement = compiled.statements[statementIndex]!;
    const line = source.slice(statement.documentRange.from, statement.documentRange.to).trim();
    const starts = [...line.matchAll(/P\[/g)].map(m => m.index! + 2);
    expect(starts).toHaveLength(2);
    const entries = compiled.moduleMaterialization!.executionStatements.filter(e => e.sourceStatementIndex === statementIndex);
    expect(entries).toHaveLength(scope === "root" ? 1 : 2);
    for (const entry of entries) {
      const row = rows.find(r => r.elementId === entry.runtimeElementId)!;
      const element = compiled.document.elements.find(e => e.id === entry.runtimeElementId)!;
      const keys = name === "Equal" ? [["startPoint"], ["endPoint"]] : element.type === "bezierCurve"
        ? element.intermediatePoints.map((k, ordinal) => [`intermediates:${ordinal}:point`, `intermediate:${k.id}:point`]) : [];
      expect(keys).toHaveLength(2);
      for (const [ordinal, aliases] of keys.entries()) {
        const expectedSpan = { start: starts[ordinal], end: starts[ordinal]! + index.length };
        const parameters = row.parameters.filter(p => aliases.includes(p.parameterKey));
        expect(parameters.length).toBe(scope === "root" && name === "Knots" ? 2 : 1);
        for (const parameter of parameters) expect(parameter.target).toMatchObject({
          kind: "forGroupOccurrence", index: { span: expectedSpan }
        });
        if (parameters.length === 2) expect(parameters[0]!.target).toEqual(parameters[1]!.target);
        const key = aliases.at(-1)!;
        const proof = compiled.moduleGeometryRuntime?.geometryInputAuthoredOccurrenceSitesByRuntimeElementId
          ?.get(entry.runtimeElementId)?.get(key);
        expect(proof).toMatchObject({ statementIndex, parameterKey: aliases[0], span: {
          start: expectedSpan.start! - 2, end: expectedSpan.end + 1
        }, source: `P[${index}]`, role: "pointReference" });
      }
    }
  }
});
