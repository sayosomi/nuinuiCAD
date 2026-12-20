import type { CompiledDslDocument } from "@nuinuicad/nui-language";
import { geometryValueOccurrenceKey, sourceOwnerForRuntimeElementId } from "@nuinuicad/nui-language";
import type { DslDiagnostic } from "@nuinuicad/nui-language";
import type { TransformationRecipe } from "@nuinuicad/nui-language";
import type {
  DependencyError,
  ElementId,
  ForGroupGeneratedRow,
  GeometryValueEvaluationError
} from "../types/geometry";

type RuntimeDrawableDiagnostic = DslDiagnostic & {
  origin: "runtime";
  elementId: ElementId;
};

type RuntimeGeometryValueDiagnostic = DslDiagnostic & {
  origin: "runtime";
  elementId?: never;
  bindingId?: never;
  physicalSpan: NonNullable<DslDiagnostic["physicalSpan"]>;
  exactSpanOnly: true;
  navigationTarget: { kind: "sourceSpan"; physicalSpan: NonNullable<DslDiagnostic["physicalSpan"]> };
};

type RuntimeTransformationDiagnostic = DslDiagnostic & {
  origin: "runtime";
  elementId?: never;
  bindingId?: never;
  statementIndex: number;
  physicalSpan: NonNullable<DslDiagnostic["physicalSpan"]>;
  exactSpanOnly: true;
  navigationTarget: { kind: "sourceSpan"; physicalSpan: NonNullable<DslDiagnostic["physicalSpan"]> };
};

export type RuntimeGeometryDiagnostic =
  | RuntimeDrawableDiagnostic
  | RuntimeGeometryValueDiagnostic
  | RuntimeTransformationDiagnostic;

const transformationRecipesFor = (document: CompiledDslDocument): readonly TransformationRecipe[] =>
  document.runtimeTransformationRecipes ?? document.transformationRecipes ?? document.document?.transformationRecipes ?? [];

/** Resolve a synthetic recipe id only through the recipe's current source
 * identity. A stale id/index pair or a non-transformation statement must not
 * fall through to drawable ownership. */
const transformationStatementFor = (
  recipe: TransformationRecipe,
  document: CompiledDslDocument
) => {
  const statementMap = document.statementMap;
  const statementIndex = recipe.sourceStatementIndex;
  if (!statementMap || !Number.isInteger(statementIndex) || statementIndex < 0) return null;
  const statement = document.statements[statementIndex];
  const statementInfo = statementMap.statements[statementIndex];
  if (!statement || statement.kind !== "transformation" || statement.construction !== recipe.construction ||
      !statementInfo || statementInfo.kind !== "transformation" || statementInfo.statementIndex !== statementIndex ||
      statementInfo.sourceRevision !== statement.sourceRevision || statementMap.sourceRevision !== statement.sourceRevision ||
      !statement.physicalSpan.segments.length) return null;

  if (recipe.sourceStatementId !== undefined) {
    if (statementMap.statementIdByStatementIndex?.get(statementIndex) !== recipe.sourceStatementId ||
        statementMap.statementIndexByStatementId?.get(recipe.sourceStatementId) !== statementIndex ||
        statementMap.statementRangeById.get(recipe.sourceStatementId)?.statementIndex !== statementIndex) return null;
  } else if (statementMap.statementIdByStatementIndex?.has(statementIndex) ||
             recipe.id !== `transformation:${statementIndex}`) {
    return null;
  }
  return { statement, statementIndex };
};

const transformationDiagnostic = (
  recipe: TransformationRecipe,
  error: DependencyError,
  document: CompiledDslDocument
): RuntimeTransformationDiagnostic | null => {
  const owner = transformationStatementFor(recipe, document);
  if (!owner) return null;
  const { statement, statementIndex } = owner;
  const physicalSpan = statement.physicalSpan;
  const source = document.spans.sourceMap.source;
  const prefix = source.slice(0, physicalSpan.segments[0]!.from);
  return {
    severity: "error",
    line: statement.line,
    column: prefix.length - prefix.lastIndexOf("\n"),
    message: error.message,
    sourceRevision: statement.sourceRevision,
    physicalSpan,
    exactSpanOnly: true,
    origin: "runtime",
    statementIndex,
    navigationTarget: { kind: "sourceSpan", physicalSpan }
  };
};

/** For the registered Host's current graph result, attribute only a static
 * intersection in a same-document Module with one direct Example occurrence.
 * The runtime key selects a program entry, never a guessed source location. */
