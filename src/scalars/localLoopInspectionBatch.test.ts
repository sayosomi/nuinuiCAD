import { describe, expect, it } from "vitest";
import { fixtureFromSource, optionsFor } from "../../test/evaluationParitySupport";
import { evaluateElements } from "../geometry/evaluate";
import { queryDslLocalModuleRangeConstInstances } from "../../packages/nui-language/src/dsl/dslEvaluationResultQuery";
import { createModuleLoopInspectionBatchCapture } from "./localLoopInspectionBatch";
import { localLoopInspectionSelectorFor } from "./localLoopInspectionCapture";
import { parseModuleLoopInspectionBatchSelector } from "./localLoopInspectionPayload";

const fixtureAndRequest = () => {
  const source = [
    "nui 1", "module Sample(tag: number) {", "  for i in range(min: 0, max: 1, step: 1) {",
    "    const selected: number = i + tag * 10 + 12", "    point P = coordinate(x: selected, y: tag)",
    "  }", "}", "instance First = Sample(tag: 0)", "instance Second = Sample(tag: 1)"
  ].join("\n");
  const fixture = fixtureFromSource(source, true);
  const proven = fixture.compiled && queryDslLocalModuleRangeConstInstances(fixture.compiled.doc, {line: 3, character: 12});
  if (proven?.length !== 2) throw new Error("expected two compiler-proven owners");
  const [first, second] = proven.map(localLoopInspectionSelectorFor);
  return {fixture, request: {kind: "module-instances", instances: [first!, second!] as const}};
};

const request = () => fixtureAndRequest().request;

describe("#2468 internal Module iteration inspection batch", () => {
  it("accepts distinct compiler-proven ordered references to the same expression", () => {
    const batch = request();
    expect(parseModuleLoopInspectionBatchSelector(batch)).toEqual(batch);
  });
  it("refuses duplicate owners, reordered execution and unexpected fields", () => {
    const batch = request();
    const [first, second] = batch.instances;
    expect(parseModuleLoopInspectionBatchSelector({...batch, instances:[first, first]})).toBeUndefined();
    expect(parseModuleLoopInspectionBatchSelector({...batch, instances:[second, first]})).toBeUndefined();
    expect(parseModuleLoopInspectionBatchSelector({...batch, instances:[first, {...second, display: true}]})).toBeUndefined();
  });
  it("refuses another binding address that does not identify the same authored selection", () => {
    const batch = request();
    const [first, second] = batch.instances;
    expect(parseModuleLoopInspectionBatchSelector({...batch, instances:[first, {...second,
      selected: {...second.selected, kind: "const-expression", targetPath: [{role:"left"}],
        targetSpan:{start: 0, end: 1}}
    }]})).toBeUndefined();
  });
});

describe("#2468 shared ordered instance budget", () => {
  const witness = { route: "ordered", terminal: "committed" } as const;
  const success = (value: number) => ({kind:"success",value:{kind:"number",value},nodes:1} as const);
  it("does not give a later instance a fresh row or node allowance", () => {
    const selector = parseModuleLoopInspectionBatchSelector(request())!;
    const [first, second] = selector.instances;
    const batch = createModuleLoopInspectionBatchCapture(selector, {rows:3,nodes:6,bytes:65536})!;
    const a = batch.begin(first!, 2)!;
    expect(a.budgetForNext()?.nodes).toBe(5);
    a.retire(0,0,witness,success(12)); a.retire(1,1,witness,success(13));
    expect(a.finish("complete")?.status).toBe("complete");
    const b = batch.begin(second!, 2)!;
    expect(b.budgetForNext()?.nodes).toBe(1);
    b.retire(0,0,witness,success(22)); b.retire(1,1,witness,success(23));
    expect(b.finish("complete")?.status).toBe("truncated");
    const result = batch.finish();
    expect(result).toMatchObject({nodeCount:6,status:"truncated"});
    expect(result?.results.flatMap(owner=>owner.rows.map(row=>row.value.value))).toEqual([12,13,22]);
  });
  it("rejects missing, aborted, or out-of-order actual instance terminals", () => {
    const selector = parseModuleLoopInspectionBatchSelector(request())!;
    const [first, second] = selector.instances;
    const reordered = createModuleLoopInspectionBatchCapture(selector)!;
    expect(reordered.begin(second!, 0)).toBeUndefined();
    expect(reordered.finish()).toBeUndefined();
    const missing = createModuleLoopInspectionBatchCapture(selector)!;
    expect(missing.begin(first!, 0)?.finish("complete")).toBeDefined();
    expect(missing.finish()).toBeUndefined();
    const aborted = createModuleLoopInspectionBatchCapture(selector)!;
    expect(aborted.begin(first!, 0)?.finish("aborted")).toBeUndefined();
    expect(aborted.begin(second!, 0)).toBeUndefined();
  });
});

it("reads the two actually committed instance frames in one reference evaluation without changing normal output", () => {
  const {fixture, request} = fixtureAndRequest();
  const selector = parseModuleLoopInspectionBatchSelector(request)!;
  const options = optionsFor(fixture);
  const ordinary = evaluateElements(fixture.elements, options);
  const evaluated = evaluateElements(fixture.elements, {...options, moduleLoopInspectionBatchSelector: selector});
  const {moduleLoopInspectionBatchResult: read, ...unchanged} = evaluated;
  expect(unchanged).toEqual(ordinary);
  expect(read).toMatchObject({status:"complete",failed:false,unreached:false});
  expect(read?.results.map(owner=>[owner.selector,owner.rows.map(row=>[row.ordinal,row.binder,row.terminal,row.value.value])]))
    .toEqual(selector.instances.map((owner,index)=>[owner,
      [[0,0,"committed",12+index*10],[1,1,"committed",13+index*10]]
    ]));
});
