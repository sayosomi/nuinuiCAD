import { isInlineGeometryOperand } from "./moduleSemanticTypes";
import { directParameterForExport } from "./moduleDirectParameterExport";
import { isModuleNumericConstructionInputSlotId } from "./dslConstructionInputMetadata";
import { addModuleGeometryValueExpressionOccurrences } from "./moduleGeometryValueReferenceTraversal";
import { parseDslSourceReference, parseDslSourceReferenceAt } from "./dslReferenceTokens";
import { resolveAuthoredSourceGeometryDeclaration } from "./sourceLexicalNamespaceIndex";
import { isModuleShorthandArgument } from "./dslModuleParser";
import type { DslPhysicalSpan } from "./logicalStatementSourceMap";
import { physicalSpanForLogicalRange } from "./logicalStatementSourceMap";
import type { CompiledDslDocument } from "./dslDocument";
import type {
  ModuleGeometrySourceTarget,
  ModuleScalarExpressionSemantic,
  ModuleInstanceSemantic,
  ModuleParameterSlot,
  ModuleRecordSourceTarget,
  ModuleRecordValueExpressionSemantic,
  ModuleRecordReferenceSemantic,
  ModuleSourceTarget,
  ModuleSemanticAnalysis,
  ModuleSourceExportEntry,
  ResolvedModuleExport
} from "./moduleSemanticTypes";
import type { GenericArraySourceTarget } from "./geometryArraySemanticAnalysis";
import type { DslSpan } from "./dslTypes";
import type { StatementIdentity } from "../document/statementIdentity";
import type { DocumentId, DocumentQualifiedSemanticIdentity } from "../document/multiDocumentPrimitives";
import type { BindingId } from "../scalars/bindingCatalog";
import type { ScopeId } from "../scalars/lexicalScopeIndex";
import { dslRequiredValueTypeOf, isDslGeometryValueType } from "./dslValueTypes";

/** Source identity used by editor operations. It deliberately contains no
 * runtime element id && no name-derived registry key. */
export type ModuleSemanticTarget =
  | { kind: "moduleDefinition"; statementId: StatementIdentity; documentId?: DocumentId }
  | { kind: "moduleParameter"; slot: ModuleParameterSlot; documentId?: DocumentId }
  | { kind: "moduleInstance"; statementId: StatementIdentity }
  | { kind: "moduleSource"; statementId: StatementIdentity; documentId?: DocumentId }
  | { kind: "moduleExportSlot"; statementId: StatementIdentity; moduleStatementId: StatementIdentity; entryIndex: number; namespace?: "layer"; documentId?: DocumentId }
  | { kind: "moduleElementLocalVariable"; statementId: StatementIdentity; variableIndex: number }
  | { kind: "moduleIteration"; statementId: StatementIdentity }
  | { kind: "documentBinding"; bindingId: BindingId };

export type ModuleSemanticToken = {
  from: number;
  to: number;
  target: ModuleSemanticTarget;
};

export type ModuleSemanticStatementRange = { from: number; to: number };

export type ModuleDefinitionFoldBranch = "body" | "parameters";

/**
 * Source-only folding range for a compiled module definition. The stable
 * statement identity is deliberately separate from runtime ElementId state.
 * `anchors` are the compiled opening/closing delimiters used to fail closed
 * while a dirty edit changes the module structure.
 */
export type ModuleDefinitionFoldRange = {
  statementId: StatementIdentity;
  branch: ModuleDefinitionFoldBranch;
  gutterLineFrom: number;
  foldFrom: number;
  foldTo: number;
  anchors: readonly { from: number; to: number }[];
};

export type ModuleSemanticScopeRange = {
  scopeId: ScopeId;
  from: number;
  to: number;
  /** Header/closing anchors; edits touching them invalidate live call-site proof. */
  anchors: readonly { from: number; to: number }[];
};

export type ModuleSemanticRangeIndex = {
  tokens: readonly ModuleSemanticToken[];
  declarationByTarget: ReadonlyMap<string, ModuleSemanticToken>;
  /** Existing compiled Module statements usable for completion identity mapping. */
  statementRanges?: ReadonlyMap<number, ModuleSemanticStatementRange>;
  /** Stale-site markers. These survive token replacement/deletion && never
   * authorize completion || semantic identity reuse. */
  staleStatementRanges?: ReadonlyMap<number, ModuleSemanticStatementRange>;
  /** All last-good statement positions, including non-Module anchors used to
   * place a brand-new Module call without fabricating a StatementIdentity. */
  statementAnchors?: ReadonlyMap<number, ModuleSemanticStatementRange & { scopeId: ScopeId }>;
  /** Structural lexical scope ranges used only for safe live call-site proof. */
  lexicalScopeRanges?: readonly ModuleSemanticScopeRange[];
  /** Stable Module definition body scopes used to distinguish Module-owned
   * dirty statements from ordinary document/group statements. */
  moduleBodyScopeIds?: ReadonlySet<ScopeId>;
  /** False after an edit touches a Module/group structural delimiter. */
  moduleStructureStable?: boolean;
  /** Source-only fold ranges for module definitions, keyed by stable identity. */
  moduleDefinitionFoldRanges?: ReadonlyMap<StatementIdentity, ModuleDefinitionFoldRange>;
  /** Source-only parameter-list fold ranges, keyed by the same stable identity. */
  moduleDefinitionParameterFoldRanges?: ReadonlyMap<StatementIdentity, ModuleDefinitionFoldRange>;
};

export const moduleSemanticTargetKey = (target: ModuleSemanticTarget): string => {
  if (target.kind === "moduleParameter") {
    return target.documentId === undefined
      ? `parameter:${target.slot.definitionStatementId}:${target.slot.parameterIndex}`
      : `foreignParameter:${JSON.stringify([target.documentId, target.slot.definitionStatementId, target.slot.parameterIndex])}`;
  }
  if (target.kind === "documentBinding") return `documentBinding:${target.bindingId}`;
  if (target.kind === "moduleExportSlot") {
    return `moduleExportSlot:${JSON.stringify([target.documentId ?? null, target.moduleStatementId,
      target.statementId, target.entryIndex, ...(target.namespace === "layer" ? ["layer"] : [])])}`;
  }
  if (target.kind === "moduleDefinition" && target.documentId !== undefined) {
    return `foreignModuleDefinition:${JSON.stringify([target.documentId, target.statementId])}`;
  }
  if (target.kind === "moduleSource" && target.documentId !== undefined) {
    return `foreignModuleSource:${JSON.stringify([target.documentId, target.statementId])}`;
  }
  return `${target.kind}:${target.statementId}`;
};

/** A graph-backed target may describe the current document explicitly or
 * implicitly. Canonicalize only a proved self owner; foreign document IDs
 * are essential even when two documents have identical local statement IDs.
 * Both the Module range witness and the shared occurrence index consume this
 * representation before constructing identity keys. */
