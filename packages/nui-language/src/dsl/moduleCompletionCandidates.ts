import { scalarCompletionResolvedOperandTypes } from "./dslScalarCompletionOperandAuthority";
import { bindingIdForStableStatementId } from "../scalars/bindingCatalog";
import { recordConstructorLabelContextAt } from "./dslTypedDeclarationCompletionContext";
import { languageModuleDefinitionForInstance,exportSlotCompletionKey,exportIdentityForCandidate } from "./moduleLanguageAuthority";
import { authoredConstructionInputInterface } from "./dslConstructionInputMetadata";
import { staticSourceOwnerForStatement } from "./sourceLexicalNamespaceIndex";
import { moduleSemanticTargetKey, publicSlotTarget } from "./moduleSemanticEditor";
import { extractOperandLookupIndex } from "./extractSemantic";
import { indexedForGroupTemplateDeclarationsAt, isIndexedModuleConstructionInputSite, isUnindexedModuleConstructionInputSite } from "./moduleSemanticAnalysis";
import { recordLanguageDefinitionByIdentity,recordLanguageFields,recordLanguageDefinitionForSpelling,recordLanguageConstructorSpellings } from "./recordLanguageAuthority";
import type { CompiledDslDocument } from "./dslDocument";
import { physicalToLogicalOffset } from "./logicalStatementSourceMap";
import { resolveModuleLexicalDeclaration, resolveModuleLexicalPath, moduleExplicitExportTargets, isModuleLookupVisibleWithinBody, type ModuleLexicalLookup } from "./moduleLexicalResolution";
import { coalesceExpectedBindingType, scalarOperandTypeAcceptance, scalarLiteralCandidates } from "../scalars/typedValueCandidates";
import { BUILTIN_FUNCTION_DEFINITIONS, formatBuiltinFunctionSignatures } from "../scalars/builtinFunctions";
import { isScalarCompletionBindingAssignable, isScalarExpressionTypeAssignable, isScalarTypeAssignable } from "../scalars/scalarAssignability";
import { isWholeScalarReferenceOperand, scalarExpressionCompletionContextAt, scalarOperandWordEndingAt, type ScalarCoalesceOperand, type ScalarOperandTypeProof } from "../scalars/scalarExpressionPositionClassifier";
import type { ScalarExpressionType, ScalarType } from "../scalars/types";
import type { DslModuleParameterType } from "./dslTypes";
import {
  moduleSemanticIdentityKey,
  type ModuleDefinitionSemantic,
  type ModuleGeometryPropertySourceTarget,
  type ModuleGeometrySourceTarget,
  type ModuleInstanceSemantic,
  type ModuleScalarSourceTarget,
  type ResolvedModuleParameter
} from "./moduleSemanticTypes";
import { scopeChain, type ScopeId } from "../scalars/lexicalScopeIndex";
import { matchingDslDelimiter, scanCallArgs, type ScannedArg } from "./dslArgScanner";
import {
  formatDslReferencePath, isSingleAuthoredReferenceName, parseDslReferenceToken,
  parseDslSourceReference, parseDslSourceReferenceAt
} from "./dslReferenceTokens";
import {
  isModuleGeometryInterfaceAssignable,
  moduleGeometryInterfaceTypeOf,
  moduleGeometryInterfaceTypeOfElement,
  moduleRuntimeGeometryKindOf,
  type ModuleGeometryInterfaceType
} from "./moduleGeometryInterfaces";
import {
  geometryArrayDeclarationCompletionContextAt,
  geometryArrayValueCompletionContextAt,
  type GeometryArrayCompletionContext
} from "./dslGeometryArrayCompletionContext";
import { geometryArrayTypeOfDslValueType, isGeometryArrayTypeAssignable, type GeometryArrayType } from "./geometryArrayTypes";
import { resolveSourceLexicalPath, resolveSourcePublicLayer, sourceDeclarationsInNamespace } from "./sourceLexicalNamespaceIndex";
import { numericGeometryPropertiesForStaticTarget, type NumericComputedGeometryProperty } from "../geometry/numericGeometryProperties";
import type { DocumentQualifiedSemanticIdentity } from "../document/multiDocumentPrimitives";
import { dslRequiredValueTypeOf, isDslArrayValueType, isDslGeometryValueType, isDslOptionalValueType, scalarExpressionTypeOfDslValueType, scalarTypeOfDslValueType } from "./dslValueTypes";
import { collectionLengthForValueId, collectionValueSemanticForStatement } from "./geometryArraySemanticAnalysis";

export type ModuleCompletionSite = {
  statementIndex: number;
  scopeId?: ScopeId;
  /** Source-order anchor that may be one past the last compiled statement. */
  sourceOrderIndex: number;
};

export type ModuleCompletionParameterMetadata = {
  name: string;
  type: DslModuleParameterType | null;
  recordTypeIdentity?: string | null;
  optional: boolean;
  definitionStatementId: string;
  parameterIndex: number;
  definitionIdentity?: DocumentQualifiedSemanticIdentity<string>;
};

export type ModuleCompletionRequest = {
  compiled: CompiledDslDocument;
  cursorPosition: number;
  kind: "callee" | "label" | "value" | "reference" | "qualifiedMember";
  argumentIndex?: number;
  /** A mapped last-good statement identity for dirty live authoring. */
  statementIndex?: number;
  /** Current live source is used only for token shape, never for identity. */
  sourceText?: string;
  logicalCursorPosition?: number;
  qualifiedInstanceName?: string;
  authoredModuleMember?: true;
  liveStatementText?: string;
  /** Logical value span supplied by the live module argument context. */
  argumentValueSpan?: { start: number; end: number };
  /** Named arguments recovered from the full tolerant call envelope. */
  usedArgumentNames?: ReadonlySet<string>;
  /** Current-source Module signature proven by the live lexical namespace. */
  currentDefinitionParameters?: readonly ModuleCompletionParameterMetadata[];
  expectedScalarType?: ScalarType | null;
  expectedScalarExpressionType?: ScalarExpressionType | null;
  requiresOptionalBinding?: true;
  coalesceOperand?: ScalarCoalesceOperand;
  typeProof?: ScalarOperandTypeProof;
  expectedGeometryInterfaceType?: ModuleGeometryInterfaceType;
  expectedRecordTypeIdentity?: string | null;
  scopeId?: ScopeId;
  sourceOrderIndex?: number;
};

/** Source-semantic Module completion data. This intentionally has no
 * CodeMirror/VS Code insertion action; adapters decide how a semantic
 * candidate is presented and applied in their host. */
export type ModuleCompletionCandidate = {
  kind: "binding" | "record" | "recordConstructor" | "builtin" | "geometry" | "literal" | "module" | "argumentName" | "property";
  label: string;
  detail?: string;
  identity?: string;
  /** Instance qualifier admitted by a typed Module argument. */
  moduleArgumentInstanceHead?: { receiverEnd: number };
  /** Canonical source spelling for a distinct marker or qualifier. */
  sourceText?: string;
};

/** The exact source location captured for a Source Template insertion. */
export type SourceModuleTemplateInsertionLocation = {
  statementIndex: number;
  scopeId?: ScopeId;
  sourceOrderIndex: number;
};

/** One canonical Module callee projected for Source Template insertion. */
export type SourceModuleTemplateCandidate = {
  kind: "module";
  /** Native Quick Pick presentation label; this is the canonical source spelling. */
  label: string;
  /** Canonical source callee, including an import alias when qualified. */
  sourceCallee: string;
  /** Existing completion-style semantic identity key. */
  identity: string;
  /** Document-qualified identity when the graph-backed owner provides one. */
  definitionIdentity?: DocumentQualifiedSemanticIdentity<string>;
  /** Existing resolved semantic parameter metadata, in canonical source order. */
  parameters: readonly ResolvedModuleParameter[];
};

const parameterGeometryKind = moduleRuntimeGeometryKindOf;

const scalarTypeOf = (type: DslModuleParameterType | null | undefined): ScalarType | null =>
  type && ["number", "string", "boolean", "choice"].includes(type.kind) ? type as ScalarType : null;

const recordTypeDefinition = recordLanguageDefinitionByIdentity;

const recordValueCandidates = (
  compiled: CompiledDslDocument,
  statementIndex: number,
  expectedTypeIdentity: string,
  request?: ModuleCompletionRequest
): ModuleCompletionCandidate[] => {
  const namespace = compiled.sourceLexicalNamespace;
  const records = namespace?.recordSemanticAnalysis;
  if (!namespace || !records || statementIndex < 0) return [];
  const result: ModuleCompletionCandidate[] = [];
  for (const name of bodyNames(compiled, statementIndex, request?.scopeId)) {
    const resolved = visibleLookup(compiled, statementIndex, name, request?.scopeId, request?.sourceOrderIndex);
    if (!resolved) continue;
    const { lookup } = resolved;
    if (lookup.kind === "parameter") {
      const recordTypeIdentity = lookup.parameter.value.recordTypeIdentity;
      if (recordTypeIdentity === expectedTypeIdentity) {
        result.push({
          kind: "record",
          label: name,
          identity: `module-record-parameter:${lookup.parameter.value.definitionStatementId}:${lookup.parameter.value.parameterIndex}`
        });
      }
      continue;
    }
    if (lookup.kind !== "resolved" || lookup.declaration.kind !== "recordValue" || lookup.declaration.statementIndex === statementIndex) continue;
    const value = records.valuesByStatementId.get(lookup.declaration.statementId);
    if (value?.typeIdentity === expectedTypeIdentity) {
      result.push({ kind: "record", label: name, identity: value.statementId });
    }
  }
  return result;
};

const recordConstructorFieldCandidates = (
  compiled: CompiledDslDocument,
  statementIndex:number,
  expectedTypeIdentity: string,
  request: ModuleCompletionRequest
): ModuleCompletionCandidate[] | null => {
  if (!request.liveStatementText || request.logicalCursorPosition === undefined) return null;
  const live=request.argumentIndex!==undefined?liveArguments(request)?.[request.argumentIndex]:undefined;
  const valueSpan = live?.valueSpan??request.argumentValueSpan ?? { start: 0, end: request.logicalCursorPosition };
  const prefix = request.liveStatementText.slice(valueSpan.start, request.logicalCursorPosition);
  const open = prefix.indexOf("(");
  if (open < 0) return null;
  const first=(name:string)=>{const lookup=lookupFor(compiled,statementIndex,name,request.scopeId,request.sourceOrderIndex)?.lookup;return lookup?.kind==="resolved"?lookup.declaration:null;};
  const definition=recordLanguageDefinitionForSpelling(compiled,prefix.slice(0,open).trim(),first);
  if(!definition||definition.statementId!==expectedTypeIdentity)return [];
  const fieldContext=recordConstructorLabelContextAt(request.liveStatementText,valueSpan.start+open,valueSpan.end,request.logicalCursorPosition);
  if(!fieldContext?.fieldLabel)return [];
  return recordLanguageFields(definition,"constructor",new Set(fieldContext.providedFieldNames))
    .map((field) => ({ kind: "argumentName" as const, label: field.name, identity: `${definition.statementId}:${field.fieldIndex}`, sourceText:fieldContext.leading+field.name+fieldContext.trailing+(fieldContext.existingColon?"":": ") }));
};

const recordCompletions = (
  compiled: CompiledDslDocument,
  statementIndex: number,
  expectedTypeIdentity: string | null | undefined,
  request?: ModuleCompletionRequest
): ModuleCompletionCandidate[] => {
  if (!expectedTypeIdentity) return [];
  if (request) {
    const fields = recordConstructorFieldCandidates(compiled, statementIndex, expectedTypeIdentity, request);
    if (fields) return fields;
  }
  const definition = recordTypeDefinition(compiled, expectedTypeIdentity);
  if (!definition) return [];
  const first=(name:string)=>{const lookup=lookupFor(compiled,statementIndex,name,request?.scopeId,request?.sourceOrderIndex)?.lookup;return lookup?.kind==="resolved"?lookup.declaration:null;};
  return [
    ...recordValueCandidates(compiled, statementIndex, expectedTypeIdentity, request),
    ...recordLanguageConstructorSpellings(compiled,definition,first).map(spelling=>({kind:"recordConstructor" as const,label:spelling,sourceText:spelling,detail:"record constructor",identity:definition.statementId}))
  ];
};

