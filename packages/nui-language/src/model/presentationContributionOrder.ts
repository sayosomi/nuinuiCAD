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
