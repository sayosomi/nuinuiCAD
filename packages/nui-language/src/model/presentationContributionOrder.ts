// Definition/internal applications precede selected caller overrides.
// Within one concrete scope the later authored contribution wins.
export function orderPresentationContributions<T>(
  contributions: T[],
  ancestry: readonly string[],
  pathOf: (contribution: T) => readonly string[],
  orderOf: (contribution: T) => number
): boolean {
  if (contributions.some(contribution => {
    const path = pathOf(contribution);
    return path.length > ancestry.length || path.some((part, index) => part !== ancestry[index]);
  })) return false;
  contributions.sort((a, b) => pathOf(b).length - pathOf(a).length || orderOf(a) - orderOf(b));
  return true;
}

/** Resolve the last specified attribute in already shared-order contributions. */
export function lastPresentationAttribute<T,V>(ordered:readonly T[],valueOf:(contribution:T)=>V|undefined):V|undefined{
  for(let i=ordered.length-1;i>=0;i--){
    const value=valueOf(ordered[i]!);
    if(value!==undefined)return value;
  }
  return undefined;
}
