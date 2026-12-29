// Static Task 35 join between Task 30 forGroup owners && compiled elements.
// It never reconstructs source order || stable identities from element order.
import type { CadElement, ElementId } from "../types/geometry";
import type { BindingControlOwner, BindingVersionGraph } from "@nuinuicad/nui-language";

export type ForGroupExecutionOwner = Extract<BindingControlOwner, { kind: "forGroup" }> & {
  elementId: ElementId;
};

type StatementInfo = { statementIndex: number };

export const buildForGroupExecutionOwners = (
  graph: BindingVersionGraph,
  elements: readonly CadElement[],
  statementInfoByElementId: ReadonlyMap<ElementId, StatementInfo> | undefined,
  statementIdByStatementIndex: ReadonlyMap<number, string> | undefined,
  prejoinedOwnerStatementIds: ReadonlySet<string> = new Set()
): readonly ForGroupExecutionOwner[] => {
  const owners = new Map<string, Extract<BindingControlOwner, { kind: "forGroup" }>>();
  for (const version of graph.versions) for (const owner of version.control.ownerChain) {
    if (owner.kind !== "forGroup" || prejoinedOwnerStatementIds.has(owner.ownerStatementId)) continue;
    const previous = owners.get(owner.ownerStatementId);
    if (previous && (previous.scopeId !== owner.scopeId || previous.exitSourceOrder !== owner.exitSourceOrder || previous.iterationBindingId !== owner.iterationBindingId)) {
      throw new Error(`forGroup mutation owner ${owner.ownerStatementId} has inconsistent control metadata`);
    }
    owners.set(owner.ownerStatementId, owner);
  }
  for (const plan of graph.immutableForGroups?.values() ?? []) {
    const executionOwner = plan.executionOwner;
    if (prejoinedOwnerStatementIds.has(plan.ownerStatementId) || !executionOwner) continue;
    const previous=owners.get(plan.ownerStatementId);
    if(previous){
      if(executionOwner.requiredDirectParentOwnerStatementId){
        if(previous.scopeId!==executionOwner.scopeId||previous.exitSourceOrder!==executionOwner.exitSourceOrder||
          previous.iterationBindingId!==executionOwner.iterationBindingId)
          throw new Error(`forGroup mutation owner ${plan.ownerStatementId} has inconsistent plan metadata`);
        owners.set(plan.ownerStatementId,{...previous,requiredDirectParentOwnerStatementId:executionOwner.requiredDirectParentOwnerStatementId});
      }
      continue;
    }
    owners.set(plan.ownerStatementId, {
      kind: "forGroup",
      ownerStatementId: plan.ownerStatementId,
      scopeId: executionOwner.scopeId,
      exitSourceOrder: executionOwner.exitSourceOrder,
      ...(executionOwner.entrySourceOrder !== undefined ? { entrySourceOrder: executionOwner.entrySourceOrder } : {}),
      ...(executionOwner.iterationBindingId ? { iterationBindingId: executionOwner.iterationBindingId } : {}),
      ...(executionOwner.requiredDirectParentOwnerStatementId ? {
        requiredDirectParentOwnerStatementId: executionOwner.requiredDirectParentOwnerStatementId
      } : {})
    });
  }
  if (!owners.size) return [];
  if (!statementInfoByElementId || !statementIdByStatementIndex) {
    throw new Error("forGroup mutation requires compiled forGroup statement identities");
  }
  const result: ForGroupExecutionOwner[] = [];
  for (const element of elements) {
    if (element.type !== "forGroup") continue;
    const statement = statementInfoByElementId.get(element.id);
    const statementId = statement && statementIdByStatementIndex.get(statement.statementIndex);
    const owner = statementId ? owners.get(statementId) : undefined;
    if (!owner) continue;
    owners.delete(statementId!);
    result.push({ ...owner, elementId: element.id });
  }
  if (owners.size) throw new Error(`forGroup mutation owner has no matching forGroup element: ${[...owners.keys()].join(", ")}`);
  return result;
};

export const forGroupMutationOwnerByElementId = (
  owners: readonly ForGroupExecutionOwner[]
): ReadonlyMap<ElementId, ForGroupExecutionOwner> => new Map(owners.map((owner) => [owner.elementId, owner]));

