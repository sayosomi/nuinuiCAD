import { equalFinite } from "./runtimePublicationEquality";
export { equalFinite } from "./runtimePublicationEquality";

export type OrderReversal<Id> = { behindBefore: Id; inFrontBefore: Id };

/** Compare the production paint sequence, not evaluation order. No
 * non-target relative order or relative order among targets may change. */
export const isolatedOrderReversals = <Id extends string>(
  before: readonly Id[], after: readonly Id[], moved: ReadonlySet<Id>
): OrderReversal<Id>[] | null => {
  const old = new Set(before), rank = new Map(after.map((id, index) => [id, index]));
  if (old.size !== before.length || rank.size !== after.length || before.length !== after.length ||
      before.some(id => !rank.has(id)) ||
      !equalFinite(before.filter(id => !moved.has(id)), after.filter(id => !moved.has(id))) ||
      !equalFinite(before.filter(id => moved.has(id)), after.filter(id => moved.has(id)))) return null;

  const reversals: OrderReversal<Id>[] = [];
  const unchanged = before.filter(id => !moved.has(id));
  const prior = new Map(before.map((id, index) => [id, index]));
  for (const id of before.filter(id => moved.has(id))) {
    for (const other of unchanged) {
      const wasBehind = prior.get(id)! < prior.get(other)!;
      if (wasBehind === (rank.get(id)! < rank.get(other)!)) continue;
      reversals.push(wasBehind
        ? { behindBefore: id, inFrontBefore: other }
        : { behindBefore: other, inFrontBefore: id });
    }
  }
  return reversals;
};
