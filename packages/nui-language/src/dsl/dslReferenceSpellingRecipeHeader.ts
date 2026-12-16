import { selectDslCaretTarget } from "./dslCaretTarget";
import { exactPhysicalSpan } from "./dslDiagnosticSpan";
import type { CompiledDslDocument } from "./dslDocument";
import { parseDslAuthoredTransformationTarget, parseDslSourceReference, type DslReferencePath } from "./dslReferenceTokens";
import type { DslStatement } from "./dslTypes";
import type { SourceSnapshot } from "./logicalStatementSourceMap";
import { resolveSourceLexicalPathSegments } from "./sourceLexicalNamespaceIndex";
import type { PointAnchor } from "../types/geometry";
import { transformationPrefixName } from "./transformationRecipes";

const rootGroupRecipe = (compiled: CompiledDslDocument, use: Extract<DslStatement, { kind: "transformation" }>, useIndex: number) => {
  const map = compiled.statementMap;
  const scopes = compiled.sourceLexicalNamespace?.scopeIndex;
  const scopeId = scopes?.scopeOfStatement.get(useIndex);
  if (!map || !scopes || !scopeId || scopes.scopes.get(scopeId)?.kind !== "group") return null;
  for (let id = scopeId; id !== scopes.rootScopeId;) {
    const scope = scopes.scopes.get(id);
    if (scope?.kind !== "group" || !scope.parentId) return null;
    id = scope.parentId;
  }
  const id = map.statementIdByStatementIndex?.get(useIndex);
  const recipe = compiled.sourceTransformationSpelling?.recipesByStatementIndex.get(useIndex);
  if (!id || map.statementIndexByStatementId?.get(id) !== useIndex ||
      recipe?.sourceStatementIndex !== useIndex || recipe.sourceStatementId !== id || recipe.id !== id ||
      recipe.construction !== use.construction || recipe.operation.kind !== use.construction || !recipe.enabled ||
      recipe.recipeOwnerPath.length || use.stageName !== null || recipe.stageName !== transformationPrefixName(useIndex) ||
      recipe.runtimeSourceOrder !== undefined || recipe.runtimeInstancePath !== undefined) return null;
  return { recipe, scopeId };
};

/** Use the actual authored recipe and the selected direct header target. The
 * source-order checkpoint and target stage are not part of the path edit. */
export const rootSimpleRecipeHeaderSpellingSiteAt = (
  source: SourceSnapshot, compiled: CompiledDslDocument, use: DslStatement, useIndex: number, caret: number
) => {
  const map = compiled.statementMap;
  const namespace = compiled.sourceLexicalNamespace;
  if (use.kind !== "transformation" || use.sourceRevision !== source.sourceRevision ||
      !compiled.document || compiled.moduleRuntimeContext || !namespace || !map ||
      map.sourceRevision !== source.sourceRevision) return null;
  const oneOrTwo = use.construction === "move" || use.construction === "mirrorMove";
  const endpointOperation = use.construction === "extend" || use.construction === "edge";
  if (oneOrTwo ? use.targets.length !== 1 && use.targets.length !== 2
    : use.targets.length !== (use.construction === "edge" ? 2 : 1)) return null;
  const sites = use.targets.flatMap((authored, ordinal) => {
    const physical = exactPhysicalSpan(compiled.spans, use, authored.span);
    const span = physical?.segments[0];
    if (!span || physical?.sourceRevision !== source.sourceRevision || physical.segments.length !== 1 ||
        source.normalizedSource.slice(span.from, span.to) !== authored.source) return [];
    const parsed = endpointOperation
      ? parseDslAuthoredTransformationTarget(authored.source)
      : (() => {
          const ordinary = parseDslSourceReference(authored.source);
          return ordinary.kind === "valid" ? ordinary.reference : null;
        })();
    if (!parsed || parsed.occurrenceIndex !== null || parsed.pathRange.start !== 0) return [];
    const endpoint = parsed.property;
    if (endpointOperation ? endpoint !== "start" && endpoint !== "end"
      : endpoint !== null || parsed.pathText !== authored.source) return [];
    if (endpoint && authored.source.slice(parsed.pathRange.end) !== `#${endpoint}`) return [];
    const pathSpan = { from: span.from, to: span.from + parsed.pathRange.end };
    return [{ span: pathSpan, endpoint, reference: parsed, ordinal }];
  });
  if (sites.length !== use.targets.length) return null;
  const selected = selectDslCaretTarget(sites, caret, source.normalizedSource.length);
  if (!selected) return null;
  const { span: range, reference, ordinal } = selected;
  const selectedRecipe = rootGroupRecipe(compiled, use, useIndex);
  if (!selectedRecipe) return null;
  const { recipe, scopeId: useScope } = selectedRecipe;
  if (recipe.targets.length !== use.targets.length ||
      new Set(recipe.targets.map(target => target.ownerId)).size !== use.targets.length ||
      !recipe.targets.every((target, index) => target.source === use.targets[index]?.source &&
        target.stagePath.length === 0 && target.occurrenceIndex === undefined &&
        target.endpointKey === (sites[index]?.endpoint ?? undefined))) return null;
  const target = recipe.targets[ordinal]!;
  const proof = resolveSourceLexicalPathSegments(namespace, useIndex, reference.path);
  const declaration = proof.segments.at(-1);
  if (proof.lookup.kind !== "resolved" || declaration?.kind !== "geometry" ||
      declaration.statement.kind !== "element" || declaration.statement.category !== "line" ||
      declaration.statement.construction !== "segment" || declaration.statement.extractPart ||
      declaration.scopeId !== useScope || declaration.statementIndex >= useIndex ||
      map.statementIndexByStatementId?.get(declaration.statementId) !== declaration.statementIndex ||
      map.elementIdByStatementIndex.get(declaration.statementIndex) !== target.ownerId ||
      map.byElementId.get(target.ownerId)?.statementIndex !== declaration.statementIndex ||
      compiled.sourceElementsByStatementIndex.get(declaration.statementIndex)?.id !== target.ownerId) return null;
  return { reference, range, declaration, terminalNamespace: undefined };
};


