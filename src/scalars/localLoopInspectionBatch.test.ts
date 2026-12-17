import { describe, expect, it } from "vitest";
import { fixtureFromSource, optionsFor } from "../../test/evaluationParitySupport";
import { evaluateElements } from "../geometry/evaluate";
import { queryDslLocalModuleRangeConstInstances } from "@nuinuicad/nui-language";
import { createModuleLoopInspectionBatchCapture, createSiblingGeneratedFrameReceipt } from "./localLoopInspectionBatch";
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

const sameParentRequest = (directLast: boolean) => {
  const direct = ["instance A = Sample(tag: 0)"];
  const generated = [
    "for j in range(min: 1, max: 2, step: 1) {",
    "  instance B = Sample(tag: j)", "  instance C = Sample(tag: j + 10)", "}"
  ];
  const fixture = fixtureFromSource([
    "nui 1", "module Sample(tag: number) {", "  for i in range(min: 0, max: 1, step: 1) {",
    "    const selected: number = i + tag * 10 + 12", "    point P = coordinate(x: selected, y: tag)", "  }", "}",
    ...(directLast ? [...generated, ...direct] : [...direct, ...generated])
  ].join("\n"), true);
  const sites = queryDslLocalModuleRangeConstInstances(fixture.compiled!.doc, { line: 3, character: 12 });
  const instances = sites!.map(localLoopInspectionSelectorFor);
  return { fixture, packet: { kind: "module-instances", instances } };
};

it.each([false, true])("#2468 accepts only the exact two-site selector sharing one ancestor (direct last: %s)", directLast => {
  const { packet } = sameParentRequest(directLast);
  const { instances } = packet;
  expect(parseModuleLoopInspectionBatchSelector(packet, true)).toEqual(packet);
  const nestedIndices = instances.flatMap((site, index) => site.ancestor ? [index] : []);
  expect(nestedIndices).toEqual(directLast ? [0, 1] : [1, 2]);
  const foreign = instances.map((site, index) => index === nestedIndices[1]
    ? { ...site, ancestor: { ownerId: "different-outer" } } : site);
  expect(parseModuleLoopInspectionBatchSelector({ ...packet, instances: foreign }, true)).toBeUndefined();
  // Move the direct site between the sibling requests while preserving
  // ascending syntactic sourceOrder; only the group shape should reject this.
  const sorted = [instances[nestedIndices[0]!]!, instances[directLast ? 2 : 0]!, instances[nestedIndices[1]!]!];
  const between = sorted.map((site, index) => ({ ...site, selected: { ...site.selected, sourceOrder: index + 1 } }));
  expect(parseModuleLoopInspectionBatchSelector({ ...packet, instances: between }, true)).toBeUndefined();
});

describe("#2468 grouped outer receipt", () => {
  const make = (count = 2) => createSiblingGeneratedFrameReceipt(["B", "C"], count)!;

  it("consumes B and C once at each matching outer Exit", () => {
    const ledger = make();
    for (const [ordinal, binder] of [[0, 12], [1, 25]] as const) {
      expect(ledger.beginChild("B", ordinal, binder)?.(true)).toBe(true);
      expect(ledger.beginChild("C", ordinal, binder)?.(true)).toBe(true);
      expect(ledger.retireOuter(ordinal, binder)).toBe(true);
    }
    expect(ledger.finish(true)).toBe(true);
    expect(ledger.finish(true)).toBe(false);
    expect(make(0).finish(true)).toBe(true);
  });

  it("withholds the complete request after child, identity, or terminal mismatch", () => {
    const wrongOrder = make();
    expect(wrongOrder.beginChild("C", 0, 12)).toBeUndefined();
    expect(wrongOrder.finish(true)).toBe(false);

    const duplicate = make();
    const finish = duplicate.beginChild("B", 0, 12)!;
    expect(finish(true)).toBe(true);
    expect(finish(true)).toBe(false);
    expect(duplicate.beginChild("C", 0, 12)).toBeUndefined();

    const wrongBinder = make();
    expect(wrongBinder.beginChild("B", 0, 12)?.(true)).toBe(true);
    expect(wrongBinder.beginChild("C", 0, 25)).toBeUndefined();
    expect(wrongBinder.finish(true)).toBe(false);

    const missing = make();
    expect(missing.beginChild("B", 0, 12)?.(true)).toBe(true);
    expect(missing.retireOuter(0, 12)).toBe(false);
    expect(missing.finish(true)).toBe(false);

    const aborted = make();
    expect(aborted.beginChild("B", 0, 12)?.(false)).toBe(false);
    expect(aborted.finish(true)).toBe(false);
  });
});

it("#2468 grouped capture charges a shared prefix in outer-execution order, before retaining rows", () => {
  const selector = parseModuleLoopInspectionBatchSelector(sameParentRequest(false).packet, true)!;
  const [a, b, c] = selector.instances;
  const capture = createModuleLoopInspectionBatchCapture(selector, { rows: 8, nodes: 128, bytes: 65536 })!;
  const witness = { route: "ordered", terminal: "committed" } as const;
  const success = (value: number) => ({kind:"success",value:{kind:"number",value},nodes:1} as const);
  const direct = capture.begin(a!, 2)!;
  direct.retire(0, 0, witness, success(12));
  direct.retire(1, 1, witness, success(13));
  expect(direct.finish("complete")?.status).toBe("complete");

  const group = capture.beginSiblings(b!.ancestor!.ownerId, "ordered", 2)!;
  for (const [outer, binder] of [[0, 1], [1, 2]] as const) {
    for (const [which, tag] of [[b!, binder], [c!, binder + 10]] as const) {
      const child = group.child(which, [{ ordinal: outer, binder }], "ordered", 2)!;
      for (let inner = 0; inner < 2; inner++) child.retire(inner, inner, witness, success(12 + 10 * tag + inner));
      child.finish("complete");
    }
    group.parent.retire(outer, binder, witness);
  }
  group.parent.finish("complete");
  const result = capture.finish();
  expect(result).toMatchObject({ status: "truncated", failed: false, unreached: false });
  expect(result?.results.map(entry => entry.rows.map(row => [row.ordinal, row.value.value])))
    .toEqual([[[0, 12], [1, 13]], [[0, 22], [1, 23], [2, 32], [3, 33]], [[0, 122], [1, 123]]]);
  expect(result?.results.flatMap(entry => entry.rows).reduce((sum, row) => sum + row.nodes, 0)).toBe(result?.nodeCount);
});

it.each([false, true])("#2468 grouped sites observe real ordered TS frames in the same evaluation (direct last: %s)", directLast => {
  const { fixture, packet } = sameParentRequest(directLast);
  const selector = parseModuleLoopInspectionBatchSelector(packet, true)!;
  const options = optionsFor(fixture);
  const ordinary = evaluateElements(fixture.elements, options);
  const {moduleLoopInspectionBatchResult: result, ...rest} = evaluateElements(fixture.elements, {
    ...options, moduleLoopInspectionBatchSelector: selector
  });
  expect(rest).toEqual(ordinary);
  expect(result).toMatchObject({status:"complete", failed:false, unreached:false});
  expect(result?.results.map(entry => entry.rows.map(row => row.value.value))).toEqual(directLast
    ? [[22,23,32,33], [122,123,132,133], [12,13]] : [[12,13], [22,23,32,33], [122,123,132,133]]);
  for (const resultEntry of result!.results.filter(entry => entry.selector.ancestor)) {
    expect(resultEntry.rows.map(row => row.path?.map(step => step.ordinal))).toEqual([[0,0],[0,1],[1,0],[1,1]]);
  }
});
