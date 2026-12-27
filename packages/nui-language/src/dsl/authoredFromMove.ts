import type { DslStatement } from "./dslTypes";

export const authoredFromPoint = (statement: DslStatement) =>
  statement.kind === "element" && statement.category === "point" && statement.construction === "from" &&
  statement.type === "materializedPoint" && !!statement.name && !statement.extractPart && !statement.opensBlock &&
  statement.attrs.filter(attribute => attribute.key === "source").length === 1;

export const authoredFromLineOrPath = (statement: DslStatement | undefined) =>
  statement?.kind === "element" && statement.construction === "from" &&
  ((statement.category === "line" && statement.type === "materializedLine") ||
   (statement.category === "path" && statement.type === "materializedPath")) &&
  !!statement.name && !statement.extractPart && !statement.opensBlock &&
  statement.attrs.filter(attribute => attribute.key === "source").length === 1;

export const authoredFromDrawable = (statement: DslStatement) =>
  authoredFromPoint(statement) || authoredFromLineOrPath(statement);