/** Completes nominal fields for the shared bare `base.` property lane. */
export const moduleRecordFieldCompletions = (
  compiled: CompiledDslDocument,
  statementIndex: number,
  baseName: string,
  request?: ModuleCompletionRequest,
  optional?: boolean
): ModuleCompletionCandidate[] => {
  const resolved = visibleLookup(
    compiled,
    statementIndex,
    baseName,
    request?.scopeId,
    request?.sourceOrderIndex
  );
  if (!resolved) return [];
  const declaredType = resolved.lookup.kind === "parameter" ? resolved.lookup.parameter.value.valueType
    : resolved.lookup.kind === "resolved" && resolved.lookup.declaration.statement.kind === "typedDeclaration"
      ? resolved.lookup.declaration.statement.valueType : undefined;
  if (optional !== undefined && (!declaredType || isDslOptionalValueType(declaredType) !== optional)) return [];
  const typeIdentity = resolved.lookup.kind === "parameter"
    ? resolved.lookup.parameter.value.recordTypeIdentity
    : resolved.lookup.kind === "resolved" && resolved.lookup.declaration.kind === "recordValue"
      ? compiled.sourceLexicalNamespace?.recordSemanticAnalysis?.valuesByStatementId.get(resolved.lookup.declaration.statementId)?.typeIdentity ?? null
      : null;
  const definition = recordTypeDefinition(compiled, typeIdentity);
  return (definition ? recordLanguageFields(definition,"read") : []).map((field) => ({
    kind: "property" as const,
    label: field.name,
    identity: `${field.identity.recordStatementId}:${field.fieldIndex}`
  }));
};

/** Completes canonical numeric properties for a Module geometry parameter.
 * The parameter's declared interface is the only static proof available here;
 * runtime geometry is intentionally not consulted. */
export const moduleGeometryPropertyCandidates = (
  compiled: CompiledDslDocument,
  statementIndex: number,
  baseName: string,
  request?: ModuleCompletionRequest
): ModuleCompletionCandidate[] => {
  const resolved = visibleLookup(
    compiled,
    statementIndex,
    baseName,
    request?.scopeId,
    request?.sourceOrderIndex
  );
  const lookup = resolved?.lookup;
  if (!lookup || lookup.kind !== "parameter") return [];
  const interfaceType = moduleGeometryInterfaceTypeOf(lookup.parameter.value.type);
  if (!interfaceType) return [];
  return numericGeometryPropertiesForStaticTarget({ kind: "module", interfaceType }).map((label) => ({
    kind: "property" as const,
    label,
    identity: `module-parameter:${lookup.parameter.value.definitionStatementId}:${lookup.parameter.value.parameterIndex}:${label}`
  }));
};

const moduleDefinitionForAuthoredReceiver = (
  compiled: CompiledDslDocument, statementIndex: number, receiver: string
): ModuleDefinitionSemantic | null => {
  const namespace = compiled.sourceLexicalNamespace;
  if (!namespace) return null;
  const path = parseDslReferenceToken(receiver);
  const owner = currentModuleDefinition(compiled, statementIndex);
  const input = owner ? lexicalInput(compiled, owner) : null;
  const scopedLookup = input ? resolveModuleLexicalPath(input, statementIndex, path) : null;
  if (owner && (scopedLookup?.kind !== "resolved" ||
      !isModuleLookupVisibleWithinBody(namespace, scopedLookup, owner.bodyScopeId))) return null;
  const lookup = scopedLookup ?? resolveSourceLexicalPath(namespace, statementIndex, path, { authoredRolePath: true });
  if (lookup.kind !== "resolved" || lookup.declaration.kind !== "moduleInstance" ||
      resolveSourceLexicalPath(namespace, statementIndex, path, { authoredRolePath: true }).kind !== "resolved") return null;
  const instance = compiled.moduleSemanticAnalysis?.instancesByStatementId.get(lookup.declaration.statementId);
  if (!instance || instance.calleeResolution !== "resolved") return null;
  const definition = definitionForInstance(compiled, instance);
  return definition ?? null;
};

export const moduleAuthoredPublicLayerCandidates = (
  compiled: CompiledDslDocument, statementIndex: number, receiver: string
) => {
  const definition = moduleDefinitionForAuthoredReceiver(compiled, statementIndex, receiver);
  const namespace = compiled.sourceLexicalNamespace, analysis = compiled.moduleSemanticAnalysis;
  if (!definition || !namespace || !analysis) return [];
  const path = parseDslReferenceToken(receiver);
  return (definition.sourceExportEntries ?? []).flatMap(slot => {
    if (!slot.layerKeywordSpan) return [];
    const proof = resolveSourcePublicLayer(namespace, statementIndex, path, slot.name, analysis, compiled.moduleRuntimeContext);
    if (!proof || proof.slot !== slot) return [];
    return [{ kind: "layer" as const, label: slot.name, sourceText: slot.name,
      identity: moduleSemanticTargetKey(publicSlotTarget(slot, proof.definition.statementId, proof.documentId)) }];
  });
};

export const moduleAuthoredOrdinaryExportMemberCandidates = (
  compiled: CompiledDslDocument, statementIndex: number, receiver: string, member: string,
  optional: boolean, expectedType: ScalarType | null
): ModuleCompletionCandidate[] => {
  const definition = moduleDefinitionForAuthoredReceiver(compiled, statementIndex, receiver);
  const exported = definition?.exports.find(entry => entry.name === member);
  if (!definition || !exported) return [];
  if (exported.kind === "record" && isDslOptionalValueType(exported.valueType) === optional) {
    return recordLanguageFields(exported.definition,"read").map(field => ({
      kind: "property", label: field.name,
      identity: `${exportIdentityForCandidate(compiled, definition, exported)}:${field.fieldIndex}`
    }));
  }
  if (exported.kind === "collection" && expectedType?.kind === "number" &&
      isDslOptionalValueType(exported.declaredValueType) === optional) {
    return [{ kind: "property", label: "length", identity: `${exported.exportedStatementId}:length` }];
  }
  return [];
};

export const moduleAuthoredTerminalMemberCandidates = (
  compiled: CompiledDslDocument, statementIndex: number, receiver: string, expected: ScalarType | null,
  geometryOnly = false,
  writablePathOnly = false,
  expectedGeometry?: "point" | "line" | "path",
  allowOptionalGeometry = false
): ModuleCompletionCandidate[] => {
  const definition = moduleDefinitionForAuthoredReceiver(compiled, statementIndex, receiver);
  if (!definition) return [];
  return definition.exports.flatMap<ModuleCompletionCandidate>(entry => {
    const identity = exportIdentityForCandidate(compiled, definition, entry);
    if (entry.kind === "geometry") return (!expected || geometryOnly) && (!writablePathOnly || entry.interfaceType !== "point") &&
      (!isDslOptionalValueType(entry.declaredValueType) || allowOptionalGeometry) &&
      (!expectedGeometry || isModuleGeometryInterfaceAssignable(entry.interfaceType, expectedGeometry))
      ? [{ kind: "geometry", label: entry.name, identity,
        ...(isDslOptionalValueType(entry.declaredValueType) ? { detail: `${entry.interfaceType}?` } : {}) }] : [];
    if (geometryOnly || entry.kind !== "scalar" || (expected && !isScalarTypeAssignable(entry.declaredType, expected))) return [];
    return [{ kind: "binding", label: entry.name, identity }];
  });
};

/** Endpoint operands require a path-compatible public export, not a scalar
 * axis or an arbitrary member with the same source spelling. */
export const moduleAuthoredGeometryMemberEndpointCandidates = (
  compiled: CompiledDslDocument, statementIndex: number, receiver: string, member: string, occurrenceIndex?: string
): ModuleCompletionCandidate[] => {
  const definition = moduleDefinitionForAuthoredReceiver(compiled, statementIndex, receiver);
  const exported = definition?.exports.find(entry => entry.name === member);
  if (!definition || !exported ||
      (exported.kind === "collection" && isDslOptionalValueType(exported.declaredValueType))) return [];
  return moduleExportedEndpointCandidates(compiled, definition, exported, occurrenceIndex);
};

/** Reuse the public export table; pure geometry values have no drawable category. */
export const moduleAuthoredStyleDrawableIdentity = (
  compiled: CompiledDslDocument, statementIndex: number, receiver: string, member: string
): string | undefined => {
  const definition = moduleDefinitionForAuthoredReceiver(compiled, statementIndex, receiver);
  const exported = definition?.exports.find(entry => entry.kind === "geometry" && entry.name === member);
  return definition && exported?.kind === "geometry" && exported.category
    ? exportIdentityForCandidate(compiled, definition, exported) : undefined;
};

/** Numeric property catalog for one exact authored public geometry member. */
export const moduleAuthoredGeometryMemberNumericProperties = (
  compiled: CompiledDslDocument, statementIndex: number, receiver: string, member: string, optional = false
): { property: NumericComputedGeometryProperty; identity: string }[] => {
  const definition = moduleDefinitionForAuthoredReceiver(compiled, statementIndex, receiver);
  const exported = definition?.exports.find(entry => entry.kind === "geometry" && entry.name === member);
  if (!definition || exported?.kind !== "geometry" || isDslOptionalValueType(exported.declaredValueType) !== optional) return [];
  const identity = exportIdentityForCandidate(compiled, definition, exported);
  return numericGeometryPropertiesForStaticTarget({ kind: "module", interfaceType: exported.interfaceType })
    .map(property => ({ property, identity: `${identity}:${property}` }));
};

/** Completes the endpoint member names accepted by lineAngle for a Module
 * geometry parameter. The parameter signature supplies the static geometry
 * interface, and the identity stays rooted at the existing parameter slot. */
export const moduleGeometryEndpointCandidates = (
  compiled: CompiledDslDocument,
  statementIndex: number,
  baseName: string,
  occurrenceIndex?: string,
  request?: ModuleCompletionRequest
): ModuleCompletionCandidate[] => {
  const resolved = visibleLookup(
    compiled,
    statementIndex,
    baseName,
    request?.scopeId,
    request?.sourceOrderIndex
  );
  const lookup = resolved?.lookup;
  if (lookup?.kind !== "parameter") return [];
  if (lookup.parameter.value.optional) return [];
  const interfaceType = occurrenceIndex
    ? isDslArrayValueType(lookup.parameter.value.valueType) && isDslGeometryValueType(lookup.parameter.value.valueType.elementType)
      ? lookup.parameter.value.valueType.elementType.kind
      : null
    : moduleGeometryInterfaceTypeOf(lookup.parameter.value.type);
  if (!isModuleGeometryInterfaceAssignable(interfaceType, "path")) return [];
  if (occurrenceIndex && /^-\d+$/.test(occurrenceIndex)) return [];
  const identity = `module-parameter:${lookup.parameter.value.definitionStatementId}:${lookup.parameter.value.parameterIndex}`;
  return (["start", "end"] as const).map((label) => ({
    kind: "property" as const,
    label,
    identity: `${identity}${occurrenceIndex ? `:occurrence:${occurrenceIndex}` : ""}:${label}`
  }));
};

/** Completes endpoints on a qualified geometry export through the established
 * Module instance/export resolver, preserving imported semantic identity. */
export const moduleQualifiedGeometryEndpointCandidates = (
  compiled: CompiledDslDocument,
  statementIndex: number,
  qualifiedName: string,
  occurrenceIndex?: string,
  scopeId?: ScopeId,
  sourceOrderIndex?: number
): ModuleCompletionCandidate[] => {
  const separator = qualifiedName.indexOf("::");
  if (separator < 1) return [];
  const instanceName = qualifiedName.slice(0, separator);
  const exportName = qualifiedName.slice(separator + 2);
  const resolved = visibleLookup(compiled, statementIndex, instanceName, scopeId, sourceOrderIndex);
  if (resolved?.lookup.kind !== "resolved" || resolved.lookup.declaration.kind !== "moduleInstance") return [];
  const instance = compiled.moduleSemanticAnalysis?.instancesByStatementId.get(resolved.lookup.declaration.statementId);
  const definition = definitionForInstance(compiled, instance ?? null);
  const exported = definition?.exports.find((entry) => entry.name === exportName);
  if (!definition || !exported) return [];
  return moduleExportedEndpointCandidates(compiled, definition, exported, occurrenceIndex);
};

