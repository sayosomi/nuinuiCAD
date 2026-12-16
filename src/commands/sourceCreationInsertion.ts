import type { StatementInfo, StatementMap } from "@nuinuicad/nui-language";
import { documentDslRefs, isGroupElement, layoutElementTree } from "@nuinuicad/nui-language";
import type { LineSplice } from "@nuinuicad/nui-language/document";
import type { ElementCreationTarget } from "../model/elementCreationPlacement";
import type { CadElement, ElementId } from "../types/geometry";
import { insertionAnchorForCommandLineCreation, resolveCommandLineInsertionAnchor } from "./commandLineInsertionAnchor";

/** Plain Source Editor data; no CodeMirror type crosses this boundary. */
export type SourceCreationCursor = {
  sourceRevision: number;
  line: number;
  lineCount: number;
  elementId: ElementId | null;
};

/** A source-backed insertion point captured before a multi-step creation flow. */
export type SourceCreationInsertion = {
  sourceRevision: number;
  insertionTarget: ElementCreationTarget;
  /** 1-based line before which the serialized declarations are inserted. */
  sourceInsertionLine: number;
};

const sourceCreationLinesFor = (insertedElements: CadElement[]): string[] => {
  const insertedIds = new Set(insertedElements.map((element) => element.id));
  return layoutElementTree(insertedElements, documentDslRefs(insertedElements), undefined)
    .filter((row) => row.elementId !== undefined && insertedIds.has(row.elementId))
    .flatMap((row) => row.lines);
};

/** Serialized declarations without a surrounding Source-edit policy. */
export const sourceCreationTextForElements = (insertedElements: CadElement[]): string | null => {
  if (insertedElements.length === 0) return null;
  const lines = sourceCreationLinesFor(insertedElements);
  return lines.length === 0 ? null : lines.join("\n");
};

/** Convert a Text Editor caret's UTF-16 line/character into an offset in raw Source. */
export const sourceOffsetForLineCharacter = (sourceText: string, line: number, character: number): number | null => {
  if (!Number.isInteger(line) || line < 0 || !Number.isInteger(character) || character < 0) return null;
  let lineIndex = 0;
  let lineStart = 0;
  let cursor = 0;
  while (true) {
    let lineEnd = cursor;
    while (lineEnd < sourceText.length && sourceText[lineEnd] !== "\r" && sourceText[lineEnd] !== "\n") lineEnd += 1;
    if (lineIndex === line) return character <= lineEnd - lineStart ? lineStart + character : null;
    if (lineEnd === sourceText.length) return null;
    cursor = sourceText[lineEnd] === "\r" && sourceText[lineEnd + 1] === "\n" ? lineEnd + 2 : lineEnd + 1;
    lineStart = cursor;
    lineIndex += 1;
  }
};

export type SourceTextInsertionAtOffset = {
  insertedText: string;
  declarationOffset: number;
  declarationLength: number;
};

const lineEndingNearestToOffset = (sourceText: string, offset: number): string => {
  let previous: { start: number; value: string } | null = null;
  let next: { start: number; value: string } | null = null;
  for (const match of sourceText.matchAll(/\r\n|\r|\n/g)) {
    const start = match.index ?? 0;
    if (start + match[0].length <= offset) previous = { start, value: match[0] };
    else if (start >= offset) {
      next = { start, value: match[0] };
      break;
    }
  }
  if (!previous) return next?.value ?? "\n";
  if (!next) return previous.value;
  return offset - previous.start <= next.start - offset ? previous.value : next.value;
};

/** Adds only the separators needed to keep an inserted declaration independent. */
export const sourceTextInsertionAtOffset = ({
  sourceText,
  offset,
  declarationText
}: {
  sourceText: string;
  offset: number;
  declarationText: string;
}): SourceTextInsertionAtOffset | null => {
  if (!Number.isInteger(offset) || offset < 0 || offset > sourceText.length || declarationText.length === 0) return null;
  const lineEnding = lineEndingNearestToOffset(sourceText, offset);
  const prefix = sourceText.slice(0, offset);
  const suffix = sourceText.slice(offset);
  const hasPrefixLineEnding = /(?:\r\n|\r|\n)$/.test(prefix);
  const hasSuffixLineEnding = /^(?:\r\n|\r|\n)/.test(suffix);
  const prefixSeparator = prefix.length > 0 && !hasPrefixLineEnding ? lineEnding : "";
  const suffixSeparator = suffix.length > 0 && !hasSuffixLineEnding ? lineEnding : "";
  const serializedDeclaration = declarationText.replace(/\r\n|\r|\n/g, lineEnding);
  return {
    insertedText: `${prefixSeparator}${serializedDeclaration}${suffixSeparator}`,
    declarationOffset: offset + prefixSeparator.length,
    declarationLength: serializedDeclaration.length
  };
};

