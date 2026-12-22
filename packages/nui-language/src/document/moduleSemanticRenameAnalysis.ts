import { sourceDeclarationsInNamespace } from "../dsl/sourceLexicalNamespaceIndex";
import { documentRecordTypeIdentity, readableRecordFields } from "../dsl/recordSemanticAnalysis";
import type { CompiledDslDocument } from "../dsl/dslDocument";
import type { DslDiagnostic, DslEnclosing } from "../dsl/dslTypes";
import { exactPhysicalSpan } from "../dsl/dslDiagnosticSpan";
import { compileSourceSemanticRenameCandidate } from "./sourceSemanticRenameCandidate";
import { createDslSemanticOccurrenceIndex, dslSemanticIdentityKey } from "../dsl/dslSemanticOccurrenceIndex";
import { parseGeometryArrayDeferredModuleExportId } from "../dsl/geometryArraySemanticAnalysis";
import { isModifierColorProperty, modifierPublicColorReference } from "../dsl/dslModifierAuthoring";
import { isAuthoredDslIdentifierChar } from "../dsl/dslTokens";
import {
  createModuleSemanticRangeIndex,
  moduleSemanticDeclarationRange,
  moduleShorthandParameterTargetAt,
  moduleExportShorthandSlotAt,
  moduleSemanticTargetKey,
  type ModuleSemanticTarget
} from "../dsl/moduleSemanticEditor";
import { planDirectConstRelocation, type DirectConstRelocation, type ExactRenameEdit, type SourceSemanticRenameSpliceEntry } from "./typedRenameSplice";

type ModuleGroupCollision = { statementId: string; range: { from: number; to: number } };

type ModuleRenameCollision = {
  conflictingName: string;
  conflictingRange?: { from: number; to: number };
  conflictingGroup?: ModuleGroupCollision;
};

export type ModuleRenameAnalysisRejected =
  | { verdict: "rejected"; reason: "same-scope-collision"; detail: string; conflictingRange?: { from: number; to: number }; conflictingGroup?: ModuleGroupCollision }
  | { verdict: "rejected"; reason: "target-not-found" | "stale" | "span-mismatch" | "invalid-name" | "capture" | "overlap"; detail?: string };

export type ModuleRenameAnalysis =
  | { verdict: "ok"; target: ModuleSemanticTarget; oldName: string; newName: string; entries: readonly SourceSemanticRenameSpliceEntry[]; directEdits?: readonly ExactRenameEdit[]; directRelocation?: { plan: DirectConstRelocation; additionalEdits: readonly ExactRenameEdit[]; backingId: string } }
  | ModuleRenameAnalysisRejected;

/** Optional boundary for callers whose exact candidate source needs the
 * already-established multi-document Module namespace during compile-after-
 * splice validation. The default remains compileWithStableIds below. */
export type ModuleRenameCandidateCompiler = (
  editedSource: string,
  before: CompiledDslDocument
) => CompiledDslDocument | null;

export type ModuleSemanticRenameOptions = {
  compileCandidate?: ModuleRenameCandidateCompiler;
};

export type RecordRenameTarget =
  | { kind: "recordType"; statementId: string }
  | { kind: "recordValue"; statementId: string }
  | { kind: "recordField"; field: { recordStatementId: string; fieldIndex: number } };

export type RecordRenameAnalysisRejected =
  | { verdict: "rejected"; reason: "target-not-found" | "stale" | "span-mismatch" | "invalid-name" | "capture" | "overlap"; detail?: string }
  | { verdict: "rejected"; reason: "same-scope-collision"; detail: string; conflictingRange?: { from: number; to: number } };

export type RecordRenameAnalysis =
  | { verdict: "ok"; target: RecordRenameTarget; oldName: string; newName: string; entries: readonly SourceSemanticRenameSpliceEntry[] }
  | RecordRenameAnalysisRejected;

const validIdentifier = (name: string) => {
  if (!name || ![...name].every(isAuthoredDslIdentifierChar) || !/^[^0-9\s]/.test(name)) return false;
  return !new Set(["true", "false", "module", "export", "point", "line", "path", "curve", "arc"]).has(name);
};

const statementIndexForOffset = (compiled: CompiledDslDocument, offset: number) => compiled.statements.findIndex((statement) =>
  statement.physicalSpan.segments.some((segment) => offset >= segment.from && offset <= segment.to)
);

const publicStyleProperty = (statement: CompiledDslDocument["statements"][number] | undefined) =>
  statement?.kind === "modifierProperty" && modifierPublicColorReference(statement.property.key, statement.property.value) !== null;

const declarationNameRange = (declaration: { statement: CompiledDslDocument["statements"][number] }) => {
  const physical = declaration.statement.namePhysicalSpan;
  return physical?.segments.length === 1 ? physical.segments[0] : undefined;
};

const sameScopeCollision = (
  compiled: CompiledDslDocument,
  rangeIndex: ReturnType<typeof createModuleSemanticRangeIndex>,
  target: ModuleSemanticTarget,
  newName: string
): ModuleRenameCollision | null => {
  const analysis = compiled.moduleSemanticAnalysis;
  const namespace = compiled.sourceLexicalNamespace;
  const unavailable = (): ModuleRenameCollision => ({ conflictingName: newName });
  if (!namespace) return unavailable();
  if (!analysis) {
    if (target.kind !== "moduleSource") return unavailable();
    const declaration = namespace.allDeclarations.find((candidate) => candidate.statementId === target.statementId);
    if (!declaration) return unavailable();
    const conflictingDeclaration = sourceDeclarationsInNamespace(namespace.declarationsByScopeAndName.get(declaration.scopeId)?.get(newName) ?? [])
      .find((candidate) => candidate.statementId !== target.statementId);
    if (!conflictingDeclaration) return null;
    const conflictingRange = declarationNameRange({ statement: compiled.statements[conflictingDeclaration.statementIndex]! });
    return { conflictingName: conflictingDeclaration.name, ...(conflictingRange ? { conflictingRange } : {}) };
  }
  if (target.kind === "documentBinding") return unavailable();
  if (target.kind === "moduleExportSlot") {
    if (target.documentId !== undefined) return unavailable();
    const definition = analysis.definitionsByStatementId.get(target.moduleStatementId);
    const slots = definition?.sourceExportEntries;
    const current = slots?.find(slot =>
      slot.blockStatementId === target.statementId && slot.entryIndex === target.entryIndex &&
      Boolean(slot.layerKeywordSpan) === (target.namespace === "layer"));
    if (!current) return unavailable();
    const conflict = slots?.find(slot => slot !== current && slot.name === newName &&
      Boolean(slot.layerKeywordSpan) === Boolean(current.layerKeywordSpan));
    if (!conflict) return null;
    const conflictingRange = moduleSemanticDeclarationRange(rangeIndex, {
      ...target, statementId: conflict.blockStatementId, entryIndex: conflict.entryIndex
    });
    return { conflictingName: conflict.name, ...(conflictingRange ? { conflictingRange } : {}) };
  }
  if (target.kind === "moduleParameter") {
    const definition = analysis.definitionsByStatementId.get(target.slot.definitionStatementId);
    if (!definition) return unavailable();
    const conflictingParameter = definition.parameters.find((parameter, index) =>
      index !== target.slot.parameterIndex && parameter.name === newName
    );
    if (conflictingParameter) {
      const conflictingRange = moduleSemanticDeclarationRange(rangeIndex, {
        kind: "moduleParameter",
        slot: {
          definitionStatementId: definition.statementId,
          parameterIndex: conflictingParameter.parameterIndex
        }
      });
      return { conflictingName: conflictingParameter.name, ...(conflictingRange ? { conflictingRange } : {}) };
    }
    const conflictingDeclaration = sourceDeclarationsInNamespace(namespace.declarationsByScopeAndName.get(definition.bodyScopeId)?.get(newName) ?? [])[0];
    if (conflictingDeclaration) {
      const conflictingRange = declarationNameRange(conflictingDeclaration);
      return { conflictingName: conflictingDeclaration.name, ...(conflictingRange ? { conflictingRange } : {}) };
    }
    return null;
  }
  const declaration = namespace.allDeclarations.find((candidate) => candidate.statementId === target.statementId);
  if (!declaration) return unavailable();
  const conflicts = sourceDeclarationsInNamespace(namespace.declarationsByScopeAndName.get(declaration.scopeId)?.get(newName) ?? [])
    .filter((candidate) => candidate.statementId !== target.statementId);
  const conflictingDeclaration = conflicts[0];
  if (!conflictingDeclaration) return null;
  const conflictingRange = declarationNameRange(conflictingDeclaration);
  const enclosing = declaration.statement.enclosing;
  // A refusal is unchanged even without an exact, unique jump destination.
  const conflictingGroup = conflicts.length === 1 && directSavedModuleGroup(compiled, target) &&
    conflictingDeclaration.kind === "group" &&
    enclosing?.branch === "then" && compiled.statements[enclosing.statementIndex]?.kind === "moduleDefinition" &&
    conflictingDeclaration.statement.enclosing?.branch === "then" &&
    conflictingDeclaration.statement.enclosing.statementIndex === enclosing.statementIndex &&
    compiled.statementMap?.statementIdByStatementIndex?.get(conflictingDeclaration.statementIndex) === conflictingDeclaration.statementId &&
    conflictingDeclaration.statement.namePhysicalSpan?.sourceRevision === compiled.spans.sourceMap.sourceRevision &&
    conflictingRange && compiled.spans.sourceMap.source.slice(conflictingRange.from, conflictingRange.to) === newName
      ? { statementId: conflictingDeclaration.statementId, range: conflictingRange } : undefined;
  return { conflictingName: conflictingDeclaration.name, ...(conflictingRange ? { conflictingRange } : {}),
    ...(conflictingGroup ? { conflictingGroup } : {}) };
};

