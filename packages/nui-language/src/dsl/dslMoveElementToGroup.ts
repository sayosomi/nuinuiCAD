import { propertyBindingOccurrenceKey } from "../scalars/propertyBindingCompiler";
import { effectiveDrawingModifierRuntimeById } from "../model/elementActivity";
import type { TypedDependencyEndpoint } from "../scalars/typedDependencyGraph";
import { reconcileStatements } from "../document/statementReconciler";
import { applyLineSplices, type LineSplice } from "../document/textPatch";
import { exactPhysicalSpan } from "./dslDiagnosticSpan";
import { numericConstructionInputBindingIdFor, isRootNumericConstructionInputBinding } from "./rootNumericConstructionInputs";
import { compileDslDocument, type CompiledDslDocument } from "./dslDocument";
import { queryDslAuthoredStatementAtCaret } from "./dslNavigationQuery";
import { parseDslSnapshot } from "./dslParser";
import { formatDslReferencePath, readDslReferencePathSegments } from "./dslReferenceTokens";
import { createDslSemanticOccurrenceIndex, dslSemanticIdentityKey, type DslSemanticOccurrence } from "./dslSemanticOccurrenceIndex";
import { resolveSourceLexicalPath, resolveSourceLexicalPathSegments, sourceDeclarationsInNamespace, type SourceLexicalDeclaration } from "./sourceLexicalNamespaceIndex";
import { DSL_INDENT } from "./dslTokens";
import type { DslPhysicalSegment, DslPhysicalSpan, SourceSnapshot } from "./logicalStatementSourceMap";
import type { DslDiagnostic } from "./dslTypes";
import type { OutputLayerReference } from "../model/cadDocumentTypes";

type OrdinaryGroup = { id: string; name: string; statementIndex: number };
type PhysicalReplacement = { from: number; to: number; text: string };

/** Group ancestry is accepted only when the entire authored chain is ordinary. */
const ordinaryGroups = (compiled: CompiledDslDocument, index: number): OrdinaryGroup[] | null => {
  const groups: OrdinaryGroup[] = [];
  let enclosing = compiled.statements[index]?.enclosing;
  if (enclosing === undefined) return null;
  while (enclosing) {
    const statementIndex = enclosing.statementIndex;
    const owner = compiled.statements[statementIndex];
    const id = compiled.statementMap?.statementIdByStatementIndex?.get(statementIndex) ??
      compiled.sourceLexicalNamespace?.allDeclarations.find(declaration => declaration.statementIndex === statementIndex && declaration.kind === "group")?.statementId;
    if (owner?.kind !== "group" || !owner.name || !id || enclosing.branch !== "then") return null;
    groups.push({ id, name: owner.name, statementIndex });
    enclosing = owner.enclosing;
  }
  return groups.reverse();
};

const cleanSource = (source: SourceSnapshot, compiled: CompiledDslDocument) =>
  compiled.majorVersion === 1 && compiled.document !== null &&
  compiled.statementMap?.sourceRevision === source.sourceRevision &&
  compiled.spans.sourceMap.source === source.normalizedSource &&
  !compiled.diagnostics.some(item => item.severity === "error") &&
  !compiled.bindingIssueDiagnostics?.some(item => item.severity === "error");

export type MoveElementSource = {
  statementId: string;
  elementId: string;
  statementIndex: number;
  groups: readonly OrdinaryGroup[];
};

export const queryMoveElementSource = (
  source: SourceSnapshot,
  compiled: CompiledDslDocument,
  caret: number
): MoveElementSource | null => {
  if (!cleanSource(source, compiled)) return null;
  const statementIndex = queryDslAuthoredStatementAtCaret(source, compiled, caret, statement =>
    statement.kind === "element" && Boolean(statement.name) && !statement.exported && !statement.extractPart &&
    statement.type !== null && !statement.type.startsWith("materialized") &&
    statement.type !== "forGroup" && statement.type !== "conditionalGroup" &&
    statement.type !== "moduleInstance" && statement.type !== "group"
  );
  if (statementIndex === null) return null;
  const groups = ordinaryGroups(compiled, statementIndex);
  const elementId = compiled.statementMap?.elementIdByStatementIndex.get(statementIndex);
  const statementId = compiled.statementMap?.statementIdByStatementIndex?.get(statementIndex);
  const info = compiled.statementMap?.statements[statementIndex];
  if (!groups || !statementId || !elementId || !info || info.closeBraceLine !== undefined) return null;
  const element = compiled.document?.elements.find(candidate => candidate.id === elementId);
  const groupId = groups.at(-1)?.statementIndex;
  const parentId = groupId === undefined ? undefined : compiled.statementMap?.elementIdByStatementIndex.get(groupId);
  // Lexical and runtime ownership must describe the same ordinary declaration.
  if (!element || (groupId !== undefined && !parentId) || (element.parentGroupId ?? undefined) !== parentId) return null;
  return { statementId, elementId, statementIndex, groups };
};

export type MoveElementDestination = { id: string | null; path: readonly string[] };

