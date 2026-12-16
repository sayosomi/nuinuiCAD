import { dslCallAuthoringContextAt } from "./dslCallAuthoringContext";
import { formatBuiltinFunctionSignatures, getBuiltinFunctionDefinition } from "../scalars/builtinFunctions";
import { buildModuleDocumentationMetadata, documentationForModuleExportMetadata, type ModuleDocumentation } from "./moduleDocumentation";
import { qualifySemanticIdentity } from "../document/multiDocumentPrimitives";
import { queryDslLocalArgumentUse } from "./dslLocalArgumentQueries";
import type { BindingAnalysis } from "../scalars/bindingAnalysis";
import { elementTypeCategories, type CadElement, type ElementId } from "../types/geometry";
import type { CompiledDslDocument } from "./dslDocument";
import type { DslStatement } from "./dslTypes";
import { numericConstructionInputReferenceAt } from "./dslConstructionInputMetadata";
import {
  createDslSemanticOccurrenceIndex,
  dslSemanticOccurrenceAt,
  dslSemanticReferenceOccurrenceAt,
  type DslSemanticOccurrence,
  type DslSemanticOccurrenceIndex
} from "./dslSemanticOccurrenceIndex";
import type { SourceRevision, SourceSnapshot } from "./logicalStatementSourceMap";
import { sourceOwnerByRuntimeElementId, type SourceOwner } from "./sourceOwnership";
import {
  logicalOffsetForPhysicalPosition,
  physicalSpanForStatementRange,
  singlePhysicalSegment,
  statementProjectionAt,
  type StatementProjectionAt
} from "./dslStatementProjection";

export type DslGeometryHoverRange = { from: number; to: number };

export type DslHoverSemanticSnapshot = {
  sourceRevision: SourceRevision;
  sourceText?: string;
  compiled?: CompiledDslDocument;
  bindingAnalysis?: BindingAnalysis;
};

export type DslGeometryHoverTarget = {
  range: DslGeometryHoverRange;
  elementId: ElementId;
};

export type DslTransformationHoverTarget = {
  kind: "transformationTarget" | "transformationStage";
  range: DslGeometryHoverRange;
  markdown: string;
};

export type DslPlaceMirrorHoverTarget = {
  range: DslGeometryHoverRange;
  markdown: string;
};

type PreparedPointerQuery = {
  normalizedSource: SourceSnapshot;
  moduleDocumentationFor(occurrence: DslSemanticOccurrence): ModuleDocumentation | null;
  occurrenceIndexAt(position: number): DslSemanticOccurrenceIndex;
  geometryOccurrenceAt(position: number): DslSemanticOccurrence | null;
  uniqueGeometryFor(elementId: ElementId): CadElement | undefined;
  transformationStatementFor(occurrence: DslSemanticOccurrence): Extract<DslStatement, { kind: "transformation" }> | undefined;
  transformationRecipeFor(id: string): NonNullable<CompiledDslDocument["transformationRecipes"]>[number] | undefined;
};

export type DslGeometryHoverQueryInput = {
  source: SourceSnapshot;
  position: number;
  semantic?: DslHoverSemanticSnapshot;
  prepared?: PreparedPointerQuery;
  projectionAt?: StatementProjectionAt;
};

export type DslGeometryHoverDeclarationQueryInput = {
  source: SourceSnapshot;
  elementId: ElementId;
  semantic?: DslHoverSemanticSnapshot;
};

export type DslTransformationHoverQueryInput = DslGeometryHoverQueryInput;

export type DslReferenceNameBuiltinHoverTarget = {
  range: DslGeometryHoverRange;
  name: "nameOf" | "sourceName";
  signature: string;
};

/** The call envelope proves a callee rather than a same-spelling declaration,
 * comment, or literal. No product evaluation is needed for builtin help. */