const canonicalModuleOccurrences = (
  compiled: CompiledDslDocument,
  target: ModuleSemanticTarget
): {
  declaration: { from: number; to: number };
  tokens: readonly { from: number; to: number; target: ModuleSemanticTarget }[];
} | null => {
  const key = dslSemanticIdentityKey({ kind: "module", target });
  const occurrences = createDslSemanticOccurrenceIndex(compiled).occurrences.filter((occurrence) =>
    dslSemanticIdentityKey(occurrence.identity) === key
  );
  const declaration = occurrences.find((occurrence) => occurrence.kind === "declaration");
  if (!declaration) return null;
  return {
    declaration: { from: declaration.from, to: declaration.to },
    tokens: occurrences.map((occurrence) => ({ from: occurrence.from, to: occurrence.to, target }))
  };
};

const staticEnclosingModuleIndex = (compiled: CompiledDslDocument, statementIndex: number): number | null => {
  for (let edge: DslEnclosing | null | undefined = compiled.statements[statementIndex]?.enclosing; edge;) {
    if (edge.branch !== "then") return null;
    const owner: (typeof compiled.statements)[number] | undefined = compiled.statements[edge.statementIndex];
    if (owner?.kind === "moduleDefinition" && !owner.enclosing) return edge.statementIndex;
    if (owner?.kind !== "group") return null;
    edge = owner.enclosing;
  }
  return null;
};

/** Recover only the stage target tokens omitted by legacy Module rename.
 * The canonical occurrence index owns their generated-part binding. Keep
 * existing tokens (including export shorthand) and the normal edit proof. */
const staticExtractPartStageOccurrences = (
  compiled: CompiledDslDocument,
  index: ReturnType<typeof createModuleSemanticRangeIndex>,
  target: ModuleSemanticTarget
) => {
  if (target.kind !== "moduleSource" || target.documentId !== undefined ||
      !compiled.moduleSemanticAnalysis?.stagedRootScalarReferenceRoles) return [];
  const statementMap = compiled.statementMap;
  const partIndex = statementMap?.statementIndexByStatementId?.get(target.statementId);
  if (partIndex === undefined || statementMap?.statementIdByStatementIndex?.get(partIndex) !== target.statementId) return [];
  const part = compiled.statements[partIndex];
  if (part?.kind !== "element" || part.extractPart?.declaration !== "extract") return [];
  const link = part.extractPart;
  const head = compiled.statements[link.declarationIndex];
  if (head?.kind !== "extract" || head.declaration !== "extract" ||
      part.enclosing?.branch !== "then" || part.enclosing.statementIndex !== link.declarationIndex) return [];
  const moduleIndex = staticEnclosingModuleIndex(compiled, link.declarationIndex);
  if (moduleIndex === null) return [];
  const authored = head.parts[link.partIndex];
  const nameSpan = authored?.namePhysicalSpan;
  const ownRange = nameSpan?.sourceRevision === compiled.spans.sourceMap.sourceRevision && nameSpan.segments.length === 1
    ? nameSpan.segments[0] : undefined;
  if (!ownRange || authored?.name !== part.name) return [];
  const legacy = moduleSemanticDeclarationRange(index, target);
  const canonical = canonicalModuleOccurrences(compiled, target);
  if (!canonical || legacy?.from !== ownRange.from || legacy.to !== ownRange.to ||
      canonical.declaration.from !== ownRange.from || canonical.declaration.to !== ownRange.to) return [];
  return canonical.tokens.filter(token => {
    const statementIndex = statementIndexForOffset(compiled, token.from);
    const statement = compiled.statements[statementIndex];
    if (statement?.kind !== "transformation" || (statement.construction !== "move" && statement.construction !== "edge") ||
        staticEnclosingModuleIndex(compiled, statementIndex) !== moduleIndex) return false;
    return statement.targets.some(operand => exactPhysicalSpan(compiled.spans, statement, operand.span)?.segments
      .some(span => span.from <= token.from && token.to <= span.to));
  });
};

/** These Groups are prepared by the canonical occurrence owner, not the
 * legacy Module token index. Admit only local, direct, ordinary declarations
 * on the current saved graph; leave other Module rename routes unchanged. */
