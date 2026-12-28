import { addSewingOccurrences } from "./sewingLanguage";
import type { DocumentId } from "../document/multiDocumentPrimitives";
import {collectionMappedValuesOf} from "./geometryArraySemantics";
import { encodeIdentityTuple } from "../document/identityTuple";
import { optionalMatchBinderId, authoredOptionalMatchBindings, type AuthoredOptionalMatchBinding } from "../scalars/optionalMatchBinder";
import { scalarTypeOfDslValueType } from "./dslValueTypes";
import { immutableCarryCollectionValueId } from "../scalars/immutableCarryIdentity";
import { resolvedIndexedForGroupTemplatePath, moduleOwnerIndexOf } from "./moduleSemanticAnalysis";
import { addModuleGeometryValueExpressionOccurrences,authoredGeometryValueMatchBindings,type ModuleGeometryOccurrenceInput } from "./moduleGeometryValueReferenceTraversal";
import { moduleParameterByName } from "./geometryArraySemanticAnalysis";
import { authoredRootStructuredPointListReferences } from "./dslAuthoredGeometrySemanticSites";
import { numericConstructionInputBindingIdFor, isRootNumericConstructionInputBinding } from "./rootNumericConstructionInputs";
import { authoredConstructionInputArgument, constructionInputMetadata } from "./dslConstructionInputMetadata";
import { authoredLogicalStatementEnvelopeAtIndex,sourceAndCompiledMatch } from "./sourceOwnership";
import { sourcePlacementFor } from "./dslSourceOutputProducts";
import { geometrySetPublicDrawableExport } from "./geometrySetRuntimeSelection";
import { resolveRecordStylePaint, resolveStyleModuleParameter } from "./dslModuleStyleParameterResolution";
import { readDslPublicLayerVisibilityTarget, resolveDslPublicLayerVisibilityTarget } from "./dslLayerVisibility";
import { moduleScalarExportBindingIdentityFor } from "../scalars/moduleScalarRuntime";
import { preferredDslCaretHits } from "./dslCaretTarget";
import { recordDefaultKeyFor, recordComputedReceiverKeyFor, recordScalarBindingIdForPath, recordFieldContentsCollectionIdentityFor, recordValueCollectionIdentityFor } from "../scalars/recordScalarLowering";
import { readableRecordFields, resolveRecordMember } from "./recordSemanticAnalysis";
import { tokenizeScalarExpression } from "../scalars/expressionTokenizer";
import { collectScalarExpressionReferences } from "../scalars/expressionReferenceCollector";
import { parseScalarExpression } from "../scalars/expressionParser";
import { parseGeometryArrayExpression } from "./geometryArrayExpression";
import { extractOperandLookupIndex } from "./extractSemantic";
import { exactPhysicalSpan } from "./dslDiagnosticSpan";
import type { CompiledDslDocument } from "./dslDocument";
import type { DslSpan } from "./dslTypes";
import {
  createModuleSemanticRangeIndex,
  canonicalModuleSemanticTarget,
  moduleSemanticTargetKey,
  modulePublicSlotForTypedReference,
  publicSlotTarget,
  moduleSourceTargetForDeferredGeometry,
  moduleShorthandParameterTargetAt,
  moduleCallParameterTarget,
  moduleCollectionSourceTarget,
  moduleCollectionMemberSourceTarget,
  moduleExportShorthandSlotAt,
  type ModuleSemanticTarget
} from "./moduleSemanticEditor";
import {
  parseDslAuthoredGeometryOperandReference,
  parseDslAuthoredTransformationTarget,
  parseDslReferenceToken,
  parseDslSourceReference,
  parseDslSourceReferenceAt,
  readDslReferencePathSegments
} from "./dslReferenceTokens";
import { parseGeometryArrayDeferredModuleExportId } from "./geometryArraySemanticAnalysis";
import {
  resolveAuthoredSourceGeometryDeclaration,
  resolveSourceLexicalPath,
  resolveSourceLexicalPathSegments,
  resolveSourceOutputLayerPath,
  resolveSourcePublicStyleColorConst,
  resolveSourceStylePaletteReceiver,
  resolveSourceLexicalDeclaration,
  sourceCarryClauseForDeclaration,
  type SourceLexicalDeclaration
} from "./sourceLexicalNamespaceIndex";
import type {
  RecordFieldIdentity,
  RecordConstructorFieldSemantic,
  RecordDefinitionSemantic,
  RecordValueExpressionSemantic
} from "./recordSemanticAnalysis";
import { directOptionalRecordTextExpression, isInlineGeometryOperand } from "./moduleSemanticTypes";
import type {
  ModuleRecordReferenceSemantic,
  ModuleRecordFieldValueExpressionSemantic,
  ModuleRecordFieldSourceTarget,
  ModuleRecordValueExpressionSemantic,
  ModuleRecordSourceTarget,
  ModuleOptionalMemberReference,
  ModuleScalarExpressionSemantic,
  ModuleSourceTarget,
  ResolvedModuleRecordExport
} from "./moduleSemanticTypes";
import type { DslArraySemanticValue, GeometryArraySemanticValue } from "./geometryArraySemantics";
import type { GeometryArrayValueSemantic, GenericArraySourceTarget, GeometryArraySourceTarget } from "./geometryArraySemanticAnalysis";
import type { BindingAnalysis } from "../scalars/bindingAnalysis";
import type { BindingId } from "../scalars/bindingCatalog";
import type { ScalarExpressionAst } from "../scalars/expressionAst";
import { dslRequiredValueTypeOf, isDslArrayValueType, isDslGeometryValueType, scalarExpressionTypeOfDslValueType, type DslValueType } from "./dslValueTypes";
import { geometryPropertiesIn, referencesIn } from "../scalars/typedDependencyGraph";
import { parsePropertyBindingOccurrenceKey } from "../scalars/propertyBindingCompiler";
import type { CompiledNumericBinding } from "../scalars/numericBindingCompiler";
import type { TypedScalarExpression } from "../scalars/typedExpressionAst";
import type { ElementId } from "../types/geometry";
import { createModifierAuthoringIndex } from "./dslModifierAuthoringIndex";
import { isModifierColorProperty, modifierConstExpectedType, modifierConstReference, modifierPublicColorReference, parseModifierConstLiteral } from "./dslModifierAuthoring";
import { numericValueSpan } from "./dslCompiledGeometryProperty";
import { resolveParameterValueSpan } from "./dslParameterSpans";
import { getParameterDefinitions } from "../parameters/parameterDefinitions";
import { bindingIdForStableStatementId } from "../scalars/bindingCatalog";
import { scanDslNesting } from "./dslArgScanner";

export type DslSemanticIdentity =
  | { kind: "typed"; bindingId: BindingId }
  | { kind: "recordType"; statementId: string }
  | { kind: "recordValue"; statementId: string }
  | { kind: "recordField"; field: RecordFieldIdentity }
  | { kind: "module"; target: ModuleSemanticTarget }
  | { kind: "element"; elementId: ElementId }
  | { kind: "modifier"; name: string; statementId: string }
  | { kind: "transformationStage"; recipeId: string }
  | { kind: "source"; statementId: string; documentId?: DocumentId };

export type DslSemanticOccurrence = {
  from: number;
  to: number;
  kind: "declaration" | "reference";
  identity: DslSemanticIdentity;
};

export type DslSemanticRange = { from: number; to: number };

export type DslSemanticOccurrenceIndex = {
  occurrences: readonly DslSemanticOccurrence[];
  declarationsByIdentity: ReadonlyMap<string, readonly DslSemanticRange[]>;
  /** Current-document authored match slots, separate from runtime binder IDs. */
  localMatchBindersById?:ReadonlyMap<BindingId,{statementId:string;ordinal:number;name:string;declaration:DslSemanticRange}>;
};

export const authoredMatchBinderIdentity = (statementId:string,ordinal:number):BindingId =>
  encodeIdentityTuple(["authored-match-binder",statementId,String(ordinal)]);

const physicalRange = (
  compiled: CompiledDslDocument,
  statementIndex: number,
  span: { start: number; end: number }
): DslSemanticRange | null => {
  const statement = compiled.statements[statementIndex];
  if (!statement) return null;
  const physical = exactPhysicalSpan(compiled.spans, statement, span);
  return physical?.segments.length === 1 ? physical.segments[0] ?? null : null;
};

export const dslSemanticIdentityKey = (identity: DslSemanticIdentity): string => {
  if (identity.kind === "typed") return `typed:${identity.bindingId}`;
  if (identity.kind === "recordType") return `recordType:${identity.statementId}`;
  if (identity.kind === "recordValue") return `recordValue:${identity.statementId}`;
  if (identity.kind === "recordField") return `recordField:${identity.field.recordStatementId}:${identity.field.fieldIndex}`;
  if (identity.kind === "element") return `element:${identity.elementId}`;
  if (identity.kind === "modifier") return `modifier:${identity.statementId}`;
  if (identity.kind === "transformationStage") return `transformationStage:${identity.recipeId}`;
  if (identity.kind === "source") return identity.documentId
    ? encodeIdentityTuple(["source", identity.documentId, identity.statementId]) : `source:${identity.statementId}`;
  return `module:${moduleSemanticTargetKey(identity.target)}`;
};

type SourceCarryIndex = {
  byStatementId: ReadonlyMap<string,SourceLexicalDeclaration>;
  byBindingId: ReadonlyMap<string,SourceLexicalDeclaration>;
  byCollectionId: ReadonlyMap<string,SourceLexicalDeclaration>;
};
const sourceCarryIndexes=new WeakMap<readonly SourceLexicalDeclaration[],SourceCarryIndex>();
const sourceCarryIndex=(compiled:CompiledDslDocument):SourceCarryIndex=>{
  const declarations=compiled.sourceLexicalNamespace?.carryDeclarations;
  const cached=declarations&&sourceCarryIndexes.get(declarations);
  if(cached)return cached;
  const byStatementId=new Map<string,SourceLexicalDeclaration>();
  const byBindingId=new Map<string,SourceLexicalDeclaration>();
  const byCollectionId=new Map<string,SourceLexicalDeclaration>();
  for(const declaration of declarations??[])if(declaration.kind==="carry"){
    const bindingId=bindingIdForStableStatementId(declaration.statementId);
    byStatementId.set(declaration.statementId,declaration);
    byBindingId.set(bindingId,declaration);
    byCollectionId.set(immutableCarryCollectionValueId(bindingId),declaration);
  }
  const result={byStatementId,byBindingId,byCollectionId};
  if(declarations)sourceCarryIndexes.set(declarations,result);
  return result;
};

const statementIndexForId = (compiled: CompiledDslDocument, statementId: string) =>
  compiled.statementMap?.statementIndexByStatementId?.get(statementId);

const elementIdForStatementIndex = (compiled: CompiledDslDocument, statementIndex: number): ElementId | null => {
  const elementId = compiled.statementMap?.elementIdByStatementIndex.get(statementIndex);
  return elementId && compiled.document?.elements.some((element) => element.id === elementId) ? elementId : null;
};

/** Map a compiler-owned Module target to the identity used by source editors. */
export const semanticIdentityForModuleTarget = (
  compiled: CompiledDslDocument,
  target: ModuleSemanticTarget
): DslSemanticIdentity | null => {
  target = canonicalModuleSemanticTarget(compiled, target);
  if (target.kind === "documentBinding") return { kind: "typed", bindingId: target.bindingId };
  if (target.kind === "moduleSource" && target.documentId === undefined) {
    const carry=sourceCarryIndex(compiled).byStatementId.get(target.statementId);
    if(carry)return declarationIdentity(compiled,carry);
    const statementIndex = statementIndexForId(compiled, target.statementId);
    const namespace=compiled.sourceLexicalNamespace;
    const name=statementIndex===undefined?undefined:compiled.statements[statementIndex]?.name;
    const scope=statementIndex===undefined?undefined:namespace?.scopeIndex.scopeOfStatement.get(statementIndex);
    const declarations=(scope&&name?namespace?.declarationsByScopeAndName.get(scope)?.get(name):undefined)?.filter(declaration=>
      declaration.statementId===target.statementId&&declaration.statementIndex===statementIndex)??[];
    // Definition, reference, and rename must normalize a source statement to
    // the same canonical declaration identity. In particular a Record value
    // is not a generic Module member merely because it is authored inside a
    // Module. This also reuses the existing element/source/typed decisions.
    if(declarations.length===1){
      const identity=declarationIdentity(compiled,declarations[0]!);
      if(identity)return identity;
    }
    if (statementIndex !== undefined && (compiled.statements[statementIndex]?.kind === "layerDeclaration" || (compiled.statements[statementIndex]?.kind === "namespace" || compiled.statements[statementIndex]?.kind === "geometrySet"))) {
      return { kind: "source", statementId: target.statementId };
    }
    const elementId = statementIndex === undefined ? null : elementIdForStatementIndex(compiled, statementIndex);
    if (elementId) return { kind: "element", elementId };
  }
  return { kind: "module", target };
};

const typedPublicSlotIdentity = (
  compiled: CompiledDslDocument,
  reference: Parameters<typeof modulePublicSlotForTypedReference>[1],
  family: Parameters<typeof modulePublicSlotForTypedReference>[2]
): DslSemanticIdentity | null => {
  const target = modulePublicSlotForTypedReference(compiled, reference, family);
  return target && { kind: "module", target };
};

const elementIdentity = (compiled: CompiledDslDocument, elementId: string | null): DslSemanticIdentity | null =>
  elementId && compiled.document?.elements.some((element) => element.id === elementId)
    ? { kind: "element", elementId }
    : null;

const declarationIdentity = (
  compiled: CompiledDslDocument,
  declaration: SourceLexicalDeclaration
): DslSemanticIdentity | null => {
  if (declaration.kind === "sewing") return declaration.statement.enclosing && declaration.statement.kind === "sewing" && declaration.statement.operation === "panel"
    ? { kind: "module", target: { kind: "moduleSource", statementId: declaration.statementId } }
    : { kind: "source", statementId: declaration.statementId };
  if (declaration.kind === "carry") return { kind: "typed", bindingId: bindingIdForStableStatementId(declaration.statementId) };
  const elementId = elementIdForStatementIndex(compiled, declaration.statementIndex);
  if (elementId) return { kind: "element", elementId };
  if (declaration.kind === "recordDefinition") return { kind: "recordType", statementId: declaration.statementId };
  if (declaration.kind === "recordValue") return { kind: "recordValue", statementId: declaration.statementId };
  if (declaration.kind === "typedDeclaration") {
    const bindingId = bindingIdForStableStatementId(declaration.statementId);
    const binding = compiled.bindingAnalysis?.catalog.bindingsById.get(bindingId);
    const valueType = dslRequiredValueTypeOf(binding?.declaredType);
    if (binding && (scalarExpressionTypeOfDslValueType(valueType) !== null ||
        (isDslArrayValueType(valueType) && !isDslGeometryValueType(valueType.elementType))))
      return { kind: "typed", bindingId };
  }
  if (
    declaration.kind === "group" ||
    declaration.kind === "geometry" ||
    declaration.kind === "conditionalGroup" ||
    declaration.kind === "forGroup" ||
    declaration.kind === "typedDeclaration"
  ) {
    const statementId = compiled.statementMap?.statementIdByStatementIndex?.get(declaration.statementIndex);
    return statementId ? { kind: "module", target: { kind: "moduleSource", statementId } } : null;
  }
  if (
    declaration.kind === "extract" ||
    declaration.kind === "namespace" ||
    declaration.kind === "geometrySet" ||
    declaration.kind === "layer" ||
    declaration.kind === "layout" ||
    declaration.kind === "print" ||
    declaration.kind === "svg"
  ) {
    const statementId = compiled.statementMap?.statementIdByStatementIndex?.get(declaration.statementIndex);
    return statementId ? { kind: "source", statementId } : null;
  }
  return null;
};

type AddOccurrence = (
  kind: DslSemanticOccurrence["kind"],
  from: number,
  to: number,
  identity: DslSemanticIdentity | null
) => void;

const addPhysicalOccurrence = (
  add: AddOccurrence,
  compiled: CompiledDslDocument,
  statementIndex: number,
  span: { start: number; end: number },
  identity: DslSemanticIdentity | null,
  kind: DslSemanticOccurrence["kind"]
) => {
  const physical = physicalRange(compiled, statementIndex, span);
  if (physical) add(kind, physical.from, physical.to, identity);
};

const addNumericGeometryPropertyOccurrences = (
  compiled: CompiledDslDocument,
  add: AddOccurrence,
  statementIndex: number,
  numeric: CompiledNumericBinding,
  addQualifiedPathOccurrences: (
    statementIndex: number,
    nameSpan: { start: number; end: number },
    finalTarget: DslSemanticIdentity | null
  ) => void
) => {
  if (!numeric.typedExpression) return;
  const valueSpan = numericValueSpan(compiled, statementIndex, numeric.parameterKey);
  if (!valueSpan) return;
  for (const reference of geometryPropertiesIn(numeric.typedExpression, { authoredOnly: true })) {
    const identity = elementIdentity(compiled, reference.elementId);
    if (!identity) continue;
    addQualifiedPathOccurrences(
      statementIndex,
      {
        start: valueSpan.start + reference.elementNameSpan.start,
        end: valueSpan.start + reference.elementNameSpan.end
      },
      identity
    );
  }
};

const addTypedGeometryPropertyOccurrences = (
  compiled: CompiledDslDocument,
  add: AddOccurrence,
  statementIndex: number,
  expression: TypedScalarExpression,
  addQualifiedPathOccurrences: (
    statementIndex: number,
    nameSpan: { start: number; end: number },
    finalTarget: DslSemanticIdentity | null
  ) => void
) => {
  for (const reference of geometryPropertiesIn(expression, { authoredOnly: true })) {
    const identity = elementIdentity(compiled, reference.elementId);
    if (identity) addQualifiedPathOccurrences(statementIndex, reference.elementNameSpan, identity);
  }
};

/** Record fields are source-semantic names, not hidden scalar bindings created
 * by record lowering. Keep those implementation bindings out of navigation
 * and rename candidates; the record occurrence pass below supplies the
 * nominal identities instead. */
const isSyntheticRecordBinding = (bindingId: string) =>
  bindingId.startsWith("record-field-binding:") || bindingId.startsWith("module-record-binding:");