export const queryDslReferenceNameBuiltinHoverTarget = ({
  source, position, semantic
}: DslGeometryHoverQueryInput): DslReferenceNameBuiltinHoverTarget | null => {
  const text = source.normalizedSource;
  if (!Number.isInteger(position) || position < 0 || position > text.length) return null;
  let from = position;
  let to = position;
  while (from > 0 && /[A-Za-z_0-9]/u.test(text[from - 1]!)) from -= 1;
  while (to < text.length && /[A-Za-z_0-9]/u.test(text[to]!)) to += 1;
  const name = text.slice(from, to);
  if (name !== "nameOf" && name !== "sourceName") return null;
  const open = to + (/^[ \t]*\(/u.exec(text.slice(to, to + 64))?.[0].length ?? 0) - 1;
  if (open < to) return null;
  const envelope = dslCallAuthoringContextAt(source, open + 1, {
    sourceMap: semantic?.compiled?.spans.sourceMap
  });
  if (envelope?.kind !== "builtin" || envelope.callee.name !== name ||
      envelope.callee.span.from !== from || envelope.callee.span.to !== to) return null;
  const definition = getBuiltinFunctionDefinition(name);
  return definition ? { range: { from, to }, name, signature: formatBuiltinFunctionSignatures(definition) } : null;
};

const placeMirrorHoverMarkdown = [
  "**Place mirror**",
  "",
  "- `false` (the default): ordinary side only.",
  "- `true`: mirrored side only.",
  "- `both`: ordinary side followed by mirrored side.",
  "",
  "For `both`, labels appear only on the ordinary side."
].join("\n");

/** Static documentation for the `place.mirror` value; this query does not
 * depend on evaluated geometry or expose docs on other mirror fields. */
export const queryDslPlaceMirrorHoverTarget = ({
  source,
  position,
  projectionAt
}: DslGeometryHoverQueryInput): DslPlaceMirrorHoverTarget | null => {
  if (!Number.isInteger(position) || position < 0 || position > source.normalizedSource.length || (!projectionAt && source.normalizedSource.includes("\r"))) return null;
  const result = projectionAt ? projectionAt(position) : statementProjectionAt(source, position);
  if (!result.ok || !result.value || result.value.statement.kind !== "place") return null;
  const projection = result.value;
  const logicalPosition = logicalOffsetForPhysicalPosition(projection, position);
  if (logicalPosition === null) return null;
  const attribute = projection.statement.attrs.find((candidate) => candidate.key === "mirror");
  if (!attribute) return null;
  const keyRange = { start: attribute.keyStart, end: attribute.keyStart + attribute.key.length };
  const value = attribute.value;
  const valueRange = { start: attribute.valueStart, end: attribute.valueEnd };
  const onKey = logicalPosition >= keyRange.start && logicalPosition <= keyRange.end;
  const onValue = /^(?:false|true|both)$/.test(value) &&
    logicalPosition >= valueRange.start && logicalPosition <= valueRange.end;
  if (!onKey && !onValue) return null;
  const range = onValue ? valueRange : keyRange;
  const physical = singlePhysicalSegment(source, physicalSpanForStatementRange(projection, range));
  if (!physical.ok || !physical.value) return null;
  return { range: physical.value, markdown: placeMirrorHoverMarkdown };
};

const semanticSourceText = (semantic: DslHoverSemanticSnapshot) =>
  semantic.sourceText ?? semantic.compiled?.spans.sourceMap.source;

const semanticIsExact = (
  source: SourceSnapshot,
  semantic: DslHoverSemanticSnapshot | undefined,
  prepared?: PreparedPointerQuery
): semantic is DslHoverSemanticSnapshot & { compiled: CompiledDslDocument } => {
  if (!semantic?.compiled || semantic.sourceRevision !== source.sourceRevision) return false;
  if ((prepared?.normalizedSource !== source && source.normalizedSource.includes("\r")) ||
      semanticSourceText(semantic) !== source.normalizedSource) return false;
  if (semantic.compiled.spans.sourceMap.source !== source.normalizedSource) return false;
  if (semantic.compiled.spans.sourceMap.sourceRevision !== source.sourceRevision) return false;
  return semantic.compiled.statementMap?.sourceRevision === source.sourceRevision;
};

export type DslModuleExportDocumentationHoverTarget = {
  range: DslGeometryHoverRange;
  documentation: ModuleDocumentation;
};

/** Public-slot documentation is static and cannot fall back to the target's comments. */
export const queryDslModuleExportDocumentationHoverTarget = ({
  source, position, semantic, prepared
}: DslGeometryHoverQueryInput): DslModuleExportDocumentationHoverTarget | null => {
  if (!semanticIsExact(source, semantic, prepared)) return null;
  const { compiled } = semantic;
  const occurrence = dslSemanticOccurrenceAt(prepared?.occurrenceIndexAt(position) ?? createDslSemanticOccurrenceIndex(compiled), position, source.normalizedSource.length);
  if (!occurrence || position < occurrence.from || position >= occurrence.to) return null;
  const documentation = prepared
    ? prepared.moduleDocumentationFor(occurrence)
    : moduleDocumentationForHoverOccurrence(source, compiled, occurrence);
  return documentation ? { range: { from: occurrence.from, to: occurrence.to }, documentation } : null;
};

export const moduleDocumentationForHoverOccurrence = (
  source: SourceSnapshot, compiled: CompiledDslDocument, occurrence: DslSemanticOccurrence
): ModuleDocumentation | null => {
  const analysis = compiled.moduleSemanticAnalysis;
  if (!analysis || occurrence.identity.kind !== "module" || occurrence.identity.target.kind !== "moduleExportSlot") return null;
  const target = occurrence.identity.target;
  const context = compiled.moduleRuntimeContext;
  if (target.documentId !== undefined && (!context?.valid || !context.graph.valid ||
      context.graph.rootSource.normalizedSource !== source.normalizedSource ||
      (context.graph.rootSource.kind !== "root-current" || context.graph.rootSource.sourceRevision !== source.sourceRevision))) return null;
  const definition = target.documentId !== undefined
    ? context?.definitionFor(qualifySemanticIdentity(target.documentId, target.moduleStatementId))
    : analysis.definitionsByStatementId.get(target.moduleStatementId);
  if (!definition) return null;
  const exported = definition.exports.find(entry => entry.sourceSlot?.blockStatementId === target.statementId &&
    entry.sourceSlot.entryIndex === target.entryIndex);
  if (!exported?.sourceSlot) return null;
  const metadata = target.documentId !== undefined
    ? context?.moduleDocumentationFor(definition.identity)
    : buildModuleDocumentationMetadata({
        statements: compiled.statements, spans: compiled.spans,
        definitionStatementIndex: definition.statementIndex, parameterIndexes: [], exports: [],
        statementIdByStatementIndex: new Map([[exported.sourceSlot.blockStatementIndex, target.statementId]])
      });
  return documentationForModuleExportMetadata(metadata, exported);
};

/** Computed record fields have static source hover, without materializing evaluation. */
export const queryDslComputedRecordHoverTarget = ({
  source, position, semantic, prepared
}: DslGeometryHoverQueryInput): DslPlaceMirrorHoverTarget | null => {
  if (!semanticIsExact(source, semantic, prepared)) return null;
  const typed = semantic.compiled;
  const occurrence = dslSemanticOccurrenceAt(prepared?.occurrenceIndexAt(position) ?? createDslSemanticOccurrenceIndex(typed), position);
  if (occurrence?.identity.kind !== "recordField") return null;
  const identity = occurrence.identity.field;
  const definition = typed.sourceLexicalNamespace?.recordSemanticAnalysis?.definitionsByStatementId.get(identity.recordStatementId);
  const field = definition?.computedFields?.find(candidate => candidate.fieldIndex === identity.fieldIndex);
  return field && definition ? {
    range: { from: occurrence.from, to: occurrence.to },
    markdown: `\`\`\`nui\n${definition.name}.${field.name}: number\n\`\`\`\n\nRead-only computed field.`
  } : null;
};

/** Show the authored argument, without requesting runtime geometry. */
export const queryDslNumericConstructionInputHoverTarget = ({
  source, position, semantic, prepared
}: DslGeometryHoverQueryInput): DslPlaceMirrorHoverTarget | null => {
  if (!semanticIsExact(source, semantic, prepared)) return null;
  const input = numericConstructionInputReferenceAt(
    semantic.compiled.numericConstructionInputReferences, source.normalizedSource, position
  );
  if (!input) return null;
  const marks = input.authoredSource.match(/`+/g) ?? [];
  const fence = "`".repeat(marks.reduce((length, run) => Math.max(length, run.length + 1), 3));
  return {
    range: input.referenceRange,
    markdown: `${fence}nui\n${input.argument}: ${input.authoredSource}\n${fence}\n\nAuthored construction input (number), not evaluated geometry.`
  };
};

export const isSupportedNamedGeometry = (element: CadElement | undefined): element is CadElement =>
  Boolean(
    element &&
    element.name.trim().length > 0 &&
    (elementTypeCategories[element.type] === "point" || elementTypeCategories[element.type] === "line")
  );

const transformationOccurrenceStatement = (
  compiled: CompiledDslDocument,
  occurrence: DslSemanticOccurrence
): Extract<DslStatement, { kind: "transformation" }> | undefined => compiled.statements.find((statement): statement is Extract<DslStatement, { kind: "transformation" }> =>
  statement.kind === "transformation" && statement.physicalSpan.segments.some((segment) =>
    occurrence.from >= segment.from && occurrence.to <= segment.to
  )
);

export const queryDslTransformationHoverTarget = ({
  source,
  position,
  semantic,
  prepared
}: DslTransformationHoverQueryInput): DslTransformationHoverTarget | null => {
  if (!Number.isInteger(position) || position < 0 || position > source.normalizedSource.length || !semanticIsExact(source, semantic, prepared)) return null;
  const compiled = semantic.compiled;
  const occurrenceIndex = prepared?.occurrenceIndexAt(position) ??
    createDslSemanticOccurrenceIndex(compiled, semantic.bindingAnalysis ?? compiled.bindingAnalysis);
  const occurrence = dslSemanticOccurrenceAt(occurrenceIndex, position);
  if (!occurrence) return null;
  const identity = occurrence.identity;
  const statement = prepared ? prepared.transformationStatementFor(occurrence) : transformationOccurrenceStatement(compiled, occurrence);
  if (statement && !statement.physicalSpan.segments.some(segment =>
    occurrence.from >= segment.from && occurrence.to <= segment.to)) return null;
  if (!statement) return null;
  if (identity.kind === "transformationStage") {
    const recipe = prepared ? prepared.transformationRecipeFor(identity.recipeId)
      : (compiled.transformationRecipes ?? compiled.document?.transformationRecipes ?? [])
        .find((candidate) => candidate.id === identity.recipeId);
    if (!recipe?.stageName) return null;
    return {
      kind: "transformationStage",
      range: { from: occurrence.from, to: occurrence.to },
      markdown: `**Stage** \`${recipe.stageName}\`\n\nImmutable geometry checkpoint produced by \`${recipe.construction}\`.`,
    };
  }
  if (identity.kind !== "element" && identity.kind !== "module") return null;
  const text = source.normalizedSource.slice(occurrence.from, occurrence.to);
  return {
    kind: "transformationTarget",
    range: { from: occurrence.from, to: occurrence.to },
    markdown: `**Transformation target** \`${text}\`\n\nBare geometry owner selector used by \`${statement.construction}\`.`,
  };
};

export const isInsideGeneratedForGroup = (
  compiled: CompiledDslDocument,
  owner: SourceOwner
): boolean => {
  let enclosing = compiled.statements[owner.sourceStatementIndex]?.enclosing ?? null;
  while (enclosing) {
    const statement = compiled.statements[enclosing.statementIndex];
    if (!statement) return true;
    if (statement.kind === "element" && statement.type === "forGroup") return true;
    enclosing = statement.enclosing;
  }
  return false;
};

const uniqueRuntimeElement = (
  compiled: CompiledDslDocument,
  semanticElementId: ElementId
): CadElement | null => {
  if (!compiled.document || !compiled.statementMap) return null;
  const owners = sourceOwnerByRuntimeElementId({
    statementMap: compiled.statementMap,
    moduleMaterialization: compiled.moduleMaterialization
  });
  const semanticOwner = owners.get(semanticElementId);
  if (!semanticOwner || isInsideGeneratedForGroup(compiled, semanticOwner)) return null;

  const runtimeIds = [...owners.values()]
    .filter((owner) => owner.sourceStatementId === semanticOwner.sourceStatementId)
    .map((owner) => owner.runtimeElementId);
  const uniqueIds = [...new Set(runtimeIds)];
  if (uniqueIds.length !== 1) return null;

  const element = compiled.document.elements.find((candidate) => candidate.id === uniqueIds[0]);
  return isSupportedNamedGeometry(element) ? element : null;
};

/**
 * Resolve a source identifier to the one exact current runtime geometry that a
 * native Hover consumer may inspect. This query is host-neutral and performs no
 * evaluation; ambiguous materialization/generation fails closed.
 */
export const queryDslGeometryHoverTarget = ({
  source,
  position,
  semantic,
  prepared
}: DslGeometryHoverQueryInput): DslGeometryHoverTarget | null => {
  if (
    !Number.isInteger(position) ||
    position < 0 ||
    position > source.normalizedSource.length ||
    !semanticIsExact(source, semantic, prepared)
  ) return null;

  const compiled = semantic.compiled;
  const occurrence = prepared ? prepared.geometryOccurrenceAt(position) : dslSemanticReferenceOccurrenceAt(
    compiled, createDslSemanticOccurrenceIndex(compiled, semantic.bindingAnalysis ?? compiled.bindingAnalysis), position
  );
  if (!occurrence || occurrence.identity.kind !== "element") return null;
  if (
    occurrence.from < 0 ||
    occurrence.to <= occurrence.from ||
    occurrence.to > source.normalizedSource.length
  ) return null;

  const element = prepared ? prepared.uniqueGeometryFor(occurrence.identity.elementId)
    : uniqueRuntimeElement(compiled, occurrence.identity.elementId);
  if (!element) return null;
  return {
    range: { from: occurrence.from, to: occurrence.to },
    elementId: element.id
  };
};

/**
 * Resolve one runtime geometry id back to its single exact current source
 * declaration. This is the navigation companion for structured geometry
 * references rendered inside Hover. It deliberately reuses compiler semantic
 * occurrences plus source ownership, while requiring the same single-runtime
 * proof as Hover targeting; generated or multiply-materialized references fail
 * closed.
 */
export const queryDslGeometryHoverDeclarationRange = ({
  source,
  elementId,
  semantic
}: DslGeometryHoverDeclarationQueryInput): DslGeometryHoverRange | null => {
  if (!semanticIsExact(source, semantic)) return null;

  const compiled = semantic.compiled;
  if (!compiled.document || !compiled.statementMap) return null;
  const owners = sourceOwnerByRuntimeElementId({
    statementMap: compiled.statementMap,
    moduleMaterialization: compiled.moduleMaterialization
  });
  const owner = owners.get(elementId);
  if (!owner || isInsideGeneratedForGroup(compiled, owner)) return null;

  const runtimeIds = [...owners.values()]
    .filter((candidate) => candidate.sourceStatementId === owner.sourceStatementId)
    .map((candidate) => candidate.runtimeElementId);
  const uniqueIds = [...new Set(runtimeIds)];
  if (uniqueIds.length !== 1 || uniqueIds[0] !== elementId) return null;
  if (!isSupportedNamedGeometry(compiled.document.elements.find((candidate) => candidate.id === elementId))) {
    return null;
  }

  const occurrenceIndex = createDslSemanticOccurrenceIndex(
    compiled,
    semantic.bindingAnalysis ?? compiled.bindingAnalysis
  );
  const ranges = occurrenceIndex.occurrences
    .filter((occurrence) => occurrence.kind === "declaration")
    .filter((occurrence) => {
      const identity = occurrence.identity;
      if (identity.kind === "module" && identity.target.kind === "moduleSource") {
        return identity.target.statementId === owner.sourceStatementId;
      }
      if (identity.kind !== "element") return false;
      return owners.get(identity.elementId)?.sourceStatementId === owner.sourceStatementId;
    })
    .map((occurrence) => ({ from: occurrence.from, to: occurrence.to }));
  const uniqueRanges = ranges.filter((range, index) =>
    ranges.findIndex((candidate) => candidate.from === range.from && candidate.to === range.to) === index
  );

  return uniqueRanges.length === 1 ? uniqueRanges[0]! : null;
};

export type { SourceRevision, SourceSnapshot } from "./logicalStatementSourceMap";


export const queryDslLocalArgumentHoverTarget = ({
  source, position, semantic, projectionAt
}: DslGeometryHoverQueryInput): DslPlaceMirrorHoverTarget | null => {
  if (!semanticIsExact(source, semantic) || !semantic?.compiled) return null;
  const use = queryDslLocalArgumentUse(source, position, semantic.compiled, projectionAt);
  return use ? {
    range: use.referenceRange,
    markdown: '`.' + use.name + '` · `number`\n\nReferences the earlier numeric argument in this call.'
  } : null;
};
