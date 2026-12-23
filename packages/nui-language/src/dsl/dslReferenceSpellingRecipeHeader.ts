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
  if (!map || !scopes || !scopeId || scopes.scopes.get(scopeId)?.kind !== "namespace") return null;
  for (let id = scopeId; id !== scopes.rootScopeId;) {
    const scope = scopes.scopes.get(id);
    if (scope?.kind !== "namespace" || !scope.parentId) return null;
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


/** The selected generated recipe header either keeps its bulk role or
 * keeps one literal occurrence. Runtime-expanded recipes are not source. */
export const rootGeneratedRecipeHeaderSpellingSiteAt = (
  source: SourceSnapshot, compiled: CompiledDslDocument, use: DslStatement, useIndex: number, caret: number
) => {
  const map = compiled.statementMap;
  const namespace = compiled.sourceLexicalNamespace;
  if (use.kind !== "transformation" ||
      (use.construction !== "reverse" && use.construction !== "move" && use.construction !== "mirrorMove" && use.construction !== "extend" && use.construction !== "edge") ||
      use.stageName !== null || use.sourceRevision !== source.sourceRevision || map?.sourceRevision !== source.sourceRevision ||
      !namespace || !compiled.document || compiled.moduleRuntimeContext) return null;
  const targetCount = use.targets.length;
  const allowsPair = use.construction === "move" || use.construction === "mirrorMove";
  if (allowsPair ? targetCount !== 1 && targetCount !== 2
    : targetCount !== (use.construction === "edge" ? 2 : 1)) return null;
  const scopes = namespace.scopeIndex;
  const useScope = scopes.scopeOfStatement.get(useIndex);
  const group = useScope ? scopes.scopes.get(useScope) : undefined;
  const loop = group?.parentId ? scopes.scopes.get(group.parentId) : undefined;
  if (group?.kind !== "namespace" || loop?.kind !== "forGroup" || loop.parentId !== scopes.rootScopeId ||
      loop.openingStatementIndex === null) return null;
  const header = compiled.statements[loop.openingStatementIndex];
  const loopElement = compiled.sourceElementsByStatementIndex.get(loop.openingStatementIndex);
  if (header?.kind !== "element" || header.type !== "forGroup" || header.forSource !== undefined ||
      header.forCarries?.length || loopElement?.type !== "forGroup") return null;
  const id = map.statementIdByStatementIndex?.get(useIndex);
  const recipe = compiled.sourceTransformationSpelling?.recipesByStatementIndex.get(useIndex);
  if (!id || map.statementIndexByStatementId?.get(id) !== useIndex || recipe?.id !== id ||
      recipe.sourceStatementId !== id || recipe.sourceStatementIndex !== useIndex || recipe.construction !== use.construction ||
      recipe.operation.kind !== use.construction || !recipe.enabled || recipe.recipeOwnerPath.length ||
      recipe.stageName !== transformationPrefixName(useIndex) || recipe.runtimeSourceOrder !== undefined ||
      recipe.runtimeInstancePath !== undefined || recipe.targets.length !== use.targets.length ||
      new Set(recipe.targets.map(target => target.ownerId)).size !== recipe.targets.length) return null;
  const resolve = (path: DslReferencePath) => {
    if (path.absolute) return null;
    const found = resolveSourceLexicalPathSegments(namespace, useIndex, path);
    return found.lookup.kind === "resolved" ? found.lookup.declaration : null;
  };
  const sites = [];
  for (const [ordinal, authored] of use.targets.entries()) {
    const endpointOperation = use.construction === "extend" || use.construction === "edge";
    const read = parseDslSourceReference(authored.source);
    const parsed = endpointOperation ? parseDslAuthoredTransformationTarget(authored.source)
      : read.kind === "valid" ? read.reference : null;
    if (!parsed || parsed.path.absolute || parsed.pathRange.start !== 0) return null;
    const endpoint = parsed.property;
    if (use.construction === "edge" && endpoint !== (ordinal === 0 ? "end" : "start")) return null;
    if (use.construction === "extend" && endpoint !== "start" && endpoint !== "end") return null;
    if (!endpointOperation && endpoint !== null) return null;
    if ((endpointOperation || targetCount === 2) && parsed.occurrenceIndex === null) return null;
    const selector = parsed.occurrenceIndex;
    if (selector !== null) {
      if (!/^\d+$/u.test(selector) || authored.source.slice(parsed.pathRange.end) !== `[${selector}]${endpoint ? `#${endpoint}` : ""}` ||
          !Number.isSafeInteger(Number(selector)) || typeof loopElement.min !== "number" ||
          typeof loopElement.max !== "number" || typeof loopElement.step !== "number" || loopElement.step <= 0 ||
          loopElement.min + Number(selector) * loopElement.step > loopElement.max) return null;
      for (const key of ["min", "max", "step"] as const) {
        const value = header.attrs.find(attribute => attribute.key === key)?.value;
        if (!value || !/^-?\d+$/u.test(value) || Number(value) !== loopElement[key]) return null;
      }
    } else if (parsed.pathText !== authored.source) return null;
    const target = recipe.targets[ordinal]!;
    if (target.source !== authored.source || target.stagePath.length ||
        target.endpointKey !== (endpoint ?? undefined) || target.occurrenceIndex !== (selector ?? undefined)) return null;
    const declaration = resolve(parsed.path);
    if (declaration?.kind !== "geometry" || declaration.scopeId !== useScope ||
        declaration.statement.kind !== "element" || declaration.statement.category !== "line" ||
        declaration.statement.construction !== "segment" || declaration.statement.extractPart ||
        declaration.statementIndex >= useIndex || map.statementIndexByStatementId?.get(declaration.statementId) !== declaration.statementIndex ||
        map.elementIdByStatementIndex.get(declaration.statementIndex) !== target.ownerId ||
        compiled.sourceElementsByStatementIndex.get(declaration.statementIndex)?.id !== target.ownerId) return null;
    const physical = exactPhysicalSpan(compiled.spans, use, authored.span);
    const whole = physical?.segments[0];
    if (!whole || physical?.sourceRevision !== source.sourceRevision || physical.segments.length !== 1 ||
        source.normalizedSource.slice(whole.from, whole.to) !== authored.source) return null;
    sites.push({ span: { from: whole.from, to: whole.from + parsed.pathRange.end }, reference: parsed, declaration });
  }
  const selected = selectDslCaretTarget(sites, caret, source.normalizedSource.length);
  if (!selected) return null;
  return { reference: selected.reference, range: selected.span, declaration: selected.declaration,
    closedScopeId: loop.id, terminalNamespace: undefined,
    candidateProof: (path: DslReferencePath) => resolve(path) === selected.declaration };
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
  const slots: readonly (readonly [string, PointAnchor | undefined])[] = op.kind === "extend" ? [["to", op.point]]
    : op.kind === "move" ? [["from", op.startPoint], ["to", op.endPoint]]
    : op.kind === "mirrorMove" ? [["axis1", op.axisPoint1], ["axis2", op.axisPoint2]] : [];
  const candidates = slots.flatMap(([key, anchor]) => {
    if (anchor?.mode !== "reference") return [];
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