export const queryMoveElementDestinations = (
  compiled: CompiledDslDocument,
  target: MoveElementSource
): MoveElementDestination[] => {
  const currentId = target.groups.at(-1)?.id ?? null;
  const destinations: MoveElementDestination[] = currentId === null ? [] : [{ id: null, path: [] }];
  for (const declaration of compiled.sourceLexicalNamespace?.allDeclarations ?? []) {
    if (declaration.kind !== "group" || declaration.statementId === currentId) continue;
    const groups = ordinaryGroups(compiled, declaration.statementIndex);
    const info = compiled.statementMap?.statements[declaration.statementIndex];
    if (!groups || info?.closeBraceLine === undefined) continue;
    destinations.push({ id: declaration.statementId, path: [...groups.map(group => group.name), declaration.name] });
  }
  return destinations;
};

type AuthoredLine = { oldIndex: number; text: string; offsetChanges: readonly { at: number; delta: number }[] };

const lineOffsets = (lines: readonly string[]) => {
  let start = 0;
  return lines.map(line => {
    const offset = start;
    start += line.length + 1;
    return offset;
  });
};

const positionLine = (starts: readonly number[], offset: number) => {
  let low = 0;
  let high = starts.length;
  while (low + 1 < high) {
    const middle = Math.floor((low + high) / 2);
    if (starts[middle]! <= offset) low = middle;
    else high = middle;
  }
  return low;
};

/** Carry source provenance through the actual move and the path replacements.
 * A rewritten spelling must retain its terminal authored segment; all other
 * rewritten code is mapped by the original physical line, never by name. */