const localModuleIntersectionOwner = (
  document: CompiledDslDocument,
  rootDocumentId: string,
  error: GeometryValueEvaluationError
) => {
  const { occurrence } = error;
  if (occurrence.instancePath.length !== 1 || occurrence.mappedMemberIndex !== undefined ||
      occurrence.runtimeGeneration !== undefined || error.extract) return null;
  const runtime = document.moduleRuntimeContext;
  const map = document.statementMap;
  const { source, sourceRevision } = document.spans.sourceMap;
  if (!runtime?.valid || runtime.rootDocumentId !== rootDocumentId ||
      !map || map.sourceRevision !== sourceRevision) return null;
  const root = runtime.documentFor(runtime.rootDocumentId);
  if (root?.source.kind !== "root-current" || root.source.sourceRevision !== sourceRevision ||
      root.source.normalizedSource !== source) return null;

  const statementId = occurrence.sourceStatementId;
  const index = map.statementIndexByStatementId?.get(statementId);
  if (index === undefined || map.statementIdByStatementIndex?.get(index) !== statementId ||
      root.statementIdByStatementIndex.get(index) !== statementId) return null;
  const statement = document.statements[index];
  const span = statement?.namePhysicalSpan;
  if (statement?.kind !== "typedDeclaration" || statement.sourceRevision !== sourceRevision ||
      !span || span.sourceRevision !== sourceRevision || span.segments.length !== 1 ||
      source.slice(span.segments[0]!.from, span.segments[0]!.to) !== statement.name) return null;

  const key = geometryValueOccurrenceKey(occurrence);
  const entries = document.geometryValueProgram?.filter(entry => geometryValueOccurrenceKey(entry.occurrence) === key);
  const entry = entries?.length === 1 ? entries[0] : undefined;
  if (!entry || entry.sourceStatementId !== statementId || entry.sourceStatementIndex !== index ||
      entry.declaredInterfaceType !== "point" || entry.construction.kind !== "intersection") return null;

  const { instances } = root.moduleSemanticAnalysis;
  const matches = instances.filter(instance => instance.identity?.documentId === rootDocumentId &&
    instance.callerModuleDefinitionStatementId === null &&
    runtime.runtimePathForInstance([], instance)[0] === occurrence.instancePath[0]);
  const instance = matches.length === 1 ? matches[0] : undefined;
  const callee = instance?.calleeResolution === "resolved" ? instance.callee?.definitionIdentity : undefined;
  if (!instance || callee?.documentId !== rootDocumentId) return null;
  const callIndex = instance.statementIndex;
  const enclosingIndex = map.statements[callIndex]?.enclosing?.statementIndex;
  if (document.statements[callIndex]?.kind !== "moduleInstance" ||
      map.statementIdByStatementIndex?.get(callIndex) !== instance.statementId ||
      enclosingIndex === undefined || document.statements[enclosingIndex]?.kind !== "example" ||
      map.statements[enclosingIndex]?.enclosing) return null;

  const definition = runtime.definitionFor(callee);
  if (!definition?.localGeometryValues.some(value => !value.inlinePointOffset &&
      value.identity?.documentId === rootDocumentId && value.statementId === statementId &&
      value.statementIndex === index)) return null;
  // No multi-instance presentation yet: only one occurrence of this authored
  // declaration can exist in the current materialized program.
  if (document.geometryValueProgram?.some(other => other !== entry &&
      other.occurrence.sourceStatementId === statementId)) return null;
  return instance;
};

/**
 * Project current geometry-evaluation failures onto their authored source
 * statements so host adapters can present them through the same runtime
 * diagnostic layer as scalar evaluation failures.
 *
 * Runtime elements without a current authored owner fail closed: a diagnostic
 * with a guessed or stale source location is worse than omitting that row.
 */