const addTypedOccurrences = (
  compiled: CompiledDslDocument,
  bindingAnalysis: BindingAnalysis | undefined,
  add: AddOccurrence,
  addQualifiedPathOccurrences: (
    statementIndex: number,
    nameSpan: { start: number; end: number },
    finalTarget: DslSemanticIdentity | null
  ) => void,
  collectMatch:(index:number,site:AuthoredOptionalMatchBinding)=>void
) => {
  const analysis = bindingAnalysis;
  if (!analysis) return;
  const addTemplateModuleMember = (
    statementIndex: number,
    nameSpan: { start: number; end: number },
    bindingId: string
  ) => {
    const namespace = compiled.sourceLexicalNamespace;
    const moduleAnalysis = compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis;
    if (!moduleAnalysis?.stagedRootScalarReferenceRoles || !namespace) return;
    const physical = physicalRange(compiled, statementIndex, nameSpan);
    if (!physical) return;
    const spelling = compiled.spans.sourceMap.source.slice(physical.from, physical.to);
    const source = parseDslAuthoredGeometryOperandReference(spelling);
    const member = source?.postfix?.length === 1 ? source.postfix[0] : undefined;
    if (!source || member?.kind !== "member" || member.optional) return;
    const lookup = resolveSourceLexicalPath(namespace, statementIndex, source.path, { authoredRolePath: true });
    if (lookup.kind !== "resolved" || lookup.declaration.kind !== "moduleInstance") return;
    const instance = moduleAnalysis.instancesByStatementId.get(lookup.declaration.statementId);
    const definition = instance?.callee
      ? compiled.moduleRuntimeContext?.definitionFor(instance.callee.definitionIdentity)
        ?? moduleAnalysis.definitionsByStatementId.get(instance.callee.definitionStatementId)
      : undefined;
    const exported = definition?.exports.find(entry => entry.kind === "scalar" && entry.name === member.name);
    if (!instance || !definition || exported?.kind!=="scalar" || bindingId !== moduleScalarExportBindingIdentityFor(
      compiled.moduleRuntimeContext?.runtimePathForInstance([], instance) ?? [instance.statementId],definition,exported
    )?.bindingId) return;
    const path = readDslReferencePathSegments(spelling, source.pathRange.start, source.pathRange.end);
    if (path.kind !== "valid") return;
    const receiver = path.segments.at(-1);
    if (!receiver) return;
    const prefix = path.segments.at(-2);
    if (prefix) addQualifiedPathOccurrences(statementIndex, {
      start: nameSpan.start + source.pathRange.start, end: nameSpan.start + prefix.end
    }, null);
    add("reference", physical.from + receiver.start, physical.from + receiver.end, {
      kind: "module", target: { kind: "moduleInstance", statementId: instance.statementId }
    });
    add("reference", physical.from + member.nameRange.start, physical.from + member.nameRange.end,
      typedPublicSlotIdentity(compiled, { instanceStatementId: instance.statementId, exportName: exported.name,
        exportedStatementId: exported.exportedStatementId, exportedIdentity: exported.exportedIdentity }, "scalar") ??
      semanticIdentityForModuleTarget(compiled, {
        kind: "moduleSource", statementId: exported.exportedStatementId, documentId: definition.documentId
      }));
  };
  const addScalarReference = (statementIndex: number, nameSpan: { start: number; end: number }, bindingId: string) => {
    // Materialized Module bindings are runtime slots, not authored owners.
    // Module semantic occurrences below project their call-site/member tokens.
    if (isSyntheticRecordBinding(bindingId) || bindingId.startsWith("module-binding:")) return;
    const physical = physicalRange(compiled, statementIndex, nameSpan);
    if (!physical) return;
    const parsed = parseDslSourceReference(compiled.spans.sourceMap.source.slice(physical.from, physical.to));
    if (parsed.kind !== "valid" || parsed.reference.pathRange.end !== physical.to - physical.from) return;
    const path = parsed.reference.path;
    const identity: DslSemanticIdentity = { kind: "typed", bindingId };
    if (path.absolute || path.segments.length > 1) addQualifiedPathOccurrences(statementIndex, nameSpan, identity);
    else add("reference", physical.from, physical.to, identity);
  };
  const collectTypedMatch=(statementIndex:number,expression:TypedScalarExpression|undefined)=>{
    if(expression)for(const site of authoredOptionalMatchBindings(expression))collectMatch(statementIndex,site);
  };
  const recordDefaults = (compiled.sourceSemanticAnalysis ?? compiled.moduleSemanticAnalysis)?.recordDefaults;
  for (const definition of compiled.sourceLexicalNamespace?.recordSemanticAnalysis?.definitionsByStatementIndex.values() ?? []) {
    for(const field of definition.computedFields??[]){
      const index=compiled.statements.indexOf(field.source);
      const key=recordScalarBindingIdForPath(recordComputedReceiverKeyFor(definition.statementId),[field.identity]);
      if(index>=0)collectTypedMatch(index,compiled.recordDefinitionScalarTemplates?.get(key)?.initializer);
    }
    for (const field of definition.fields) {
      const key=recordDefaultKeyFor(definition.statementId,field.fieldIndex);
      collectTypedMatch(definition.statementIndex,compiled.recordDefinitionScalarTemplates?.get(key)?.initializer);
      const value = recordDefaults?.get(key)?.value;
      if (value?.kind !== "scalar") continue;
      for (const reference of value.expression.references) {
        if (reference.target?.kind === "documentBinding") {
          addScalarReference(definition.statementIndex, reference.nameSpan, reference.target.bindingId);
        }
      }
    }
  }
  for (const binding of analysis.catalog.bindings) {
    const isNonGeometryArray = isDslArrayValueType(binding.declaredType) && !isDslGeometryValueType(binding.declaredType.elementType);
    if (!binding.nameSpan ||
        binding.id.startsWith("binding:next:") ||
        (scalarExpressionTypeOfDslValueType(binding.declaredType) === null && !isNonGeometryArray&&binding.kind!=="iteration")) continue;
    addPhysicalOccurrence(add, compiled, binding.statementIndex, binding.nameSpan, { kind: "typed", bindingId: binding.id }, "declaration");
  }
  const namespace = compiled.sourceLexicalNamespace;
  if (namespace) {
    compiled.statements.forEach((statement, statementIndex) => {
      if (statement.kind !== "modifierProperty") return;
      const ownerIndex = statement.enclosing?.statementIndex;
      if (ownerIndex === undefined) return;
      const owner = compiled.statements[ownerIndex];
      if (owner?.kind !== "modifierDefinition") return;
      const name = modifierConstReference(statement.property.key, statement.property.value);
      if (!name) return;
      const moduleAnalysis = compiled.moduleSemanticAnalysis;
      const ids = compiled.statementMap?.statementIdByStatementIndex;
      if (isModifierColorProperty(statement.property.key) && moduleAnalysis && ids &&
          resolveStyleModuleParameter(namespace, ids, moduleAnalysis, ownerIndex, name).kind !== "other") return;
      const target = resolveSourceLexicalDeclaration(namespace, ownerIndex, name);
      if (target.kind !== "resolved" || target.declaration.kind !== "typedDeclaration") return;
      const bindingId = bindingIdForStableStatementId(target.declaration.statementId);
      const binding = analysis.catalog.bindingsById.get(bindingId);
      const expected = modifierConstExpectedType(statement.property.key);
      if (binding?.kind !== "typed" || binding.declaredType?.kind !== expected) return;
      addScalarReference(statementIndex, statement.property.valueSpan, bindingId);
    });
  }
  const addCollectionReferences = (statementIndex: number, expression: TypedScalarExpression): void => {
    if (expression.kind === "loopMember") {
      const source=expression.source;
      if(source.moduleDefinitionStatementIndex!==null)return; // Authored Module semantic sites own these occurrences.
      addLoopMemberOccurrences(compiled,add,statementIndex,source);
      if(expression.index)addCollectionReferences(statementIndex,expression.index);
    } else if (expression.kind === "collectionIndex") {
      const collectionId = expression.collectionValueId;
      const carry = collectionId ? sourceCarryIndex(compiled).byCollectionId.get(collectionId) : undefined;
      const binding = collectionId ? analysis.catalog.bindingsById.get(bindingIdForStableStatementId(collectionId)) : undefined;
      if (carry && collectionId) {
        addResolvedCollectionSource(compiled, add, statementIndex, expression.nameSpan, collectionId);
      } else if (binding && isDslArrayValueType(binding.declaredType)) {
        addPhysicalOccurrence(add, compiled, statementIndex, expression.nameSpan, { kind: "typed", bindingId: binding.id }, "reference");
      }
      if (expression.collectionSelection) addCollectionReferences(statementIndex, expression.collectionSelection.index);
      addCollectionReferences(statementIndex, expression.index);
    } else if (expression.kind === "unary") addCollectionReferences(statementIndex, expression.operand);
    else if (expression.kind === "binary") {
      addCollectionReferences(statementIndex, expression.left);
      addCollectionReferences(statementIndex, expression.right);
    } else if (expression.kind === "group") addCollectionReferences(statementIndex, expression.expression);
    else if (expression.kind === "valueIf") {
      addCollectionReferences(statementIndex, expression.condition);
      addCollectionReferences(statementIndex, expression.thenBranch);
      addCollectionReferences(statementIndex, expression.elseBranch);
    } else if (expression.kind === "valueMatch") {
      addCollectionReferences(statementIndex, expression.scrutinee);
      for (const arm of expression.arms) addCollectionReferences(statementIndex, arm.expression);
    } else if (expression.kind === "call") {
      for (const argument of expression.args) {
        if (argument.kind === "scalar") addCollectionReferences(statementIndex, argument.expression);
      }
    }
  };
  const addExpression = (statementIndex: number, expression: TypedScalarExpression, template = false, authoredMatch = true) => {
    if(authoredMatch)collectTypedMatch(statementIndex,expression);
    for (const reference of referencesIn(expression)) {
      if (!reference.bindingId) continue;
      if (template && reference.bindingId.startsWith("module-binding:")) {
        addTemplateModuleMember(statementIndex, reference.nameSpan, reference.bindingId);
      } else {
        addScalarReference(statementIndex, reference.nameSpan, reference.bindingId);
      }
    }
    addCollectionReferences(statementIndex, expression);
    addTypedGeometryPropertyOccurrences(compiled, add, statementIndex, expression, addQualifiedPathOccurrences);
  };
  for (const statement of compiled.scalarProgram?.statements ?? []) {
    const statementIndex = analysis.catalog.bindingsById.get(statement.bindingId)?.statementIndex;
    if (statementIndex !== undefined && compiled.statements[statementIndex]?.kind !== "moduleInstance") {
      addExpression(statementIndex, statement.declaration.initializer,false,!isSyntheticRecordBinding(statement.bindingId)&&!statement.bindingId.startsWith("module-binding:"));
    }
  }
  for (const value of compiled.sourceLexicalNamespace?.geometryArraySemanticAnalysis?.genericValues ?? []) {
    for(const mapped of collectionMappedValuesOf(value.value)){
      if(mapped.body)addExpression(value.statementIndex,mapped.body);
    }
  }
  for (const reference of analysis.initializerReferences) {
    if (reference.resolution.kind !== "resolved" || !reference.span) continue;
    if (isSyntheticRecordBinding(reference.resolution.binding.id)) continue;
    const statementIndex = analysis.catalog.bindingsById.get(reference.fromBindingId)?.statementIndex;
    if (statementIndex === undefined || compiled.statements[statementIndex]?.kind === "moduleInstance") continue;
    const span = { start: reference.span.start, end: reference.span.start + reference.name.length };
    if (span.end > reference.span.end) continue;
    const physical = physicalRange(compiled, statementIndex, span);
    if (!physical || compiled.spans.sourceMap.source.slice(physical.from, physical.to) !== reference.name) continue;
    addScalarReference(statementIndex, span, reference.resolution.binding.id);
  }
  for (const [occurrenceKey, source] of compiled.propertyBindings ?? []) {
    const statementIndex = Number(occurrenceKey.slice(0, occurrenceKey.indexOf(":")));
    if (!Number.isInteger(statementIndex)) continue;
    if (source.kind === "binding") {
      if (isSyntheticRecordBinding(source.bindingId)) continue;
      addScalarReference(statementIndex, source.nameSpan, source.bindingId);
    } else if (source.kind === "expression") {
      addExpression(statementIndex, source.expression);
    }
  }
  for (const [occurrenceKey, expression] of compiled.conditionalGroupConditions ?? []) {
    const statementIndex = Number(occurrenceKey.slice(0, occurrenceKey.indexOf(":")));
    if (Number.isInteger(statementIndex)) addExpression(statementIndex, expression);
  }
  for (const [occurrenceKey, template] of compiled.textTemplates ?? []) {
    const statementIndex = Number(occurrenceKey.slice(0, occurrenceKey.indexOf(":")));
    if (!Number.isInteger(statementIndex)) continue;
    for (const segment of template.segments) {
      if (segment.kind !== "hole" || segment.holeKind === "numeric") continue;
      addExpression(statementIndex, segment.expression, true);
    }
  }
  const addNumericReferences = (numeric: CompiledNumericBinding, statementIndex?: number) => {
    for(const site of numeric.sourceOptionalMatchBindings?.bindings??[])collectMatch(numeric.sourceOptionalMatchBindings!.statementIndex,site);
    if (statementIndex !== undefined) {
      addNumericGeometryPropertyOccurrences(compiled, add, statementIndex, numeric, addQualifiedPathOccurrences);
    }
    for (const reference of numeric.references) {
      const physical = reference.physicalNameSpan?.segments.length === 1
        ? reference.physicalNameSpan.segments[0]
        : null;
      if (physical && !isSyntheticRecordBinding(reference.bindingId)) add("reference", physical.from, physical.to, { kind: "typed", bindingId: reference.bindingId });
    }
  };
  for (const [occurrenceKey, numeric] of compiled.numericBindings ?? []) {
    addNumericReferences(numeric, parsePropertyBindingOccurrenceKey(occurrenceKey)?.statementIndex);
  }
  for (const { binding } of compiled.transformationNumericBindings ?? []) {
    addNumericReferences(binding, binding.references[0]?.site.statementIndex);
  }
  // Root collection-index numeric inputs are lowered through the Module
  // runtime too. Their typed spans still belong to the authored statement.
  for (const { elementId, binding } of compiled.materializedNumericBindings ?? []) {
    const statementIndex = compiled.statementMap?.byElementId.get(elementId)?.statementIndex;
    if (statementIndex !== undefined && binding.typedExpression) addExpression(statementIndex, binding.typedExpression,false,false);
  }
};

/** Carry names are ordinary lexical identities, including when the carried
 * value is geometry or a nominal record and therefore has no scalar catalog
 * declaration.  The semantic occurrence index owns the source-facing name
 * and target ranges; runtime lowering may still use family-specific values. */
const addImmutableCarryOccurrences = (compiled: CompiledDslDocument, add: AddOccurrence) => {
  const namespace = compiled.sourceLexicalNamespace;
  if (!namespace) return;
  const identityFor = (statementId: string): DslSemanticIdentity => ({
    kind: "typed",
    bindingId: bindingIdForStableStatementId(statementId)
  });
  const identityByName = new Map<string, DslSemanticIdentity>();
  for (const declaration of namespace.allDeclarations) {
    if (declaration.kind !== "carry" || !declaration.nameSpan) continue;
    const identity = identityFor(declaration.statementId);
    identityByName.set(`${declaration.statementIndex}:${declaration.name}`, identity);
    addPhysicalOccurrence(add, compiled, declaration.statementIndex, declaration.nameSpan, identity, "declaration");
  }
  if (identityByName.size === 0) return;
  const carryByBinding=sourceCarryIndex(compiled).byBindingId;
  for(const site of compiled.sourceCarryReferenceSites??[]){
    const owner=carryByBinding.get(site.bindingId);
    if(owner)addQualifiedPathOccurrences(compiled,add,site.statementIndex,site.span,{kind:"typed",bindingId:site.bindingId},undefined,undefined,owner.statementId);
  }

  for (const [statementIndex, statement] of compiled.statements.entries()) {
    if (statement.kind !== "next" || !statement.nameSpan) continue;
    let enclosing = statement.enclosing?.statementIndex;
    while (enclosing !== undefined) {
      const owner = compiled.statements[enclosing];
      if (owner?.kind === "element" && owner.type === "forGroup") {
        addPhysicalOccurrence(add, compiled, statementIndex, statement.nameSpan,
          identityByName.get(`${enclosing}:${statement.name}`) ?? null, "reference");
        break;
      }
      enclosing = owner?.enclosing?.statementIndex;
    }
  }
};

const addQualifiedPathOccurrences = (
  compiled: CompiledDslDocument,
  add: AddOccurrence,
  statementIndex: number,
  nameSpan: { start: number; end: number },
  finalTarget: DslSemanticIdentity | null,
  authoredRolePath?: true,
  outputLayer?: true,
  expectedStatementId?: string
) => {
  const physical = physicalRange(compiled, statementIndex, nameSpan);
  const namespace = compiled.sourceLexicalNamespace;
  if (!physical || !namespace) return;
  const source = compiled.spans.sourceMap.source;
  const pathText = source.slice(physical.from, physical.to);
  const path = parseDslReferenceToken(pathText);
  const lookupIndex = extractOperandLookupIndex(compiled.statements, statementIndex);
  const resolved = outputLayer
    ? resolveSourceOutputLayerPath(namespace, compiled.statements, lookupIndex, path)
    : resolveSourceLexicalPathSegments(namespace, lookupIndex, path, { authoredRolePath });
  if (resolved.segments.length !== path.segments.length ||
      (expectedStatementId !== undefined && (resolved.lookup.kind !== "resolved" ||
        resolved.lookup.declaration.statementId !== expectedStatementId))) return;
  // A caller prefix can end immediately before another :: in the full
  // source. Read the exact proved slice so that separator is not consumed.
  const ranges = readDslReferencePathSegments(pathText);
  if (ranges.kind !== "valid" || ranges.segments.length !== resolved.segments.length) return;
  resolved.segments.forEach((declaration, index) => {
    const identity = index === resolved.segments.length - 1 && finalTarget?.kind === "typed"
      ? finalTarget
      : declarationIdentity(compiled, declaration) ?? (index === resolved.segments.length - 1 ? finalTarget : null);
    const range = ranges.segments[index];
    if (range) add("reference", physical.from + range.start, physical.from + range.end, identity);
  });
};

/** Publish the exact parser-owned receiver and binder/field spans using the
 * same lexical declaration that the compiler selected. */
const addLoopMemberOccurrences=(compiled:CompiledDslDocument,add:AddOccurrence,statementIndex:number,target:import("./moduleSemanticTypes").LoopMemberSourceTarget)=>{
  const identity:DslSemanticIdentity=target.moduleDefinitionStatementIndex===null
    ?{kind:"typed",bindingId:target.binderId}
    :{kind:"module",target:{kind:"moduleIteration",statementId:target.binderOwnerStatementId}};
  addPhysicalOccurrence(add,compiled,statementIndex,target.access.binderSpan,identity,"reference");
  for(const field of target.fieldOccurrences)addPhysicalOccurrence(add,compiled,statementIndex,field.span,recordFieldIdentityOccurrence(field.field),"reference");
  const physical=physicalRange(compiled,statementIndex,target.access.receiver.nameSpan),namespace=compiled.sourceLexicalNamespace;
  if(!physical||!namespace)return;
  const spelling=compiled.spans.sourceMap.source.slice(physical.from,physical.to);
  const path=parseDslReferenceToken(spelling);
  const segments=readDslReferencePathSegments(spelling);
  const direct=resolveSourceLexicalPathSegments(namespace,statementIndex,path);
  const declarations=direct.lookup.kind==="resolved"&&direct.lookup.declaration.statementId===target.templateStatementId
    ?direct.segments:resolvedIndexedForGroupTemplatePath(namespace,compiled.statements,statementIndex,path,target.templateStatementId);
  if(!declarations||segments.kind!=="valid"||segments.segments.length!==declarations.length)return;
  for(const [index,segment] of segments.segments.entries())add("reference",physical.from+segment.start,physical.from+segment.end,
    declarationIdentity(compiled,declarations[index]!));
};

/** Synthetic input bindings are scalar values, but their physical receiver
 * is an ordinary authored geometry path. Prove that path against the graph,
 * sidecar and lexical namespace before publishing the shared occurrences. */
const addConstructionInputReceiverOccurrences = (compiled: CompiledDslDocument, add: AddOccurrence) => {
  const namespace = compiled.sourceLexicalNamespace;
  const source = compiled.spans.sourceMap.source;
  const snapshot={normalizedSource:source,sourceRevision:compiled.spans.sourceMap.sourceRevision};
  if(!namespace||!sourceAndCompiledMatch(snapshot,compiled))return;
  // Edges prove a dependency, not occurrence multiplicity. Several uses of
  // the same input in one declaration may have one deduplicated edge.
  const edges=new Set((compiled.typedDependencyGraph?.edges??[]).flatMap(edge=>
    edge.to.kind==="binding"&&isRootNumericConstructionInputBinding(edge.to.id)&&!edge.reason
      ?[JSON.stringify([edge.from.statementIndex,edge.to.statementIndex,edge.to.id])]:[]));
  for(const site of compiled.numericConstructionInputReferences?.values()??[]){
    const {receiverRange,referenceRange,argument,sourceStatementIndex,ownerStatementIndex}=site;
    const envelope=authoredLogicalStatementEnvelopeAtIndex(snapshot,compiled,sourceStatementIndex);
    if(!envelope||!envelope.segments.some(segment=>segment.from<=receiverRange.from&&referenceRange.to<=segment.to))continue;
    const receiver=readDslReferencePathSegments(source,receiverRange.from,receiverRange.to);
    if(receiver.kind!=="valid"||receiver.end!==receiverRange.to||source.slice(referenceRange.from,referenceRange.to)!==argument||
      source.slice(receiverRange.to,referenceRange.from)!==(compiled.stagedRootScalarReferenceRoles?"#input#":".input."))continue;
    const path={absolute:receiver.absolute,segments:receiver.segments.map(segment=>segment.name)};
    const lexical=resolveSourceLexicalPathSegments(namespace,sourceStatementIndex,path,{authoredRolePath:compiled.stagedRootScalarReferenceRoles});
    if(lexical.lookup.kind!=="resolved"||lexical.segments.length!==receiver.segments.length||lexical.lookup.declaration.statementIndex!==ownerStatementIndex)continue;
    const metadata=constructionInputMetadata(lexical.lookup.declaration.statement,argument);
    if(metadata.kind!=="number"||!metadata.authored||metadata.authored.source!==site.authoredSource)continue;
    const owner=lexical.lookup.declaration.statement;
    const attr=authoredConstructionInputArgument(owner,argument);
    const declaration=attr&&exactPhysicalSpan(compiled.spans,owner,attr.keySpan);
    if(declaration?.segments.length!==1||declaration.segments[0]!.from!==site.declarationRange.from||
      declaration.segments[0]!.to!==site.declarationRange.to)continue;
    const bindingId=numericConstructionInputBindingIdFor(lexical.lookup.declaration.statementId,metadata.parameterKey);
    if(!edges.has(JSON.stringify([sourceStatementIndex,ownerStatementIndex,bindingId])))continue;
    for(const [index,segment] of receiver.segments.entries())add("reference",segment.start,segment.end,declarationIdentity(compiled,lexical.segments[index]!));
  }
};

const recordTypeIdentityOccurrence = (identity: string): DslSemanticIdentity => ({ kind: "recordType", statementId: identity });
const recordValueIdentityOccurrence = (identity: string): DslSemanticIdentity => ({ kind: "recordValue", statementId: identity });
const recordFieldIdentityOccurrence = (identity: RecordFieldIdentity): DslSemanticIdentity => ({ kind: "recordField", field: identity });

/** A proved local Record can be preceded by lexical Group segments. Keep
 * those exact owner/name spans separate from the Record's own leaf. */
const addLocalRecordValueAtPhysical = (
  compiled: CompiledDslDocument, add: AddOccurrence, statementIndex: number,
  from: number, to: number, statementId: string
) => {
  const identity = recordValueIdentityOccurrence(statementId);
  const namespace = compiled.sourceLexicalNamespace;
  if (compiled.stagedRootScalarReferenceRoles && namespace) {
    const text = compiled.spans.sourceMap.source.slice(from, to);
    const ranges = readDslReferencePathSegments(text);
    if (ranges.kind === "valid" && ranges.end === text.length && ranges.segments.length > 1) {
      const resolved = resolveSourceLexicalPathSegments(namespace, extractOperandLookupIndex(compiled.statements, statementIndex),
        parseDslReferenceToken(text), { authoredRolePath: true });
      if (resolved.lookup.kind === "resolved" && resolved.lookup.declaration.kind === "recordValue" &&
          resolved.lookup.declaration.statementId === statementId && resolved.segments.length === ranges.segments.length) {
        for (const [index, segment] of ranges.segments.entries()) {
          const owner = index === ranges.segments.length - 1 ? identity : declarationIdentity(compiled, resolved.segments[index]!);
          add("reference", from + segment.start, from + segment.end, owner);
        }
        return;
      }
    }
  }
  add("reference", from, to, identity);
};

const addLocalRecordValueReference = (
  compiled: CompiledDslDocument, add: AddOccurrence, statementIndex: number,
  nameSpan: { start: number; end: number }, statementId: string
) => {
  const physical = physicalRange(compiled, statementIndex, nameSpan);
  if (physical) addLocalRecordValueAtPhysical(compiled, add, statementIndex, physical.from, physical.to, statementId);
};

const isModuleBodyStatement = (compiled: CompiledDslDocument, statementIndex: number) => {
  const statementId = compiled.statementMap?.statementIdByStatementIndex?.get(statementIndex);
  const analysis = compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis;
  return statementId ? Boolean(analysis?.definitions.some((definition) => definition.bodyStatementIds.includes(statementId))) : false;
};

const addRecordConstructorOccurrences = (
  compiled: CompiledDslDocument,
  add: AddOccurrence,
  statementIndex: number,
  constructor: { nameSpan: { start: number; end: number }; targetTypeIdentity: string | null; fields: readonly RecordConstructorFieldSemantic[] }
) => {
  if (constructor.targetTypeIdentity) addPhysicalOccurrence(add, compiled, statementIndex, constructor.nameSpan, recordTypeIdentityOccurrence(constructor.targetTypeIdentity), "reference");
  for (const field of constructor.fields) {
    if (field.defaultOrigin) continue;
    addPhysicalOccurrence(add, compiled, statementIndex, field.labelSpan, recordFieldIdentityOccurrence(field.field), "reference");
    if (field.labelSpan.end > field.valueSpan.start || !field.value.includes(".") ||
        !scalarExpressionTypeOfDslValueType(field.expectedType)) continue;
    const parsed = parseScalarExpression(field.value, { start: 0, end: field.value.length }, { allowLocalArgumentReference: true });
    if (!parsed.ast) continue;
    for (const ref of collectScalarExpressionReferences(parsed.ast, { includeCallLocalArguments: true })) {
      if (!ref.callLocalArgument || ref.nestedCallLocalArgument) continue;
      const earlier = constructor.fields.find(candidate => candidate.fieldName === ref.name &&
        !candidate.defaultOrigin && candidate.expectedType.kind === "number" &&
        candidate.labelSpan.end <= candidate.valueSpan.start && candidate.valueSpan.end <= field.labelSpan.start);
      if (!earlier) continue;
      addPhysicalOccurrence(add, compiled, statementIndex, {
        start: field.valueSpan.start + ref.span.start + 1,
        end: field.valueSpan.start + ref.span.end
      }, recordFieldIdentityOccurrence(earlier.field), "reference");
    }
  }
};

const addNestedModuleRecordFieldOccurrences = (
  compiled: CompiledDslDocument,
  add: AddOccurrence,
  statementIndex: number,
  field: {
    expression?: ModuleScalarExpressionSemantic | null;
    valueExpression?: ModuleRecordFieldValueExpressionSemantic | null;
  },
  addGeometry?: (reference: ModuleGeometryOccurrenceInput) => void
) => {
  for (const nested of field.expression?.geometryProperties ?? []) {
    if (nested.target?.kind === "recordField") {
      addModuleRecordTarget(compiled, add, statementIndex, nested.target.record, nested.elementNameSpan);
      addPhysicalOccurrence(add, compiled, statementIndex, nested.propertySpan, recordFieldIdentityOccurrence(nested.target.field), "reference");
    }
  }
  for (const argument of field.expression?.geometryBuiltinArguments ?? []) addGeometry?.(argument.reference);
  const value = field.valueExpression;
  if (value?.kind !== "record" || value.expression?.kind !== "constructor") return;
  for (const nested of value.expression.constructor.fields) {
    addNestedModuleRecordFieldOccurrences(compiled, add, statementIndex, nested, addGeometry);
  }
};

const addRootRecordReferenceOccurrence = (
  compiled: CompiledDslDocument,
  add: AddOccurrence,
  statementIndex: number,
  reference: { name: string; span: { start: number; end: number }; optionalMatchBinder?: true; deferredLoopMember?:true },
  expectedTypeIdentity: string | null
) => {
  // An arm alias has a separate typed declaration. Its backing Record is
  // not the lexical Source declaration of this use.
  if (reference.optionalMatchBinder||reference.deferredLoopMember) return;
  const namespace = compiled.sourceLexicalNamespace;
  if (!namespace || isModuleBodyStatement(compiled, statementIndex)) return;
  const lookup = resolveSourceLexicalDeclaration(namespace, statementIndex, reference.name);
  if (lookup.kind === "resolved" && lookup.declaration.kind === "recordValue") {
    addLocalRecordValueReference(compiled, add, statementIndex, reference.span, lookup.declaration.statementId);
    return;
  }
  const referenceRange = physicalRange(compiled, statementIndex, reference.span);
  if (!referenceRange) return;
  const source = compiled.spans.sourceMap.source;
  const parsed = parseDslSourceReference(source.slice(referenceRange.from, referenceRange.to));
  if (parsed.kind !== "valid" || parsed.reference.property !== null) return;
  const qualified = qualifiedModuleRecordExportAt(compiled, statementIndex, {
    from: referenceRange.from + parsed.reference.pathRange.start,
    to: referenceRange.from + parsed.reference.pathRange.end
  }, expectedTypeIdentity);
  if (!qualified) return;
  add("reference", qualified.instanceRange.from, qualified.instanceRange.to, {
    kind: "module",
    target: { kind: "moduleInstance", statementId: qualified.instanceStatementId }
  });
  add("reference", qualified.memberRange.from, qualified.memberRange.to,
    typedPublicSlotIdentity(compiled, { ...qualified, exportName: qualified.exported.name,
      exportedIdentity: qualified.exported.exportedIdentity }, "record") ??
    { kind: "module", target: { kind: "moduleSource", statementId: qualified.exportedStatementId } });
};