const moduleExportedEndpointCandidates = (
  compiled: CompiledDslDocument,
  definition: ModuleDefinitionSemantic,
  exported: ModuleDefinitionSemantic["exports"][number],
  occurrenceIndex?: string
): ModuleCompletionCandidate[] => {
  const interfaceType = occurrenceIndex
    ? exported.kind === "collection" && isDslArrayValueType(exported.valueType) && isDslGeometryValueType(exported.valueType.elementType)
      ? exported.valueType.elementType.kind
      : null
    : exported.kind === "geometry"
      ? exported.interfaceType
      : null;
  if (!isModuleGeometryInterfaceAssignable(interfaceType, "path")) return [];
  if (occurrenceIndex) {
    const analysis = definitionDocumentGeometryArrayAnalysis(compiled, definition);
    const value = analysis?.valuesByStatementId.get(exported.exportedStatementId) ??
      analysis?.genericValuesByStatementId.get(exported.exportedStatementId);
    if (!analysis || !value?.value) return [];
    const length = collectionLengthForValueId(analysis, value.statementId);
    const numericIndex = /^-?\d+$/.test(occurrenceIndex) ? Number(occurrenceIndex) : null;
    if (numericIndex !== null && (numericIndex < 0 || (length !== null && numericIndex >= length))) return [];
  }
  const identity = exportIdentityForCandidate(compiled, definition, exported);
  return (["start", "end"] as const).map((label) => ({
    kind: "property" as const,
    label,
    identity: `${identity}${occurrenceIndex ? `:occurrence:${occurrenceIndex}` : ""}:${label}`
  }));
};

/** Completes the generalized collection cardinality property. This stays
 * beside the established Module geometry-property lane so collection values
 * do not acquire a second namespace or runtime identity. */
export const moduleCollectionLengthCandidates = (
  compiled: CompiledDslDocument,
  statementIndex: number,
  baseName: string,
  request?: ModuleCompletionRequest,
  optional?: boolean
): ModuleCompletionCandidate[] => {
  const resolved = visibleLookup(
    compiled,
    statementIndex,
    baseName,
    request?.scopeId,
    request?.sourceOrderIndex
  );
  const lookup = resolved?.lookup;
  if (!lookup) return [];
  const arrayType = (valueType: Parameters<typeof isDslArrayValueType>[0]) =>
    optional === undefined ? isDslArrayValueType(valueType)
      : isDslOptionalValueType(valueType) === optional && isDslArrayValueType(dslRequiredValueTypeOf(valueType));
  if (lookup.kind === "parameter") {
    if (!arrayType(lookup.parameter.value.valueType)) return [];
    return [{
      kind: "property",
      label: "length",
      identity: `module-collection-parameter:${lookup.parameter.value.definitionStatementId}:${lookup.parameter.value.parameterIndex}:length`
    }];
  }
  if (lookup.kind !== "resolved" || lookup.declaration.kind !== "typedDeclaration" || lookup.declaration.statement.kind !== "typedDeclaration") return [];
  if (!arrayType(lookup.declaration.statement.valueType)) return [];
  const analysis = compiled.sourceLexicalNamespace?.geometryArraySemanticAnalysis;
  const value = analysis ? collectionValueSemanticForStatement(analysis, lookup.declaration.statementIndex) : null;
  return value ? [{ kind: "property", label: "length", identity: `${value.statementId}:length` }] : [];
};

export const moduleQualifiedCollectionLengthCandidates = (
  compiled: CompiledDslDocument,
  statementIndex: number,
  qualifiedName: string,
  scopeId?: ScopeId,
  sourceOrderIndex?: number
): ModuleCompletionCandidate[] => {
  const separator = qualifiedName.indexOf("::");
  if (separator < 1) return [];
  const instanceName = qualifiedName.slice(0, separator);
  const exportName = qualifiedName.slice(separator + 2);
  const resolved = visibleLookup(compiled, statementIndex, instanceName, scopeId, sourceOrderIndex);
  if (resolved?.lookup.kind !== "resolved" || resolved.lookup.declaration.kind !== "moduleInstance") return [];
  const instance = compiled.moduleSemanticAnalysis?.instancesByStatementId.get(resolved.lookup.declaration.statementId);
  const definition = definitionForInstance(compiled, instance ?? null);
  const exported = definition?.exports.find((entry) => entry.kind === "collection" && entry.name === exportName);
  return exported?.kind === "collection"
    ? [{ kind: "property", label: "length", identity: `${exported.exportedStatementId}:length` }]
    : [];
};

/** Completes fields after a qualified Module record export, e.g.
 * `source::output.`. The instance/export lookup remains owned by the Module
 * semantic resolver; this function only projects the resolved nominal fields. */
export const moduleQualifiedRecordFieldCompletions = (
  compiled: CompiledDslDocument,
  statementIndex: number,
  qualifiedName: string,
  scopeId?: ScopeId,
  sourceOrderIndex?: number
): ModuleCompletionCandidate[] => {
  const separator = qualifiedName.indexOf("::");
  if (separator < 1) return [];
  const instanceName = qualifiedName.slice(0, separator);
  const exportName = qualifiedName.slice(separator + 2);
  const resolved = visibleLookup(compiled, statementIndex, instanceName, scopeId, sourceOrderIndex);
  if (resolved?.lookup.kind !== "resolved" || resolved.lookup.declaration.kind !== "moduleInstance") return [];
  const instance = compiled.moduleSemanticAnalysis?.instancesByStatementId.get(resolved.lookup.declaration.statementId);
  const definition = definitionForInstance(compiled, instance ?? null);
  if (!definition) return [];
  const exported = definition.exports.find((entry) => entry.kind === "record" && entry.name === exportName);
  return exported?.kind === "record"
    ? recordLanguageFields(exported.definition,"read").map((field) => ({
        kind: "property" as const,
        label: field.name,
        identity: `${exportIdentityForCandidate(compiled, definition, exported)}:${field.fieldIndex}`
      }))
    : [];
};

const statementIndexAt = (compiled: CompiledDslDocument, position: number) => compiled.statements.findIndex((statement) =>
  statement.physicalSpan.segments.some((segment) => position >= segment.from && position <= segment.to) ||
  (position >= statement.documentRange.from && position <= statement.documentRange.to)
);

const stableStatementIndex = (request: ModuleCompletionRequest): number =>
  request.statementIndex ?? statementIndexAt(request.compiled, request.cursorPosition);

export const isInsideModuleSemanticStatement = (compiled: CompiledDslDocument, position: number) => {
  const index = statementIndexAt(compiled, position);
  if (index < 0 || !compiled.moduleSemanticAnalysis) return false;
  const id = compiled.statementMap?.statementIdByStatementIndex?.get(index);
  if (id) return compiled.moduleSemanticAnalysis.definitions.some((definition) => definition.bodyStatementIds.includes(id));
  return compiled.moduleSemanticAnalysis.definitions.some((definition) =>
    definition.bodyStatements.some((statement) => statement.statementIndex === index)
  );
};

const moduleDefinitionForScope = (compiled: CompiledDslDocument, scopeId: ScopeId | undefined): ModuleDefinitionSemantic | null => {
  const analysis = compiled.moduleSemanticAnalysis;
  const namespace = compiled.sourceLexicalNamespace;
  if (!analysis || !namespace || !scopeId) return null;
  let current: ScopeId | null = scopeId;
  while (current) {
    const definition = analysis.definitions.find((candidate) => candidate.bodyScopeId === current);
    if (definition) return definition;
    current = namespace.scopeIndex.scopes.get(current)?.parentId ?? null;
  }
  return null;
};

const currentModuleDefinition = (compiled: CompiledDslDocument, statementIndex: number, scopeId?: ScopeId): ModuleDefinitionSemantic | null => {
  const id = compiled.statementMap?.statementIdByStatementIndex?.get(statementIndex);
  if (id && compiled.moduleSemanticAnalysis) {
    const direct = compiled.moduleSemanticAnalysis.definitions.find((definition) => definition.bodyStatementIds.includes(id));
    if (direct) return direct;
  }
  const actualScope = scopeId ?? compiled.sourceLexicalNamespace?.scopeIndex.scopeOfStatement.get(statementIndex);
  return moduleDefinitionForScope(compiled, actualScope);
};

const currentInstance = (compiled: CompiledDslDocument, statementIndex: number): ModuleInstanceSemantic | null =>
  compiled.moduleSemanticAnalysis?.instances.find((instance) => instance.statementIndex === statementIndex) ?? null;

const definitionForInstance = (
  compiled: CompiledDslDocument,
  instance: ModuleInstanceSemantic | null
): ModuleDefinitionSemantic | null => {
  return languageModuleDefinitionForInstance(compiled,instance);
};

const definitionDocumentStatements = (
  compiled: CompiledDslDocument,
  definition: ModuleDefinitionSemantic
) => compiled.moduleRuntimeContext?.documentFor(
  definition.identity?.documentId ?? definition.documentId
)?.statements ?? compiled.statements;

const definitionDocumentGeometryArrayAnalysis = (
  compiled: CompiledDslDocument,
  definition: ModuleDefinitionSemantic
) => {
  const documentId = definition.identity?.documentId ?? definition.documentId;
  if (compiled.moduleRuntimeContext) {
    return compiled.moduleRuntimeContext.documentFor(documentId)?.sourceLexicalNamespace.geometryArraySemanticAnalysis ?? null;
  }
  return compiled.sourceLexicalNamespace?.geometryArraySemanticAnalysis ?? null;
};

const lexicalInput = (compiled: CompiledDslDocument, owner: ModuleDefinitionSemantic | null) => {
  const namespace = compiled.sourceLexicalNamespace;
  const ids = compiled.statementMap?.statementIdByStatementIndex ?? new Map(
    namespace?.allDeclarations.map((declaration) => [declaration.statementIndex, declaration.statementId] as const) ?? []
  );
  if (!namespace) return null;
  return {
    sourceNamespace: namespace,
    stableStatementIdByIndex: ids,
    parameterOverlays: owner ? [{
      bodyScopeId: owner.bodyScopeId,
      value: owner,
      parameters: owner.parameters.map((parameter, index) => ({ index, name: parameter.name, value: parameter }))
    }] : []
  };
};

/** Use the same Module-scoped lexical resolution and site admission as
 * semantic lowering, even when the input member is unfinished. */
export const moduleNumericConstructionInputCompletionOwner = (
  compiled: CompiledDslDocument, statementIndex: number, token: string, indexed: boolean
) => {
  const owner = currentModuleDefinition(compiled, statementIndex);
  const input = lexicalInput(compiled, owner);
  if (!owner || !input) return null;
  const path = parseDslReferenceToken(token);
  const lookupIndex = extractOperandLookupIndex(compiled.statements, statementIndex);
  const lookup = resolveModuleLexicalPath(input, lookupIndex, path);
  if (lookup.kind === "resolved" && (lookup.declaration.kind==="geometry"||!indexed&&lookup.declaration.kind==="typedDeclaration"&&
      authoredConstructionInputInterface(lookup.declaration.statement))) {
    const declarationIndex = lookup.declaration.statementIndex;
    const admitted = indexed
      ? isIndexedModuleConstructionInputSite(compiled.statements, owner.statementIndex, statementIndex, declarationIndex)
      : isUnindexedModuleConstructionInputSite(compiled.statements, owner.statementIndex, statementIndex, declarationIndex);
    return admitted ? lookup.declaration : null;
  }
  if (!indexed || lookup.kind !== "undefined" || path.absolute || path.segments.length !== 1) return null;
  const { declarations } = indexedForGroupTemplateDeclarationsAt(
    input.sourceNamespace, compiled.statements, lookupIndex, token, owner.statementIndex
  );
  const declaration = declarations.length === 1 ? declarations[0] : undefined;
  return declaration && isIndexedModuleConstructionInputSite(
    compiled.statements, owner.statementIndex, statementIndex, declaration.statementIndex
  ) ? declaration : null;
};

const lookupFor = (compiled: CompiledDslDocument, statementIndex: number, name: string, scopeId?: ScopeId, sourceOrderIndex?: number) => {
  const owner = currentModuleDefinition(compiled, statementIndex, scopeId);
  const input = lexicalInput(compiled, owner);
  return input ? { owner, lookup: resolveModuleLexicalDeclaration(input, statementIndex, name, { scopeId, sourceOrderIndex }) } : null;
};

const visibleLookup = (compiled: CompiledDslDocument, statementIndex: number, name: string, scopeId?: ScopeId, sourceOrderIndex?: number) => {
  const resolved = lookupFor(compiled, statementIndex, name, scopeId, sourceOrderIndex);
  if (!resolved) return null;
  return resolved.owner && compiled.sourceLexicalNamespace
    ? (isModuleLookupVisibleWithinBody(compiled.sourceLexicalNamespace, resolved.lookup, resolved.owner.bodyScopeId) ? resolved : null)
    : resolved;
};

const bodyNames = (compiled: CompiledDslDocument, statementIndex: number, scopeId?: ScopeId): string[] => {
  const owner = currentModuleDefinition(compiled, statementIndex, scopeId);
  const namespace = compiled.sourceLexicalNamespace;
  if (!namespace) return [];
  return [...new Set([
    ...namespace.allDeclarations.map((declaration) => declaration.name),
    ...[...namespace.scopeIndex.forGroupIterationSlots.values()].map((slot) => slot.name).filter(Boolean),
    ...(owner?.parameters.map((parameter) => parameter.name) ?? [])
  ])];
};