export const canonicalModuleSemanticTarget = (
  compiled: CompiledDslDocument, target: ModuleSemanticTarget
): ModuleSemanticTarget => {
  if (!("documentId" in target) || target.documentId === undefined) return target;
  const context = compiled.moduleRuntimeContext;
  const analysis = compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis;
  if (!context?.valid || context.rootDocumentId !== target.documentId ||
      context.graph.rootDocumentId !== target.documentId || analysis?.documentId !== target.documentId) return target;
  const document = context.documentFor(target.documentId);
  if (!document || document.source.kind !== "root-current" ||
      document.source.normalizedSource !== compiled.spans.sourceMap.source ||
      document.source.sourceRevision !== compiled.spans.sourceMap.sourceRevision) return target;
  const exactStatement = (id: StatementIdentity) => {
    const index = compiled.statementMap?.statementIndexByStatementId?.get(id);
    return index !== undefined && document.statementIdByStatementIndex.get(index) === id;
  };
  const definitionId = target.kind === "moduleParameter" ? target.slot.definitionStatementId
    : target.kind === "moduleExportSlot" ? target.moduleStatementId : target.statementId;
  if (!exactStatement(definitionId)) return target;
  if (target.kind !== "moduleSource") {
    const definition = analysis.definitionsByStatementId.get(definitionId);
    if (!definition?.identity || definition.identity.documentId !== target.documentId ||
        definition.identity.localIdentity !== definitionId) return target;
    if (target.kind === "moduleParameter" &&
        (definition.parameters[target.slot.parameterIndex]?.parameterIndex !== target.slot.parameterIndex ||
         (target.slot.definitionIdentity && (target.slot.definitionIdentity.documentId !== target.documentId ||
          target.slot.definitionIdentity.localIdentity !== definitionId)))) return target;
    if (target.kind === "moduleExportSlot" && (!exactStatement(target.statementId) ||
        !definition.sourceExportEntries?.some(slot => slot.blockStatementId === target.statementId &&
          slot.entryIndex === target.entryIndex && Boolean(slot.layerKeywordSpan) === (target.namespace === "layer")))) return target;
  }
  const local = { ...target };
  delete local.documentId;
  return local;
};

/** Project the already-resolved collection ID through the same Module
 * target representation as ordinary scalar/geometry references. */
export const moduleCollectionSourceTarget = (
  compiled: CompiledDslDocument, targetValueId: string
): ModuleSemanticTarget | null => {
  const collections = compiled.sourceLexicalNamespace?.geometryArraySemanticAnalysis;
  if (!collections) return null;
  const value = collections.genericValuesByStatementId.get(targetValueId) ?? collections.valuesByStatementId.get(targetValueId);
  if (value) return { kind: "moduleSource", statementId: value.statementId };
  const matches = (candidate: {definitionStatementId:string;parameterIndex:number}) =>
    targetValueId === `${candidate.definitionStatementId}:parameter:${candidate.parameterIndex}`;
  const parameter = collections.genericModuleParameters.find(matches) ?? collections.moduleParameters.find(matches);
  return parameter ? {kind:"moduleParameter",slot:{
    definitionStatementId:parameter.definitionStatementId,parameterIndex:parameter.parameterIndex
  }} : null;
};

/** The literal carrier may also contain synthetic values (numbers, coordinates
 * or evaluated scalar expressions). Only compiler-proved authored targets
 * have a source token. Scalar expression children use the expression walk. */
export const moduleCollectionMemberSourceTarget = (
  compiled: CompiledDslDocument, target: GenericArraySourceTarget, statementIndex: number
): ModuleSemanticTarget | null => {
  if (target.kind === "moduleParameter" || target.kind === "moduleParameterValue") {
    return {kind:"moduleParameter",slot:{definitionStatementId:target.definitionStatementId,parameterIndex:target.parameterIndex}};
  }
  if (target.kind === "scalarBinding") return compiled.bindingAnalysis?.catalog.bindingsById.has(target.bindingId)
    ? {kind:"documentBinding",bindingId:target.bindingId} : null;
  if (target.kind === "geometry" || target.kind === "geometryValue" || target.kind === "recordValue" || target.kind === "scalarValue") {
    const source = compiled.statements[target.statementIndex];
    if (!source?.nameSpan || target.statementIndex === statementIndex ||
        compiled.statementMap?.statementIdByStatementIndex?.get(target.statementIndex)!==target.statementId) return null;
    return {kind:"moduleSource",statementId:target.statementId};
  }
  return null;
};

export const publicSlotTarget = (source: ModuleSourceExportEntry, moduleStatementId: StatementIdentity, documentId?: DocumentId):
  Extract<ModuleSemanticTarget, { kind: "moduleExportSlot" }> => ({
  kind: "moduleExportSlot", statementId: source.blockStatementId, moduleStatementId, entryIndex: source.entryIndex,
  ...(source.layerKeywordSpan ? { namespace: "layer" as const } : {}),
  ...(documentId !== undefined ? { documentId } : {})
});

/** A read-only semantic projection may be rooted in an exact saved graph
 * artifact. This is not a write/current-root credential. */
const exactModuleSemanticSourceOwner=(compiled:CompiledDslDocument,documentId:DocumentId|undefined):boolean=>{
  const context=compiled.moduleRuntimeContext;
  if(!context?.valid||!documentId||context.analysis.graph!==context.graph)return false;
  if(context.rootDocumentId===documentId)return true;
  const document=context.documentFor(documentId),artifact=context.graph.nodes.get(documentId)?.artifact;
  return !!document&&!!artifact&&artifact.source===document.source&&
    context.analysisFor(documentId)===(compiled.moduleSemanticAnalysis??compiled.sourceSemanticAnalysis)&&
    compiled.statementMap===document.statementMap&&compiled.statements===artifact.parsed.statements&&
    compiled.spans.sourceMap===artifact.parsed.sourceMap&&compiled.spans.logicalStatementByRangeFrom===artifact.parsed.logicalStatementByRangeFrom&&
    artifact.source.kind==="dependency-saved"&&context.graph.dependencyFingerprints.get(documentId)===artifact.source.savedSourceFingerprint;
};

/** Reuse the exact compiler-approved instance export, never a same-named local declaration. */
export const modulePublicSlotForTypedReference = (
  compiled: CompiledDslDocument,
  reference: {
    instanceStatementId: StatementIdentity;
    exportName: string;
    exportedStatementId: StatementIdentity;
    exportedIdentity?: DocumentQualifiedSemanticIdentity<StatementIdentity>;
  },
  family: ResolvedModuleExport["kind"]
): Extract<ModuleSemanticTarget, { kind: "moduleExportSlot" }> | null => {
  const analysis = compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis;
  const instance = analysis?.instancesByStatementId.get(reference.instanceStatementId);
  const callee = instance?.callee;
  if (!callee || instance.calleeResolution !== "resolved") return null;
  const documentId = callee.definitionDocumentId;
  const foreign = documentId !== undefined && analysis?.documentId !== documentId;
  const context = compiled.moduleRuntimeContext;
  if (foreign && !exactModuleSemanticSourceOwner(compiled,analysis?.documentId)) return null;
  const definition = foreign ? context?.definitionFor(callee.definitionIdentity)
    : analysis?.definitionsByStatementId.get(callee.definitionStatementId);
  const entry = definition?.exports.find(item => item.kind === family && item.name === reference.exportName);
  if (!definition || !entry?.sourceSlot || entry.exportedStatementId !== reference.exportedStatementId ||
      (reference.exportedIdentity && (entry.exportedIdentity?.documentId !== reference.exportedIdentity.documentId ||
        entry.exportedIdentity.localIdentity !== reference.exportedIdentity.localIdentity))) return null;
  return publicSlotTarget(entry.sourceSlot, definition.statementId, foreign ? documentId : undefined);
};

/** The authored left-hand argument label (and call-local argument reference)
 * belongs to the actual resolved callee's parameter slot, never the caller's
 * same-spelled declaration or a module with an equal document-local ID. */
