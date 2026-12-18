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

export type ModuleLoopTerminalCount = { attempted: number; retained: number };
export type SiblingIterationCounts = readonly [
  firstAttempted: number, firstRetained: number, secondAttempted: number, secondRetained: number
];
const outerLimit = 1_000; // The existing ordinary numeric-range safety limit.
const siblingProofBytes = outerLimit * bytes([outerLimit, outerLimit, outerLimit, outerLimit]) + outerLimit - 1;

export type SiblingGroupCompletion = {
  outerId: string;
  outerCount: number;
  /** First actual child invocation at which the shared success prefix stopped. */
  firstTruncated: { outerOrdinal: number; site: 0 | 1 } | null;
  /** Actual normal terminal counts in direct, first sibling, second sibling order. */
  terminals: readonly [ModuleLoopTerminalCount, ModuleLoopTerminalCount, ModuleLoopTerminalCount];
  perOuter: readonly SiblingIterationCounts[];
};

export type ModuleLoopInspectionBatchResult = {
  selector: ModuleLoopInspectionBatchSelector;
  status: "complete" | "truncated";
  unreached: boolean;
  failed: boolean;
  nodeCount: number;
  results: readonly LocalLoopInspectionResult[];
  siblingGroup?: SiblingGroupCompletion;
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
  const generated = proven.instances.filter(instance => instance.ancestor);
  const groupedOuter = generated.length === 2 ? generated[0]?.ancestor?.ownerId : undefined;
  const envelope = bytes({selector: proven, status:"truncated", unreached:false, failed:false, nodeCount:maxNodes, results:[],
    ...(groupedOuter ? { siblingGroup: { outerId: groupedOuter, outerCount: Number.MAX_SAFE_INTEGER,
      firstTruncated: { outerOrdinal: Number.MAX_SAFE_INTEGER, site: 1 },
      terminals: Array.from({length:3}, () => ({attempted:Number.MAX_SAFE_INTEGER, retained:maxRows})),
      perOuter: [] } } : {})
  });
  let remainingBytes = limits.bytes - envelope - shells.reduce((sum, size) => sum + size, 0) - (shells.length - 1)
    - (groupedOuter ? siblingProofBytes : 0);
  if (remainingBytes < 0) return undefined;
  let remainingRows = limits.rows;
  let remainingNodes = limits.nodes;
  const results: LocalLoopInspectionResult[] = [];
  let active = false;
  let valid = true;
  let finished = false;
  let truncated = false;
  let siblingGroup: Omit<SiblingGroupCompletion, "terminals"> | undefined;
  let siblingsTerminal: readonly [ModuleLoopTerminalCount, ModuleLoopTerminalCount] | undefined;
  let directTerminal: ModuleLoopTerminalCount | undefined;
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
    beginSiblings(outer: string, route: "ordered" | "generic", outerCount: number) {
      const index = results.length;
      const a = proven.instances[index];
      const b = proven.instances[index + 1];
      if (!valid || finished || active || route !== "ordered" ||
          outerCount > outerLimit || !a || !b || a.ancestor?.ownerId !== outer || b.ancestor?.ownerId !== outer) return invalidate();
      const proof = createSiblingGeneratedFrameReceipt([a.ownerElementId, b.ownerElementId], outerCount);
      if (!proof) return invalidate();
      active = true;
      let firstTruncated: SiblingGroupCompletion["firstTruncated"] = null;
      const perOuter: SiblingIterationCounts[] = [];
      let counts: [number, number, number, number] = [0, 0, 0, 0];
      const members = [a, b].map(selector => ({
        selector, rows: [] as LocalLoopInspectionResult["rows"][number][], status: "complete" as LocalLoopInspectionResult["status"],
        failed: false, unreached: false, nodeCount: 0, observed: 0
      }));
      return {
        parent: {
          budgetForNext: () => undefined,
          retire(ordinal: number, binder: number, witness: Parameters<NonNullable<ReturnType<typeof createLocalLoopInspectionCapture>>["retire"]>[2]) {
            if (!valid || witness.route !== "ordered" || witness.terminal !== "committed" || !proof.retireOuter(ordinal, binder)) return invalidate();
            perOuter.push(counts);
            counts = [0, 0, 0, 0];
            return undefined;
          },
          finish(completion: "complete" | "aborted") {
            if (!valid || !active || !proof.finish(completion === "complete")) return invalidate();
            active = false;
            siblingGroup = { outerId: outer, outerCount, firstTruncated, perOuter };
            siblingsTerminal = [
              { attempted: members[0]!.observed, retained: members[0]!.rows.length },
              { attempted: members[1]!.observed, retained: members[1]!.rows.length }
            ];
            for (const { selector, rows, status, failed, unreached, nodeCount } of members) {
              results.push({ selector, rows, status, failed, unreached, nodeCount });
            }
            return undefined;
          }
        },
        child(instance: LocalLoopInspectionSelector, path: NonNullable<LocalLoopInspectionResult["rows"][number]["path"]>,
          childRoute: "ordered" | "generic", count: number) {
          const memberIndex = members.findIndex(member => sameLocalLoopInspectionSelector(member.selector, instance));
          const member = members[memberIndex];
          const step = path[0];
          if (!valid || !active || path.length !== 1 || !step || childRoute !== "ordered" || !member ||
              !natural(member.observed + count)) return invalidate();
          const completeChild = proof.beginChild(member.selector.ownerElementId, step.ordinal, step.binder);
          if (!completeChild) return invalidate();
          const separator = member.rows.length && remainingBytes > 0 ? 1 : 0;
          const body = createLocalLoopInspectionCapture(member.selector, {
            route: childRoute, iterationCount: count, ordinalOffset: member.observed
          }, {
            rows: truncated ? 0 : remainingRows, nodes: remainingNodes,
            bytes: shells[index + memberIndex]! + remainingBytes - separator
          });
          if (!body) return invalidate();
          return {
            budgetForNext: body.budgetForNext,
            retire(ordinal: number, binder: number, witness: Parameters<typeof body.retire>[2], outcome: Parameters<typeof body.retire>[3]) {
              body.retire(ordinal, binder, witness, outcome, undefined, { prefix: path, innerOrdinal: ordinal });
            },
            finish(completion: "complete" | "aborted") {
              const result = body.finish(completion);
              if (!valid || !result || !completeChild(true)) return invalidate();
              const spent = body.spent();
              if (count < 1 || count > outerLimit) return invalidate();
              if (memberIndex === 0) {
                counts[0] = count;
                counts[1] = spent.rows;
              } else {
                counts[2] = count;
                counts[3] = spent.rows;
              }
              const byteDebit = spent.rowBytes + (spent.rows ? separator : 0);
              if (spent.rows > remainingRows || spent.nodes > remainingNodes || byteDebit > remainingBytes) return invalidate();
              remainingRows -= spent.rows;
              remainingNodes -= spent.nodes;
              remainingBytes -= byteDebit;
              truncated ||= result.status === "truncated";
              if (result.status === "truncated") {
                member.status = "truncated";
                firstTruncated ??= { outerOrdinal: step.ordinal, site: memberIndex === 0 ? 0 : 1 };
              }
              member.failed ||= result.failed;
              member.unreached ||= result.unreached;
              member.nodeCount += result.nodeCount;
              member.observed += count;
              member.rows.push(...result.rows);
              return undefined;
            }
          };
        }
      };
    },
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
          const result = append(next,capture.finish(completion),capture.spent());
          if (result && groupedOuter) directTerminal = { attempted: iterationCount, retained: result.rows.length };
          return result;
        }
      };
    },
    finish(): ModuleLoopInspectionBatchResult | undefined {
      if (!valid || finished || active || results.length !== proven.instances.length ||
          groupedOuter && (!siblingGroup || !siblingsTerminal || !directTerminal)) return invalidate();
      finished = true;
      const provenSiblings = siblingGroup && siblingsTerminal && directTerminal
        ? { ...siblingGroup, terminals: [directTerminal, ...siblingsTerminal] as const } : undefined;
      return {selector:proven, status:truncated ? "truncated" : "complete",
        unreached:results.some(result=>result.unreached), failed:results.some(result=>result.failed),
        nodeCount:limits.nodes-remainingNodes, results, ...(provenSiblings ? { siblingGroup: provenSiblings } : {})};
    }
  };
};