const addRootRecordCollectionIndexOccurrence = (
  compiled: CompiledDslDocument,
  add: AddOccurrence,
  statementIndex: number,
  expression: Extract<ScalarExpressionAst, { kind: "collectionIndex" }>
) => {
  const namespace = compiled.sourceLexicalNamespace;
  if (!namespace) return;
  const lookup = resolveSourceLexicalDeclaration(namespace, statementIndex, expression.name);
  if (lookup.kind !== "resolved") return;
  if (lookup.declaration.kind !== "typedDeclaration") return;
  const binding = compiled.bindingAnalysis?.catalog.bindings.find((candidate) =>
    candidate.kind === "typed" && candidate.statementIndex === lookup.declaration.statementIndex && !isSyntheticRecordBinding(candidate.id)
  );
  addPhysicalOccurrence(add, compiled, statementIndex, expression.nameSpan,
    binding
      ? { kind: "typed", bindingId: binding.id }
      : declarationIdentity(compiled, lookup.declaration),
    "reference");
};

const addRootRecordValueExpressionOccurrences = (
  compiled: CompiledDslDocument,
  add: AddOccurrence,
  statementIndex: number,
  expression: RecordValueExpressionSemantic,
  expectedTypeIdentity: string | null
) => {
  if (expression.kind === "constructor") {
    addRecordConstructorOccurrences(compiled, add, statementIndex, expression.constructor);
    return;
  }
  if (expression.kind === "reference") {
    addRootRecordReferenceOccurrence(compiled, add, statementIndex, expression.reference, expectedTypeIdentity);
    return;
  }
  if (expression.kind === "collectionIndex") {
    addRootRecordCollectionIndexOccurrence(compiled, add, statementIndex, expression.expression);
    return;
  }
  if (expression.kind === "if") {
    if (expression.thenBranch) addRootRecordValueExpressionOccurrences(compiled, add, statementIndex, expression.thenBranch, expectedTypeIdentity);
    if (expression.elseBranch) addRootRecordValueExpressionOccurrences(compiled, add, statementIndex, expression.elseBranch, expectedTypeIdentity);
    return;
  }
  if (expression.kind === "none") return;
  if (expression.kind === "coalesce") {
    if (expression.left) addRootRecordValueExpressionOccurrences(compiled, add, statementIndex, expression.left, expectedTypeIdentity);
    if (expression.right) addRootRecordValueExpressionOccurrences(compiled, add, statementIndex, expression.right, expectedTypeIdentity);
    return;
  }
  for (const arm of expression.arms) {
    if (arm.expression) addRootRecordValueExpressionOccurrences(compiled, add, statementIndex, arm.expression, expectedTypeIdentity);
  }
};

const addRecordOccurrences = (compiled: CompiledDslDocument, add: AddOccurrence) => {
  const namespace = compiled.sourceLexicalNamespace;
  const records = namespace?.recordSemanticAnalysis;
  if (!namespace || !records) return;
  const addNominalTypeReference = (statementIndex: number, reference: {
    sourceName: string; span: {start:number;end:number}; typeIdentity: string | null
  }) => {
    if (!reference.typeIdentity) return;
    const physical = physicalRange(compiled, statementIndex, reference.span);
    if (!physical) return;
    const text = compiled.spans.sourceMap.source;
    const nameEnd = physical.from + reference.sourceName.length;
    if (nameEnd > physical.to || text.slice(physical.from, nameEnd) !== reference.sourceName) return;
    const parsed = parseDslSourceReferenceAt(text, physical.from, nameEnd, {rolePostfix:true});
    if (parsed.kind !== "valid" || parsed.reference.pathText !== reference.sourceName ||
        parsed.end !== nameEnd || parsed.reference.pathRange.end !== nameEnd) return;
    // A nominal type name is the lexical path, not the surrounding optional
    // or collection type syntax. The semantic record identity is authoritative.
    const suffix = text.slice(parsed.end, physical.to);
    if (suffix && !/^(?:\[\])?\??$/.test(suffix)) return;
    const ranges = readDslReferencePathSegments(text, physical.from, parsed.end);
    if (ranges.kind !== "valid") return;
    // Preserve the complete qualified path for the shared graph projection:
    // it proves the import alias and foreign Record identity separately.
    // Only the non-name suffix (array/optional marker) is removed here.
    add("reference", physical.from, parsed.end, recordTypeIdentityOccurrence(reference.typeIdentity));
  };
  const addNominalValueType = (statementIndex:number, span:{start:number;end:number}|null|undefined, type:DslValueType|null|undefined) => {
    const required = dslRequiredValueTypeOf(type);
    const member = isDslArrayValueType(required) ? dslRequiredValueTypeOf(required.elementType) : required;
    if (span && member?.kind === "record" && member.identity)
      addNominalTypeReference(statementIndex,{span,sourceName:member.name,typeIdentity:member.identity});
  };
  const collectionTypes = namespace.geometryArraySemanticAnalysis;
  for (const value of collectionTypes?.genericValues ?? []) {
    const statement = compiled.statements[value.statementIndex];
    if (statement?.kind === "typedDeclaration")
      addNominalValueType(value.statementIndex,statement.payloadSpans.type,value.declaredValueType);
  }
  for (const value of collectionTypes?.genericModuleParameters ?? []) {
    const statement = compiled.statements[value.definitionStatementIndex];
    if (statement?.kind === "moduleDefinition")
      addNominalValueType(value.definitionStatementIndex,statement.parameters[value.parameterIndex]?.typeSpan,value.valueType);
  }
  for (const definition of records.definitionsByStatementIndex.values()) {
    const statement = compiled.statements[definition.statementIndex];
    if (!statement) continue;
    if (statement.nameSpan) addPhysicalOccurrence(add, compiled, definition.statementIndex, statement.nameSpan, recordTypeIdentityOccurrence(definition.statementId), "declaration");
    for (const field of definition.fields) {
      addPhysicalOccurrence(add, compiled, definition.statementIndex, field.nameSpan, recordFieldIdentityOccurrence(field.identity), "declaration");
      addNominalValueType(definition.statementIndex,field.typeSpan,field.type);
    }
    for (const field of definition.computedFields ?? []) {
      const source = field.source;
      const declaration = source.namePhysicalSpan?.segments[0];
      if (declaration) add("declaration", declaration.from, declaration.to, recordFieldIdentityOccurrence(field.identity));
      const initializer = source.payloadSpans.initializer;
      if (!initializer) continue;
      const text = " ".repeat(initializer.start) + source.initializer;
      const parsed = parseScalarExpression(text, initializer);
      if (parsed.ast) for (const reference of collectScalarExpressionReferences(parsed.ast)) {
        const resolution = resolveSourceLexicalDeclaration(namespace, definition.statementIndex, reference.name);
        if (resolution.kind !== "resolved" || resolution.declaration.kind !== "typedDeclaration") continue;
        const bindingId = bindingIdForStableStatementId(resolution.declaration.statementId);
        if (!compiled.bindingAnalysis?.catalog.bindingsById.has(bindingId)) continue;
        const span = exactPhysicalSpan(compiled.spans, source, reference.span);
        const occurrence = span?.segments.length === 1 ? span.segments[0] : undefined;
        if (occurrence) add("reference", occurrence.from, occurrence.to, { kind: "typed", bindingId });
      }
      const { tokens } = tokenizeScalarExpression(text, initializer);
      for (const token of tokens) {
        if (token.kind !== "geometryProperty" || token.elementName !== "self") continue;
        const member = resolveRecordMember(definition, id => records.definitionsByStatementId.get(id), token.property);
        if (!member) continue;
        const names = token.property.split(".");
        let start = token.propertySpan.start;
        for (const [i, id] of member.fieldPath.entries()) {
          const name = names[i];
          if (!name) break;
          const end = start + name.length;
          const occurrence = exactPhysicalSpan(compiled.spans, source, { start, end })?.segments[0];
          if (occurrence) add("reference", occurrence.from, occurrence.to, recordFieldIdentityOccurrence(id));
          start = end + 1;
        }
      }
    }
  }

  for (const value of records.valuesByStatementId.values()) {
    const statement = compiled.statements[value.statementIndex];
    if (!statement) continue;
    if (statement.nameSpan && !value.inlineCollectionMember) addPhysicalOccurrence(add, compiled, value.statementIndex, statement.nameSpan, recordValueIdentityOccurrence(value.statementId), "declaration");
    if (value.typeReference.typeIdentity && !value.inlineCollectionMember) {
      addNominalTypeReference(value.statementIndex, value.typeReference);
    }
    if (value.constructor) addRecordConstructorOccurrences(compiled, add, value.statementIndex, value.constructor);
    if (value.valueExpression) addRootRecordValueExpressionOccurrences(compiled, add, value.statementIndex, value.valueExpression, value.typeIdentity);
    if (value.reference && !isModuleBodyStatement(compiled, value.statementIndex)) {
      addRootRecordReferenceOccurrence(compiled, add, value.statementIndex, value.reference, value.typeIdentity);
    }
  }

  for (const parameter of records.moduleParameters) {
    if (parameter.typeReference.typeIdentity) {
      const statementIndex = statementIndexForId(compiled, parameter.definitionStatementId);
      if (statementIndex !== undefined) {
        addNominalTypeReference(statementIndex, parameter.typeReference);
      }
    }
  }
};

const moduleParameterIdentity = (target: { definitionStatementId: string; parameterIndex: number }): DslSemanticIdentity => ({
  kind: "module",
  target: {
    kind: "moduleParameter",
    slot: {
      definitionStatementId: target.definitionStatementId,
      parameterIndex: target.parameterIndex
    }
  }
});

/** Existing scalar/module editor identity for a statement-for binder, not
 * the transient typed ID of a value-producing for or match local. */
const sourceIterationBinderIdentity=(compiled:CompiledDslDocument,target:{binderId:string;statementId:string;statementIndex:number}):DslSemanticIdentity=>{
  const slot=compiled.sourceLexicalNamespace?.scopeIndex.forGroupIterationSlots.get(`for:${target.statementId}`);
  return slot?.statementIndex===target.statementIndex&&target.binderId===`binding:iteration:${slot.statementId}`&&
    moduleOwnerIndexOf(compiled.statements,target.statementIndex)!==null
    ?{kind:"module",target:{kind:"moduleIteration",statementId:slot.statementId}}
    :{kind:"typed",bindingId:target.binderId};
};

const addModuleRecordTarget = (
  compiled: CompiledDslDocument,
  add: AddOccurrence,
  statementIndex: number,
  target: ModuleRecordSourceTarget,
  nameSpan?: { start: number; end: number }
) => {
  if (target.sourceLocalMatchBinderId) return;
  if(target.kind==="loopMemberRecord"){
    addLoopMemberOccurrences(compiled,add,statementIndex,target.source);
    return;
  }
  if (target.kind === "recordValue") {
    if (nameSpan) addLocalRecordValueReference(compiled, add, statementIndex, nameSpan, target.statementId);
    return;
  }
  if (target.kind === "recordValueForBinder") {
    if (nameSpan) addPhysicalOccurrence(add, compiled, statementIndex, nameSpan, sourceIterationBinderIdentity(compiled,target), "reference");
    return;
  }
  if (target.kind === "recordParameter") {
    if (nameSpan) addPhysicalOccurrence(add, compiled, statementIndex, nameSpan, moduleParameterIdentity(target), "reference");
    return;
  }
  if (target.kind === "recordCollectionIndex") {
    const collection = target.collectionTarget;
    if (collection.kind === "deferredModuleCollectionExport") {
      addPhysicalOccurrence(add, compiled, statementIndex, collection.instanceSpan, {
        kind: "module",
        target: { kind: "moduleInstance", statementId: collection.instanceStatementId }
      }, "reference");
      addPhysicalOccurrence(add, compiled, statementIndex, collection.memberSpan,
        typedPublicSlotIdentity(compiled, collection, "collection") ??
        { kind: "module", target: { kind: "moduleSource", statementId: collection.exportedStatementId } }, "reference");
    } else if (collection.kind === "collectionParameter") {
      addPhysicalOccurrence(add, compiled, statementIndex, target.nameSpan, semanticIdentityForModuleTarget(compiled, {
        kind: "moduleParameter",
        slot: { definitionStatementId: collection.definitionStatementId, parameterIndex: collection.parameterIndex }
      }), "reference");
    } else if (collection.kind === "collectionValue") {
      const declarationIndex = statementIndexForId(compiled, collection.statementId);
      const binding = declarationIndex === undefined
        ? undefined
        : compiled.bindingAnalysis?.catalog.bindings.find((candidate) =>
            candidate.kind === "typed" && candidate.statementIndex === declarationIndex && !isSyntheticRecordBinding(candidate.id)
          );
      const identity=binding?{kind:"typed" as const,bindingId:binding.id}:
        semanticIdentityForModuleTarget(compiled,{kind:"moduleSource",statementId:collection.statementId});
      addQualifiedPathOccurrences(compiled,add,statementIndex,target.nameSpan,identity,undefined,undefined,collection.statementId);
    }
    return;
  }
  addPhysicalOccurrence(add, compiled, statementIndex, target.instanceSpan, {
    kind: "module",
    target: { kind: "moduleInstance", statementId: target.instanceStatementId }
  }, "reference");
  const localRecord = (compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis)?.stagedRootScalarReferenceRoles &&
    (!target.exportedIdentity || target.exportedIdentity.documentId === compiled.moduleRuntimeContext?.rootDocumentId) &&
    compiled.sourceLexicalNamespace?.recordSemanticAnalysis?.valuesByStatementId.has(target.exportedStatementId);
  addPhysicalOccurrence(add, compiled, statementIndex, target.memberSpan, typedPublicSlotIdentity(compiled, target, "record") ??
    (localRecord ? recordValueIdentityOccurrence(target.exportedStatementId)
      : { kind: "module", target: { kind: "moduleSource", statementId: target.exportedStatementId } }), "reference");
};

type QualifiedModuleRecordExportOccurrence = {
  instanceRange: DslSemanticRange;
  memberRange: DslSemanticRange;
  instanceStatementId: string;
  exportedStatementId: string;
  exported: ResolvedModuleRecordExport;
};

/** Reuse Module semantic export ownership when a root record alias keeps a
 * qualified whole-record source reference outside the Module body path. */
const qualifiedModuleRecordExportAt = (
  compiled: CompiledDslDocument,
  statementIndex: number,
  pathRange: DslSemanticRange,
  expectedTypeIdentity: string | null
): QualifiedModuleRecordExportOccurrence | null => {
  const namespace = compiled.sourceLexicalNamespace;
  const analysis = compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis;
  if (!namespace || !analysis) return null;
  const source = compiled.spans.sourceMap.source;
  const ranges = readDslReferencePathSegments(source, pathRange.from, pathRange.to);
  if (ranges.kind !== "valid" || ranges.segments.length !== 2) return null;
  const instanceSegment = ranges.segments[0];
  const memberSegment = ranges.segments[1];
  if (!instanceSegment || !memberSegment) return null;
  const instanceLookup = resolveSourceLexicalDeclaration(namespace, statementIndex, instanceSegment.name);
  if (instanceLookup.kind !== "resolved" || instanceLookup.declaration.kind !== "moduleInstance") return null;
  const instance = analysis.instancesByStatementId.get(instanceLookup.declaration.statementId);
  const callee = instance?.callee;
  const definition = callee && (callee.definitionDocumentId !== undefined && callee.definitionDocumentId !== analysis.documentId
    ? compiled.moduleRuntimeContext?.definitionFor(callee.definitionIdentity)
    : analysis.definitionsByStatementId.get(callee.definitionStatementId));
  const exported = definition?.exports.find((entry) => entry.kind === "record" && entry.name === memberSegment.name);
  if (!instance || !exported || exported.kind !== "record" ||
      (callee?.definitionDocumentId !== undefined && callee.definitionDocumentId !== analysis.documentId && !exported.sourceSlot) ||
      (expectedTypeIdentity !== null && exported.typeIdentity !== expectedTypeIdentity)) return null;
  return {
    instanceRange: { from: instanceSegment.start, to: instanceSegment.end },
    memberRange: { from: memberSegment.start, to: memberSegment.end },
    instanceStatementId: instance.statementId,
    exportedStatementId: exported.exportedStatementId,
    exported
  };
};

  const addModuleRecordReferenceOccurrences = (
  compiled: CompiledDslDocument,
  add: AddOccurrence,
  statementIndex: number,
  reference: ModuleRecordReferenceSemantic,
  addGeometry?: (reference: ModuleGeometryOccurrenceInput) => void
) => {
  if (reference.target) {
    addModuleRecordTarget(compiled, add, statementIndex, reference.target, reference.fieldProjection?.receiverSpan ?? reference.span);
    for (const field of reference.fieldProjection?.fields ?? []) {
      addPhysicalOccurrence(add, compiled, statementIndex, field.span, recordFieldIdentityOccurrence(field.identity), "reference");
    }
  }
  if (reference.constructor) addRecordConstructorOccurrences(compiled, add, statementIndex, reference.constructor);
  for (const field of reference.constructor?.fields ?? []) {
    addNestedModuleRecordFieldOccurrences(compiled, add, statementIndex, field, addGeometry);
  }
};

/** The scalar compiler intentionally lowers record fields to hidden typed
 * bindings. Project only their authored source spans back to nominal record
 * identities; the hidden binding names themselves never become editor
 * occurrences. */
const addSyntheticRecordFieldOccurrences = (compiled: CompiledDslDocument, add: AddOccurrence) => {
  const namespace = compiled.sourceLexicalNamespace;
  const records = namespace?.recordSemanticAnalysis;
  const catalog = compiled.bindingAnalysis?.catalog;
  if (!namespace || !records || !catalog) return;
  const source = compiled.spans.sourceMap.source;
  const addRecordFieldPathOccurrences = (
    definition: RecordDefinitionSemantic | null | undefined,
    start: number,
    fieldName: string
  ) => {
    let current = definition;
    let cursor = start;
    const parts = fieldName.split(".");
    for (const [index, part] of parts.entries()) {
      const field = current ? readableRecordFields(current).find(candidate => candidate.name === part) : undefined;
      if (!field) return;
      add("reference", cursor, cursor + part.length, recordFieldIdentityOccurrence(field.identity));
      if (index === parts.length - 1) return;
      current = records.definitionsByStatementId.get(field.type.kind === "record" ? field.type.identity ?? "" : "") ?? null;
      cursor += part.length + 1;
    }
  };
  for (const statement of compiled.scalarProgram?.statements ?? []) {
    const statementIndex = catalog.bindingsById.get(statement.bindingId)?.statementIndex;
    if (statementIndex === undefined) continue;
    const moduleBody = isModuleBodyStatement(compiled, statementIndex);
    for (const reference of referencesIn(statement.declaration.initializer)) {
      if (!reference.bindingId || !isSyntheticRecordBinding(reference.bindingId)) continue;
      if (moduleBody) continue;
      const physical = physicalRange(compiled, statementIndex, reference.nameSpan);
      if (!physical) continue;
      const dot = source.indexOf(".", physical.from);
      if (dot < physical.from || dot >= physical.to) continue;
      const baseRange = { start: physical.from, end: dot };
      const fieldRange = { start: dot + 1, end: physical.to };
      const baseName = source.slice(baseRange.start, baseRange.end);
      const fieldName = source.slice(fieldRange.start, fieldRange.end);
      const lookup = resolveSourceLexicalDeclaration(namespace, statementIndex, baseName);
      if (lookup.kind === "resolved" && lookup.declaration.kind === "recordValue") {
        const value = records.valuesByStatementId.get(lookup.declaration.statementId);
        const definition = value?.typeIdentity ? records.definitionsByStatementId.get(value.typeIdentity) : null;
        if (!value || !definition) continue;
        addLocalRecordValueAtPhysical(compiled, add, statementIndex, baseRange.start, baseRange.end, value.statementId);
        addRecordFieldPathOccurrences(definition, fieldRange.start, fieldName);
        continue;
      }

      // A qualified Module record export is not part of the source lexical
      // namespace path, so resolve its instance/export through the existing
      // Module semantic owner while keeping the field nominal identity.
      const qualified = qualifiedModuleRecordExportAt(compiled, statementIndex, {
        from: baseRange.start,
        to: baseRange.end
      }, null);
      if (!qualified) continue;
      add("reference", qualified.instanceRange.from, qualified.instanceRange.to, {
        kind: "module",
        target: { kind: "moduleInstance", statementId: qualified.instanceStatementId }
      });
      add("reference", qualified.memberRange.from, qualified.memberRange.to,
        typedPublicSlotIdentity(compiled, { ...qualified, exportName: qualified.exported.name,
          exportedIdentity: qualified.exported.exportedIdentity }, "record") ??
        { kind: "module", target: { kind: "moduleSource", statementId: qualified.exportedStatementId } });
      addRecordFieldPathOccurrences(qualified.exported.definition, fieldRange.start, fieldName);
    }
  }
};

const geometryArrayValueIdentity = (
  compiled: CompiledDslDocument,
  statementId: string
): DslSemanticIdentity | null => semanticIdentityForModuleTarget(compiled, { kind: "moduleSource", statementId });

const geometryArrayParameterIdentity = (
  definitionStatementId: string,
  parameterIndex: number
): DslSemanticIdentity => ({
  kind: "module",
  target: {
    kind: "moduleParameter",
    slot: { definitionStatementId, parameterIndex }
  }
});

type DeferredGeometryOccurrenceTarget = Extract<ModuleSourceTarget, {
  kind: "deferredModuleExport" | "deferredModuleExportProperty";
}>;

const addDeferredGeometryOccurrences = (
  compiled: CompiledDslDocument,
  add: AddOccurrence,
  statementIndex: number,
  target: DeferredGeometryOccurrenceTarget,
  nameSpan: { start: number; end: number }
) => {
  // Resolve only the caller-side prefix lexically. The member carries its
  // defining Module identity, never a declaration from the caller's scope.
  const receiverStart = compiled.sourceLexicalNamespace?.namespaceTransition
    ? Math.min(nameSpan.start, target.referenceSpan.start) : nameSpan.start;
  if (receiverStart < target.instanceSpan.start) {
    addQualifiedPathOccurrences(compiled, add, statementIndex,
      { start: receiverStart, end: target.instanceSpan.end }, null, undefined, undefined, target.instanceStatementId);
  }
  addPhysicalOccurrence(add, compiled, statementIndex, target.instanceSpan, {
    kind: "module", target: { kind: "moduleInstance", statementId: target.instanceStatementId }
  }, "reference");
  const member = moduleSourceTargetForDeferredGeometry(compiled, target);
  if (member) addPhysicalOccurrence(add, compiled, statementIndex, target.memberSpan,
    semanticIdentityForModuleTarget(compiled, member), "reference");
};

const parsedGeometryArrayReferenceAt = (compiled: CompiledDslDocument, statementIndex: number, span: { start: number; end: number }) => {
  const statement = compiled.statements[statementIndex];
  const logical = statement
    ? compiled.spans.logicalStatementByRangeFrom.get(statement.documentRange.from)
    : undefined;
  if (!logical) return null;
  const parsed = parseDslSourceReference(logical.logicalText.slice(span.start, span.end));
  if (parsed.kind !== "valid") return null;
  return {
    reference: parsed.reference,
    pathSpan: {
      start: span.start + parsed.reference.pathRange.start,
      end: span.start + parsed.reference.pathRange.end
    }
  };
};