const directSavedModuleGroup = (compiled: CompiledDslDocument, target: ModuleSemanticTarget) => {
  const context = compiled.moduleRuntimeContext;
  const namespace = compiled.sourceLexicalNamespace;
  const map = compiled.statementMap;
  if (target.kind !== "moduleSource" || target.documentId !== undefined || !context?.valid ||
      !context.graph.valid || !context.graph.dependencyFingerprints.size ||
      context.graph.rootSource.kind !== "root-current" || !namespace) return;
  const index = map?.statementIndexByStatementId?.get(target.statementId);
  if (index === undefined || map?.statementIdByStatementIndex?.get(index) !== target.statementId) return;
  const declaration = namespace.allDeclarations.find(row =>
    row.statementId === target.statementId && row.statementIndex === index && row.kind === "group");
  const statement = compiled.statements[index];
  if (!declaration || declaration.statement !== statement || statement?.kind !== "group") return;
  const owner = namespace.scopeIndex.scopes.get(declaration.scopeId);
  const ownerIndex = owner?.openingStatementIndex;
  if (owner?.kind !== "module" || ownerIndex === null || ownerIndex === undefined ||
      statement.enclosing?.branch !== "then" || statement.enclosing.statementIndex !== ownerIndex ||
      compiled.statements[ownerIndex]?.kind !== "moduleDefinition") return;
  const ownerId = map?.statementIdByStatementIndex?.get(ownerIndex);
  const definition = ownerId ? compiled.moduleSemanticAnalysis?.definitionsByStatementId.get(ownerId) : undefined;
  if (!definition || definition.identity?.documentId !== context.rootDocumentId ||
      definition.statementIndex !== ownerIndex || definition.bodyScopeId !== declaration.scopeId) return;
  return { declaration, ownerId: definition.statementId, dependencyFingerprints: context.graph.dependencyFingerprints };
};

/** Stable-resolution snapshot used by both module rename safety && its
 * compile-after-splice boundary. Names && export labels are intentionally
 * absent; source statement/parameter identities are the comparison keys. */
