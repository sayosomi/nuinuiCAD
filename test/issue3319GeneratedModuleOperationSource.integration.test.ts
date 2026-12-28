import { afterAll, beforeAll, expect, inject, it } from "vitest";
import { compileFreshCanonicalText, isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { buildEvaluationOptions } from "../src/geometry/productionEvaluationContext";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { prepareRustEvaluation } from "../src/geometry/rustEvaluationRunner";
import { buildRecordImport } from "./issue1439Support";
import { createRustStdioParityClient } from "./evaluationParitySupport";

let rust: ReturnType<typeof createRustStdioParityClient>;
beforeAll(() => {
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string") throw Error("Expected exact native evaluator");
  rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
});
afterAll(() => rust?.dispose());

const operations = ["ordinary", "extract", "transformCopy", "alias"] as const;
type Operation = typeof operations[number];
const cases = [false, true].flatMap(saved => [false, true].flatMap(generated =>
  [false, true].flatMap(inner => operations.map(operation => ({
    saved, generated, inner, operation,
    caption: `${saved ? "saved" : "local"} ${generated ? "generated" : "static"} ${inner ? "inner" : "direct"} ${operation}`
  })))
));

const sourceFor = (operation: Operation): readonly string[] => {
  switch (operation) {
    case "ordinary": return ["line P=from(source:Rail)", "line Q=from(source:Rail)"];
    case "extract": return ["extract Cut(source:Rail,parts:[P:start..end,Q:start..end])"];
    case "transformCopy": return [
      "transformCopy Copies(startPoint:(X,3),endPoint:(X+10,3),parts:[P:Rail,Q:Rail])"
    ];
    case "alias": return ["const Copy:path=Rail", "path P=from(source:Copy)", "path Q=from(source:Copy)"];
  }
};

const evaluate = async (body: string[], saved: boolean, caller: string[], authoring = false) => {
  const module = ["export module T(X:number){", ...body, "}"];
  const source = ["nui 1", ...(saved ? ['import "./lib.nui" as lib'] : module), ...caller].join("\n");
  const compiled = saved
    ? (await buildRecordImport(source, { "lib.nui": ["nui 1", ...module].join("\n") }, undefined, true)).compiled
    : compileFreshCanonicalText(source, true, true).doc;
  expect(compiled.diagnostics).toEqual([]);
  if (!isLastGoodDslDocument(compiled)) throw Error("Missing canonical document");
  const elements = compiled.document.elements;
  const options = buildEvaluationOptions({ compiledDocument: compiled, ...(authoring ? { purpose: "canvas-authoring" as const } : {}) });
  expect(prepareRustEvaluation(elements, options).rustEligible).toBe(true);
  return [evaluateElementsReferencePayload(elements, options), await rust.evaluate(elements, options)] as const;
};
const endpoints = (payload: Awaited<ReturnType<typeof evaluate>>[number]) => {
  const byGenerated = new Map(payload.forGroupGeneratedRows?.map(row => [row.generatedElementId, row.occurrencePath.map(step => step.iterationIndex)]));
  return payload.computedGeometry.map(geometry => {
    if (!("start" in geometry) || !("end" in geometry)) throw Error("Expected line-like geometry");
    return {
      id: geometry.elementId, name: geometry.name.split(" ").at(-1),
      kind: geometry.kind, start: [geometry.start.x, geometry.start.y],
      end: [geometry.end.x, geometry.end.y], path: byGenerated.get(geometry.elementId) ?? []
    };
  }).sort((a, b) => a.id.localeCompare(b.id));
};
const byValue = (rows: unknown[]) => rows.map(row => JSON.stringify(row)).sort();

it.each(cases)("$caption resolves the exact concrete source and operation output", async ({ saved, generated, inner, operation }) => {
  const body = ["line Rail=segment(start:(X,3),end:(X+3,3))",
    ...(inner ? ["for j in range(min:1,max:2,step:1){"] : []),
    ...sourceFor(operation), ...(inner ? ["}"] : [])];
  const instance = `instance Gen=${saved ? "lib::" : ""}T(X:${generated ? "i*100" : "0"})`;
  const caller = generated ? ["for i in range(min:1,max:2,step:1){", instance, "}"] : [instance];
  const outputs = await evaluate(body, saved, caller);
  const expected = (generated ? [100, 200] : [0]).flatMap((x, index) => {
    const outer = generated ? [index] : [];
    return [
      { name: "Rail", start: [x, 3], end: [x + 3, 3], path: outer },
      ...(inner ? [0, 1] : [-1]).flatMap(j => ["P", "Q"].map(name => ({
        name,
        start: [x + (operation === "transformCopy" ? 10 : 0), 3],
        end: [x + (operation === "transformCopy" ? 13 : 3), 3],
        path: j === -1 ? outer : [...outer, j]
      })))
    ];
  });
  for (const output of outputs) {
    expect(output.errors).toEqual([]);
    const rows = endpoints(output);
    expect(new Set(rows.map(row => row.id)).size).toBe(rows.length);
    expect(byValue(rows.map(({ name, start, end, path }) => ({ name, start, end, path })))).toEqual(byValue(expected));
  }
  expect(endpoints(outputs[1])).toEqual(endpoints(outputs[0]));
});


const isolationCases = [false, true].flatMap(saved => (["extract", "transformCopy"] as const).flatMap(operation =>
  (["invalid", "inactive"] as const).map(mode => ({ saved, operation, mode }))
));
it.each(isolationCases)("$operation ($saved) keeps the $mode sibling from reading another concrete instance", async ({ saved, operation, mode }) => {
  const invalid = mode === "invalid";
  const body = [
    invalid ? "line Rail=segment(start:(X,3),end:(X+3*(200-X)/100,3))"
      : "line Rail=segment(start:(X,3),end:(X+3,3))",
    ...(!invalid ? ["if(X==100){"] : []),
    ...sourceFor(operation), ...(!invalid ? ["}"] : [])
  ];
  const outputs = await evaluate(body, saved, [
    "for i in range(min:1,max:2,step:1){",
    `instance Gen=${saved ? "lib::" : ""}T(X:i*100)`, "}"
  ], true);
  const moved = operation === "transformCopy" ? 10 : 0;
  const expected = [
    { name: "Rail", start: [100, 3], end: [103, 3], path: [0] },
    { name: "Rail", start: [200, 3], end: [invalid ? 200 : 203, 3], path: [1] },
    ...["P", "Q"].map(name => ({ name, start: [100 + moved, 3], end: [103 + moved, 3], path: [0] }))
  ];
  for (const output of outputs) {
    expect(output.errors).toHaveLength(invalid ? 2 : 0);
    expect(byValue(endpoints(output).map(({ name, start, end, path }) => ({ name, start, end, path })))).toEqual(byValue(expected));
  }
  expect(endpoints(outputs[1])).toEqual(endpoints(outputs[0]));
});

it.each([false, true])("inner and outer distinct sources retain their actual transformed stage (saved=%s)", async saved => {
  const body = [
    "for j in range(min:1,max:2,step:1){",
    "line Rail=segment(start:(X+j*10,3),end:(X+j*10+3,3))",
    "move Rail(from:(0,0),to:(0,5))",
    "extract Cut(source:Rail,parts:[P:start..end,Q:start..end])",
    "transformCopy Copies(startPoint:(X,3),endPoint:(X+10,3),parts:[R:Rail,S:Rail])",
    "}"
  ];
  const outputs = await evaluate(body, saved, [
    "for i in range(min:1,max:2,step:1){",
    `instance Gen=${saved ? "lib::" : ""}T(X:i*100)`, "}"
  ]);
  const expected = [100, 200].flatMap((x, i) => [10, 20].flatMap((dx, j) =>
    ["Rail", "P", "Q", "R", "S"].map(name => {
      const move = name === "R" || name === "S" ? 10 : 0;
      return { name, start: [x + dx + move, 8], end: [x + dx + move + 3, 8], path: [i, j] };
    })
  ));
  for (const output of outputs) {
    expect(output.errors).toEqual([]);
    expect(endpoints(output)).toHaveLength(20);
    expect(byValue(endpoints(output).map(({ name, start, end, path }) => ({ name, start, end, path })))).toEqual(byValue(expected));
  }
  expect(endpoints(outputs[1])).toEqual(endpoints(outputs[0]));
});