export const moduleCallParameterTarget = (
  compiled: CompiledDslDocument, instance: ModuleInstanceSemantic, parameterIndex: number
): Extract<ModuleSemanticTarget, { kind: "moduleParameter" }> | null => {
  const analysis = compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis;
  const callee = instance.callee;
  if (!analysis || !callee || instance.calleeResolution !== "resolved" ||
      analysis.instancesByStatementId.get(instance.statementId) !== instance) return null;
  const binding = instance.parameterBindings.find(item => item.parameterIndex === parameterIndex);
  if (!binding) return null;
  const owner = callee.definitionIdentity;
  if (owner && (owner.localIdentity !== callee.definitionStatementId ||
      (callee.definitionDocumentId !== undefined && callee.definitionDocumentId !== owner.documentId))) return null;
  const foreignDocument = callee.definitionDocumentId ?? owner?.documentId;
  const foreign = foreignDocument !== undefined && foreignDocument !== analysis.documentId;
  if (foreign) {
    const context = compiled.moduleRuntimeContext;
    if (!context?.valid || !exactModuleSemanticSourceOwner(compiled,analysis.documentId) ||
        context.analysisFor(analysis.documentId) !== analysis || !owner || owner.documentId !== foreignDocument || owner.localIdentity !== callee.definitionStatementId) return null;
    const definition = context.definitionFor(owner);
    if (!definition || definition.statementId !== callee.definitionStatementId ||
        definition.parameters[parameterIndex]?.parameterIndex !== parameterIndex ||
        definition.parameters[parameterIndex]?.name !== binding.parameterName) return null;
    return { kind: "moduleParameter", documentId: owner.documentId, slot: {
      definitionStatementId: owner.localIdentity, definitionIdentity: owner, parameterIndex
    } };
  }
  const definition = analysis.definitionsByStatementId.get(callee.definitionStatementId);
  if (!definition || definition.parameters[parameterIndex]?.parameterIndex !== parameterIndex ||
      definition.parameters[parameterIndex]?.name !== binding.parameterName) return null;
  return { kind: "moduleParameter", slot: { definitionStatementId: definition.statementId, parameterIndex } };
};

export const moduleShorthandParameterTargetAt = (
  compiled: CompiledDslDocument,
  from: number,
  to: number
): Extract<ModuleSemanticTarget, { kind: "moduleParameter" }> | null => {
  const statementIndex = compiled.statements.findIndex((statement) =>
    statement.kind === "moduleInstance" &&
    statement.physicalSpan.segments.some((segment) => from >= segment.from && to <= segment.to)
  );
  const statement = compiled.statements[statementIndex];
  const instance = compiled.moduleSemanticAnalysis?.instances.find((candidate) => candidate.statementIndex === statementIndex);
  if (statement?.kind !== "moduleInstance" || !instance?.callee) return null;
  const argumentIndex = statement.arguments.findIndex((argument) => {
    const physical = argument.labelPhysicalSpan?.segments;
    return isModuleShorthandArgument(argument) && physical?.length === 1 && physical[0]?.from === from && physical[0]?.to === to;
  });
  if (argumentIndex < 0) return null;
  const binding = instance.parameterBindings.find((candidate) => candidate.argumentIndex === argumentIndex);
  if (!binding) return null;
  return moduleCallParameterTarget(compiled, instance, binding.parameterIndex);
};

/** The exact authored identifier serves both export slot and backing reference. */
export const moduleExportShorthandSlotAt = (
  compiled: CompiledDslDocument,
  from: number,
  to: number
): Extract<ModuleSemanticTarget, { kind: "moduleExportSlot" }> | null => {
  const sourceRevision = compiled.spans.sourceMap.sourceRevision;
  for (const definition of compiled.moduleSemanticAnalysis?.definitions ?? []) {
    for (const slot of definition.sourceExportEntries ?? []) {
      const name = slot.namePhysicalSpan;
      const backing = slot.targetSegmentPhysicalSpans?.[0];
      if (!slot.shorthand || (slot.declarationStatementIds.length !== 1 && !directParameterForExport(definition,slot)) ||
          name?.sourceRevision !== sourceRevision || backing?.sourceRevision !== sourceRevision ||
          name.segments.length !== 1 || backing.segments.length !== 1 ||
          name.segments[0]?.from !== from || name.segments[0].to !== to ||
          backing.segments[0]?.from !== from || backing.segments[0].to !== to) continue;
      return publicSlotTarget(slot, definition.statementId);
    }
  }
  return null;
};

const sourceTarget = (target: ModuleSourceTarget | ModuleRecordSourceTarget | null): ModuleSemanticTarget | null => {
  if (!target) return null;
  if ("sourceLocalMatchBinderId" in target && target.sourceLocalMatchBinderId) return null;
  // Numeric construction-input references have a separate verified authored
  // receiver projection; their lowering slot is not a source declaration.
  if (target.kind === "moduleLocal" && isModuleNumericConstructionInputSlotId(target.statementId)) return null;
  if (target.kind === "moduleLocal" && target.carryBindingId) {
    return { kind: "documentBinding", bindingId: target.carryBindingId };
  }
  if (target.kind === "geometryCarry") return { kind: "documentBinding", bindingId: target.bindingId };
  if (target.kind === "parameter" || target.kind === "parameterProperty") {
    return { kind: "moduleParameter", slot: {
      definitionStatementId: target.definitionStatementId,
      parameterIndex: target.parameterIndex
    }};
  }
  if (target.kind === "recordValue") return { kind: "moduleSource", statementId: target.statementId };
  if (target.kind === "recordParameter") return { kind: "moduleParameter", slot: {
    definitionStatementId: target.definitionStatementId,
    parameterIndex: target.parameterIndex
  }};
  if (target.kind === "recordField" || target.kind === "recordFieldValue") return sourceTarget(target.record);
  if (target.kind === "constructionInput") return { kind: "moduleSource", statementId: target.ownerStatementId };
  if (target.kind === "deferredModuleRecordExport") return { kind: "moduleSource", statementId: target.exportedStatementId };
  if (target.kind === "collectionValueLength") return target.sourceLocalMatchBinder ? null : { kind: "moduleSource", statementId: target.statementId };
  if (target.kind === "collectionValue") return { kind: "moduleSource", statementId: target.statementId };
  if (target.kind === "collectionParameter") return { kind: "moduleParameter", slot: {
    definitionStatementId: target.definitionStatementId,
    parameterIndex: target.parameterIndex
  }};
  if (target.kind === "deferredModuleCollectionExport") return { kind: "moduleSource", statementId: target.exportedStatementId };
  if (target.kind === "collectionParameterLength") return { kind: "moduleParameter", slot: {
    definitionStatementId: target.definitionStatementId,
    parameterIndex: target.parameterIndex
  }};
  if (target.kind === "deferredModuleCollectionExportLength") return { kind: "moduleSource", statementId: target.exportedStatementId };
  if (target.kind === "geometryValue") return { kind: "moduleSource", statementId: target.statementId };
  if (target.kind === "sourceGeometry" || target.kind === "sourceGeometryProperty" || target.kind === "moduleLocal") {
    return { kind: "moduleSource", statementId: target.statementId };
  }
  if (target.kind === "forGroupOccurrence" || target.kind === "forGroupOccurrenceProperty") {
    return { kind: "moduleSource", statementId: target.statementId };
  }
  if (target.kind === "iteration") return { kind: "moduleIteration", statementId: target.statementId };
  if (target.kind === "documentBinding") return { kind: "documentBinding", bindingId: target.bindingId };
  return null;
};

const scalarReferenceSpan = (reference: { nameSpan: DslSpan }): DslSpan => reference.nameSpan;