const scalarWordKindAtRequest = (request?: ModuleCompletionRequest) => {
  const source = request?.liveStatementText;
  const position = request?.logicalCursorPosition;
  return source !== undefined && position !== undefined
    ? scalarOperandWordEndingAt(source, position, 0)?.kind ?? null
    : null;
};

export const scalarBindingCompletions = <Parameter>(
  names: Iterable<string>,
  resolve: (name: string) => ModuleLexicalLookup<Parameter> | null | undefined,
  parameterType: (parameter: Parameter) => ScalarExpressionType | null,
  expectedType: ScalarExpressionType | null,
  currentStatementIndex: number,
  requiresOptionalBinding = false,
  coalesceOperand?:ScalarCoalesceOperand,
  typeProof?:ScalarOperandTypeProof
): ModuleCompletionCandidate[] => {
  const expressionType=(lookup:ModuleLexicalLookup<Parameter>|null|undefined):ScalarExpressionType|null=>{
    if(lookup?.kind==="iteration")return lookup.valueType?scalarExpressionTypeOfDslValueType(lookup.valueType):{kind:"number"};
    if(lookup?.kind==="parameter")return parameterType(lookup.parameter.value);
    if(lookup?.kind==="resolved"&&lookup.declaration.kind==="typedDeclaration"&&lookup.declaration.statement.kind==="typedDeclaration"&&lookup.declaration.statementIndex!==currentStatementIndex)return scalarExpressionTypeOfDslValueType(lookup.declaration.statement.valueType);
    return null;
  };
  const expected=coalesceOperand?coalesceExpectedBindingType(coalesceOperand,name=>expressionType(resolve(name))):expectedType;
  const proof=scalarOperandTypeAcceptance(typeProof,name=>expressionType(resolve(name)));
  const accepts=(type:ScalarExpressionType|null)=>proof?proof(type):(!coalesceOperand||expected!==null)&&isScalarCompletionBindingAssignable(type,expected,requiresOptionalBinding);
  const result: ModuleCompletionCandidate[] = [];
  for (const name of names) {
    const lookup = resolve(name);
    if (!lookup) continue;
    if (lookup.kind === "iteration") {
      const type=expressionType(lookup);
      if (accepts(type)) result.push({ kind: "binding", label: name, identity: lookup.statementId });
      continue;
    }
    if (lookup.kind === "parameter") {
      const type = expressionType(lookup);
      if (accepts(type)) {
        result.push({ kind: "binding", label: name, identity: `module-parameter:${name}` });
      }
      continue;
    }
    if (lookup.kind !== "resolved" || lookup.declaration.kind !== "typedDeclaration" || lookup.declaration.statement.kind !== "typedDeclaration" || lookup.declaration.statementIndex===currentStatementIndex) continue;
    const type = expressionType(lookup);
    if (accepts(type)) result.push({ kind: "binding", label: name, identity: lookup.declaration.statementId });
  }
  return result;
};

/** An unfinished numeric declaration can be fatal for compilation while its
 * current lexical site and Module header are still fully proven. Use only
 * that source authority: do not synthesize a compiled Module or borrow an
 * adjacent or last-good statement. */
export const currentEmptyModuleNumericInitializerBindings = (
  compiled: CompiledDslDocument,
  statementIndex: number,
  position: number
): ModuleCompletionCandidate[] => {
  const { sourceLexicalNamespace: namespace, statements } = compiled;
  const site = statements[statementIndex];
  if (!namespace || compiled.document || compiled.moduleSemanticAnalysis ||
      site?.kind !== "typedDeclaration" || site.valueType?.kind !== "number" ||
      site.initializer.trim() !== "" || site.documentRange.to !== position) return [];

  // This narrowly scoped recovery does not bless a malformed enclosing
  // delimiter, a broken signature or an invalid second statement.
  const errors = compiled.diagnostics.filter(diagnostic => diagnostic.severity === "error");
  if (!errors.length || errors.some(diagnostic =>
    diagnostic.code !== "empty-declaration-initializer" || diagnostic.line !== site.line
  )) return [];

  const { scopeIndex } = namespace;
  const scopeId = scopeIndex.scopeOfStatement.get(statementIndex);
  if (!scopeId) return [];
  const owner = scopeChain(scopeIndex, scopeId).map(id => scopeIndex.scopes.get(id))
    .find(scope => scope?.kind === "module");
  if (!owner || owner.openingStatementIndex === null ||
      owner.entryStatementIndex > statementIndex || owner.exitStatementIndex <= statementIndex ||
      statements[owner.exitStatementIndex]?.kind !== "blockEnd") return [];
  const header = statements[owner.openingStatementIndex];
  const declared = namespace.allDeclarations.find(declaration => declaration.statementIndex === owner.openingStatementIndex);
  if (header?.kind !== "moduleDefinition" || declared?.kind !== "moduleDefinition" ||
      owner.id !== `module:${declared.statementId}` ||
      new Set(header.parameters.map(parameter => parameter.name)).size !== header.parameters.length) return [];
  const ordinary = sourceDeclarationsInNamespace(
    namespace.declarationsByScopeAndName.get(declared.scopeId)?.get(header.name) ?? []
  );
  if (ordinary.length !== 1 || ordinary[0]?.statementId !== declared.statementId) return [];

  const ids = new Map(namespace.allDeclarations.map(declaration => [declaration.statementIndex, declaration.statementId]));
  const input = {
    sourceNamespace: namespace,
    stableStatementIdByIndex: ids,
    parameterOverlays: [{
      bodyScopeId: owner.id,
      value: header,
      parameters: header.parameters.map((parameter, index) => ({
        index, name: parameter.name, value: parameter
      }))
    }]
  };
  const sitePosition = { scopeId, sourceOrderIndex: statementIndex };
  const names = new Set([
    ...namespace.allDeclarations.filter(declaration => declaration.kind === "typedDeclaration").map(declaration => declaration.name),
    ...header.parameters.map(parameter => parameter.name)
  ]);
  // The canonical resolver may pass through an enclosing iteration slot
  // while looking up a shadowed name; don't call it without an exact ID.
  if (scopeChain(scopeIndex, scopeId).some(id => {
    const slot = scopeIndex.forGroupIterationSlots.get(id);
    return slot && !ids.has(slot.statementIndex) && names.has(slot.name);
  })) return [];
  return scalarBindingCompletions(names, name => {
    const lookup = resolveModuleLexicalDeclaration(input, statementIndex, name, sitePosition);
    return isModuleLookupVisibleWithinBody(namespace, lookup, owner.id)?lookup:null;
  }, parameter => scalarExpressionTypeOfDslValueType(parameter.valueType), { kind: "number" },statementIndex);
};

const scalarCompletions = (compiled: CompiledDslDocument, statementIndex: number, expected: DslModuleParameterType | ScalarExpressionType | null | undefined, request?: ModuleCompletionRequest): ModuleCompletionCandidate[] => {
  const expressionType = scalarExpressionTypeOfDslValueType(expected);
  const expectedType = scalarTypeOfDslValueType(dslRequiredValueTypeOf(expressionType));
  const result: ModuleCompletionCandidate[] = [];
  if (!expectedType || expectedType.kind === "number") {
    result.push({ kind: "literal", label: "0" }, { kind: "literal", label: "1" });
  }
  if (expectedType?.kind === "string") {
    result.push({ kind: "literal", label: '""' });
  } else if (expectedType) {
    result.push(...scalarLiteralCandidates(expectedType).map((literal) => ({
      kind: "literal" as const,
      label: literal.label,
      ...(expectedType.kind === "choice" ? { sourceText: `@${literal.label}`, identity: literal.label } : {})
    })));
  }
  if (expressionType) {
    result.push(...BUILTIN_FUNCTION_DEFINITIONS
      .filter((definition) => definition.signatures.some((signature) => isScalarExpressionTypeAssignable(signature.returnType, expressionType)))
      .map((definition) => ({
        kind: "builtin" as const,
        label: definition.name,
        detail: formatBuiltinFunctionSignatures(definition),
        identity: definition.name
      })));
  }
  const localScalarsById=new Map(compiled.moduleSemanticAnalysis?.definitions.flatMap(definition=>definition.localScalars).map(value=>[value.statementId,value] as const));
  result.push(...scalarBindingCompletions(
    bodyNames(compiled, statementIndex, request?.scopeId),
    name => {
      const lookup=visibleLookup(compiled, statementIndex, name, request?.scopeId, request?.sourceOrderIndex)?.lookup;
      if(lookup?.kind==="resolved"&&lookup.declaration.kind==="typedDeclaration"){
        const local=localScalarsById.get(lookup.declaration.statementId);
        if(compiled.bindingAnalysis?.entriesById.get(bindingIdForStableStatementId(lookup.declaration.statementId))?.status.kind==="invalid")return null;
        if(local&&(!local.initializer?.type||!local.type||!isScalarExpressionTypeAssignable(local.initializer.type,local.type)))return null;
      }
      return lookup;
    },
    parameter => scalarExpressionTypeOfDslValueType(parameter.valueType),
    expressionType,statementIndex,request?.requiresOptionalBinding,request?.coalesceOperand,request?.typeProof?{...request.typeProof,resolvedOperands:request.typeProof.resolvedOperands??scalarCompletionResolvedOperandTypes(compiled,statementIndex,request.typeProof.ast)}:undefined
  ));
  const wordKind = scalarWordKindAtRequest(request);
  if (wordKind === "choiceLiteral") {
    return expectedType?.kind === "choice"
      ? result.filter((candidate) => candidate.kind === "literal" && candidate.sourceText?.startsWith("@"))
      : [];
  }
  return result;
};

const geometryCompletions = (compiled: CompiledDslDocument, statementIndex: number, expected: "point" | "line" | null, request?: ModuleCompletionRequest): ModuleCompletionCandidate[] => {
  if (!expected) return [];
  const result: ModuleCompletionCandidate[] = [];
  for (const name of bodyNames(compiled, statementIndex, request?.scopeId)) {
    const resolved = visibleLookup(compiled, statementIndex, name, request?.scopeId, request?.sourceOrderIndex);
    if (!resolved) continue;
    const { lookup } = resolved;
    if (lookup.kind === "parameter") {
      if (parameterGeometryKind(lookup.parameter.value.type) === expected) {
        result.push({ kind: "geometry", label: name, identity: `module-parameter:${name}` });
      }
      continue;
    }
    if (lookup.kind !== "resolved" || lookup.declaration.kind !== "geometry" || lookup.declaration.statement.kind !== "element") continue;
    const interfaceType = moduleGeometryInterfaceTypeOfElement(lookup.declaration.statement);
    const kind = interfaceType === "point" ? "point" : interfaceType ? "line" : null;
    if (kind === expected) result.push({ kind: "geometry", label: name, identity: lookup.declaration.statementId });
    if (expected === "point" && kind === "line") {
      result.push(
        { kind: "geometry", label: `${name}.start`, identity: `${lookup.declaration.statementId}:start` },
        { kind: "geometry", label: `${name}.end`, identity: `${lookup.declaration.statementId}:end` }
      );
    }
  }
  return result;
};

const geometryInterfaceCompletions = (
  compiled: CompiledDslDocument,
  statementIndex: number,
  expected: ModuleGeometryInterfaceType,
  request?: ModuleCompletionRequest
): ModuleCompletionCandidate[] => {
  const result: ModuleCompletionCandidate[] = [];
  for (const name of bodyNames(compiled, statementIndex, request?.scopeId)) {
    const resolved = visibleLookup(compiled, statementIndex, name, request?.scopeId, request?.sourceOrderIndex);
    if (!resolved) continue;
    const { lookup } = resolved;
    if (lookup.kind === "parameter") {
      const actual = moduleGeometryInterfaceTypeOf(lookup.parameter.value.type);
      if (isModuleGeometryInterfaceAssignable(actual, expected)) {
        result.push({ kind: "geometry", label: name, identity: `module-parameter:${name}` });
      }
      continue;
    }
    if (lookup.kind !== "resolved" || lookup.declaration.kind !== "geometry" || lookup.declaration.statement.kind !== "element") continue;
    const actual = moduleGeometryInterfaceTypeOfElement(lookup.declaration.statement);
    if (isModuleGeometryInterfaceAssignable(actual, expected)) result.push({ kind: "geometry", label: name, identity: lookup.declaration.statementId });
  }
  return result;
};


const geometryArrayTypeForSlot = (
  compiled: CompiledDslDocument,
  definitionStatementId: string,
  parameterIndex: number
): GeometryArrayType | null =>
  compiled.sourceLexicalNamespace?.geometryArraySemanticAnalysis?.moduleParametersBySlot
    .get(`${definitionStatementId}:${parameterIndex}`)?.type ?? null;