export const runtimeGeometryDiagnostics = (input: {
  errors?: readonly DependencyError[];
  geometryValueErrors?: readonly GeometryValueEvaluationError[];
  forGroupGeneratedRows?: readonly ForGroupGeneratedRow[];
  compiledDocument: CompiledDslDocument;
  /** A graph diagnostic must be attributable to the current root file. */
  rootDocumentId?: string;
}): readonly RuntimeGeometryDiagnostic[] => {
  const { compiledDocument, rootDocumentId } = input;
  const statementMap = compiledDocument.statementMap;
  if (!statementMap) return [];
  const sourceRevision = compiledDocument.spans.sourceMap.sourceRevision;
  const compilerDiagnostics = compiledDocument.diagnostics;
  const generatedRowsById = new Map<ElementId, ForGroupGeneratedRow | null>();
  // Ordered evaluation and extract parts retain their existing diagnostic routes.
  const currentGeneratedRows = compiledDocument.bindingVersions?.requiresExecutionOrdering
    ? [] : input.forGroupGeneratedRows ?? [];
  for (const row of currentGeneratedRows) {
    generatedRowsById.set(row.generatedElementId, generatedRowsById.has(row.generatedElementId) ? null : row);
  }

  const generatedOwnerElementId = (row: ForGroupGeneratedRow): ElementId | undefined => {
    if (row.occurrencePath.length !== 1 ||
        row.occurrencePath[0]?.templateForGroupId !== row.forGroupId ||
        row.occurrencePath[0]?.iterationIndex !== row.iterationIndex ||
        compiledDocument.moduleMaterialization?.originByRuntimeElementId.has(row.templateElementId) ||
        compiledDocument.moduleMaterialization?.originByRuntimeElementId.has(row.forGroupId)) return undefined;
    const groupInfo = statementMap.byElementId.get(row.forGroupId);
    const templateInfo = statementMap.byElementId.get(row.templateElementId);
    if (!groupInfo || !templateInfo || groupInfo.sourceRevision !== sourceRevision ||
        templateInfo.sourceRevision !== sourceRevision || statementMap.sourceRevision !== sourceRevision ||
        statementMap.statements[groupInfo.statementIndex] !== groupInfo ||
        statementMap.statements[templateInfo.statementIndex] !== templateInfo ||
        statementMap.elementIdByStatementIndex.get(groupInfo.statementIndex) !== row.forGroupId ||
        statementMap.elementIdByStatementIndex.get(templateInfo.statementIndex) !== row.templateElementId) return undefined;
    const group = compiledDocument.statements[groupInfo.statementIndex];
    const template = compiledDocument.statements[templateInfo.statementIndex];
    if (group?.kind !== "element" || group.type !== "forGroup" ||
        template?.kind !== "element" || template.extractPart || template.sourceRevision !== sourceRevision ||
        template.physicalSpan.sourceRevision !== sourceRevision || !template.physicalSpan.segments.length) return undefined;
    // The nearest loop ancestor must own the authored template. Stop at a
    // Module boundary and never interpret the generated identifier's text.
    let index = templateInfo.enclosing?.statementIndex;
    let before = templateInfo.statementIndex;
    let reachedGroup = false;
    while (index !== undefined) {
      if (index < 0 || index >= before) return undefined;
      const enclosing = compiledDocument.statements[index];
      const enclosingInfo = statementMap.statements[index];
      if (!enclosing || !enclosingInfo || enclosing.sourceRevision !== sourceRevision ||
          enclosingInfo.sourceRevision !== sourceRevision || enclosing.kind === "moduleDefinition") return undefined;
      if (enclosing.kind === "element" && enclosing.type === "forGroup") {
        if (reachedGroup || index !== groupInfo.statementIndex) return undefined;
        reachedGroup = true;
      }
      before = index;
      index = enclosingInfo.enclosing?.statementIndex;
    }
    return reachedGroup ? row.templateElementId : undefined;
  };

  const drawableDiagnostics = (input.errors ?? []).flatMap((error): (RuntimeDrawableDiagnostic | RuntimeTransformationDiagnostic)[] => {
    const matchingRecipes = transformationRecipesFor(input.compiledDocument)
      .filter(recipe => recipe.id === error.elementId);
    if (matchingRecipes.length > 0) {
      if (matchingRecipes.length !== 1 || (rootDocumentId && matchingRecipes[0]?.runtimeInstancePath?.length)) return [];
      const diagnostic = transformationDiagnostic(matchingRecipes[0]!, error, input.compiledDocument);
      return diagnostic ? [diagnostic] : [];
    }
    const generated = generatedRowsById.get(error.elementId);
    if (generated === null || (generated && (statementMap.byElementId.has(error.elementId) ||
        compiledDocument.moduleMaterialization?.originByRuntimeElementId.has(error.elementId)))) return [];
    const authoredElementId = generated ? generatedOwnerElementId(generated) : error.elementId;
    if (authoredElementId === undefined) return [];
    const owner = sourceOwnerForRuntimeElementId(
      {
        statementMap,
        moduleMaterialization: compiledDocument.moduleMaterialization,
        moduleRuntimeContext: compiledDocument.moduleRuntimeContext
      },
      authoredElementId
    );
    if (!owner || (rootDocumentId && owner.sourceDocumentId && String(owner.sourceDocumentId) !== rootDocumentId)) return [];
    const statement = compiledDocument.statements[owner.sourceStatementIndex];
    if (!statement || statement.sourceRevision !== sourceRevision || owner.statement.sourceRevision !== sourceRevision) return [];
    const belongsToStatement = (diagnostic: DslDiagnostic) => diagnostic.physicalSpan?.sourceRevision === sourceRevision &&
      diagnostic.physicalSpan.segments.length > 0 && diagnostic.physicalSpan.segments.every(segment =>
        segment.from >= statement.documentRange.from && segment.to <= statement.documentRange.to
      );
    const matchingWarnings = compilerDiagnostics.filter(diagnostic =>
      (diagnostic.code === "undefined-geometry-reference" || diagnostic.code === "source-reference-undefined") &&
      diagnostic.presentation?.parameters?.reference === error.missingDependencyId && belongsToStatement(diagnostic)
    );
    const isolated = compilerDiagnostics.find(diagnostic =>
      diagnostic.isolatedExtractPart?.boundary === "source" &&
      diagnostic.isolatedExtractPart.sourceStatementId === owner.sourceStatementId &&
      diagnostic.isolatedExtractPart.statementIndex === owner.sourceStatementIndex &&
      (!rootDocumentId || diagnostic.isolatedExtractPart.sourceDocumentId === rootDocumentId) &&
      belongsToStatement(diagnostic) &&
      (error.missingDependencyId === error.elementId ||
        (input.geometryValueErrors ?? []).some(valueError =>
          valueError.occurrence.sourceStatementId === owner.sourceStatementId &&
          valueError.occurrence.instancePath.length === 0 &&
          geometryValueOccurrenceKey(valueError.occurrence) === error.missingDependencyId
        ))
    );
    const physicalSpan = isolated?.physicalSpan ??
      (matchingWarnings.length === 1 ? matchingWarnings[0]?.physicalSpan : undefined) ??
      (rootDocumentId || generated ? statement.physicalSpan : undefined);
    if (rootDocumentId && !physicalSpan?.segments.length) return [];

    const sourceElementId = statementMap.elementIdByStatementIndex.get(owner.sourceStatementIndex);
    return [{
      severity: "error" as const,
      line: owner.statement.line,
      column: 1,
      message: error.message,
      sourceRevision: owner.statement.sourceRevision,
      origin: "runtime" as const,
      elementId: error.elementId,
      statementIndex: owner.sourceStatementIndex,
      ...(physicalSpan ? { physicalSpan, exactSpanOnly: true as const } : {}),
      ...(isolated ? { code: isolated.code, isolatedExtractPart: isolated.isolatedExtractPart } : {}),
      ...(sourceElementId
        ? { navigationTarget: { kind: "element" as const, elementId: sourceElementId } }
        : {})
    }];
  });

  const projectedModuleOccurrences = new Set<string>();
  const geometryValueDiagnostics = (input.geometryValueErrors ?? []).flatMap((error): RuntimeGeometryValueDiagnostic[] => {
    const moduleOccurrence = rootDocumentId && error.occurrence.instancePath.length > 0;
    const instance = moduleOccurrence
      ? localModuleIntersectionOwner(compiledDocument, rootDocumentId, error) : null;
    if (moduleOccurrence && !instance) return [];
    const statementIndex = statementMap.statementIndexByStatementId?.get(error.occurrence.sourceStatementId);
    if (statementIndex === undefined) return [];
    if (drawableDiagnostics.some(diagnostic =>
      diagnostic.isolatedExtractPart?.sourceStatementId === error.occurrence.sourceStatementId
    )) return [];
    const statement = input.compiledDocument.statements[statementIndex];
    const part = statement?.kind === "element" ? statement.extractPart : undefined;
    const head = part && input.compiledDocument.statements[part.declarationIndex];
    const boundary = error.extract?.boundary;
    const authoredPart = head?.kind === "extract" && part ? head.parts[part.partIndex] : undefined;
    const physicalSpan = authoredPart
      ? authoredPart.kind === "interval" && boundary
        ? boundary === "left" ? authoredPart.leftPhysicalSpan : authoredPart.rightPhysicalSpan
        : statement.namePhysicalSpan
      : statement?.kind === "typedDeclaration" ? statement.namePhysicalSpan : undefined;
    if (!physicalSpan?.segments.length || physicalSpan.sourceRevision !== sourceRevision) return [];
    if (instance) {
      const key = geometryValueOccurrenceKey(error.occurrence);
      if (projectedModuleOccurrences.has(key) || (input.errors ?? []).some(other =>
        other.missingDependencyId === key && drawableDiagnostics.some(diagnostic =>
          diagnostic.elementId === other.elementId
        )
      )) return [];
      projectedModuleOccurrences.add(key);
    }
    const prefix = input.compiledDocument.spans.sourceMap.source.slice(0, physicalSpan.segments[0]!.from);
    return [{
      severity: "error",
      line: prefix.split("\n").length,
      column: prefix.length - prefix.lastIndexOf("\n"),
      message: instance ? `\`${instance.name}\`: ${error.message}` : error.message,
      sourceRevision: statement.sourceRevision,
      physicalSpan,
      exactSpanOnly: true,
      origin: "runtime",
      statementIndex,
      navigationTarget: { kind: "sourceSpan", physicalSpan }
    }];
  });

  return [...drawableDiagnostics, ...geometryValueDiagnostics];
};