export const moduleSemanticStableFingerprint = (compiled: CompiledDslDocument, relocatedConstId?: string) => {
  const canonicalRelocationOrder = <T>(items: readonly T[], idOf: (item: T) => string): readonly T[] => relocatedConstId
    ? [...items.filter(value => idOf(value) !== relocatedConstId), ...items.filter(value => idOf(value) === relocatedConstId)]
    : items;
  const analysis = compiled.moduleSemanticAnalysis;
  if (!analysis) return null;
  const targetFingerprint = (target: unknown): unknown => {
    if (!target || typeof target !== "object") return target;
    const value = target as Record<string, unknown>;
    if (value.kind === "parameter" || value.kind === "parameterProperty" || value.kind === "recordParameter") return { kind: value.kind, definitionStatementId: value.definitionStatementId, parameterIndex: value.parameterIndex };
    if (value.kind === "recordValue") return { kind: value.kind, statementId: value.statementId, typeIdentity: value.typeIdentity };
    if (value.kind === "recordField") return {
      kind: value.kind,
      record: targetFingerprint(value.record),
      field: value.field
    };
    if (value.kind === "sourceGeometry" || value.kind === "sourceGeometryProperty" || value.kind === "moduleLocal" || value.kind === "iteration") return { kind: value.kind, statementId: value.statementId, variableIndex: value.variableIndex ?? null };
    if (value.kind === "documentBinding") return { kind: value.kind, bindingId: value.bindingId };
    if (value.kind === "deferredModuleScalarExport" || value.kind === "deferredModuleExport" || value.kind === "deferredModuleExportProperty") {
      const instance = analysis.instancesByStatementId.get(value.instanceStatementId as string);
      const callee = instance?.callee;
      const definition = callee?.definition ?? (callee && (
        !callee.definitionDocumentId || callee.definitionDocumentId === analysis.documentId
      ) ? analysis.definitionsByStatementId.get(callee.definitionStatementId) : undefined);
      const exported = definition?.exports.find((entry) => entry.name === value.exportName);
      return {
        kind: value.kind,
        instanceStatementId: value.instanceStatementId,
        exportedStatementId: value.exportedStatementId ?? exported?.exportedStatementId ?? null,
        exportedIdentity: value.exportedIdentity ?? exported?.exportedIdentity ?? null,
        property: value.property ?? null,
        pointKey: value.pointKey ?? null,
        stagePath: value.stagePath ?? null
      };
    }
    if (value.kind === "deferredModuleRecordExport") {
      return {
        kind: value.kind,
        instanceStatementId: value.instanceStatementId,
        exportedStatementId: value.exportedStatementId,
        typeIdentity: value.typeIdentity
      };
    }
    return value.kind;
  };
  const expressionFingerprint = (expression: { references: readonly { resolution: string; target: unknown }[]; geometryProperties: readonly { resolution: string; target: unknown }[] } | null) => expression && ({
    references: expression.references.map((reference) => [reference.resolution, targetFingerprint(reference.target)]),
    geometryProperties: expression.geometryProperties.map((reference) => [reference.resolution, targetFingerprint(reference.target)])
  });
  const geometryFingerprint = (reference: { resolution: string; target: unknown; coordinate: { x: Parameters<typeof expressionFingerprint>[0]; y: Parameters<typeof expressionFingerprint>[0] } | null }) => ({
    resolution: reference.resolution,
    target: targetFingerprint(reference.target),
    coordinate: reference.coordinate ? { x: expressionFingerprint(reference.coordinate.x), y: expressionFingerprint(reference.coordinate.y) } : null
  });
  const geometryArrayAnalysis = compiled.sourceLexicalNamespace?.geometryArraySemanticAnalysis;
  const geometryArrayAliasTargetFingerprint = (targetValueId: string): unknown => {
    const deferred = parseGeometryArrayDeferredModuleExportId(targetValueId);
    if (!deferred) return targetValueId;
    const instance = analysis.instancesByStatementId.get(deferred.instanceStatementId);
    const callee = instance?.callee;
    const foreign = callee?.definitionDocumentId !== undefined && callee.definitionDocumentId !== analysis.documentId;
    const foreignExport = foreign ? callee.definition?.exports.find(entry => entry.name === deferred.exportName) : undefined;
    const definitionIndex = foreign ? undefined : callee?.definitionStatementIndex;
    const exported = definitionIndex === undefined
      ? null
      : geometryArrayAnalysis?.values.find((value) =>
          value.ownerModuleDefinitionStatementIndex === definitionIndex &&
          value.exported &&
          value.name === deferred.exportName
        ) ?? null;
    return {
      kind: "deferredModuleArrayExport",
      instanceStatementId: deferred.instanceStatementId,
      exportedStatementId: foreignExport?.exportedStatementId ?? exported?.statementId ?? null,
      exportedIdentity: foreignExport?.exportedIdentity ?? null
    };
  };
  const geometryArrayTargetFingerprint = (target: unknown): unknown => {
    if (!target || typeof target !== "object") return target;
    const value = target as Record<string, unknown>;
    if (value.kind === "geometry") {
      return {
        kind: value.kind,
        statementId: value.statementId,
        interfaceType: value.interfaceType,
        pointKey: value.pointKey ?? null
      };
    }
    if (value.kind === "moduleParameter") {
      return {
        kind: value.kind,
        definitionStatementId: value.definitionStatementId,
        parameterIndex: value.parameterIndex,
        interfaceType: value.interfaceType,
        pointKey: value.pointKey ?? null
      };
    }
    if (value.kind === "coordinate") return { kind: value.kind, source: value.source };
    return value.kind;
  };
  const publicLayerSelections = [
    ...(compiled.document?.printOutputs ?? []), ...(compiled.document?.svgOutputs ?? [])
  ].map(output => output.layers.flatMap((layer, index) => {
    const proof = layer.publicLayer;
    return proof ? [[index, proof.receiverStatementId, proof.instancePath, proof.moduleStatementId,
      proof.slotBlockStatementId, proof.slotEntryIndex, proof.layerStatementId, proof.documentId ?? null]] : [];
  }));
  const styleProperties = new Map(compiled.statements.flatMap((statement, index) =>
    statement.kind === "modifierProperty" && isModifierColorProperty(statement.property.key)
      ? [[index, { segments: statement.physicalSpan.segments, public: publicStyleProperty(statement) }]] as const
      : []));
  const styleReferences = styleProperties.size ? createDslSemanticOccurrenceIndex(compiled).occurrences.flatMap(occurrence => {
    const index = statementIndexForOffset(compiled, occurrence.from);
    const property = styleProperties.get(index);
    if (!property?.segments.some(segment => occurrence.from >= segment.from && occurrence.to <= segment.to)) return [];
    // A recompile still succeeds when a bare parameter is renamed to a
    // reserved role or captured by a closer const. Its authored parameter
    // occurrence must survive the same semantic-preservation check.
    const parameter = occurrence.identity.kind === "module" && occurrence.identity.target.kind === "moduleParameter";
    return property.public || parameter ? [[index, dslSemanticIdentityKey(occurrence.identity)]] : [];
  }) : [];
  return JSON.stringify({
    styleReferences,
    publicLayerSelections,
    definitions: analysis.definitions.map((definition) => ({
      id: definition.statementId,
      body: canonicalRelocationOrder(definition.bodyStatementIds, id => id),
      parameters: definition.parameters.map((parameter) => ({ index: parameter.parameterIndex, type: parameter.type, recordTypeIdentity: parameter.recordTypeIdentity, default: expressionFingerprint(parameter.defaultExpression) })),
      locals: canonicalRelocationOrder(definition.localScalars, local => local.statementId).map((local) => ({ id: local.statementId, type: local.type, initializer: expressionFingerprint(local.initializer) })),
      records: canonicalRelocationOrder(definition.recordValues, record => record.value.statementId).map((record) => ({
        id: record.value.statementId,
        typeIdentity: record.value.typeIdentity,
        reference: record.value.reference?.targetTypeIdentity ?? null,
        constructor: record.value.constructor
          ? {
              typeIdentity: record.value.constructor.targetTypeIdentity,
              fields: record.value.constructor.fields.map((field) => [field.field, field.expectedType])
            }
          : null,
        target: targetFingerprint(record.target),
        fields: record.fields.map((field) => ({ field: field.field, expression: expressionFingerprint(field.expression) }))
      })),
      publicLayers: (definition.sourceExportEntries ?? []).flatMap(slot => slot.layerKeywordSpan ? [{
        block: slot.blockStatementId, index: slot.entryIndex, target: slot.targetStatementId,
        segments: slot.declarationStatementIds
      }] : []),
      exports: definition.exports.map((entry) => entry.kind === "geometry"
        ? { id: entry.exportedStatementId, kind: entry.kind, category: entry.category,
            ...(entry.sourceSlot?.conditionalPoint ? {
              declaredValueType: entry.declaredValueType, guard: entry.sourceSlot.conditionalPoint.guardStatementId,
              branch: entry.sourceSlot.conditionalPoint.branch, target: entry.sourceSlot.targetStatementId,
              path: entry.sourceSlot.declarationStatementIds
            } : {}) }
        : entry.kind === "record"
          ? { id: entry.exportedStatementId, kind: entry.kind, typeIdentity: entry.typeIdentity }
          : entry.kind === "scalar"
            ? { id: entry.exportedStatementId, kind: entry.kind, declaredType: entry.declaredType, bindingKind: entry.bindingKind }
            : { id: entry.exportedStatementId, kind: entry.kind, valueType: entry.valueType })
    })),
    instances: analysis.instances.map((instance) => ({
      id: instance.statementId,
      callee: instance.callee?.definitionStatementId ?? null,
      resolution: instance.calleeResolution,
      bindings: instance.parameterBindings.map((binding) => ({
        index: binding.parameterIndex,
        argument: binding.argumentIndex,
        default: binding.usesDefault,
        value: binding.value?.kind === "scalar"
          ? { kind: "scalar", expression: expressionFingerprint(binding.value.expression) }
          : binding.value?.kind === "geometry"
            ? { kind: "geometry", reference: geometryFingerprint(binding.value.reference) }
          : binding.value?.kind === "record"
            ? {
                kind: "record",
                reference: {
                  resolution: binding.value.reference.resolution,
                  target: targetFingerprint(binding.value.reference.target),
                  typeIdentity: binding.value.reference.typeIdentity,
                  constructor: binding.value.reference.constructor
                    ? {
                        targetTypeIdentity: binding.value.reference.constructor.targetTypeIdentity,
                        fields: binding.value.reference.constructor.fields.map((field) => [field.field, field.expectedType, expressionFingerprint(field.expression)])
                      }
                    : null
                }
              }
            : null
      }))
    })),
    bodies: analysis.definitions.flatMap((definition) => canonicalRelocationOrder(definition.bodyStatements, body => body.statementId).map((body) => ({
      id: body.statementId,
      scalar: body.scalarExpressions.map((site) => [site.parameterKey, expressionFingerprint(site.expression)]),
      geometry: body.geometryReferences.map((site) => [site.parameterKey, geometryFingerprint(site.reference)]),
      templates: body.textTemplateHoles.map((site) => expressionFingerprint(site.expression)),
      scalarTarget: targetFingerprint(body.scalarTarget)
    }))),
    roots: [...analysis.rootGeometryReferencesByStatementId].map(([id, refs]) => [id, refs.map((site) => geometryFingerprint(site.reference))]),
    scalarRoots: [...analysis.rootScalarExpressionsByStatementId].map(([id, site]) => [id, expressionFingerprint(site.expression)]),
    geometryArrays: geometryArrayAnalysis ? {
      values: canonicalRelocationOrder(geometryArrayAnalysis.values, value => value.statementId).map((value) => ({
        id: value.statementId,
        type: value.type,
        owner: value.ownerModuleDefinitionStatementIndex === null
          ? null
          : compiled.statementMap?.statementIdByStatementIndex?.get(value.ownerModuleDefinitionStatementIndex) ?? value.ownerModuleDefinitionStatementIndex,
        exported: value.exported,
        value: value.value?.kind === "alias"
          ? { kind: "alias", type: value.value.type, target: geometryArrayAliasTargetFingerprint(value.value.targetValueId) }
          : value.value?.kind === "literal"
            ? {
                kind: "literal",
                type: value.value.type,
                members: value.value.members.map((member) => ({
                  interfaceType: member.interfaceType,
                  target: geometryArrayTargetFingerprint(member.target)
                }))
              }
            : null
      })),
      parameters: geometryArrayAnalysis.moduleParameters.map((parameter) => ({
        definitionStatementId: parameter.definitionStatementId,
        parameterIndex: parameter.parameterIndex,
        type: parameter.type,
        optional: parameter.optional
      }))
    } : null
  });
};

const compileWithStableIds = compileSourceSemanticRenameCandidate;

type RenameReplacement = {
  from: number;
  to: number;
  oldName: string;
  newName: string;
};