/** Builds the existing layout-based statement insertion for an exact source
 * anchor. Callers still submit the result through the document store's
 * revision-guarded source patch boundary. */
export const sourceCreationInsertionSplice = ({
  insertedElements,
  sourceInsertionLine
}: {
  insertedElements: CadElement[];
  sourceInsertionLine: number;
}): LineSplice | null => {
  if (insertedElements.length === 0 || !Number.isInteger(sourceInsertionLine) || sourceInsertionLine < 1) return null;
  const replacementLines = sourceCreationLinesFor(insertedElements);
  if (replacementLines.length === 0) return null;
  return {
    startLine: sourceInsertionLine,
    endLine: sourceInsertionLine - 1,
    replacementLines
  };
};

export type SourceCreationInsertionOrigin = "source-cursor" | "document-end";

export type SourceCreationInsertionUnsafeReason =
  | "stale-source-revision"
  | "fatal-source-text"
  | "missing-statement-metadata"
  | "missing-element-statement"
  | "ambiguous-source-location"
  | "unresolved-source-location";

export type SourceCreationInsertionResolution =
  | { kind: "none" }
  | { kind: "safe"; insertion: SourceCreationInsertion }
  | { kind: "unsafe"; reason: SourceCreationInsertionUnsafeReason };

export const sourceCreationInsertionUnsafeError =
  "現在のSource位置では安全な挿入境界を特定できません。ステートメント間へキャレットを移動してから再試行してください。";

type Scope = { parentGroupId?: ElementId; conditionalBranch?: "then" | "else" };

type SourceInsertionAttempt =
  | { kind: "safe"; insertion: SourceCreationInsertion }
  | { kind: "unsafe"; reason: Exclude<SourceCreationInsertionUnsafeReason, "stale-source-revision"> };

type ScopeResolution =
  | { kind: "safe"; scope: Scope }
  | { kind: "unsafe"; reason: "ambiguous-source-location" | "missing-statement-metadata" };

const statementInfoHasCurrentRange = (info: StatementInfo, lineCount: number, sourceRevision: number) =>
  info.sourceRevision === sourceRevision &&
  Number.isInteger(info.line) &&
  Number.isInteger(info.endLine) &&
  info.line >= 1 &&
  info.line <= info.endLine &&
  info.endLine <= lineCount &&
  Number.isInteger(info.range.startLine) &&
  Number.isInteger(info.range.endLine) &&
  info.range.startLine >= 1 &&
  info.range.startLine <= info.range.endLine &&
  info.range.endLine <= lineCount;

const sourceStatementMapUnsafeReason = (
  statementMap: StatementMap,
  sourceRevision: number,
  lineCount: number
): SourceCreationInsertionUnsafeReason | null => {
  if (statementMap.sourceRevision !== sourceRevision) return "stale-source-revision";
  if (!Array.isArray(statementMap.statements) || statementMap.statements.length === 0) {
    return "missing-statement-metadata";
  }
  if (statementMap.statements.some((info) => !statementInfoHasCurrentRange(info, lineCount, sourceRevision))) {
    return "missing-statement-metadata";
  }
  return null;
};

