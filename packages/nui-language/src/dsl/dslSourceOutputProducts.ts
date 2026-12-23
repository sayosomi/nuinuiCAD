import type { CompiledDslDocument } from "./dslDocument";
import type { DslStatement } from "./dslTypes";

/** Output and placement arrays are appended in source order by the compiler.
 * Borrow stable statement IDs, not the authored ordinal of a filtered product. */
export const orderedProductFor = <T extends { id: string }>(
  products: readonly T[], reverse: ReadonlyMap<string, number>, statementIndex: number, id: string
): T | null => {
  let low = 0, high = products.length;
  while (low < high) {
    const mid = low + Math.floor((high - low) / 2);
    const index = reverse.get(products[mid]!.id);
    if (index === undefined) return null;
    if (index < statementIndex) low = mid + 1;
    else high = mid;
  }
  const product = products[low];
  if (product?.id !== id ||
      (low > 0 && !((reverse.get(products[low - 1]!.id) ?? Infinity) < statementIndex)) ||
      (low + 1 < products.length && !((reverse.get(products[low + 1]!.id) ?? -Infinity) > statementIndex))) return null;
  return product;
};

/** Exact authored placement, not the ordinal among successfully compiled placements. */
export const sourcePlacementFor = (compiled: CompiledDslDocument, use: DslStatement, useIndex: number, id: string) => {
  if (use.kind !== "place" || !compiled.document) return null;
  const map = compiled.statementMap;
  const reverse = map?.statementIndexByStatementId;
  if (!map || !reverse || reverse.get(id) !== useIndex) return null;
  const ownerIndex = use.enclosing?.statementIndex;
  const layoutId = ownerIndex === undefined ? undefined : map.statementIdByStatementIndex?.get(ownerIndex);
  if (ownerIndex === undefined || !layoutId || reverse.get(layoutId) !== ownerIndex ||
      compiled.statements[ownerIndex]?.kind !== "layout" ||
      map.byKey.get(`layout:${layoutId}`)?.statementIndex !== ownerIndex) return null;
  const layout = orderedProductFor(compiled.document.layouts, reverse, ownerIndex, layoutId);
  const placement = layout && orderedProductFor(layout.placements, reverse, useIndex, id);
  return placement ? { placement, ownerIndex } : null;
};
