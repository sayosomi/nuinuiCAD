import { selectDslCaretTarget } from "./dslCaretTarget";
import { exactPhysicalSpan } from "./dslDiagnosticSpan";
import type { CompiledDslDocument } from "./dslDocument";
import { formatDslReferencePath, parseDslSourceReference, type DslReferencePath } from "./dslReferenceTokens";
import type { SourceSnapshot } from "./logicalStatementSourceMap";
import type { ScopeId } from "../scalars/lexicalScopeIndex";
import { resolveSourceLexicalPath, type SourceLexicalNamespaceIndex } from "./sourceLexicalNamespaceIndex";

export type DslReferenceSpellingDirection = "shorten" | "expand";
export type DslReferenceSpellingEdit = { from: number; to: number; expectedText: string; newText: string };
export type DslReferenceSpellingEdits = Partial<Record<DslReferenceSpellingDirection, DslReferenceSpellingEdit>>;

const statementIndexAt = (compiled: CompiledDslDocument, offset: number) => {
  const statements = compiled.statements;
  let low = 0;
  let high = statements.length;
  while (low < high) {
    const mid = low + Math.floor((high - low) / 2);
    if (statements[mid]!.documentRange.from <= offset) low = mid + 1;
    else high = mid;
  }
  return low - 1;
};

/** The initial slice supports ordinary root and named Group scope only. */
const groupPath = (
  compiled: CompiledDslDocument,
  namespace: SourceLexicalNamespaceIndex,
  scopeId: ScopeId | undefined
): string[] | null => {
  const groups: string[] = [];
  const index = namespace.scopeIndex;
  while (scopeId !== index.rootScopeId) {
    const scope = scopeId === undefined ? undefined : index.scopes.get(scopeId);
    if (scope?.kind !== "group" || scope.openingStatementIndex === null || scope.parentId === null) return null;
    const opener = compiled.statements[scope.openingStatementIndex];
    if (opener?.kind !== "group" || !opener.name) return null;
    groups.push(opener.name);
    scopeId = scope.parentId;
  }
  return groups.reverse();
};

const spell = (path: DslReferencePath): string | null => {
  try {
    return formatDslReferencePath(path);
  } catch {
    return null;
  }
};

/** Prove alternate spellings of one segment operand from a borrowed current
 * compiler product. No compile, evaluation, graph acquisition or index build. */
export const queryDslReferenceSpellingEdits = (
  source: SourceSnapshot,
  compiled: CompiledDslDocument,
  caret: number
): DslReferenceSpellingEdits => {
  if (!Number.isInteger(caret) || caret < 0 || caret > source.normalizedSource.length ||
      compiled.spans.sourceMap.source !== source.normalizedSource ||
      compiled.spans.sourceMap.sourceRevision !== source.sourceRevision) return {};

  const map = compiled.statementMap;
  const namespace = compiled.sourceLexicalNamespace;
  if (compiled.majorVersion !== 1 || !map || !namespace) return {};
  const useIndex = statementIndexAt(compiled, caret);
  const use = compiled.statements[useIndex];
  if (use?.kind !== "element" || use.type !== "line" || use.construction !== "segment" ||
      use.documentRange.to < caret || use.sourceRevision !== source.sourceRevision ||
      groupPath(compiled, namespace, namespace.scopeIndex.scopeOfStatement.get(useIndex)) === null) return {};

  const element = compiled.sourceElementsByStatementIndex.get(useIndex);
  const logical = compiled.spans.logicalStatementByRangeFrom.get(use.documentRange.from);
  if (element?.type !== "line" || element.id !== map.elementIdByStatementIndex.get(useIndex) || !logical) return {};

  const candidates = (["start", "end"] as const).flatMap(slot => {
    const operand = use.payloadSpans[slot];
    if (!operand) return [];
    const parsed = parseDslSourceReference(logical.logicalText.slice(operand.start, operand.end));
    if (parsed.kind !== "valid") return [];
    const { reference } = parsed;
    if (reference.occurrenceIndex !== null ||
        (reference.property !== null && reference.property !== "start" && reference.property !== "end")) return [];
    const spanFor = (start: number, end: number) =>
      exactPhysicalSpan(compiled.spans, use, { start: operand.start + start, end: operand.start + end });
    const full = spanFor(reference.fullRange.start, reference.fullRange.end);
    const token = full?.segments[0];
    if (full?.sourceRevision !== source.sourceRevision || full.segments.length !== 1 || !token ||
        source.normalizedSource.slice(token.from, token.to) !== reference.source) return [];

    return [{ slot, reference, spanFor, span: token }];
  });
  const selected = selectDslCaretTarget(candidates, caret, source.normalizedSource.length);
  if (!selected) return {};
  const { slot, reference, spanFor } = selected;

  // A separately lowered operand may carry a stage, occurrence or other
  // semantic identity not represented by this ordinary PointAnchor.
  if (compiled.geometryInputTargetsByElementId?.get(element.id)?.has(slot)) return {};
  const anchor = slot === "start" ? element.startPoint : element.endPoint;
  const targetId = reference.property === null
    ? anchor?.mode === "reference" ? anchor.pointId : undefined
    : anchor?.mode === "derived" && anchor.pointKey === reference.property ? anchor.elementId : undefined;
  const original = resolveSourceLexicalPath(namespace, useIndex, reference.path);
  if (!targetId || original.kind !== "resolved" || original.declaration.kind !== "geometry" ||
      map.elementIdByStatementIndex.get(original.declaration.statementIndex) !== targetId) return {};
  const target = compiled.sourceElementsByStatementIndex.get(original.declaration.statementIndex);
  if (target?.id !== targetId || (reference.property === null ? target.type !== "freePoint" : target.type !== "line")) return {};
  const groups = groupPath(compiled, namespace, original.declaration.scopeId);
  if (!groups) return {};

  const path = spanFor(reference.pathRange.start, reference.pathRange.end);
  const range = path?.segments[0];
  if (path?.sourceRevision !== source.sourceRevision || path.segments.length !== 1 || !range ||
      source.normalizedSource.slice(range.from, range.to) !== reference.pathText) return {};

  const segments = [...groups, original.declaration.name];
  const provenEdit = (candidate: DslReferencePath): DslReferenceSpellingEdit | undefined => {
    const newText = spell(candidate);
    if (!newText || newText === reference.pathText) return undefined;
    const lookup = resolveSourceLexicalPath(namespace, useIndex, candidate);
    if (lookup.kind !== "resolved" ||
        lookup.declaration.statementId !== original.declaration.statementId ||
        map.elementIdByStatementIndex.get(lookup.declaration.statementIndex) !== targetId) return undefined;
    return { ...range, expectedText: reference.pathText, newText };
  };
  const expand = provenEdit({ absolute: true, segments });
  let shorten: DslReferenceSpellingEdit | undefined;
  // A shorter suffix cannot be longer in characters than a suffix that
  // includes it. Try just this declaration's relative path suffixes.
  for (let index = segments.length - 1; index >= 0; index -= 1) {
    const candidate = provenEdit({ absolute: false, segments: segments.slice(index) });
    if (candidate && candidate.newText.length < reference.pathText.length) {
      shorten = candidate;
      break;
    }
  }
  return { ...(shorten ? { shorten } : {}), ...(expand ? { expand } : {}) };
};