/**
 * Eligibility must not infer an owner from element order. A missing, stale,
 * || inconsistent compiled join keeps the document on the TS reference path.
 */
export const hasCanonicalForGroupExecutionOwners = (
  graph: BindingVersionGraph,
  elements: readonly CadElement[],
  statementInfoByElementId: ReadonlyMap<ElementId, StatementInfo> | undefined,
  statementIdByStatementIndex: ReadonlyMap<number, string> | undefined,
  ownersByElementId: ReadonlyMap<ElementId, ForGroupExecutionOwner> | undefined,
  prejoinedOwnerStatementIds: ReadonlySet<string> = new Set()
): boolean => {
  if (!ownersByElementId) return false;
  try {
    const expected = buildForGroupExecutionOwners(
      graph, elements, statementInfoByElementId, statementIdByStatementIndex, prejoinedOwnerStatementIds
    );
    const moduleGraphOwners = graph.moduleForGroupExecutionOwnersByStatementId ?? new Map();
    if (moduleGraphOwners.size !== prejoinedOwnerStatementIds.size ||
      [...prejoinedOwnerStatementIds].some((ownerStatementId) => !moduleGraphOwners.has(ownerStatementId))) return false;
    const ordinaryActual = [...ownersByElementId.values()].filter((owner) =>
      !prejoinedOwnerStatementIds.has(owner.ownerStatementId)
    );
    if (expected.length !== ordinaryActual.length || !expected.every((owner) => {
      const actual = ownersByElementId.get(owner.elementId);
      return actual?.ownerStatementId === owner.ownerStatementId &&
        actual.scopeId === owner.scopeId && actual.exitSourceOrder === owner.exitSourceOrder &&
        actual.iterationBindingId === owner.iterationBindingId &&
        actual.requiredDirectParentOwnerStatementId === owner.requiredDirectParentOwnerStatementId;
    })) return false;

    const prejoinedByOwnerId = new Map<string, Extract<BindingControlOwner, { kind: "forGroup" }>>();
    const addPrejoinedOwner = (owner: Extract<BindingControlOwner, { kind: "forGroup" }>): boolean => {
      const previous = prejoinedByOwnerId.get(owner.ownerStatementId);
      if (previous && (previous.scopeId !== owner.scopeId || previous.exitSourceOrder !== owner.exitSourceOrder || previous.iterationBindingId !== owner.iterationBindingId)) return false;
      prejoinedByOwnerId.set(owner.ownerStatementId, owner);
      return true;
    };
    for (const version of graph.versions) for (const owner of version.control.ownerChain) {
      if (owner.kind !== "forGroup" || !prejoinedOwnerStatementIds.has(owner.ownerStatementId)) continue;
      if (!addPrejoinedOwner(owner)) return false;
    }
    for (const plan of graph.immutableForGroups?.values() ?? []) {
      const owner = plan.executionOwner;
      if (!owner || !prejoinedOwnerStatementIds.has(plan.ownerStatementId)) continue;
      if (!addPrejoinedOwner({
        kind: "forGroup",
        ownerStatementId: plan.ownerStatementId,
        scopeId: owner.scopeId,
        exitSourceOrder: owner.exitSourceOrder,
        ...(owner.entrySourceOrder !== undefined ? { entrySourceOrder: owner.entrySourceOrder } : {}),
        ...(owner.iterationBindingId ? { iterationBindingId: owner.iterationBindingId } : {})
      })) return false;
    }
    for (const [ownerStatementId, owner] of moduleGraphOwners) {
      if (ownerStatementId !== owner.ownerStatementId || !addPrejoinedOwner(owner)) return false;
    }
    const prejoinedActual = [...ownersByElementId.values()].filter((owner) =>
      prejoinedOwnerStatementIds.has(owner.ownerStatementId)
    );
    return prejoinedActual.length === prejoinedByOwnerId.size && [...prejoinedByOwnerId].every(([ownerStatementId, owner]) => {
      const actual = prejoinedActual.find((candidate) => candidate.ownerStatementId === ownerStatementId);
      return actual?.scopeId === owner.scopeId && actual.exitSourceOrder === owner.exitSourceOrder &&
        actual.iterationBindingId === owner.iterationBindingId;
    });
  } catch {
    return false;
  }
};
