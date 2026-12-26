/** Canonical runtime identity for the collection view of an immutable carry. */
export const immutableCarryCollectionValueId = (bindingId: string): string =>
  `carry-collection:${bindingId}`;

/** One physical for statement may declare several independent carry slots. */
export const sourceCarryStatementIdFor = (ownerStatementId: string, carryIndex: number): string =>
  `${ownerStatementId}:carry:${carryIndex}`;