const projectedSpan = (compiled: CompiledDslDocument, statementIndex: number, span: DslSpan): DslPhysicalSpan | null => {
  const statement = compiled.statements[statementIndex];
  if (!statement) return null;
  const logical = compiled.spans.logicalStatementByRangeFrom.get(statement.documentRange.from);
  return logical ? physicalSpanForLogicalRange(compiled.spans.sourceMap, logical, span) : null;
};

const statementIndexById = (compiled: CompiledDslDocument) => {
  const result = new Map<StatementIdentity, number>();
  for (const [index, id] of compiled.statementMap?.statementIdByStatementIndex ?? []) result.set(id, index);
  return result;
};

const nameSpanFor = (compiled: CompiledDslDocument, statementIndex: number): DslPhysicalSpan | null => {
  const statement = compiled.statements[statementIndex];
  if (!statement?.nameSpan) return null;
  return statement.namePhysicalSpan ?? projectedSpan(compiled, statementIndex, statement.nameSpan);
};

const lineStartAt = (source: string, line: number) => {
  let currentLine = 1;
  let offset = 0;
  while (currentLine < line) {
    const newline = source.indexOf("\n", offset);
    if (newline < 0) return source.length;
    offset = newline + 1;
    currentLine += 1;
  }
  return offset;
};

const lineStartForPosition = (source: string, position: number) => {
  const lineStart = source.lastIndexOf("\n", Math.max(0, position - 1));
  return lineStart < 0 ? 0 : lineStart + 1;
};

const structuralBraceAnchor = (compiled: CompiledDslDocument, statement: CompiledDslDocument["statements"][number], brace: "{" | "}") => {
  const source = compiled.spans.sourceMap.source;
  const inStatement = source.indexOf(brace, statement.documentRange.from);
  if (inStatement >= statement.documentRange.from && inStatement < statement.documentRange.to) {
    return { from: inStatement, to: inStatement + 1 };
  }
  if (brace === "{" && statement.openBraceLine !== undefined) {
    const lineFrom = lineStartAt(source, statement.openBraceLine);
    const lineTo = source.indexOf("\n", lineFrom);
    const open = source.indexOf("{", lineFrom);
    if (open >= lineFrom && (lineTo < 0 || open < lineTo)) return { from: open, to: open + 1 };
  }
  return { from: statement.documentRange.from, to: statement.documentRange.to };
};

const projectedSingleSegment = (compiled: CompiledDslDocument, statementIndex: number, span: DslSpan) => {
  const physical = projectedSpan(compiled, statementIndex, span);
  return physical?.segments.length === 1 ? physical.segments[0] : null;
};

const moduleDefinitionParameterFoldRange = (
  compiled: CompiledDslDocument,
  statementIndex: number,
  statementId: StatementIdentity
): ModuleDefinitionFoldRange | null => {
  const statement = compiled.statements[statementIndex];
  if (!statement || statement.kind !== "moduleDefinition" || statement.parameters.length === 0) return null;
  const parameters = statement.payloadSpans.parameters;
  const logical = compiled.spans.logicalStatementByRangeFrom.get(statement.documentRange.from);
  if (
    !parameters || !logical || !Number.isInteger(parameters.start) || !Number.isInteger(parameters.end) ||
    parameters.start < 1 || parameters.end < parameters.start || parameters.end + 1 > logical.logicalText.length
  ) return null;

  const open = projectedSingleSegment(compiled, statementIndex, { start: parameters.start - 1, end: parameters.start });
  const close = projectedSingleSegment(compiled, statementIndex, { start: parameters.end, end: parameters.end + 1 });
  if (!open || !close) return null;
  const source = compiled.spans.sourceMap.source;
  if (source.slice(open.from, open.to) !== "(" || source.slice(close.from, close.to) !== ")") return null;
  if (lineStartForPosition(source, open.from) === lineStartForPosition(source, close.from)) return null;
  if (close.from <= open.to) return null;

  return {
    statementId,
    branch: "parameters",
    gutterLineFrom: lineStartForPosition(source, open.from),
    foldFrom: open.to,
    foldTo: close.from,
    anchors: [open, close]
  };
};