export const shorthandRenameReplacement = (
  sourceText: string,
  compiled: CompiledDslDocument,
  index: ReturnType<typeof createModuleSemanticRangeIndex>,
  token: ReturnType<typeof createModuleSemanticRangeIndex>["tokens"][number],
  target: ModuleSemanticTarget,
  oldName: string,
  newName: string
): RenameReplacement | null => {
  if (sourceText.slice(token.from, token.to) !== oldName) return null;
  const exportSlot = moduleExportShorthandSlotAt(compiled, token.from, token.to);
  const labelTarget = exportSlot ?? moduleShorthandParameterTargetAt(compiled, token.from, token.to);
  if (!labelTarget) return null;
  const labelTargetKey = moduleSemanticTargetKey(labelTarget);
  const overlappingKeys = new Set(
    index.tokens
      .filter((candidate) => candidate.from === token.from && candidate.to === token.to)
      .map((candidate) => moduleSemanticTargetKey(candidate.target))
  );
  const targetKey = moduleSemanticTargetKey(target);
  if (!overlappingKeys.has(labelTargetKey) || !overlappingKeys.has(targetKey) || overlappingKeys.size < 2) return null;
  const targetPrefix = exportSlot?.namespace === "layer" ? "layer " : "";
  return targetKey === labelTargetKey
    ? { from: token.from, to: token.to, oldName, newName: `${newName}: ${targetPrefix}${oldName}` }
    : { from: token.from, to: token.to, oldName, newName: `${oldName}: ${targetPrefix}${newName}` };
};

const directConstSlotFor = (compiled: CompiledDslDocument, target: ModuleSemanticTarget) => {
  if (target.kind !== "moduleSource" && target.kind !== "moduleExportSlot") return null;
  const ids = compiled.statementMap?.statementIdByStatementIndex;
  if (!ids) return null;
  const hits = (compiled.moduleSemanticAnalysis?.definitions ?? []).flatMap(definition =>
    (definition.sourceExportEntries ?? []).flatMap(slot => {
      const matches = target.kind === "moduleExportSlot"
        ? !target.namespace && definition.statementId === target.moduleStatementId &&
          slot.blockStatementId === target.statementId && slot.entryIndex === target.entryIndex
        : slot.targetStatementId === target.statementId;
      if (!matches) return [];
      const blockIndex = compiled.statements.findIndex((node, index) =>
        node.kind === "moduleExportBlock" && ids.get(index) === slot.blockStatementId && !!node.entries[slot.entryIndex]?.directConstSpan);
      const declarationIndex = compiled.statements.findIndex((node, index) =>
        node.kind === "typedDeclaration" && node.directModuleExportConst === true && ids.get(index) === slot.targetStatementId);
      return blockIndex < 0 || declarationIndex < 0 ? [] : [{ slot, blockIndex, declarationIndex }];
    })
  );
  return hits.length === 1 ? hits[0]! : null;
};

const analyzeDirectConstRename = (
  sourceText: string, compiled: CompiledDslDocument, target: ModuleSemanticTarget, oldName: string, newName: string,
  direct: NonNullable<ReturnType<typeof directConstSlotFor>>,
  compileCandidate?: ModuleRenameCandidateCompiler
): ModuleRenameAnalysis => {
  const { slot, blockIndex, declarationIndex } = direct;
  const renameRole = target.kind === "moduleExportSlot" ? "public" : "backing";
  const declaration = compiled.statements[declarationIndex]!;
  const anchor = declaration.namePhysicalSpan?.segments[0];
  if (!anchor || sourceText.slice(anchor.from, anchor.to) !== oldName) return { verdict: "rejected", reason: "span-mismatch" };
  const before = createDslSemanticOccurrenceIndex(compiled).occurrences;
  const expectedTarget = moduleSemanticTargetKey(target);
  const backingIdentity = (identity: (typeof before)[number]["identity"]) =>
    identity.kind === "module" && identity.target.kind === "moduleSource" && identity.target.statementId === slot.targetStatementId ||
    identity.kind === "recordValue" && identity.statementId === slot.targetStatementId;
  const references = before.filter(occurrence => occurrence.kind === "reference" &&
    (renameRole === "backing" ? backingIdentity(occurrence.identity) :
      occurrence.identity.kind === "module" && moduleSemanticTargetKey(occurrence.identity.target) === expectedTarget));
  const additional: ExactRenameEdit[] = references.map(token => ({
    from: token.from, to: token.to, expectedText: oldName, newText: newName
  }));
  const inside = additional.filter(edit => edit.from >= declaration.documentRange.from && edit.to <= declaration.documentRange.to);
  const outside = additional.filter(edit => !inside.includes(edit));
  const plan = planDirectConstRelocation({ sourceText, compiled, blockIndex, declarationIndex,
    entryIndex: slot.entryIndex, renameRole, newName, internalEdits: inside });
  if (!plan || outside.some(edit => sourceText.slice(edit.from, edit.to) !== edit.expectedText)) return { verdict: "rejected", reason: "span-mismatch" };
  const edits = [plan.insertion, plan.mapping, ...outside].sort((a, b) => a.from - b.from || a.to - b.to);
  if (edits.some((edit, index) => index > 0 && edits[index - 1]!.to > edit.from)) return { verdict: "rejected", reason: "overlap" };
  const candidate = edits.reduceRight((text, edit) => text.slice(0, edit.from) + edit.newText + text.slice(edit.to), sourceText);
  const after = compileCandidate ? compileCandidate(candidate, compiled)
    : compileSourceSemanticRenameCandidate(candidate, compiled, undefined, { plan, additionalEdits: outside });
  if (!after || after.spans.sourceMap.source !== candidate || after.diagnostics.some(d => d.severity === "error") ||
      moduleSemanticStableFingerprint(after, slot.targetStatementId) !== moduleSemanticStableFingerprint(compiled, slot.targetStatementId))
    return { verdict: "rejected", reason: "capture" };

  // Preserve all indexed identities, allowing precisely one new reference to
  // the backing const at the explicit mapping's right token.
  const mapped = createDslSemanticOccurrenceIndex(after).occurrences;
  const slotId = (item: (typeof mapped)[number]) => item.identity.kind === "module" &&
    item.identity.target.kind === "moduleExportSlot" && item.identity.target.statementId === slot.blockStatementId &&
    item.identity.target.entryIndex === slot.entryIndex;
  const backing = (item: (typeof mapped)[number]) => backingIdentity(item.identity);
  const lengthDeltaBefore = (offset: number, replacements: readonly ExactRenameEdit[], skipAt?: number) =>
    replacements.reduce((delta, edit) => delta + (edit.to <= offset && !(edit.from === edit.to && edit.from === skipAt)
      ? edit.newText.length - (edit.to - edit.from) : 0), 0);
  const declarationAt = plan.insertion.from + lengthDeltaBefore(plan.insertion.from, edits, plan.insertion.from) +
    (/^[ \t]*/.exec(plan.insertion.newText)?.[0].length ?? 0);
  const slotAt = plan.mapping.from + lengthDeltaBefore(plan.mapping.from, edits);
  const newPublicName = renameRole === "public" ? newName : oldName;
  const newBackingName = renameRole === "backing" ? newName : oldName;
  const added = { from: slotAt + newPublicName.length + 2, to: slotAt + newPublicName.length + 2 + newBackingName.length };
  const movedEdits = renameRole === "backing" ? [...inside, { ...plan.nameRange, expectedText: oldName, newText: newName }] : [];
  const actual = new Set(mapped.map(item => JSON.stringify([item.kind, item.from, item.to, dslSemanticIdentityKey(item.identity)])));
  const rhs = mapped.find(item => backing(item) && item.kind === "reference" && item.from === added.from && item.to === added.to);
  if (!rhs || actual.size !== before.length + 1) return { verdict: "rejected", reason: "capture" };
  actual.delete(JSON.stringify([rhs.kind, rhs.from, rhs.to, dslSemanticIdentityKey(rhs.identity)]));
  for (const item of before) {
    let from: number, to: number;
    if (item.kind === "declaration" && item.from === anchor.from && item.to === anchor.to && slotId(item)) {
      from = slotAt; to = from + newPublicName.length;
    } else if (item.from >= plan.declarationRange.from && item.to <= plan.declarationRange.to) {
      from = declarationAt + item.from - plan.declarationRange.from + lengthDeltaBefore(item.from, movedEdits);
      to = declarationAt + item.to - plan.declarationRange.from + lengthDeltaBefore(item.to, movedEdits);
    } else {
      from = item.from + lengthDeltaBefore(item.from, edits);
      to = item.to + lengthDeltaBefore(item.to, edits);
    }
    if (!actual.delete(JSON.stringify([item.kind, from, to, dslSemanticIdentityKey(item.identity)]))) return { verdict: "rejected", reason: "capture" };
  }
  if (actual.size) return { verdict: "rejected", reason: "capture" };
  return { verdict: "ok", target, oldName, newName, entries: [], directEdits: edits,
    directRelocation: { plan, additionalEdits: outside, backingId: slot.targetStatementId } };
};

