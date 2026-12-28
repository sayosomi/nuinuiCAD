import type { RecordFieldIdentity } from "../dsl/recordSemanticAnalysis";

export const recordFieldCollectionIdentityFor = (encoded: unknown): {
  collectionValueId: string;
  fieldPath: readonly RecordFieldIdentity[];
  pointKey?: "start" | "end" | "center";
} | null => {
  if (!Array.isArray(encoded) || typeof encoded[0] !== "string") return null;
  const pointKey = encoded[3];
  if (encoded.length !== 3 && (encoded.length !== 4 ||
      pointKey !== "start" && pointKey !== "end" && pointKey !== "center")) return null;
  const projection = encoded.length === 4 ? {pointKey:pointKey as "start"|"end"|"center"} : {};
  if (
    (encoded.length === 3 || encoded.length === 4) &&
    typeof encoded[1] === "string" &&
    typeof encoded[2] === "number" &&
    Number.isInteger(encoded[2])
  ) {
    return {
      collectionValueId: encoded[0],
      fieldPath: [{ recordStatementId: encoded[1], fieldIndex: encoded[2] }], ...projection
    };
  }
  if (encoded[1] !== "path" || !Array.isArray(encoded[2])) return null;
  const fieldPath = encoded[2].flatMap((entry): RecordFieldIdentity[] => {
    if (!Array.isArray(entry) || typeof entry[0] !== "string" || typeof entry[1] !== "number" || !Number.isInteger(entry[1])) return [];
    return [{ recordStatementId: entry[0], fieldIndex: entry[1] }];
  });
  return fieldPath.length === encoded[2].length && fieldPath.length > 0
    ? { collectionValueId: encoded[0], fieldPath, ...projection }
    : null;
};