const addDeferredGeometryArrayExportReference = (
  compiled: CompiledDslDocument,
  add: AddOccurrence,
  statementIndex: number,
  span: { start: number; end: number },
  instanceStatementId: string,
  exportName: string,
  family: "geometry" | "collection"
) => {
  const parsed = parsedGeometryArrayReferenceAt(compiled, statementIndex, span);
  if (!parsed) return;
  const physical = physicalRange(compiled, statementIndex, parsed.pathSpan);
  if (!physical) return;
  const source = compiled.spans.sourceMap.source;
  const ranges = readDslReferencePathSegments(source, physical.from, physical.to);
  if (ranges.kind !== "valid") return;
  const semantic = compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis;
  const authored = semantic?.stagedRootScalarReferenceRoles;
  const statement = compiled.statements[statementIndex];
  const logical = statement ? compiled.spans.logicalStatementByRangeFrom.get(statement.documentRange.from) : undefined;
  const token = authored && logical
    ? parseDslAuthoredGeometryOperandReference(logical.logicalText.slice(span.start, span.end)) : null;
  const member = token?.postfix?.[0];
  const markedMember = member?.kind === "member" && member.name === exportName ? member : null;
  if (authored ? !markedMember : ranges.segments.length !== 2) return;
  const instanceRange = authored ? ranges.segments.at(-1) : ranges.segments[0];
  const memberPhysical = markedMember ? physicalRange(compiled, statementIndex,
    { start: span.start + markedMember.nameRange.start, end: span.start + markedMember.nameRange.end }) : null;
  const exportRange = authored ? memberPhysical && { start: memberPhysical.from, end: memberPhysical.to } : ranges.segments[1];
  const instanceIdentity: DslSemanticIdentity = {
    kind: "module", target: { kind: "moduleInstance", statementId: instanceStatementId }
  };
  if (authored && ranges.segments.length > 1) {
    addQualifiedPathOccurrences(compiled, add, statementIndex, parsed.pathSpan, instanceIdentity);
  } else if (instanceRange) {
    add("reference", instanceRange.start, instanceRange.end, instanceIdentity);
  }
  if (family === "geometry") {
    const target = moduleSourceTargetForDeferredGeometry(compiled, { instanceStatementId, exportName });
    if (target && exportRange) add("reference", exportRange.start, exportRange.end, { kind: "module", target });
    return;
  }
  const instance = semantic?.instancesByStatementId.get(instanceStatementId);
  const callee = instance?.callee;
  const foreign = callee?.definitionDocumentId !== undefined &&
    callee.definitionDocumentId !== compiled.moduleSemanticAnalysis?.documentId;
  const definition = callee && (foreign ? compiled.moduleRuntimeContext?.definitionFor(callee.definitionIdentity)
    : semantic?.definitionsByStatementId.get(callee.definitionStatementId));
  const collection = definition?.exports.find(entry => entry.kind === "collection" && entry.name === exportName);
  if (collection?.sourceSlot) {
    const slot = typedPublicSlotIdentity(compiled, {
      instanceStatementId, exportName, exportedStatementId: collection.exportedStatementId,
      exportedIdentity: collection.exportedIdentity
    }, "collection");
    if (slot && exportRange) add("reference", exportRange.start, exportRange.end, slot);
    return;
  }

};

const addResolvedCollectionSource = (compiled:CompiledDslDocument,add:AddOccurrence,statementIndex:number,span:DslSpan,targetValueId:string) => {
  const recordField=recordFieldContentsCollectionIdentityFor(targetValueId);
  const record=recordField&&recordValueCollectionIdentityFor(recordField.recordCollectionValueId);
  if(recordField&&record&&!record.path.length){
    const mapped=(compiled.sourceLexicalNamespace?.geometryArraySemanticAnalysis?.genericValues??[])
      .flatMap(value=>collectionMappedValuesOf(value.value)).find(value=>value.binderId===record.statementId);
    const authored=compiled.sourceLexicalNamespace?.recordSemanticAnalysis?.valuesByStatementId.get(record.statementId);
    const physical=physicalRange(compiled,statementIndex,span);
    if((mapped||authored)&&physical){
      const source=compiled.spans.sourceMap.source;
      const parsed=parseDslSourceReferenceAt(source,physical.from,physical.to,{rolePostfix:true});
      if(parsed.kind==="valid"&&parsed.end===physical.to){
        const fields=parsed.reference.postfix?.filter(selector=>selector.kind==="member"&&!selector.optional)??[];
        if(fields.length===recordField.fieldPath.length&&(!mapped||parsed.reference.pathText===mapped.binder)){
          const path=parsed.reference.pathRange;
          if(mapped)add("reference",path.start,path.end,{kind:"typed",bindingId:mapped.binderId});
          else addLocalRecordValueReference(compiled,add,statementIndex,{start:span.start+path.start-physical.from,end:span.start+path.end-physical.from},record.statementId);
          for(const [index,field] of fields.entries())if(field.kind==="member")add("reference",field.nameRange.start,field.nameRange.end,recordFieldIdentityOccurrence(recordField.fieldPath[index]!));
          return;
        }
      }
    }
  }
  const carry=sourceCarryIndex(compiled).byCollectionId.get(targetValueId);
  if(carry){
    const parsed=parsedGeometryArrayReferenceAt(compiled,statementIndex,span);
    if(parsed)addQualifiedPathOccurrences(compiled,add,statementIndex,parsed.pathSpan,declarationIdentity(compiled,carry),undefined,undefined,carry.statementId);
    return;
  }
  const target=moduleCollectionSourceTarget(compiled,targetValueId);
  if (!target) {
    const deferred=parseGeometryArrayDeferredModuleExportId(targetValueId);
    if(deferred) addDeferredGeometryArrayExportReference(compiled,add,statementIndex,span,deferred.instanceStatementId,deferred.exportName,"collection");
    return;
  }
  const parsed=parsedGeometryArrayReferenceAt(compiled,statementIndex,span);
  if(!parsed)return;
  const identity=semanticIdentityForModuleTarget(compiled,target);
  if(target.kind==="moduleSource") addQualifiedPathOccurrences(compiled,add,statementIndex,parsed.pathSpan,identity,undefined,undefined,target.statementId);
  else addPhysicalOccurrence(add,compiled,statementIndex,parsed.pathSpan,identity,"reference");
};

const addGeometryArrayOccurrences = (compiled: CompiledDslDocument, add: AddOccurrence) => {
  const analysis = compiled.sourceLexicalNamespace?.geometryArraySemanticAnalysis;
  if (!analysis) return;
  // Generic map declarations and their sources belong to source semantics,
  // even in an exported library without local runtime bindings.
  for(const value of analysis.genericValues)for(const mapped of collectionMappedValuesOf(value.value)){
    addPhysicalOccurrence(add,compiled,value.statementIndex,mapped.binderSpan,{kind:"typed",bindingId:mapped.binderId},"declaration");
    addResolvedCollectionSource(compiled,add,value.statementIndex,mapped.sourceSpan,mapped.sourceValueId);
  }

  const addReference = (
    statementIndex: number,
    span: { start: number; end: number },
    identity: DslSemanticIdentity | null,
    direct = false
  ) => {
    const parsed = parsedGeometryArrayReferenceAt(compiled, statementIndex, span);
    if (!parsed || !identity) return;
    if (direct) {
      addPhysicalOccurrence(add, compiled, statementIndex, parsed.pathSpan, identity, "reference");
      return;
    }
    addQualifiedPathOccurrences(compiled, add, statementIndex, parsed.pathSpan, identity);
  };

  const addCollectionReference = (statementIndex:number,span:DslSpan,targetValueId:string) =>
    addResolvedCollectionSource(compiled,add,statementIndex,span,targetValueId);
  const moduleAnalysis = compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis;
  for (const value of [
    ...moduleAnalysis?.geometryValues ?? [],
    ...moduleAnalysis?.definitions.flatMap(definition => definition.localGeometryValues) ?? []
  ]) {
    const expression = value.valueExpression ?? (value.construction
      ? { kind: "construction" as const, span: value.construction.span, construction: value.construction }
      : null);
    if (expression) addModuleGeometryValueExpressionOccurrences(expression, () => undefined, undefined,
      collection => addCollectionReference(value.statementIndex, collection.span, collection.targetValueId));
  }

  const visitNestedGeometryArrayValue = (
    statementIndex: number,
    value: NonNullable<GeometryArrayValueSemantic["value"]>
  ): void => {
    if (value.kind === "if") {
      visitNestedGeometryArrayValue(statementIndex, value.thenValue);
      visitNestedGeometryArrayValue(statementIndex, value.elseValue);
      return;
    }
    if (value.kind === "match") {
      for (const arm of value.arms) visitNestedGeometryArrayValue(statementIndex, arm.value);
      return;
    }
    if (value.kind === "coalesce") {
      visitNestedGeometryArrayValue(statementIndex, value.left);
      visitNestedGeometryArrayValue(statementIndex, value.right);
      return;
    }
    if (value.kind === "none") return;
    if (value.kind === "literal") {
      for (const member of value.members) {
        if (member.target.kind === "coordinate") continue;
        if (member.target.kind === "moduleParameter") {
          addReference(
            statementIndex,
            member.sourceSpan,
            geometryArrayParameterIdentity(member.target.definitionStatementId, member.target.parameterIndex),
            true
          );
          continue;
        }
        if (member.target.kind === "deferredModuleExport") {
          addDeferredGeometryArrayExportReference(compiled, add, statementIndex, member.sourceSpan, member.target.instanceStatementId, member.target.exportName, "geometry");
          continue;
        }
        const elementId = elementIdForStatementIndex(compiled, member.target.statementIndex);
        const identity = elementIdentity(compiled, elementId) ?? geometryArrayValueIdentity(compiled, member.target.statementId);
        addReference(statementIndex, member.sourceSpan, identity);
      }
      return;
    }
    if (value.kind === "map") {
      addCollectionReference(statementIndex,value.sourceSpan,value.sourceValueId);
      const binderIdentity: DslSemanticIdentity = { kind: "typed", bindingId: value.binderId };
      addPhysicalOccurrence(add, compiled, statementIndex, value.binderSpan, binderIdentity, "declaration");
      if (value.body) {
        addModuleGeometryValueExpressionOccurrences(value.body, (reference) => {
          const target = reference.target as ModuleSourceTarget | null;
          const nameSpan = reference.nameSpan ?? reference.elementNameSpan;
          if (target?.kind === "deferredModuleExport" || target?.kind === "deferredModuleExportProperty") {
            addDeferredGeometryOccurrences(compiled, add, statementIndex, target, nameSpan ?? target.referenceSpan);
            return;
          }
          if (!nameSpan || !target || !reference.span) return;
          if (target.kind === "geometryValueForBinder") {
            const physical = physicalRange(compiled, statementIndex, nameSpan);
            if (!physical) return;
            add("reference", physical.from, physical.to, binderIdentity);
          } else if (target.kind === "sourceGeometry" || target.kind === "geometryValue") {
            addReference(statementIndex, reference.span, geometryArrayValueIdentity(compiled, target.statementId));
          } else if (target.kind === "sourceGeometryProperty" || target.kind === "geometryValueProperty") {
            addQualifiedPathOccurrences(compiled, add, statementIndex, nameSpan, geometryArrayValueIdentity(compiled, target.statementId));
          }
        });
      }
      return;
    }
    addCollectionReference(statementIndex, value.sourceSpan, value.targetValueId);
  };

  for (const value of analysis.genericValues) {
    const statement = compiled.statements[value.statementIndex];
    if (statement?.kind === "typedDeclaration" && statement.nameSpan) {
      addPhysicalOccurrence(add,compiled,value.statementIndex,statement.nameSpan,
        geometryArrayValueIdentity(compiled,value.statementId),"declaration");
    }
  }
  for (const value of analysis.values) {
    // Carry phases are expression owners, never declaration names. Their
    // actual authored operands are visited through sourceCarryCollectionValues.
    if (value.carrySource) continue;
    const statement = compiled.statements[value.statementIndex];
    if (!statement?.nameSpan) continue;
    const valueIdentity = geometryArrayValueIdentity(compiled, value.statementId);
    addPhysicalOccurrence(add, compiled, value.statementIndex, statement.nameSpan, valueIdentity, "declaration");
    if (!value.value) continue;

    if (value.value.kind === "literal") {
      for (const member of value.value.members) {
        if (member.target.kind === "coordinate") continue;
        if (member.target.kind === "moduleParameter") {
          addReference(
            value.statementIndex,
            member.sourceSpan,
            geometryArrayParameterIdentity(member.target.definitionStatementId, member.target.parameterIndex),
            true
          );
          continue;
        }
        if (member.target.kind === "deferredModuleExport") {
          addDeferredGeometryArrayExportReference(compiled, add, value.statementIndex, member.sourceSpan, member.target.instanceStatementId, member.target.exportName, "geometry");
          continue;
        }
        const elementId = elementIdForStatementIndex(compiled, member.target.statementIndex);
        const identity = elementIdentity(compiled, elementId) ?? geometryArrayValueIdentity(compiled, member.target.statementId);
        addReference(value.statementIndex, member.sourceSpan, identity);
      }
      continue;
    }

    if (value.value.kind === "map") {
      addCollectionReference(value.statementIndex,value.value.sourceSpan,value.value.sourceValueId);
      const binderIdentity: DslSemanticIdentity = { kind: "typed", bindingId: value.value.binderId };
      addPhysicalOccurrence(add, compiled, value.statementIndex, value.value.binderSpan, binderIdentity, "declaration");
      if (value.value.body) {
        addModuleGeometryValueExpressionOccurrences(value.value.body, (reference) => {
          const target = reference.target as ModuleSourceTarget | null;
          if (target?.kind === "geometryValueForBinder") {
            const nameSpan = reference.nameSpan ?? reference.elementNameSpan;
            if (!nameSpan) return;
            const physical = physicalRange(compiled, value.statementIndex, nameSpan);
            if (!physical) return;
            add("reference", physical.from, physical.to, binderIdentity);
            return;
          }
          const nameSpan = reference.nameSpan ?? reference.elementNameSpan;
          if (target?.kind === "deferredModuleExport" || target?.kind === "deferredModuleExportProperty") {
            addDeferredGeometryOccurrences(compiled, add, value.statementIndex, target, nameSpan ?? target.referenceSpan);
            return;
          }
          if (!nameSpan || !target || !reference.span) return;
          if (target.kind === "sourceGeometry" || target.kind === "geometryValue") {
            addReference(value.statementIndex, reference.span, geometryArrayValueIdentity(compiled, target.statementId));
            return;
          }
          if (target.kind === "sourceGeometryProperty" || target.kind === "geometryValueProperty") {
            addQualifiedPathOccurrences(compiled, add, value.statementIndex, nameSpan, geometryArrayValueIdentity(compiled, target.statementId));
          }
        });
      }
      continue;
    }
    if (value.value.kind === "if" || value.value.kind === "match") {
      visitNestedGeometryArrayValue(value.statementIndex, value.value);
      continue;
    }
    if (value.value.kind === "coalesce") {
      visitNestedGeometryArrayValue(value.statementIndex, value.value.left);
      visitNestedGeometryArrayValue(value.statementIndex, value.value.right);
      continue;
    }
    if (value.value.kind === "none") continue;
    addCollectionReference(value.statementIndex,value.value.sourceSpan,value.value.targetValueId);
  }
};

const addGeometryArrayConsumerOccurrences = (compiled: CompiledDslDocument, add: AddOccurrence) => {
  const namespace = compiled.sourceLexicalNamespace;
  const analysis = namespace?.geometryArraySemanticAnalysis;
  const document = compiled.document;
  if (!namespace || !analysis || !document) return;

  const addCollectionSource = (statementIndex: number, raw: string, valueSpan: {start:number;end:number}) => {
    const parsed = parseDslSourceReference(raw);
    if (parsed.kind !== "valid" || parsed.reference.property) return;
    const path = parseDslReferenceToken(parsed.reference.pathText);
    const resolved = resolveSourceLexicalPathSegments(namespace, statementIndex, path);
    const span = { start: valueSpan.start + parsed.reference.pathRange.start, end: valueSpan.start + parsed.reference.pathRange.end };
    if (resolved.segments.length === path.segments.length) {
      const declaration = resolved.segments[resolved.segments.length - 1];
      if (declaration?.kind === "carry") {
        const clause = sourceCarryClauseForDeclaration(declaration,
          compiled.statementMap?.statementIdByStatementIndex?.get(declaration.statementIndex));
        if (resolved.lookup.kind === "resolved" && clause && isDslArrayValueType(clause.valueType)) {
          // The collection's canonical identity is the individual carried value,
          // never the physical statement or a generated instance.
          addResolvedCollectionSource(compiled, add, statementIndex, span,
            immutableCarryCollectionValueId(bindingIdForStableStatementId(declaration.statementId)));
        }
        return;
      }
      if (declaration?.kind !== "typedDeclaration") return;
      if (!analysis.valuesByStatementIndex.has(declaration.statementIndex) &&
          !analysis.genericValuesByStatementId.has(declaration.statementId)) return;
      addQualifiedPathOccurrences(compiled, add, statementIndex, span, null);
      return;
    }
    if (!path.absolute && path.segments.length === 1 && compiled.statementMap?.statementIdByStatementIndex) {
      const parameter = moduleParameterByName(compiled.statements, compiled.statementMap.statementIdByStatementIndex, statementIndex, path.segments[0]!);
      const type = parameter && (analysis.genericModuleParametersBySlot.get(
        `${parameter.definitionStatementId}:${parameter.parameterIndex}`)?.valueType ?? parameter.parameter.valueType);
      if (parameter && type && isDslArrayValueType(type)) addPhysicalOccurrence(add, compiled, statementIndex, span,
        semanticIdentityForModuleTarget(compiled, {kind:"moduleParameter",slot:{
          definitionStatementId:parameter.definitionStatementId,parameterIndex:parameter.parameterIndex
        }}), "reference");
    }
  };
  for (const [statementIndex, statement] of compiled.statements.entries()) {
    if (statement.kind !== "element") continue;
    const logical = compiled.spans.logicalStatementByRangeFrom.get(statement.documentRange.from);
    if (!logical) continue;
    if (statement.type === "forGroup" && statement.forSource && statement.forSourceSpan) {
      addCollectionSource(statementIndex, statement.forSource, statement.forSourceSpan);
    }
    const elementId = elementIdForStatementIndex(compiled, statementIndex);
    const element = elementId ? document.elements.find((candidate) => candidate.id === elementId) : undefined;
    if (!element || element.type !== "joinedPath") continue;
    for (const definition of getParameterDefinitions(element)) {
      if (definition.kind !== "lineReferenceList") continue;
      const valueSpan = resolveParameterValueSpan(logical.logicalText, element, definition.key);
      if (valueSpan) addCollectionSource(statementIndex, logical.logicalText.slice(valueSpan.start, valueSpan.end), valueSpan);
    }
  }
};