const projectMove = (
  source: SourceSnapshot,
  compiled: CompiledDslDocument,
  target: MoveElementSource,
  destinationId: string | null,
  replacements: readonly PhysicalReplacement[],
  discoveryOnly = false
) => {
  const map = compiled.statementMap;
  const info = map?.statements[target.statementIndex];
  const ids = map?.statementIdByStatementIndex;
  if (!map || !ids || !info) return null;
  const original = source.normalizedSource.split("\n");
  const start = info.line - 1;
  const end = info.endLine;
  const sourceIndent = original[start]?.match(/^[ \t]*/)?.[0];
  if (sourceIndent === undefined) return null;
  const destinationIndex = destinationId === null ? null : map.statementIndexByStatementId?.get(destinationId);
  const groupInfo = destinationIndex == null ? undefined : map.statements[destinationIndex];
  const outer = target.groups[0];
  const outerInfo = outer && map.statements[outer.statementIndex];
  const insertion = destinationId === null ? outerInfo?.closeBraceLine :
    groupInfo?.closeBraceLine === undefined ? undefined : groupInfo.closeBraceLine - 1;
  if (insertion === undefined || (start <= insertion && insertion <= end)) return null;
  const destinationIndent = destinationId === null ? "" :
    (original[(groupInfo?.line ?? 0) - 1]?.match(/^[ \t]*/)?.[0] ?? "") + DSL_INDENT;

  const oldStarts = lineOffsets(original);
  const byLine = new Map<number, PhysicalReplacement[]>();
  for (const edit of replacements) {
    if (edit.from < 0 || edit.to <= edit.from || edit.to > source.normalizedSource.length || /[\r\n]/.test(edit.text)) return null;
    const line = positionLine(oldStarts, edit.from);
    if (edit.to > oldStarts[line]! + original[line]!.length) return null;
    const edits = byLine.get(line) ?? [];
    edits.push(edit);
    byLine.set(line, edits);
  }
  const authored: AuthoredLine[] = [];
  for (const [oldIndex, oldLine] of original.entries()) {
    let text = "";
    let cursor = 0;
    const offsetChanges: { at: number; delta: number }[] = [];
    for (const edit of (byLine.get(oldIndex) ?? []).sort((a, b) => a.from - b.from)) {
      const from = edit.from - oldStarts[oldIndex]!;
      const to = edit.to - oldStarts[oldIndex]!;
      if (from < cursor) return null;
      text += oldLine.slice(cursor, from) + edit.text;
      cursor = to;
      offsetChanges.push({ at: to, delta: edit.text.length - (to - from) });
    }
    text += oldLine.slice(cursor);
    if (oldIndex >= start && oldIndex < end && text.trim()) {
      if (!text.startsWith(sourceIndent)) return null;
      text = destinationIndent + text.slice(sourceIndent.length);
      offsetChanges.unshift({ at: sourceIndent.length, delta: destinationIndent.length - sourceIndent.length });
    }
    authored.push({ oldIndex, text, offsetChanges });
  }

  const block = authored.slice(start, end);
  const projected = [
    ...authored.slice(0, insertion).filter(line => line.oldIndex < start || line.oldIndex >= end),
    ...block,
    ...authored.slice(insertion).filter(line => line.oldIndex < start || line.oldIndex >= end)
  ];
  const projectedLines = projected.map(line => line.text);
  const newStarts = lineOffsets(projectedLines);
  const newIndexByOldLine = new Map(projected.map((line, index) => [line.oldIndex, index]));
  const editsAtInsertion = authored[insertion];
  const replacesInsertionLine = editsAtInsertion !== undefined && editsAtInsertion.text !== original[insertion];
  const splices: LineSplice[] = [
    { startLine: start + 1, endLine: end, replacementLines: [] },
    { startLine: insertion + 1, endLine: replacesInsertionLine ? insertion + 1 : insertion, replacementLines: [
      ...block.map(line => line.text), ...(replacesInsertionLine ? [editsAtInsertion.text] : [])
    ] },
    ...authored.flatMap(line => line.oldIndex !== insertion && (line.oldIndex < start || line.oldIndex >= end) &&
      original[line.oldIndex] !== line.text
      ? [{ startLine: line.oldIndex + 1, endLine: line.oldIndex + 1, replacementLines: [line.text] }] : [])
  ].sort((a, b) => a.startLine - b.startLine || a.endLine - b.endLine);
  const normalizedSource = projectedLines.join("\n");
  if (applyLineSplices(source.normalizedSource, splices) !== normalizedSource) return null;
  const candidateSource = { ...source, normalizedSource };
  const authoredRoles = compiled.stagedRootScalarReferenceRoles;
  const parsed = parseDslSnapshot(candidateSource, authoredRoles);
  if (parsed.diagnostics.length || parsed.statements.length !== compiled.statements.length) return null;

  // Each candidate physical statement start maps through a carried line to
  // one old statement. Requiring a bijection also rejects structural joins.
  const oldIndexByLine = new Map<number, number>();
  for (const [oldIndex, statement] of compiled.statements.entries()) {
    const line = statement.documentRange.startLine - 1;
    if (oldIndexByLine.has(line) || (!ids.has(oldIndex) &&
        statement.kind !== "version" && statement.kind !== "blockEnd" && statement.kind !== "blockElse" &&
        statement.kind !== "modifierProperty")) return null;
    oldIndexByLine.set(line, oldIndex);
  }
  const assigned = new Map<number, string>();
  const newStatementIndexByOld = new Map<number, number>();
  const used = new Set<number>();
  for (const [index, statement] of parsed.statements.entries()) {
    const oldLine = projected[statement.documentRange.startLine - 1]?.oldIndex;
    const oldIndex = oldLine === undefined ? undefined : oldIndexByLine.get(oldLine);
    if (oldIndex === undefined || used.has(oldIndex) || statement.kind !== compiled.statements[oldIndex]?.kind) return null;
    used.add(oldIndex);
    const statementId = ids.get(oldIndex);
    if (statementId) assigned.set(index, statementId);
    newStatementIndexByOld.set(oldIndex, index);
  }
  for (const [oldIndex, newIndex] of newStatementIndexByOld) {
    if (oldIndex === target.statementIndex) continue;
    const oldParent = compiled.statements[oldIndex]!.enclosing;
    const newParent = parsed.statements[newIndex]!.enclosing;
    if (oldParent ? !newParent || newParent.branch !== oldParent.branch ||
        newParent.statementIndex !== newStatementIndexByOld.get(oldParent.statementIndex) : newParent !== null) return null;
  }
  if (!discoveryOnly) {
    // The native edit is consumed by the normal Source reconciler, not by
    // our hypothetical candidate compiler. Prove it assigns the same IDs
    // for this concrete edit as well as for the inverse text (Undo).
    const forward = reconcileStatements({
      oldStatements: compiled.statements, oldLines: original,
      oldElementIds: map.elementIdByStatementIndex, oldStatementIds: ids,
      newStatements: parsed.statements, newLines: projectedLines
    });
    for (const [index, id] of forward.assignedIds)
      if (assigned.get(index) !== id) return null;
    const inverse = reconcileStatements({
      oldStatements: parsed.statements, oldLines: projectedLines,
      oldElementIds: forward.assignedIds, oldStatementIds: forward.assignedIds,
      newStatements: compiled.statements, newLines: original
    });
    for (const [index, id] of inverse.assignedIds)
      if (ids.get(index) !== id) return null;
  }
  const candidate = compileDslDocument(normalizedSource, { sourceRevision: source.sourceRevision, assignedStatementIds: assigned, preparsed: parsed, stagedRootScalarReferenceRoles: authoredRoles });
  if (!discoveryOnly && !cleanSource(candidateSource, candidate)) return null;
  const moved = candidate.statementMap?.statementIndexByStatementId?.get(target.statementId);
  if (!discoveryOnly && (moved === undefined || candidate.statementMap?.elementIdByStatementIndex.get(moved) !== target.elementId ||
      (ordinaryGroups(candidate, moved)?.at(-1)?.id ?? null) !== destinationId)) return null;

  const mapOffset = (offset: number) => {
    const oldIndex = positionLine(oldStarts, offset);
    const newIndex = newIndexByOldLine.get(oldIndex);
    if (newIndex === undefined) return null;
    const column = offset - oldStarts[oldIndex]!;
    const delta = authored[oldIndex]!.offsetChanges.reduce((sum, change) =>
      change.at <= column ? sum + change.delta : sum, 0);
    return newStarts[newIndex]! + column + delta;
  };
  return { splices, candidateSource, candidate, mapOffset, newStatementIndexByOld };
};