const unusedStyleWarningOwner = (compiled: CompiledDslDocument, diagnostic: DslDiagnostic) => {
  const span = diagnostic.physicalSpan;
  if (diagnostic.severity !== "warning" || diagnostic.code !== "unused-drawing-style" ||
      !span || span.sourceRevision !== compiled.spans.sourceMap.sourceRevision || span.segments.length !== 1) return null;
  const segment = span.segments[0]!;
  const styles = compiled.sourceLexicalNamespace?.styleDeclarations.filter(declaration => {
    const name = declaration.statement.namePhysicalSpan;
    return name?.sourceRevision === span.sourceRevision && name.segments.length === 1 &&
      name.segments[0]?.from === segment.from && name.segments[0]?.to === segment.to;
  });
  return styles?.length === 1 ? styles[0]!.statementId : null;
};

const mayKeepExistingUnusedStyleWarning = (
  before: CompiledDslDocument, after: CompiledDslDocument, target: ModuleSemanticTarget
) => {
  if (target.kind !== "moduleSource" || !before.moduleSemanticAnalysis) return false;
  const definition = before.moduleSemanticAnalysis.definitions.find(owner =>
    owner.localScalars.some(scalar => scalar.statementId === target.statementId && scalar.type?.kind === "number"));
  if (!definition || definition.exports.some(entry => entry.exportedStatementId === target.statementId) ||
      definition.sourceExportEntries?.some(entry => entry.targetStatementId === target.statementId)) return false;

  const prior = new Map<string, string>();
  for (const diagnostic of before.diagnostics) {
    const owner = unusedStyleWarningOwner(before, diagnostic);
    if (owner !== null) prior.set(owner, diagnostic.message);
  }
  return after.diagnostics.every(diagnostic => {
    const owner = unusedStyleWarningOwner(after, diagnostic);
    return owner !== null && prior.get(owner) === diagnostic.message;
  });
};