const addModuleSemanticPathOccurrences = (compiled: CompiledDslDocument, add: AddOccurrence,collectMatch:(index:number,site:AuthoredOptionalMatchBinding)=>void,collectCapturedMatchReference:(index:number,binderId:string,name:string,span:DslSpan)=>void) => {
  const analysis = compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis;
  if (!analysis) return;
  const addProvenFinalPathToken = (statementIndex: number, span: { start: number; end: number }, target: ModuleSemanticTarget) => {
    const range = physicalRange(compiled, statementIndex, span);
    const path = range && readDslReferencePathSegments(compiled.spans.sourceMap.source, range.from, range.to);
    const token = path && path.kind === "valid" ? path.segments.at(-1) : undefined;
    const identity = semanticIdentityForModuleTarget(compiled, target);
    if (compiled.sourceLexicalNamespace?.namespaceTransition && path && path.kind === "valid" && path.segments.length > 1) {
      addQualifiedPathOccurrences(compiled, add, statementIndex, span, identity);
    }
    if (token && identity) add("reference", token.start, token.end, identity);
  };
  for (const definition of analysis.definitions) {
    const statement = compiled.statements[definition.statementIndex];
    if (statement?.kind !== "moduleDefinition") continue;
    for (const parameter of definition.parameters) {
      const source = statement.parameters[parameter.parameterIndex]?.instanceViewReference;
      const nominal = parameter.instanceViewType;
      if (!source || !nominal) continue;
      addProvenFinalPathToken(definition.statementIndex, source.nameSpan, {
        kind: "moduleDefinition", statementId: nominal.definitionStatementId,
        ...(nominal.definitionIdentity?.documentId && nominal.definitionIdentity.documentId !== analysis.documentId
          ? { documentId: nominal.definitionIdentity.documentId } : {})
      });
    }
  }
  const addGeometry = (statementIndex: number, reference: { span?: { start: number; end: number }; nameSpan?: { start: number; end: number }; elementNameSpan?: { start: number; end: number }; propertySpan?: { start: number; end: number }; target: unknown }) => {
    const nameSpan = reference.nameSpan ?? reference.elementNameSpan;
    if (!nameSpan || !reference.target) return;
    const target = reference.target as ModuleSourceTarget;
    if(target.kind==="loopMemberGeometry"){
      addLoopMemberOccurrences(compiled,add,statementIndex,target.source);
      if(target.index)addRecordMapScalarExpression(statementIndex,target.index);
      return;
    }
    // The typed match-arm traversal publishes this receiver. Projecting the
    // runtime collection slot as a document declaration creates ambiguity.
    if ((target.kind === "collectionValueLength" || target.kind === "geometryCollectionIndexProperty") &&
        target.sourceLocalMatchBinder) return;
    if (target.kind === "instanceViewMemberProperty") {
      addGeometry(statementIndex, { nameSpan, target: target.member });
      return;
    }
    if (target.kind === "instanceViewMember") {
      addPhysicalOccurrence(add, compiled, statementIndex, target.receiverSpan,
        { kind: "module", target: { kind: "moduleParameter", slot: {
          definitionStatementId: target.definitionStatementId, parameterIndex: target.parameterIndex
        } } }, "reference");
      addPhysicalOccurrence(add, compiled, statementIndex, target.memberSpan,
        { kind: "module", target: publicSlotTarget(target.sourceSlot, target.producerDefinitionStatementId,
          target.producerDocumentId === analysis.documentId ? undefined : target.producerDocumentId) }, "reference");
      return;
    }
    if (target.kind === "deferredModuleExport" || target.kind === "deferredModuleExportProperty") {
      addDeferredGeometryOccurrences(compiled, add, statementIndex, target, nameSpan);
      return;
    }
    if (target.kind === "geometryCarry") {
      addQualifiedPathOccurrences(compiled, add, statementIndex, nameSpan, { kind: "typed", bindingId: target.bindingId });
      return;
    }
    if(target.kind==="recordFieldValue"&&reference.span){
      // A geometry-valued Record field owns the same nominal member and
      // selector occurrences as a scalar read. #start is not a Record field.
      addRecordFieldReference(statementIndex,{nameSpan:reference.span,target:{
        kind:"recordField",record:target.record,field:target.field,fieldName:target.fieldName,
        valueType:target.valueType,type:null,...(target.fieldPath?{fieldPath:target.fieldPath}:{}),
        ...(target.collectionIndex!==undefined?{collectionIndex:target.collectionIndex}:{})
      }});
      if(target.record.kind==="recordCollectionIndex")addRecordMapScalarExpression(statementIndex,target.record.index);
      return;
    }
    if (target.kind === "recordField") {
      const recordTarget = reference.target as Extract<ModuleScalarExpressionSemantic["geometryProperties"][number]["target"], { kind: "recordField" }>;
      const property = reference as ModuleScalarExpressionSemantic["geometryProperties"][number];
      if (property.propertySpan) {
        addRecordFieldReference(statementIndex, {
          nameSpan: { start: nameSpan.start, end: property.propertySpan.end },
          target: recordTarget
        });
      } else {
        addModuleRecordTarget(compiled, add, statementIndex, recordTarget.record, nameSpan);
      }
      return;
    }
    if (target.kind === "parameter" || target.kind === "parameterProperty") {
      const parameterTarget = target as { definitionStatementId: string; parameterIndex: number };
      const identity = semanticIdentityForModuleTarget(compiled, {
        kind: "moduleParameter",
        slot: {
          definitionStatementId: parameterTarget.definitionStatementId,
          parameterIndex: parameterTarget.parameterIndex
        }
      });
      if (identity) addPhysicalOccurrence(add, compiled, statementIndex, nameSpan, identity, "reference");
      return;
    }
    if (target.kind === "geometryCollectionIndexProperty" || target.kind === "collectionIndex") {
      const deferred = parseGeometryArrayDeferredModuleExportId(target.collectionValueId);
      if (deferred) {
        addDeferredGeometryArrayExportReference(compiled, add, statementIndex, target.nameSpan,
          deferred.instanceStatementId, deferred.exportName, "collection");
        return;
      }
      // Ordinary local collection references still use the existing lexical
      // path occurrence below. A non-deferred target is not a public slot.
    }
    if (target.kind === "collectionValueLength") {
      const identity = semanticIdentityForModuleTarget(compiled, { kind: "moduleSource", statementId: target.statementId });
      addPhysicalOccurrence(add, compiled, statementIndex, nameSpan, identity, "reference");
      return;
    }
    if (target.kind === "collectionParameterLength") {
      const identity = semanticIdentityForModuleTarget(compiled, {
        kind: "moduleParameter",
        slot: { definitionStatementId: target.definitionStatementId, parameterIndex: target.parameterIndex }
      });
      addPhysicalOccurrence(add, compiled, statementIndex, nameSpan, identity, "reference");
      return;
    }
    if (target.kind === "deferredModuleCollectionExportLength") {
      const slot = typedPublicSlotIdentity(compiled, target, "collection");
      if (slot) {
        addPhysicalOccurrence(add, compiled, statementIndex, target.instanceSpan, {
          kind: "module", target: { kind: "moduleInstance", statementId: target.instanceStatementId }
        }, "reference");
        addPhysicalOccurrence(add, compiled, statementIndex, target.memberSpan, slot, "reference");
        return;
      }
      const physical = physicalRange(compiled, statementIndex, nameSpan);
      const source = compiled.spans.sourceMap.source;
      const ranges = physical ? readDslReferencePathSegments(source, physical.from, physical.to) : null;
      if (physical && ranges?.kind === "valid" && ranges.segments.length === 2) {
        const instanceRange = ranges.segments[0];
        const memberRange = ranges.segments[1];
        if (instanceRange) add("reference", instanceRange.start, instanceRange.end, {
          kind: "module",
          target: { kind: "moduleInstance", statementId: target.instanceStatementId }
        });
        if (memberRange) add("reference", memberRange.start, memberRange.end, {
          kind: "module",
          target: { kind: "moduleSource", statementId: target.exportedStatementId }
        });
      }
      return;
    }
    if (target.kind === "geometryValueForBinder") {
      if (target.matchSource) return; // canonical optional-match receipt publishes this local reference
      const physical = physicalRange(compiled, statementIndex, nameSpan);
      if (!physical) return;
      add("reference", physical.from, physical.to, sourceIterationBinderIdentity(compiled,target));
      return;
    }
    if (target.kind === "sourceGeometry" && reference.span) {
      const source = physicalRange(compiled, statementIndex, reference.span);
      const terminal = physicalRange(compiled, statementIndex, nameSpan);
      if (source && terminal && terminal.from - source.from === "module::".length &&
          compiled.spans.sourceMap.source.slice(source.from, terminal.from) === "module::") {
        addPhysicalOccurrence(add, compiled, statementIndex, nameSpan,
          semanticIdentityForModuleTarget(compiled, { kind: "moduleSource", statementId: target.statementId }), "reference");
        return;
      }
    }
    let finalTarget: DslSemanticIdentity | null = null;
    if (
      target.kind === "geometryValue" ||
      target.kind === "sourceGeometry" ||
      target.kind === "sourceGeometryProperty" ||
      target.kind === "forGroupOccurrence" ||
      target.kind === "forGroupOccurrenceProperty" ||
      target.kind === "constructionInput"
    ) {
      finalTarget = target.kind === "constructionInput"
        ? semanticIdentityForModuleTarget(compiled, { kind: "moduleSource", statementId: target.ownerStatementId })
        : target.statementId
          ? semanticIdentityForModuleTarget(compiled, { kind: "moduleSource", statementId: target.statementId })
          : null;
    }
    if (analysis.stagedRootScalarReferenceRoles && finalTarget && target.kind === "sourceGeometryProperty") {
      const statement = compiled.statements[statementIndex];
      const logical = statement && compiled.spans.logicalStatementByRangeFrom.get(statement.documentRange.from);
      const parsed = logical && parseDslSourceReferenceAt(logical.logicalText, nameSpan.start, nameSpan.end, { rolePostfix: true });
      const suffix = parsed?.kind === "valid" && parsed.end === nameSpan.end ? parsed.reference.postfix : undefined;
      const member = suffix?.length === 1 ? suffix[0] : undefined;
      const namespace = compiled.sourceLexicalNamespace;
      if (parsed?.kind === "valid" && member?.kind === "member" && !member.optional && namespace) {
        const owner = resolveAuthoredSourceGeometryDeclaration(namespace,
          extractOperandLookupIndex(compiled.statements, statementIndex), parsed.reference.path, member.name);
        if (owner?.statementId === target.statementId) {
          addQualifiedPathOccurrences(compiled, add, statementIndex, parsed.reference.pathRange, null, true);
          addPhysicalOccurrence(add, compiled, statementIndex, member.nameRange, finalTarget, "reference");
          return;
        }
      }
    }
    if (analysis.stagedRootScalarReferenceRoles && reference.span && finalTarget &&
        (target.kind === "sourceGeometry" || target.kind === "geometryValue")) {
      const statement = compiled.statements[statementIndex];
      const logical = statement && compiled.spans.logicalStatementByRangeFrom.get(statement.documentRange.from);
      const token = logical && parseDslAuthoredGeometryOperandReference(
        logical.logicalText.slice(reference.span.start, reference.span.end)
      );
      const member = token?.postfix?.[0];
      const namespace = compiled.sourceLexicalNamespace;
      if (token && member?.kind === "member" && namespace) {
        const memberSpan = { start: reference.span.start + member.nameRange.start, end: reference.span.start + member.nameRange.end };
        const receiver = resolveAuthoredSourceGeometryDeclaration(namespace,
          extractOperandLookupIndex(compiled.statements, statementIndex), token.path, member.name);
        if (memberSpan.start === nameSpan.start && memberSpan.end === nameSpan.end &&
            receiver?.statementId === target.statementId) {
          // A generated part carries its own identity, but the head of
          // `Copy.Part#start` is still a separately authored rename site.
          addQualifiedPathOccurrences(compiled, add, statementIndex,
            { start: reference.span.start + token.pathRange.start, end: reference.span.start + token.pathRange.end },
            null, true);
          addPhysicalOccurrence(add, compiled, statementIndex, memberSpan, finalTarget, "reference");
          return;
        }
      }
    }
    // Completed iteration templates have a source identity even though
    // the ordinary lexical lookup cannot see their in-flight declarations.
    // Project the compiler-proved template and its exact named qualifiers.
    if(finalTarget&&(target.kind==="forGroupOccurrence"||target.kind==="forGroupOccurrenceProperty")){
      const namespace=compiled.sourceLexicalNamespace,physical=physicalRange(compiled,statementIndex,nameSpan);
      if(namespace&&physical){
        const source=compiled.spans.sourceMap.source;
        const token=parseDslSourceReferenceAt(source,physical.from,compiled.statements[statementIndex]!.documentRange.to,{rolePostfix:true});
        if(token.kind==="valid"&&token.reference.pathRange.end===physical.to&&token.reference.postfix?.[0]?.kind==="index"){
          const proof=resolvedIndexedForGroupTemplatePath(namespace,compiled.statements,statementIndex,token.reference.path,target.statementId);
          const ranges=readDslReferencePathSegments(source,physical.from,physical.to);
          if(proof&&ranges.kind==="valid"&&ranges.segments.length===proof.length){
            for(const [index,range] of ranges.segments.entries()){
              add("reference",range.start,range.end,index===ranges.segments.length-1?finalTarget:declarationIdentity(compiled,proof[index]!));
            }
            return;
          }
        }
      }
    }
    addQualifiedPathOccurrences(compiled, add, statementIndex, nameSpan, finalTarget);
  };
  // Value-producing match expressions have child scalar expressions owned
  // by the same authored arm. Join exact typed local targets to that arm;
  // the runtime ID is a transient join key, not the Source identity.
  const activeValueMatchSites = new Map<string, AuthoredOptionalMatchBinding & { referenceSpans: DslSpan[] }>();
  const withValueMatchSite = (
    statementIndex: number, binderId: string | undefined, name: string | undefined,
    declarationSpan: DslSpan | undefined, bodySpan: DslSpan | undefined, visit: () => void
  ) => {
    if (!binderId || !name || !declarationSpan || !bodySpan) { visit(); return; }
    const previous = activeValueMatchSites.get(binderId);
    const site = { name, binderId, declarationSpan, bodySpan, referenceSpans: [] as DslSpan[] };
    activeValueMatchSites.set(binderId, site);
    try { visit(); }
    finally {
      if (previous) activeValueMatchSites.set(binderId, previous);
      else activeValueMatchSites.delete(binderId);
    }
    collectMatch(statementIndex, site);
  };
  const readValueMatchSite = (binderId: string, span: DslSpan): boolean => {
    const site = activeValueMatchSites.get(binderId);
    if (!site || span.start < site.bodySpan.start || span.end > site.bodySpan.end) return false;
    if (!site.referenceSpans.some(row => row.start === span.start && row.end === span.end)) site.referenceSpans.push(span);
    return true;
  };
  const collectScalarMatchBindings = (statementIndex:number, expression:Pick<ModuleScalarExpressionSemantic,"sourceOptionalMatchBindings">|null|undefined) => {
    for(const site of expression?.sourceOptionalMatchBindings??[])collectMatch(statementIndex,site);
  };
  const addSpecialScalarOccurrences = (
    statementIndex: number,
    expression: (Pick<ModuleScalarExpressionSemantic, "geometryBuiltinArguments" | "staticNames" | "references" | "sourceOptionalMatchBindings"> & Partial<Pick<ModuleScalarExpressionSemantic, "geometryProperties" | "loopMemberReferences">>) | null | undefined
  ) => {
    collectScalarMatchBindings(statementIndex,expression);
    for(const {target} of expression?.loopMemberReferences??[])addLoopMemberOccurrences(compiled,add,statementIndex,target);
    for (const reference of expression?.references ?? []) {
      if (reference.optionalGeometryMatch) addGeometry(statementIndex,reference.optionalGeometryMatch);
      if (reference.target?.kind === "valueForBinder" && reference.resolution === "resolved") {
        readValueMatchSite(reference.target.binderId, reference.nameSpan);
      }
      if (reference.collectionValueId && reference.resolution === "resolved") {
        readValueMatchSite(reference.collectionValueId, reference.nameSpan);
      }
    }
    for (const property of expression?.geometryProperties ?? []) {
      const target = property.target;
      if (target?.kind === "collectionValueLength" && target.sourceLocalMatchBinder) {
        readValueMatchSite(target.valueId, property.elementNameSpan);
      }
    }
    if (compiled.sourceLexicalNamespace?.namespaceTransition) {
      for (const reference of expression?.references ?? []) {
        const target = reference.target;
        if (!target || reference.resolution !== "resolved") continue;
        if (target.kind === "collectionValue" && reference.collectionValueId) {
          const carry = sourceCarryIndex(compiled).byCollectionId.get(reference.collectionValueId);
          if (carry && carry.statementId === target.statementId && carry.statementIndex === target.statementIndex) {
            addResolvedCollectionSource(compiled, add, statementIndex, reference.nameSpan, reference.collectionValueId);
            continue;
          }
        }
        if (target.kind === "documentBinding" || target.kind === "moduleLocal" || target.kind === "collectionValue") {
          const range = physicalRange(compiled, statementIndex, reference.nameSpan);
          const path = range && readDslReferencePathSegments(compiled.spans.sourceMap.source, range.from, range.to);
          if (!path || path.kind !== "valid" || path.segments.length < 2) continue;
          const carryId = target.kind === "moduleLocal" ? target.carryBindingId : undefined;
          const carry = carryId ? sourceCarryIndex(compiled).byBindingId.get(carryId) : undefined;
          if (carryId && (!carry||carry.statementIndex!==target.statementIndex)) continue;
          const identity = carryId ? { kind: "typed", bindingId: carryId } as const :
            target.kind === "documentBinding" ? { kind: "typed", bindingId: target.bindingId } as const :
              semanticIdentityForModuleTarget(compiled, { kind: "moduleSource", statementId: target.statementId });
          addQualifiedPathOccurrences(compiled, add, statementIndex, reference.nameSpan, identity, undefined, undefined, carry?.statementId ?? target.statementId);
        } else if (target.kind === "deferredModuleScalarExport" || target.kind === "deferredModuleCollectionExport") {
          if (target.referenceSpan.start < target.instanceSpan.start)
            addQualifiedPathOccurrences(compiled, add, statementIndex,
              { start: target.referenceSpan.start, end: target.instanceSpan.end }, {
                kind: "module", target: { kind: "moduleInstance", statementId: target.instanceStatementId }
              }, undefined, undefined, target.instanceStatementId);
        }
      }
    }
    for (const argument of expression?.geometryBuiltinArguments ?? []) {
      addGeometry(statementIndex,argument.reference);
      const target=argument.reference.target;
      // The checked occurrence selector owns its scalar reference spans
      // independently of the drawable receiver. Reuse its canonical
      // binding receipts even when a root/Example or materialized Module
      // numeric binding has no independent lexical occurrence for it.
      if((target?.kind==="forGroupOccurrence"||target?.kind==="collectionIndex")&&target.index){
        const index=target.index;
        for(const reference of index.references){
          if(reference.resolution!=="resolved"||reference.target?.kind==="valueForBinder")continue;
          if(reference.target?.kind==="recordField")addRecordFieldReference(statementIndex,{nameSpan:reference.nameSpan,target:reference.target});
          else {addCollectionIndexBase(statementIndex,reference);addRootScalarReference(statementIndex,reference);}
        }
        for(const reference of index.geometryProperties)addGeometry(statementIndex,reference);
        for(const reference of index.optionalMembers??[])addOptionalMember(statementIndex,reference);
        addSpecialScalarOccurrences(statementIndex,index);
      }
    }
    for (const reference of expression?.staticNames ?? []) {
      const target = reference.target;
      if (target.kind === "public") {
        addPhysicalOccurrence(add, compiled, statementIndex, target.instanceSpan, {
          kind: "module",
          target: { kind: "moduleInstance", statementId: target.instanceStatementId }
        }, "reference");
        const slot = typedPublicSlotIdentity(compiled, target, target.family);
        if (slot) addPhysicalOccurrence(add, compiled, statementIndex, reference.nameSpan, slot, "reference");
      } else if (target.kind === "parameter") {
        addPhysicalOccurrence(add, compiled, statementIndex, reference.nameSpan,
          semanticIdentityForModuleTarget(compiled, { kind: "moduleParameter", slot: target.slot }), "reference");
      } else {
        const bindingId = bindingIdForStableStatementId(target.statementId);
        const identity = compiled.bindingAnalysis?.catalog.bindingsById.has(bindingId)
          ? { kind: "typed", bindingId } as const
          : semanticIdentityForModuleTarget(compiled, { kind: "moduleSource", statementId: target.statementId });
        // Exact leaf occurrence. Qualified lexical prefixes still use their
        // normal source identities and must not be attributed to the leaf.
        const physical = physicalRange(compiled, statementIndex, reference.nameSpan);
        if (!physical) continue;
        const path = readDslReferencePathSegments(compiled.spans.sourceMap.source, physical.from, physical.to);
        if (compiled.sourceLexicalNamespace?.namespaceTransition && path.kind === "valid" && path.segments.length > 1) {
          addQualifiedPathOccurrences(compiled, add, statementIndex, reference.nameSpan, identity,
            undefined, undefined, target.statementId);
          continue;
        }
        const leaf = path.kind === "valid" ? path.segments.at(-1) : undefined;
        if (leaf) add("reference", leaf.start, leaf.end, identity);
      }
    }
  };
  const addRecordFieldReference = (
    statementIndex: number,
    reference: { nameSpan: { start: number; end: number }; target: ModuleRecordFieldSourceTarget }
  ) => {
    const physical = physicalRange(compiled, statementIndex, reference.nameSpan);
    if (!physical) return;
    const source = compiled.spans.sourceMap.source;
    const record = reference.target.record;
    const exportOwner=record.kind==="deferredModuleRecordExport"?record:
      record.kind==="recordCollectionIndex"&&record.collectionTarget.kind==="deferredModuleCollectionExport"
        ?record.collectionTarget:null;
    const exportMember=exportOwner?physicalRange(compiled,statementIndex,exportOwner.memberSpan):null;
    if(exportOwner&&(!exportMember||exportMember.to>=physical.to))return;
    const parsed = parseDslSourceReferenceAt(source, physical.from, physical.to, {rolePostfix:true});
    if (parsed.kind !== "valid" || parsed.end !== physical.to) return;
    const members = parsed.reference.postfix?.filter(selector =>
      selector.kind === "member" && !selector.optional &&
      (!exportMember || selector.nameRange.start >= exportMember.to)) ?? [];
    const fieldPath = reference.target.fieldPath ?? [reference.target.field];
    const fields = members.slice(0,fieldPath.length);
    const trailing = members.slice(fieldPath.length);
    // A proven property of the field (e.g. array .length) is not itself a
    // nominal Record field. Keep the exact field/receiver occurrences.
    if (fields.length !== fieldPath.length || fields.some(field => field.kind !== "member") ||
        (trailing.length > 0 && trailing.map(member=>member.kind==="member"?member.name:"").join(".") !== reference.target.property)) return;
    const first = fields[0];
    if (!first || first.kind !== "member") return;
    const receiverSpan = {
      start: reference.nameSpan.start,
      end: reference.nameSpan.start + first.markerRange.start - physical.from
    };
    if (record.sourceLocalMatchBinderId) readValueMatchSite(record.sourceLocalMatchBinderId, receiverSpan);
    else addModuleRecordTarget(compiled, add, statementIndex, record, receiverSpan);
    for (const [index, identity] of fieldPath.entries()) {
      const field = fields[index];
      if (field?.kind !== "member") return;
      add("reference", field.nameRange.start, field.nameRange.end, recordFieldIdentityOccurrence(identity));
    }
  };
  const addOptionalMember = (statementIndex: number, reference: ModuleOptionalMemberReference) => {
    const target = reference.target;
    if (!target) return;
    const receiverNameSpan = reference.receiverSpan;
    if (target.kind === "recordField") {
      addModuleRecordTarget(compiled, add, statementIndex, target.record, receiverNameSpan ?? undefined);
      addPhysicalOccurrence(add, compiled, statementIndex, reference.memberSpan, recordFieldIdentityOccurrence(target.field), "reference");
      return;
    }
    if (target.kind === "deferredModuleCollectionExportLength") {
      addPhysicalOccurrence(add, compiled, statementIndex, target.instanceSpan, {
        kind: "module",
        target: { kind: "moduleInstance", statementId: target.instanceStatementId }
      }, "reference");
      addPhysicalOccurrence(add, compiled, statementIndex, target.memberSpan,
        typedPublicSlotIdentity(compiled, target, "collection") ??
        { kind: "module", target: { kind: "moduleSource", statementId: target.exportedStatementId } }, "reference");
      return;
    }
    if (target.kind === "deferredModuleExportProperty") {
      addGeometry(statementIndex, { elementNameSpan: target.referenceSpan, target });
      return;
    }
    let identity: DslSemanticIdentity | null = null;
    if (target.kind === "geometryValueForBinder") {
      identity = sourceIterationBinderIdentity(compiled,target);
    } else if (target.kind === "collectionParameterLength" || target.kind === "parameterProperty") {
      identity = moduleParameterIdentity(target);
    } else if ("statementId" in target) {
      identity = semanticIdentityForModuleTarget(compiled, { kind: "moduleSource", statementId: target.statementId });
    }
    if (identity && receiverNameSpan) addPhysicalOccurrence(add, compiled, statementIndex, receiverNameSpan, identity, "reference");
  };
  const addRecordMapScalarExpression = (statementIndex: number, expression: ModuleScalarExpressionSemantic) => {
    for (const reference of expression.references) {
      const target = reference.target;
      if (target?.kind === "recordField") {
        addRecordFieldReference(statementIndex, { nameSpan: reference.nameSpan, target });
        continue;
      }
      const recordTarget = target as ModuleRecordSourceTarget | null;
      if (recordTarget?.kind === "recordValue" || recordTarget?.kind === "recordValueForBinder" ||
          recordTarget?.kind === "recordParameter" || recordTarget?.kind === "recordCollectionIndex") {
        addModuleRecordTarget(compiled, add, statementIndex, recordTarget, reference.nameSpan);
      } else {
        addCollectionIndexBase(statementIndex, reference);
        addRootScalarReference(statementIndex, reference);
      }
    }
    for (const reference of expression.geometryProperties) addGeometry(statementIndex, reference);
    addSpecialScalarOccurrences(statementIndex, expression);
    for (const reference of expression.optionalMembers ?? []) addOptionalMember(statementIndex, reference);
  };
  const addCollectionIndexBase = (statementIndex: number, reference: ModuleScalarExpressionSemantic["references"][number]) => {
    const target = reference.target;
    if (!target) return;
    if (target.kind === "collectionValue") {
      const declarationIndex = statementIndexForId(compiled, target.statementId);
      const binding = declarationIndex === undefined
        ? undefined
        : compiled.bindingAnalysis?.catalog.bindings.find((candidate) =>
            candidate.kind === "typed" && candidate.statementIndex === declarationIndex && !isSyntheticRecordBinding(candidate.id)
          );
      const identity=binding?{kind:"typed" as const,bindingId:binding.id}:
        semanticIdentityForModuleTarget(compiled,{kind:"moduleSource",statementId:target.statementId});
      addQualifiedPathOccurrences(compiled,add,statementIndex,reference.nameSpan,identity,undefined,undefined,target.statementId);
      return;
    }
    if (target.kind === "collectionParameter") {
      addPhysicalOccurrence(add, compiled, statementIndex, reference.nameSpan, semanticIdentityForModuleTarget(compiled, {
        kind: "moduleParameter",
        slot: { definitionStatementId: target.definitionStatementId, parameterIndex: target.parameterIndex }
      }), "reference");
      return;
    }
    if (target.kind === "deferredModuleCollectionExport") {
      addPhysicalOccurrence(add, compiled, statementIndex, target.instanceSpan, {
        kind: "module",
        target: { kind: "moduleInstance", statementId: target.instanceStatementId }
      }, "reference");
      addPhysicalOccurrence(add, compiled, statementIndex, target.memberSpan,
        typedPublicSlotIdentity(compiled, target, "collection") ??
        { kind: "module", target: { kind: "moduleSource", statementId: target.exportedStatementId } }, "reference");
    }
  };
  const addRecordValueExpression = (statementIndex: number, expression: ModuleRecordValueExpressionSemantic): void => {
    if (expression.kind === "constructor") {
      addRecordConstructorOccurrences(compiled, add, statementIndex, expression.constructor);
      for (const field of expression.constructor.fields) {
        for (const reference of field.expression?.references ?? []) {
          if (reference.target?.kind === "recordField") {
            addRecordFieldReference(statementIndex, { nameSpan: reference.nameSpan, target: reference.target });
            continue;
          }
          addCollectionIndexBase(statementIndex, reference);
        }
        for (const reference of field.expression?.geometryProperties ?? []) addGeometry(statementIndex, reference);
        addSpecialScalarOccurrences(statementIndex, field.expression);
        if (field.valueExpression?.kind !== "scalar") {
          addRecordFieldValueExpressionOccurrences(statementIndex, field.valueExpression);
        }
      }
      return;
    }
    if (expression.kind === "reference" || expression.kind === "collectionIndex") {
      const local = expression.reference.target?.sourceLocalMatchBinderId;
      if(expression.reference.target?.kind==="loopMemberRecord"&&expression.reference.target.index)
        addRecordMapScalarExpression(statementIndex,expression.reference.target.index);
      if (local) readValueMatchSite(local, expression.reference.span);
      addModuleRecordReferenceOccurrences(compiled, add, statementIndex, expression.reference,
        (reference) => addGeometry(statementIndex, reference));
      return;
    }
    if (expression.kind === "if") {
      for (const reference of expression.condition?.references ?? []) addCollectionIndexBase(statementIndex, reference);
      for (const reference of expression.condition?.geometryProperties ?? []) addGeometry(statementIndex, reference);
      addSpecialScalarOccurrences(statementIndex, expression.condition);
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
    for (const reference of expression.scrutinee?.references ?? []) addCollectionIndexBase(statementIndex, reference);
    for (const reference of expression.scrutinee?.geometryProperties ?? []) addGeometry(statementIndex, reference);
    addSpecialScalarOccurrences(statementIndex, expression.scrutinee);
    for (const arm of expression.arms) if (arm.expression) {
      const value = arm.expression;
      const binderId = expression.scrutinee?.type?.kind === "optional" &&
        (scalarTypeOfDslValueType(expression.scrutinee.type.valueType) || expression.optionalRecordMatch && expression.recordScrutinee) && arm.label === "some" && arm.binder && arm.binderSpan
        ? optionalMatchBinderId(expression.span.start, arm.labelSpan.start, arm.binderSpan.start) : undefined;
      withValueMatchSite(statementIndex, binderId, arm.binder, arm.binderSpan, value.span,
        () => addRecordValueExpression(statementIndex, value));
    }
  };
  const addRootScalarReference = (statementIndex: number, reference: ModuleScalarExpressionSemantic["references"][number]) => {
    const target = reference.target;
    if (target?.kind === "valueForBinder") {
      if (readValueMatchSite(target.binderId, reference.nameSpan)) return;
      addPhysicalOccurrence(add, compiled, statementIndex, reference.nameSpan, { kind: "typed", bindingId: target.binderId }, "reference");
      return;
    }
    if (target?.kind === "moduleLocal") {
      addQualifiedPathOccurrences(compiled,add,statementIndex,reference.nameSpan,
        semanticIdentityForModuleTarget(compiled,{kind:"moduleSource",statementId:target.statementId}),undefined,undefined,target.statementId);
      return;
    }
    if(target?.kind==="parameter"){
      addPhysicalOccurrence(add,compiled,statementIndex,reference.nameSpan,moduleParameterIdentity(target),"reference");
      return;
    }
    if (target?.kind !== "documentBinding") return;
    addPhysicalOccurrence(add, compiled, statementIndex, reference.nameSpan, semanticIdentityForModuleTarget(compiled, {
      kind: "documentBinding",
      bindingId: target.bindingId
    }), "reference");
  };
  const traversedCollectionCoordinates = new Set<string>();
  const traversedCollectionRecords=new Set<string>();
  const inlineCollectionRecords=new Map([...analysis.rootRecordValuesByStatementId.values(),...analysis.definitions.flatMap(def=>def.recordValues)]
    .filter(record=>record.value.inlineCollectionMember?.conditional).map(record=>[record.value.statementId,record]));
  const inlineCollectionCoordinates = new Map(analysis.geometryValues.filter(value => value.inlineCollectionCoordinate).map(value => [value.statementId, value]));
  const addCollectionControlFlowOccurrences = (
    statementIndex: number,
    value: DslArraySemanticValue<GenericArraySourceTarget> | GeometryArraySemanticValue<GeometryArraySourceTarget>
  ): void => {
    const addScalar = (expression: ModuleScalarExpressionSemantic | undefined) => {
      for (const reference of expression?.references ?? []) {
        addCollectionIndexBase(statementIndex, reference);
        if (reference.target?.kind === "parameter") {
          addPhysicalOccurrence(add, compiled, statementIndex, reference.nameSpan, moduleParameterIdentity(reference.target), "reference");
        } else {
          addRootScalarReference(statementIndex, reference);
        }
      }
      for (const property of expression?.geometryProperties ?? []) addGeometry(statementIndex, property);
      addSpecialScalarOccurrences(statementIndex, expression);
    };
    const addCollectionSource = (sourceSpan: DslSpan, targetValueId: string) => {
      if (!readValueMatchSite(targetValueId,sourceSpan)) addResolvedCollectionSource(compiled,add,statementIndex,sourceSpan,targetValueId);
    };
    if (value.kind === "map" && value.sourceValueId) {
      // The map source belongs to the surrounding match arm, not the
      // map's own binder. Join its exact resolved identity to that arm.
      readValueMatchSite(value.sourceValueId, value.sourceSpan);
    }
    if (value.kind === "map" && "type" in value && (value.rangeBounds || activeValueMatchSites.size)) {
      if (value.rangeBounds) for (const bound of [value.rangeBounds.min, value.rangeBounds.max, value.rangeBounds.step]) addScalar(bound);
      if (value.body) {
        addModuleGeometryValueExpressionOccurrences(value.body,
          reference => addGeometry(statementIndex, reference), addScalar);
      }
      return;
    }
    if (value.kind === "literal") {
      for (const member of value.members) {
        // A bare scalar member may already have a typed local slot. It is
        // not a document collection declaration or a new runtime expression.
        if (member.target.kind === "scalarBinding" &&
            readValueMatchSite(member.target.bindingId,member.sourceSpan)) continue;
        // Scalar expressions in a collection member retain their canonical
        // producer's bound subexpressions, not a synthetic member identity.
        if ("expression" in member && member.expression) {
          addScalar(member.expression);
          continue;
        }
        // Coordinate operands belong to the enclosing collection branch.
        // Visit their already-resolved inputs before leaving its lexical match site.
        if (member.target.kind === "coordinate" && member.target.operandValueId) {
          const operand = inlineCollectionCoordinates.get(member.target.operandValueId);
          if (operand?.construction?.kind === "coordinate") {
            traversedCollectionCoordinates.add(operand.statementId);
            addScalar(operand.construction.x ?? undefined);
            addScalar(operand.construction.y ?? undefined);
            continue;
          }
        }
        if(member.target.kind==="recordValue"){
          const record=inlineCollectionRecords.get(member.target.statementId);
          const owner=record?.value.inlineCollectionMember;
          if(record?.valueExpression&&owner?.span.start===member.sourceSpan.start&&owner.span.end===member.sourceSpan.end){
            traversedCollectionRecords.add(record.value.statementId);
            addRecordValueExpression(statementIndex,record.valueExpression);
            continue;
          }
        }
        // Literals and inline constructors have synthetic value owners, not
        // authored references. Only the canonical reference parser proves a
        // source token that can participate in navigation or rename.
        const parsed = parseDslSourceReference(member.sourceText);
        if (parsed.kind !== "valid") continue;
        const nameSpan = { start: member.sourceSpan.start + parsed.reference.pathRange.start,
          end: member.sourceSpan.start + parsed.reference.pathRange.end };
        const target=moduleCollectionMemberSourceTarget(compiled,member.target,statementIndex);
        if (target) {
          const identity=semanticIdentityForModuleTarget(compiled,target);
          if(target.kind==="moduleSource") addQualifiedPathOccurrences(compiled,add,statementIndex,nameSpan,identity,undefined,undefined,target.statementId);
          else addPhysicalOccurrence(add,compiled,statementIndex,nameSpan,identity,"reference");
        } else {
          const memberTarget=member.target;
          if(memberTarget.kind==="deferredModuleExport")
            addDeferredGeometryArrayExportReference(compiled,add,statementIndex,member.sourceSpan,memberTarget.instanceStatementId,memberTarget.exportName,"geometry");
        }
      }
      return;
    }
    if (value.kind === "alias") {
      addCollectionSource(value.sourceSpan, value.targetValueId);
      return;
    }
    if (value.kind === "if") {
      addScalar(value.condition);
      addCollectionControlFlowOccurrences(statementIndex, value.thenValue);
      addCollectionControlFlowOccurrences(statementIndex, value.elseValue);
      return;
    }
    if (value.kind === "match") {
      addScalar(value.scrutinee);
      for (const arm of value.arms) {
        const binderId = value.scrutinee?.type?.kind === "optional" ? arm.binderId : undefined;
        withValueMatchSite(statementIndex, binderId, arm.binder, arm.binderSpan, arm.bodySpan,
          () => addCollectionControlFlowOccurrences(statementIndex, arm.value));
      }
      return;
    }
    if (value.kind === "coalesce") {
      addCollectionControlFlowOccurrences(statementIndex,value.left);
      addCollectionControlFlowOccurrences(statementIndex,value.right);
    }
  };
  const addRecordFieldValueExpressionOccurrences = (
    statementIndex: number,
    expression: ModuleRecordFieldValueExpressionSemantic | null | undefined
  ): void => {
    if (!expression) return;
    if (expression.kind === "scalar") {
      addRecordMapScalarExpression(statementIndex, expression.expression);
      return;
    }
    if (expression.kind === "geometry") {
      if (expression.expression) {
        addModuleGeometryValueExpressionOccurrences(expression.expression, (reference) => addGeometry(statementIndex, reference));
      }
      return;
    }
    if (expression.kind === "record") {
      if (expression.expression) addRecordValueExpression(statementIndex, expression.expression);
      return;
    }
    const value = expression.value;
    if (value) addCollectionControlFlowOccurrences(statementIndex, value);
  };
  const collectionAnalysis = compiled.sourceLexicalNamespace?.geometryArraySemanticAnalysis;
  for (const value of [...collectionAnalysis?.genericValues ?? [],...compiled.sourceCarryCollectionValues??[]]) {
    if (value.value?.kind === "literal" || value.value?.kind === "alias" || value.value?.kind === "if" || value.value?.kind === "match" || value.value?.kind==="coalesce") {
      addCollectionControlFlowOccurrences(value.statementIndex, value.value);
    }
  }
  for (const value of collectionAnalysis?.values ?? []) {
    if (value.carrySource) continue;
    if (value.value?.kind === "if" || value.value?.kind === "match" || value.value?.kind === "map") {
      addCollectionControlFlowOccurrences(value.statementIndex, value.value);
    }
  }
  for (const mapped of analysis.mappedRecordCollectionBodies) {
    addRecordValueExpression(mapped.statementIndex,mapped.expression);
    for (const field of mapped.fields) addRecordMapScalarExpression(mapped.statementIndex, field.body);
  }
  for (const { statementIndex, references } of authoredRootStructuredPointListReferences(compiled, analysis)) {
    for (const reference of references) addGeometry(statementIndex, reference);
  }
  for (const [statementId, references] of analysis.rootGeometryReferencesByStatementId) {
    const statementIndex = statementIndexForId(compiled, statementId);
    if (statementIndex === undefined) continue;
    for (const reference of references) if (!reference.runtimeOnly) addGeometry(statementIndex, reference.reference);
  }
  for (const [statementId, sites] of analysis.rootGeometryReferencesByStatementId) {
    const statementIndex = statementIndexForId(compiled, statementId);
    if (statementIndex === undefined) continue;
    for (const site of sites) {
      const target = site.reference.target;
      if (!site.runtimeOnly && target?.kind === "deferredModuleExport" && target.exportedIdentity) {
        addDeferredGeometryOccurrences(compiled, add, statementIndex, target, target.referenceSpan);
      }
    }
  }
  for (const [statementId, sites] of analysis.rootElementScalarExpressionsByStatementId) {
    const statementIndex = statementIndexForId(compiled, statementId);
    if (statementIndex === undefined) continue;
    for (const { expression } of sites) {
      for (const reference of expression.references) {
        if (reference.resolution === "resolved" && reference.target?.kind === "recordField") {
          addRecordFieldReference(statementIndex,{nameSpan:reference.nameSpan,target:reference.target});
        }
      }
      for (const reference of expression.geometryProperties) {
        if (reference.resolution === "resolved" ||
            (reference.authoredModuleMember && reference.resolution === "deferred" &&
              reference.target?.kind === "deferredModuleExportProperty" &&
              moduleSourceTargetForDeferredGeometry(compiled, reference.target))) {
          addGeometry(statementIndex, reference);
        }
      }
      addSpecialScalarOccurrences(statementIndex, expression);
      for (const reference of expression.optionalMembers ?? []) {
        if (reference.target?.kind === "recordField" ||
            (reference.target?.kind === "deferredModuleExportProperty" &&
             reference.target.optionalUseStatementIndex === statementIndex)) addOptionalMember(statementIndex, reference);
      }
    }
  }
  for (const site of analysis.stylePaintSites ?? []) {
    for (const reference of site.expression.geometryProperties) {
      addGeometry(site.statementIndex, reference);
    }
    addSpecialScalarOccurrences(site.statementIndex, site.expression);
  }
  for (const [statementId, sites] of analysis.rootOptionalTextHolesByStatementId ?? []) {
    const statementIndex = statementIndexForId(compiled, statementId);
    if (statementIndex === undefined) continue;
    for (const site of sites) {
      if (directOptionalRecordTextExpression(site.expression)) {
        // Same analyzed Record receiver/nominal field as other scalar sites.
        // Text syntax is not a separate Source identity or rename target.
        addRecordMapScalarExpression(statementIndex, site.expression);
      } else if (site.publicReferenceName) {
        addSpecialScalarOccurrences(statementIndex, site.expression);
        for (const reference of site.expression.references) addRootScalarReference(statementIndex, reference);
      }
    }
  }
  // Pure geometry construction inputs are semantic reference occurrences too.
  // Reuse the existing value-expression traversal and resolved scalar targets.
  for (const value of analysis.geometryValues) {
    if (traversedCollectionCoordinates.has(value.statementId)) continue;
    if (value.valueExpression) for (const site of authoredGeometryValueMatchBindings(value.valueExpression)) collectMatch(value.statementIndex,site);
    if (value.ownerModuleDefinitionStatementId !== null&&!isInlineGeometryOperand(value)) continue;
    const expression = value.valueExpression ?? (value.construction
      ? { kind: "construction" as const, span: value.construction.span, construction: value.construction }
      : undefined);
    if (!expression) continue;
    const captureReference=(target:unknown,span:DslSpan|undefined)=>{
      if(!value.inlineMatchScrutinee||!span||!target||typeof target!=="object"||
        !("binderId" in target)||typeof target.binderId!=="string"||!("name" in target)||typeof target.name!=="string")return;
      collectCapturedMatchReference(value.statementIndex,target.binderId,target.name,span);
    };
    addModuleGeometryValueExpressionOccurrences(
      expression,
      reference => {addGeometry(value.statementIndex, reference);captureReference(reference.target,reference.nameSpan??reference.elementNameSpan);},
      scalar => {addRecordMapScalarExpression(value.statementIndex, scalar);for(const reference of scalar.references)if(reference.resolution==="resolved")captureReference(reference.target,reference.nameSpan);},
      undefined,(id,name,span,body,visit)=>withValueMatchSite(value.statementIndex,id,name,span,body,visit)
    );
  }
  const rootScalarSites = [
    ...[...analysis.rootScalarExpressionsByStatementId].flatMap(([statementId, site]) => {
      const statementIndex = statementIndexForId(compiled, statementId);
      return statementIndex === undefined ? [] : [[statementIndex, site] as const];
    }),
    ...analysis.rootNonDeclarationScalarExpressionsByStatementIndex ?? []
  ];
  for (const [statementIndex, site] of rootScalarSites) {
    for (const reference of site.expression.references) {
      if (reference.target?.kind === "recordField") {
        addRecordFieldReference(statementIndex, { nameSpan: reference.nameSpan, target: reference.target });
        continue;
      }
      addCollectionIndexBase(statementIndex, reference);
      const statement = compiled.statements[statementIndex];
      if (statement?.kind === "typedDeclaration" && isDslGeometryValueType(dslRequiredValueTypeOf(statement.valueType))) {
        addRootScalarReference(statementIndex, reference);
      }
    }
    for (const reference of site.expression.geometryProperties) addGeometry(statementIndex, reference);
    addSpecialScalarOccurrences(statementIndex, site.expression);
    for (const reference of site.expression.optionalMembers ?? []) addOptionalMember(statementIndex, reference);
  }
  for (const mapped of analysis.rootMappedScalarCollectionBodies?.values() ?? []) {
    collectScalarMatchBindings(mapped.statementIndex,mapped.body);
    if (mapped.rangeBounds) {
      for (const bound of [mapped.rangeBounds.min, mapped.rangeBounds.max, mapped.rangeBounds.step]) {
        addRecordMapScalarExpression(mapped.statementIndex, bound);
      }
    }
    for (const reference of mapped.body.references) {
      if (reference.authoredMember) addRootScalarReference(mapped.statementIndex, reference);
    }
  }
  for (const recordValue of analysis.rootRecordValuesByStatementId.values()) {
    if(traversedCollectionRecords.has(recordValue.value.statementId))continue;
    if (recordValue.valueExpression) addRecordValueExpression(recordValue.value.statementIndex, recordValue.valueExpression);
    else for (const field of recordValue.fields) addRecordFieldValueExpressionOccurrences(recordValue.value.statementIndex, field.valueExpression);
  }
  for (const [statementId, site] of analysis.rootParentReferencesByStatementId) {
    const statementIndex = statementIndexForId(compiled, statementId);
    if (statementIndex === undefined || !site.reference.nameSpan || !site.reference.target) continue;
    const target = site.reference.target;
    const finalTarget = target.kind === "sourceContainer"
      ? semanticIdentityForModuleTarget(compiled, { kind: "moduleSource", statementId: target.statementId })
      : null;
    addQualifiedPathOccurrences(compiled, add, statementIndex, site.reference.nameSpan, finalTarget);
  }
  for (const definition of compiled.sourceLexicalNamespace?.recordSemanticAnalysis?.definitionsByStatementIndex.values()??[])for(const field of definition.fields){
    const value=analysis.recordDefaults?.get(recordDefaultKeyFor(definition.statementId,field.fieldIndex))?.value;
    if(value)addRecordFieldValueExpressionOccurrences(definition.statementIndex,value);
  }
  const addGeometryCarryOperand = (statementIndex:number, reference:ModuleGeometryOccurrenceInput) => {
    const target=reference.target as ModuleSourceTarget|null;
    if(target?.kind==="collectionIndex"&&target.expectedGeometryKind==="point"){
      // The selected collection and its scalar index are two independent
      // authored references. Publish their compiler-owned identities at
      // the actual initializer/next statement rather than the wire target.
      addResolvedCollectionSource(compiled,add,statementIndex,target.nameSpan,target.collectionValueId);
      addRecordMapScalarExpression(statementIndex,target.index);
      return;
    }
    addGeometry(statementIndex,reference);
  };
  for(const value of compiled.sourceGeometryCarryOperands??[]){
    if(value.initializer)addGeometryCarryOperand(value.statementIndex,value.initializer);
  }
  for (const definition of analysis.definitions) {
    for (const parameter of definition.parameters) collectScalarMatchBindings(definition.statementIndex, parameter.defaultExpression);
    for (const carry of definition.immutableCarries ?? []) {
      for (const [statementIndex, expression] of [[carry.statementIndex,carry.initializer],[carry.nextStatementIndex,carry.next]] as const) {
        if(!expression)continue;
        for(const reference of expression.references) addCollectionIndexBase(statementIndex, reference);
        for(const reference of expression.geometryProperties) addGeometry(statementIndex,reference);
        addSpecialScalarOccurrences(statementIndex,expression);
        for(const reference of expression.optionalMembers??[])addOptionalMember(statementIndex,reference);
      }
      if(carry.geometryInitializer)addGeometryCarryOperand(carry.statementIndex,carry.geometryInitializer);
      if(carry.geometryNext)addGeometryCarryOperand(carry.nextStatementIndex,carry.geometryNext);
      if(carry.geometryNextExpression)addModuleGeometryValueExpressionOccurrences(carry.geometryNextExpression,
        reference=>addGeometryCarryOperand(carry.nextStatementIndex,reference),expression=>addSpecialScalarOccurrences(carry.nextStatementIndex,expression));
    }
    for (const body of definition.bodyStatements) {
      const statement = compiled.statements[body.statementIndex];
      if (statement?.kind === "element" && statement.type === "forGroup" && statement.payloadSpans.variable) {
        addPhysicalOccurrence(add, compiled, body.statementIndex, statement.payloadSpans.variable, {
          kind: "module",
          target: { kind: "moduleIteration", statementId: body.statementId }
        }, "declaration");
      }
      for (const reference of body.geometryReferences) if (!reference.runtimeOnly) addGeometry(body.statementIndex, reference.reference);
      for (const site of body.scalarExpressions) {
        for (const reference of site.expression.references) addCollectionIndexBase(body.statementIndex, reference);
        for (const reference of site.expression.geometryProperties) addGeometry(body.statementIndex, reference);
        addSpecialScalarOccurrences(body.statementIndex, site.expression);
        for (const reference of site.expression.optionalMembers ?? []) addOptionalMember(body.statementIndex, reference);
      }
      for (const site of body.textTemplateHoles) {
        for (const reference of site.expression.references) addCollectionIndexBase(body.statementIndex, reference);
        for (const reference of site.expression.geometryProperties) addGeometry(body.statementIndex, reference);
        addSpecialScalarOccurrences(body.statementIndex, site.expression);
        for (const reference of site.expression.optionalMembers ?? []) addOptionalMember(body.statementIndex, reference);
      }
    }
    // The same typed-source receipts are available for scalar map bodies and
    // scalar operands nested in geometry maps. Do not infer them from text or
    // the transient runtime collection identities.
    for (const mapped of definition.mappedScalarCollectionBodies) {
      collectScalarMatchBindings(mapped.statementIndex,mapped.body);
      if(mapped.rangeBounds)for(const bound of Object.values(mapped.rangeBounds))collectScalarMatchBindings(mapped.statementIndex,bound);
    }
    for (const mapped of definition.mappedGeometryCollectionBodies ?? []) {
      if(mapped.rangeBounds)for(const bound of Object.values(mapped.rangeBounds))collectScalarMatchBindings(mapped.statementIndex,bound);
      addModuleGeometryValueExpressionOccurrences(mapped.body, (reference) => addGeometry(mapped.statementIndex, reference),
        expression=>collectScalarMatchBindings(mapped.statementIndex,expression));
    }
    for (const mapped of definition.mappedRecordCollectionBodies ?? []) {
      addRecordValueExpression(mapped.statementIndex,mapped.expression);
      for (const field of mapped.fields) addRecordMapScalarExpression(mapped.statementIndex, field.body);
    }
    for (const recordValue of definition.recordValues) {
      if(traversedCollectionRecords.has(recordValue.value.statementId))continue;
      if (recordValue.target && recordValue.value.reference) {
        addModuleRecordTarget(compiled, add, recordValue.value.statementIndex, recordValue.target, recordValue.value.reference.span);
        if(recordValue.target.kind==="loopMemberRecord"&&recordValue.target.index)addRecordMapScalarExpression(recordValue.value.statementIndex,recordValue.target.index);
      }
      if (recordValue.value.constructor) addRecordConstructorOccurrences(compiled, add, recordValue.value.statementIndex, recordValue.value.constructor);
      if (recordValue.valueExpression) addRecordValueExpression(recordValue.value.statementIndex, recordValue.valueExpression);
      for (const field of recordValue.fields) {
        if (!recordValue.valueExpression) addRecordFieldValueExpressionOccurrences(recordValue.value.statementIndex, field.valueExpression);
        for (const reference of field.expression?.geometryProperties ?? []) addGeometry(recordValue.value.statementIndex, reference);
        addSpecialScalarOccurrences(recordValue.value.statementIndex, field.expression);
        for (const reference of field.expression?.optionalMembers ?? []) addOptionalMember(recordValue.value.statementIndex, reference);
      }
      for (const field of recordValue.fieldExpressions) {
        for (const reference of field.expression?.references ?? []) {
          if (reference.target?.kind === "recordField") {
            addRecordFieldReference(recordValue.value.statementIndex, { nameSpan: reference.nameSpan, target: reference.target });
            continue;
          }
          addCollectionIndexBase(recordValue.value.statementIndex, reference);
        }
        for (const reference of field.expression?.geometryProperties ?? []) addGeometry(recordValue.value.statementIndex, reference);
        addSpecialScalarOccurrences(recordValue.value.statementIndex, field.expression);
        for (const reference of field.expression?.optionalMembers ?? []) addOptionalMember(recordValue.value.statementIndex, reference);
      }
    }
  }

  for (const instance of analysis.instances) {
    const declaration = compiled.statements[instance.statementIndex];
    if (compiled.sourceLexicalNamespace?.namespaceTransition && declaration?.kind === "moduleInstance" &&
        declaration.moduleNameSpan && instance.callee && !instance.authoredCalleeImport) {
      addProvenFinalPathToken(instance.statementIndex, declaration.moduleNameSpan, {
        kind: "moduleDefinition", statementId: instance.callee.definitionStatementId
      });
    }
    for (const binding of instance.parameterBindings) {
      const value = binding.value;
      if (binding.argumentIndex !== null && value?.kind === "scalar") collectScalarMatchBindings(instance.statementIndex, value.expression);
      if (value?.kind === "instanceView" && binding.argumentSpan) {
        addProvenFinalPathToken(instance.statementIndex, binding.argumentSpan,
          { kind: "moduleInstance", statementId: value.instanceStatementId });
      }
      if (instance.callee && value?.kind === "scalar" && value.expression.localArgumentOccurrences?.size) {
        for (const ref of collectScalarExpressionReferences(value.expression.ast, { includeCallLocalArguments: true })) {
          if (!ref.callLocalArgument || ref.nestedCallLocalArgument ||
              !value.expression.localArgumentOccurrences.has(ref.span.start)) continue;
          const parameter = instance.parameterBindings.find(target => target.parameterName === ref.name);
          if (!parameter) continue;
          const target = moduleCallParameterTarget(compiled, instance, parameter.parameterIndex);
          const identity = target && semanticIdentityForModuleTarget(compiled, target);
          if (identity) addPhysicalOccurrence(add, compiled, instance.statementIndex, { start: ref.span.start + 1, end: ref.span.end }, identity, "reference");
        }
      }
      if (binding.value?.kind === "record") {
        addModuleRecordReferenceOccurrences(compiled, add, instance.statementIndex, binding.value.reference,
          (reference) => addGeometry(instance.statementIndex, reference));
        if(binding.argumentIndex!==null)for(const field of binding.value.reference.constructor?.fields??[]){
          collectScalarMatchBindings(instance.statementIndex,field.expression);
          if(field.valueExpression?.kind!=="scalar")addRecordFieldValueExpressionOccurrences(instance.statementIndex,field.valueExpression);
        }
      }
      if (binding.argumentIndex !== null && value?.kind === "collection") {
        addResolvedCollectionSource(compiled,add,instance.statementIndex,value.span,value.targetValueId);
      }
      const literal=value?.kind==="collectionLiteral"?value.value:undefined;
      if(binding.argumentIndex!==null&&literal) addCollectionControlFlowOccurrences(instance.statementIndex,literal);
      for(const reference of binding.sourceGeometryCollectionReferences ?? []) addGeometry(instance.statementIndex,reference);
    }
  }
};

const addModuleOccurrences = (compiled: CompiledDslDocument, add: AddOccurrence,collectMatch:(index:number,site:AuthoredOptionalMatchBinding)=>void,collectCapturedMatchReference:(index:number,binderId:string,name:string,span:DslSpan)=>void) => {
  const semanticCompiled = compiled.moduleSemanticAnalysis || !compiled.sourceSemanticAnalysis
    ? compiled
    : { ...compiled, moduleSemanticAnalysis: compiled.sourceSemanticAnalysis };
  const index = createModuleSemanticRangeIndex(semanticCompiled);
  const namespace = compiled.sourceLexicalNamespace;
  const moduleAnalysis = compiled.moduleSemanticAnalysis;
  const ids = compiled.statementMap?.statementIdByStatementIndex;
  if (namespace && moduleAnalysis && ids) compiled.statements.forEach((statement, statementIndex) => {
    if (statement.kind !== "modifierProperty" || !isModifierColorProperty(statement.property.key)) return;
    const ownerIndex = statement.enclosing?.statementIndex;
    const name = modifierConstReference(statement.property.key, statement.property.value);
    if (!name || ownerIndex === undefined || compiled.statements[ownerIndex]?.kind !== "modifierDefinition") return;
    const proof = resolveStyleModuleParameter(namespace, ids, moduleAnalysis, ownerIndex, name);
    if (proof.kind !== "parameter") return;
    addPhysicalOccurrence(add, compiled, statementIndex, statement.property.valueSpan,
      moduleParameterIdentity(proof.slot.parameter), "reference");
  });
  const source = compiled.spans.sourceMap.source;
  const recordValueStatementIds = new Set(
    compiled.sourceLexicalNamespace?.allDeclarations
      .filter((declaration) => declaration.kind === "recordValue")
      .map((declaration) => declaration.statementId)
  );
  // Record declarations are already contributed by their own semantic owner;
  // only the source-only export RHS is additionally projected here.
  const recordExportTargets = new Set<string>();
  for (const definition of semanticCompiled.moduleSemanticAnalysis?.definitions ?? []) {
    for (const slot of definition.sourceExportEntries ?? []) {
      const physical = slot.targetSegmentPhysicalSpans?.at(-1);
      if (physical?.sourceRevision !== compiled.spans.sourceMap.sourceRevision ||
          !recordValueStatementIds.has(slot.targetStatementId)) continue;
      for (const range of physical.segments) {
        recordExportTargets.add(JSON.stringify([slot.targetStatementId, range.from, range.to]));
      }
    }
  }
  for (const token of index.tokens) {
    if (token.target.kind === "moduleSource" && token.target.documentId === undefined && recordValueStatementIds.has(token.target.statementId)) {
      const { statementId } = token.target;
      if (recordExportTargets.has(JSON.stringify([statementId, token.from, token.to]))) {
        add("reference", token.from, token.to, recordValueIdentityOccurrence(statementId));
      }
      continue;
    }
    const identity = semanticIdentityForModuleTarget(compiled, token.target);
    if (!identity) continue;
    const declaration = index.declarationByTarget.get(moduleSemanticTargetKey(token.target));
    const isDeclaration = declaration?.from === token.from && declaration.to === token.to;
    const pathRanges = readDslReferencePathSegments(source, token.from, token.to);
    if (!isDeclaration && pathRanges.kind === "valid" && pathRanges.end===token.to && pathRanges.segments.length > 1) {
      // Qualified Module callees are represented by the existing Module
      // semantic editor as one resolved path token. The generic occurrence
      // owner must expose the authored callee member, not the whole path,
      // so a document-qualified Module identity can be projected without
      // turning the import alias into a Module reference. Only a *whole*
      // namespace path belongs to this branch. A qualified receiver plus
      // typed property suffix can carry a separate compiler-resolved slot
      // over the entire token (for example an authored numeric input).
      if (token.target.kind === "moduleDefinition") {
        const member = pathRanges.segments.at(-1);
        if (member) add("reference", member.start, member.end, identity);
      }
      continue;
    }
    add(isDeclaration ? "declaration" : "reference", token.from, token.to, identity);
  }
  addModuleSemanticPathOccurrences(compiled, add, collectMatch,collectCapturedMatchReference);
};

const addRootDeclarations = (compiled: CompiledDslDocument, add: AddOccurrence) => {
  const namespace = compiled.sourceLexicalNamespace;
  if (!namespace) return;
  const isRootGeometryValue = (declaration: SourceLexicalDeclaration) => {
    const statement = compiled.statements[declaration.statementIndex];
    return declaration.kind === "typedDeclaration" && statement?.kind === "typedDeclaration" && isDslGeometryValueType(dslRequiredValueTypeOf(statement.valueType));
  };
  for (const declaration of namespace.allDeclarations) {
    if (
      declaration.kind !== "extract" &&
      declaration.kind !== "namespace" &&
      declaration.kind !== "geometrySet" &&
      declaration.kind !== "layer" &&
      declaration.kind !== "group" &&
      declaration.kind !== "geometry" &&
      declaration.kind !== "conditionalGroup" &&
      declaration.kind !== "forGroup" &&
      declaration.kind !== "sewing" &&
      declaration.kind !== "layout" &&
      declaration.kind !== "print" &&
      declaration.kind !== "svg" &&
      !isRootGeometryValue(declaration)
    ) continue;
    const identity = declarationIdentity(compiled, declaration);
    if (!identity || !declaration.nameSpan) continue;
    addPhysicalOccurrence(add, compiled, declaration.statementIndex, declaration.nameSpan, identity, "declaration");
  }
};

/** Collection operand occurrences are a projection of the already proven
 * ordered source plan. Do not independently resolve the selector spelling. */
const addGeometrySetOccurrences = (compiled: CompiledDslDocument, add: AddOccurrence) => {
  const namespace=compiled.sourceLexicalNamespace;
  if(!namespace||(!namespace.geometrySetPlans&&!namespace.geometrySetApplyPlans))return;
  const byId=new Map(namespace.allDeclarations.map(declaration=>[declaration.statementId,declaration]));
  const identityFor=(id:string):DslSemanticIdentity|null=>{
    const declaration=byId.get(id);
    if(!declaration)return null;
    if(declaration.kind==="style")return{kind:"modifier",name:declaration.name,statementId:id};
    return declaration.kind==="moduleInstance"
      ? {kind:"module",target:{kind:"moduleInstance",statementId:id}}
      : declarationIdentity(compiled,declaration);
  };
  const addSegments=(selection:{selector:import("./dslTypes").DslGeometrySetSelector;segmentStatements:readonly string[]})=>{
    const spans=selection.selector.segmentPhysicalSpans;
    if(spans?.length!==selection.segmentStatements.length)return false;
    for(const [index,id] of selection.segmentStatements.entries()){
      const span=spans[index];
      if(span?.sourceRevision!==compiled.spans.sourceMap.sourceRevision||span.segments.length!==1)continue;
      const range=span.segments[0]!;
      add("reference",range.from,range.to,identityFor(id));
    }
    return true;
  };
  for(const apply of namespace.geometrySetApplyPlans?.values()??[])
    for(const operand of apply.operands)addSegments(operand);
  for(const plan of namespace.geometrySetPlans?.values()??[]){
    for(const selection of plan.selectors){
      if(!addSegments(selection))continue;
      const member=selection.selector.reference.postfix?.[0];
      if(member?.kind!=="member")continue;
      const span={
        start:selection.selector.span.start+member.nameRange.start,
        end:selection.selector.span.start+member.nameRange.end
      };
      if(selection.targetStatementId!==selection.segmentStatements.at(-1)){
        addPhysicalOccurrence(add,compiled,plan.groupStatementIndex,span,identityFor(selection.targetStatementId),"reference");
        continue;
      }
      const publicMember=selection.publicMember;
      if(!publicMember)continue;
      const exported=geometrySetPublicDrawableExport(publicMember,compiled.moduleSemanticAnalysis,compiled.moduleRuntimeContext);
      if(!exported)continue;
      const target=moduleSourceTargetForDeferredGeometry(compiled,{
        instanceStatementId:publicMember.statementId,exportName:publicMember.memberName,exportedIdentity:exported.exportedIdentity
      });
      if(target)addPhysicalOccurrence(add,compiled,plan.groupStatementIndex,span,semanticIdentityForModuleTarget(compiled,target),"reference");
    }
  }
};

/** Only canonical resolved selectors are semantic references. */
const addDrawingModifierOccurrences = (compiled: CompiledDslDocument, add: AddOccurrence) => {
  const index = createModifierAuthoringIndex(compiled);
  for (const definition of index.definitions) {
    add("declaration", definition.range.from, definition.range.to, { kind: "modifier", name: definition.name, statementId: definition.declarationId });
  }
  for (const reference of index.references) {
    if (reference.declarationId) {
      add("reference", reference.range.from, reference.range.to, {
        kind: "modifier", name: reference.name, statementId: reference.declarationId
      });
    }
  }
};

/** Authored Group names are ordinary declarations. Expanded member sites
 * belong only to lowering and must not appear as references to descendants. */
const addMirrorCopyGroupOccurrences = (compiled: CompiledDslDocument, add: AddOccurrence) => {
  const namespace = compiled.sourceLexicalNamespace;
  if (!namespace) return;
  compiled.statements.forEach((statement, statementIndex) => {
    if (statement.kind !== "element" || statement.type !== "symmetricCopyLine") return;
    const input = statement.attrs.find(attribute => attribute.key === "baseLines");
    if (!input) return;
    const { expression } = parseGeometryArrayExpression(input.value);
    if (!expression || (expression.kind !== "literal" && expression.kind !== "reference")) return;
    const members = expression.kind === "literal" ? expression.members : [{ text: input.value, span: expression.span }];
    for (const member of members) {
      const span = { start: input.valueStart + member.span.start, end: input.valueStart + member.span.end };
      const reference = parseDslSourceReference(member.text);
      if (reference.kind !== "valid" || reference.reference.property || reference.reference.occurrenceIndex !== null) continue;
      const { path } = reference.reference;
      const resolved = resolveSourceLexicalPathSegments(namespace, statementIndex, path);
      const target = resolved.segments.length === path.segments.length ? resolved.segments.at(-1) : undefined;
      const analysis = namespace.geometryArraySemanticAnalysis;
      if (target?.kind === "typedDeclaration" && analysis?.valuesByStatementIndex.has(target.statementIndex)) {
        addQualifiedPathOccurrences(compiled, add, statementIndex, span, geometryArrayValueIdentity(compiled, target.statementId));
      }
    }
  });
};

const addPublicLayerSelectorOccurrences = (
  compiled: CompiledDslDocument, add: AddOccurrence, statementIndex: number,
  token: string, spanStart: number
) => {
  const namespace = compiled.sourceLexicalNamespace;
  const analysis = compiled.moduleSemanticAnalysis;
  const target = namespace && analysis && resolveDslPublicLayerVisibilityTarget(
    namespace, statementIndex, token, analysis, compiled.moduleRuntimeContext
  );
  if (!target) return;
  const { authored, member, proof } = target;
  const receiver = readDslReferencePathSegments(token, authored.pathRange.start, authored.pathRange.end);
  if (receiver.kind !== "valid" || receiver.segments.length !== proof.receiver.segments.length) return;
  proof.receiver.segments.forEach((declaration, i) => {
    const segment = receiver.segments[i]!;
    const identity: DslSemanticIdentity | null = declaration.kind === "moduleInstance"
      ? { kind: "module", target: { kind: "moduleInstance", statementId: declaration.statementId } }
      : declarationIdentity(compiled, declaration);
    addPhysicalOccurrence(add, compiled, statementIndex, {
      start: spanStart + segment.start, end: spanStart + segment.end
    }, identity, "reference");
  });
  addPhysicalOccurrence(add, compiled, statementIndex, {
    start: spanStart + member.nameRange.start, end: spanStart + member.nameRange.end
  }, { kind: "module", target: publicSlotTarget(proof.slot, proof.definition.statementId, proof.documentId) }, "reference");
};

const addPublicStyleColorOccurrences = (compiled: CompiledDslDocument, add: AddOccurrence) => {
  const namespace = compiled.sourceLexicalNamespace;
  const analysis = compiled.moduleSemanticAnalysis;
  if (!namespace || !analysis) return;
  compiled.statements.forEach((statement, statementIndex) => {
    if (statement.kind !== "modifierProperty") return;
    const ownerIndex = statement.enclosing?.statementIndex;
    if (ownerIndex === undefined || compiled.statements[ownerIndex]?.kind !== "modifierDefinition") return;
    const property = statement.property;
    const authored = modifierPublicColorReference(property.key, property.value);
    if (!authored) return;
    if (isModifierColorProperty(property.key)) {
      const record = resolveRecordStylePaint(property.key, property.value, namespace, ownerIndex, analysis, compiled.moduleRuntimeContext);
      if (record) {
        if (record.kind !== "fixed") return;
        const receiver = readDslReferencePathSegments(property.value, authored.receiver.pathRange.start, authored.receiver.pathRange.end);
        if (receiver.kind !== "valid" || receiver.segments.length !== record.segments.length) return;
        const addRecordSpan = (span: DslSpan, identity: DslSemanticIdentity | null) => addPhysicalOccurrence(
          add, compiled, statementIndex, { start: property.valueSpan.start + span.start, end: property.valueSpan.start + span.end },
          identity, "reference"
        );
        record.segments.forEach((declaration, index) => addRecordSpan(receiver.segments[index]!,
          declaration.statementId === record.receiver.statementId ? recordValueIdentityOccurrence(declaration.statementId)
            : declarationIdentity(compiled, declaration)));
        addRecordSpan(authored.member.nameRange, recordFieldIdentityOccurrence(record.field.identity));
        return;
      }
    }
    const palette = resolveSourceStylePaletteReceiver(namespace, ownerIndex, authored.receiver.path, analysis, compiled.moduleRuntimeContext);
    const proof = palette && resolveSourcePublicStyleColorConst(namespace, palette, authored.member.name);
    if (!proof || proof.backing.statement.kind !== "typedDeclaration" ||
        parseModifierConstLiteral(property.key, proof.backing.statement.initializer).kind !== "fixed") return;
    const { start, end } = authored.receiver.pathRange;
    const receiver = readDslReferencePathSegments(property.value, start, end);
    if (receiver.kind !== "valid" || receiver.segments.length !== proof.receiver.segments.length) return;
    const addSpan = (span: DslSpan, target: DslSemanticIdentity | null) => addPhysicalOccurrence(
      add, compiled, statementIndex, { start: property.valueSpan.start + span.start, end: property.valueSpan.start + span.end },
      target, "reference"
    );
    proof.receiver.segments.forEach((declaration, index) => addSpan(receiver.segments[index]!,
      declaration.kind === "moduleInstance"
        ? { kind: "module", target: { kind: "moduleInstance", statementId: declaration.statementId } }
        : declarationIdentity(compiled, declaration)));
    addSpan(authored.member.nameRange,
      { kind: "module", target: publicSlotTarget(proof.slot, proof.definition.statementId, proof.documentId) });
  });
};

const addSourceOutputOccurrences = (compiled: CompiledDslDocument, add: AddOccurrence) => {
  const namespace = compiled.sourceLexicalNamespace;
  if (!namespace) return;
  for (const [statementIndex, statement] of compiled.statements.entries()) {
    if (statement.kind === "layerDeclaration" && statement.configuration?.kind === "public" &&
        statement.nameSpan && statement.attrs.length) {
      addPublicLayerSelectorOccurrences(compiled, add, statementIndex, statement.configuration.reference, statement.nameSpan.start);
      continue;
    }
    if (statement.kind !== "layout" && statement.kind !== "print" && statement.kind !== "svg" && statement.kind !== "place") continue;
    const logical = compiled.spans.logicalStatementByRangeFrom.get(statement.documentRange.from);
    if (!logical) continue;
    for (const key of ["group", "origin", "layout"]) {
      const valueSpan = statement.payloadSpans[key];
      if (!valueSpan) continue;
      const token = logical.logicalText.slice(valueSpan.start, valueSpan.end);
      const parsed = parseDslSourceReference(token);
      if (parsed.kind !== "valid") continue;
      if (statement.kind === "place" && (key === "group" || key === "origin")) {
        const receiver = resolveSourceLexicalPath(namespace, statementIndex, parsed.reference.path, { authoredRolePath: true });
        if (receiver.kind === "resolved" && receiver.declaration.kind === "moduleInstance") {
          const statementId = receiver.declaration.statementId;
          const { pathRange } = parsed.reference;
          addQualifiedPathOccurrences(compiled, add, statementIndex, {
            start: valueSpan.start + pathRange.start, end: valueSpan.start + pathRange.end
          }, { kind: "module", target: { kind: "moduleInstance", statementId } }, true);
          const member = key === "origin" && parseDslAuthoredGeometryOperandReference(token)?.postfix?.[0];
          if (member && member.kind === "member" && !member.optional) {
            const pointId = compiled.moduleGeometryRuntime?.resolveRootAuthoredDrawableMember?.(
              statementIndex, parsed.reference.path, member.name);
            const origin = pointId ? compiled.moduleMaterialization?.originByRuntimeElementId.get(pointId) : undefined;
            const input=compiled.moduleGeometryRuntime?.resolveRootPointInputExport?.(statementIndex,parsed.reference.path,member.name);
            const exportedStatementId=input?.exportedStatementId??origin?.sourceStatementId;
            if (exportedStatementId) addPhysicalOccurrence(add, compiled, statementIndex, {
              start: valueSpan.start + member.nameRange.start, end: valueSpan.start + member.nameRange.end
            }, typedPublicSlotIdentity(compiled, {
              instanceStatementId: statementId, exportName: member.name, exportedStatementId
            }, "geometry"), "reference");
          }
          continue;
        }
      }
      if (namespace.namespaceTransition && statement.kind === "place" && key === "origin") {
        const ref = parseDslAuthoredGeometryOperandReference(token);
        const member = ref?.postfix?.[0];
        const statementId = compiled.statementMap?.statementIdByStatementIndex?.get(statementIndex);
        const placement = statementId ? sourcePlacementFor(compiled, statement, statementIndex, statementId)?.placement : undefined;
        if (ref && ref.postfix?.length === 1 && member?.kind === "member" && !member.optional &&
            placement?.geometrySetTarget && placement.origin.kind === "point") {
          const declaration = resolveAuthoredSourceGeometryDeclaration(namespace, statementIndex, ref.path, member.name);
          if (declaration && compiled.sourceElementsByStatementIndex.get(declaration.statementIndex)?.id === placement.origin.pointId) {
            addQualifiedPathOccurrences(compiled, add, statementIndex, {
              start: valueSpan.start + ref.pathRange.start, end: valueSpan.start + ref.pathRange.end
            }, null, true);
            addPhysicalOccurrence(add, compiled, statementIndex, {
              start: valueSpan.start + member.nameRange.start, end: valueSpan.start + member.nameRange.end
            }, semanticIdentityForModuleTarget(compiled, { kind: "moduleSource", statementId: declaration.statementId }), "reference");
            continue;
          }
        }
      }
      if (parsed.reference.property) continue;
      addQualifiedPathOccurrences(compiled, add, statementIndex, {
        start: valueSpan.start + parsed.reference.pathRange.start,
        end: valueSpan.start + parsed.reference.pathRange.end
      }, null);
    }
    if (statement.kind !== "print" && statement.kind !== "svg") continue;
    const layers = statement.attrs.find((attribute) => attribute.key === "layers");
    if (!layers) continue;
    const source = layers.value;
    const trimmed = source.trim();
    if (!trimmed.startsWith("[") || !trimmed.endsWith("]")) continue;
    const leading = source.length - source.trimStart().length;
    const valueStart = layers.valueStart + leading;
    const innerStart = 1;
    const innerEnd = trimmed.length - 1;
    const commas = scanDslNesting(trimmed, { start: innerStart, end: innerEnd }).topLevelCommas;
    const ranges: { start: number; end: number }[] = [];
    let rangeStart = innerStart;
    for (const comma of commas) {
      ranges.push({ start: rangeStart, end: comma });
      rangeStart = comma + 1;
    }
    if (rangeStart < innerEnd) ranges.push({ start: rangeStart, end: innerEnd });
    for (const range of ranges) {
      let start = range.start;
      let end = range.end;
      while (start < end && /\s/.test(trimmed[start]!)) start += 1;
      while (end > start && /\s/.test(trimmed[end - 1]!)) end -= 1;
      if (start === end) continue;
      const token = trimmed.slice(start, end);
      if (readDslPublicLayerVisibilityTarget(token)) {
        addPublicLayerSelectorOccurrences(compiled, add, statementIndex, token, valueStart + start);
        continue;
      }
      const parsed = parseDslSourceReference(token);
      if (parsed.kind !== "valid" || parsed.reference.property) continue;
      addQualifiedPathOccurrences(compiled, add, statementIndex, {
        start: valueStart + start + parsed.reference.pathRange.start,
        end: valueStart + start + parsed.reference.pathRange.end
      }, null, undefined, true);
    }
  }
};

const addTransformationOccurrences = (compiled: CompiledDslDocument, add: AddOccurrence) => {
  const recipes = compiled.transformationRecipes ?? compiled.document?.transformationRecipes ?? [];
  for (const [statementIndex, statement] of compiled.statements.entries()) {
    if (statement.kind !== "transformation") continue;
    const recipe = recipes.find((candidate) => candidate.sourceStatementIndex === statementIndex);
    if (!recipe) continue;

    let recipeTargetCursor = 0;
    for (const targetSyntax of statement.targets) {
      const targetIndex = recipe.targets.findIndex((candidate, index) => index >= recipeTargetCursor && candidate.source === targetSyntax.source);
      const target = targetIndex >= 0 ? recipe.targets[targetIndex] : undefined;
      if (!target) continue;
      recipeTargetCursor = targetIndex + 1;
      const ownerIdentity = elementIdentity(compiled, target.ownerId) ?? semanticIdentityForModuleTarget(compiled, {
        kind: "moduleSource",
        statementId: target.ownerId
      });
      const authored = (compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis)?.stagedRootScalarReferenceRoles
        ? parseDslAuthoredTransformationTarget(targetSyntax.source) : null;
      if (authored) {
        const relative = (span: { start: number; end: number }) =>
          ({ start: targetSyntax.span.start + span.start, end: targetSyntax.span.start + span.end });
        const selector = authored.postfix?.[0];
        const namespace = compiled.sourceLexicalNamespace;
        const lookup = selector?.kind === "member" && namespace
          ? resolveSourceLexicalPath(namespace, statementIndex, authored.path, { authoredRolePath: true }) : null;
        if (selector?.kind === "member" && lookup?.kind === "resolved" && lookup.declaration.kind === "moduleInstance") {
          const analysis = compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis;
          const instance = analysis?.instancesByStatementId.get(lookup.declaration.statementId);
          const definition = instance?.callee
            ? compiled.moduleRuntimeContext?.definitionFor(instance.callee.definitionIdentity)
              ?? analysis?.definitionsByStatementId.get(instance.callee.definitionStatementId)
            : undefined;
          const exported = definition?.exports.find((candidate) => candidate.kind === "geometry" && candidate.name === selector.name);
          const path = readDslReferencePathSegments(targetSyntax.source, authored.pathRange.start, authored.pathRange.end);
          const receiverSpan = path.kind === "valid" ? path.segments.at(-1) : undefined;
          if (!instance || !exported || !receiverSpan) continue;
          if (path.kind === "valid" && path.segments.length > 1) {
            addQualifiedPathOccurrences(compiled, add, statementIndex, relative({
              start: authored.pathRange.start, end: path.segments.at(-2)!.end
            }), null, true);
          }
          addPhysicalOccurrence(add, compiled, statementIndex, relative(receiverSpan), {
            kind: "module", target: { kind: "moduleInstance", statementId: instance.statementId }
          }, "reference");
          addPhysicalOccurrence(add, compiled, statementIndex, relative(selector.nameRange),
            exported.sourceSlot ? typedPublicSlotIdentity(compiled, {
              instanceStatementId: instance.statementId, exportName: selector.name,
              exportedStatementId: exported.exportedStatementId, exportedIdentity: exported.exportedIdentity
            }, "geometry") : semanticIdentityForModuleTarget(compiled, { kind: "moduleSource",
              statementId: exported.exportedStatementId, documentId: definition?.documentId }), "reference");
        } else {
          addQualifiedPathOccurrences(compiled, add, statementIndex, relative(authored.pathRange),
            selector?.kind === "member" ? null : ownerIdentity, true);
          if (selector?.kind === "member") addPhysicalOccurrence(add, compiled, statementIndex,
            relative(selector.nameRange), ownerIdentity, "reference");
        }
        continue;
      }

      const parsed = parseDslSourceReference(targetSyntax.source);
      if (parsed.kind === "valid") {
        const moduleInstanceLookup = parsed.reference.path.segments.length === 2 && compiled.sourceLexicalNamespace
          ? resolveSourceLexicalDeclaration(compiled.sourceLexicalNamespace, statementIndex, parsed.reference.path.segments[0]!)
          : null;
        const moduleInstance = moduleInstanceLookup?.kind === "resolved" && moduleInstanceLookup.declaration.kind === "moduleInstance"
          ? compiled.moduleSemanticAnalysis?.instancesByStatementId.get(moduleInstanceLookup.declaration.statementId)
          : undefined;
        const definition = moduleInstance?.callee
          ? compiled.moduleRuntimeContext?.definitionFor(moduleInstance.callee.definitionIdentity)
            ?? compiled.moduleSemanticAnalysis?.definitionsByStatementId.get(moduleInstance.callee.definitionStatementId)
          : undefined;
        const exported = definition?.exports.find((candidate) => candidate.kind === "geometry" && candidate.name === parsed.reference.path.segments[1]);
        const physical = physicalRange(compiled, statementIndex, targetSyntax.span);
        const ranges = physical
          ? readDslReferencePathSegments(compiled.spans.sourceMap.source, physical.from, physical.to)
          : null;
        if (moduleInstance && exported && ranges?.kind === "valid" && ranges.segments.length === 2) {
          const instanceRange = ranges.segments[0];
          const memberRange = ranges.segments[1];
          if (instanceRange) add("reference", instanceRange.start, instanceRange.end, {
            kind: "module",
            target: { kind: "moduleInstance", statementId: moduleInstance.statementId }
          });
          if (memberRange) add("reference", memberRange.start, memberRange.end,
            exported.sourceSlot ? typedPublicSlotIdentity(compiled, {
              instanceStatementId: moduleInstance.statementId, exportName: exported.name,
              exportedStatementId: exported.exportedStatementId, exportedIdentity: exported.exportedIdentity
            }, "geometry") : semanticIdentityForModuleTarget(compiled, {
              kind: "moduleSource", statementId: exported.exportedStatementId
            }));
        } else {
          addQualifiedPathOccurrences(
            compiled,
            add,
            statementIndex,
            {
              start: targetSyntax.span.start + parsed.reference.pathRange.start,
              end: targetSyntax.span.start + parsed.reference.pathRange.end
            },
            ownerIdentity
          );
        }
      }
    }
  }
};

/** Build exact, compiler-resolved declaration/reference occurrences in source order. */
export const createDslSemanticOccurrenceIndex = (
  compiled: CompiledDslDocument,
  bindingAnalysis: BindingAnalysis | undefined = compiled.bindingAnalysis
): DslSemanticOccurrenceIndex => {
  const byKey = new Map<string, DslSemanticOccurrence>();
  const add: AddOccurrence = (kind, from, to, identity) => {
    if (!identity || !Number.isInteger(from) || !Number.isInteger(to) || from < 0 || from >= to) return;
    if (identity.kind === "module") {
      const target = canonicalModuleSemanticTarget(compiled, identity.target);
      if (target !== identity.target) {
        identity = semanticIdentityForModuleTarget(compiled, target);
        if (!identity) return;
      }
    }
    // Some compiler roles report the proved full ::Name operand, others
    // report its terminal identifier. The definition-root marker carries no
    // declaration identity, so all shared consumers own the same name span.
    if (kind === "reference") {
      const text = compiled.spans.sourceMap.source.slice(from, to);
      if (text.startsWith("::")) {
        const path = readDslReferencePathSegments(text);
        const terminal = path.kind === "valid" && path.segments.length === 1 ? path.segments[0] : undefined;
        if (terminal?.start === 2 && terminal.end === text.length) from += terminal.start;
      }
    }
    const key = `${dslSemanticIdentityKey(identity)}:${from}:${to}`;
    const current = byKey.get(key);
    if (!current || (kind === "declaration" && current.kind === "reference")) {
      byKey.set(key, { from, to, kind, identity });
    }
  };

  const addQualifiedPath = (
    statementIndex: number,
    nameSpan: { start: number; end: number },
    finalTarget: DslSemanticIdentity | null
  ) => addQualifiedPathOccurrences(compiled, add, statementIndex, nameSpan, finalTarget);

  const matchSitesByStatement=new Map<number,Map<number,AuthoredOptionalMatchBinding>>();
  const conflictingMatchOwners=new Set<number>();
  const matchBinderAliasesByStatement=new Map<number,Map<number,Set<string>>>();
  const collectMatch=(index:number,site:AuthoredOptionalMatchBinding)=>{
    const declaration=physicalRange(compiled,index,site.declarationSpan);
    const refs=site.referenceSpans.map(span=>physicalRange(compiled,index,span));
    const text=compiled.spans.sourceMap.source;
    if(!declaration||text.slice(declaration.from,declaration.to)!==site.name||refs.some(r=>!r||text.slice(r.from,r.to)!==site.name))return;
    const rows=matchSitesByStatement.get(index)??new Map<number,AuthoredOptionalMatchBinding>();
    if(site.binderId){
      const aliases=matchBinderAliasesByStatement.get(index)??new Map<number,Set<string>>();
      const ids=aliases.get(site.declarationSpan.start)??new Set<string>();
      ids.add(site.binderId);aliases.set(site.declarationSpan.start,ids);matchBinderAliasesByStatement.set(index,aliases);
    }
    const prior=rows.get(site.declarationSpan.start);
    if(!prior)rows.set(site.declarationSpan.start,site);
    else if(prior.name===site.name&&prior.declarationSpan.end===site.declarationSpan.end&&
      prior.bodySpan.start===site.bodySpan.start&&prior.bodySpan.end===site.bodySpan.end){
      const uses=new Map([...prior.referenceSpans,...site.referenceSpans].map(span=>[span.start+":"+span.end,span]));
      rows.set(site.declarationSpan.start,{...prior,...(site.binderId?{binderId:site.binderId}:{}),referenceSpans:[...uses.values()]});
    }else conflictingMatchOwners.add(index);
    matchSitesByStatement.set(index,rows);
  };
  addTypedOccurrences(compiled, bindingAnalysis, add, addQualifiedPath,collectMatch);
  addConstructionInputReceiverOccurrences(compiled, add);
  const namespace = compiled.sourceLexicalNamespace;
  if (namespace) {
    const addStaticNameReferences = (statementIndex: number, references: NonNullable<import("../scalars/textTemplate").TextTemplateAst["staticNameReferences"]>) => {
      for (const reference of references) {
        const physical = physicalRange(compiled, statementIndex, reference.nameSpan);
        const text = physical && compiled.spans.sourceMap.source.slice(physical.from, physical.to);
        if (!text || text !== reference.name) continue;
        const lookup = resolveSourceLexicalPath(namespace, statementIndex, parseDslReferenceToken(text), { authoredRolePath: true });
        if (lookup.kind !== "resolved" || lookup.declaration.statementId !== reference.statementId) continue;
        const bindingId = bindingIdForStableStatementId(reference.statementId);
        const identity = bindingAnalysis?.catalog.bindingsById.has(bindingId)
          ? { kind: "typed", bindingId } as const
          : declarationIdentity(compiled, lookup.declaration);
        addQualifiedPathOccurrences(compiled, add, statementIndex, reference.nameSpan, identity, true);
      }
    };
    for (const [occurrenceKey, value] of compiled.propertyBindings ?? []) {
      const position = parsePropertyBindingOccurrenceKey(occurrenceKey);
      if (position && value.kind === "expression" && value.staticNameReferences) {
        addStaticNameReferences(position.statementIndex, value.staticNameReferences);
      }
    }
    for (const [statementIndex, references] of compiled.staticNameReferencesByStatementIndex ?? []) {
      addStaticNameReferences(statementIndex, references);
    }
    for (const [occurrenceKey, template] of compiled.textTemplates ?? []) {
      const position = parsePropertyBindingOccurrenceKey(occurrenceKey);
      if (position && template.staticNameReferences) addStaticNameReferences(position.statementIndex, template.staticNameReferences);
    }
  }
  addImmutableCarryOccurrences(compiled, add);
  addRecordOccurrences(compiled, add);
  addSyntheticRecordFieldOccurrences(compiled, add);
  addRootDeclarations(compiled, add);
  addSewingOccurrences(compiled, d => declarationIdentity(compiled, d), (index, span, identity, declaration) =>
    addPhysicalOccurrence(add, compiled, index, span, identity, declaration ? "declaration" : "reference"));
  addGeometrySetOccurrences(compiled, add);
  const capturedMatchUses = new Map<number,Array<{binderId:string;name:string;span:DslSpan}>>();
  addModuleOccurrences(compiled, add,collectMatch,(index,binderId,name,span)=>{
    const uses=capturedMatchUses.get(index)??[];uses.push({binderId,name,span});capturedMatchUses.set(index,uses);
  });
  for(const [index,uses] of capturedMatchUses){
    const sites=matchSitesByStatement.get(index);
    if(!sites)continue;
    for(const use of uses){
      const owner=[...sites.values()].filter(site=>matchBinderAliasesByStatement.get(index)?.get(site.declarationSpan.start)?.has(use.binderId)&&site.name===use.name&&
        site.bodySpan.start<=use.span.start&&use.span.end<=site.bodySpan.end);
      if(owner.length===1)collectMatch(index,{...owner[0]!,referenceSpans:[use.span]});
    }
  }
  const authoredStatementOwner=(index:number):string|undefined=>{
    const direct=compiled.statementMap?.statementIdByStatementIndex?.get(index);
    if(direct)return direct;
    const statement=compiled.statements[index];
    if(statement?.kind==="recordComputedField"){
      const parent=statement.enclosing?.statementIndex;
      const definition=parent===undefined?undefined:compiled.sourceLexicalNamespace?.recordSemanticAnalysis?.definitionsByStatementIndex.get(parent);
      const fields=definition?.computedFields?.filter(field=>field.source===statement)??[];
      if(definition&&fields.length===1)return encodeIdentityTuple(["computed-record-field",definition.statementId,String(fields[0]!.fieldIndex)]);
    }
    if(statement?.kind==="next"){
      let enclosing=statement.enclosing?.statementIndex;
      while(enclosing!==undefined){
        const owner=compiled.statements[enclosing];
        if(owner?.kind==="element"&&owner.type==="forGroup"){
          const carries=compiled.sourceLexicalNamespace?.carryDeclarations.filter(row=>row.statementIndex===enclosing&&row.name===statement.name)??[];
          if(carries.length===1)return encodeIdentityTuple(["carry-next",carries[0]!.statementId]);
          return undefined;
        }
        enclosing=owner?.enclosing?.statementIndex;
      }
    }
    return undefined;
  };
  const localMatchBindersById=new Map<BindingId,{statementId:string;ordinal:number;name:string;declaration:DslSemanticRange}>();
  for(const [statementIndex,rows] of matchSitesByStatement){
    // Conflicting receipts must not yield an apparently stable ordinal.
    if(conflictingMatchOwners.has(statementIndex))continue;
    const statementId=authoredStatementOwner(statementIndex);
    if(!statementId)continue;
    // Physical position orders the slots inside the current authored owner;
    // identity uses the reconciled statement and structural ordinal, not
    // the runtime binder's span-based ID.
    for(const [ordinal,site] of [...rows.values()].sort((a,b)=>a.declarationSpan.start-b.declarationSpan.start).entries()){
      const declaration=physicalRange(compiled,statementIndex,site.declarationSpan);
      const refs=site.referenceSpans.map(span=>physicalRange(compiled,statementIndex,span));
      const text=compiled.spans.sourceMap.source;
      if(!declaration||text.slice(declaration.from,declaration.to)!==site.name||
        refs.some(range=>!range||text.slice(range.from,range.to)!==site.name))continue;
      const bindingId=authoredMatchBinderIdentity(statementId,ordinal);
      const identity={kind:"typed" as const,bindingId};
      localMatchBindersById.set(bindingId,{statementId,ordinal,name:site.name,declaration});
      add("declaration",declaration.from,declaration.to,identity);
      // A detached but compiler-owned inline expression may also publish
      // its transient runtime binder slot. Once the exact authored arm
      // proves this token, canonicalize that same span to the Source binder
      // rather than presenting two competing definitions.
      const aliases=matchBinderAliasesByStatement.get(statementIndex)?.get(site.declarationSpan.start);
      for(const range of refs)if(range){
        for(const alias of aliases??[]){
          if(alias!==bindingId)byKey.delete(`${dslSemanticIdentityKey({kind:"typed",bindingId:alias})}:${range.from}:${range.to}`);
        }
        add("reference",range.from,range.to,identity);
      }
    }
  }
  addGeometryArrayOccurrences(compiled, add);
  addGeometryArrayConsumerOccurrences(compiled, add);
  for (const membership of compiled.sourceLexicalNamespace?.layerMembershipsByStatementIndex.values() ?? []) {
    const span = membership.referenceSpan;
    const declaration = compiled.sourceLexicalNamespace?.layerDeclarations.find(item => item.statementId === membership.layerIdentity);
    if (!span || !declaration) continue;
    const statement = compiled.statements[membership.statementIndex];
    const logical = statement && compiled.spans.logicalStatementByRangeFrom.get(statement.documentRange.from);
    const token = logical && parseDslSourceReference(logical.logicalText.slice(span.start, span.end));
    if (token?.kind !== "valid") continue;
    addPhysicalOccurrence(add, compiled, membership.statementIndex, { start: span.start + token.reference.pathRange.start, end: span.start + token.reference.pathRange.end }, { kind: "source", statementId: declaration.statementId }, "reference");
  }
  for (const [statementIndex, value] of compiled.document?.sourceLayerVisibilityValues ?? []) {
    const span = compiled.statements[statementIndex]?.payloadSpans.visible;
    if (!span || value.kind === "literal") continue;
    if (value.kind === "binding") {
      addQualifiedPathOccurrences(compiled, add, statementIndex, span, { kind: "typed", bindingId: value.bindingId });
    } else if (value.kind === "moduleLocal") {
      addQualifiedPathOccurrences(compiled, add, statementIndex, span, semanticIdentityForModuleTarget(compiled, {
        kind: "moduleSource", statementId: value.statementId
      }));
    } else {
      addPhysicalOccurrence(add, compiled, statementIndex, span, semanticIdentityForModuleTarget(compiled, {
        kind: "moduleParameter", slot: value.slot
      }), "reference");
    }
  }
  addSourceOutputOccurrences(compiled, add);
  addPublicStyleColorOccurrences(compiled, add);
  addTransformationOccurrences(compiled, add);
  addDrawingModifierOccurrences(compiled, add);
  addMirrorCopyGroupOccurrences(compiled, add);

  const occurrences = [...byKey.values()].sort((left, right) =>
    left.from - right.from || left.to - right.to || (left.kind === "declaration" ? -1 : 1) ||
    dslSemanticIdentityKey(left.identity).localeCompare(dslSemanticIdentityKey(right.identity))
  );
  const declarationsByIdentity = new Map<string, DslSemanticRange[]>();
  for (const occurrence of occurrences) {
    if (occurrence.kind !== "declaration") continue;
    const declarations = declarationsByIdentity.get(dslSemanticIdentityKey(occurrence.identity)) ?? [];
    if (!declarations.some((range) => range.from === occurrence.from && range.to === occurrence.to)) {
      declarations.push({ from: occurrence.from, to: occurrence.to });
      declarationsByIdentity.set(dslSemanticIdentityKey(occurrence.identity), declarations);
    }
  }
  return { occurrences, declarationsByIdentity, ...(localMatchBindersById.size?{localMatchBindersById}:{}) };
};

const shortestOccurrencesAt = (
  index: DslSemanticOccurrenceIndex,
  position: number,
  caretSourceLength?: number
): readonly DslSemanticOccurrence[] => {
  // Mouse Hover and internal replay retain their established occurrence lookup.
  const hits = caretSourceLength === undefined
    ? index.occurrences.filter((occurrence) => occurrence.from <= position && position <= occurrence.to)
    : preferredDslCaretHits(index.occurrences, occurrence => occurrence, position, caretSourceLength);
  const matches = hits.sort((left, right) => (left.to - left.from) - (right.to - right.from) || left.from - right.from || left.to - right.to);
  if (matches.length === 0) return [];
  const shortest = matches[0]!.to - matches[0]!.from;
  return matches.filter((occurrence) => occurrence.to - occurrence.from === shortest);
};

const uniqueOccurrence = (matches: readonly DslSemanticOccurrence[]): DslSemanticOccurrence | null => {
  const identities = new Set(matches.map((occurrence) => dslSemanticIdentityKey(occurrence.identity)));
  return identities.size === 1 ? matches[0]! : null;
};

export const dslSemanticOccurrenceAt = (
  index: DslSemanticOccurrenceIndex,
  position: number,
  caretSourceLength?: number
): DslSemanticOccurrence | null => uniqueOccurrence(shortestOccurrencesAt(index, position, caretSourceLength));

/** Navigate from a shared shorthand token using the independently resolved
 * caller occurrence. Keep the label occurrence indexed for parameter queries. */
export const dslSemanticReferenceOccurrenceAt = (
  compiled: CompiledDslDocument,
  index: DslSemanticOccurrenceIndex,
  position: number,
  caretSourceLength?: number
): DslSemanticOccurrence | null => {
  const matches = shortestOccurrencesAt(index, position, caretSourceLength);
  for (const occurrence of matches) {
    if (occurrence.kind !== "declaration" || occurrence.identity.kind !== "module" ||
        occurrence.identity.target.kind !== "moduleExportSlot") continue;
    const slot = moduleExportShorthandSlotAt(compiled, occurrence.from, occurrence.to);
    if (!slot || moduleSemanticTargetKey(slot) !== moduleSemanticTargetKey(occurrence.identity.target)) continue;
    const tableIndex = statementIndexForId(compiled, slot.statementId);
    const table = tableIndex === undefined ? undefined : compiled.statements[tableIndex];
    const entry = table?.kind === "moduleExportBlock" ? table.entries[slot.entryIndex] : undefined;
    if (entry?.directConstSpan) {
      const analysis = compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis;
      const sourceSlot = analysis?.definitions.find(definition => definition.statementId === slot.moduleStatementId)
        ?.sourceExportEntries?.find(candidate => candidate.blockStatementId === slot.statementId && candidate.entryIndex === slot.entryIndex);
      const backingIndex = sourceSlot && statementIndexForId(compiled, sourceSlot.targetStatementId);
      const declaration = backingIndex === undefined ? undefined : compiled.statements[backingIndex];
      const range = declaration?.namePhysicalSpan?.segments[0];
      if (!sourceSlot || declaration?.kind !== "typedDeclaration" || !declaration.directModuleExportConst ||
          range?.from !== occurrence.from || range.to !== occurrence.to || matches.length !== 2) return null;
      return uniqueOccurrence(matches.filter(candidate => {
        const identity = candidate.identity;
        return candidate.kind === "declaration" && candidate.from === occurrence.from && candidate.to === occurrence.to &&
          (identity.kind === "module" && identity.target.kind === "moduleSource" && identity.target.statementId === sourceSlot.targetStatementId ||
           identity.kind === "recordValue" && identity.statementId === sourceSlot.targetStatementId);
      }));
    }
    return uniqueOccurrence(matches.filter(candidate => candidate.kind === "reference" &&
      candidate.from === occurrence.from && candidate.to === occurrence.to &&
      dslSemanticIdentityKey(candidate.identity) !== dslSemanticIdentityKey(occurrence.identity)));
  }
  for (const occurrence of matches) {
    if (occurrence.kind !== "reference" || occurrence.identity.kind !== "module" ||
      occurrence.identity.target.kind !== "moduleParameter") continue;
    const label = moduleShorthandParameterTargetAt(compiled, occurrence.from, occurrence.to);
    const labelKey = moduleSemanticTargetKey(occurrence.identity.target);
    if (!label || labelKey !== moduleSemanticTargetKey(label)) continue;
    return uniqueOccurrence(matches.filter((candidate) =>
      candidate.kind === "reference" && candidate.from === occurrence.from && candidate.to === occurrence.to &&
      dslSemanticIdentityKey(candidate.identity) !== dslSemanticIdentityKey(occurrence.identity)
    ));
  }
  return uniqueOccurrence(matches);
};

export const dslSemanticDeclarationRange = (
  index: DslSemanticOccurrenceIndex,
  identity: DslSemanticIdentity
): DslSemanticRange | null => {
  const declarations = index.declarationsByIdentity.get(dslSemanticIdentityKey(identity)) ?? [];
  return declarations.length === 1 ? declarations[0]! : null;
};

export type DslSemanticOccurrenceSetResult =
  | { status: "ready"; declaration: DslSemanticRange; occurrences: readonly DslSemanticOccurrence[] }
  | { status: "missing" | "ambiguous" };

/** One canonical declaration and its occurrence set. The compiler index is
 * the owner; a second per-command token scan must not silently omit a reader. */
export const dslSemanticOccurrenceSet = (
  index: DslSemanticOccurrenceIndex, identity: DslSemanticIdentity
): DslSemanticOccurrenceSetResult => {
  const key = dslSemanticIdentityKey(identity);
  const occurrences = index.occurrences.filter(occurrence => dslSemanticIdentityKey(occurrence.identity) === key)
    .sort((a, b) => a.from - b.from || a.to - b.to);
  const declarations = occurrences.filter(occurrence => occurrence.kind === "declaration");
  const indexed = index.declarationsByIdentity.get(key) ?? [];
  if (!declarations.length || !indexed.length) return { status: "missing" };
  if (declarations.length !== 1 || indexed.length !== 1 || indexed[0]!.from !== declarations[0]!.from ||
      indexed[0]!.to !== declarations[0]!.to || occurrences.some((occurrence, i) =>
        !Number.isSafeInteger(occurrence.from) || !Number.isSafeInteger(occurrence.to) ||
        occurrence.from < 0 || occurrence.to <= occurrence.from ||
        (i > 0 && occurrences[i - 1]!.to > occurrence.from))) return { status: "ambiguous" };
  return { status: "ready", declaration: { ...indexed[0]! }, occurrences };
};

/** Read-only occurrence projection of an immutable saved Module source in
 * the already analyzed graph. Borrow exact parser and semantic products;
 * never concatenate sources, re-resolve names, or manufacture runtime IDs. */
export const savedModuleOccurrenceSourceView=(
  context:NonNullable<CompiledDslDocument["moduleRuntimeContext"]>,
  documentId:import("../document/multiDocumentPrimitives").DocumentId
):{compiled:CompiledDslDocument;source:{normalizedSource:string;sourceRevision:number};index:DslSemanticOccurrenceIndex}|null=>{
  if(!context.valid||context.analysis.graph!==context.graph||documentId===context.rootDocumentId)return null;
  const document=context.documentFor(documentId),artifact=context.graph.nodes.get(documentId)?.artifact;
  if(!document||!artifact||artifact.source!==document.source||artifact.source.kind!=="dependency-saved"||
    !artifact.syntaxValid||context.graph.dependencyFingerprints.get(documentId)!==artifact.source.savedSourceFingerprint||
    artifact.parsed.sourceMap.source!==artifact.source.normalizedSource||
    artifact.parsed.statements!==document.statements||
    document.statementMap.statementIdByStatementIndex?.size!==artifact.statementIdByStatementIndex.size||
    [...artifact.statementIdByStatementIndex].some(([index,id])=>document.statementMap.statementIdByStatementIndex?.get(index)!==id)||
    context.analysisFor(documentId)!==document.moduleSemanticAnalysis)return null;
  const parsed=artifact.parsed;
  const compiled:CompiledDslDocument={
    document:null,majorVersion:1,statements:parsed.statements,statementMap:document.statementMap,
    sourceLines:artifact.source.normalizedSource.split("\n"),diagnostics:parsed.diagnostics,
    spans:{sourceMap:parsed.sourceMap,logicalStatementByRangeFrom:parsed.logicalStatementByRangeFrom},
    sourceElementsByStatementIndex:new Map(),moduleSemanticAnalysis:document.moduleSemanticAnalysis,
    sourceLexicalNamespace:document.sourceLexicalNamespace,moduleRuntimeContext:context,
    namespaceTransition:parsed.namespaceTransition,stagedRootScalarReferenceRoles:document.moduleSemanticAnalysis.stagedRootScalarReferenceRoles
  };
  return {compiled,source:{normalizedSource:artifact.source.normalizedSource,sourceRevision:parsed.sourceRevision},index:createDslSemanticOccurrenceIndex(compiled)};
};
