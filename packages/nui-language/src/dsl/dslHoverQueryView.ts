import { moduleLanguageDocumentationAuthority } from "./moduleLanguageAuthority";
import type { CadElement, ElementId } from "../types/geometry";
import type { CompiledDslDocument } from "./dslDocument";
import {
  isInsideGeneratedForGroup,
  isSupportedNamedGeometry,
  moduleDocumentationForHoverOccurrence,
  queryDslComputedRecordHoverTarget,
  queryDslGeometryHoverTarget,
  queryDslLocalArgumentHoverTarget,
  queryDslModuleExportDocumentationHoverTarget,
  queryDslNumericConstructionInputHoverTarget,
  queryDslPlaceMirrorHoverTarget,
  queryDslReferenceNameBuiltinHoverTarget,
  queryDslTransformationHoverTarget,
  type DslHoverSemanticSnapshot
} from "./dslHoverQuery";
import { createDslSemanticOccurrenceIndex, dslSemanticIdentityKey, dslSemanticReferenceOccurrenceAt, type DslSemanticOccurrenceIndex } from "./dslSemanticOccurrenceIndex";
import { queryDslThemeRoleColors } from "./dslThemeRoleColorQuery";
import type { SourceSnapshot } from "./logicalStatementSourceMap";
import { sourceOwnerByRuntimeElementId, type SourceOwner } from "./sourceOwnership";
import type { StatementProjectionAt } from "./dslStatementProjection";

type Range = { from: number; to: number };
type Entry<T> = Range & { value: T; ordinal: number };
type Node<T> = {
  center: number;
  starts: readonly Entry<T>[];
  ends: readonly Entry<T>[];
  left: Node<T> | null;
  right: Node<T> | null;
};

/** Index the already-resolved spans once. At query time visit only one
 * branch and the intervals containing the pointer, preserving source order. */
const rangeLookup = <T>(items: readonly T[], span: (item: T) => Range) => {
  const build = (sorted: readonly Entry<T>[]): Node<T> | null => {
    if (!sorted.length) return null;
    const center = sorted[Math.floor(sorted.length / 2)]!.from;
    const left: Entry<T>[] = [];
    const right: Entry<T>[] = [];
    const starts: Entry<T>[] = [];
    for (const item of sorted) {
      if (item.to < center) left.push(item);
      else if (item.from > center) right.push(item);
      else starts.push(item);
    }
    return { center, starts, ends: [...starts].sort((a, b) => b.to - a.to),
      left: build(left), right: build(right) };
  };
  const tree = build(items.map((value, ordinal) => ({ ...span(value), value, ordinal }))
    .filter(item => item.from <= item.to).sort((a, b) => a.from - b.from));
  return (position: number): T[] => {
    const hits: Entry<T>[] = [];
    let node = tree;
    while (node) {
      const before = position <= node.center;
      for (const item of before ? node.starts : node.ends) {
        if (before ? item.from > position : item.to < position) break;
        hits.push(item);
      }
      if (position === node.center) break;
      node = before ? node.left : node.right;
    }
    return hits.sort((a, b) => a.ordinal - b.ordinal).map(({ value }) => value);
  };
};

const contains = (range: Range, inner: Range): boolean => range.from <= inner.from && inner.to <= range.to;