export const analyzeModuleSemanticRename = (
  sourceText: string,
  compiled: CompiledDslDocument,
  target: ModuleSemanticTarget,
  newName: string,
  options: ModuleSemanticRenameOptions = {}
): ModuleRenameAnalysis => {
  if (!compiled.statementMap || !compiled.sourceLexicalNamespace) return { verdict: "rejected", reason: "stale" };
  if (sourceText.replace(/\r\n/g, "\n") !== compiled.spans.sourceMap.source) return { verdict: "rejected", reason: "stale" };
  if (!validIdentifier(newName)) return { verdict: "rejected", reason: "invalid-name", detail: "名前をDSL識別子として安全に表現できません。" };
  const index = createModuleSemanticRangeIndex(compiled);
  const group = directSavedModuleGroup(compiled, target);
  const groupOccurrences = group ? canonicalModuleOccurrences(compiled, target) : null;
  if (group) {
    const authored = declarationNameRange(group.declaration);
    const canonical = groupOccurrences?.declaration;
    if (!groupOccurrences || !authored || !canonical || authored.from !== canonical.from || authored.to !== canonical.to) {
      return { verdict: "rejected", reason: "target-not-found" };
    }
    // Never partly rename an authored Group with additional unsupported uses
    // such as a bare whole-Group operand.
    if (groupOccurrences.tokens.some(token => (token.from !== canonical.from || token.to !== canonical.to) &&
        sourceText.slice(token.to, token.to + 2) !== "::")) return { verdict: "rejected", reason: "span-mismatch" };
  }
  const geometryArrayOccurrences = target.kind === "moduleSource" &&
    compiled.sourceLexicalNamespace.geometryArraySemanticAnalysis?.valuesByStatementId.has(target.statementId)
    ? canonicalModuleOccurrences(compiled, target)
    : null;
  const parameterOccurrences = target.kind === "moduleParameter" || target.kind === "moduleExportSlot"
    ? canonicalModuleOccurrences(compiled, target) : null;
  const authoredGeometryOccurrences = target.kind === "moduleSource" && compiled.moduleSemanticAnalysis?.stagedRootScalarReferenceRoles &&
    compiled.moduleSemanticAnalysis.definitions.some(definition => definition.exports.some(member =>
      member.kind === "geometry" && member.exportedStatementId === target.statementId))
    ? canonicalModuleOccurrences(compiled, target) : null;
  const geometryArrayOnly = geometryArrayOccurrences !== null && !compiled.moduleSemanticAnalysis;
  if (!compiled.moduleSemanticAnalysis && !geometryArrayOnly) return { verdict: "rejected", reason: "stale" };
  const direct = directConstSlotFor(compiled, target);
  const directName = direct && compiled.statements[direct.declarationIndex]?.namePhysicalSpan;
  const declaration = groupOccurrences?.declaration ?? moduleSemanticDeclarationRange(index, target) ?? geometryArrayOccurrences?.declaration ??
    (directName?.segments.length === 1 ? directName.segments[0] : undefined);
  if (!declaration) return { verdict: "rejected", reason: "target-not-found" };
  const oldName = sourceText.slice(declaration.from, declaration.to);
  if (!oldName || !validIdentifier(oldName)) return { verdict: "rejected", reason: "span-mismatch" };
  if (newName === oldName) return { verdict: "ok", target, oldName, newName, entries: [] };
  const collision = sameScopeCollision(compiled, index, target, newName);
  if (collision) {
    return {
      verdict: "rejected",
      reason: "same-scope-collision",
      detail: collision.conflictingName,
      ...(collision.conflictingRange ? { conflictingRange: collision.conflictingRange } : {}),
      ...(collision.conflictingGroup ? { conflictingGroup: collision.conflictingGroup } : {})
    };
  }
  if (direct) return analyzeDirectConstRename(sourceText, compiled, target, oldName, newName, direct, options.compileCandidate);
  const targetKey = moduleSemanticTargetKey(target);
  const entries: SourceSemanticRenameSpliceEntry[] = [];
  const seen = new Set<string>();
  const isPublicLayerReceiver = target.kind === "moduleInstance" && [
    ...(compiled.document?.printOutputs ?? []), ...(compiled.document?.svgOutputs ?? [])
  ].some(output => output.layers.some(layer => layer.publicLayer?.receiverStatementId === target.statementId));
  const receiverOccurrences = target.kind === "moduleInstance" &&
    (isPublicLayerReceiver || compiled.statements.some(publicStyleProperty))
    ? canonicalModuleOccurrences(compiled, target) : null;
  if (isPublicLayerReceiver && !receiverOccurrences) return { verdict: "rejected", reason: "span-mismatch" };
  const selectorReceivers = isPublicLayerReceiver ? receiverOccurrences?.tokens : receiverOccurrences?.tokens.filter(token =>
    publicStyleProperty(compiled.statements[statementIndexForOffset(compiled, token.from)]));
  const tokens = groupOccurrences?.tokens ?? parameterOccurrences?.tokens ?? authoredGeometryOccurrences?.tokens ?? geometryArrayOccurrences?.tokens ??
    (selectorReceivers?.length ? [...index.tokens, ...selectorReceivers] : index.tokens);
  const extractStages = staticExtractPartStageOccurrences(compiled, index, target);
  for (const token of extractStages.length ? [...tokens, ...extractStages] : tokens) {
    if (moduleSemanticTargetKey(token.target) !== targetKey) continue;
    const statementIndex = statementIndexForOffset(compiled, token.from);
    if (statementIndex < 0 || token.to <= token.from || sourceText.slice(token.from, token.to) !== oldName) {
      return { verdict: "rejected", reason: "span-mismatch" };
    }
    const replacement = shorthandRenameReplacement(sourceText, compiled, index, token, target, oldName, newName) ?? {
      from: token.from,
      to: token.to,
      oldName: sourceText.slice(token.from, token.to),
      newName
    };
    const key = `${replacement.from}:${replacement.to}`;
    if (seen.has(key)) continue;
    seen.add(key);
    entries.push({ statementIndex, span: { start: 0, end: 0 }, oldName: replacement.oldName, newName: replacement.newName, physicalSpan: {
      segments: [{ from: replacement.from, to: replacement.to }], sourceRevision: compiled.spans.sourceMap.sourceRevision
    }});
  }
  if (entries.length === 0) return { verdict: "rejected", reason: "target-not-found" };
  const replacements = [...entries].sort((a, b) => (a.physicalSpan!.segments[0].from - b.physicalSpan!.segments[0].from));
  for (let index = 1; index < replacements.length; index += 1) {
    if (replacements[index].physicalSpan!.segments[0].from < replacements[index - 1].physicalSpan!.segments[0].to) return { verdict: "rejected", reason: "overlap" };
  }
  const candidate = sourceText.replace(/\r\n/g, "\n");
  const edited = replacements.reduceRight((text, entry) => {
    const span = entry.physicalSpan!.segments[0];
    return `${text.slice(0, span.from)}${entry.newName}${text.slice(span.to)}`;
  }, candidate);
  const after = options.compileCandidate
    ? options.compileCandidate(edited, compiled)
    : compileWithStableIds(edited, compiled);
  const geometryArrayStillResolves = geometryArrayOnly && target.kind === "moduleSource" && after?.sourceLexicalNamespace?.geometryArraySemanticAnalysis?.valuesByStatementId.has(target.statementId);
  if (
    !after ||
    (after.diagnostics.length > 0 && !mayKeepExistingUnusedStyleWarning(compiled, after, target)) ||
    (geometryArrayOnly ? !geometryArrayStillResolves : !after.moduleSemanticAnalysis || moduleSemanticStableFingerprint(after) !== moduleSemanticStableFingerprint(compiled))
  ) {
    return { verdict: "rejected", reason: "capture" };
  }
  if (group) {
    const candidateGroup = directSavedModuleGroup(after, target);
    const canonical = candidateGroup && canonicalModuleOccurrences(after, target);
    if (!after.document || !candidateGroup || candidateGroup.ownerId !== group.ownerId ||
        candidateGroup.declaration.name !== newName || candidateGroup.dependencyFingerprints !== group.dependencyFingerprints ||
        !canonical || canonical.tokens.length !== replacements.length) return { verdict: "rejected", reason: "capture" };
    const actual = new Set(canonical.tokens.map(({ from, to }) => `${from}:${to}`));
    let shift = 0;
    for (const entry of replacements) {
      const range = entry.physicalSpan!.segments[0]!;
      const from = range.from + shift;
      shift += entry.newName.length - (range.to - range.from);
      if (!actual.delete(`${from}:${from + entry.newName.length}`)) return { verdict: "rejected", reason: "capture" };
    }
  }
  return { verdict: "ok", target, oldName, newName, entries };
};

const recordSemanticStableFingerprint = (compiled: CompiledDslDocument) => {
  const analysis = compiled.sourceLexicalNamespace?.recordSemanticAnalysis;
  if (!analysis) return null;
  return JSON.stringify({
    definitions: [...analysis.definitionsByStatementId.values()].map((definition) => ({
      id: definition.statementId,
      fields: readableRecordFields(definition).map((field) => ({ index: field.fieldIndex, type: field.type }))
    })),
    values: [...analysis.valuesByStatementId.values()].map((value) => ({
      id: value.statementId,
      typeIdentity: value.typeIdentity,
      typeReference: [value.typeReference.typeIdentity, value.typeReference.resolution],
      reference: value.reference?.targetTypeIdentity ?? null,
      constructor: value.constructor
        ? {
            targetTypeIdentity: value.constructor.targetTypeIdentity,
            fields: value.constructor.fields.map((field) => [field.field, field.expectedType])
          }
        : null
    })),
    parameters: analysis.moduleParameters.map((parameter) => ({
      definitionStatementId: parameter.definitionStatementId,
      parameterIndex: parameter.parameterIndex,
      typeIdentity: parameter.typeIdentity,
      typeReference: [parameter.typeReference.typeIdentity, parameter.typeReference.resolution]
    }))
  });
};