type PathSite = {
  from: number;
  end: number;
  statementIndex: number;
  path: { absolute: boolean; segments: string[] };
  target: SourceLexicalDeclaration;
  terminalIdentity: string;
};

const occurrenceKey = (occurrence: DslSemanticOccurrence) => dslSemanticIdentityKey(occurrence.identity);

/** Typed construction input reads deliberately target a synthetic scalar
 * binding, not a navigation occurrence for its geometry receiver. Admit
 * that receiver only when the compiler edge, visible namespace, Source input
 * sidecar and argument binding all identify the same physical operand. */
const provedMoveOccurrences = (compiled: CompiledDslDocument): readonly DslSemanticOccurrence[] => {
  const index = createDslSemanticOccurrenceIndex(compiled);
  const namespace = compiled.sourceLexicalNamespace;
  const map = compiled.statementMap;
  if (!namespace || !map) return index.occurrences;
  const source = compiled.spans.sourceMap.source;
  const all = new Map(index.occurrences.map(occurrence => [
    JSON.stringify([occurrence.kind, occurrence.from, occurrence.to, occurrenceKey(occurrence)]), occurrence
  ]));
  for (const edge of compiled.typedDependencyGraph?.edges ?? []) {
    if (edge.to.kind !== "binding" || !isRootNumericConstructionInputBinding(edge.to.id) || !edge.span || edge.reason) continue;
    const statement = compiled.statements[edge.from.statementIndex];
    if (!statement) continue;
    const physical = exactPhysicalSpan(compiled.spans, statement, edge.span);
    const whole = physical?.segments[0];
    if (!whole || physical.segments.length !== 1) continue;
    const receiver = readDslReferencePathSegments(source, whole.from, whole.to);
    if (receiver.kind !== "valid") continue;
    const suffix = source.slice(receiver.end, whole.to);
    const inputSuffix = compiled.stagedRootScalarReferenceRoles
      ? /^#input#([A-Za-z_][A-Za-z0-9_]*)$/u
      : /^\.input\.([A-Za-z_][A-Za-z0-9_]*)$/u;
    const argument = inputSuffix.exec(suffix)?.[1];
    if (!argument) continue;
    const argumentStart = whole.to - argument.length;
    const site = compiled.numericConstructionInputReferences?.get(argumentStart);
    if (!site || site.argument !== argument || site.referenceRange.from !== argumentStart || site.referenceRange.to !== whole.to) continue;
    const path = { absolute: receiver.absolute, segments: receiver.segments.map(segment => segment.name) };
    const lexical = resolveSourceLexicalPathSegments(namespace, edge.from.statementIndex, path);
    if (lexical.lookup.kind !== "resolved" || lexical.segments.length !== receiver.segments.length ||
        lexical.lookup.declaration.statementIndex !== edge.to.statementIndex ||
        numericConstructionInputBindingIdFor(lexical.lookup.declaration.statementId, argument) !== edge.to.id) continue;
    const elements = lexical.segments.map(declaration => map.elementIdByStatementIndex.get(declaration.statementIndex));
    if (elements.some(id => !id)) continue;
    for (const [index, segment] of receiver.segments.entries()) {
      const occurrence: DslSemanticOccurrence = {
        kind: "reference", from: segment.start, to: segment.end,
        identity: { kind: "element", elementId: elements[index]! }
      };
      all.set(JSON.stringify([occurrence.kind, occurrence.from, occurrence.to, occurrenceKey(occurrence)]), occurrence);
    }
  }
  return [...all.values()];
};

/** Collect only path sites corroborated by both the physical semantic index
 * and the compiler lexical resolution for every token. Other index entries
 * remain in the exact unrewritten comparison; they are never rewritten. */
