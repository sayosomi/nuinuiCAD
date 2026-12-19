import { encodeIdentityTuple } from "../document/identityTuple";
import type { ExampleDrawingStyleContext } from "../model/cadDocumentTypes";
import { sourceStyleIdsForStatement, type SourceLexicalNamespaceIndex } from "./sourceLexicalNamespaceIndex";
import { scanDslNesting } from "./dslArgScanner";
import type { DslStatement, ParseDslResult } from "./dslTypes";

export const enclosingExampleIndex = (statements: readonly DslStatement[], statementIndex: number): number | undefined => {
  let enclosing = statements[statementIndex]?.enclosing;
  let example;
  while (enclosing) {
    const parent = statements[enclosing.statementIndex];
    if (parent?.kind === "example") example = enclosing.statementIndex;
    enclosing = parent?.enclosing;
  }
  return example;
};

/** Resolve an opener's authored Style bindings once per compilation, not
 * once per runtime occurrence. Callers must admit only root-authored owners. */
export const createExampleDrawingStyleResolver = (
  statements: readonly DslStatement[],
  identities: ReadonlyMap<number, string> | undefined,
  namespace: SourceLexicalNamespaceIndex | undefined,
  documentId: string | undefined
) => {
  const openers = new Map<number, ExampleDrawingStyleContext>();
  if (identities) {
    for (const [index, statement] of statements.entries()) {
      if (statement.kind !== "example" || statement.enclosing) continue;
      const identity = identities.get(index);
      if (!identity) continue;
      openers.set(index, {
        sourceIdentity: `source-example:${encodeIdentityTuple([documentId ?? "", identity])}`,
        modifierSourceIdentities: sourceStyleIdsForStatement(namespace, statement, index, documentId) ?? []
      });
    }
  }
  return (index: number) => {
    if (openers.size === 0) return undefined;
    const opener = enclosingExampleIndex(statements, index);
    return opener === undefined ? undefined : openers.get(opener);
  };
};

export const exampleAllowsTransformationOwner = (
  statements: readonly DslStatement[],
  exampleIndex: number | undefined,
  ownerStatementIndex: number | undefined
): boolean => exampleIndex === undefined || (
  ownerStatementIndex !== undefined && enclosingExampleIndex(statements, ownerStatementIndex) === exampleIndex
);

/** The parser's matching close alone is insufficient after recovery. Check
 * each logical statement for structural braces that the parser did not own. */
const hasProvenBoundary = (parsed: ParseDslResult, opener: DslStatement, closer: DslStatement) => {
  if (parsed.sourceMap.unterminatedBlockComment) return false;
  const byOffset = new Map(parsed.statements.map((statement) => [statement.documentRange.from, statement]));
  const ownedOpenBraceLines = new Set(parsed.statements.flatMap((statement) =>
    statement.opensBlock && statement.openBraceLine !== undefined ? [statement.openBraceLine] : []));
  for (const logical of parsed.sourceMap.statements) {
    if (logical.range.from < opener.documentRange.from || logical.range.to > closer.documentRange.to) continue;
    if (logical.structural === "open") {
      if (!ownedOpenBraceLines.has(logical.range.startLine)) return false;
      continue;
    }
    if (logical.structural === "close" || logical.structural === "else") continue;
    const statement = byOffset.get(logical.range.from);
    const text = logical.logicalText;
    let balance = 0;
    for (const position of scanDslNesting(text).unquotedBracePositions) {
      if (text[position] === "{") {
        if (!statement) return false;
        balance += 1;
      } else if (text[position] === "}") {
        balance -= 1;
        if (balance < 0) return false;
      }
    }
    if (balance !== (statement?.opensBlock && statement.openBraceLine === undefined ? 1 : 0)) return false;
  }
  return !parsed.diagnostics.some((item) =>
    item.line > opener.line && item.line <= closer.line &&
    (item.code === "invalid-else-placement" || item.code === "statement-block-not-allowed" || item.code === "unclosed-block"));
};

/** Return the one parser-owned root example and proven matching close.
 * Authoring only needs this proof when it actually sees a direct import. */
export const provenRootExampleBoundary = (parsed: ParseDslResult) => {
  if (parsed.statements[0]?.kind !== "version") return null;
  const rootExamples = parsed.statements.flatMap((statement, index) =>
    statement.kind === "example" && !statement.enclosing ? [index] : []);
  if (rootExamples.length !== 1) return null;
  const openerIndex = rootExamples[0]!;
  const opener = parsed.statements[openerIndex]!;
  const closer = parsed.statements.find((statement) =>
    statement.kind === "blockEnd" && statement.enclosing?.statementIndex === openerIndex);
  if (!closer || !hasProvenBoundary(parsed, opener, closer)) return null;
  return { openerIndex, opener, closer };
};

export const projectSourceWithoutExample = (parsed: ParseDslResult) => {
  const boundary = provenRootExampleBoundary(parsed);
  if (!boundary) return null;
  const { openerIndex, opener, closer } = boundary;
  const retainedIndexes = parsed.statements.flatMap((_statement, index) =>
    index === openerIndex || enclosingExampleIndex(parsed.statements, index) === openerIndex ? [] : [index]);
  // The range also includes errors for logical statements that have no AST
  // node. Every such diagnostic must have a span inside the proven block.
  const ownsOffset = (from: number, to: number) =>
    from >= opener.documentRange.from && to <= closer.documentRange.to;
  const indexes = new Map(retainedIndexes.map((index, projectedIndex) => [index, projectedIndex]));
  const statements = retainedIndexes.map((index) => {
    const original = parsed.statements[index]!;
    const enclosing = original.enclosing
      ? { ...original.enclosing, statementIndex: indexes.get(original.enclosing.statementIndex)! }
      : null;
    if (original.kind === "element" && original.extractPart) {
      return { ...original, enclosing, extractPart: {
        ...original.extractPart, declarationIndex: indexes.get(original.extractPart.declarationIndex)!
      } };
    }
    return { ...original, enclosing };
  });
  const diagnostics = parsed.diagnostics.filter((item) =>
    !item.physicalSpan?.segments.length ||
    !item.physicalSpan.segments.every(({ from, to }) => ownsOffset(from, to)));
  return { parsed: { ...parsed, statements, diagnostics,
    unassignedReferenceStatementIndexes: parsed.unassignedReferenceStatementIndexes?.flatMap(index => {
      const projected = indexes.get(index);
      return projected === undefined ? [] : [projected];
    })
  }, indexes };
};

export const projectStatementIndexMap = <T>(
  values: ReadonlyMap<number, T> | undefined,
  indexes: ReadonlyMap<number, number>
): ReadonlyMap<number, T> | undefined => values && new Map(
  [...values].flatMap(([index, value]) => {
    const projected = indexes.get(index);
    return projected === undefined ? [] : [[projected, value] as const];
  })
);
