import {
  createLocalLoopInspectionCapture, createNestedNumericLoopInspection, localLoopInspectionResultShellBytes,
  type LocalLoopInspectionResult, type LocalLoopInspectionSelector
} from "./localLoopInspectionCapture";
import {
  parseModuleLoopInspectionBatchSelector, sameLocalLoopInspectionSelector, type ModuleLoopInspectionBatchSelector
} from "./localLoopInspectionPayload";

const maxRows = 1_000;
const maxNodes = 20_000;
const maxBytes = 1_048_576;
const encoder = new TextEncoder();
const bytes = (value: unknown) => encoder.encode(JSON.stringify(value)).length;
const natural = (value: number) => Number.isSafeInteger(value) && value >= 0;

export type ModuleLoopInspectionBatchResult = {
  selector: ModuleLoopInspectionBatchSelector;
  status: "complete" | "truncated";
  unreached: boolean;
  failed: boolean;
  nodeCount: number;
  results: readonly LocalLoopInspectionResult[];
};

/**
 * The scheduler enters and completes these proven instances in its actual
 * order. This is not a series of evaluations: each child observes work the
 * current evaluation is already doing. A bad or missing terminal invalidates
 * the whole request; a budget miss suppresses all subsequent successes.
 */
export const createModuleLoopInspectionBatchCapture = (
  selector: ModuleLoopInspectionBatchSelector,
  limits = { rows: maxRows, nodes: maxNodes, bytes: maxBytes }
) => {
  const proven = parseModuleLoopInspectionBatchSelector(selector);
  if (!proven || !natural(limits.rows) || limits.rows > maxRows ||
      !natural(limits.nodes) || limits.nodes > maxNodes ||
      !natural(limits.bytes) || limits.bytes > maxBytes) return undefined;
  const shells = proven.instances.map(localLoopInspectionResultShellBytes);
  const envelope = bytes({selector: proven, status:"truncated", unreached:false, failed:false, nodeCount:maxNodes, results:[]});
  let remainingBytes = limits.bytes - envelope - shells.reduce((sum, size) => sum + size, 0) - (shells.length - 1);
  if (remainingBytes < 0) return undefined;
  let remainingRows = limits.rows;
  let remainingNodes = limits.nodes;
  const results: LocalLoopInspectionResult[] = [];
  let active = false;
  let valid = true;
  let finished = false;
  let truncated = false;
  const invalidate = () => { valid = false; return undefined; };
  const enter = (instance: LocalLoopInspectionSelector, nested: boolean) => {
    const next = proven.instances[results.length];
    if (!valid || finished || active || !next || !!next.ancestor !== nested ||
        !sameLocalLoopInspectionSelector(next, instance)) return invalidate();
    active = true;
    return {next, remaining:{rows:truncated ? 0 : remainingRows,nodes:remainingNodes,
      bytes:shells[results.length]!+remainingBytes}};
  };
  const append = (next: LocalLoopInspectionSelector, result: LocalLoopInspectionResult | undefined,
    spent: {rows:number;nodes:number;rowBytes:number}) => {
    if (!valid || !active || proven.instances[results.length] !== next || !result ||
        spent.rows > remainingRows || spent.nodes > remainingNodes || spent.rowBytes > remainingBytes) return invalidate();
    active = false;
    remainingRows -= spent.rows;
    remainingNodes -= spent.nodes;
    remainingBytes -= spent.rowBytes;
    truncated ||= result.status === "truncated";
    results.push(result);
    return result;
  };
  return {
    beginNested(instance: LocalLoopInspectionSelector) {
      const admitted = enter(instance,true);
      if (!admitted) return undefined;
      const nested = createNestedNumericLoopInspection(admitted.next,admitted.remaining);
      return nested ? {nested,retire:(result:LocalLoopInspectionResult | undefined)=>
        append(admitted.next,result,nested.spent())} : invalidate();
    },
    begin(instance: LocalLoopInspectionSelector, iterationCount: number) {
      const admitted = enter(instance,false);
      if (!admitted) return undefined;
      const {next,remaining} = admitted;
      const capture = createLocalLoopInspectionCapture(next,{route:"ordered",iterationCount},remaining);
      if (!capture) return invalidate();
      return {
        budgetForNext: capture.budgetForNext,
        retire: capture.retire,
        finish(completion: "complete" | "aborted") {
          return append(next,capture.finish(completion),capture.spent());
        }
      };
    },
    finish(): ModuleLoopInspectionBatchResult | undefined {
      if (!valid || finished || active || results.length !== proven.instances.length) return invalidate();
      finished = true;
      return {selector:proven, status:truncated ? "truncated" : "complete",
        unreached:results.some(result=>result.unreached), failed:results.some(result=>result.failed),
        nodeCount:limits.nodes-remainingNodes, results};
    }
  };
};
