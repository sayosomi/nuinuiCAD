import { selectDslCaretTarget } from "./dslCaretTarget";
import { exactPhysicalSpan } from "./dslDiagnosticSpan";
import type { CompiledDslDocument } from "./dslDocument";
import { parseDslAuthoredTransformationTarget, parseDslSourceReference } from "./dslReferenceTokens";
import type { DslStatement } from "./dslTypes";
import type { SourceSnapshot } from "./logicalStatementSourceMap";
import { resolveSourceLexicalPathSegments } from "./sourceLexicalNamespaceIndex";
import { transformationPrefixName } from "./transformationRecipes";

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
  const paired = use.construction === "move" || use.construction === "edge" || use.construction === "mirrorMove";
  const endpointOperation = use.construction === "extend" || use.construction === "edge";
  if (use.targets.length !== (paired ? 2 : 1)) return null;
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
  const useScope = namespace.scopeIndex.scopeOfStatement.get(useIndex);
  if (!useScope || namespace.scopeIndex.scopes.get(useScope)?.kind !== "group") return null;
  for (let scopeId = useScope; scopeId !== namespace.scopeIndex.rootScopeId;) {
    const scope = namespace.scopeIndex.scopes.get(scopeId);
    if (scope?.kind !== "group" || !scope.parentId) return null;
    scopeId = scope.parentId;
  }

  const id = map.statementIdByStatementIndex?.get(useIndex);
  const recipe = compiled.sourceTransformationSpelling?.recipesByStatementIndex.get(useIndex);
  if (!id || map.statementIndexByStatementId?.get(id) !== useIndex ||
      recipe?.sourceStatementIndex !== useIndex || recipe.sourceStatementId !== id || recipe.id !== id ||
      recipe.construction !== use.construction || recipe.operation.kind !== use.construction || !recipe.enabled ||
      recipe.recipeOwnerPath.length || use.stageName !== null || recipe.stageName !== transformationPrefixName(useIndex) ||
      recipe.runtimeSourceOrder !== undefined || recipe.runtimeInstancePath !== undefined ||
      recipe.targets.length !== use.targets.length ||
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
