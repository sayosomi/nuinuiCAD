import { describe, expect, it } from "vitest";
import { createLocalLoopInspectionCapture, type LocalLoopInspectionSelector } from "./localLoopInspectionCapture";

const selector: LocalLoopInspectionSelector = {
  scopeId: "for:loop", ownerElementId: "loop", ownerStatementId: "loop", iterationBindingId: "binding:iteration:loop",
  requiresExecutionOrdering: false, selected: {
    kind: "const-expression", bindingId: "binding:v", statementId: "v", sourceOrder: 2, valueType: "number",
    rootSpan: { start: 30, end: 36 }, targetSpan: { start: 34, end: 36 }, targetPath: [{ role: "right" }]
  }
};
const retired = { route: "generic", terminal: "retired" } as const;
const success = (value: number, nodes = 1) => ({ kind: "success", value: { kind: "number", value }, nodes } as const);

describe("#2468 request-local root loop collection", () => {
  it("uses committed frame order, preserving duplicate values and ordinal gaps", () => {
    const active = createLocalLoopInspectionCapture(
      { ...selector, requiresExecutionOrdering: true }, { route: "ordered", iterationCount: 5 }
    )!;
    const committed = { route: "ordered", terminal: "committed" } as const;
    active.retire(0, 5, committed, success(12));
    active.retire(1, 6, committed, { kind: "failed" });
    active.retire(2, 7, committed, { kind: "unreached" });
    active.retire(3, 8, committed, success(12));
    active.retire(4, 9, committed, success(17));
    expect(active.finish("complete")).toMatchObject({
      status: "complete", failed: true, unreached: true,
      rows: [{ ordinal: 0, binder: 5, value: { value: 12 } }, { ordinal: 3, binder: 8, value: { value: 12 } },
        { ordinal: 4, binder: 9, value: { value: 17 } }]
    });
  });

  it.each([1_000, 1_001])("sets truncation only when an actual later value is missed (%d)", count => {
    const active = createLocalLoopInspectionCapture(selector, { route: "generic", iterationCount: count })!;
    for (let ordinal = 0; ordinal < count; ordinal++) active.retire(ordinal, ordinal, retired, success(12));
    const result = active.finish("complete");
    expect(result?.rows).toHaveLength(1_000);
    expect(result?.rows.at(-1)?.ordinal).toBe(999);
    expect(result?.status).toBe(count === 1_000 ? "complete" : "truncated");
  });

  it("does not call a failed extra occurrence truncation, and distinguishes a zero-row budget miss", () => {
    const full = createLocalLoopInspectionCapture(selector, { route: "generic", iterationCount: 1_001 })!;
    for (let ordinal = 0; ordinal < 1_000; ordinal++) full.retire(ordinal, ordinal, retired, success(12));
    full.retire(1_000, 1_000, retired, { kind: "failed" });
    expect(full.finish("complete")).toMatchObject({ status: "complete", failed: true });

    const empty = createLocalLoopInspectionCapture(selector, { route: "generic", iterationCount: 1 })!;
    empty.retire(0, 5, retired, { kind: "budget" });
    expect(empty.finish("complete")).toMatchObject({ status: "truncated", rows: [], failed: false });
  });

  it("shares the available node and byte budget across results and preserves the first omitted boundary", () => {
    const active = createLocalLoopInspectionCapture(selector, { route: "generic", iterationCount: 3 })!;
    active.retire(0, 1, retired, success(1, 19_996));
    expect(active.budgetForNext()?.nodes).toBe(2);
    active.retire(1, 2, retired, success(2, 3));
    expect(active.budgetForNext()).toBeUndefined();
    active.retire(2, 3, retired, success(3));
    expect(active.finish("complete")).toMatchObject({ status: "truncated", rows: [{ ordinal: 0 }] });
    if (selector.selected.kind === "binder") throw new Error("test requires a const target");
    const strings = createLocalLoopInspectionCapture({ ...selector, selected: { ...selector.selected, valueType: "string" } },
      { route: "generic", iterationCount: 2 })!;
    strings.retire(0, 1, retired, { kind: "success", nodes: 1, value: { kind: "string", value: "ø".repeat(500_000) } });
    strings.retire(1, 2, retired, { kind: "success", nodes: 1, value: { kind: "string", value: "ø".repeat(30_000) } });
    expect(strings.finish("complete")).toMatchObject({ status: "truncated", rows: [{ ordinal: 0 }] });
  });

  it("withholds abort, missing terminal coverage, wrong route or duplicate/out-of-order occurrence", () => {
    const newCapture = () => createLocalLoopInspectionCapture(selector, { route: "generic", iterationCount: 2 })!;
    const aborted = newCapture();
    aborted.retire(0, 5, retired, success(12));
    expect(aborted.finish("aborted")).toBeUndefined();
    const incomplete = newCapture();
    incomplete.retire(0, 5, retired, success(12));
    expect(incomplete.finish("complete")).toBeUndefined();
    const mistypedRoute = newCapture();
    mistypedRoute.retire(0, 5, { route: "ordered", terminal: "committed" }, success(12));
    mistypedRoute.retire(1, 6, retired, success(13));
    expect(mistypedRoute.finish("complete")).toBeUndefined();
    const duplicate = newCapture();
    duplicate.retire(0, 5, retired, success(12));
    duplicate.retire(0, 5, retired, success(12));
    expect(duplicate.finish("complete")).toBeUndefined();
  });
});