/** Point-reference arguments use the actual recipe anchor, not a point
 * inferred from the affected drawable or from an equal coordinate. */
export const rootRecipeNamedPointSpellingSiteAt = (
  source: SourceSnapshot, compiled: CompiledDslDocument, use: DslStatement, useIndex: number, caret: number
) => {
  const map = compiled.statementMap;
  const namespace = compiled.sourceLexicalNamespace;
  if (use.kind !== "transformation" || use.sourceRevision !== source.sourceRevision ||
      (use.construction !== "extend" && use.construction !== "move" && use.construction !== "mirrorMove") ||
      !compiled.document || compiled.moduleRuntimeContext || !namespace || map?.sourceRevision !== source.sourceRevision) return null;
  const selected = rootGroupRecipe(compiled, use, useIndex);
  if (!selected) return null;
  const { recipe, scopeId } = selected;
  if (recipe.targets.length !== use.targets.length || !recipe.targets.length ||
      recipe.targets.some((target, ordinal) => !target.ownerId || target.source !== use.targets[ordinal]?.source ||
        target.occurrenceIndex !== undefined || target.stagePath.length)) return null;
  const op = recipe.operation;
  const slots: readonly (readonly [string, PointAnchor])[] = op.kind === "extend" ? [["to", op.point]]
    : op.kind === "move" ? [["from", op.startPoint], ["to", op.endPoint]]
    : op.kind === "mirrorMove" ? [["axis1", op.axisPoint1], ["axis2", op.axisPoint2]] : [];
  const candidates = slots.flatMap(([key, anchor]) => {
    if (anchor.mode !== "reference") return [];
    const attrs = use.attrs.filter(attr => attr.key === key);
    if (attrs.length !== 1) return [];
    const attr = attrs[0]!;
    const physical = exactPhysicalSpan(compiled.spans, use, { start: attr.valueStart, end: attr.valueEnd });
    const range = physical?.segments[0];
    if (!range || physical?.sourceRevision !== source.sourceRevision || physical.segments.length !== 1 ||
        source.normalizedSource.slice(range.from, range.to) !== attr.value) return [];
    const parsed = parseDslSourceReference(attr.value);
    if (parsed.kind !== "valid" || parsed.reference.property !== null || parsed.reference.occurrenceIndex !== null ||
        parsed.reference.pathText !== attr.value) return [];
    return [{ span: range, reference: parsed.reference, pointId: anchor.pointId }];
  });
  const hit = selectDslCaretTarget(candidates, caret, source.normalizedSource.length);
  if (!hit) return null;
  const { span: range, reference, pointId } = hit;
  const lookup = (path: DslReferencePath) => resolveSourceLexicalPathSegments(namespace, useIndex, path);
  const proof = lookup(reference.path);
  const declaration = proof.segments.at(-1);
  if (proof.lookup.kind !== "resolved" || declaration?.kind !== "geometry" ||
      declaration.scopeId !== scopeId || declaration.statementIndex >= useIndex ||
      declaration.statement.kind !== "element" || declaration.statement.type !== "freePoint" ||
      declaration.statement.extractPart ||
      map.statementIdByStatementIndex?.get(declaration.statementIndex) !== declaration.statementId ||
      map.statementIndexByStatementId?.get(declaration.statementId) !== declaration.statementIndex ||
      map.elementIdByStatementIndex.get(declaration.statementIndex) !== pointId ||
      map.byElementId.get(pointId)?.statementIndex !== declaration.statementIndex ||
      compiled.sourceElementsByStatementIndex.get(declaration.statementIndex)?.id !== pointId) return null;
  const candidateProof = (candidate: DslReferencePath) => {
    if (candidate.absolute && source.normalizedSource[range.from - 1] === ":") return false;
    const next = lookup(candidate);
    return next.lookup.kind === "resolved" && next.lookup.declaration === declaration;
  };
  return { reference, range, declaration, terminalNamespace: undefined, candidateProof };
};