export const createDslHoverQueryView = (
  source: SourceSnapshot,
  artifact: CompiledDslDocument,
  semantic?: DslHoverSemanticSnapshot
) => {
  const { sourceMap } = artifact.spans;
  if (sourceMap.source !== source.normalizedSource || sourceMap.sourceRevision !== source.sourceRevision ||
      source.normalizedSource.includes("\r")) return undefined;

  // The semantic compiler snapshot may be unavailable for a partial or
  // erroneous buffer. The exact artifact still proves static syntax help.
  const compiled = semantic?.compiled;
  const statements = artifact.statements.map((statement, statementIndex) => ({ statement, statementIndex }));
  const statementAt = rangeLookup(statements, ({ statement }) => statement.documentRange);
  const projectionAt: StatementProjectionAt = position => {
    const match = statementAt(position)[0];
    return { ok: true, value: match ? {
      snapshot: source,
      parsed: { sourceMap, statements: artifact.statements, diagnostics: artifact.diagnostics },
      statement: match.statement,
      statementIndex: match.statementIndex,
      logicalStatement: artifact.spans.logicalStatementByRangeFrom.get(match.statement.documentRange.from) ?? null
    } : null };
  };

  const index = compiled ? createDslSemanticOccurrenceIndex(compiled, semantic?.bindingAnalysis) : undefined;
  const occurrencesAt = rangeLookup(index?.occurrences ?? [], occurrence => occurrence);
  const declarationsByIdentity: DslSemanticOccurrenceIndex["declarationsByIdentity"] = index?.declarationsByIdentity ?? new Map();
  const occurrenceIndexAt = (position: number) => ({ occurrences: occurrencesAt(position), declarationsByIdentity });
  // Inclusive pointer hits can change only at a start or one unit after an
  // end. Resolve ambiguous shorthand at those boundaries, through the same
  // semantic helper, so Hover itself never scans Module statements.
  const boundaries = [...new Set(index?.occurrences.flatMap(({ from, to }) => [from, to + 1]) ?? [])]
    .sort((a, b) => a - b);
  const pointerGeometries = rangeLookup(compiled ? boundaries.flatMap((from, i) => {
    const subset = occurrenceIndexAt(from);
    if (!subset.occurrences.some(occurrence => occurrence.identity.kind === "element")) return [];
    const occurrence = dslSemanticReferenceOccurrenceAt(compiled, subset, from);
    const to = (boundaries[i + 1] ?? from + 1) - 1;
    return occurrence?.identity.kind === "element" ? [{ from, to, occurrence }] : [];
  }) : [], entry => entry);
  const transformations = (compiled?.statements ?? []).flatMap(statement => statement.kind === "transformation"
    ? statement.physicalSpan.segments.map(span => ({ statement, span })) : []);
  const transformationAt = rangeLookup(transformations, item => item.span);
  const recipes = new Map((compiled?.transformationRecipes ?? compiled?.document?.transformationRecipes ?? [])
    .map(recipe => [recipe.id, recipe]));
  const owners = compiled?.statementMap ? sourceOwnerByRuntimeElementId({
    ...compiled, statementMap: compiled.statementMap
  }) : new Map<ElementId, SourceOwner>();
  const ownerKey = (owner: SourceOwner) => JSON.stringify([owner.sourceDocumentId ?? null, owner.sourceStatementId]);
  const uniqueByStatementId = new Map<string, ElementId | null>();
  for (const owner of owners.values()) {
    const key = ownerKey(owner);
    const prior = uniqueByStatementId.get(key);
    uniqueByStatementId.set(key, prior === undefined || prior === owner.runtimeElementId
      ? owner.runtimeElementId : null);
  }
  const elements = new Map(compiled?.document?.elements.filter(isSupportedNamedGeometry).map(element => [element.id, element]));
  const uniqueGeometry = new Map<ElementId, CadElement>();
  if (compiled) for (const [id, owner] of owners) {
    const unique = uniqueByStatementId.get(ownerKey(owner));
    if (unique && !isInsideGeneratedForGroup(compiled, owner)) {
      const element = elements.get(unique);
      if (element) uniqueGeometry.set(id, element);
    }
  }

  const declarationCandidates = new Map<string, Range | null>();
  for (const occurrence of index?.occurrences ?? []) {
    if (occurrence.kind !== "declaration") continue;
    const identity = occurrence.identity;
    const owner = identity.kind === "element" ? owners.get(identity.elementId) : undefined;
    const rootId = compiled?.moduleRuntimeContext?.rootDocumentId;
    const key = identity.kind === "module" && identity.target.kind === "moduleSource"
      ? JSON.stringify([identity.target.documentId ?? null, identity.target.statementId])
      : owner && (!owner.sourceDocumentId || owner.sourceDocumentId === rootId) ? ownerKey(owner) : undefined;
    if (!key) continue;
    const prior = declarationCandidates.get(key);
    declarationCandidates.set(key, prior === undefined || (prior?.from === occurrence.from && prior.to === occurrence.to)
      ? { from: occurrence.from, to: occurrence.to } : null);
  }
  const documentation = new Map<string, ReturnType<typeof moduleDocumentationForHoverOccurrence>>();
  const documentationAuthority=compiled?moduleLanguageDocumentationAuthority(compiled):undefined;
  if (compiled) for (const occurrence of index?.occurrences ?? []) {
    if (occurrence.identity.kind !== "module" || occurrence.identity.target.kind !== "moduleExportSlot") continue;
    const key = dslSemanticIdentityKey(occurrence.identity);
    if (!documentation.has(key)) documentation.set(key, moduleDocumentationForHoverOccurrence(source, compiled, occurrence,documentationAuthority));
  }
  const prepared = {
    normalizedSource: source,
    moduleDocumentationFor: (occurrence: DslSemanticOccurrenceIndex["occurrences"][number]) =>
      occurrence.identity.kind === "module" && occurrence.identity.target.kind === "moduleExportSlot"
        ? documentation.get(dslSemanticIdentityKey(occurrence.identity)) ?? null : null,
    occurrenceIndexAt,
    geometryOccurrenceAt: (position: number) => pointerGeometries(position)[0]?.occurrence ?? null,
    uniqueGeometryFor: (id: ElementId) => uniqueGeometry.get(id),
    transformationStatementFor: (range: Range) => transformationAt(range.from)
      .find(({ span }) => contains(span, range))?.statement,
    transformationRecipeFor: (id: string) => recipes.get(id)
  };

  const rolesAt = rangeLookup(queryDslThemeRoleColors({ source, semantic }), role => role.range);
  const argumentRows = semantic ? [...source.normalizedSource.matchAll(/\.[A-Za-z_][A-Za-z0-9_]*/g)].flatMap(match => {
    const position = match.index + 1;
    const result = queryDslLocalArgumentHoverTarget({ source, semantic, position, projectionAt });
    return result ? [result] : [];
  }) : [];
  const argumentsAt = rangeLookup(argumentRows, result => result.range);
  const builtinRows = [...source.normalizedSource.matchAll(/\b(?:nameOf|sourceName)\b/g)].flatMap(match => {
    const result = queryDslReferenceNameBuiltinHoverTarget({ source, position: match.index,
      semantic: { sourceRevision: source.sourceRevision, compiled: artifact } });
    return result ? [result] : [];
  });
  const builtinsAt = rangeLookup(builtinRows, result => result.range);

  return {
    source, artifact,
    hasImports: artifact.statements.some(statement => statement.kind === "import"),
    geometry: (position: number) => queryDslGeometryHoverTarget({ source, position, semantic, prepared }),
    geometryElement: (id: ElementId) => elements.get(id),
    declarationRange: (id: ElementId) => {
      const owner = owners.get(id);
      return owner && (!owner.sourceDocumentId || owner.sourceDocumentId === compiled?.moduleRuntimeContext?.rootDocumentId) &&
        uniqueGeometry.get(id)?.id === id ? declarationCandidates.get(ownerKey(owner)) ?? null : null;
    },
    transformation: (position: number) => queryDslTransformationHoverTarget({ source, position, semantic, prepared }),
    computedRecord: (position: number) => queryDslComputedRecordHoverTarget({ source, position, semantic, prepared }),
    numericInput: (position: number) => queryDslNumericConstructionInputHoverTarget({ source, position, semantic, prepared }),
    localArgument: (position: number) => argumentsAt(position)[0] ?? null,
    moduleExportDocumentation: (position: number) =>
      queryDslModuleExportDocumentationHoverTarget({ source, position, semantic, prepared }),
    placeMirror: (position: number) => queryDslPlaceMirrorHoverTarget({ source, position, projectionAt }),
    themeRole: (position: number) => rolesAt(position).find(role => position < role.range.to),
    referenceNameBuiltin: (position: number) => builtinsAt(position)[0] ?? null
  };
};

export type DslHoverQueryView = NonNullable<ReturnType<typeof createDslHoverQueryView>>;