it("charges completed failed or unreached probes against the aggregate node budget", () => {
  const capture = createLocalLoopInspectionCapture({
    ownerElementId: "owner", ownerStatementId: "owner", scopeId: "for:owner", iterationBindingId: "i",
    requiresExecutionOrdering: false,
    selected: {
      kind: "const-expression", bindingId: "v", statementId: "declaration", sourceOrder: 2, valueType: "number",
      rootSpan: { start: 0, end: 6 }, targetSpan: { start: 4, end: 6 }, targetPath: [{ role: "right" }]
    }
  }, { route: "generic", iterationCount: 3 })!;
  const witness = { route: "generic", terminal: "retired" } as const;
  capture.retire(0, 5, witness, { kind: "failed", nodes: 12000 });
  expect(capture.budgetForNext()?.nodes).toBe(7999);
  capture.retire(1, 6, witness, { kind: "unreached", nodes: 8000 });
  expect(capture.budgetForNext()).toBeUndefined();
  capture.retire(2, 7, witness, { kind: "budget" });
  expect(capture.finish("complete")).toMatchObject({ failed: true, unreached: true, status: "truncated", rows: [] });
});

it("debits every retained ancestry identity before materializing the row", () => {
  const lineage = Array.from({ length: 23 }, (_, index) => `loop-${index}`);
  const selected: LocalLoopInspectionSelector = {
    ...selector, selected: { kind: "binder" }, ancestor: { ownerId: lineage.at(-1)!, lineage }
  };
  const capture = createLocalLoopInspectionCapture(selected, { route: "generic", iterationCount: 1000 })!;
  const ancestry = lineage.map(() => ({ ordinal: 0, binder: 0 }));
  for (let ordinal = 0; ordinal < 1000; ordinal++) {
    capture.retire(ordinal, ordinal, retired, success(ordinal, 6), undefined, { prefix: ancestry, innerOrdinal: ordinal });
  }
  const result = capture.finish("complete")!;
  expect(result.status).toBe("truncated");
  expect(result.rows).toHaveLength(645);
  expect(result.nodeCount).toBe(19_995);
  expect(result.rows.every(row => row.nodes === 31)).toBe(true);
});

it("parses only the bounded ordered Module selector shape and echoes the exact instance", async () => {
  const { parseLocalLoopInspectionSelector, sameLocalLoopInspectionSelector } = await import("./localLoopInspectionPayload");
  const moduleSelector = {
    ...selector,
    moduleInstanceId: "actual-instance",
    ownerStatementId: "canonical-mutation-owner",
    ownerElementId: "materialized-loop-element",
    scopeId: "actual-module-loop-scope",
    iterationBindingId: "actual-module-binder",
    requiresExecutionOrdering: true,
    selected: { ...selector.selected, bindingId: "materialized-binding", statementId: "materialized-declaration" }
  } as const;
  const parsed = parseLocalLoopInspectionSelector(moduleSelector);
  expect(parsed).toEqual(moduleSelector);
  expect(sameLocalLoopInspectionSelector(parsed, { ...parsed!, moduleInstanceId: "different-instance" })).toBe(false);
  expect(createLocalLoopInspectionCapture(parsed!, { route: "generic", iterationCount: 1 })).toBeUndefined();
  expect(parseLocalLoopInspectionSelector({ ...moduleSelector, requiresExecutionOrdering: false })).toBeUndefined();
  expect(parseLocalLoopInspectionSelector({ ...moduleSelector, moduleInstanceId: moduleSelector.ownerElementId })).toBeUndefined();
  const generated = { ...moduleSelector, ancestor: { ownerId: "root-range" } };
  expect(parseLocalLoopInspectionSelector(generated)).toEqual(generated);
  expect(parseLocalLoopInspectionSelector({ ...moduleSelector,
    ancestor: { ownerId: "nested-range", lineage: ["root-range", "nested-range"] } })).toBeUndefined();
  expect(parseLocalLoopInspectionSelector({ ...moduleSelector,
    ancestor: { ownerId: moduleSelector.moduleInstanceId } })).toBeUndefined();
  expect(sameLocalLoopInspectionSelector(parsed, generated)).toBe(false);
  expect(parseLocalLoopInspectionSelector({ ...moduleSelector, selected: { kind: "binder" } })).toBeUndefined();
  expect(parseLocalLoopInspectionSelector({ ...moduleSelector, moduleInstanceId: undefined })).toBeUndefined();
  expect(parseLocalLoopInspectionSelector(selector)).toEqual(selector);
});