/** Request-local receipt for two proven call sites in one actual ordered root
 * range. Site completion comes from the selected child's ordinal/Exit proof.
 * Until both children complete, the outer Exit must not publish any result. */
export const createSiblingGeneratedFrameReceipt = (
  sites: readonly [string, string],
  outerCount: number
) => {
  if (!natural(outerCount) || !sites[0] || !sites[1] || sites[0] === sites[1]) return undefined;
  let nextOuter = 0;
  let nextSite = 0;
  let active = false;
  let valid = true;
  let finished = false;
  let outerBinder: number | undefined;
  const reject = () => { valid = false; return false; };
  return {
    beginChild(site: string, ordinal: number, binder: number) {
      if (!valid || finished || active || ordinal !== nextOuter || ordinal >= outerCount ||
          sites[nextSite] !== site || !Number.isFinite(binder) ||
          (outerBinder !== undefined && outerBinder !== binder)) {
        reject();
        return undefined;
      }
      active = true;
      outerBinder = binder;
      let returned = false;
      return (completed: boolean) => {
        if (!valid || finished || returned || !active || !completed) return reject();
        returned = true;
        active = false;
        nextSite++;
        return true;
      };
    },
    retireOuter(ordinal: number, binder: number) {
      if (!valid || finished || active || ordinal !== nextOuter || nextSite !== sites.length ||
          ordinal >= outerCount || binder !== outerBinder) return reject();
      nextOuter++;
      nextSite = 0;
      outerBinder = undefined;
      return true;
    },
    finish(completed: boolean) {
      if (!valid || finished || active || !completed || nextOuter !== outerCount || nextSite !== 0) return reject();
      finished = true;
      return true;
    }
  };
};