const recordRenameCollision = (
  compiled: CompiledDslDocument,
  target: RecordRenameTarget,
  newName: string,
  occurrenceIndex: ReturnType<typeof createDslSemanticOccurrenceIndex>
): ModuleRenameCollision | "target-not-found" | null => {
  const namespace = compiled.sourceLexicalNamespace;
  const records = namespace?.recordSemanticAnalysis;
  if (!namespace || !records) return { conflictingName: newName };
  if (target.kind === "recordField") {
    const definition = records.definitionsByStatementId.get(target.field.recordStatementId);
    const conflict = definition ? readableRecordFields(definition).find(field => field.fieldIndex !== target.field.fieldIndex && field.name === newName) : undefined;
    if (!conflict) return null;
    const identity = dslSemanticIdentityKey({ kind: "recordField", field: conflict.identity });
    const range = occurrenceIndex.occurrences.find((occurrence) =>
      occurrence.kind === "declaration" && dslSemanticIdentityKey(occurrence.identity) === identity
    );
    return { conflictingName: conflict.name, ...(range ? { conflictingRange: { from: range.from, to: range.to } } : {}) };
  }
  let lexicalId = target.statementId;
  let recordStatementIndex: number | undefined;
  if (target.kind === "recordType") {
    const definition = records.definitionsByStatementId.get(target.statementId);
    if (!definition || records.definitionsByStatementIndex.get(definition.statementIndex) !== definition) {
      return "target-not-found";
    }
    const statement = compiled.statements[definition.statementIndex];
    const rawId = compiled.statementMap?.statementIdByStatementIndex?.get(definition.statementIndex);
    const documentId = compiled.moduleRuntimeContext?.rootDocumentId;
    if (statement?.kind !== "recordDefinition" || rawId === undefined ||
        definition.statementId !== (documentId ? documentRecordTypeIdentity(documentId, rawId) : rawId)) {
      return "target-not-found";
    }
    lexicalId = rawId;
    recordStatementIndex = definition.statementIndex;
  }
  const declarations = namespace.allDeclarations.filter((candidate) =>
    candidate.statementId === lexicalId &&
    (target.kind === "recordType"
      ? candidate.kind === "recordDefinition" && candidate.statementIndex === recordStatementIndex
      : candidate.kind === "recordValue")
  );
  const declaration = declarations[0];
  if (target.kind === "recordType" && declarations.length !== 1) return "target-not-found";
  if (!declaration) return { conflictingName: newName };
  const conflict = sourceDeclarationsInNamespace(namespace.declarationsByScopeAndName.get(declaration.scopeId)?.get(newName) ?? [])
    .find((candidate) => candidate.statementId !== lexicalId);
  if (!conflict) return null;
  const range = conflict.nameSpan
    ? occurrenceIndex.occurrences.find((occurrence) => occurrence.kind === "declaration" && occurrence.from >= 0 && occurrence.to > occurrence.from &&
        occurrence.from === (conflict.statement.namePhysicalSpan?.segments[0]?.from ?? -1) &&
        occurrence.to === (conflict.statement.namePhysicalSpan?.segments[0]?.to ?? -1))
    : undefined;
  return { conflictingName: conflict.name, ...(range ? { conflictingRange: { from: range.from, to: range.to } } : {}) };
};

/** Safe source-semantic rename for nominal record identities. This deliberately
 * uses the same occurrence index, compile-after-splice, stable statement IDs,
 * and physical splice projection as Module rename. */
export const analyzeRecordSemanticRename = (
  sourceText: string,
  compiled: CompiledDslDocument,
  target: RecordRenameTarget,
  newName: string
): RecordRenameAnalysis => {
  if (!compiled.statementMap || !compiled.sourceLexicalNamespace) return { verdict: "rejected", reason: "stale" };
  if (sourceText.replace(/\r\n/g, "\n") !== compiled.spans.sourceMap.source) return { verdict: "rejected", reason: "stale" };
  if (!validIdentifier(newName)) return { verdict: "rejected", reason: "invalid-name", detail: "名前をDSL識別子として安全に表現できません。" };

  const occurrenceIndex = createDslSemanticOccurrenceIndex(compiled);
  const identityKey = dslSemanticIdentityKey(target);
  const occurrences = occurrenceIndex.occurrences.filter((occurrence) => dslSemanticIdentityKey(occurrence.identity) === identityKey);
  const declaration = occurrences.find((occurrence) => occurrence.kind === "declaration");
  if (!declaration || occurrences.filter((occurrence) => occurrence.kind === "declaration").length !== 1) {
    return { verdict: "rejected", reason: "target-not-found" };
  }
  const oldName = sourceText.slice(declaration.from, declaration.to);
  if (!oldName || !validIdentifier(oldName)) return { verdict: "rejected", reason: "span-mismatch" };
  if (newName === oldName) return { verdict: "ok", target, oldName, newName, entries: [] };
  const collision = recordRenameCollision(compiled, target, newName, occurrenceIndex);
  if (collision === "target-not-found") return { verdict: "rejected", reason: "target-not-found" };
  if (collision) return { verdict: "rejected", reason: "same-scope-collision", detail: collision.conflictingName, ...(collision.conflictingRange ? { conflictingRange: collision.conflictingRange } : {}) };

  const moduleIndex = createModuleSemanticRangeIndex(compiled);
  const entries: SourceSemanticRenameSpliceEntry[] = [];
  const seen = new Set<string>();
  for (const occurrence of occurrences) {
    if (occurrence.to <= occurrence.from || sourceText.slice(occurrence.from, occurrence.to) !== oldName) {
      return { verdict: "rejected", reason: "span-mismatch" };
    }
    let from = occurrence.from;
    let to = occurrence.to;
    let expectedText = oldName;
    let replacement = newName;
    if (target.kind === "recordValue") {
      const moduleTarget: ModuleSemanticTarget = { kind: "moduleSource", statementId: target.statementId };
      const moduleToken = moduleIndex.tokens.find((token) => token.from === occurrence.from && token.to === occurrence.to && moduleSemanticTargetKey(token.target) === moduleSemanticTargetKey(moduleTarget));
      if (moduleToken) {
        const shorthand = shorthandRenameReplacement(sourceText, compiled, moduleIndex, moduleToken, moduleTarget, oldName, newName);
        if (shorthand) {
          from = shorthand.from;
          to = shorthand.to;
          expectedText = shorthand.oldName;
          replacement = shorthand.newName;
        }
      }
    }
    const key = `${from}:${to}`;
    if (seen.has(key)) continue;
    seen.add(key);
    entries.push({
      statementIndex: statementIndexForOffset(compiled, occurrence.from),
      span: { start: 0, end: 0 },
      oldName: expectedText,
      newName: replacement,
      physicalSpan: { segments: [{ from, to }], sourceRevision: compiled.spans.sourceMap.sourceRevision }
    });
  }
  if (entries.length === 0) return { verdict: "rejected", reason: "target-not-found" };
  const ordered = [...entries].sort((left, right) => left.physicalSpan!.segments[0]!.from - right.physicalSpan!.segments[0]!.from);
  for (let index = 1; index < ordered.length; index += 1) {
    if (ordered[index]!.physicalSpan!.segments[0]!.from < ordered[index - 1]!.physicalSpan!.segments[0]!.to) return { verdict: "rejected", reason: "overlap" };
  }
  const edited = ordered.reduceRight((text, entry) => {
    const span = entry.physicalSpan!.segments[0]!;
    return `${text.slice(0, span.from)}${entry.newName}${text.slice(span.to)}`;
  }, sourceText.replace(/\r\n/g, "\n"));
  const after = compileWithStableIds(edited, compiled);
  const afterRecords = after?.sourceLexicalNamespace?.recordSemanticAnalysis;
  const renamedDefinition = target.kind === "recordField"
    ? afterRecords?.definitionsByStatementId.get(target.field.recordStatementId) : undefined;
  const targetStillNamed = target.kind === "recordType"
    ? afterRecords?.definitionsByStatementId.get(target.statementId)?.name === newName
    : target.kind === "recordValue"
      ? afterRecords?.valuesByStatementId.get(target.statementId)?.name === newName
      : Boolean(renamedDefinition && readableRecordFields(renamedDefinition).find(field =>
        field.fieldIndex === target.field.fieldIndex)?.name === newName);
  if (
    !after ||
    after.diagnostics.some((diagnostic) => diagnostic.severity === "error") ||
    !after.sourceLexicalNamespace ||
    !afterRecords ||
    !targetStillNamed ||
    recordSemanticStableFingerprint(after) !== recordSemanticStableFingerprint(compiled) ||
    moduleSemanticStableFingerprint(after) !== moduleSemanticStableFingerprint(compiled)
  ) return { verdict: "rejected", reason: "capture" };
  return { verdict: "ok", target, oldName, newName, entries: ordered };
};
