import type { CadElement, ElementId } from "../types/geometry";
import type { CompiledDslDocument } from "./dslDocument";
import {
  isInsideGeneratedForGroup,
  isSupportedNamedGeometry,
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
import { createDslSemanticOccurrenceIndex, type DslSemanticOccurrenceIndex } from "./dslSemanticOccurrenceIndex";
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
  if (sourceMap.source !== source.normalizedSource || sourceMap.sourceRevision !== source.sourceRevision) return undefined;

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
  const transformations = (compiled?.statements ?? []).flatMap(statement => statement.kind === "transformation"
    ? statement.physicalSpan.segments.map(span => ({ statement, span })) : []);
  const transformationAt = rangeLookup(transformations, item => item.span);
  const recipes = new Map((compiled?.transformationRecipes ?? compiled?.document?.transformationRecipes ?? [])
    .map(recipe => [recipe.id, recipe]));
  const owners = compiled?.statementMap ? sourceOwnerByRuntimeElementId({
    statementMap: compiled.statementMap, moduleMaterialization: compiled.moduleMaterialization
  }) : new Map<ElementId, SourceOwner>();
  const uniqueByStatementId = new Map<string, ElementId | null>();
  for (const owner of owners.values()) {
    const prior = uniqueByStatementId.get(owner.sourceStatementId);
    uniqueByStatementId.set(owner.sourceStatementId, prior === undefined || prior === owner.runtimeElementId
      ? owner.runtimeElementId : null);
  }
  const elements = new Map(compiled?.document?.elements.filter(isSupportedNamedGeometry).map(element => [element.id, element]));
  const uniqueGeometry = new Map<ElementId, CadElement>();
  if (compiled) for (const [id, owner] of owners) {
    const unique = uniqueByStatementId.get(owner.sourceStatementId);
    if (unique && !isInsideGeneratedForGroup(compiled, owner)) {
      const element = elements.get(unique);
      if (element) uniqueGeometry.set(id, element);
    }
  }

  const declarationCandidates = new Map<string, Range | null>();
  for (const occurrence of index?.occurrences ?? []) {
    if (occurrence.kind !== "declaration") continue;
    const identity = occurrence.identity;
    const owner = identity.kind === "module" && identity.target.kind === "moduleSource"
      ? identity.target.statementId
      : identity.kind === "element" ? owners.get(identity.elementId)?.sourceStatementId : undefined;
    if (!owner) continue;
    const prior = declarationCandidates.get(owner);
    declarationCandidates.set(owner, prior === undefined || (prior?.from === occurrence.from && prior.to === occurrence.to)
      ? { from: occurrence.from, to: occurrence.to } : null);
  }
  const prepared = {
    occurrenceIndexAt: (position: number) => ({ occurrences: occurrencesAt(position), declarationsByIdentity }),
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
      return owner && uniqueGeometry.get(id)?.id === id ? declarationCandidates.get(owner.sourceStatementId) ?? null : null;
    },
    transformation: (position: number) => queryDslTransformationHoverTarget({ source, position, semantic, prepared }),
    computedRecord: (position: number) => queryDslComputedRecordHoverTarget({ source, position, semantic, prepared }),
    numericInput: (position: number) => queryDslNumericConstructionInputHoverTarget({ source, position, semantic }),
    localArgument: (position: number) => argumentsAt(position)[0] ?? null,
    moduleExportDocumentation: (position: number) =>
      queryDslModuleExportDocumentationHoverTarget({ source, position, semantic, prepared }),
    placeMirror: (position: number) => queryDslPlaceMirrorHoverTarget({ source, position, projectionAt }),
    themeRole: (position: number) => rolesAt(position).find(role => position < role.range.to),
    referenceNameBuiltin: (position: number) => builtinsAt(position)[0] ?? null
  };
};

export type DslHoverQueryView = NonNullable<ReturnType<typeof createDslHoverQueryView>>;