const pathSites = (compiled: CompiledDslDocument, occurrences: readonly DslSemanticOccurrence[]): PathSite[] => {
  const namespace = compiled.sourceLexicalNamespace;
  if (!namespace) return [];
  const source = compiled.spans.sourceMap.source;
  const refs = occurrences.filter(item => item.kind === "reference");
  const byFrom = new Map<number, DslSemanticOccurrence[]>();
  const byTo = new Map<number, DslSemanticOccurrence[]>();
  for (const ref of refs) {
    byFrom.set(ref.from, [...(byFrom.get(ref.from) ?? []), ref]);
    byTo.set(ref.to, [...(byTo.get(ref.to) ?? []), ref]);
  }
  const statements = compiled.statements.map(statement => statement.documentRange.from);
  const refsByStatement = new Map<number, DslSemanticOccurrence[]>();
  for (const ref of refs) {
    const index = positionLine(statements, ref.from);
    const current = refsByStatement.get(index) ?? [];
    current.push(ref);
    refsByStatement.set(index, current);
  }
  const result = new Map<string, PathSite>();
  for (const ref of refs) {
    // A namespace member followed by another witnessed namespace segment
    // is not the terminal; its identity must not be compared as the value.
    if (source.slice(ref.to, ref.to + 2) === "::" && byFrom.has(ref.to + 2)) continue;
    let from = ref.from;
    while (source.slice(from - 2, from) === "::") {
      const prefixes = byTo.get(from - 2);
      from = prefixes?.length ? Math.max(...prefixes.map(prefix => prefix.from)) : from - 2;
      if (!prefixes?.length) break;
    }
    const parsed = readDslReferencePathSegments(source, from, ref.to);
    if (parsed.kind !== "valid" || parsed.end !== ref.to) continue;
    const statementIndex = positionLine(statements, from);
    if (compiled.statements[statementIndex]!.documentRange.to < ref.to) continue;
    const path = { absolute: parsed.absolute, segments: parsed.segments.map(segment => segment.name) };
    const lexical = resolveSourceLexicalPathSegments(namespace, statementIndex, path);
    if (lexical.lookup.kind !== "resolved" || lexical.segments.length !== parsed.segments.length) continue;
    const target = lexical.lookup.declaration;
    const element = compiled.statementMap?.elementIdByStatementIndex.get(target.statementIndex);
    const actual = ref.identity;
    // Match real ordinary element or binding identity, not spelling.
    if (actual.kind === "element" ? actual.elementId !== element :
      actual.kind === "typed" ? compiled.bindingAnalysis?.catalog.bindingsById.get(actual.bindingId)?.statementIndex !== target.statementIndex :
      true) continue;
    if (parsed.segments.some((segment, index) =>
      !(byFrom.get(segment.start) ?? []).some(candidate =>
        candidate.to === segment.end && (index + 1 === parsed.segments.length
          ? occurrenceKey(candidate) === occurrenceKey(ref)
          : candidate.identity.kind === "element" &&
            candidate.identity.elementId === compiled.statementMap?.elementIdByStatementIndex.get(lexical.segments[index]!.statementIndex))
      ))) continue;
    const witnessed = new Set(parsed.segments.map((segment, index) => JSON.stringify([
      segment.start, segment.end, index + 1 === parsed.segments.length ? occurrenceKey(ref) :
        `element:${compiled.statementMap?.elementIdByStatementIndex.get(lexical.segments[index]!.statementIndex)}`
    ])));
    // Some carriers witness both the complete path and its terminal token.
    // Never hide an independent semantic occurrence under a rewritten path.
    witnessed.add(JSON.stringify([from, ref.to, occurrenceKey(ref)]));
    if (refsByStatement.get(statementIndex)?.some(other => other.to > from && other.from < ref.to &&
        !witnessed.has(JSON.stringify([other.from, other.to, occurrenceKey(other)])))) continue;
    const site = { from, end: ref.to, statementIndex, path, target, terminalIdentity: occurrenceKey(ref) };
    result.set(`${site.from}:${site.end}:${site.terminalIdentity}`, site);
  }
  return [...result.values()];
};

const absolutePathTo = (compiled: CompiledDslDocument, target: SourceLexicalDeclaration): string | null => {
  const groups = ordinaryGroups(compiled, target.statementIndex);
  if (!groups) return null;
  try {
    return formatDslReferencePath({ absolute: true, segments: [...groups.map(group => group.name), target.name] });
  } catch {
    return null;
  }
};

const graphProof = (compiled: CompiledDslDocument) => {
  const graph = compiled.typedDependencyGraph;
  const ids = compiled.statementMap?.statementIdByStatementIndex;
  if (!graph || !ids || graph.cycles.length) return null;
  const owner = (endpoint: TypedDependencyEndpoint) => {
    const { statementIndex, ...stable } = endpoint;
    const statementId = ids.get(statementIndex);
    return statementId ? { statementId, stable } : null;
  };
  const result: string[] = [];
  for (const edge of graph.edges) {
    const from = owner(edge.from);
    const to = owner(edge.to);
    if (!from || !to || edge.reason) return null;
    // Physical site coverage is checked separately below; never discard
    // endpoint identity, geometry stage, edge multiplicity or activation.
    result.push(JSON.stringify([edge.kind, from, to, edge.requiredness, edge.activation]));
  }
  return result.sort();
};

const inheritedPresentationMatches = (
  old: CompiledDslDocument,
  next: CompiledDslDocument,
  target: MoveElementSource,
  moved: number
) => {
  if (!old.document || !next.document) return false;
  const nextGroups = ordinaryGroups(next, moved);
  if (!nextGroups) return false;
  const oldGroupIds = new Set(target.groups.map(group => group.id));
  const nextGroupIds = new Set(nextGroups.map(group => group.id));
  for (const [compiled, groups, stableGroups] of [
    [old, target.groups, nextGroupIds], [next, nextGroups, oldGroupIds]
  ] as const) {
    for (const group of groups) {
      if (stableGroups.has(group.id)) continue;
      const data = compiled.document;
      const groupElementId = compiled.statementMap?.elementIdByStatementIndex.get(group.statementIndex);
      const groupElement = data?.elements.find(element => element.id === groupElementId);
      // The runtime ordered evaluation may compute these capabilities. Do
      // not use static booleans to infer equality across a different owner.
      if (!groupElement || ["enabled", "visible"].some(parameter => {
        const key = propertyBindingOccurrenceKey(group.statementIndex, parameter);
        return compiled.propertyBindings?.has(key) || compiled.numericBindings?.has(key);
      })) return false;
    }
  }
  const before = effectiveDrawingModifierRuntimeById(old.document.elements, old.document.modifiers).get(target.elementId);
  const after = effectiveDrawingModifierRuntimeById(next.document.elements, next.document.modifiers).get(target.elementId);
  if (!before || !after ||
      JSON.stringify(before.activity) !== JSON.stringify(after.activity) ||
      before.resolution.visible.value !== after.resolution.visible.value) return false;
  const oldScope = old.sourceLexicalNamespace;
  const newScope = next.sourceLexicalNamespace;
  const oldLayer = oldScope?.layerMembershipsByStatementIndex.get(target.statementIndex);
  const newLayer = newScope?.layerMembershipsByStatementIndex.get(moved);
  if (oldLayer?.explicit !== newLayer?.explicit || (oldLayer?.explicit && oldLayer.layerIdentity !== newLayer?.layerIdentity)) return false;
  const authoredStyleIds = (compiled: CompiledDslDocument, index: number) =>
    compiled.sourceLexicalNamespace?.styleSelectorsByStatementIndex.get(index)?.map(selector => selector.declaration?.statementId ?? null) ?? [];
  return JSON.stringify(authoredStyleIds(old, target.statementIndex)) === JSON.stringify(authoredStyleIds(next, moved));
};

