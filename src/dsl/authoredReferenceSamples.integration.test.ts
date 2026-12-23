import { describe, expect, it } from "vitest";
import { compileDslDocument, parseDslSnapshot } from "@nuinuicad/nui-language";
import type { LastGoodDslDocument } from "@nuinuicad/nui-language/document";
import corner from "../../examples/corner.nui?raw";
import edge from "../../examples/edge.nui?raw";
import extend from "../../examples/extend.nui?raw";
import pointFrom from "../../examples/point-from.nui?raw";
import pointOnLine from "../../examples/point-on-line.nui?raw";
import reverse from "../../examples/reverse.nui?raw";
import join from "../../examples/join.nui?raw";
import lineFrom from "../../examples/line-from.nui?raw";
import pathFrom from "../../examples/path-from.nui?raw";
import mirrorCopy from "../../examples/mirror-copy.nui?raw";
import { evaluateWithRustOptions } from "../../test/evaluationParitySupport";
import { evaluateElements } from "../geometry/evaluate";
import { evaluationPayloadToResult } from "../geometry/evaluationPayload";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";

const compile = (normalizedSource: string) => {
  const preparsed = parseDslSnapshot({ normalizedSource, sourceRevision: 1 }, true, true);
  const compiled = compileDslDocument(normalizedSource, { preparsed, stagedRootScalarReferenceRoles: true, namespaceTransition:true,
    assignedStatementIds: new Map(preparsed.statements.map((_, index) => [index, `sample:${index}`])) });
  expect(compiled.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
  expect(compiled.document).not.toBeNull();
  return compiled as LastGoodDslDocument;
};

describe("Official nui1 authored reference samples", () => {
  it.each([
    ["corner", corner, { RoundedCorner: { kind: "arcLine", center: { x: 78, y: 12 } } }],
    ["edge", edge, { Horizontal: { end: { x: 60, y: 0 } }, Vertical: { start: { x: 60, y: 0 } } }],
    ["extend", extend, { Base: { end: { x: 80, y: 0 } }, B: { x: 50, y: 0 } }],
    ["point-from", pointFrom, { Copy: { x: 40, y: 20 } }],
    ["point-on-line", pointOnLine, { OnLine: { x: 30, y: 0 } }],
    ["reverse", reverse, { ForwardStart: { x: 0, y: 0 }, ReversedStart: { x: 80, y: 40 } }]
  ] as const)("preserves the documented geometry of %s in TS and Rust", (_, source, expected) => {
    const compiled = compile(source);
    const elements = compiled.document.elements;
    const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined });
    const ts = evaluateElements(elements, options);
    const rust = evaluationPayloadToResult(evaluateWithRustOptions(process.cwd(), elements, options));
    for (const result of [ts, rust]) {
      expect(result.errors).toEqual([]);
      for (const [name, geometry] of Object.entries(expected)) {
        const id = elements.find(element => element.name === name)?.id;
        expect(id).toBeDefined();
        expect(result.computedGeometry.get(id!)).toMatchObject(geometry);
      }
    }
  });

  it.each([
    [join,["Bottom","Side"],"Joined"],
    [lineFrom,["Source"],"Copy"],
    [pathFrom,["Source"],"Copy"]
  ] as const)("retains only the visible construction for non-drawing input values", (source, hidden, output)=>{
    const compiled=compile(source);
    const elements=compiled.document.elements;
    const options=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined});
    const ts=evaluateElements(elements,options);
    const rust=evaluationPayloadToResult(evaluateWithRustOptions(process.cwd(),elements,options));
    for(const result of [ts,rust]){
      expect(result.errors).toEqual([]);
      expect(result.geometryValueErrors??[]).toEqual([]);
      expect([...result.computedGeometry.values()].some(g=>g.name===output)).toBe(true);
      expect([...result.computedGeometry.values()].some(g=>(hidden as readonly string[]).includes(g.name))).toBe(false);
    }
  });

  it("keeps mirror-copy output at zero overlap and still bound to its actual placement Group", () => {
    const compiled = compile(mirrorCopy);
    const {document}=compiled;
    expect(document.printOutputs).toMatchObject([{ name: "PreviewPaper", overlap: 0 }]);
    const group=compiled.sourceLexicalNamespace!.allDeclarations.find(d=>d.kind==="geometrySet"&&d.name==="PatternGeometry")!;
    expect(document.layouts[0]?.placements[0]?.geometrySetTarget).toEqual({statementId:group.statementId,reference:"PatternGeometry"});
    expect(document.elements.some(element=>element.name==="Pattern"||element.name==="HalfPattern")).toBe(false);
  });
});