const scopeForLine = (
  line: number,
  elements: readonly CadElement[],
  statementMap: StatementMap
): ScopeResolution => {
  const elementById = new Map(elements.map((element) => [element.id, element]));
  const containingGroups = elements.flatMap((element): Array<{ element: CadElement; info: StatementInfo | null }> => {
    if (!isGroupElement(element)) return [];
    const info = statementMap.byElementId.get(element.id);
    if (!info) return [{ element, info: null }];
    return info && info.range.startLine <= line && line <= info.range.endLine
      ? [{ element, info }]
      : [];
  });
  if (containingGroups.some((candidate) => candidate.info === null)) {
    return { kind: "unsafe", reason: "missing-statement-metadata" };
  }
  const maxDepth = Math.max(...containingGroups.map((candidate) => candidate.info!.indentDepth), -1);
  const nearestCandidates = containingGroups.filter((candidate) => candidate.info!.indentDepth === maxDepth);
  if (nearestCandidates.length > 1) return { kind: "unsafe", reason: "ambiguous-source-location" };
  const nearest = nearestCandidates[0];
  if (!nearest) return { kind: "safe", scope: {} };
  const parent = elementById.get(nearest.element.id);
  return {
    kind: "safe",
    scope: {
      parentGroupId: nearest.element.id,
      ...(parent?.type === "conditionalGroup"
        ? { conditionalBranch: nearest.info!.elseLine !== undefined && line > nearest.info!.elseLine ? "else" as const : "then" as const }
        : {})
    }
  };
};

const hasScope = (element: CadElement, scope: Scope) =>
  element.parentGroupId === scope.parentGroupId &&
  (scope.conditionalBranch === undefined || (element.conditionalBranch ?? "then") === scope.conditionalBranch);

/**
 * Converts a physical editor position into both a semantic creation target &&
 * a line-splice anchor. A cursor in an element retains the established
 * "after the complete statement" behavior. A non-element cursor in a logical
 * statement's header is normalized to that statement's first physical line;
 * blank/comment lines retain their physical boundary.
 */
const sourceInsertionAttemptForCreation = ({
  cursor,
  elements,
  statementMap
}: {
  cursor: SourceCreationCursor;
  elements: CadElement[];
  statementMap: StatementMap;
}): SourceInsertionAttempt => {
  if (cursor.elementId) {
    const target = resolveCommandLineInsertionAnchor(
      insertionAnchorForCommandLineCreation(cursor.elementId),
      elements
    );
    const info = statementMap.byElementId.get(cursor.elementId);
    if (target && info) {
      return {
        kind: "safe",
        insertion: {
          sourceRevision: cursor.sourceRevision,
          insertionTarget: target,
          sourceInsertionLine: Math.max(info.range.endLine, info.endLine) + 1
        }
      };
    }
    return {
      kind: "unsafe",
      reason: info ? "unresolved-source-location" : "missing-element-statement"
    };
  }

  const statementsAtCursor = statementMap.statements.filter((info) =>
    info.line <= cursor.line && cursor.line <= info.endLine
  );
  if (statementsAtCursor.length > 1) {
    return { kind: "unsafe", reason: "ambiguous-source-location" };
  }
  const elementStatementIndexes = new Set(
    elements.flatMap((element) => {
      const info = statementMap.byElementId.get(element.id);
      return info ? [info.statementIndex] : [];
    })
  );
  if (statementsAtCursor.some((info) => elementStatementIndexes.has(info.statementIndex))) {
    return { kind: "unsafe", reason: "unresolved-source-location" };
  }

  const logicalStatement = statementsAtCursor[0];
  const versionLine = statementMap.byKey.get("version")?.line ?? 0;
  const requestedLine = logicalStatement?.line ?? cursor.line;
  const sourceInsertionLine = Math.max(
    versionLine + 1,
    Math.min(requestedLine, Math.max(1, cursor.lineCount))
  );
  const scopeResolution = scopeForLine(sourceInsertionLine, elements, statementMap);
  if (scopeResolution.kind === "unsafe") return scopeResolution;
  const scope = scopeResolution.scope;
  const nextSibling = elements.flatMap((element) => {
    const info = statementMap.byElementId.get(element.id);
    return hasScope(element, scope) && info ? [{ element, info }] : [];
  })
    .filter((entry) => entry.info.line >= sourceInsertionLine)
    .sort((left, right) => left.info.line - right.info.line)[0];
  if (nextSibling) {
    return {
      kind: "safe",
      insertion: {
        sourceRevision: cursor.sourceRevision,
        insertionTarget: {
          insertionIndex: elements.findIndex((element) => element.id === nextSibling.element.id),
          ...scope
        },
        sourceInsertionLine
      },
    };
  }

  const previousSibling = [...elements].reverse().find((element) => hasScope(element, scope));
  if (previousSibling) {
    const target = resolveCommandLineInsertionAnchor(
      insertionAnchorForCommandLineCreation(previousSibling.id),
      elements
    );
    if (target) {
      return {
        kind: "safe",
        insertion: {
          sourceRevision: cursor.sourceRevision,
          insertionTarget: { ...target, ...scope },
          sourceInsertionLine
        }
      };
    }
    return { kind: "unsafe", reason: "unresolved-source-location" };
  }

  const parentIndex = scope.parentGroupId
    ? elements.findIndex((element) => element.id === scope.parentGroupId)
    : elements.length;
  return {
    kind: "safe",
    insertion: {
      sourceRevision: cursor.sourceRevision,
      insertionTarget: { insertionIndex: parentIndex < 0 ? elements.length : parentIndex + 1, ...scope },
      sourceInsertionLine
    }
  };
};

