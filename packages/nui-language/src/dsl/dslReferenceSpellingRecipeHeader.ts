import { selectDslCaretTarget } from "./dslCaretTarget";
import { exactPhysicalSpan } from "./dslDiagnosticSpan";
import type { CompiledDslDocument } from "./dslDocument";
import { parseDslSourceReference } from "./dslReferenceTokens";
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
  if (use.kind !== "transformation" || (use.construction !== "reverse" && use.construction !== "move") ||
      (use.construction === "reverse" ? use.targets.length !== 1 : use.targets.length !== 2) ||
      use.sourceRevision !== source.sourceRevision || !compiled.document || compiled.moduleRuntimeContext ||
      !namespace || !map || map.sourceRevision !== source.sourceRevision) return null;
  const selected = selectDslCaretTarget(use.targets.flatMap((authored, ordinal) => {
    const physical = exactPhysicalSpan(compiled.spans, use, authored.span);
    const span = physical?.segments[0];
    return span && physical?.sourceRevision === source.sourceRevision && physical.segments.length === 1 &&
      source.normalizedSource.slice(span.from, span.to) === authored.source ? [{ span, authored, ordinal }] : [];
  }), caret, source.normalizedSource.length);
  if (!selected) return null;
  const { span: range, authored, ordinal } = selected;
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
        target.stagePath.length === 0 && target.occurrenceIndex === undefined && target.endpointKey === undefined)) return null;
  const target = recipe.targets[ordinal]!;
  const reference = parseDslSourceReference(authored.source);
  if (reference.kind !== "valid" || reference.reference.pathText !== authored.source ||
      reference.reference.occurrenceIndex !== null || reference.reference.property !== null) return null;
  const proof = resolveSourceLexicalPathSegments(namespace, useIndex, reference.reference.path);
  const declaration = proof.segments.at(-1);
  if (proof.lookup.kind !== "resolved" || declaration?.kind !== "geometry" ||
      declaration.statement.kind !== "element" || declaration.statement.category !== "line" ||
      declaration.statement.construction !== "segment" || declaration.statement.extractPart ||
      declaration.scopeId !== useScope || declaration.statementIndex >= useIndex ||
      map.statementIndexByStatementId?.get(declaration.statementId) !== declaration.statementIndex ||
      map.elementIdByStatementIndex.get(declaration.statementIndex) !== target.ownerId ||
      map.byElementId.get(target.ownerId)?.statementIndex !== declaration.statementIndex ||
      compiled.sourceElementsByStatementIndex.get(declaration.statementIndex)?.id !== target.ownerId) return null;
  return { reference: reference.reference, range, declaration, terminalNamespace: undefined };
};