const occurrenceSignature = (item: DslSemanticOccurrence, from: number, to: number) =>
  JSON.stringify([item.kind, occurrenceKey(item), from, to]);

/** Whole indexed Source coverage: compare all non-path sites exactly; for
 * explicitly rewritten paths compare their terminal semantic identity and
 * allow only the namespace segments established by the candidate resolver. */
const occurrencesMatch = (
  before: readonly DslSemanticOccurrence[],
  after: readonly DslSemanticOccurrence[],
  rewritten: readonly PathSite[],
  projected: NonNullable<ReturnType<typeof projectMove>>
) => {
  const afterSitesByEnd = new Map<string, PathSite[]>();
  for (const site of pathSites(projected.candidate, after)) {
    const key = JSON.stringify([site.end, site.terminalIdentity]);
    const candidates = afterSitesByEnd.get(key) ?? [];
    candidates.push(site);
    afterSitesByEnd.set(key, candidates);
  }
  const rewrittenAfter: PathSite[] = [];
  for (const old of rewritten) {
    const end = projected.mapOffset(old.end);
    const matches = afterSitesByEnd.get(JSON.stringify([end, old.terminalIdentity]));
    if (matches?.length !== 1) return false;
    rewrittenAfter.push(matches[0]!);
  }
  const byStart = (sites: readonly PathSite[]) => [...sites].sort((a, b) => a.from - b.from);
  const beforeHidden = byStart(rewritten);
  const afterHidden = byStart(rewrittenAfter);
  const includes = (entry: DslSemanticOccurrence, hidden: readonly PathSite[]) => {
    if (entry.kind !== "reference" || hidden.length === 0 || entry.from < hidden[0]!.from) return true;
    let first = 0;
    let last = hidden.length;
    while (first + 1 < last) {
      const middle = Math.floor((first + last) / 2);
      if (hidden[middle]!.from <= entry.from) first = middle;
      else last = middle;
    }
    return entry.to > hidden[first]!.end;
  };
  const expected = new Set<string>();
  for (const entry of before) {
    if (!includes(entry, beforeHidden)) continue;
    const from = projected.mapOffset(entry.from);
    const to = projected.mapOffset(entry.to);
    if (from === null || to === null) return false;
    expected.add(occurrenceSignature(entry, from, to));
  }
  const actual = after.filter(entry => includes(entry, afterHidden));
  return expected.size === actual.length &&
    actual.every(entry => expected.has(occurrenceSignature(entry, entry.from, entry.to)));
};

type MoveProjection = NonNullable<ReturnType<typeof projectMove>>;

/** Rebase only proven, byte-identical physical source locations. Semantic
 * owner identity is compared separately; a coordinate shift is not a
 * change in the owner. */
const rebaseUntouchedSpan = (
  before: string, after: string, mapOffset: MoveProjection["mapOffset"], { from, to }: DslPhysicalSegment
): DslPhysicalSegment | null => {
  if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to) || from < 0 || from >= to || to > before.length) return null;
  const newFrom = mapOffset(from);
  const newTo = mapOffset(to);
  return newFrom !== null && newTo !== null && newFrom >= 0 && newTo <= after.length &&
    newTo - newFrom === to - from && before.slice(from, to) === after.slice(newFrom, newTo)
    ? { from: newFrom, to: newTo } : null;
};