it("applies the remaining request allowance without mistaking an empty invocation for truncation", () => {
  const limits = {rows: 0, nodes: 0, bytes: 4096};
  const empty = createLocalLoopInspectionCapture(selector, {route: "generic", iterationCount: 0}, limits)!;
  expect(empty.finish("complete")).toMatchObject({status: "complete", nodeCount: 0, rows: []});
  const skipped = createLocalLoopInspectionCapture(selector, {route: "generic", iterationCount: 1}, limits)!;
  expect(skipped.budgetForNext()).toBeUndefined();
  skipped.retire(0, 7, retired, {kind:"success", value:{kind:"number", value:7}, nodes:1});
  expect(skipped.finish("complete")).toMatchObject({status:"truncated", nodeCount:0, rows: []});
  const single = createLocalLoopInspectionCapture(selector, {route: "generic", iterationCount: 2},
    {rows: 1, nodes: 2, bytes: 4096})!;
  single.retire(0, 7, retired, {kind:"success", value:{kind:"number", value:7}, nodes:1});
  expect(single.budgetForNext()).toBeUndefined();
  single.retire(1, 8, retired, {kind:"success", value:{kind:"number", value:8}, nodes:1});
  expect(single.finish("complete")).toMatchObject({status:"truncated", nodeCount:2, rows:[{ordinal:0}]});
});

describe("#1947 invocation seed terminal",()=>{
  const seed:LocalLoopInspectionSelector={
    ...selector,requiresExecutionOrdering:true,
    carryPhase:{kind:"seed",carryBindingId:"binding:seed",nextBindingId:"binding:next",nextSourceOrder:4},
    selected:{kind:"const-expression",bindingId:"binding:seed",statementId:"loop",sourceOrder:1,valueType:"number",
      rootSpan:{start:30,end:36},targetSpan:{start:30,end:36},targetPath:[]}
  };
  const value={status:"ok",type:{kind:"number"},value:{kind:"number",value:13}} as const;
  const create=()=>createLocalLoopInspectionCapture(seed,{route:"ordered",iterationCount:3})!;
  it("requires exact once publication and actual invocation completion; never creates occurrence rows",()=>{
    const active=create();active.observeSeedInvocation(value);
    expect(active.finish("complete")).toMatchObject({status:"complete",rows:[],nodeCount:1,
      seedInvocation:{terminal:"completed",iterationCount:3,value:{kind:"number",value:13}}});
    expect(active.finish("complete")).toBeUndefined();
    expect(create().finish("complete")).toBeUndefined();
    const duplicate=create();duplicate.observeSeedInvocation(value);duplicate.observeSeedInvocation(value);
    expect(duplicate.finish("complete")).toBeUndefined();
    const aborted=create();aborted.observeSeedInvocation(value);
    expect(aborted.finish("aborted")).toBeUndefined();
    expect(aborted.finish("complete")).toBeUndefined();
    const fake=create();fake.observeSeedInvocation(value);fake.retire(0,4,{route:"ordered",terminal:"committed"},success(13));
    expect(fake.finish("complete")).toBeUndefined();
  });
  it("requires an actual collection for empty and retains inspection budget",()=>{
    expect(createLocalLoopInspectionCapture(seed,{route:"ordered",iterationCount:0})).toBeUndefined();
    const empty=createLocalLoopInspectionCapture({...seed,collection:{valueId:"Items",valueType:"number"}},{route:"ordered",iterationCount:0})!;
    empty.observeSeedInvocation(value);
    expect(empty.finish("complete")?.seedInvocation?.iterationCount).toBe(0);
    const budget=createLocalLoopInspectionCapture(seed,{route:"ordered",iterationCount:3},{rows:0,nodes:0,bytes:1000})!;
    budget.observeSeedInvocation(value);
    expect(budget.finish("complete")).toBeUndefined();
  });
});