/** Build the editor view of the already-compiled module semantics. */
export const createModuleSemanticRangeIndex = (compiled: CompiledDslDocument): ModuleSemanticRangeIndex => {
  const analysis = compiled.moduleSemanticAnalysis;
  const tokens: ModuleSemanticToken[] = [];
  const declarations = new Map<string, ModuleSemanticToken>();
  const statementRanges = new Map<number, { from: number; to: number }>();
  const staleStatementRanges = new Map<number, { from: number; to: number }>();
  const moduleDefinitionFoldRanges = new Map<StatementIdentity, ModuleDefinitionFoldRange>();
  const moduleDefinitionParameterFoldRanges = new Map<StatementIdentity, ModuleDefinitionFoldRange>();
  const statementAnchors = new Map<number, { from: number; to: number; scopeId: ScopeId }>();
  const lexicalScopeRanges: ModuleSemanticScopeRange[] = [];
  const moduleBodyScopeIds = new Set<ScopeId>();
  if (!analysis || !compiled.statementMap) return {
    tokens,
    declarationByTarget: declarations,
    statementRanges,
    staleStatementRanges,
    moduleDefinitionFoldRanges,
    moduleDefinitionParameterFoldRanges,
    statementAnchors,
    lexicalScopeRanges,
    moduleBodyScopeIds,
    moduleStructureStable: true
  };
  for (const definition of analysis.definitions) moduleBodyScopeIds.add(definition.bodyScopeId);
  for (const [statementIndex, statement] of compiled.statements.entries()) {
    const scopeId = compiled.sourceLexicalNamespace?.scopeIndex.scopeOfStatement.get(statementIndex);
    if (scopeId) statementAnchors.set(statementIndex, { from: statement.documentRange.from, to: statement.documentRange.to, scopeId });
  }
  for (const [scopeId, scope] of compiled.sourceLexicalNamespace?.scopeIndex.scopes ?? []) {
    if (scopeId === compiled.sourceLexicalNamespace?.scopeIndex.rootScopeId || scope.openingStatementIndex === null) continue;
    const opening = compiled.statements[scope.openingStatementIndex];
    const closing = scope.exitStatementIndex < compiled.statements.length ? compiled.statements[scope.exitStatementIndex] : null;
    if (!opening) continue;
    lexicalScopeRanges.push({
      scopeId,
      from: opening.documentRange.from,
      to: closing?.documentRange.to ?? compiled.spans.sourceMap.source.length,
      anchors: [
        structuralBraceAnchor(compiled, opening, "{"),
        ...(closing ? [structuralBraceAnchor(compiled, closing, "}")] : [])
      ]
    });
  }
  const indexById = statementIndexById(compiled);
  for (const definition of analysis.definitions) {
    const statementIndex = indexById.get(definition.statementId);
    const scope = compiled.sourceLexicalNamespace?.scopeIndex.scopes.get(definition.bodyScopeId);
    const opening = scope?.openingStatementIndex === null || scope?.openingStatementIndex === undefined
      ? undefined
      : compiled.statements[scope.openingStatementIndex];
    const closing = scope && scope.exitStatementIndex < compiled.statements.length
      ? compiled.statements[scope.exitStatementIndex]
      : undefined;
    if (statementIndex === undefined || !opening || !closing) continue;
    const openAnchor = structuralBraceAnchor(compiled, opening, "{");
    const closeAnchor = structuralBraceAnchor(compiled, closing, "}");
    const source = compiled.spans.sourceMap.source;
    if (source.slice(openAnchor.from, openAnchor.to) !== "{" || source.slice(closeAnchor.from, closeAnchor.to) !== "}") continue;
    if (closeAnchor.from <= openAnchor.to) continue;
    moduleDefinitionFoldRanges.set(definition.statementId, {
      statementId: definition.statementId,
      branch: "body",
      gutterLineFrom: lineStartForPosition(source, openAnchor.from),
      foldFrom: openAnchor.to,
      foldTo: closeAnchor.from,
      anchors: [openAnchor, closeAnchor]
    });
    const parameterRange = moduleDefinitionParameterFoldRange(compiled, statementIndex, definition.statementId);
    if (parameterRange) moduleDefinitionParameterFoldRanges.set(definition.statementId, parameterRange);
  }
  const add = (statementIndex: number, span: DslSpan | null | undefined, target: ModuleSemanticTarget, declaration = false) => {
    if (!span) return;
    const physical = projectedSpan(compiled, statementIndex, span);
    if (!physical || physical.segments.length !== 1) return;
    const segment = physical.segments[0];
    const canonical = canonicalModuleSemanticTarget(compiled, target);
    const token = { from: segment.from, to: segment.to, target: canonical };
    tokens.push(token);
    if (declaration) declarations.set(moduleSemanticTargetKey(canonical), token);
  };
  const addPhysical = (span: DslPhysicalSpan | null | undefined, target: ModuleSemanticTarget, declaration = false) => {
    if (!span || span.segments.length !== 1) return;
    const segment = span.segments[0];
    const canonical = canonicalModuleSemanticTarget(compiled, target);
    const token = { from: segment.from, to: segment.to, target: canonical };
    tokens.push(token);
    if (declaration) declarations.set(moduleSemanticTargetKey(canonical), token);
  };
  const addSourceTarget = (statementIndex: number, target: ModuleSourceTarget | ModuleRecordSourceTarget | null, span: DslSpan | null | undefined) => {
    // An inline point expression can materialize a private geometry value,
    // which does not introduce an authored declaration. Its operand sites
    // are indexed separately by the canonical geometry-value traversal.
    if (target?.kind === "geometryValue" && isInlineGeometryOperand(analysis.geometryValuesByStatementId.get(target.statementId))) return;
    if (target?.kind === "recordCollectionIndex") {
      addSourceTarget(statementIndex, target.collectionTarget, target.nameSpan);
      return;
    }
    if (target?.kind === "deferredModuleCollectionExport" || target?.kind === "deferredModuleCollectionExportLength" ||
        target?.kind === "deferredModuleRecordExport") {
      const slot = modulePublicSlotForTypedReference(compiled, target,
        target.kind === "deferredModuleRecordExport" ? "record" : "collection");
      if (slot || target.kind === "deferredModuleCollectionExport") {
        add(statementIndex, target.instanceSpan, { kind: "moduleInstance", statementId: target.instanceStatementId });
        add(statementIndex, target.memberSpan, slot ?? { kind: "moduleSource", statementId: target.exportedStatementId });
        return;
      }
    }
    const editorTarget = sourceTarget(target);
    if (!editorTarget) return;
    if (editorTarget.kind === "documentBinding" && target?.kind === "documentBinding") {
      addPhysical(nameSpanFor(compiled, target.statementIndex), editorTarget, true);
    }
    add(statementIndex, span, editorTarget);
  };
  const addScalarExpression = (statementIndex: number, expression: ModuleSemanticAnalysis["definitions"][number]["recordValues"][number]["fieldExpressions"][number]["expression"]) => {
    if (!expression) return;
    for (const reference of expression.references) {
      if (reference.target?.kind === "recordField") continue;
      if (reference.target?.kind === "deferredModuleScalarExport") addScalarReference(compiled, statementIndex, reference, add, addSourceTarget);
      else addSourceTarget(statementIndex, reference.target, reference.nameSpan);
    }
    for (const reference of expression.geometryProperties) {
      addGeometryPropertyReference(compiled, statementIndex, reference, add, addSourceTarget);
    }
  };
  for (const site of analysis.stylePaintSites ?? []) {
    if (site.expression.ast.kind !== "referenceAccess") addScalarExpression(site.statementIndex, site.expression);
  }
  const addRecordValueExpression = (statementIndex: number, expression: ModuleRecordValueExpressionSemantic): void => {
    if (expression.kind === "constructor") {
      for (const field of expression.constructor.fields) addScalarExpression(statementIndex, field.expression);
      return;
    }
    if (expression.kind === "reference" || expression.kind === "collectionIndex") {
      addSourceTarget(statementIndex, expression.reference.target, expression.reference.span);
      return;
    }
    if (expression.kind === "if") {
      addScalarExpression(statementIndex, expression.condition);
      if (expression.thenBranch) addRecordValueExpression(statementIndex, expression.thenBranch);
      if (expression.elseBranch) addRecordValueExpression(statementIndex, expression.elseBranch);
      return;
    }
    if (expression.kind === "none") return;
    if (expression.kind === "coalesce") {
      if (expression.left) addRecordValueExpression(statementIndex, expression.left);
      if (expression.right) addRecordValueExpression(statementIndex, expression.right);
      return;
    }
    addScalarExpression(statementIndex, expression.scrutinee);
    for (const arm of expression.arms) if (arm.expression) addRecordValueExpression(statementIndex, arm.expression);
  };

  for (const definition of analysis.definitions) {
    const statementIndex = indexById.get(definition.statementId);
    if (statementIndex === undefined) continue;
    const definitionStatement = compiled.statements[statementIndex];
    if (definitionStatement) statementRanges.set(statementIndex, { from: definitionStatement.documentRange.from, to: definitionStatement.documentRange.to });
    addPhysical(nameSpanFor(compiled, statementIndex), { kind: "moduleDefinition", statementId: definition.statementId }, true);
    const statement = compiled.statements[statementIndex];
    if (statement.kind === "moduleDefinition") {
      definition.parameters.forEach((parameter, parameterIndex) => {
        const parsed = statement.parameters[parameterIndex];
        addPhysical(parsed?.namePhysicalSpan, { kind: "moduleParameter", slot: {
          definitionStatementId: definition.statementId,
          parameterIndex
        }}, true);
        if (parameter.defaultExpression) {
          for (const reference of parameter.defaultExpression.references) {
            if (reference.target?.kind === "deferredModuleScalarExport") addScalarReference(compiled, statementIndex, reference, add, addSourceTarget);
            else addSourceTarget(statementIndex, reference.target, scalarReferenceSpan(reference));
          }
          for (const reference of parameter.defaultExpression.geometryProperties) addGeometryPropertyReference(compiled, statementIndex, reference, add, addSourceTarget);
        }
      });
    }
    for (const slot of definition.sourceExportEntries ?? []) {
      if (slot.namePhysicalSpan?.sourceRevision !== compiled.spans.sourceMap.sourceRevision) continue;
      addPhysical(slot.namePhysicalSpan, publicSlotTarget(slot, definition.statementId), true);
      if (slot.geometryOperand) {
        const target = slot.geometryOperand.target;
        if (target?.kind === "collectionIndex" && indexById.get(slot.targetStatementId) === slot.targetStatementIndex) {
          const source = { kind: "moduleSource", statementId: slot.targetStatementId } as const;
          addPhysical(nameSpanFor(compiled, slot.targetStatementIndex), source, true);
          add(slot.blockStatementIndex, target.nameSpan, source);
        } else {
          addGeometryReference(compiled, slot.blockStatementIndex, slot.geometryOperand, add, addSourceTarget);
        }
        continue;
      }
      if(slot.directParameter&&directParameterForExport(definition,slot)){
        addPhysical(slot.targetSegmentPhysicalSpans?.[0],{kind:"moduleParameter",slot:slot.directParameter});
        continue;
      }
      for (const [i, targetId] of slot.declarationStatementIds.entries()) {
        const targetIndex = indexById.get(targetId);
        const range = slot.targetSegmentPhysicalSpans?.[i];
        if (targetIndex === undefined || range?.sourceRevision !== compiled.spans.sourceMap.sourceRevision) continue;
        const target = { kind: "moduleSource" as const, statementId: targetId };
        addPhysical(nameSpanFor(compiled, targetIndex), target, true);
        addPhysical(range, target);
      }
    }
    // Geometry-valued inline arguments are private compiler nodes, not
    // authored declarations. Walk their existing semantic operand tree with
    // the same reference traversal used for root geometry values; publish
    // only the original real source targets, never the synthetic node ID.
    for(const value of definition.localGeometryValues){
      if(!isInlineGeometryOperand(value)||!value.construction)continue;
      const index=value.statementIndex;
      addModuleGeometryValueExpressionOccurrences(
        {kind:"construction",span:value.construction.span,construction:value.construction},
        reference=>{
          if(reference.elementNameSpan) addGeometryPropertyReference(compiled,index,reference as ModuleScalarExpressionSemantic["geometryProperties"][number],add,addSourceTarget);
          else if(reference.span) addGeometryReference(compiled,index,{span:reference.span,nameSpan:reference.nameSpan,target:reference.target as ModuleGeometrySourceTarget|null},add,addSourceTarget);
        },
        scalar=>{
          for(const reference of scalar.references)
            if(reference.target?.kind!=="recordField")addScalarReference(compiled,index,reference,add,addSourceTarget);
        }
      );
    }
    for (const carry of definition.immutableCarries ?? []) {
      addScalarExpression(carry.statementIndex, carry.initializer ?? null);
      addScalarExpression(carry.nextStatementIndex, carry.next ?? null);
      if(carry.geometryInitializer) addGeometryReference(compiled,carry.statementIndex,carry.geometryInitializer,add,addSourceTarget);
      if(carry.geometryNext) addGeometryReference(compiled,carry.nextStatementIndex,carry.geometryNext,add,addSourceTarget);
      if(carry.geometryNextExpression) {
        const index=carry.nextStatementIndex;
        addModuleGeometryValueExpressionOccurrences(carry.geometryNextExpression,
          reference=>{
            if(reference.elementNameSpan) addGeometryPropertyReference(compiled,index,reference as ModuleScalarExpressionSemantic["geometryProperties"][number],add,addSourceTarget);
            else if(reference.span) addGeometryReference(compiled,index,{span:reference.span,nameSpan:reference.nameSpan,target:reference.target as ModuleGeometrySourceTarget|null},add,addSourceTarget);
          },
          scalar=>addScalarExpression(index,scalar));
      }
    }
    for (const body of definition.bodyStatements) {
      const bodyStatement = compiled.statements[body.statementIndex];
      if (bodyStatement) statementRanges.set(body.statementIndex, { from: bodyStatement.documentRange.from, to: bodyStatement.documentRange.to });
      addBodyReferences(compiled, body.statementIndex, body, add, addSourceTarget);
    }
    for (const recordValue of definition.recordValues) {
      if (recordValue.target && recordValue.value.reference) {
        addSourceTarget(recordValue.value.statementIndex, recordValue.target, recordValue.value.reference.span);
      }
      if (recordValue.valueExpression) addRecordValueExpression(recordValue.value.statementIndex, recordValue.valueExpression);
      for (const field of recordValue.fields) {
        addScalarExpression(recordValue.value.statementIndex, field.expression);
      }
      for (const field of recordValue.fieldExpressions) addScalarExpression(recordValue.value.statementIndex, field.expression);
    }
  }
  for (const declaration of compiled.sourceLexicalNamespace?.allDeclarations ?? []) {
    const statement = compiled.statements[declaration.statementIndex];
    if (
      declaration.kind !== "typedDeclaration" ||
      statement?.kind !== "typedDeclaration" ||
      !isDslGeometryValueType(dslRequiredValueTypeOf(statement.valueType)) ||
      isModuleBodyStatementId(analysis, declaration.statementId)
    ) continue;
    addPhysical(nameSpanFor(compiled, declaration.statementIndex), {
      kind: "moduleSource", statementId: declaration.statementId
    }, true);
  }
  for (const declaration of compiled.sourceLexicalNamespace?.allDeclarations ?? []) {
    if (declaration.kind !== "geometry" && declaration.kind !== "typedDeclaration") continue;
    if (!isModuleBodyStatementId(analysis, declaration.statementId)) continue;
    const statement = compiled.statements[declaration.statementIndex];
    if (statement?.nameSpan) addPhysical(nameSpanFor(compiled, declaration.statementIndex), {
      kind: "moduleSource", statementId: declaration.statementId
    }, true);
  }
  for (const instance of analysis.instances) {
    const statementIndex = indexById.get(instance.statementId);
    if (statementIndex === undefined) continue;
    const instanceStatement = compiled.statements[statementIndex];
    if (instanceStatement) statementRanges.set(statementIndex, { from: instanceStatement.documentRange.from, to: instanceStatement.documentRange.to });
    addPhysical(nameSpanFor(compiled, statementIndex), { kind: "moduleInstance", statementId: instance.statementId }, true);
    const statement = compiled.statements[statementIndex];
    if (statement.kind !== "moduleInstance") continue;
    if (instance.callee && statement.moduleNameSpan) {
      add(statementIndex, statement.moduleNameSpan, { kind: "moduleDefinition", statementId: instance.callee.definitionStatementId });
    }
    for (const binding of instance.parameterBindings) {
      const argument = binding.argumentIndex === null ? null : statement.arguments[binding.argumentIndex];
      const parameterTarget = argument?.labelSpan ? moduleCallParameterTarget(compiled, instance, binding.parameterIndex) : null;
      if (argument?.labelSpan && parameterTarget) add(statementIndex, argument.labelSpan, parameterTarget);
      if (binding.argumentIndex !== null && binding.value?.kind === "scalar") {
        for (const reference of binding.value.expression.references) {
          if (reference.target?.kind === "deferredModuleScalarExport") addScalarReference(compiled, statementIndex, reference, add, addSourceTarget);
          else addSourceTarget(statementIndex, reference.target, scalarReferenceSpan(reference));
        }
        for (const reference of binding.value.expression.geometryProperties) addGeometryPropertyReference(compiled, statementIndex, reference, add, addSourceTarget);
      } else if (binding.argumentIndex !== null && binding.value?.kind === "geometry") {
        addGeometryReference(compiled, statementIndex, binding.value.reference, add, addSourceTarget);
      } else if (binding.argumentIndex !== null && binding.value?.kind === "record") {
        addRecordReference(compiled, statementIndex, binding.value.reference, add, addSourceTarget);
      } else if (binding.argumentIndex !== null && binding.value?.kind === "collection") {
        const value=binding.value;
        const target=moduleCollectionSourceTarget(compiled,value.targetValueId);
        const parsed=parseDslSourceReference(value.source);
        if(target && parsed.kind==="valid") {
          const path=parsed.reference.pathRange;
          add(statementIndex,{start:value.span.start+path.start,end:value.span.start+path.end},target);
        }
      }
      const literal=binding.value?.kind==="collectionLiteral"?binding.value.value:undefined;
      if (binding.argumentIndex !== null && literal) {
        for(const member of literal.members) {
          if(member.expression){addScalarExpression(statementIndex,member.expression);continue;}
          const target=moduleCollectionMemberSourceTarget(compiled,member.target,statementIndex);
          const parsed=parseDslSourceReference(member.sourceText);
          if(target&&parsed.kind==="valid"){
            const path=parsed.reference.pathRange;
            add(statementIndex,{start:member.sourceSpan.start+path.start,end:member.sourceSpan.start+path.end},target);
          }
        }
      }
      for(const reference of binding.sourceGeometryCollectionReferences ?? [])
        addGeometryReference(compiled,statementIndex,reference,add,addSourceTarget);
    }
  }
  for (const [statementId, references] of analysis.rootGeometryReferencesByStatementId) {
    const statementIndex = indexById.get(statementId);
    if (statementIndex === undefined) continue;
    const statement = compiled.statements[statementIndex];
    if (statement) staleStatementRanges.set(statementIndex, { from: statement.documentRange.from, to: statement.documentRange.to });
    for (const site of references) if (!site.runtimeOnly) addGeometryReference(compiled, statementIndex, site.reference, add, addSourceTarget);
  }
  // The role parser retains each authored module member's exact split
  // spans, even in a drawable's numeric argument. Do not reconstruct
  // a member from the already-lowered runtime scalar identifier.
  const drawableIndexById = new Map([...compiled.statementMap?.elementIdByStatementIndex ?? []]
    .map(([statementIndex, elementId]) => [elementId, statementIndex]));
  for (const [statementId, sites] of analysis.rootElementScalarExpressionsByStatementId) {
    const statementIndex = indexById.get(statementId) ?? drawableIndexById.get(statementId);
    if (statementIndex === undefined) continue;
    for (const site of sites) {
      for (const reference of site.expression.references) {
        const target = reference.target;
        if (reference.authoredMember && target?.kind === "deferredModuleScalarExport") {
          if (indexById.has(statementId) || modulePublicSlotForTypedReference(compiled, target, "scalar")) {
            addScalarReference(compiled, statementIndex, reference, add, addSourceTarget);
          }
        } else if (target?.kind === "deferredModuleCollectionExport" &&
            modulePublicSlotForTypedReference(compiled, target, "collection")) {
          addSourceTarget(statementIndex, target, reference.nameSpan);
        }
      }
      for (const reference of site.expression.geometryProperties) {
        const target = reference.target;
        if (target?.kind === "deferredModuleCollectionExportLength" &&
            modulePublicSlotForTypedReference(compiled, target, "collection")) {
          addSourceTarget(statementIndex, target, reference.elementNameSpan);
        }
      }
    }
  }
  for (const [statementId, site] of analysis.rootScalarExpressionsByStatementId) {
    const statementIndex = indexById.get(statementId);
    if (statementIndex === undefined) continue;
    const statement = compiled.statements[statementIndex];
    const isRootGeometryValue = statement?.kind === "typedDeclaration" && isDslGeometryValueType(dslRequiredValueTypeOf(statement.valueType));
    for (const reference of site.expression.references) {
      if (reference.target?.kind === "recordField") continue;
      if (reference.target?.kind === "deferredModuleScalarExport") {
        addScalarReference(compiled, statementIndex, reference, add, addSourceTarget);
        continue;
      }
      if (!isRootGeometryValue) continue;
      const target = sourceTarget(reference.target);
      if (target?.kind === "moduleParameter") add(statementIndex, reference.nameSpan, target);
      else addSourceTarget(statementIndex, reference.target, reference.nameSpan);
    }
    for (const reference of site.expression.geometryProperties) {
      addGeometryPropertyReference(compiled, statementIndex, reference, add, addSourceTarget);
    }
  }
  tokens.sort((a, b) => a.from - b.from || b.to - a.to);
  return {
    tokens,
    declarationByTarget: declarations,
    statementRanges,
    staleStatementRanges,
    statementAnchors,
    lexicalScopeRanges,
    moduleBodyScopeIds,
    moduleStructureStable: true,
    moduleDefinitionFoldRanges,
    moduleDefinitionParameterFoldRanges
  };
};

