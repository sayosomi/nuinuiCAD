export const coordinatePointCreationOffDocumentVersionFor = (
  latestHostDocumentVersion: number | null,
  startDocumentVersion: number
): number => latestHostDocumentVersion ?? startDocumentVersion;