const preservesOutputOwners = (before: CompiledDslDocument, projected: MoveProjection): boolean => {
  const oldData = before.document;
  const newData = projected.candidate.document;
  if (!oldData || !newData) return false;
  const remap = <Output extends { layers: OutputLayerReference[] }>(outputs: readonly Output[]): Output[] | null => {
    const mapped: Output[] = [];
    for (const output of outputs) {
      const layers: OutputLayerReference[] = [];
      for (const layer of output.layers) {
        const range = rebaseUntouchedSpan(before.spans.sourceMap.source, projected.candidateSource.normalizedSource,
          projected.mapOffset, { from: layer.sourceSpan.start, to: layer.sourceSpan.end });
        if (!range) return null;
        layers.push({ ...layer, sourceSpan: { start: range.from, end: range.to } });
      }
      mapped.push({ ...output, layers });
    }
    return mapped;
  };
  const prints = remap(oldData.printOutputs);
  const svgs = remap(oldData.svgOutputs);
  return prints !== null && svgs !== null &&
    JSON.stringify([oldData.layouts, prints, svgs]) === JSON.stringify([newData.layouts, newData.printOutputs, newData.svgOutputs]);
};

const diagnosticsForMove = (compiled: CompiledDslDocument) =>
  [...compiled.diagnostics, ...(compiled.bindingIssueDiagnostics ?? [])];

const physicalDiagnostic = (compiled: CompiledDslDocument, diagnostic: DslDiagnostic): DslPhysicalSpan | null => {
  if (diagnostic.physicalSpan) return diagnostic.physicalSpan;
  if (!diagnostic.logicalSpan || diagnostic.statementIndex === undefined) return null;
  const statement = compiled.statements[diagnostic.statementIndex];
  return statement ? exactPhysicalSpan(compiled.spans, statement, diagnostic.logicalSpan) : null;
};

/** Permit an existing diagnostic only outside the affected authored sites,
 * and preserve its owner, exact location, meaning, and related locations. */
const preservesDiagnostics = (
  old: CompiledDslDocument, projected: MoveProjection, affected: ReadonlySet<number>
): boolean => {
  const oldText = old.spans.sourceMap.source;
  const newText = projected.candidateSource.normalizedSource;
  const affectedLines = [...affected].flatMap(index => {
    const info = old.statementMap?.statements[index];
    if (!info) return [];
    // A non-block statement's structural range can be its opening line only.
    // Include its full authored continuation, and keep full container ranges.
    return [{ startLine: info.range.startLine, endLine: Math.max(info.endLine, info.range.endLine) }];
  });
  const oldStarts = lineOffsets(oldText.split("\n"));
  const touchesAffectedSite = (segment: DslPhysicalSegment) => affectedLines.some(range =>
    oldStarts[range.startLine - 1]! < segment.to &&
    (oldStarts[range.endLine] ?? oldText.length) > segment.from);
  const keys = (compiled: CompiledDslDocument, rebase: boolean): string[] | null => {
    const output: string[] = [];
    const spanKey = (span: DslPhysicalSpan | null | undefined) => {
      if (!span || span.sourceRevision !== compiled.spans.sourceMap.sourceRevision || !span.segments.length ||
          (rebase && span.segments.some(touchesAffectedSite))) return null;
      const ranges = span.segments.map(range => rebase
        ? rebaseUntouchedSpan(oldText, newText, projected.mapOffset, range)
        : rebaseUntouchedSpan(newText, newText, offset => offset, range));
      return ranges.every(Boolean) ? ranges : null;
    };
    for (const diagnostic of diagnosticsForMove(compiled)) {
      const physical = physicalDiagnostic(compiled, diagnostic);
      const span = spanKey(physical);
      if (!span) return null;
      const { statementIndex, relatedInformation, navigationTarget } = diagnostic;
      const owner = statementIndex === undefined ? null : compiled.statementMap?.statementIdByStatementIndex?.get(statementIndex);
      if (statementIndex !== undefined && !owner) return null;
      const related = relatedInformation?.map(info => ({
        message: info.message, presentation: info.presentation, span: spanKey(info.physicalSpan)
      }));
      if (related?.some(info => !info.span)) return null;
      const navigation = navigationTarget?.kind === "sourceSpan"
        ? { kind: navigationTarget.kind, span: spanKey(navigationTarget.physicalSpan) }
        : navigationTarget;
      if (navigation?.kind === "sourceSpan" && !navigation.span) return null;
      output.push(JSON.stringify([
        owner, span, diagnostic.severity, diagnostic.code, diagnostic.message, diagnostic.presentation,
        diagnostic.expectedType, diagnostic.actualType, diagnostic.bindingId, diagnostic.elementId,
        diagnostic.propertyKey, diagnostic.origin, diagnostic.exactSpanOnly, diagnostic.isolatedExtractPart,
        related, navigation
      ]));
    }
    return output.sort();
  };
  const before = keys(old, true);
  const after = keys(projected.candidate, false);
  return before !== null && after !== null && before.length === after.length &&
    before.every((key, index) => key === after[index]);
};

export type MoveElementRefusal = "stale" | "collision" | "source-boundary" | "reference" | "drawing-gate" | "dependent-operation" | "diagnostic";