const isModuleBodyStatementId = (analysis: ModuleSemanticAnalysis, statementId: StatementIdentity) =>
  analysis.definitions.some((definition) => definition.bodyStatementIds.includes(statementId));

/** Use the proven compiler export rather than resolving a foreign local ID in the caller. */
export const moduleSourceTargetForDeferredGeometry = (
  compiled: CompiledDslDocument,
  target: {
    instanceStatementId: StatementIdentity;
    exportName: string;
    exportedIdentity?: DocumentQualifiedSemanticIdentity<StatementIdentity>;
  }
): Extract<ModuleSemanticTarget, { kind: "moduleSource" | "moduleExportSlot" }> | null => {
  const analysis = compiled.moduleSemanticAnalysis;
  if (!analysis) return null;
  const instance = analysis.instancesByStatementId.get(target.instanceStatementId);
  const callee = instance?.callee;
  if (!callee || instance.calleeResolution !== "resolved") return null;
  const currentDocument = analysis.documentId;
  if (callee.definitionDocumentId && currentDocument && callee.definitionDocumentId !== currentDocument) {
    const context = compiled.moduleRuntimeContext;
    if (!context?.valid || !exactModuleSemanticSourceOwner(compiled,currentDocument)) return null;
    const definition = context.definitionFor(callee.definitionIdentity);
    const entry = definition?.exports.find(item => item.kind === "geometry" && item.name === target.exportName);
    const identity = entry?.exportedIdentity;
    if (!identity || identity.documentId !== callee.definitionDocumentId ||
        (target.exportedIdentity && (target.exportedIdentity.documentId !== identity.documentId ||
          target.exportedIdentity.localIdentity !== identity.localIdentity))) return null;
    return entry?.sourceSlot && definition
      ? publicSlotTarget(entry.sourceSlot, definition.statementId, identity.documentId)
      : { kind: "moduleSource", statementId: identity.localIdentity, documentId: identity.documentId };
  }
  const local = analysis.definitionsByStatementId.get(callee.definitionStatementId);
  const entry = local?.exports.find(item => item.kind === "geometry" && item.name === target.exportName);
  return entry?.sourceSlot && local ? publicSlotTarget(entry.sourceSlot, local.statementId) :
    entry ? { kind: "moduleSource", statementId: entry.exportedStatementId } : null;
};