export const sourceInsertionForCreation = ({
  cursor,
  elements,
  statementMap
}: {
  cursor: SourceCreationCursor;
  elements: CadElement[];
  statementMap: StatementMap;
}): SourceCreationInsertion | null => {
  const attempt = sourceInsertionAttemptForCreation({ cursor, elements, statementMap });
  return attempt.kind === "safe" ? attempt.insertion : null;
};

export const resolveSourceCreationInsertion = ({
  cursor,
  sourceRevision,
  elements,
  statementMap
}: {
  cursor: SourceCreationCursor | null;
  sourceRevision: number;
  elements: CadElement[];
  statementMap: StatementMap | null;
}): SourceCreationInsertionResolution => {
  if (!cursor) return { kind: "none" };
  if (cursor.sourceRevision !== sourceRevision) return { kind: "unsafe", reason: "stale-source-revision" };
  if (!statementMap) return { kind: "unsafe", reason: "missing-statement-metadata" };
  if (!cursor.elementId && (
    !Number.isInteger(cursor.lineCount) ||
    cursor.lineCount < 1 ||
    !Number.isInteger(cursor.line) ||
    cursor.line < 1 ||
    cursor.line > cursor.lineCount
  )) {
    return { kind: "unsafe", reason: "unresolved-source-location" };
  }
  const metadataReason = sourceStatementMapUnsafeReason(
    statementMap,
    sourceRevision,
    cursor.lineCount
  );
  if (metadataReason) return { kind: "unsafe", reason: metadataReason };
  return sourceInsertionAttemptForCreation({ cursor, elements, statementMap });
};

/** Resolves the physical root Source append boundary. EOF is determined from
 * the exact current text and remains safe when a partial compile has no usable
 * statement map. A supplied map must still belong to this Source revision. */
export const resolveDocumentEndSourceCreationInsertion = ({
  sourceText,
  documentText,
  sourceRevision,
  elements,
  statementMap
}: {
  sourceText: string;
  documentText: string;
  sourceRevision: number;
  elements: CadElement[];
  statementMap: StatementMap | null;
}): SourceCreationInsertionResolution => {
  if (sourceText !== documentText) return { kind: "unsafe", reason: "fatal-source-text" };

  const sourceLines = sourceText.replace(/\r\n/g, "\n").split("\n");
  if (statementMap && statementMap.sourceRevision !== sourceRevision) {
    return { kind: "unsafe", reason: "stale-source-revision" };
  }

  // A trailing newline already owns the empty terminal physical line. Insert
  // before that line; otherwise append after the current final line. This
  // keeps comments, blank lines, and the existing newline bytes untouched.
  const sourceInsertionLine = sourceText.endsWith("\n")
    ? sourceLines.length
    : sourceLines.length + 1;
  return {
    kind: "safe",
    insertion: {
      sourceRevision,
      insertionTarget: { insertionIndex: elements.length },
      sourceInsertionLine
    }
  };
};

export const sourceCreationInsertionIsCurrent = (
  insertion: SourceCreationInsertion,
  sourceRevision: number
) => insertion.sourceRevision === sourceRevision;