export const planMoveElementReferenceProof = (
  source: SourceSnapshot,
  compiled: CompiledDslDocument,
  target: MoveElementSource,
  destinationId: string | null,
  onRefusal?: (reason: MoveElementRefusal) => void
) => {
  const reject = (reason: MoveElementRefusal): null => { onRefusal?.(reason); return null; };
  if (!cleanSource(source, compiled) ||
      compiled.statementMap?.statementIdByStatementIndex?.get(target.statementIndex) !== target.statementId ||
      compiled.statementMap?.elementIdByStatementIndex.get(target.statementIndex) !== target.elementId ||
      !queryMoveElementDestinations(compiled, target).some(destination => destination.id === destinationId)) return reject("stale");
  // Identical static edges cannot prove the order of an executed root program.
  // The ordinary Source planner deliberately does not simulate ordered execution.
  if (compiled.bindingVersions?.requiresExecutionOrdering) return reject("dependent-operation");
  const affectedStatements = new Set([target.statementIndex, ...target.groups.map(group => group.statementIndex)]);
  for (const edge of compiled.typedDependencyGraph?.edges ?? []) {
    if (edge.from.statementIndex === target.statementIndex) affectedStatements.add(edge.to.statementIndex);
    if (edge.to.statementIndex === target.statementIndex) affectedStatements.add(edge.from.statementIndex);
  }
  const affectedOwners = new Set([target.elementId, ...target.groups.flatMap(group => {
    const id = compiled.statementMap?.elementIdByStatementIndex.get(group.statementIndex);
    return id ? [id] : [];
  })]);
  const destinationIndex = destinationId === null ? undefined : compiled.statementMap?.statementIndexByStatementId?.get(destinationId);
  const namespaceBefore = compiled.sourceLexicalNamespace;
  const name = compiled.statements[target.statementIndex]?.name;
  const destinationScopeId = destinationIndex === undefined
    ? namespaceBefore?.scopeIndex.rootScopeId
    : [...namespaceBefore?.scopeIndex.scopes.values() ?? []]
      .find(scope => scope.kind === "group" && scope.openingStatementIndex === destinationIndex)?.id;
  if (!destinationScopeId || !name) return reject("source-boundary");
  const destinationDeclarations = namespaceBefore?.declarationsByScopeAndName.get(destinationScopeId)?.get(name) ?? [];
  if (sourceDeclarationsInNamespace(destinationDeclarations).length > 0) return reject("collision");
  if (destinationIndex !== undefined) {
    for (const index of [destinationIndex, ...(ordinaryGroups(compiled, destinationIndex) ?? []).map(group => group.statementIndex)]) {
      affectedStatements.add(index);
      const id = compiled.statementMap?.elementIdByStatementIndex.get(index);
      if (id) affectedOwners.add(id);
    }
  }
  if (compiled.typedDependencyGraph?.transformationPlans.some(plan =>
    plan.ownerIds.some(id => affectedOwners.has(id)))) return reject("dependent-operation");
  const before = provedMoveOccurrences(compiled);
  const provisional = projectMove(source, compiled, target, destinationId, [], true);
  const namespace = provisional?.candidate.sourceLexicalNamespace;
  if (!provisional || !namespace) return reject("source-boundary");
  const oldSites = pathSites(compiled, before);
  const declarationsById = new Map(namespace.allDeclarations.map(declaration => [declaration.statementId, declaration]));
  const rewritten: PathSite[] = [];
  const edits: PhysicalReplacement[] = [];
  for (const site of oldSites) {
    const useIndex = provisional.newStatementIndexByOld.get(site.statementIndex);
    if (useIndex === undefined) return reject("source-boundary");
    const samePath = resolveSourceLexicalPath(namespace, useIndex, site.path);
    if (samePath.kind === "resolved" && samePath.declaration.statementId === site.target.statementId) continue;
    const targetDeclaration = declarationsById.get(site.target.statementId);
    if (!targetDeclaration) return reject("reference");
    // Do not re-spell inside a nonordinary producer (Module, transform,
    // generated scope, or output); unproved impacted consumers block the plan.
    if (!ordinaryGroups(compiled, site.statementIndex) ||
        !["element", "typedDeclaration"].includes(compiled.statements[site.statementIndex]!.kind)) return reject("dependent-operation");
    const text = absolutePathTo(provisional.candidate, targetDeclaration);
    if (!text) return reject("reference");
    affectedStatements.add(site.statementIndex);
    affectedStatements.add(site.target.statementIndex);
    rewritten.push(site);
    edits.push({ from: site.from, to: site.end, text });
  }
  const projected = projectMove(source, compiled, target, destinationId, edits);
  if (!projected) return reject("reference");
  if (projected.candidate.bindingVersions?.requiresExecutionOrdering) return reject("dependent-operation");
  const moved = projected.candidate.statementMap?.statementIndexByStatementId?.get(target.statementId);
  if (moved === undefined || !inheritedPresentationMatches(compiled, projected.candidate, target, moved)) return reject("drawing-gate");
  const oldGraph = graphProof(compiled);
  const newGraph = graphProof(projected.candidate);
  if (!oldGraph || !newGraph || oldGraph.length !== newGraph.length || oldGraph.some((edge, index) => edge !== newGraph[index])) return reject("dependent-operation");
  if (!preservesOutputOwners(compiled, projected)) return reject("dependent-operation");
  if (!preservesDiagnostics(compiled, projected, affectedStatements)) return reject("diagnostic");
  const after = provedMoveOccurrences(projected.candidate);
  return occurrencesMatch(before, after, rewritten, projected) ? projected : reject("reference");
};