const sourceModuleOwnerIndex = (compiled: CompiledDslDocument, statementIndex: number): number | null => {
  const visited = new Set<number>();
  let enclosing = compiled.statements[statementIndex]?.enclosing ?? null;
  while (enclosing && !visited.has(enclosing.statementIndex)) {
    visited.add(enclosing.statementIndex);
    const owner = compiled.statements[enclosing.statementIndex];
    if (owner?.kind === "moduleDefinition") return enclosing.statementIndex;
    enclosing = owner?.enclosing ?? null;
  }
  return null;
};

const uniqueGeometryArrayCandidates = (candidates: readonly ModuleCompletionCandidate[]): ModuleCompletionCandidate[] => {
  const seen = new Set<string>();
  return candidates.filter((candidate) => {
    const key = candidate.identity ?? `${candidate.kind}:${candidate.label}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

const sourceModuleArrayParameterCompletions = (
  compiled: CompiledDslDocument,
  statementIndex: number,
  expected: GeometryArrayType
): ModuleCompletionCandidate[] => {
  const analysis = compiled.sourceLexicalNamespace?.geometryArraySemanticAnalysis;
  const ownerIndex = sourceModuleOwnerIndex(compiled, statementIndex);
  if (!analysis || ownerIndex === null) return [];
  return analysis.moduleParameters
    .filter((parameter) => parameter.definitionStatementIndex === ownerIndex)
    .filter((parameter) => !isDslOptionalValueType(compiled.statements[ownerIndex]?.kind === "moduleDefinition"
      ? compiled.statements[ownerIndex]?.parameters[parameter.parameterIndex]?.valueType
      : null))
    .filter((parameter) => isGeometryArrayTypeAssignable(parameter.type, expected))
    .map((parameter) => ({
      kind: "binding" as const,
      label: parameter.name,
      identity: `module-array-parameter:${parameter.definitionStatementId}:${parameter.parameterIndex}`
    }));
};

const sourceModuleGeometryParameterCompletions = (
  compiled: CompiledDslDocument,
  statementIndex: number,
  expected: GeometryArrayType
): ModuleCompletionCandidate[] => {
  const ownerIndex = sourceModuleOwnerIndex(compiled, statementIndex);
  const owner = ownerIndex === null ? null : compiled.statements[ownerIndex];
  if (owner?.kind !== "moduleDefinition") return [];
  const result: ModuleCompletionCandidate[] = [];
  owner.parameters.forEach((parameter, parameterIndex) => {
    const actual = moduleGeometryInterfaceTypeOf(parameter.type);
    if (!actual) return;
    const identity = `source-module-geometry:${ownerIndex}:${parameterIndex}`;
    if (expected.elementType === "point") {
      if (actual === "point") result.push({ kind: "geometry", label: parameter.name, identity });
      else if (actual === "line" || actual === "path") {
        result.push(
          { kind: "geometry", label: `${parameter.name}.start`, identity: `${identity}:start` },
          { kind: "geometry", label: `${parameter.name}.end`, identity: `${identity}:end` }
        );
      }
      return;
    }
    if (isModuleGeometryInterfaceAssignable(actual, expected.elementType)) {
      result.push({ kind: "geometry", label: parameter.name, identity });
    }
  });
  return result;
};

const geometryArrayReferenceCompletions = (
  compiled: CompiledDslDocument,
  statementIndex: number,
  expected: GeometryArrayType,
  request?: ModuleCompletionRequest
): ModuleCompletionCandidate[] => {
  const analysis = compiled.sourceLexicalNamespace?.geometryArraySemanticAnalysis;
  if (!analysis) return [];
  const result: ModuleCompletionCandidate[] = [
    ...sourceModuleArrayParameterCompletions(compiled, statementIndex, expected)
  ];
  for (const name of bodyNames(compiled, statementIndex, request?.scopeId)) {
    const resolved = visibleLookup(compiled, statementIndex, name, request?.scopeId, request?.sourceOrderIndex);
    if (!resolved) continue;
    const { lookup } = resolved;
    if (lookup.kind === "parameter") {
      const actual = geometryArrayTypeForSlot(
        compiled,
        lookup.parameter.value.definitionStatementId,
        lookup.parameter.value.parameterIndex
      );
      if (
        isGeometryArrayTypeAssignable(actual, expected)
      ) {
        result.push({
kind: "binding",
label: name,
identity: `module-array-parameter:${lookup.parameter.value.definitionStatementId}:${lookup.parameter.value.parameterIndex}`
        });
      }
      continue;
    }
    if (lookup.kind !== "resolved" || lookup.declaration.kind !== "typedDeclaration") continue;
    const value = analysis.valuesByStatementIndex.get(lookup.declaration.statementIndex);
    if (value && isGeometryArrayTypeAssignable(value.type, expected)) {
      result.push({ kind: "binding", label: name, identity: value.statementId });
    }
  }
  return uniqueGeometryArrayCandidates(result);
};

const geometryArrayMemberCompletions = (
  compiled: CompiledDslDocument,
  statementIndex: number,
  expected: GeometryArrayType,
  request?: ModuleCompletionRequest
): ModuleCompletionCandidate[] => {
  const semantic = expected.elementType === "point"
    ? geometryCompletions(compiled, statementIndex, "point", request)
    : geometryInterfaceCompletions(compiled, statementIndex, expected.elementType, request);
  return uniqueGeometryArrayCandidates([
    ...semantic,
    ...sourceModuleGeometryParameterCompletions(compiled, statementIndex, expected)
  ]);
};

const geometryArrayCandidates = (
  compiled: CompiledDslDocument,
  statementIndex: number,
  context: GeometryArrayCompletionContext,
  request?: ModuleCompletionRequest
) => context.mode === "member"
  ? geometryArrayMemberCompletions(compiled, statementIndex, context.expectedType, request)
  : geometryArrayReferenceCompletions(compiled, statementIndex, context.expectedType, request);

const importedModuleCalleeCompletions = (
  compiled: CompiledDslDocument,
  statementIndex: number,
  request: ModuleCompletionRequest,
  input: ReturnType<typeof lexicalInput>
): ModuleCompletionCandidate[] => {
  const source = request.liveStatementText;
  const position = request.logicalCursorPosition;
  const runtime = compiled.moduleRuntimeContext;
  if (!source || position === undefined || !runtime?.valid || !input) return [];
  const equals = source.indexOf("=");
  if (equals < 0 || position <= equals) return [];
  const typedCallee = source.slice(equals + 1, position).trim();
  const separator = typedCallee.indexOf("::");
  if (separator <= 0 || typedCallee.slice(separator + 2).includes("::")) return [];
  const alias = typedCallee.slice(0, separator).trim();
  if (!alias) return [];

  const lookup = resolveModuleLexicalDeclaration(input, statementIndex, alias, {
    scopeId: request.scopeId,
    sourceOrderIndex: request.sourceOrderIndex
  });
  if (lookup.kind !== "resolved" || lookup.declaration.kind !== "import") return [];

  const importer = runtime.graph.nodes.get(runtime.rootDocumentId);
  const edge = importer?.imports.find((candidate) =>
    candidate.importIdentity.localIdentity === lookup.declaration.statementId &&
    candidate.status === "resolved" &&
    candidate.targetDocumentId
  );
  const target = edge?.targetDocumentId ? runtime.graph.nodes.get(edge.targetDocumentId) : undefined;
  if (!target?.valid || !target.publicApi.valid) return [];
  return [...target.publicApi.publicEntriesByName.values()]
    .filter((entry) => entry.family === "module")
    .map((entry) => ({
      kind: "module" as const,
      label: entry.name,
      identity: moduleSemanticIdentityKey(entry.identity)
    }));
};

const moduleCalleeCompletions = (compiled: CompiledDslDocument, statementIndex: number, request: ModuleCompletionRequest): ModuleCompletionCandidate[] => {
  const namespace = compiled.sourceLexicalNamespace;
  const owner = currentModuleDefinition(compiled, statementIndex, request.scopeId);
  const input = lexicalInput(compiled, owner);
  if (!namespace || !input) return [];
  const local = namespace.allDeclarations
    .filter((declaration) => declaration.kind === "moduleDefinition")
    .filter((declaration) => {
      const lookup = resolveModuleLexicalDeclaration(input, statementIndex, declaration.name, { scopeId: request.scopeId, sourceOrderIndex: request.sourceOrderIndex });
      return lookup.kind === "resolved" && lookup.declaration.statementId === declaration.statementId;
    })
    .map((declaration) => ({ kind: "module" as const, label: declaration.name, identity: declaration.statementId }));
  return [...local, ...importedModuleCalleeCompletions(compiled, statementIndex, request, input)];
};

const sourceModuleTemplateCandidateFor = (
  definition: ModuleDefinitionSemantic,
  sourceCallee: string
): SourceModuleTemplateCandidate => {
  const definitionIdentity = definition.identity;
  return {
    kind: "module",
    label: sourceCallee,
    sourceCallee,
    identity: definitionIdentity ? moduleSemanticIdentityKey(definitionIdentity) : definition.statementId,
    ...(definitionIdentity ? { definitionIdentity } : {}),
    parameters: definition.parameters
  };
};

/**
 * Returns the legal Module callees at one captured Source insertion location.
 * Resolution remains owned by the existing lexical namespace, Module semantic
 * analysis, and graph-backed public API; this function only projects those
 * resolved products for Source Template insertion.
 */
export const sourceModuleTemplateCandidates = ({
  compiled,
  insertion
}: {
  compiled: CompiledDslDocument;
  insertion: SourceModuleTemplateInsertionLocation;
}): SourceModuleTemplateCandidate[] => {
  const namespace = compiled.sourceLexicalNamespace;
  const analysis = compiled.moduleSemanticAnalysis;
  if (!namespace) return [];

  const owner = currentModuleDefinition(compiled, insertion.statementIndex, insertion.scopeId);
  const input = lexicalInput(compiled, owner);
  if (!input) return [];

  const result: SourceModuleTemplateCandidate[] = [];
  const seen = new Set<string>();
  const add = (candidate: SourceModuleTemplateCandidate): void => {
    if (seen.has(candidate.identity)) return;
    seen.add(candidate.identity);
    result.push(candidate);
  };

  for (const declaration of namespace.allDeclarations) {
    if (declaration.kind !== "moduleDefinition") continue;
    const resolved = visibleLookup(
      compiled,
      insertion.statementIndex,
      declaration.name,
      insertion.scopeId,
      insertion.sourceOrderIndex
    );
    if (resolved?.lookup.kind !== "resolved" || resolved.lookup.declaration.statementId !== declaration.statementId) continue;
    const definition = analysis?.definitionsByStatementId.get(declaration.statementId);
    if (!definition) continue;
    add(sourceModuleTemplateCandidateFor(
      definition,
      formatDslReferencePath({ absolute: false, segments: [definition.name] })
    ));
  }

  const runtime = compiled.moduleRuntimeContext;
  const importer = runtime?.valid ? runtime.graph.nodes.get(runtime.rootDocumentId) : undefined;
  if (!runtime || !importer) return result;

  for (const declaration of namespace.allDeclarations) {
    if (declaration.kind !== "import") continue;
    const resolved = visibleLookup(
      compiled,
      insertion.statementIndex,
      declaration.name,
      insertion.scopeId,
      insertion.sourceOrderIndex
    );
    if (resolved?.lookup.kind !== "resolved" || resolved.lookup.declaration.statementId !== declaration.statementId) continue;

    const edge = importer.imports.find((candidate) =>
      candidate.importIdentity.localIdentity === declaration.statementId &&
      candidate.status === "resolved" &&
      candidate.targetDocumentId !== undefined
    );
    if (!edge?.targetDocumentId) continue;
    const target = runtime.graph.nodes.get(edge.targetDocumentId);
    if (!target?.valid || !target.publicApi.valid) continue;

    for (const entry of target.publicApi.publicEntriesByName.values()) {
      if (entry.family !== "module") continue;
      const definition = runtime.definitionFor(entry.identity);
      if (!definition) continue;
      add(sourceModuleTemplateCandidateFor(
        definition,
        formatDslReferencePath({ absolute: false, segments: [declaration.name, entry.name] })
      ));
    }
  }

  return result;
};

const liveArguments = (request: ModuleCompletionRequest) => {
  const source = request.liveStatementText;
  if (!source) return null;
  const open = source.indexOf("(");
  if (open < 0) return null;
  const close=matchingDslDelimiter(source,open,source.length);
  return scanCallArgs(source, { start: open + 1, end: close < 0 ? source.length : close }).args;
};

const shorthandLabelForArgument = (argument: ScannedArg): string | null => {
  if (argument.key !== null) return argument.key;
  const parsed = parseDslSourceReference(argument.value);
  if (parsed.kind !== "valid") return null;
  const { reference } = parsed;
  return !reference.path.absolute && reference.path.segments.length === 1 && reference.property === null
    ? reference.path.segments[0]
    : null;
};

const shorthandSourceFor = (name: string) => formatDslReferencePath({ absolute: false, segments: [name] });

const shorthandCompatible = (
  compiled: CompiledDslDocument,
  statementIndex: number,
  parameter: ModuleCompletionParameterMetadata,
  request: ModuleCompletionRequest
) => {
  const resolved = visibleLookup(compiled, statementIndex, parameter.name, request.scopeId, request.sourceOrderIndex);
  if (!resolved) return false;
  if (resolved.lookup.kind === "resolved" &&
    resolved.lookup.declaration.statementIndex >= (request.sourceOrderIndex ?? statementIndex)) return false;
  const expectedRecord = parameter.recordTypeIdentity ?? null;
  if (expectedRecord) {
    const { lookup } = resolved;
    if (lookup.kind === "parameter") {
      return lookup.parameter.value.recordTypeIdentity === expectedRecord;
    }
    if (lookup.kind === "resolved" && lookup.declaration.kind === "recordValue") {
      return compiled.sourceLexicalNamespace?.recordSemanticAnalysis?.valuesByStatementId.get(lookup.declaration.statementId)?.typeIdentity === expectedRecord;
    }
    return false;
  }
  if (!parameter.type) return false;
  const expectedScalar = scalarTypeOf(parameter.type);
  const expectedGeometry = moduleGeometryInterfaceTypeOf(parameter.type);
  const { lookup } = resolved;
  if (lookup.kind === "iteration") return expectedScalar?.kind === "number";
  if (lookup.kind === "parameter") {
    const actualScalar = scalarTypeOf(lookup.parameter.value.type);
    if (expectedScalar) return Boolean(actualScalar && isScalarTypeAssignable(actualScalar, expectedScalar));
    const actualGeometry = moduleGeometryInterfaceTypeOf(lookup.parameter.value.type);
    return Boolean(expectedGeometry && isModuleGeometryInterfaceAssignable(actualGeometry, expectedGeometry));
  }
  if (lookup.kind !== "resolved") return false;
  if (lookup.declaration.kind === "typedDeclaration" && lookup.declaration.statement.kind === "typedDeclaration") {
    const actualScalar = scalarTypeOfDslValueType(lookup.declaration.statement.valueType);
    return Boolean(expectedScalar && actualScalar && isScalarTypeAssignable(actualScalar, expectedScalar));
  }
  if (lookup.declaration.kind === "geometry" && lookup.declaration.statement.kind === "element") {
    const actualGeometry = moduleGeometryInterfaceTypeOfElement(lookup.declaration.statement);
    return Boolean(expectedGeometry && isModuleGeometryInterfaceAssignable(actualGeometry, expectedGeometry));
  }
  return false;
};

const moduleArgumentLabels = (compiled: CompiledDslDocument, statementIndex: number, request: ModuleCompletionRequest): ModuleCompletionCandidate[] => {
  const statement = compiled.statements[statementIndex];
  const live = liveArguments(request) ?? [];
  const used = new Set<string>([
    ...(request.usedArgumentNames ?? []),
    ...live.map(shorthandLabelForArgument).filter((label): label is string => Boolean(label)),
    ...(live.length === 0 && statement?.kind === "moduleInstance"
      ? statement.arguments.map((argument) => argument.label).filter((label): label is string => Boolean(label))
      : [])
  ]);

  let parameters: readonly ModuleCompletionParameterMetadata[] | null = request.currentDefinitionParameters ?? null;
  if (!parameters) {
    const instance = currentInstance(compiled, statementIndex);
    if (!instance?.callee || statement?.kind !== "moduleInstance") return [];
    const definition = definitionForInstance(compiled, instance);
    if (!definition) return [];
    parameters = definition.parameters;
  }
  const remaining = parameters.filter((parameter) => !used.has(parameter.name));
  const shorthand = remaining
    .filter((parameter) => shorthandCompatible(compiled, statementIndex, parameter, request))
    .map((parameter) => ({
      kind: "literal" as const,
      label: shorthandSourceFor(parameter.name),
      detail: `same-name Module argument for ${parameter.name}`,
      identity: `module-argument-shorthand:${parameter.definitionStatementId}:${parameter.parameterIndex}`
    }));
  const explicit = remaining.map((parameter) => ({ kind: "argumentName" as const, label: parameter.name }));
  return [...shorthand, ...explicit];
};

type ModuleArgumentParameterSlot = {
  definitionStatementId: string;
  parameterIndex: number;
  type: DslModuleParameterType | null;
  optional: boolean;
  recordTypeIdentity: string | null;
};

const recordTypeIdentityForSlot = (
  compiled: CompiledDslDocument,
  definitionStatementId: string,
  parameterIndex: number
) => compiled.moduleSemanticAnalysis?.definitionsByStatementId.get(definitionStatementId)?.parameters[parameterIndex]?.recordTypeIdentity ??
  compiled.sourceLexicalNamespace?.recordSemanticAnalysis?.moduleParameters.find((parameter) =>
    parameter.definitionStatementId === definitionStatementId && parameter.parameterIndex === parameterIndex
  )?.typeIdentity ?? null;

const moduleArgumentParameterSlot = (
  compiled: CompiledDslDocument,
  statementIndex: number,
  argumentIndex: number,
  request: ModuleCompletionRequest
): ModuleArgumentParameterSlot | null => {
  const instance = currentInstance(compiled, statementIndex);
  const definition = definitionForInstance(compiled, instance);
  if (!definition) return null;
  const liveArgument = liveArguments(request)?.[argumentIndex];
  if (request.currentDefinitionParameters) {
    const parameter = liveArgument?.key
      ? request.currentDefinitionParameters.find((candidate) => candidate.name === liveArgument.key)
      : request.currentDefinitionParameters[argumentIndex];
    return parameter
      ? {
definitionStatementId: parameter.definitionStatementId,
parameterIndex: parameter.parameterIndex,
type: parameter.type,
optional: parameter.optional,
recordTypeIdentity: parameter.recordTypeIdentity ?? recordTypeIdentityForSlot(compiled, parameter.definitionStatementId, parameter.parameterIndex)
        }
      : null;
  }
  const binding = instance?.parameterBindings.find((candidate) => candidate.argumentIndex === argumentIndex);
  const parameter = liveArgument?.key
    ? definition.parameters.find((candidate) => candidate.name === liveArgument.key)
    : binding && definition.parameters[binding.parameterIndex];
  if (parameter) {
    return {
      definitionStatementId: parameter.definitionStatementId,
      parameterIndex: parameter.parameterIndex,
      type: parameter.type,
      optional: parameter.optional,
      recordTypeIdentity: parameter.recordTypeIdentity ?? recordTypeIdentityForSlot(compiled, parameter.definitionStatementId, parameter.parameterIndex)
    };
  }
  return binding
    ? {
        definitionStatementId: definition.statementId,
        parameterIndex: binding.parameterIndex,
        type: binding.parameterType,
        optional: definition.parameters[binding.parameterIndex]?.optional ?? false,
        recordTypeIdentity: recordTypeIdentityForSlot(compiled, definition.statementId, binding.parameterIndex)
      }
    : null;
};

const moduleArgumentParameterType = (
  compiled: CompiledDslDocument,
  statementIndex: number,
  argumentIndex: number,
  request: ModuleCompletionRequest
): DslModuleParameterType | null =>
  moduleArgumentParameterSlot(compiled, statementIndex, argumentIndex, request)?.type ?? null;

export const moduleArgumentGeometryArrayContext = (
  compiled: CompiledDslDocument,
  statementIndex: number,
  argumentIndex: number,
  request: ModuleCompletionRequest
): GeometryArrayCompletionContext | null => {
  const slot = moduleArgumentParameterSlot(compiled, statementIndex, argumentIndex, request);
  const expectedType = slot
    ? geometryArrayTypeForSlot(compiled, slot.definitionStatementId, slot.parameterIndex)
    : null;
  if (!expectedType || !request.liveStatementText || request.logicalCursorPosition === undefined) return null;
  const liveArgument = liveArguments(request)?.[argumentIndex];
  const valueSpan = liveArgument
    ? liveArgument.valueSpan.start === liveArgument.valueSpan.end && liveArgument.rawValueSpan
      ? liveArgument.rawValueSpan
      : liveArgument.valueSpan
    : request.argumentValueSpan;
  if (!valueSpan) return null;
  return geometryArrayValueCompletionContextAt(
    request.liveStatementText,
    request.logicalCursorPosition,
    { start: valueSpan.start, end: Math.max(valueSpan.end, request.logicalCursorPosition) },
    expectedType
  );
};

const geometryArrayContextForRequest = (
  compiled: CompiledDslDocument,
  statementIndex: number,
  request: ModuleCompletionRequest
): GeometryArrayCompletionContext | null => {
  if (request.liveStatementText && request.logicalCursorPosition !== undefined) {
    const declaration = geometryArrayDeclarationCompletionContextAt(
      request.liveStatementText,
      request.logicalCursorPosition
    );
    if (declaration) return declaration;
  }
  return request.argumentIndex !== undefined
    ? moduleArgumentGeometryArrayContext(compiled, statementIndex, request.argumentIndex, request)
    : null;
};

const moduleScalarExpectedType = (
  parameterType: DslModuleParameterType | null,
  argumentIndex: number,
  request: ModuleCompletionRequest,
  optional: boolean
): {type:ScalarExpressionType|null;requiresOptionalBinding?:true;coalesceOperand?:ScalarCoalesceOperand;typeProof?:ScalarOperandTypeProof;notOperand?:true} => {
  const rootType = scalarTypeOf(parameterType);
  const rootExpressionType = rootType && optional ? {kind:"optional" as const,valueType:rootType} : rootType;
  if (!request.liveStatementText || request.logicalCursorPosition === undefined) return {type:rootExpressionType};
  const liveArgument = liveArguments(request)?.[argumentIndex];
  const valueSpan = liveArgument
    ? liveArgument.valueSpan.start === liveArgument.valueSpan.end && liveArgument.rawValueSpan
      ? liveArgument.rawValueSpan
      : liveArgument.valueSpan
    : request.argumentValueSpan;
  if (!valueSpan) return {type:rootExpressionType};
  const context = scalarExpressionCompletionContextAt(
    request.liveStatementText,
    request.logicalCursorPosition,
    valueSpan,
    rootType,true,rootExpressionType
  );
  if(context?.kind!=="operand")return {type:rootType,notOperand:true};
  if(context.coalesceOperand)return {type:context.expectedType,requiresOptionalBinding:true,coalesceOperand:context.coalesceOperand,typeProof:context.typeProof};
  return {type:isWholeScalarReferenceOperand(request.liveStatementText,valueSpan,request.logicalCursorPosition) ? rootExpressionType : context.expectedType ?? rootType,typeProof:context.typeProof};
};

export const isStaticModuleArgumentCompletionOwner = (compiled: CompiledDslDocument, statementIndex: number) => {
  if(!compiled.statements[statementIndex]?.enclosing||!compiled.sourceLexicalNamespace)return false;
  const owner=staticSourceOwnerForStatement(compiled.sourceLexicalNamespace,statementIndex);
  if(!owner)return false;
  if(owner.boundary.kind==="root")return true;
  const opener=owner.boundary.openingStatementIndex;
  return (owner.boundary.kind==="example"||owner.boundary.kind==="module")&&opener!==null&&!compiled.statements[opener]?.enclosing;
};

const priorArgumentInstance = (
  compiled: CompiledDslDocument,
  statementIndex: number,
  name: string,
  request: ModuleCompletionRequest
) => {
  const result = visibleLookup(compiled, statementIndex, name, request.scopeId, request.sourceOrderIndex)?.lookup;
  return result?.kind === "resolved" && result.declaration.kind === "moduleInstance" &&
    result.declaration.statementIndex < (request.sourceOrderIndex ?? statementIndex) ? result.declaration : null;
};

const moduleArgumentInstanceHeads = (
  compiled: CompiledDslDocument,
  statementIndex: number,
  argumentIndex: number,
  request: ModuleCompletionRequest
): ModuleCompletionCandidate[] => {
  const span = request.argumentValueSpan;
  const text = request.liveStatementText;
  if (!span || text === undefined || !isStaticModuleArgumentCompletionOwner(compiled, statementIndex)) return [];
  const value = liveArguments(request)?.[argumentIndex]?.valueSpan;
  if (!value) return [];
  // Complete one bare receiver in a whole argument, not an arbitrary
  // expression. Use the regular Source grammar, including its full names.
  let receiverEnd = span.start;
  let tail: string | null = null;
  if (value.start !== value.end) {
    if (span.start !== value.start) return [];
    const parsed = parseDslSourceReferenceAt(text, value.start, value.end, {
      rolePostfix: true, allowIncompleteProperty: true
    });
    if (parsed.kind !== "valid" || parsed.end !== value.end) return [];
    const ref = parsed.reference;
    if (ref.path.absolute || ref.path.moduleBody || ref.path.segments.length !== 1) return [];
    const postfix = ref.postfix ?? [];
    const suffix = postfix[0];
    if (postfix.length > 1 || (suffix && (suffix.kind !== "member" || suffix.optional))) return [];
    receiverEnd = ref.pathRange.end;
    tail = suffix?.kind === "member" ? suffix.name : null;
  }
  if (span.end > receiverEnd) return [];
  const prefix = text.slice(span.start, span.end).toLowerCase();
  const names = new Set(compiled.sourceLexicalNamespace?.allDeclarations
    .filter(entry => entry.kind === "moduleInstance" && entry.name.toLowerCase().startsWith(prefix))
    .map(entry => entry.name));
  const results: ModuleCompletionCandidate[] = [];
  for (const name of names) {
    const declaration = priorArgumentInstance(compiled, statementIndex, name, request);
    if (!declaration || !isStaticModuleArgumentCompletionOwner(compiled, declaration.statementIndex)) continue;
    const instance = compiled.moduleSemanticAnalysis?.instancesByStatementId.get(declaration.statementId);
    if (!instance || instance.calleeResolution !== "resolved") continue;
    const members = qualifiedMemberCompletions(compiled, statementIndex, {
      ...request, kind: "qualifiedMember", argumentIndex, logicalCursorPosition: undefined,
      qualifiedInstanceName: name, authoredModuleMember: true
    });
    // Reuse the member query's type and visibility rules. Keep a typed member
    // suffix in place rather than replacing it with a second qualification.
    if (!members.length || (tail && !members.some(member => member.label.startsWith(tail)))) continue;
    results.push({
      kind: "module", label: name + ".", sourceText: tail === null ? name + "." : name,
      identity: declaration.statementId, moduleArgumentInstanceHead: { receiverEnd }
    });
  }
  return results;
};

const moduleArgumentValues = (compiled: CompiledDslDocument, statementIndex: number, argumentIndex: number, request: ModuleCompletionRequest): ModuleCompletionCandidate[] => {
  const parameterType = moduleArgumentParameterType(compiled, statementIndex, argumentIndex, request);
  if (scalarWordKindAtRequest(request) === "choiceLiteral" && parameterType?.kind !== "choice") return [];
  const arrayContext = moduleArgumentGeometryArrayContext(compiled, statementIndex, argumentIndex, request);
  if (arrayContext) return geometryArrayCandidates(compiled, statementIndex, arrayContext, request);
  const slot = moduleArgumentParameterSlot(compiled, statementIndex, argumentIndex, request);
  if (slot?.recordTypeIdentity) return recordCompletions(compiled, statementIndex, slot.recordTypeIdentity, request);
  const heads = slot && parameterType ? moduleArgumentInstanceHeads(compiled, statementIndex, argumentIndex, request) : [];
  if (heads.some(head => head.sourceText !== head.label)) return heads;
  if (parameterType?.kind === "point") return [...geometryCompletions(compiled, statementIndex, "point", request), ...heads];
  const geometryInterfaceType = moduleGeometryInterfaceTypeOf(parameterType);
  const scalarExpectation = geometryInterfaceType ? null : moduleScalarExpectedType(parameterType, argumentIndex, request, slot?.optional ?? false);
  if(scalarExpectation?.notOperand)return [];
  const ordinary = geometryInterfaceType
    ? geometryInterfaceCompletions(compiled, statementIndex, geometryInterfaceType, request)
    : scalarCompletions(compiled, statementIndex, scalarExpectation?.type, {...request,typeProof:scalarExpectation?.typeProof,...(scalarExpectation?.requiresOptionalBinding ? {requiresOptionalBinding:true as const,coalesceOperand:scalarExpectation.coalesceOperand}: {})});
  return [...ordinary, ...heads];
};

const deferredInstanceIdOf = (target: ModuleScalarSourceTarget | ModuleGeometrySourceTarget | ModuleGeometryPropertySourceTarget | null) =>
  target?.kind === "deferredModuleScalarExport" || target?.kind === "deferredModuleExport" || target?.kind === "deferredModuleExportProperty"
    ? target.instanceStatementId
    : null;

type QualifiedMemberContext = {
  instanceStatementId: string;
  memberKind: "scalar" | "geometry";
  expectedScalarType: ScalarType | null;
};

const containsLogicalPosition = (position: number, span: { start: number; end: number }) =>
  position >= span.start && position <= span.end;

const qualifiedMemberContextAt = (
  compiled: CompiledDslDocument,
  statementIndex: number,
  request: ModuleCompletionRequest
): QualifiedMemberContext | null => {
  const logicalPosition = request.logicalCursorPosition;
  if (logicalPosition === undefined) return null;
  const owner = currentModuleDefinition(compiled, statementIndex, request.scopeId);
  const body = owner?.bodyStatements.find((candidate) => candidate.statementIndex === statementIndex);
  for (const site of body?.scalarExpressions ?? []) {
    for (const reference of site.expression.references) {
      const instanceStatementId = deferredInstanceIdOf(reference.target);
      if (!instanceStatementId || !containsLogicalPosition(logicalPosition, reference.span)) continue;
      return {
        instanceStatementId,
        memberKind: "scalar",
        expectedScalarType: site.expression.ast.kind === "reference" && site.expression.type?.kind !== "optional" ? site.expression.type : null
      };
    }
  }
  for (const site of body?.textTemplateHoles ?? []) {
    for (const reference of site.expression.references) {
      const instanceStatementId = deferredInstanceIdOf(reference.target);
      if (!instanceStatementId || !containsLogicalPosition(logicalPosition, reference.span)) continue;
      return { instanceStatementId, memberKind: "scalar", expectedScalarType: site.expression.ast.kind === "reference" && site.expression.type?.kind !== "optional" ? site.expression.type : null };
    }
  }
  for (const site of body?.geometryReferences ?? []) {
    const instanceStatementId = deferredInstanceIdOf(site.reference.target);
    if (instanceStatementId && containsLogicalPosition(logicalPosition, site.reference.span)) {
      return { instanceStatementId, memberKind: "geometry", expectedScalarType: null };
    }
  }
  for (const site of body?.scalarExpressions ?? []) {
    for (const reference of site.expression.geometryProperties) {
      const instanceStatementId = deferredInstanceIdOf(reference.target);
      if (instanceStatementId && containsLogicalPosition(logicalPosition, reference.span)) {
        return { instanceStatementId, memberKind: "geometry", expectedScalarType: null };
      }
    }
  }
  const rootScalarSite = compiled.moduleSemanticAnalysis?.rootScalarExpressionsByStatementId.get(
    compiled.statementMap?.statementIdByStatementIndex?.get(statementIndex) ?? ""
  );
  const rootScalarExpectedType = rootScalarSite?.expression.ast.kind === "reference" && rootScalarSite.expression.type?.kind !== "optional" ? rootScalarSite.expression.type : null;
  for (const reference of rootScalarSite?.expression.references ?? []) {
    const instanceStatementId = deferredInstanceIdOf(reference.target);
    if (!instanceStatementId || !containsLogicalPosition(logicalPosition, reference.span)) continue;
    return {
      instanceStatementId,
      memberKind: "scalar",
      expectedScalarType: rootScalarExpectedType
    };
  }
  for (const site of compiled.moduleSemanticAnalysis?.rootGeometryReferencesByStatementId.get(
    compiled.statementMap?.statementIdByStatementIndex?.get(statementIndex) ?? ""
  ) ?? []) {
    const instanceStatementId = deferredInstanceIdOf(site.reference.target);
    if (instanceStatementId && containsLogicalPosition(logicalPosition, site.reference.span)) {
      return { instanceStatementId, memberKind: "geometry", expectedScalarType: null };
    }
  }
  return null;
};

const stableQualifiedInstanceIdAt = (compiled: CompiledDslDocument, statementIndex: number, request: ModuleCompletionRequest) => {
  const logicalPosition = request.logicalCursorPosition;
  if (logicalPosition === undefined) return null;
  const body = currentModuleDefinition(compiled, statementIndex, request.scopeId)?.bodyStatements.find((candidate) => candidate.statementIndex === statementIndex);
  for (const site of body?.geometryReferences ?? []) {
    if (logicalPosition >= site.reference.span.start && logicalPosition <= site.reference.span.end) {
      const id = deferredInstanceIdOf(site.reference.target);
      if (id) return id;
    }
  }
  for (const site of body?.scalarExpressions ?? []) {
    for (const reference of site.expression.geometryProperties) {
      if (logicalPosition >= reference.span.start && logicalPosition <= reference.span.end) {
        const id = deferredInstanceIdOf(reference.target);
        if (id) return id;
      }
    }
  }
  const statementId = compiled.statementMap?.statementIdByStatementIndex?.get(statementIndex);
  if (!statementId) return null;
  for (const site of compiled.moduleSemanticAnalysis?.rootGeometryReferencesByStatementId.get(statementId) ?? []) {
    if (logicalPosition >= site.reference.span.start && logicalPosition <= site.reference.span.end) {
      const id = deferredInstanceIdOf(site.reference.target);
      if (id) return id;
    }
  }
  return null;
};


const qualifiedGeometryArrayMemberCompletions = (
  compiled: CompiledDslDocument,
  definition: ModuleDefinitionSemantic,
  expected: GeometryArrayType,
  endpointSeparator: "." | "#" = "."
): ModuleCompletionCandidate[] => {
  const statements = definitionDocumentStatements(compiled, definition);
  return definition.exports.flatMap(entry => {
    if (entry.kind !== "geometry" || isDslOptionalValueType(entry.declaredValueType)) return [];
    const actual = entry.sourceSlot ? entry.interfaceType : moduleGeometryInterfaceTypeOfElement(statements[entry.exportedStatementIndex]);
    return actual ? geometryArrayMemberCandidates(entry.name, actual,
      exportIdentityForCandidate(compiled, definition, entry), expected, endpointSeparator) : [];
  });
};

const geometryArrayMemberCandidates = (
  name: string, actual: NonNullable<ReturnType<typeof moduleGeometryInterfaceTypeOfElement>>,
  identity: string, expected: GeometryArrayType, endpointSeparator: "." | "#"
): ModuleCompletionCandidate[] => {
  if (expected.elementType === "point" && (actual === "line" || actual === "path")) {
    return ["start", "end"].map(endpoint => ({
      kind: "geometry", label: `${name}${endpointSeparator}${endpoint}`, identity: `${identity}:${endpoint}`
    }));
  }
  return isModuleGeometryInterfaceAssignable(actual, expected.elementType)
    ? [{ kind: "geometry", label: name, identity }] : [];
};

const qualifiedGeometryArrayReferenceCompletions = (
  compiled: CompiledDslDocument,
  definition: ModuleDefinitionSemantic,
  expected: GeometryArrayType
): ModuleCompletionCandidate[] =>
  definition.exports.flatMap(entry => {
    if (entry.kind !== "collection" || !entry.sourceSlot) return [];
    const actual = geometryArrayTypeOfDslValueType(entry.declaredValueType ?? entry.valueType);
    return actual && isGeometryArrayTypeAssignable(actual, expected)
      ? [{ kind: "binding", label: entry.name, identity: exportIdentityForCandidate(compiled, definition, entry) }]
      : [];
  });

export const moduleAuthoredGeometryArrayCandidates = (
  compiled: CompiledDslDocument,
  statementIndex: number,
  receiver: string,
  context: GeometryArrayCompletionContext
): ModuleCompletionCandidate[] => {
  const definition = moduleDefinitionForAuthoredReceiver(compiled, statementIndex, receiver);
  if (!definition) {
    if (compiled.moduleSemanticAnalysis) return [];
    // A dirty array initializer can suppress full Module analysis. Recover
    // only a source-resolved local callee and its typed exported declarations.
    return sourceQualifiedGeometryArrayCandidates(compiled, statementIndex, receiver, context, { authored: true });
  }
  return context.mode === "arrayReference"
    ? qualifiedGeometryArrayReferenceCompletions(compiled, definition, context.expectedType)
    : qualifiedGeometryArrayMemberCompletions(compiled, definition, context.expectedType, "#");
};

const sourceQualifiedGeometryArrayCompletions = (
  compiled: CompiledDslDocument,
  statementIndex: number,
  request: ModuleCompletionRequest
): ModuleCompletionCandidate[] | null => {
  const context = geometryArrayContextForRequest(compiled, statementIndex, request);
  if (!context || !request.qualifiedInstanceName) return null;
  return sourceQualifiedGeometryArrayCandidates(compiled, statementIndex, request.qualifiedInstanceName, context, request);
};

const sourceQualifiedGeometryArrayCandidates = (
  compiled: CompiledDslDocument,
  statementIndex: number,
  receiver: string,
  context: GeometryArrayCompletionContext,
  options: { authored?: true; scopeId?: string; sourceOrderIndex?: number }
): ModuleCompletionCandidate[] => {
  const resolved = options.authored ? null : visibleLookup(
    compiled,
    statementIndex,
    receiver,
    options.scopeId,
    options.sourceOrderIndex
  );
  const scoped = options.authored && compiled.sourceLexicalNamespace
    ? resolveSourceLexicalPath(compiled.sourceLexicalNamespace, statementIndex, parseDslReferenceToken(receiver), { authoredRolePath: true })
    : resolved?.lookup;
  if (scoped?.kind !== "resolved" || scoped.declaration.kind !== "moduleInstance") return [];
  const endpointSeparator = options.authored ? "#" : ".";
  if (compiled.moduleSemanticAnalysis) {
    const instance = currentInstance(compiled, scoped.declaration.statementIndex);
    const definition = definitionForInstance(compiled, instance);
    if (!definition) return [];
    return context.mode === "arrayReference"
      ? qualifiedGeometryArrayReferenceCompletions(compiled, definition, context.expectedType)
      : qualifiedGeometryArrayMemberCompletions(compiled, definition, context.expectedType, endpointSeparator);
  }

  const ownerIndex = options.authored ? sourceModuleOwnerIndex(compiled, statementIndex) : null;
  if (ownerIndex !== null && sourceModuleOwnerIndex(compiled, scoped.declaration.statementIndex) !== ownerIndex) return [];
  const instanceStatement = compiled.statements[scoped.declaration.statementIndex];
  const input = lexicalInput(compiled, null);
  if (instanceStatement?.kind !== "moduleInstance" || !input) return [];
  const callee = resolveModuleLexicalDeclaration(
    input,
    scoped.declaration.statementIndex,
    instanceStatement.moduleName
  );
  if (callee.kind !== "resolved" || callee.declaration.kind !== "moduleDefinition") return [];
  const definitionIndex = callee.declaration.statementIndex;
  const ownerId = callee.declaration.statementId;
  const explicit = moduleExplicitExportTargets(input, compiled.statements, definitionIndex, ownerId);
  const candidates: ModuleCompletionCandidate[] = [];
  for (const [name, { target, entryIndex }] of explicit ?? []) {
    const identity = exportSlotCompletionKey(ownerId, entryIndex, compiled.sourceSemanticAnalysis?.documentId);
    if (context.mode === "arrayReference") {
      const actual = target.statement.kind === "typedDeclaration"
        ? geometryArrayTypeOfDslValueType(target.statement.valueType) : null;
      if (actual && isGeometryArrayTypeAssignable(actual, context.expectedType)) {
        candidates.push({ kind: "binding", label: name, identity });
      }
    } else {
      const actual = target.statement.kind === "typedDeclaration"
        ? isDslGeometryValueType(target.statement.valueType) ? target.statement.valueType.kind : null
        : moduleGeometryInterfaceTypeOfElement(target.statement);
      if (actual) candidates.push(...geometryArrayMemberCandidates(name, actual, identity, context.expectedType, endpointSeparator));
    }
  }
  return candidates;
};

const qualifiedMemberCompletions = (compiled: CompiledDslDocument, statementIndex: number, request: ModuleCompletionRequest): ModuleCompletionCandidate[] => {
  const analysis = compiled.moduleSemanticAnalysis;
  if (!analysis) return [];
  // Bare instance heads and their continuation must agree on the same
  // lexical instance. Qualified receiver forms have their own resolution.
  if (request.argumentIndex !== undefined && request.authoredModuleMember && request.qualifiedInstanceName &&
      isStaticModuleArgumentCompletionOwner(compiled, statementIndex) &&
      isSingleAuthoredReferenceName(request.qualifiedInstanceName) &&
      !priorArgumentInstance(compiled, statementIndex, request.qualifiedInstanceName, request)) return [];
  const context = qualifiedMemberContextAt(compiled, statementIndex, request);
  const semanticInstanceStatementId = context?.instanceStatementId ?? stableQualifiedInstanceIdAt(compiled, statementIndex, request);
  const instanceStatementId = semanticInstanceStatementId ?? (() => {
    if (!request.qualifiedInstanceName) return null;
    const resolved = visibleLookup(compiled, statementIndex, request.qualifiedInstanceName, request.scopeId, request.sourceOrderIndex);
    return resolved?.lookup.kind === "resolved" && resolved.lookup.declaration.kind === "moduleInstance"
      ? resolved.lookup.declaration.statementId
      : null;
  })();
  const instance = instanceStatementId ? analysis.instancesByStatementId.get(instanceStatementId) : null;
  const definition = request.authoredModuleMember && request.qualifiedInstanceName
    ? moduleDefinitionForAuthoredReceiver(compiled, statementIndex, request.qualifiedInstanceName)
    : definitionForInstance(compiled, instance ?? null);
  if (!definition) return [];
  const arrayContext = geometryArrayContextForRequest(compiled, statementIndex, request);
  if (arrayContext) {
    return arrayContext.mode === "member"
      ? qualifiedGeometryArrayMemberCompletions(compiled, definition, arrayContext.expectedType, request.authoredModuleMember ? "#" : ".")
      : qualifiedGeometryArrayReferenceCompletions(compiled, definition, arrayContext.expectedType);
  }
  if (request.expectedRecordTypeIdentity) {
    return definition.exports
      .filter((entry): entry is Extract<typeof entry, { kind: "record" }> => entry.kind === "record")
      .filter((entry) => entry.typeIdentity === request.expectedRecordTypeIdentity)
      .map((entry) => ({ kind: "record" as const, label: entry.name, identity: exportIdentityForCandidate(compiled, definition, entry) }));
  }
  if (request.argumentIndex !== undefined) {
    const parameterType = moduleArgumentParameterType(compiled, statementIndex, request.argumentIndex, request);
    const geometryInterfaceType = moduleGeometryInterfaceTypeOf(parameterType);
    if (geometryInterfaceType) {
      const statements = definitionDocumentStatements(compiled, definition);
      return definition.exports
        .filter((entry): entry is Extract<typeof entry, { kind: "geometry" }> => entry.kind === "geometry")
        .filter((entry) => !isDslOptionalValueType(entry.declaredValueType))
        .filter((entry) => isModuleGeometryInterfaceAssignable(
          entry.sourceSlot ? entry.interfaceType : moduleGeometryInterfaceTypeOfElement(statements[entry.exportedStatementIndex]),
          geometryInterfaceType
        ))
        .map((entry) => ({ kind: "geometry" as const, label: entry.name, identity: exportIdentityForCandidate(compiled, definition, entry) }));
    }
    const expected = scalarTypeOf(parameterType);
    const recordTypeIdentity = moduleArgumentParameterSlot(compiled, statementIndex, request.argumentIndex, request)?.recordTypeIdentity;
    if (recordTypeIdentity) {
      return definition.exports
        .filter((entry): entry is Extract<typeof entry, { kind: "record" }> => entry.kind === "record")
        .filter((entry) => entry.typeIdentity === recordTypeIdentity)
        .map((entry) => ({ kind: "record" as const, label: entry.name, identity: exportIdentityForCandidate(compiled, definition, entry) }));
    }
    if (!expected) return [];
    return definition.exports
      .filter((entry): entry is Extract<typeof entry, { kind: "scalar" }> => entry.kind === "scalar")
      .filter((entry) => isScalarTypeAssignable(entry.declaredType, expected))
      .map((entry) => ({ kind: "binding" as const, label: entry.name, identity: exportIdentityForCandidate(compiled, definition, entry) }));
  }
  const scalarContext = context?.memberKind === "scalar" || (!context && request.expectedScalarType !== null && request.expectedScalarType !== undefined);
  if (scalarContext) {
    const expected = context?.expectedScalarType ?? request.expectedScalarType ?? null;
    return definition.exports
      .filter((entry): entry is Extract<typeof entry, { kind: "scalar" }> => entry.kind === "scalar")
      .filter((entry) => !expected || isScalarTypeAssignable(entry.declaredType, expected))
      .map((entry) => ({ kind: "binding" as const, label: entry.name, identity: exportIdentityForCandidate(compiled, definition, entry) }));
  }
  return definition.exports
    .filter((entry): entry is Extract<typeof entry, { kind: "geometry" }> => entry.kind === "geometry")
    .filter((entry) => !isDslOptionalValueType(entry.declaredValueType))
    .filter((entry) => !request.expectedGeometryInterfaceType || isModuleGeometryInterfaceAssignable(
      entry.sourceSlot ? entry.interfaceType :
        moduleGeometryInterfaceTypeOfElement(definitionDocumentStatements(compiled, definition)[entry.exportedStatementIndex]),
      request.expectedGeometryInterfaceType
    ))
    .map((entry) => ({ kind: "geometry" as const, label: entry.name, identity: exportIdentityForCandidate(compiled, definition, entry) }));
};

/** Module candidates are source-semantic. Last-good identities are accepted
 * for dirty live positions only when the caller supplied a mapped statement;
 * names in the live buffer are never used to re-resolve identities. */
export const moduleCompletionCandidates = (request: ModuleCompletionRequest): ModuleCompletionCandidate[] => {
  const statementIndex = stableStatementIndex(request);
  if (statementIndex < 0 || !request.compiled.sourceLexicalNamespace) return [];
  if (request.kind === "callee") return moduleCalleeCompletions(request.compiled, statementIndex, request);
  if (request.kind === "label") return moduleArgumentLabels(request.compiled, statementIndex, request);
  const declarationArrayContext = request.liveStatementText && request.logicalCursorPosition !== undefined
    ? geometryArrayDeclarationCompletionContextAt(request.liveStatementText, request.logicalCursorPosition)
    : null;
  if (declarationArrayContext && request.kind !== "qualifiedMember") {
    return geometryArrayCandidates(request.compiled, statementIndex, declarationArrayContext, request);
  }
  if (request.kind === "qualifiedMember" && !request.authoredModuleMember) {
    const sourceArrayCandidates = sourceQualifiedGeometryArrayCompletions(request.compiled, statementIndex, request);
    if (sourceArrayCandidates !== null) return sourceArrayCandidates;
  }
  if (!request.compiled.moduleSemanticAnalysis) return [];
  if (request.expectedRecordTypeIdentity && request.kind === "reference") {
    return recordCompletions(request.compiled, statementIndex, request.expectedRecordTypeIdentity, request);
  }
  if (request.kind === "value") return moduleArgumentValues(request.compiled, statementIndex, request.argumentIndex ?? 0, request);
  if (request.kind === "qualifiedMember") return qualifiedMemberCompletions(request.compiled, statementIndex, request);
  if (request.expectedGeometryInterfaceType && request.kind === "reference") {
    return geometryInterfaceCompletions(request.compiled, statementIndex, request.expectedGeometryInterfaceType, request);
  }
  const owner = currentModuleDefinition(request.compiled, statementIndex, request.scopeId);
  if (!owner) return [];
  const bodyStatement = owner.bodyStatements.find((candidate) => candidate.statementIndex === statementIndex);
  const statement = request.compiled.statements[statementIndex];
  const logical = statement
    ? request.compiled.spans.sourceMap.statements.find((candidate) => candidate.range.from === statement.documentRange.from)
    : undefined;
  const logicalPosition = request.logicalCursorPosition ?? (logical ? physicalToLogicalOffset(request.compiled.spans.sourceMap, logical, request.cursorPosition) : null);
  const geometry = logicalPosition === null ? undefined : bodyStatement?.geometryReferences.find((site) => logicalPosition >= site.span.start && logicalPosition <= site.span.end);
  return geometry
    ? geometryCompletions(request.compiled, statementIndex, geometry.reference.expectedGeometryKind, request)
    : scalarCompletions(request.compiled, statementIndex, request.expectedScalarExpressionType ?? request.expectedScalarType ?? null, request);
};