const addGeometryReference = (
  compiled: CompiledDslDocument,
  statementIndex: number,
  reference: { span: DslSpan; nameSpan?: DslSpan; target: ModuleGeometrySourceTarget | null },
  add: (statementIndex: number, span: DslSpan | null | undefined, target: ModuleSemanticTarget, declaration?: boolean) => void,
  addSourceTarget: (statementIndex: number, target: ModuleSourceTarget | ModuleRecordSourceTarget | null, span: DslSpan | null | undefined) => void
) => {
  if (reference.target?.kind === "instanceViewMember") {
    const view = reference.target;
    add(statementIndex, view.receiverSpan, { kind: "moduleParameter", slot: {
      definitionStatementId: view.definitionStatementId, parameterIndex: view.parameterIndex
    } });
    add(statementIndex, view.memberSpan, publicSlotTarget(view.sourceSlot, view.producerDefinitionStatementId, view.producerDocumentId));
    return;
  }
  if (reference.target?.kind === "deferredModuleExport") {
    const analysis = compiled.moduleSemanticAnalysis;
    if (!analysis) return;
    const deferred = reference.target;
    const exportTarget = moduleSourceTargetForDeferredGeometry(compiled, deferred);
    if (exportTarget) add(statementIndex, deferred.memberSpan, exportTarget);
    add(statementIndex, deferred.instanceSpan, { kind: "moduleInstance", statementId: deferred.instanceStatementId });
    return;
  }
  if (reference.target?.kind === "parameter") {
    const definition = compiled.moduleSemanticAnalysis?.definitionsByStatementId.get(reference.target.definitionStatementId);
    const name = definition?.parameters[reference.target.parameterIndex]?.name;
    if (name) return addSourceTarget(statementIndex, reference.target, reference.nameSpan ?? reference.span);
  }
  addSourceTarget(statementIndex, reference.target, reference.nameSpan ?? reference.span);
};

const addScalarReference = (
  compiled: CompiledDslDocument,
  statementIndex: number,
  reference: { nameSpan: DslSpan; target: ModuleSourceTarget | null },
  add: (statementIndex: number, span: DslSpan | null | undefined, target: ModuleSemanticTarget, declaration?: boolean) => void,
  addSourceTarget: (statementIndex: number, target: ModuleSourceTarget | null, span: DslSpan | null | undefined) => void
) => {
  const target = reference.target;
  if (target?.kind === "deferredModuleScalarExport") {
    add(statementIndex, target.memberSpan, modulePublicSlotForTypedReference(compiled, target,
      "scalar") ??
      { kind: "moduleSource", statementId: target.exportedStatementId });
    add(statementIndex, target.instanceSpan, { kind: "moduleInstance", statementId: target.instanceStatementId });
    return;
  }
  addSourceTarget(statementIndex, target, reference.nameSpan);
};

const addGeometryPropertyReference = (
  compiled: CompiledDslDocument,
  statementIndex: number,
  reference: { elementNameSpan: DslSpan; propertySpan?: DslSpan; target: ModuleSourceTarget | ModuleRecordSourceTarget | null },
  add: (statementIndex: number, span: DslSpan | null | undefined, target: ModuleSemanticTarget, declaration?: boolean) => void,
  addSourceTarget: (statementIndex: number, target: ModuleSourceTarget | ModuleRecordSourceTarget | null, span: DslSpan | null | undefined) => void
) => {
  const target = reference.target;
  // The synthetic argument slot is not an authored declaration. Its receiver
  // is indexed by the verified construction-input occurrence projection.
  if (target?.kind === "constructionInputScalarSlot") return;
  if (target?.kind === "recordField") {
    const baseSpan = reference.propertySpan
      ? { start: reference.elementNameSpan.start, end: Math.max(reference.elementNameSpan.start, reference.propertySpan.start - 1) }
      : reference.elementNameSpan;
    addSourceTarget(statementIndex, target.record, baseSpan);
    return;
  }
  if (target?.kind === "sourceGeometryProperty" && compiled.stagedRootScalarReferenceRoles) {
    const namespace = compiled.sourceLexicalNamespace;
    const statement = compiled.statements[statementIndex];
    const logical = statement && compiled.spans.logicalStatementByRangeFrom.get(statement.documentRange.from);
    const name = reference.elementNameSpan;
    const parsed = logical && parseDslSourceReferenceAt(logical.logicalText, name.start, name.end, { rolePostfix: true });
    const member = parsed?.kind === "valid" && parsed.end === name.end && parsed.reference.postfix?.length === 1
      ? parsed.reference.postfix[0] : undefined;
    if (namespace && parsed?.kind === "valid" && member?.kind === "member" && !member.optional &&
        resolveAuthoredSourceGeometryDeclaration(namespace, statementIndex, parsed.reference.path, member.name)?.statementId === target.statementId) {
      // The range belongs to the generated member, not the receiver's name.
      addSourceTarget(statementIndex, target, member.nameRange);
      return;
    }
  }
  if (target?.kind !== "deferredModuleExportProperty") {
    addSourceTarget(statementIndex, target, reference.elementNameSpan);
    return;
  }
  const exportTarget = moduleSourceTargetForDeferredGeometry(compiled, target);
  if (exportTarget) add(statementIndex, target.memberSpan, exportTarget);
  add(statementIndex, target.instanceSpan, { kind: "moduleInstance", statementId: target.instanceStatementId });
};

const addRecordReference = (
  compiled: CompiledDslDocument,
  statementIndex: number,
  reference: ModuleRecordReferenceSemantic,
  add: (statementIndex: number, span: DslSpan | null | undefined, target: ModuleSemanticTarget, declaration?: boolean) => void,
  addSourceTarget: (statementIndex: number, target: ModuleSourceTarget | ModuleRecordSourceTarget | null, span: DslSpan | null | undefined) => void
) => {
  const target = reference.target;
  if (!target) return;
  if (target.kind === "deferredModuleRecordExport") {
    add(statementIndex, target.memberSpan, modulePublicSlotForTypedReference(compiled, target,
      "record") ??
      { kind: "moduleSource", statementId: target.exportedStatementId });
    add(statementIndex, target.instanceSpan, { kind: "moduleInstance", statementId: target.instanceStatementId });
    return;
  }
  addSourceTarget(statementIndex, target, reference.span);
};

const addBodyReferences = (
  compiled: CompiledDslDocument,
  statementIndex: number,
  body: ModuleSemanticAnalysis["definitions"][number]["bodyStatements"][number],
  add: (statementIndex: number, span: DslSpan | null | undefined, target: ModuleSemanticTarget, declaration?: boolean) => void,
  addSourceTarget: (statementIndex: number, target: ModuleSourceTarget | ModuleRecordSourceTarget | null, span: DslSpan | null | undefined) => void
) => {
  for (const site of body.scalarExpressions) {
    for (const reference of site.expression.references) {
      if (reference.target?.kind === "recordField") continue;
      const target = sourceTarget(reference.target);
      if (target?.kind === "moduleParameter") add(statementIndex, reference.nameSpan, target);
      else if (reference.target?.kind === "deferredModuleScalarExport") addScalarReference(compiled, statementIndex, reference, add, addSourceTarget);
      else addSourceTarget(statementIndex, reference.target, reference.nameSpan);
    }
    for (const reference of site.expression.geometryProperties) addGeometryPropertyReference(compiled, statementIndex, reference, add, addSourceTarget);
  }
  for (const site of body.geometryReferences) if (!site.runtimeOnly) addGeometryReference(compiled, statementIndex, site.reference, add, addSourceTarget);
  for (const site of body.textTemplateHoles) for (const reference of site.expression.references) {
    if (reference.target?.kind === "recordField") continue;
    const target = sourceTarget(reference.target);
    const span = reference.nameSpan;
    if (target?.kind === "moduleParameter") add(statementIndex, span, target);
    else if (reference.target?.kind === "deferredModuleScalarExport") addScalarReference(compiled, statementIndex, reference, add, addSourceTarget);
    else addSourceTarget(statementIndex, reference.target, span);
  }
  for (const site of body.textTemplateHoles) {
    for (const reference of site.expression.geometryProperties) addGeometryPropertyReference(compiled, statementIndex, reference, add, addSourceTarget);
  }
  if (body.scalarTarget) {
    const target = sourceTarget(body.scalarTarget);
    const statement = compiled.statements[statementIndex];
    if (target && statement?.nameSpan) add(statementIndex, statement.nameSpan, target);
  }
};

export const moduleSemanticTargetAt = (index: ModuleSemanticRangeIndex, position: number): ModuleSemanticTarget | null => {
  const candidates = index.tokens.filter((token) => position >= token.from && position <= token.to);
  return candidates.sort((a, b) => (a.to - a.from) - (b.to - b.from))[0]?.target ?? null;
};

export const moduleSemanticDeclarationRange = (index: ModuleSemanticRangeIndex, target: ModuleSemanticTarget) =>
  index.declarationByTarget.get(moduleSemanticTargetKey(target)) ?? null;
