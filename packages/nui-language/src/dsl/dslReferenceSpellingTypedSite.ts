import { scalarPublicSlotBackingMatches } from "./moduleDirectParameterExport";
import { sourceOperationGraphRootForSnapshot,sourceOperationGraphDocument } from "../document/sourceOperationAuthority";
import { proveGraphArgumentCallee, proveModuleInstance, proveModuleScalarExportIdentity } from "./dslModuleScalarSourceProof";
import type { GeometryInputTarget } from "../types/geometry";
import type { ScalarProgramCollection } from "../scalars/scalarProgram";
import type { DslArraySemanticValue, GeometryArraySemanticValue } from "./geometryArraySemantics";
import { dslRequiredValueTypeOf } from "./dslValueTypes";
import { collectionLengthForValueId, collectionSelectionUpperBoundForValueId, collectionValueSemanticForStatement } from "./geometryArraySemanticAnalysis";
import { recordComputedReceiverKeyFor, recordDefaultKeyFor, recordFieldCollectionValueIdFor, recordFieldContentsIdForOrdinal, recordScalarBindingIdForPath, recordValueCollectionIdFor } from "../scalars/recordScalarLowering";
import type { DocumentId } from "../document/multiDocumentPrimitives";
import { geometryValueOccurrenceKey } from "../model/geometryValueOccurrence";
import { scalarExpressionChildren,projectAuthoredRecordFieldCollectionIndex,type ScalarExpressionAst,type ScalarReferenceNode } from "../scalars/expressionAst";
import { moduleCollectionValueIdFor, moduleRecordScalarBindingIdForPath } from "../scalars/moduleScalarRuntime";
import { bindingIdForStableStatementId } from "../scalars/bindingCatalog";
import { immutableCarryCollectionValueId } from "../scalars/immutableCarryIdentity";
import { getBuiltinFunctionDefinition } from "../scalars/builtinFunctions";
import { resolveCurrentBindingReference, type BindingReferenceSite } from "../scalars/bindingResolution";
import { afterStatement, beforeStatement, readBindingVersionAtPosition } from "../scalars/bindingVersions";
import { attributeValueSpan, transformationNumericInputs } from "../scalars/numericBindingCompiler";
import { propertyBindingOccurrenceKey } from "../scalars/propertyBindingCompiler";
import { inheritedCallLocalArgument, type TypedScalarCallExpressionNode, type TypedScalarExpression, type TypedScalarReferenceNode, type TypedScalarCollectionIndexNode, type TypedScalarGeometryPropertyReferenceNode } from "../scalars/typedExpressionAst";
import { classifyDslCaretHit, selectDslCaretTarget } from "./dslCaretTarget";
import { constructionFor, isGeometryDeclarationCategory } from "./dslConstructions";
import { authoredConstructionInputArgument, authoredConstructionInputInterface, constructionInputMetadata } from "./dslConstructionInputMetadata";
import { isRootNumericConstructionInputBinding, numericConstructionInputBindingIdFor } from "./rootNumericConstructionInputs";
import { isModuleShorthandArgument } from "./dslModuleParser";
import { exactPhysicalSpan } from "./dslDiagnosticSpan";
import { transformationPrefixName } from "./transformationRecipes";
import type { CompiledDslDocument } from "./dslDocument";
import { layoutScaleAttrKey, placeAtAttrKey, placeNumericAttrKeys, printOverlapAttrKey, svgMarginAttrKey } from "./dslPrintLayoutAttributes";
import { coordinateComponent } from "./dslParameterSpanScanner";
import { authoredGeometryConstructionAt, authoredGeometryValueReferenceAt, generatedPartSourceValuesForSpelling, geometrySpellingProgramAtBranch, pointOffsetSpellingSiteAt, referenceSpellingGroupPath, rootGeometrySpellingEndpoint } from "./dslReferenceSpellingSite";
import { orderedProductFor, sourcePlacementFor } from "./dslSourceOutputProducts";
import { resolveLocalReferenceNameDeclaration } from "./dslReferenceNameSemantics";
import { formatDslReferencePath, parseDslAuthoredGeometryOperandReference, parseDslAuthoredTransformationTarget, parseDslSourceReference, readDslReferencePathSegments, type DslReferencePath } from "./dslReferenceTokens";
import type { DslSpan, DslStatement } from "./dslTypes";
import type { GeometryValueProgramNode } from "./moduleGeometryValueProgram";
import { documentRecordTypeIdentity, readableRecordFields, resolveRecordMember } from "./recordSemanticAnalysis";
import { physicalToLogicalOffset, type SourceSnapshot } from "./logicalStatementSourceMap";
import { resolveParameterTargetAt } from "./dslParameterSpans";
import { isModuleGeometryInterfaceAssignable } from "./moduleGeometryInterfaces";
import { moduleOwnerIndexOf } from "./moduleSemanticAnalysis";
import { resolveModuleLexicalPath } from "./moduleLexicalResolution";
import { isInlineGeometryOperand } from "./moduleSemanticTypes";
import type { ModuleBodyStatementSemantic, ModuleDefinitionSemantic, ModuleGeometryConstructionSemantic, ModuleRecordValueExpressionSemantic, ModuleScalarExpressionSemantic } from "./moduleSemanticTypes";
import { resolveSourceGeneratedPart, resolveSourceLexicalPath, resolveSourceLexicalPathSegments, resolveSourcePublicModuleMemberReceiver, sameSourceLexicalDeclaration, sourceDeclarationMatchesPhysicalOwner, staticSourceOwnerForStatement, type SourceLexicalDeclaration } from "./sourceLexicalNamespaceIndex";

const sameSpan = (a: DslSpan, b: DslSpan): boolean => a.start === b.start && a.end === b.end;

type SpellingNode = TypedScalarReferenceNode | TypedScalarCollectionIndexNode | TypedScalarGeometryPropertyReferenceNode;
const nameAndSpan = (node: SpellingNode) => node.kind === "geometryProperty"
  ? { name: node.elementName, nameSpan: node.elementNameSpan }
  : { name: node.name, nameSpan: node.nameSpan };

type LocalBinder = { name: string; parent: LocalBinder | null };
const shadows = (binder: LocalBinder | null, candidate: string): boolean => {
  for (; binder; binder = binder.parent) if (binder.name === candidate) return true;
  return false;
};

/** One traversal contract for typed occurrences: inherited call-local
 * expressions do not own physical tokens, and optional-arm binders are
 * active only inside their own arm. Callers prune to a selected span. */
const typedChildren = (
  node: TypedScalarExpression, binder: LocalBinder | null,
  visit: (node: TypedScalarExpression, binder: LocalBinder | null) => void
): void => {
  switch (node.kind) {
    case "unary": visit(node.operand, binder); break;
    case "binary": visit(node.left, binder); visit(node.right, binder); break;
    case "group":
      if (!node[inheritedCallLocalArgument]) visit(node.expression, binder);
      break;
    case "call":
      for (const arg of node.args) if (arg.kind === "scalar") visit(arg.expression, binder);
      break;
    case "valueIf":
      visit(node.condition, binder); visit(node.thenBranch, binder); visit(node.elseBranch, binder);
      break;
    case "valueMatch":
      visit(node.scrutinee, binder);
      for (const arm of node.arms) {
        visit(arm.expression, arm.binder && arm.binderId ? { name: arm.binder, parent: binder } : binder);
      }
      break;
    case "collectionIndex": if (node.collectionSelection) visit(node.collectionSelection.index, binder); visit(node.index, binder); break;
  }
};

const findTypedSpellingNode = <Node extends TypedScalarExpression>(
  ast: TypedScalarExpression, within: DslSpan, matches: (node: TypedScalarExpression) => node is Node
): { node: Node; binder: LocalBinder | null } | null => {
  const find = (node: TypedScalarExpression, binder: LocalBinder | null): ReturnType<typeof findTypedSpellingNode<Node>> => {
    if (node.span.start > within.start || node.span.end < within.end) return null;
    let selected: ReturnType<typeof findTypedSpellingNode<Node>> = null;
    typedChildren(node, binder, (child, scope) => { selected ??= find(child, scope); });
    return selected ?? (matches(node) ? { node, binder } : null);
  };
  return find(ast, null);
};

const scalarSite = (
  source: SourceSnapshot, compiled: CompiledDslDocument, useIndex: number, caret: number,
  ast: TypedScalarExpression, offset = 0, initialBinder: LocalBinder | null = null
) => {
  const use = compiled.statements[useIndex]!;
  const length = source.normalizedSource.length;
  const hits: { node: SpellingNode; span: { from: number; to: number }; binder: LocalBinder | null }[] = [];
  const project = (span: DslSpan) => exactPhysicalSpan(compiled.spans, use, { start: span.start + offset, end: span.end + offset });
  const hit = (span: DslSpan) => {
    const physical = project(span);
    if (physical?.sourceRevision !== source.sourceRevision || physical.segments.length !== 1) return null;
    const range = physical.segments[0]!;
    return classifyDslCaretHit(range, caret, length) !== "none" ? range : null;
  };
  const visit = (node: TypedScalarExpression, binder: LocalBinder | null): void => {
    // A multiline ancestor can straddle gaps; the final token must project
    // to one exact fragment, but its enclosing AST need not.
    const physical = project(node.span);
    if (physical?.sourceRevision !== source.sourceRevision ||
        !physical.segments.some(segment => classifyDslCaretHit(segment, caret, length) !== "none")) return;
    if (node.kind === "reference" || node.kind === "collectionIndex" || node.kind === "geometryProperty") {
      const { name, nameSpan } = nameAndSpan(node);
      const span = hit(nameSpan);
      if (span && source.normalizedSource.slice(span.from, span.to) === name) hits.push({ node, span, binder });
    }
    typedChildren(node, binder, visit);
  };
  visit(ast, initialBinder);
  return selectDslCaretTarget(hits, caret, length);
};

type Selected = NonNullable<ReturnType<typeof scalarSite>>;
type ScalarOccurrence = {
  selected: Selected;
  nameSpan: DslSpan;
  sourceExpression?: ModuleScalarExpressionSemantic;
  resolutionSite: BindingReferenceSite;
  ownerSite: Parameters<typeof resolveCurrentBindingReference>[3];
  sourceOrder: number;
};

const slotIndexAt = <T extends { span: DslSpan }>(
  entries: readonly T[], compiled: CompiledDslDocument, use: DslStatement, caret: number
): number | undefined => {
  // Both published carriers are in authored source order. Only the selected
  // slot/hole is inspected; the array is not an occurrence inventory.
  let low = 0;
  let high = entries.length;
  while (low < high) {
    const mid = low + Math.floor((high - low) / 2);
    const from = exactPhysicalSpan(compiled.spans, use, entries[mid]!.span)?.segments[0]?.from;
    if (from === undefined) return undefined;
    if (from <= caret) low = mid + 1;
    else high = mid;
  }
  const chosen = entries[low - 1];
  return chosen && exactPhysicalSpan(compiled.spans, use, chosen.span)?.segments.some(segment =>
    classifyDslCaretHit(segment, caret, compiled.spans.sourceMap.source.length) !== "none") ? low - 1 : undefined;
};

const slotAt = <T extends { span: DslSpan }>(
  entries: readonly T[], compiled: CompiledDslDocument, use: DslStatement, caret: number
): T | undefined => {
  const i = slotIndexAt(entries, compiled, use, caret);
  return i === undefined ? undefined : entries[i];
};

/** R1: select only one already lowered authored numeric operation slot.
 * The source-only sidecars keep compiler emission order; instance products
 * and unresolved or ordered carriers are not queried as substitutes. */
const transformationOccurrence = (
  source: SourceSnapshot, compiled: CompiledDslDocument, use: Extract<DslStatement, { kind: "transformation" }>,
  statementId: string, useIndex: number, caret: number
): ScalarOccurrence | null => {
  const view = compiled.sourceTransformationSpelling;
  const recipe = view?.recipesByStatementIndex.get(useIndex);
  const reverse = compiled.statementMap?.statementIndexByStatementId;
  const scopeId = compiled.sourceLexicalNamespace?.scopeIndex.scopeOfStatement.get(useIndex);
  const logical = compiled.spans.logicalStatementByRangeFrom.get(use.documentRange.from);
  if (!view || !recipe || !reverse || !scopeId || !logical || !recipe.enabled ||
      recipe.id !== statementId || recipe.sourceStatementId !== statementId || recipe.sourceStatementIndex !== useIndex ||
      recipe.construction !== use.construction || compiled.bindingVersions?.requiresExecutionOrdering) return null;
  const entries = view.numericBindings;
  let low = 0, high = entries.length;
  while (low < high) {
    const mid = low + Math.floor((high - low) / 2);
    const index = reverse.get(entries[mid]!.recipeId);
    if (index === undefined) return null;
    if (index < useIndex) low = mid + 1;
    else high = mid;
  }
  const operations = transformationNumericInputs(recipe.operation);
  const seen = new Set<string>();
  const hits: ScalarOccurrence[] = [];
  for (let i = low; i < entries.length; i++) {
    const entry = entries[i]!;
    const index = reverse.get(entry.recipeId);
    if (index === undefined || index < useIndex) return null;
    if (index > useIndex) break;
    if (entry.recipeId !== statementId || seen.has(entry.parameterPath)) return null;
    seen.add(entry.parameterPath);
    const operation = operations.find(input => input.parameterPath === entry.parameterPath);
    const numeric = entry.binding;
    if (!operation || operation.parameterKey !== numeric.parameterKey || !numeric.typedExpression) continue;
    const outer = attributeValueSpan(use, operation.argumentKey);
    const axis = entry.parameterPath.endsWith(".x") ? "x" : entry.parameterPath.endsWith(".y") ? "y" : undefined;
    const slot = outer && (axis ? coordinateComponent(logical.logicalText, outer, axis) : outer);
    if (!slot || !exactPhysicalSpan(compiled.spans, use, slot)?.segments.some(range =>
        classifyDslCaretHit(range, caret, source.normalizedSource.length) !== "none")) continue;
    const selected = scalarSite(source, compiled, useIndex, caret, numeric.typedExpression, slot.start);
    if (!selected || selected.node.kind === "collectionIndex") continue;
    const local = nameAndSpan(selected.node).nameSpan;
    const nameSpan = { start: slot.start + local.start, end: slot.start + local.end };
    if (nameSpan.start < slot.start || nameSpan.end > slot.end) continue;
    if (selected.node.kind === "reference") {
      const node = selected.node;
      const refs = numeric.references.filter(ref => ref.name === node.name && sameSpan(ref.nameSpan, nameSpan) &&
        ref.site.statementIndex === useIndex && ref.site.scopeId === scopeId && ref.bindingId === node.bindingId &&
        ref.physicalNameSpan?.sourceRevision === source.sourceRevision && ref.physicalNameSpan.segments.length === 1 &&
        ref.physicalNameSpan.segments[0]?.from === selected.span.from && ref.physicalNameSpan.segments[0]?.to === selected.span.to);
      if (refs.length !== 1) continue;
    }
    hits.push({ selected, nameSpan, resolutionSite: { scopeId, statementIndex: useIndex },
      ownerSite: { kind: "ownerless" }, sourceOrder: useIndex });
  }
  return hits.length === 1 ? hits[0]! : null;
};

const elementOccurrence = (
  source: SourceSnapshot, compiled: CompiledDslDocument, use: Extract<DslStatement, { kind: "element" }>,
  statementId: string, useIndex: number, caret: number
): ScalarOccurrence | null => {
  const map = compiled.statementMap;
  const semantic = compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis;
  const scopeId = compiled.sourceLexicalNamespace?.scopeIndex.scopeOfStatement.get(useIndex);
  const elementId = map?.elementIdByStatementIndex.get(useIndex);
  const statementInfo = elementId ? map?.byElementId.get(elementId) : undefined;
  if (!elementId || statementInfo?.sourceRevision !== source.sourceRevision || statementInfo.statementIndex !== useIndex ||
      scopeId === undefined || use.extractPart) return null;
  // This is the same exact element-to-execution join as evaluation. Only the
  // declarative compiler domain uses its published source ordinal directly.
  const sourceOrder = compiled.scalarExecutionPositionByRuntimeElementId?.get(elementId) ??
    (compiled.bindingVersions?.requiresExecutionOrdering ? undefined : statementInfo.statementIndex);
  if (sourceOrder === undefined) return null;
  const resolutionSite = { scopeId, statementIndex: useIndex };
  const ownerSite = { kind: "ownerless" } as const;

  if (use.type === "conditionalGroup") {
    const condition = compiled.conditionalGroupConditions?.get(propertyBindingOccurrenceKey(useIndex, "condition"));
    const slot = use.payloadSpans.condition;
    if (!condition || condition.type?.kind !== "boolean" || !slot ||
        condition.span.start < slot.start || condition.span.end > slot.end) return null;
    const selected = scalarSite(source, compiled, useIndex, caret, condition);
    if (!selected || compiled.sourceElementsByStatementIndex.get(useIndex)?.id !== elementId) return null;
    return { selected, nameSpan: nameAndSpan(selected.node).nameSpan, resolutionSite, ownerSite, sourceOrder };
  }

  const templates = compiled.textTemplates?.get(propertyBindingOccurrenceKey(useIndex, "text"));
  if (templates) {
    const hole = slotAt(templates.segments, compiled, use, caret);
    if (hole?.kind === "hole" && hole.holeKind !== "numeric") {
      const selected = scalarSite(source, compiled, useIndex, caret, hole.expression);
      if (!selected || compiled.sourceElementsByStatementIndex.get(useIndex)?.id !== elementId) return null;
      const { nameSpan } = nameAndSpan(selected.node);
      if (nameSpan.start < hole.contentSpan.start || nameSpan.end > hole.contentSpan.end) return null;
      const optional = semantic?.rootOptionalTextHolesByStatementId?.get(statementId);
      const semanticHole = optional && slotAt(optional, compiled, use, caret);
      return { selected, nameSpan, sourceExpression: semanticHole?.expression, resolutionSite, ownerSite, sourceOrder };
    }
  }

  const sites = semantic?.rootElementScalarExpressionsByStatementId.get(statementId);
  const sourceSite = sites && slotAt(sites, compiled, use, caret);
  // Fall back to the same authored parameter-owner proof used by the
  // numeric compiler/Source editing when no semantic scalar site is exposed.
  // The subsequent compiled binding and exact physical name still must agree.
  const directBinding = sourceSite?.parameterKey
    ? compiled.numericBindings?.get(propertyBindingOccurrenceKey(useIndex,sourceSite.parameterKey)) : undefined;
  const needsSlotProof = !directBinding?.typedExpression && isGeometryDeclarationCategory(use.category) &&
    (sourceSite?.expression.type?.kind === "number" || constructionFor(use.category,use.construction)?.args.some(arg => {
      const key = arg.parameterKey ?? arg.arg;
      const span = use.payloadSpans[arg.arg];
      return !!span && !!compiled.numericBindings?.get(propertyBindingOccurrenceKey(useIndex,key))?.typedExpression &&
        !!exactPhysicalSpan(compiled.spans,use,span)?.segments.some(segment =>
          classifyDslCaretHit(segment,caret,source.normalizedSource.length) !== "none");
    }));
  const logical = needsSlotProof ? compiled.spans.logicalStatementByRangeFrom.get(use.documentRange.from) : undefined;
  const element = logical ? compiled.sourceElementsByStatementIndex.get(useIndex) : undefined;
  const logicalCaret = logical ? physicalToLogicalOffset(compiled.spans.sourceMap,logical,caret) : null;
  const provedSlot = logical && element?.id === elementId && logicalCaret !== null
    ? resolveParameterTargetAt(logical.logicalText,element,{start:logicalCaret,end:logicalCaret},
        {committedLineText:logical.logicalText}) : null;
  if (sourceSite && provedSlot && !sameSpan(sourceSite.span,provedSlot)) return null;
  const parameterKey = provedSlot ? provedSlot.parameterKey : sourceSite?.parameterKey;
  const slotSpan = sourceSite?.span ?? (provedSlot || undefined);
  if (!parameterKey || !slotSpan || (sourceSite && sourceSite.expression.type?.kind !== "number")) return null;
  const numeric = compiled.numericBindings?.get(propertyBindingOccurrenceKey(useIndex, parameterKey));
  if (!numeric?.typedExpression || numeric.parameterKey !== parameterKey) return null;

  // Numeric AST offsets are value-local (unlike declaration/template ASTs).
  // The exact physical sidecar is required even when the projected typed
  // span agrees: inherited Bezier dependencies deliberately have no span.
  const offset = slotSpan.start;
  const selected = scalarSite(source, compiled, useIndex, caret, numeric.typedExpression, offset);
  if (!selected || compiled.sourceElementsByStatementIndex.get(useIndex)?.id !== elementId) return null;
  const { node, span } = selected;
  const { nameSpan: localNameSpan } = nameAndSpan(node);
  const nameSpan = { start: localNameSpan.start + offset, end: localNameSpan.end + offset };
  if (nameSpan.end > slotSpan.end) return null;
  if (node.kind !== "reference") return sourceSite
    ? { selected, nameSpan, sourceExpression: sourceSite.expression, resolutionSite, ownerSite, sourceOrder } : null;
  const refs = numeric.references.filter(ref => ref.name === node.name && sameSpan(ref.nameSpan, nameSpan) &&
    ref.site.statementIndex === useIndex && ref.site.scopeId === scopeId && ref.bindingId === node.bindingId &&
    ref.physicalNameSpan?.sourceRevision === source.sourceRevision && ref.physicalNameSpan.segments.length === 1 &&
    ref.physicalNameSpan.segments[0]?.from === span.from && ref.physicalNameSpan.segments[0]?.to === span.to);
  if (refs.length !== 1) return null;
  return { selected, nameSpan, sourceExpression: sourceSite?.expression, resolutionSite, ownerSite, sourceOrder };
};

type AuthoredRead = {
  node: ScalarReferenceNode;
  span: { from: number; to: number };
  binder: LocalBinder | null;
};

const authoredScalarReadAt = (
  source: SourceSnapshot, compiled: CompiledDslDocument, use: DslStatement,
  caret: number, expression: ModuleScalarExpressionSemantic, boundedNumericOperand = false, includeReceivers = false
): AuthoredRead | undefined => {
  const hits: AuthoredRead[] = [];
  const project = (span: DslSpan) => exactPhysicalSpan(compiled.spans, use, span);
  const touches = (range: { from: number; to: number }) =>
    classifyDslCaretHit(range, caret, source.normalizedSource.length) !== "none";
  const visit = (node: ScalarExpressionAst, binder: LocalBinder | null): void => {
    const projected = project(node.span);
    if (projected?.sourceRevision !== source.sourceRevision || !projected.segments.some(touches)) return;
    if (boundedNumericOperand && node.kind === "valueIf") {
      // A literal guard keeps the activation condition fixed. The selected branch
      // still needs its own authored binding proof, including when inactive.
      if (node.condition.kind !== "booleanLiteral" || !node.elseBranch) return;
      visit(node.thenBranch, binder);
      visit(node.elseBranch, binder);
      return;
    }
    if (boundedNumericOperand && node.kind !== "reference" && node.kind !== "unary" && node.kind !== "binary" &&
        node.kind !== "group") return;
    if (boundedNumericOperand && node.kind === "binary" && !["+", "-", "*", "/", "%", "^"].some(op => op === node.operator)) return;
    if (boundedNumericOperand && node.kind === "unary" && node.operator !== "+" && node.operator !== "-") return;
    switch (node.kind) {
      case "reference": {
        const physical = project(node.nameSpan);
        const range = physical?.segments[0];
        if (!node.localArgumentDotSpan && range && physical?.segments.length === 1 && touches(range) &&
            source.normalizedSource.slice(range.from, range.to) === node.name) hits.push({ node, span: range, binder });
        break;
      }
      case "binary": visit(node.left, binder); visit(node.right, binder); break;
      case "unary": visit(node.operand, binder); break;
      case "group": visit(node.expression, binder); break;
      case "call": for (const arg of node.args) visit(arg.expression, binder); break;
      case "valueIf":
        visit(node.condition, binder);
        visit(node.thenBranch, binder);
        if (node.elseBranch) visit(node.elseBranch, binder);
        break;
      case "valueMatch":
        visit(node.scrutinee, binder);
        for (const arm of node.arms) visit(arm.expression, arm.binder ? { name: arm.binder, parent: binder } : binder);
        break;
      case "referenceAccess":
        if(includeReceivers)visit(node.receiver,binder);
        for (const postfix of node.postfix) if (postfix.kind === "index") visit(postfix.index, binder);
        break;
      case "collectionIndex":
        if(includeReceivers&&!node.authoredMember)visit({kind:"reference",span:node.nameSpan,nameSpan:node.nameSpan,name:node.name},binder);
        visit(node.index,binder);
        break;
      case "geometryProperty":
        if(includeReceivers&&!node.authoredCollectionMember)visit({kind:"reference",span:node.elementNameSpan,nameSpan:node.elementNameSpan,name:node.elementName},binder);
        if(includeReceivers&&node.occurrenceIndex)visit(node.occurrenceIndex,binder);
        break;
    }
  };
  visit(expression.ast, null);
  return selectDslCaretTarget(hits, caret, source.normalizedSource.length);
};

const originalBindingMatches = (
  expression: ModuleScalarExpressionSemantic, name: string, nameSpan: DslSpan,
  declaration: SourceLexicalDeclaration, bindingId: string, documentId: DocumentId | undefined
) => {
  const refs = expression.references.filter(ref => ref.name === name && sameSpan(ref.nameSpan, nameSpan));
  const ref = refs.length === 1 ? refs[0] : undefined;
  const target = ref?.target;
  return ref?.resolution === "resolved" && target?.kind === "documentBinding" &&
    target.bindingId === bindingId && target.statementId === declaration.statementId &&
    target.statementIndex === declaration.statementIndex &&
    (!target.identity || (target.identity.documentId === documentId && target.identity.localIdentity === declaration.statementId));
};

const boundedConstProof = (
  compiled: CompiledDslDocument, declaration: SourceLexicalDeclaration, actualBindingId: string,
  sourceOrder: number, binder: LocalBinder | null, resolutionSite: BindingReferenceSite,
  ownerSite: Parameters<typeof resolveCurrentBindingReference>[3],
  phase: "before" | "after" = "before"
) => {
  const map = compiled.statementMap;
  const catalog = compiled.bindingAnalysis?.catalog;
  const graph = compiled.bindingVersions;
  const bindingId = bindingIdForStableStatementId(declaration.statementId);
  if (!catalog || !graph || !map || bindingId !== actualBindingId || declaration.kind !== "typedDeclaration" ||
      map.statementIdByStatementIndex?.get(declaration.statementIndex) !== declaration.statementId ||
      map.statementIndexByStatementId?.get(declaration.statementId) !== declaration.statementIndex) return null;
  const binding = catalog.bindingsById.get(bindingId);
  const versions = graph.versionIdsByBindingId.get(bindingId);
  const position = phase === "before" ? beforeStatement(sourceOrder) : afterStatement(sourceOrder);
  const target = readBindingVersionAtPosition(graph, bindingId, position);
  if (binding?.kind !== "typed" || binding.mutability !== "const" || binding.resolutionMode !== "sourceLookup" ||
      binding.statementIndex !== declaration.statementIndex || versions?.length !== 1 ||
      target?.id !== versions[0] || target.bindingId !== bindingId || !target.initializer ||
      target.initialState.kind !== "uncomputed") return null;
  return (name: string): boolean => {
    if (shadows(binder, name)) return false;
    const resolved = resolveCurrentBindingReference(catalog, name, resolutionSite, ownerSite);
    return resolved?.kind === "resolved" && resolved.binding === binding &&
      readBindingVersionAtPosition(graph, resolved.binding.id, position) === target;
  };
};

const scalarSlots = (construction: ModuleGeometryConstructionSemantic): readonly (ModuleScalarExpressionSemantic | null)[] => {
  switch (construction.kind) {
    case "coordinate": return [construction.x, construction.y];
    case "offsetPoint": return [construction.dx, construction.dy];
    case "polarPoint": return [construction.angle, construction.distance];
    case "between":
    case "onLine": return [construction.placement.value];
    case "intersection": return [construction.index, construction.extensions];
    case "commonTangent": return [construction.tangentKind, construction.side];
    case "tangentOffset": return [construction.angle, construction.curveSide, construction.distance];
    case "bezierExtremePoint": return [construction.segmentIndex, construction.direction];
    case "bezierBulgePoint": return [construction.segmentIndex];
    case "polarLine": return [construction.angle, construction.length];
    case "arc": return [construction.radius, construction.start, construction.end, construction.direction];
    case "through": return [construction.start, construction.end];
    case "bezier": return [construction.startAngle, construction.startLength, construction.endAngle, construction.endLength];
    case "polyline":
    case "joinedPath": return [construction.closed];
    case "offsetPath": return [construction.distance, construction.side, construction.closed, construction.suppressTrimWarnings];
    case "transformCopy": return [construction.scale, construction.angleDeg, construction.mirrorX];
    default: return [];
  }
};

const typedScalarSlots = (construction: GeometryValueProgramNode): readonly (TypedScalarExpression | null)[] => {
  switch (construction.kind) {
    case "coordinate": return [construction.x, construction.y];
    case "offsetPoint": return [construction.dx, construction.dy];
    case "polarPoint": return [construction.angleDeg, construction.distance];
    case "between":
    case "onLine": return [construction.placement.value];
    case "intersection": return [construction.index, construction.extensions];
    case "commonTangent": return [construction.tangentKind, construction.side];
    case "tangentOffset": return [construction.angleDeg, construction.curveSide, construction.distance];
    case "bezierExtremePoint": return [construction.segmentIndex, construction.direction];
    case "bezierBulgePoint": return [construction.segmentIndex];
    case "polarLine": return [construction.angleDeg, construction.length];
    case "arc": return [construction.radius, construction.startAngleDeg, construction.endAngleDeg, construction.direction];
    case "through": return [construction.startAngleDeg, construction.endAngleDeg];
    case "bezier": return [construction.startAngleDeg, construction.startLength, construction.endAngleDeg, construction.endLength];
    case "polyline":
    case "joinedPath": return [construction.closed];
    case "offsetPath": return [construction.distance, construction.side, construction.closed, construction.suppressTrimWarnings];
    case "transformCopy": return [construction.scale, construction.angleDeg, construction.mirrorX];
    default: return [];
  }
};

const constructionScalarSpellingAt = (
  source: SourceSnapshot, compiled: CompiledDslDocument, use: DslStatement,
  useIndex: number, statementId: string, caret: number, documentId: DocumentId | undefined
) => {
  const namespace = compiled.sourceLexicalNamespace;
  if (!namespace) return null;
  const offset = use.kind === "element"
    ? pointOffsetSpellingSiteAt(compiled, use, useIndex, statementId, caret, documentId) : null;
  const authored = use.kind === "typedDeclaration"
    ? authoredGeometryConstructionAt(compiled, use, useIndex, statementId, caret, documentId) : null;
  const construction = authored?.construction ?? offset?.construction;
  const valueId = use.kind === "typedDeclaration" ? statementId : offset?.valueId;
  if (!construction || !valueId) return null;
  let inlineElementId: string | undefined;
  if (use.kind === "element") {
    if (!offset?.parameterKey) return null;
    inlineElementId = compiled.statementMap?.elementIdByStatementIndex.get(useIndex);
    if (!inlineElementId || compiled.statementMap?.byElementId.get(inlineElementId)?.statementIndex !== useIndex) return null;
    const input = compiled.moduleGeometryRuntime?.geometryInputTargetsByRuntimeElementId.get(inlineElementId)?.get(offset.parameterKey) ??
      compiled.geometryInputTargetsByElementId?.get(inlineElementId)?.get(offset.parameterKey);
    if (!input || !("kind" in input) || input.kind !== "geometryValue" || input.geometryType !== "point" ||
        input.occurrence.sourceStatementId !== valueId || input.occurrence.instancePath.length !== 0 ||
        input.occurrence.mappedMemberIndex !== undefined || input.occurrence.runtimeGeneration !== undefined) return null;
  }
  const scopeId = compiled.bindingAnalysis?.catalog.scopeIndex.scopeOfStatement.get(useIndex);
  if (scopeId === undefined) return null;
  let slots = scalarSlots(construction);
  let knotIndex: number | undefined;
  if (construction.kind === "bezier" && construction.intermediates.length) {
    knotIndex = slotIndexAt(construction.intermediates, compiled, use, caret);
    const knot = knotIndex === undefined ? undefined : construction.intermediates[knotIndex];
    if (knot) slots = [knot.angle, knot.incomingLength, knot.outgoingLength];
  }
  const hits = slots.flatMap((expression, slotIndex) => {
    const read = expression?.type ? authoredScalarReadAt(source, compiled, use, caret, expression) : undefined;
    return read && expression ? [{ read, expression, slotIndex }] : [];
  });
  if (hits.length !== 1 || (inlineElementId && compiled.sourceElementsByStatementIndex.get(useIndex)?.id !== inlineElementId)) return null;
  const { read, expression, slotIndex } = hits[0]!;
  const { name, nameSpan } = read.node;
  const parsed = parseDslSourceReference(name);
  if (parsed.kind !== "valid" || parsed.reference.pathText !== name) return null;
  const reference = parsed.reference;
  const original = resolveSourceLexicalPath(namespace, useIndex, reference.path);
  if (original.kind !== "resolved") return null;
  const { declaration } = original;
  const id = bindingIdForStableStatementId(declaration.statementId);
  if (!originalBindingMatches(expression, name, nameSpan, declaration, id, documentId)) return null;
  const key = geometryValueOccurrenceKey({ sourceStatementId: valueId, instancePath: [] });
  const edges = compiled.typedDependencyGraph?.directByEndpointId.get(`geometry-value:${key}`);
  // Dependency edges deliberately coalesce repeated reads of the same
  // binding. They locate the owner; its actual typed slot proves each token.
  const matches = edges?.filter(edge => edge.kind === (expression.type?.kind === "number" ? "numeric-expression" : "initializer") && !edge.reason &&
    edge.from.kind === "geometry-value" && edge.from.id === key && edge.from.name === valueId &&
    edge.from.statementIndex === useIndex && edge.to.kind === "binding" && edge.to.id === id);
  const endpoint = matches?.[0]?.from;
  if (endpoint?.kind !== "geometry-value" || matches?.some(edge => edge.from !== endpoint)) return null;
  const program = geometrySpellingProgramAtBranch(endpoint.rootConstruction, authored?.branch ?? []);
  if (program?.kind !== construction.kind) return null;
  const knot = knotIndex === undefined || program.kind !== "bezier" ? undefined : program.intermediates[knotIndex];
  const typedSlot = knotIndex === undefined ? typedScalarSlots(program)[slotIndex]
    : knot && [knot.angleDeg, knot.incomingLength, knot.outgoingLength][slotIndex];
  const actual = typedSlot ? scalarSite(source, compiled, useIndex, caret, typedSlot) : undefined;
  if (actual?.node.kind !== "reference" || actual.node.bindingId !== id ||
      !sameSpan(actual.node.nameSpan, nameSpan) || actual.node.name !== name || !actual.node.type) return null;
  const sourceOrder = endpoint.sourceExecutionPosition;
  if (sourceOrder === undefined || !Number.isFinite(sourceOrder) || sourceOrder < 0 ||
      (inlineElementId && compiled.scalarExecutionPositionByRuntimeElementId?.get(inlineElementId) !== sourceOrder)) return null;
  // The consuming owner is a geometry value, not an ordinary scalar
  // initializer catalog entry. The exact typed geometry edge proves the use.
  const bindingProof = boundedConstProof(compiled, declaration, id, sourceOrder, read.binder,
    { scopeId, statementIndex: useIndex }, { kind: "ownerless" });
  return bindingProof ? { declaration, reference, range: read.span, bindingProof } : null;
};

const propertyScalarSpellingAt = (
  source: SourceSnapshot, compiled: CompiledDslDocument, use: Extract<DslStatement, { kind: "element" }>,
  useIndex: number, caret: number
) => {
  const map = compiled.statementMap;
  const namespace = compiled.sourceLexicalNamespace;
  if (!map || !namespace || !compiled.propertyBindings || use.extractPart) return null;
  const construction = constructionFor(use.category, use.construction);
  if (!construction) return null;
  const project = (span: DslSpan) => {
    const physical = exactPhysicalSpan(compiled.spans, use, span);
    return physical?.sourceRevision === source.sourceRevision ? physical.segments : [];
  };
  const touches = (range: { from: number; to: number }) =>
    classifyDslCaretHit(range, caret, source.normalizedSource.length) !== "none";
  const arg = construction.args.find(arg => {
    const span = use.payloadSpans[arg.arg];
    return span && project(span).some(touches);
  });
  const authored = arg && use.payloadSpans[arg.arg];
  if (!arg || arg.special || !authored) return null;
  const property = compiled.propertyBindings.get(propertyBindingOccurrenceKey(useIndex, arg.parameterKey ?? arg.arg));
  if (!property || property.kind === "literal" || property.span.start < authored.start || property.span.end > authored.end) return null;
  let name: string;
  let range: { from: number; to: number };
  let binder: LocalBinder | null = null;
  let actualBindingId: string;
  if (property.kind === "binding") {
    const physical = project(property.nameSpan);
    const exact = physical[0];
    if (physical.length !== 1 || !exact || !touches(exact)) return null;
    range = exact;
    name = property.name;
    actualBindingId = property.bindingId;
  } else {
    const selected = scalarSite(source, compiled, useIndex, caret, property.expression);
    if (!selected || selected.node.kind !== "reference" || !selected.node.bindingId || !selected.node.type ||
        selected.node.optionalCollectionMatch) return null;
    range = selected.span;
    name = selected.node.name;
    binder = selected.binder;
    actualBindingId = selected.node.bindingId;
  }
  if (source.normalizedSource.slice(range.from, range.to) !== name) return null;
  const parsed = parseDslSourceReference(name);
  if (parsed.kind !== "valid" || parsed.reference.pathText !== name) return null;
  const reference = parsed.reference;
  const lexical = resolveSourceLexicalPath(namespace, useIndex, reference.path);
  if (lexical.kind !== "resolved") return null;
  const id = map.elementIdByStatementIndex.get(useIndex);
  const info = id && map.byElementId.get(id);
  if (!id || !info || info.statementIndex !== useIndex || info.sourceRevision !== source.sourceRevision ||
      compiled.sourceElementsByStatementIndex.get(useIndex)?.id !== id) return null;
  const sourceOrder = compiled.scalarExecutionPositionByRuntimeElementId?.get(id) ??
    (compiled.bindingVersions?.requiresExecutionOrdering ? undefined : info.statementIndex);
  const scopeId = compiled.bindingAnalysis?.catalog.scopeIndex.scopeOfStatement.get(useIndex);
  if (sourceOrder === undefined || scopeId === undefined) return null;
  const { declaration } = lexical;
  const bindingProof = boundedConstProof(compiled, declaration, actualBindingId, sourceOrder, binder,
    { scopeId, statementIndex: useIndex }, { kind: "ownerless" });
  return bindingProof ? { declaration, reference, range, bindingProof } : null;
};

const optionalRecordSpellingAt = (
  source: SourceSnapshot, compiled: CompiledDslDocument, use: DslStatement, useIndex: number, caret: number,
  expression: ModuleScalarExpressionSemantic, ast: TypedScalarExpression, offset = 0
) => {
  const namespace = compiled.sourceLexicalNamespace;
  const records = namespace?.recordSemanticAnalysis;
  const map = compiled.statementMap;
  if (!namespace || !records || !map || !expression.optionalMembers?.length) return null;
  const project = (span: DslSpan) => exactPhysicalSpan(compiled.spans, use, span);
  const touches = (span: DslSpan) => project(span)?.segments.some(segment =>
    classifyDslCaretHit(segment, caret, source.normalizedSource.length) !== "none");
  const findSource = (node: ScalarExpressionAst): Extract<ScalarExpressionAst, { kind: "referenceAccess" }> | null => {
    if (!touches(node.span)) return null;
    switch (node.kind) {
      case "referenceAccess": {
        const last = node.postfix.at(-1);
        return node.receiver.kind === "reference" && touches(node.receiver.nameSpan) &&
          last?.kind === "member" && last.optional ? node : null;
      }
      case "group": return findSource(node.expression);
      case "unary": return findSource(node.operand);
      case "binary": return findSource(node.left) ?? findSource(node.right);
      case "call":
        for (const arg of node.args) {
          const selected = findSource(arg.expression);
          if (selected) return selected;
        }
        return null;
      case "valueIf": return findSource(node.condition) ?? findSource(node.thenBranch) ?? (node.elseBranch && findSource(node.elseBranch));
      case "valueMatch": {
        const selected = findSource(node.scrutinee);
        if (selected) return selected;
        for (const arm of node.arms) {
          const selected = findSource(arm.expression);
          if (selected) return selected;
        }
        return null;
      }
      default: return null;
    }
  };
  const access = findSource(expression.ast);
  if (access?.receiver.kind !== "reference" || access.receiver.localArgumentDotSpan) return null;
  const guard = access.postfix.at(-1);
  if (guard?.kind !== "member" || !guard.optional) return null;
  const members = expression.optionalMembers.filter(member => member.authoredOperator && member.resolution === "resolved" &&
    sameSpan(member.span, access.span) && sameSpan(member.memberSpan, guard.nameRange) && member.member === guard.name);
  const member = members.length === 1 ? members[0] : undefined;
  if (!member || member.receiverType?.kind !== "optional" || !member.memberType ||
      member.target?.kind !== "recordField" || member.target.record.kind !== "recordValue" ||
      member.target.collectionIndex !== undefined || member.target.collectionFieldPath !== undefined) return null;
  const target = member.target;
  const recordTarget = target.record;
  if (recordTarget.kind !== "recordValue") return null;
  const path = target.fieldPath ?? [target.field];
  const receiver = project(access.receiver.nameSpan);
  const range = receiver?.segments[0];
  if (!range || receiver?.sourceRevision !== source.sourceRevision || receiver.segments.length !== 1 ||
      source.normalizedSource.slice(range.from, range.to) !== access.receiver.name ||
      access.postfix.length !== path.length || access.postfix.some((part, i) => part.kind !== "member" || part.optional !== (i === path.length - 1))) return null;
  const parsed = parseDslSourceReference(access.receiver.name);
  if (parsed.kind !== "valid" || parsed.reference.pathText !== access.receiver.name) return null;
  const reference = parsed.reference;
  const lexical = resolveSourceLexicalPath(namespace, useIndex, reference.path);
  if (lexical.kind !== "resolved") return null;
  const { declaration } = lexical;
  const record = records.valuesByStatementIndex.get(declaration.statementIndex);
  if (declaration.kind !== "recordValue" || !record || record.inlineCollectionMember ||
      declaration.statementId !== recordTarget.statementId || declaration.statementIndex !== recordTarget.statementIndex ||
      record.statementId !== declaration.statementId || record.typeIdentity !== recordTarget.typeIdentity ||
      map.statementIdByStatementIndex?.get(declaration.statementIndex) !== declaration.statementId ||
      map.statementIndexByStatementId?.get(declaration.statementId) !== declaration.statementIndex) return null;

  let valueType = record.declaredValueType;
  for (const [index, identity] of path.entries()) {
    if (!valueType) return null;
    if (index === path.length - 1 && JSON.stringify(valueType) !== JSON.stringify(member.receiverType)) return null;
    const base = dslRequiredValueTypeOf(valueType);
    const definition = base?.kind === "record" ? records.definitionsByStatementId.get(base.identity ?? "") : undefined;
    const field = definition && readableRecordFields(definition).find(field => field.fieldIndex === identity.fieldIndex);
    const segment = access.postfix[index];
    if (!field || segment?.kind !== "member" || field.identity.recordStatementId !== identity.recordStatementId ||
        field.identity.fieldIndex !== identity.fieldIndex || field.name !== segment.name) return null;
    valueType = field.type;
  }
  const lowered = (span: DslSpan) => ({ start: span.start - offset, end: span.end - offset });
  const slot = lowered(access.span);
  const selected = findTypedSpellingNode(ast, slot, (node): node is Extract<TypedScalarExpression, { kind: "optionalMember" }> =>
    node.kind === "optionalMember" && sameSpan(node.span, slot));
  const typed = selected?.node;
  const actual = typed?.target;
  if (actual?.kind !== "recordField" || !typed || !selected || typed.member !== member.member ||
      !sameSpan(typed.memberSpan, lowered(member.memberSpan)) || !sameSpan(typed.receiverSpan, lowered(member.receiverSpan)) ||
      !sameSpan(typed.operatorSpan, lowered(guard.markerRange)) ||
      actual.collectionValueId !== recordFieldCollectionValueIdFor(recordValueCollectionIdFor([], declaration.statementId), target.field, path) ||
      actual.field.recordStatementId !== target.field.recordStatementId || actual.field.fieldIndex !== target.field.fieldIndex ||
      (actual.field.fieldPath ?? [actual.field]).length !== path.length ||
      (actual.field.fieldPath ?? [actual.field]).some((field, i) =>
        field.recordStatementId !== path[i]?.recordStatementId || field.fieldIndex !== path[i]?.fieldIndex) ||
      JSON.stringify(actual.field.type) !== JSON.stringify(member.memberType)) return null;
  return { declaration, reference, range, bindingProof: (candidate: string) => !shadows(selected.binder, candidate) };
};

const geometryBuiltinSpellingAt = (
  source: SourceSnapshot, compiled: CompiledDslDocument, use: DslStatement, useIndex: number,
  caret: number, expression: ModuleScalarExpressionSemantic, ast: TypedScalarExpression, offset = 0
) => {
  const namespace = compiled.sourceLexicalNamespace;
  const map = compiled.statementMap;
  if (!namespace || !map) return null;
  const physical = (span: DslSpan) => {
    const projection = exactPhysicalSpan(compiled.spans, use, span);
    return projection?.sourceRevision === source.sourceRevision && projection.segments.length === 1
      ? projection.segments[0] : undefined;
  };
  const items = expression.geometryBuiltinArguments.flatMap(operand => {
    const span = operand.reference.nameSpan && physical(operand.reference.nameSpan);
    return span ? [{ operand, span }] : [];
  });
  const hit = selectDslCaretTarget(items, caret, source.normalizedSource.length);
  if (!hit) return null;
  const { operand, span: range } = hit;
  const target = operand.reference.target;
  if (operand.reference.resolution !== "resolved" || !target || operand.reference.coordinate ||
      (target.kind !== "sourceGeometry" && target.kind !== "geometryValue")) return null;

  // Source has the authored name range and canonical argument ordinal. The
  // selected typed call has the actual argument role and resolved target.
  const localSpan = { start: operand.span.start - offset, end: operand.span.end - offset };
  const selected = findTypedSpellingNode(ast, localSpan, (node): node is TypedScalarCallExpressionNode =>
    node.kind === "call" && node.target?.name === operand.builtinName);
  const arg = selected?.node.args[operand.argumentIndex];
  if (!arg || arg.kind === "scalar" || !arg.target || (operand.endpointKey
    ? arg.kind !== "geometryEndpoint" || arg.endpointKey !== operand.endpointKey
    : arg.kind !== "geometryReference" || arg.expectedGeometryType !== operand.expectedGeometryType)) return null;

  const name = source.normalizedSource.slice(range.from, range.to);
  const parsed = parseDslSourceReference(name);
  if (parsed.kind !== "valid" || parsed.reference.pathText !== name) return null;
  const full = physical(operand.span);
  const selection = operand.endpointKey ?? (target.kind === "sourceGeometry" ? target.pointKey : undefined);
  if (!full || range.from !== full.from ||
      source.normalizedSource.slice(range.to, full.to) !== (selection ? "#" + selection : "")) return null;
  const reference = parsed.reference;
  const original = resolveSourceLexicalPath(namespace, useIndex, reference.path);
  if (original.kind !== "resolved") return null;
  const { declaration } = original;
  if (declaration.statementIndex !== target.statementIndex || declaration.statementId !== target.statementId ||
      map.statementIdByStatementIndex?.get(declaration.statementIndex) !== declaration.statementId ||
      map.statementIndexByStatementId?.get(declaration.statementId) !== declaration.statementIndex) return null;
  const semantic = compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis;
  const documentId = compiled.moduleRuntimeContext?.rootDocumentId ?? semantic?.documentId;
  if (target.identity && (target.identity.documentId !== documentId || target.identity.localIdentity !== declaration.statementId)) return null;
  if (target.kind === "geometryValue") {
    if (declaration.kind !== "typedDeclaration" || target.ownerModuleDefinitionStatementId !== null ||
        target.ownerModuleDefinitionStatementIndex !== null || target.backingTarget ||
        arg.target.kind !== "geometryValue" || arg.target.occurrence.sourceStatementId !== declaration.statementId ||
        arg.target.occurrence.instancePath.length || arg.target.occurrence.mappedMemberIndex !== undefined ||
        arg.target.occurrence.runtimeGeneration !== undefined) return null;
    const value = semantic?.geometryValuesByStatementIndex.get(declaration.statementIndex);
    if (!value || value.statementId !== declaration.statementId || isInlineGeometryOperand(value) ||
        value.declaredInterfaceType !== target.declaredInterfaceType ||
        semantic?.geometryValuesByStatementId.get(declaration.statementId) !== value) return null;
  } else {
    const id = map.elementIdByStatementIndex.get(declaration.statementIndex);
    if (declaration.kind !== "geometry" || !id || (arg.target.kind !== undefined && arg.target.kind !== "drawable") ||
        arg.target.statementId !== id || map.byElementId.get(id)?.statementIndex !== declaration.statementIndex ||
        compiled.sourceElementsByStatementIndex.get(declaration.statementIndex)?.id !== id ||
        (arg.target.pointKey ?? null) !== (target.pointKey ?? null) ||
        JSON.stringify(arg.target.stagePath ?? []) !== JSON.stringify(target.stagePath ?? [])) return null;
  }
  if (!isModuleGeometryInterfaceAssignable(arg.target.geometryType, operand.expectedGeometryType)) return null;
  const bindingProof = (candidate: string) => !shadows(selected?.binder ?? null, candidate);
  return { declaration, reference, range, bindingProof };
};

const collectionSpellingAt = (
  source: SourceSnapshot, compiled: CompiledDslDocument, use: DslStatement, useIndex: number,
  occurrence: Pick<ScalarOccurrence, "selected" | "nameSpan" | "sourceExpression">
) => {
  const { selected: { node, span: range, binder }, nameSpan, sourceExpression } = occurrence;
  if (node.kind === "reference" || !node.type || !node.collectionValueId ||
      node.targetSourceOrder === null || !Number.isFinite(node.targetSourceOrder)) return null;
  const namespace = compiled.sourceLexicalNamespace;
  const analysis = namespace?.geometryArraySemanticAnalysis;
  const map = compiled.statementMap;
  if (!analysis || !namespace || !map) return null;
  const { name } = nameAndSpan(node);
  const parsed = parseDslSourceReference(name);
  if (parsed.kind !== "valid" || parsed.reference.pathText !== name) return null;
  const reference = parsed.reference;
  const lexical = resolveSourceLexicalPath(namespace, useIndex, reference.path);
  if (lexical.kind !== "resolved" || lexical.declaration.kind !== "typedDeclaration") return null;
  const { declaration } = lexical;
  const { statementId, statementIndex } = declaration;
  const value = collectionValueSemanticForStatement(analysis, statementIndex);
  if (!value?.value || value.statementId !== statementId || value.statementIndex !== statementIndex ||
      value.ownerModuleDefinitionStatementIndex !== null || node.collectionValueId !== statementId ||
      map.statementIdByStatementIndex?.get(statementIndex) !== statementId ||
      map.statementIndexByStatementId?.get(statementId) !== statementIndex ||
      node.collectionLength !== collectionLengthForValueId(analysis, statementId)) return null;

  if (node.kind === "collectionIndex") {
    if (node.index.type?.kind !== "number") return null;
    if (sourceExpression) {
      const refs = sourceExpression.references.filter(ref => ref.name === name && sameSpan(ref.nameSpan, nameSpan));
      const ref = refs.length === 1 ? refs[0] : undefined;
      const target = ref?.target;
      if (ref?.resolution !== "resolved" || target?.kind !== "collectionValue" ||
          target.statementId !== statementId || target.statementIndex !== statementIndex ||
          ref.collectionValueId !== node.collectionValueId || ref.collectionLength !== node.collectionLength ||
          JSON.stringify(target.valueType) !== JSON.stringify(dslRequiredValueTypeOf(value.declaredValueType))) return null;
    }
  } else {
    const base = node.elementNameSpan;
    const propertySpan = { start: node.propertySpan.start + nameSpan.start - base.start,
      end: node.propertySpan.end + nameSpan.start - base.start };
    const logical = compiled.spans.logicalStatementByRangeFrom.get(use.documentRange.from);
    if (node.property !== "length" || node.elementId !== null ||
        logical?.logicalText.slice(nameSpan.end, propertySpan.end) !== ".length") return null;
    if (sourceExpression) {
      const matches = sourceExpression.geometryProperties.filter(ref => ref.geometryName === name &&
        sameSpan(ref.elementNameSpan, nameSpan) && sameSpan(ref.propertySpan, propertySpan));
      const ref = matches.length === 1 ? matches[0] : undefined;
      const target = ref?.target;
      if (ref?.resolution !== "resolved" || target?.kind !== "collectionValueLength" ||
          target.statementId !== statementId || target.statementIndex !== statementIndex ||
          target.valueId !== node.collectionValueId || target.length !== node.collectionLength ||
          JSON.stringify(target.valueType) !== JSON.stringify(dslRequiredValueTypeOf(value.declaredValueType))) return null;
    }
  }
  if (source.normalizedSource.slice(range.from, range.to) !== reference.pathText) return null;
  const bindingProof = (candidate: string) => !shadows(binder, candidate);
  return { declaration, reference, range, bindingProof };
};

const collectionValueSpellingAt = (
  source: SourceSnapshot, compiled: CompiledDslDocument, use: DslStatement, useIndex: number, statementId: string, caret: number
) => {
  const namespace = compiled.sourceLexicalNamespace;
  const analysis = namespace?.geometryArraySemanticAnalysis;
  const catalog = compiled.bindingAnalysis?.catalog;
  const graph = compiled.bindingVersions;
  const map = compiled.statementMap;
  const value = analysis?.genericValuesByStatementIndex.get(useIndex);
  if (!namespace || !analysis || !value?.value || !map || !graph || !catalog ||
      value.statementId !== statementId || value.statementIndex !== useIndex || value.ownerModuleDefinitionStatementIndex !== null ||
      analysis.genericValuesByStatementId.get(statementId) !== value) return null;
  const hitsSpan = (span: DslSpan) => {
    const physical = exactPhysicalSpan(compiled.spans, use, span);
    return physical?.sourceRevision === source.sourceRevision && physical.segments.some(range =>
      classifyDslCaretHit(range, caret, source.normalizedSource.length) !== "none");
  };
  const program = compiled.typedDependencyGraph?.scalarCollectionOccurrences;
  if (!program) return null;
  const current = program.get(statementId);
  const collectionName = (
    sourceSpan: DslSpan, targetValueId: string, expected: DslArraySemanticValue<unknown>["valueType"],
    binder: LocalBinder | null
  ) => {
    const physical = exactPhysicalSpan(compiled.spans, use, sourceSpan);
    const range = physical?.segments[0];
    if (!range || !hitsSpan(sourceSpan) || physical?.sourceRevision !== source.sourceRevision ||
        physical.segments.length !== 1) return null;
    const raw = source.normalizedSource.slice(range.from, range.to);
    const parsed = parseDslSourceReference(raw);
    if (parsed.kind !== "valid" || parsed.reference.pathText !== raw || shadows(binder, raw)) return null;
    const reference = parsed.reference;
    const lookup = resolveSourceLexicalPath(namespace, useIndex, reference.path);
    if (lookup.kind !== "resolved") return null;
    const { declaration } = lookup;
    const target = collectionValueSemanticForStatement(analysis, declaration.statementIndex);
    if (declaration.kind !== "typedDeclaration" || declaration.statementId !== targetValueId ||
        target?.statementId !== declaration.statementId || target.statementIndex !== declaration.statementIndex ||
        !target.value || target.ownerModuleDefinitionStatementIndex !== null ||
        map.statementIdByStatementIndex?.get(declaration.statementIndex) !== declaration.statementId ||
        map.statementIndexByStatementId?.get(declaration.statementId) !== declaration.statementIndex ||
        JSON.stringify(dslRequiredValueTypeOf(target.declaredValueType)) !== JSON.stringify(expected)) return null;
    return { declaration, reference, range, bindingProof: (candidate: string) => !shadows(binder, candidate) };
  };
  const collectionPresence = (
    node: Extract<DslArraySemanticValue<unknown>, { kind: "match" }>,
    runtime: Extract<ScalarProgramCollection, { kind: "match" }>, binder: LocalBinder | null
  ) => {
    const { scrutineeSpan: span, scrutineeText: name, scrutinee: authored } = node;
    if (!hitsSpan(span) || authored?.ast.kind !== "reference" || authored.ast.name !== name ||
        !sameSpan(authored.ast.nameSpan, span) || authored.references.length !== 1 ||
        !sameSpan(authored.references[0]!.nameSpan, span)) return null;
    const reference = authored.references[0]!;
    const presence = reference.optionalCollectionMatch;
    const lowered = runtime.scrutinee;
    if (reference.resolution !== "resolved" || reference.target?.kind !== "collectionValue" ||
        !presence || presence.collectionValueId !== reference.target.statementId ||
        presence.collectionValueId !== reference.collectionValueId ||
        lowered.kind !== "optionalMember" || lowered.member !== "length" ||
        !sameSpan(lowered.span, span) || !sameSpan(lowered.receiverSpan, span) ||
        lowered.operatorSpan.start !== span.end || lowered.operatorSpan.end !== span.end ||
        lowered.memberSpan.start !== span.end || lowered.memberSpan.end !== span.end ||
        lowered.target?.kind !== "collectionLength" ||
        lowered.target.collectionValueId !== presence.collectionValueId ||
        lowered.target.collectionLength !== presence.collectionLength) return null;
    const site = collectionName(span, presence.collectionValueId, presence.valueType, binder);
    return site?.declaration.statementIndex === reference.target.statementIndex ? site : null;
  };
  const scopeId = catalog.scopeIndex.scopeOfStatement.get(useIndex);
  const controlScalar = (
    authored: ModuleScalarExpressionSemantic | undefined, lowered: TypedScalarExpression,
    sourceOrder: number, binder: LocalBinder | null
  ) => {
    if (!authored?.type || scopeId === undefined || !Number.isFinite(sourceOrder) ||
        !sameSpan(authored.ast.span, lowered.span) || !hitsSpan(authored.ast.span)) return null;
    return resolvedScalarExpressionSpellingAt(source, compiled, use, useIndex, caret, authored, lowered,
      sourceOrder, { statementIndex: useIndex, scopeId }, { kind: "ownerless" }, binder);
  };
  const literalMember = (
    node: Extract<DslArraySemanticValue<unknown>, { kind: "literal" }>, current: ScalarProgramCollection,
    enclosingOrder: number | undefined, binder: LocalBinder | null
  ) => {
    // Lowered scalar-expression members use the canonical ordinal selector.
    // Select only the authored member under the caret.
    const members = node.members;
    let low = 0;
    let high = members.length;
    while (low < high) {
      const mid = low + Math.floor((high - low) / 2);
      const start = exactPhysicalSpan(compiled.spans, use, members[mid]!.sourceSpan)?.segments[0]?.from;
      if (start === undefined) return null;
      if (start <= caret) low = mid + 1;
      else high = mid;
    }
    const ordinal = low - 1;
    const member = members[ordinal];
    if (ordinal < 0 || !member || !hitsSpan(member.sourceSpan) || scopeId === undefined) return null;
    if (current.kind === "literal") {
      if (enclosingOrder === undefined || !Number.isFinite(enclosingOrder) || current.members.length !== members.length) return null;
      const lowered = current.members[ordinal];
      const sourceSpan = exactPhysicalSpan(compiled.spans, use, member.sourceSpan);
      const range = sourceSpan?.segments[0];
      if (lowered?.kind !== "binding" || !range || sourceSpan?.sourceRevision !== source.sourceRevision ||
          sourceSpan.segments.length !== 1 || !member.sourceText || shadows(binder, member.sourceText) ||
          source.normalizedSource.slice(range.from, range.to) !== member.sourceText) return null;
      const parsed = parseDslSourceReference(member.sourceText);
      if (parsed.kind !== "valid" || parsed.reference.pathText !== member.sourceText) return null;
      const reference = parsed.reference;
      const lookup = resolveSourceLexicalPath(namespace, useIndex, reference.path);
      if (lookup.kind !== "resolved" || lookup.declaration.kind !== "typedDeclaration" ||
          lookup.declaration.statement.kind !== "typedDeclaration" ||
          bindingIdForStableStatementId(lookup.declaration.statementId) !== lowered.bindingId ||
          JSON.stringify(lowered.type) !== JSON.stringify(lookup.declaration.statement.valueType)) return null;
      const bindingProof = boundedConstProof(compiled, lookup.declaration, lowered.bindingId, enclosingOrder, binder,
        { statementIndex: useIndex, scopeId }, { kind: "ownerless" });
      return bindingProof ? { declaration: lookup.declaration, reference, range, bindingProof } : null;
    }
    if (current.kind !== "map") return null;
    const ordinals = program.get(current.sourceValueId);
    if (ordinal < 0 || !member?.expression || !hitsSpan(member.sourceSpan) || !Number.isFinite(current.sourceOrder) ||
        ordinals?.kind !== "literal" || ordinals.members.length !== members.length) return null;
    const selector = ordinals.members[ordinal];
    if (selector?.kind !== "literal" || selector.value.kind !== "number" || selector.value.value !== ordinal) return null;
    let ast = current.body;
    for (let lane = 0; lane < members.length - 1; lane++) {
      if (ast.kind !== "valueIf" || ast.condition.kind !== "binary" || ast.condition.operator !== "==" ||
          ast.condition.left.kind !== "reference" || ast.condition.left.bindingId !== current.binderId ||
          ast.condition.right.kind !== "numberLiteral" || ast.condition.right.value !== lane) return null;
      if (lane === ordinal) {
        ast = ast.thenBranch;
        break;
      }
      ast = ast.elseBranch;
    }
    if (!sameSpan(ast.span, member.sourceSpan)) return null;
    return controlScalar(member.expression, ast, current.sourceOrder, { name: current.binderId, parent: binder });
  };
  type CollectionSpelling = NonNullable<ReturnType<typeof collectionName>>;
  type SelectedMap<T> = { mapped: Extract<DslArraySemanticValue<T>, { kind: "map" }>;
    actual: Extract<ScalarProgramCollection, { kind: "map" }>; binder: LocalBinder | null };
  const find = <T>(node: DslArraySemanticValue<T>, runtime: ScalarProgramCollection | undefined,
    binder: LocalBinder | null, enclosingOrder?: number): CollectionSpelling | SelectedMap<T> | null => {
    if (node.kind === "literal" && runtime) return literalMember(node, runtime, enclosingOrder, binder);
    if (node.kind === "alias") {
      return runtime?.kind === "alias" && runtime.targetValueId === node.targetValueId
        ? collectionName(node.sourceSpan, node.targetValueId, node.valueType, binder) : null;
    }
    if (node.kind === "map") {
      return runtime?.kind === "map" && runtime.binderId === node.binderId && runtime.sourceValueId === node.sourceValueId &&
        (hitsSpan(node.bodySpan) || hitsSpan(node.sourceSpan)) ? { mapped: node, actual: runtime, binder } : null;
    }
    if (node.kind === "if" && runtime?.kind === "if") {
      return controlScalar(node.condition, runtime.condition, runtime.sourceOrder, binder) ??
        find(node.thenValue, program.get(runtime.thenValueId), binder, runtime.sourceOrder) ??
        find(node.elseValue, program.get(runtime.elseValueId), binder, runtime.sourceOrder);
    }
    if (node.kind === "coalesce" && runtime?.kind === "coalesce") {
      return find(node.left, program.get(runtime.leftValueId), binder, runtime.sourceOrder) ??
        find(node.right, program.get(runtime.rightValueId), binder, runtime.sourceOrder);
    }
    if (node.kind === "match" && runtime?.kind === "match") {
      const scrutinee = collectionPresence(node, runtime, binder) ??
        controlScalar(node.scrutinee, runtime.scrutinee, runtime.sourceOrder, binder);
      if (scrutinee) return scrutinee;
      for (const arm of node.arms) {
        const actualArm = runtime.arms.find(candidate => candidate.label === arm.label);
        if (!actualArm || (arm.binderId && (actualArm.binderId ?? actualArm.collectionBinderId) !== arm.binderId)) continue;
        const selected = find(arm.value, program.get(actualArm.valueId),
          arm.binder && arm.binderId ? { name: arm.binder, parent: binder } : binder, runtime.sourceOrder);
        if (selected) return selected;
      }
    }
    return null;
  };
  // An unconsumed coalesce can be absent from the execution program.
  // Its already resolved ordinary source aliases still have typed owner
  // IDs. This fallback cannot introduce a scalar slot or a binder overlay.
  const inactiveAlias = (node: DslArraySemanticValue<unknown>): CollectionSpelling | null => {
    if (node.kind === "alias") return collectionName(node.sourceSpan, node.targetValueId, node.valueType, null);
    if (node.kind === "coalesce") return inactiveAlias(node.left) ?? inactiveAlias(node.right);
    return null;
  };
  const selectedMap = !current && value.value.kind === "coalesce"
    ? inactiveAlias(value.value) : find(value.value, current, null);
  if (!selectedMap) return null;
  if ("declaration" in selectedMap) return selectedMap;
  const { mapped, actual, binder } = selectedMap;
  if (hitsSpan(mapped.sourceSpan)) {
    const physical = exactPhysicalSpan(compiled.spans, use, mapped.sourceSpan);
    const range = physical?.segments[0];
    if (!range || physical?.sourceRevision !== source.sourceRevision || physical.segments.length !== 1) return null;
    const raw = source.normalizedSource.slice(range.from, range.to);
    const parsed = parseDslSourceReference(raw);
    if (parsed.kind !== "valid" || parsed.reference.pathText !== raw) return null;
    const reference = parsed.reference;
    const lookup = resolveSourceLexicalPath(namespace, useIndex, reference.path);
    if (lookup.kind !== "resolved") return null;
    const { declaration } = lookup;
    if (declaration.kind !== "typedDeclaration" || declaration.statementId !== mapped.sourceValueId ||
        map.statementIdByStatementIndex?.get(declaration.statementIndex) !== declaration.statementId ||
        map.statementIndexByStatementId?.get(declaration.statementId) !== declaration.statementIndex) return null;
    const original = collectionValueSemanticForStatement(analysis, declaration.statementIndex);
    const originalType = original && dslRequiredValueTypeOf(original.declaredValueType);
    if (!original?.value || original.statementId !== mapped.sourceValueId || originalType?.kind !== "array" ||
        JSON.stringify(originalType.elementType) !== JSON.stringify(mapped.sourceElementType)) return null;
    // The newly introduced map binder is not in scope in its source.
    return { declaration, reference, range, bindingProof: (candidate: string) => !shadows(binder, candidate) };
  }
  if (!mapped.body || !Number.isFinite(actual.sourceOrder) || !sameSpan(mapped.body.span, actual.body.span) ||
      actual.body.span.start < mapped.bodySpan.start || actual.body.span.end > mapped.bodySpan.end) return null;
  const owner = catalog.bindingsById.get(mapped.binderId);
  if (owner?.kind !== "typed" || owner.statementIndex !== useIndex || owner.resolutionMode !== "preResolvedOnly" ||
      owner.mutability !== "readonly" || owner.name !== mapped.binder || !owner.nameSpan ||
      !sameSpan(owner.nameSpan, mapped.binderSpan)) return null;
  const overlay = { name: mapped.binder, parent: binder };
  const semantic = compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis;
  const published = semantic?.rootMappedScalarCollectionBodies?.get(mapped.binderId);
  const resolutionSite = { statementIndex: useIndex, scopeId: owner.effectiveScopeId };
  const ownerSite = { kind: "initializer" as const, bindingId: owner.id };
  if (published?.body && published.statementId === statementId && published.statementIndex === useIndex &&
      published.binderId === mapped.binderId && sameSpan(published.body.ast.span, actual.body.span)) {
    return resolvedScalarExpressionSpellingAt(source, compiled, use, useIndex, caret, published.body, actual.body,
      actual.sourceOrder, resolutionSite, ownerSite, overlay);
  }
  const selected = scalarSite(source, compiled, useIndex, caret, actual.body, 0, overlay);
  if (!selected || (selected.node.kind === "reference" && selected.node.bindingId === mapped.binderId)) return null;
  const original = scalarSite(source, compiled, useIndex, caret, mapped.body, 0, overlay);
  if (!original || JSON.stringify(original.node) !== JSON.stringify(selected.node)) return null;
  return resolvedScalarOccurrenceSpellingAt(source, compiled, use, useIndex, caret, {
    selected, nameSpan: nameAndSpan(selected.node).nameSpan, sourceOrder: actual.sourceOrder, resolutionSite, ownerSite
  });
};

const geometryCollectionOperandSpellingAt = (
  source: SourceSnapshot, compiled: CompiledDslDocument, use: Extract<DslStatement, { kind: "element" | "typedDeclaration" }>,
  useIndex: number, statementId: string, caret: number
) => {
  const namespace = compiled.sourceLexicalNamespace;
  const semantic = compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis;
  const arrays = namespace?.geometryArraySemanticAnalysis;
  const map = compiled.statementMap;
  const slots = semantic?.rootGeometryReferencesByStatementId.get(statementId);
  const documentId = compiled.moduleRuntimeContext?.rootDocumentId ?? semantic?.documentId;
  const pure = use.kind === "typedDeclaration"
    ? authoredGeometryValueReferenceAt(compiled, use, useIndex, statementId, caret, documentId) : null;
  const offset = pointOffsetSpellingSiteAt(compiled, use, useIndex, statementId, caret, documentId);
  if (!arrays || !map || !namespace || (use.kind === "element" && use.extractPart)) return null;
  const spans = (logical: DslSpan) => {
    const physical = exactPhysicalSpan(compiled.spans, use, logical);
    return physical?.sourceRevision === source.sourceRevision ? physical.segments : [];
  };
  const hits = (slots ?? []).flatMap(site => {
    const target = site.reference.target;
    if (site.runtimeOnly || (use.kind === "element" ? !site.parameterKey : site.reference !== pure?.reference) ||
        target?.kind !== "collectionIndex" || site.reference.resolution !== "resolved" ||
        target.index.type?.kind !== "number" || !sameSpan(site.span, target.referenceSpan)) return [];
    const full = spans(site.span);
    return full.length === 1 ? [{ target, parameter: site.parameterKey, span: full[0]! }] : [];
  });
  const from = offset?.construction.from;
  const single = from?.target?.kind === "collectionIndex" && from.resolution === "resolved" &&
    from.target.index.type?.kind === "number" && sameSpan(from.span, from.target.referenceSpan) ? from.target : null;
  const full = single && spans(single.referenceSpan);
  if (single && full && full.length === 1) hits.push({ target: single, parameter: offset?.parameterKey ?? null, span: full[0]! });
  const hit = selectDslCaretTarget(hits, caret, source.normalizedSource.length);
  if (!hit) return null;
  const { target, parameter } = hit;
  let useId: string | undefined;
  let lowered: GeometryInputTarget | readonly GeometryInputTarget[] | undefined;
  let sourceOrder = pure?.sourceOrder;
  if (use.kind === "element") {
    useId = map.elementIdByStatementIndex.get(useIndex);
    if (!useId || !parameter || map.byElementId.get(useId)?.statementIndex !== useIndex ||
        compiled.sourceElementsByStatementIndex.get(useIndex)?.id !== useId) return null;
    lowered = compiled.moduleGeometryRuntime?.geometryInputTargetsByRuntimeElementId.get(useId)?.get(parameter) ??
      compiled.geometryInputTargetsByElementId?.get(useId)?.get(parameter);
    sourceOrder = compiled.scalarExecutionPositionByRuntimeElementId?.get(useId);
  }
  if (offset && target === single) {
    if (use.kind === "element" && (!lowered || !("kind" in lowered) || lowered.kind !== "geometryValue" ||
        lowered.occurrence.sourceStatementId !== offset.valueId || lowered.occurrence.instancePath.length ||
        lowered.occurrence.mappedMemberIndex !== undefined || lowered.occurrence.runtimeGeneration !== undefined)) return null;
    const endpoint = rootGeometrySpellingEndpoint(compiled, useIndex, offset.valueId);
    const branch = use.kind === "typedDeclaration"
      ? authoredGeometryConstructionAt(compiled, use, useIndex, statementId, caret, documentId)?.branch : [];
    if (!endpoint || !branch || (useId && endpoint.sourceExecutionPosition !== sourceOrder)) return null;
    const program = geometrySpellingProgramAtBranch(endpoint.rootConstruction, branch);
    if (program?.kind !== "offsetPoint" || program.from.kind !== "target" ||
        program.from.target.kind !== "geometryInputTarget" || program.from.target.geometryType !== "point") return null;
    lowered = program.from.target.target;
    sourceOrder = endpoint.sourceExecutionPosition;
  } else if (pure?.target.kind === "geometryInputTarget") {
    if (pure.target.geometryType !== target.expectedInterfaceType) return null;
    lowered = pure.target.target;
  }
  if (!lowered || !("kind" in lowered) || lowered.kind !== "collectionIndex" || !lowered.index ||
      lowered.collectionValueId !== target.collectionValueId || lowered.collectionLength !== target.collectionLength ||
      lowered.index.type?.kind !== "number" || !sameSpan(lowered.index.span, target.index.ast.span)) return null;

  const base = spans(target.nameSpan);
  const range = base[0];
  if (base.length === 1 && range && classifyDslCaretHit(range, caret, source.normalizedSource.length) !== "none") {
    if (source.normalizedSource.slice(range.from, range.to) !== target.source) return null;
    const parsed = parseDslSourceReference(target.source);
    if (parsed.kind !== "valid" || parsed.reference.pathText !== target.source) return null;
    const reference = parsed.reference;
    const lexical = resolveSourceLexicalPath(namespace, useIndex, reference.path);
    if (lexical.kind !== "resolved") return null;
    const { declaration } = lexical;
    const value = arrays.valuesByStatementIndex.get(declaration.statementIndex);
    if (declaration.kind !== "typedDeclaration" || !value?.value || value.ownerModuleDefinitionStatementIndex !== null ||
        value.statementId !== target.collectionValueId || declaration.statementId !== value.statementId ||
        value.type.elementType !== target.elementInterfaceType ||
        map.statementIdByStatementIndex?.get(declaration.statementIndex) !== declaration.statementId ||
        map.statementIndexByStatementId?.get(declaration.statementId) !== declaration.statementIndex) return null;
    return { declaration, reference, range, bindingProof: () => true };
  }

  const selected = scalarSite(source, compiled, useIndex, caret, lowered.index);
  if (selected?.node.kind !== "reference" || !selected.node.bindingId || !selected.node.type) return null;
  const { name, bindingId, nameSpan } = selected.node;
  const parsed = parseDslSourceReference(name);
  if (parsed.kind !== "valid" || parsed.reference.pathText !== name) return null;
  const reference = parsed.reference;
  const lexical = resolveSourceLexicalPath(namespace, useIndex, reference.path);
  if (lexical.kind !== "resolved") return null;
  const { declaration } = lexical;
  if (!originalBindingMatches(target.index, name, nameSpan, declaration, bindingId, documentId)) return null;
  const scopeId = compiled.bindingAnalysis?.catalog.scopeIndex.scopeOfStatement.get(useIndex);
  if (scopeId === undefined || sourceOrder === undefined) return null;
  const bindingProof = boundedConstProof(compiled, declaration, bindingId, sourceOrder, selected.binder,
    { scopeId, statementIndex: useIndex }, { kind: "ownerless" });
  return bindingProof ? { declaration, reference, range: selected.span, bindingProof } : null;
};

const indexedRecordFieldSpellingHitAt = (
  source:SourceSnapshot,compiled:CompiledDslDocument,use:DslStatement,caret:number,
  expression:ModuleScalarExpressionSemantic
) => {
  const physical = (span: DslSpan) => {
    const origin = exactPhysicalSpan(compiled.spans, use, span);
    return origin?.sourceRevision === source.sourceRevision && origin.segments.length === 1 ? origin.segments[0] : undefined;
  };
  const sites = expression.geometryProperties.flatMap(property => {
    const field = property.target;
    if (field?.kind !== "recordField" || field.record.kind !== "recordCollectionIndex") return [];
    const record = field.record;
    const receipt = field.valueType.kind === "array" ? expression.references.find(ref =>
      ref.resolution === "resolved" && ref.collectionElementType && sameSpan(ref.span, property.span) &&
      ref.target?.kind === "recordField" && ref.target.record.kind === "recordCollectionIndex" &&
      ref.target.record.collectionValueId === record.collectionValueId &&
      ref.target.field.recordStatementId === field.field.recordStatementId &&
      ref.target.field.fieldIndex === field.field.fieldIndex) : undefined;
    const indexedContents=!!receipt;
    if (!indexedContents && (!property.authoredOrdinaryMember || property.resolution !== "resolved")) return [];
    const base = physical(property.elementNameSpan);
    const index = indexedContents ? physical(field.record.index.ast.span) : undefined;
    const innerNode=(node:ScalarExpressionAst):ScalarExpressionAst|undefined=>{
      if(receipt?.recordFieldCollectionIndexSpan&&sameSpan(node.span,receipt.recordFieldCollectionIndexSpan)){
        const projected=node.kind==="recordFieldCollectionIndex"?node:node.kind==="referenceAccess"?projectAuthoredRecordFieldCollectionIndex(node):null;
        if(projected)return projected.index;
      }
      for(const child of scalarExpressionChildren(node)){
        const found=innerNode(child);if(found)return found;
      }
      return undefined;
    };
    const inner=receipt?innerNode(expression.ast):undefined;
    const innerSpan=inner?physical(inner.span):undefined;
    if (!base) return [];
    return [
      { property, span: base, base, indexedContents, indexCaret: "none" as const },
      ...(index ? [{ property, span: index, base, indexedContents, indexCaret: "outer" as const }] : []),
      ...(innerSpan&&inner ? [{ property, span:innerSpan,base,indexedContents,indexCaret:"inner" as const,inner }] : [])
    ];
  });
  return selectDslCaretTarget(sites, caret, source.normalizedSource.length);
};

const indexedRecordFieldSpellingAt = (
  source: SourceSnapshot, compiled: CompiledDslDocument, use: DslStatement, useIndex: number,
  caret: number, expression: ModuleScalarExpressionSemantic, ast: TypedScalarExpression, offset = 0
) => {
  const namespace = compiled.sourceLexicalNamespace;
  const records = namespace?.recordSemanticAnalysis;
  const arrays = namespace?.geometryArraySemanticAnalysis;
  const map = compiled.statementMap;
  const collections = compiled.typedDependencyGraph?.scalarCollectionOccurrences;
  if (!namespace || !records || !arrays || !map || !collections) return null;
  const hit=indexedRecordFieldSpellingHitAt(source,compiled,use,caret,expression);
  const selectedField = hit?.property.target;
  if (!hit || selectedField?.kind !== "recordField" || (!selectedField.type && !hit.indexedContents) ||
      selectedField.record.kind !== "recordCollectionIndex" || selectedField.collectionFieldPath ||
      selectedField.property !== undefined || selectedField.collectionIndex !== undefined) return null;
  const { property, base: range } = hit;
  const indexed = selectedField.record;
  const sourceTarget = indexed.collectionTarget;
  if (sourceTarget.kind !== "collectionValue" || !sameSpan(indexed.nameSpan, property.elementNameSpan) ||
      source.normalizedSource.slice(range.from, range.to) !== indexed.source || indexed.source !== property.geometryName ||
      indexed.index.type?.kind !== "number") return null;
  const parsed = parseDslSourceReference(indexed.source);
  if (parsed.kind !== "valid" || parsed.reference.pathText !== indexed.source) return null;
  const reference = parsed.reference;
  const lexical = resolveSourceLexicalPath(namespace, useIndex, reference.path);
  if (lexical.kind !== "resolved") return null;
  const { declaration } = lexical;
  const { statementId, statementIndex } = declaration;
  const sourceValue = arrays.genericValuesByStatementIndex.get(statementIndex);
  if (declaration.kind !== "typedDeclaration" || !sourceValue?.value ||
      sourceValue.statementId !== statementId || sourceValue.ownerModuleDefinitionStatementIndex !== null ||
      sourceTarget.statementId !== statementId || sourceTarget.statementIndex !== statementIndex ||
      indexed.collectionValueId !== statementId ||
      map.statementIdByStatementIndex?.get(statementIndex) !== statementId ||
      map.statementIndexByStatementId?.get(statementId) !== statementIndex) return null;
  const element = sourceValue.valueType.elementType;
  if (element.kind !== "record" || element.identity !== indexed.typeIdentity) return null;
  const path = selectedField.fieldPath ?? [selectedField.field];
  const leaf = path.at(-1);
  if (!leaf || leaf.recordStatementId !== selectedField.field.recordStatementId ||
      leaf.fieldIndex !== selectedField.field.fieldIndex) return null;
  const names: string[] = [];
  let currentDefinition = indexed.typeIdentity;
  for (const [i, identity] of path.entries()) {
    const definition = records.definitionsByStatementId.get(currentDefinition);
    if (!definition || identity.recordStatementId !== definition.statementId) return null;
    const field = readableRecordFields(definition).find(field => field.fieldIndex === identity.fieldIndex);
    if (!field) return null;
    names.push(field.name);
    if (i < path.length - 1) {
      if (field.type.kind !== "record" || !field.type.identity) return null;
      currentDefinition = field.type.identity;
    } else if (field.name !== selectedField.fieldName || field.type.kind !== selectedField.valueType.kind) return null;
  }
  if (property.property !== names.join(".")) return null;

  const firstIndex = indexed.index.ast;
  const local = (span: DslSpan) => ({ start: span.start - offset, end: span.end - offset });
  const token = local(property.span);
  const actual = findTypedSpellingNode(ast, token, (node): node is TypedScalarCollectionIndexNode =>
    node.kind === "collectionIndex" && sameSpan(node.nameSpan, token));
  if (!actual || actual.node.index.type?.kind !== "number") return null;
  const projection = actual.node.collectionValueId ? collections.get(actual.node.collectionValueId) : undefined;
  if (!hit.indexedContents) {
    const projectedId = recordFieldCollectionValueIdFor(statementId, selectedField.field, path);
    if (actual.node.collectionValueId !== projectedId || projection?.kind !== "recordField" ||
        projection.sourceValueId !== statementId || projection.field.recordStatementId !== leaf.recordStatementId ||
        projection.field.fieldIndex !== leaf.fieldIndex || actual.node.name !== indexed.source ||
        actual.node.collectionLength !== indexed.collectionLength || !sameSpan(actual.node.index.span, local(firstIndex.span)) ||
        JSON.stringify(actual.node.type) !== JSON.stringify(projection.field.type)) return null;
    const projectedPath = projection.field.fieldPath ?? [projection.field];
    if (projectedPath.length !== path.length || projectedPath.some((field, i) =>
      field.recordStatementId !== path[i]?.recordStatementId || field.fieldIndex !== path[i]?.fieldIndex)) return null;
  } else {
    if (actual.node.name !== indexed.source + "." + property.property) return null;
    if (firstIndex.kind === "numberLiteral" && Number.isInteger(firstIndex.value) && firstIndex.value >= 0) {
      const member = indexed.members?.[firstIndex.value];
      const count=indexed.collectionLength??indexed.members?.length??collectionSelectionUpperBoundForValueId(arrays,statementId);
      if ((member&&member.typeIdentity!==indexed.typeIdentity)||(!member&&(count===null||firstIndex.value>=count))||!projection ||
          actual.node.collectionValueId !== recordFieldContentsIdForOrdinal(indexed,firstIndex.value,path,id=>id)) return null;
    } else {
      const selection=actual.node.collectionSelection;
      const count=indexed.collectionLength??indexed.members?.length??collectionSelectionUpperBoundForValueId(arrays,statementId);
      if(actual.node.collectionValueId!==null||!selection||count===undefined||count===null||
         selection.candidateValueIds.length!==count||!sameSpan(selection.index.span,local(firstIndex.span))||
         selection.index.type?.kind!=="number"||selection.candidateValueIds.some((id,i)=>
           id!==recordFieldContentsIdForOrdinal(indexed,i,path,value=>value)||!collections.has(id)))return null;
    }
  }
  if (hit.indexCaret==="none") return { declaration, reference, range, bindingProof: (candidate: string) => !shadows(actual.binder, candidate) };

  // The exact authored outer index is now owned by the same consumer AST.
  const selector=hit.indexCaret==="outer"?actual.node.collectionSelection?.index:actual.node.index;
  const authoredIndex=hit.indexCaret==="outer"?firstIndex:"inner" in hit?hit.inner:undefined;
  if(!selector||!authoredIndex||!sameSpan(selector.span,local(authoredIndex.span)))return null;
  const read = scalarSite(source, compiled, useIndex, caret, selector, offset, actual.binder);
  if (read?.node.kind !== "reference" || !read.node.bindingId || !read.node.type) return null;
  const { name, nameSpan, bindingId } = read.node;
  const parsedIndex = parseDslSourceReference(name);
  if (parsedIndex.kind !== "valid" || parsedIndex.reference.pathText !== name) return null;
  const indexReference = parsedIndex.reference;
  const indexLookup = resolveSourceLexicalPath(namespace, useIndex, indexReference.path);
  if (indexLookup.kind !== "resolved") return null;
  const indexDecl = indexLookup.declaration;
  const documentId = compiled.moduleRuntimeContext?.rootDocumentId ??
    (compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis)?.documentId;
  const scopeId = compiled.bindingAnalysis?.catalog.scopeIndex.scopeOfStatement.get(useIndex);
  if (scopeId === undefined || !originalBindingMatches(hit.indexCaret==="outer"?indexed.index:expression, name, {start:nameSpan.start+offset,end:nameSpan.end+offset}, indexDecl, bindingId, documentId)) return null;
  const useId=map.statementIdByStatementIndex?.get(useIndex);
  const version=useId?compiled.bindingVersions?.versionsById.get(useId):undefined;
  const elementId=map.elementIdByStatementIndex.get(useIndex);
  const sourceOrder=version?.control.kind==="linear"?version.sourceOrder:
    elementId?compiled.scalarExecutionPositionByRuntimeElementId?.get(elementId):undefined;
  if(sourceOrder===undefined)return null;
  const bindingProof = boundedConstProof(compiled, indexDecl, bindingId, sourceOrder, read.binder,
    { scopeId, statementIndex: useIndex }, { kind: "ownerless" });
  return bindingProof ? { declaration: indexDecl, reference: indexReference, range: read.span, bindingProof } : null;
};


const rootRecordSpellingSite = (compiled: CompiledDslDocument, useIndex: number, statementId: string) => {
  const semantic = compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis;
  const records = compiled.sourceLexicalNamespace?.recordSemanticAnalysis;
  const value = records?.valuesByStatementIndex.get(useIndex);
  const moduleValue = semantic?.rootRecordValuesByStatementId.get(statementId);
  if (!value || value.statementId !== statementId || value.inlineCollectionMember || !value.typeIdentity ||
      !moduleValue || moduleValue.value.statementId !== statementId || moduleValue.value.statementIndex !== useIndex ||
      moduleValue.value.typeIdentity !== value.typeIdentity || moduleValue.target?.kind !== "recordValue" ||
      moduleValue.target.statementId !== statementId || moduleValue.target.statementIndex !== useIndex ||
      moduleValue.target.typeIdentity !== value.typeIdentity) return null;
  return { value, moduleValue };
};

const wholeRecordSpellingAt = (
  source: SourceSnapshot, compiled: CompiledDslDocument, use: DslStatement, useIndex: number, statementId: string,
  caret: number
) => {
  const namespace = compiled.sourceLexicalNamespace;
  const records = namespace?.recordSemanticAnalysis;
  const map = compiled.statementMap;
  const root = rootRecordSpellingSite(compiled, useIndex, statementId);
  if (!namespace || !records || !map || !root || use.kind !== "typedDeclaration") return null;
  const physical = (span: DslSpan) => {
    const proof = exactPhysicalSpan(compiled.spans, use, span);
    return proof?.sourceRevision === source.sourceRevision ? proof.segments : [];
  };
  const touches = (span: { from: number; to: number }) =>
    classifyDslCaretHit(span, caret, source.normalizedSource.length) !== "none";
  const select = (node: ModuleRecordValueExpressionSemantic | null):
    Extract<ModuleRecordValueExpressionSemantic, { kind: "reference" }> | null => {
    if (!node || !physical(node.span).some(touches)) return null;
    if (node.kind === "reference") return node;
    if (node.kind === "if") return select(node.thenBranch) ?? select(node.elseBranch);
    if (node.kind === "coalesce") return select(node.left) ?? select(node.right);
    return null;
  };
  const chosen = select(root.moduleValue.valueExpression);
  const ref = chosen?.reference;
  const target = ref?.target;
  if (!ref || !chosen || !sameSpan(chosen.span, ref.span) || ref.resolution !== "resolved" ||
      ref.typeIdentity !== root.value.typeIdentity || target?.kind !== "recordValue" ||
      target.typeIdentity !== root.value.typeIdentity) return null;
  const spans = physical(ref.span);
  const range = spans[0];
  if (spans.length !== 1 || !range || source.normalizedSource.slice(range.from, range.to) !== ref.source) return null;
  const parsed = parseDslSourceReference(ref.source);
  if (parsed.kind !== "valid" || parsed.reference.pathText !== ref.source) return null;
  const reference = parsed.reference;
  const lexical = resolveSourceLexicalPath(namespace, useIndex, reference.path);
  if (lexical.kind !== "resolved") return null;
  const { declaration } = lexical;
  if (declaration.kind !== "recordValue" || declaration.statementId !== target.statementId ||
      declaration.statementIndex !== target.statementIndex ||
      map.statementIdByStatementIndex?.get(declaration.statementIndex) !== declaration.statementId ||
      map.statementIndexByStatementId?.get(declaration.statementId) !== declaration.statementIndex) return null;
  const original = records.valuesByStatementIndex.get(declaration.statementIndex);
  if (!original || original.statementId !== target.statementId || original.typeIdentity !== target.typeIdentity ||
      original.inlineCollectionMember) return null;
  return { declaration, reference, range, bindingProof: () => true };
};

const recordConstructorScalarOccurrence = (
  source: SourceSnapshot, compiled: CompiledDslDocument, use: DslStatement, useIndex: number, statementId: string,
  caret: number
): ScalarOccurrence | null => {
  const root = rootRecordSpellingSite(compiled, useIndex, statementId);
  const catalog = compiled.bindingAnalysis?.catalog;
  const graph = compiled.bindingVersions;
  const scopeId = catalog?.scopeIndex.scopeOfStatement.get(useIndex);
  if (!root || !catalog || !graph || scopeId === undefined || !root.value.constructor) return null;
  const field = root.moduleValue.fields.find(candidate => {
    if (candidate.defaultOrigin || candidate.field.recordStatementId !== root.value.typeIdentity) return false;
    const physical = exactPhysicalSpan(compiled.spans, use, candidate.valueSpan);
    return physical?.sourceRevision === source.sourceRevision && physical.segments.some(segment =>
      classifyDslCaretHit(segment, caret, source.normalizedSource.length) !== "none");
  });
  if (!field?.expression?.type) return null;
  const ownerId = recordScalarBindingIdForPath(statementId, [field.field]);
  const owner = catalog.bindingsById.get(ownerId);
  const versionIds = graph.versionIdsByBindingId.get(ownerId);
  const version = versionIds?.length === 1 ? graph.versionsById.get(versionIds[0]!) : undefined;
  if (owner?.kind !== "typed" || owner.statementIndex !== useIndex || owner.resolutionMode !== "preResolvedOnly" ||
      !version?.initializer || version.bindingId !== ownerId || version.initialState.kind !== "uncomputed") return null;
  const selected = scalarSite(source, compiled, useIndex, caret, version.initializer);
  if (!selected) return null;
  const { nameSpan } = nameAndSpan(selected.node);
  if (nameSpan.start < field.valueSpan.start || nameSpan.end > field.valueSpan.end) return null;
  return { selected, nameSpan, sourceExpression: field.expression, sourceOrder: version.sourceOrder,
    resolutionSite: { statementIndex: useIndex, scopeId }, ownerSite: { kind: "initializer", bindingId: ownerId } };
};

const recordFieldSpellingAt = (
  source: SourceSnapshot, compiled: CompiledDslDocument, use: DslStatement, useIndex: number,
  selected: Selected, sourceExpression: ModuleScalarExpressionSemantic | undefined, sourceOrder: number, offset = 0
) => {
  const { node } = selected;
  const namespace = compiled.sourceLexicalNamespace;
  const records = namespace?.recordSemanticAnalysis;
  const semantic = compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis;
  const map = compiled.statementMap;
  const graph = compiled.bindingVersions;
  if (node.kind !== "reference" || !node.bindingId || !node.type || !records || !namespace ||
      !semantic || !map || !graph) return null;
  // The checker flattens a record field to one scalar reference node. Read
  // only that already-selected token's spelling; never reparse its expression.
  const authored = parseDslAuthoredGeometryOperandReference(node.name);
  const parts = authored?.postfix;
  if (!authored || !parts?.length || !parts.every(part => part.kind === "member" && !part.optional)) return null;
  const tokenStart = node.nameSpan.start + offset;
  const logical = { start: tokenStart + authored.pathRange.start, end: tokenStart + authored.pathRange.end };
  const physical = exactPhysicalSpan(compiled.spans, use, logical);
  const range = physical?.segments[0];
  if (physical?.sourceRevision !== source.sourceRevision || physical.segments.length !== 1 || !range ||
      source.normalizedSource.slice(range.from, range.to) !== authored.pathText) return null;
  const reference = authored;
  const lexical = resolveSourceLexicalPath(namespace, useIndex, reference.path);
  if (lexical.kind !== "resolved") return null;
  const { declaration } = lexical;
  if (declaration.kind !== "recordValue" ||
      map.statementIdByStatementIndex?.get(declaration.statementIndex) !== declaration.statementId ||
      map.statementIndexByStatementId?.get(declaration.statementId) !== declaration.statementIndex) return null;
  const current = records.valuesByStatementIndex.get(declaration.statementIndex);
  const definition = current?.typeIdentity && records.definitionsByStatementId.get(current.typeIdentity);
  if (!current || current.statementId !== declaration.statementId || !definition || current.inlineCollectionMember) return null;
  const name = parts.map(part => part.kind === "member" ? part.name : "").join(".");
  const resolved = resolveRecordMember(definition, id => records.definitionsByStatementId.get(id), name);
  if (!resolved?.type || resolved.property !== undefined || resolved.collectionIndex !== undefined ||
      resolved.collectionFieldPath !== undefined ||
      source.normalizedSource.slice(range.to, selected.span.to) !== "." + name) return null;
  const path = resolved.fieldPath;
  if (sourceExpression) {
    const logicalSpan = { start: tokenStart, end: node.nameSpan.end + offset };
    const refs = sourceExpression.geometryProperties.filter(property => property.authoredOrdinaryMember &&
      property.resolution === "resolved" && property.target?.kind === "recordField" &&
      sameSpan(property.span, logicalSpan) && sameSpan(property.elementNameSpan, logical) && property.property === name);
    const member = refs.length === 1 ? refs[0]?.target : undefined;
    if (member?.kind !== "recordField" || member.record.kind !== "recordValue" ||
        member.record.statementId !== declaration.statementId || member.record.statementIndex !== declaration.statementIndex ||
        member.record.typeIdentity !== current.typeIdentity ||
        member.field.recordStatementId !== resolved.field.identity.recordStatementId ||
        member.field.fieldIndex !== resolved.field.fieldIndex ||
        JSON.stringify(member.fieldPath ?? [member.field]) !== JSON.stringify(path)) return null;
  }

  // The receiver remains the authored alias. Runtime scalar lowering may
  // share a backing field, so follow only this value's exact semantic alias
  // chain before comparing the resulting field slot and its version.
  const seen = new Set<string>();
  let id = declaration.statementId;
  while (!seen.has(id)) {
    seen.add(id);
    const value = semantic.rootRecordValuesByStatementId.get(id);
    if (!value || value.value.statementId !== id || value.value.typeIdentity !== current.typeIdentity) return null;
    if (recordScalarBindingIdForPath(id, path) === node.bindingId) break;
    const alias = value.valueExpression;
    if (alias?.kind !== "reference" || alias.reference.resolution !== "resolved" ||
        alias.reference.target?.kind !== "recordValue" || alias.reference.target.typeIdentity !== current.typeIdentity ||
        seen.has(alias.reference.target.statementId)) return null;
    id = alias.reference.target.statementId;
  }
  if (recordScalarBindingIdForPath(id, path) !== node.bindingId) return null;
  const version = readBindingVersionAtPosition(graph, node.bindingId, beforeStatement(sourceOrder));
  if (!version?.initializer || version.bindingId !== node.bindingId || version.initialState.kind !== "uncomputed") return null;
  const bindingProof = (candidate: string) => !shadows(selected.binder, candidate);
  return { declaration, reference, range, bindingProof };
};

const escapedCarryProof = (
  compiled: CompiledDslDocument, declaration: SourceLexicalDeclaration, occurrence: ScalarOccurrence
) => {
  const { selected: { node, binder }, resolutionSite, ownerSite, sourceExpression, nameSpan, sourceOrder } = occurrence;
  const map = compiled.statementMap;
  const graph = compiled.bindingVersions;
  const catalog = compiled.bindingAnalysis?.catalog;
  if (declaration.kind !== "carry" || declaration.statement.kind !== "element" ||
      declaration.statement.type !== "forGroup" || node.kind !== "reference" || !node.bindingId ||
      !declaration.nameSpan || !catalog || !map || !graph) return null;
  const id = bindingIdForStableStatementId(declaration.statementId);
  const ownerId = map.statementIdByStatementIndex?.get(declaration.statementIndex);
  if (!ownerId || map.statementIndexByStatementId?.get(ownerId) !== declaration.statementIndex || node.bindingId !== id) return null;
  const plan = graph.immutableForGroups?.get(ownerId);
  const control = plan?.executionOwner;
  const binding = catalog.bindingsById.get(id);
  const clause = declaration.statement.forCarries?.find(item => item.name === declaration.name &&
    sameSpan(item.nameSpan, declaration.nameSpan!));
  if (!clause || !control || !plan || plan.ownerStatementId !== ownerId ||
      !Number.isFinite(control.exitSourceOrder) || sourceOrder <= control.exitSourceOrder ||
      binding?.kind !== "typed" || binding.mutability !== "const" || binding.resolutionMode !== "sourceLookup" ||
      binding.statementIndex !== declaration.statementIndex || binding.effectiveScopeId !== control.scopeId ||
      !binding.nameSpan || !sameSpan(binding.nameSpan, clause.nameSpan)) return null;
  const carries = plan.carries.filter(carry => carry.bindingId === id);
  if (carries.length !== 1 || !sameSpan(carries[0]!.initializer.span, clause.initializerSpan)) return null;
  if (sourceExpression) {
    const refs = sourceExpression.references.filter(ref => ref.name === node.name && sameSpan(ref.nameSpan, nameSpan) &&
      ref.resolution === "resolved" && ref.target?.kind === "moduleLocal" && ref.target.carryBindingId !== undefined &&
      ref.target.statementId === ownerId && ref.target.statementIndex === declaration.statementIndex);
    if (refs.length !== 1) return null;
  }
  return (name: string): boolean => {
    if (shadows(binder, name)) return false;
    const resolved = resolveCurrentBindingReference(catalog, name, resolutionSite, ownerSite);
    return resolved?.kind === "resolved" && resolved.binding === binding;
  };
};

const recordDefinitionSpellingAt = (
  source: SourceSnapshot, compiled: CompiledDslDocument, use: DslStatement, useIndex: number, caret: number
) => {
  if (use.kind !== "recordComputedField" && use.kind !== "recordDefinition") return null;
  const namespace = compiled.sourceLexicalNamespace;
  const records = namespace?.recordSemanticAnalysis;
  const map = compiled.statementMap;
  const catalog = compiled.bindingAnalysis?.catalog;
  const templates = compiled.recordDefinitionScalarTemplates;
  const lookupIndex = use.kind === "recordDefinition" ? useIndex : use.enclosing?.statementIndex;
  if (!namespace || !map || !records || !catalog || !templates || lookupIndex === undefined) return null;
  const owner = compiled.statements[lookupIndex];
  const definition = records.definitionsByStatementIndex.get(lookupIndex);
  const definitionId = map.statementIdByStatementIndex?.get(lookupIndex);
  if (!definitionId || map.statementIndexByStatementId?.get(definitionId) !== lookupIndex || !definition ||
      records.definitionsByStatementId.get(definition.statementId) !== definition || definition.statementIndex !== lookupIndex ||
      owner?.kind !== "recordDefinition" || owner.sourceRevision !== source.sourceRevision || owner.name !== definition.name) return null;
  const rootId = compiled.moduleRuntimeContext?.rootDocumentId;
  if (definition.statementId !== (rootId ? documentRecordTypeIdentity(rootId, definitionId) : definitionId)) return null;

  let templateId: string;
  let initializerSpan: DslSpan | undefined;
  if (use.kind === "recordComputedField") {
    const computed = definition.computedFields?.find(field => field.name === use.name &&
      field.source.sourceRevision === source.sourceRevision && field.source.documentRange.from === use.documentRange.from &&
      field.source.documentRange.to === use.documentRange.to && use.nameSpan && sameSpan(field.nameSpan, use.nameSpan));
    if (!computed || computed.identity.recordStatementId !== definition.statementId) return null;
    initializerSpan = use.payloadSpans.initializer;
    templateId = recordScalarBindingIdForPath(recordComputedReceiverKeyFor(definition.statementId), [computed.identity]);
  } else {
    const field = definition.fields.find(item => {
      const span = item.defaultInitializer?.span;
      const physical = span && exactPhysicalSpan(compiled.spans, use, span);
      return physical?.sourceRevision === source.sourceRevision && physical.segments.some(segment =>
        classifyDslCaretHit(segment, caret, source.normalizedSource.length) !== "none");
    });
    if (!field || field.identity.recordStatementId !== definition.statementId) return null;
    initializerSpan = field.defaultInitializer?.span;
    templateId = recordDefaultKeyFor(definition.statementId, field.fieldIndex);
  }
  const scopeId = catalog.scopeIndex.scopeOfStatement.get(lookupIndex);
  const template = templates.get(templateId);
  if (scopeId === undefined || !template || !initializerSpan || template.initializer.span.start < initializerSpan.start ||
      template.initializer.span.end > initializerSpan.end) return null;
  const selected = scalarSite(source, compiled, useIndex, caret, template.initializer);
  if (!selected || selected.node.kind !== "reference" || !selected.node.bindingId || !selected.node.type ||
      selected.node.optionalCollectionMatch) return null;
  const { name, nameSpan, bindingId } = selected.node;
  const parsed = parseDslSourceReference(name);
  if (parsed.kind !== "valid" || parsed.reference.pathText !== name) return null;
  const reference = parsed.reference;
  const lexical = resolveSourceLexicalPath(namespace, lookupIndex, reference.path);
  if (lexical.kind !== "resolved") return null;
  const { declaration } = lexical;
  if (declaration.kind !== "typedDeclaration" || bindingIdForStableStatementId(declaration.statementId) !== bindingId ||
      map.statementIdByStatementIndex?.get(declaration.statementIndex) !== declaration.statementId ||
      map.statementIndexByStatementId?.get(declaration.statementId) !== declaration.statementIndex) return null;
  const refs = template.references.filter(ref => ref.fromBindingId === templateId && ref.name === name &&
    ref.span && sameSpan(ref.span, nameSpan) && ref.resolution.kind === "resolved" && ref.resolution.binding.id === bindingId &&
    ref.resolution.binding.statementIndex === declaration.statementIndex && ref.resolution.binding.resolutionMode === "sourceLookup");
  if (refs.length !== 1) return null;
  const binding = catalog.bindingsById.get(bindingId);
  if (binding?.kind !== "typed" || binding.mutability !== "const" ||
      binding.statementIndex !== declaration.statementIndex || binding.resolutionMode !== "sourceLookup") return null;
  // A definition-site validation template is not a scalar initializer
  // owner in the runtime catalog. Resolve in the definition scope, not in
  // any constructed record instance, and never offer the symbolic self.
  const bindingProof = (candidate: string) => {
    if (shadows(selected.binder, candidate)) return false;
    const result = resolveCurrentBindingReference(catalog, candidate, { scopeId, statementIndex: lookupIndex }, { kind: "ownerless" });
    return result?.kind === "resolved" && result.binding === binding;
  };
  return { declaration, reference, range: selected.span, lookupIndex, bindingProof };
};

const resolvedScalarOccurrenceSpellingAt = (
  source: SourceSnapshot, compiled: CompiledDslDocument, use: DslStatement, useIndex: number,
  caret: number, occurrence: ScalarOccurrence
) => {
  const map = compiled.statementMap;
  const namespace = compiled.sourceLexicalNamespace;
  const semantic = compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis;
  const documentId = compiled.moduleRuntimeContext?.rootDocumentId ?? semantic?.documentId;
  if (!map || !namespace || !semantic || semantic.documentId !== documentId) return null;
  const { selected: { node, span: range, binder }, nameSpan, sourceExpression, ownerSite, resolutionSite, sourceOrder } = occurrence;
  if (!node.type) return null;
  if (node.kind === "collectionIndex" || (node.kind === "geometryProperty" && node.collectionValueId !== undefined))
    return collectionSpellingAt(source, compiled, use, useIndex, occurrence);
  if (node.kind === "reference") {
    const record = recordFieldSpellingAt(source, compiled, use, useIndex, occurrence.selected, sourceExpression,
      sourceOrder, nameSpan.start - node.nameSpan.start);
    if (record) {
      // The typed node spans the entire flattened field token, but only the
      // authored receiver is a spelling site.
      return classifyDslCaretHit(record.range, caret, source.normalizedSource.length) !== "none" ? record : null;
    }
  }
  const { name } = nameAndSpan(node);
  const parsed = parseDslSourceReference(name);
  if (parsed.kind !== "valid" || parsed.reference.pathText !== name) return null;
  const reference = parsed.reference;
  const original = resolveSourceLexicalPath(namespace, useIndex, reference.path);
  if (original.kind !== "resolved") return null;
  const { declaration } = original;
  if (node.kind === "geometryProperty") {
    // An immutable geometry value has a different authority from a drawable,
    // even when both evaluate to the same coordinates. Require the authored
    // declaration to match the compiler's actual family and occurrence.
    const targetIndex = declaration.statementIndex;
    if (map.statementIdByStatementIndex?.get(targetIndex) !== declaration.statementId ||
        map.statementIndexByStatementId?.get(declaration.statementId) !== targetIndex ||
        node.collectionValueId !== undefined || node.geometryCarryBindingId || node.geometryValueBinderId ||
        node.geometryCollectionPropertyArgument || node.forGroupOccurrenceTemplateElementId) return null;
    const drawableMatches = (index: number, statementId: string) => {
      const id = map.elementIdByStatementIndex.get(index);
      return Boolean(id && id === node.elementId && !node.geometryValueOccurrence &&
        map.statementIdByStatementIndex?.get(index) === statementId &&
        map.statementIndexByStatementId?.get(statementId) === index &&
        map.byElementId.get(id)?.statementIndex === index &&
        compiled.sourceElementsByStatementIndex.get(index)?.id === id);
    };
    let runtimeTarget = { kind: "sourceGeometryProperty" as "sourceGeometryProperty" | "geometryValueProperty",
      statementId: declaration.statementId, statementIndex: targetIndex };
    if (declaration.kind === "typedDeclaration") {
      const value = semantic.geometryValuesByStatementIndex.get(targetIndex);
      if (!value || isInlineGeometryOperand(value) || value.statementId !== declaration.statementId ||
          value.statementIndex !== targetIndex || semantic.geometryValuesByStatementId.get(declaration.statementId) !== value ||
          value.ownerModuleDefinitionStatementId !== null || value.ownerModuleDefinitionStatementIndex !== null ||
          (value.identity && (value.identity.documentId !== documentId || value.identity.localIdentity !== declaration.statementId))) return null;
      const backing = value.backingTarget;
      if (backing) {
        // The lexical candidate must still be the immutable alias, not this
        // drawable: distinct aliases of the same geometry are distinct sites.
        if (backing.kind !== "sourceGeometry" || value.initializer?.resolution !== "resolved" ||
            value.initializer.target?.kind !== "sourceGeometry" ||
            value.initializer.target.statementId !== backing.statementId ||
            value.initializer.target.statementIndex !== backing.statementIndex ||
            (backing.identity && (backing.identity.documentId !== documentId || backing.identity.localIdentity !== backing.statementId)) ||
            !drawableMatches(backing.statementIndex, backing.statementId)) return null;
        runtimeTarget = { kind: "sourceGeometryProperty", statementId: backing.statementId, statementIndex: backing.statementIndex };
      } else {
        const occurrence = node.geometryValueOccurrence;
        if (node.elementId !== null || occurrence?.sourceStatementId !== declaration.statementId ||
            occurrence.instancePath.length !== 0 || occurrence.mappedMemberIndex !== undefined ||
            occurrence.runtimeGeneration !== undefined) return null;
        runtimeTarget = { kind: "geometryValueProperty", statementId: declaration.statementId, statementIndex: targetIndex };
      }
    } else if (declaration.kind !== "geometry" || !drawableMatches(targetIndex, declaration.statementId)) return null;

    const offset = nameSpan.start - node.elementNameSpan.start;
    const useLogical = compiled.spans.logicalStatementByRangeFrom.get(use.documentRange.from);
    const propertySpan = { start: node.propertySpan.start + offset, end: node.propertySpan.end + offset };
    const suffix = useLogical?.logicalText.slice(nameSpan.end, propertySpan.end);
    // Effective width has two authored selectors, but the canonical
    // property key is dotted. Borrow the actual direct drawable, final
    // stage and source proof; do not treat other dotted keys as selectors.
    if (node.property === "style.width") {
      if (suffix !== "#style#width" || !sourceExpression || runtimeTarget.kind !== "sourceGeometryProperty" ||
          node.stagePath?.length !== 1 || node.stagePath[0] !== "final") return null;
    } else if (suffix !== "#" + node.property) return null;
    if (sourceExpression) {
      const props = sourceExpression.geometryProperties.filter(property => property.geometryName === name &&
        sameSpan(property.elementNameSpan, nameSpan) && sameSpan(property.propertySpan, propertySpan));
      const ref = props.length === 1 ? props[0] : undefined;
      const target = ref?.target;
      if (ref?.resolution !== "resolved" || !target ||
          target.kind !== runtimeTarget.kind || target.statementId !== runtimeTarget.statementId ||
          target.statementIndex !== runtimeTarget.statementIndex ||
          (target.identity && (target.identity.documentId !== documentId ||
            target.identity.localIdentity !== runtimeTarget.statementId)) || target.property !== node.property ||
          JSON.stringify(target.stagePath ?? []) !== JSON.stringify(node.stagePath ?? [])) return null;
    }
    const bindingProof = (candidate: string) => !shadows(binder, candidate);
    return { declaration, reference, range, bindingProof };
  }
  if (!node.bindingId || node.optionalCollectionMatch) return null;
  if (declaration.kind === "carry") {
    const bindingProof = escapedCarryProof(compiled, declaration, occurrence);
    return bindingProof ? { declaration, reference, range, bindingProof } : null;
  }
  if (sourceExpression && !originalBindingMatches(sourceExpression, name, nameSpan, declaration, node.bindingId, documentId)) return null;
  const bindingProof = boundedConstProof(compiled, declaration, node.bindingId, sourceOrder, binder, resolutionSite, ownerSite);
  return bindingProof ? { declaration, reference, range, bindingProof } : null;
};

const resolvedScalarExpressionSpellingAt = (
  source: SourceSnapshot, compiled: CompiledDslDocument, use: DslStatement, useIndex: number, caret: number,
  authored: ModuleScalarExpressionSemantic, lowered: TypedScalarExpression, sourceOrder: number,
  resolutionSite: BindingReferenceSite, ownerSite: ScalarOccurrence["ownerSite"], binder: LocalBinder | null = null
) => {
  // The authored double-selector receiver/outer ordinal owns this token.
  // A generic scalar proof must not bypass a failed selected-member proof.
  if(indexedRecordFieldSpellingHitAt(source,compiled,use,caret,authored)?.indexedContents){
    const result=indexedRecordFieldSpellingAt(source,compiled,use,useIndex,caret,authored,lowered);
    return result&&!shadows(binder,result.reference.pathText)?{
      ...result,bindingProof:(candidate:string)=>!shadows(binder,candidate)&&result.bindingProof(candidate)
    }:null;
  }
  const selected = scalarSite(source, compiled, useIndex, caret, lowered, 0, binder);
  if (selected) {
    return resolvedScalarOccurrenceSpellingAt(source, compiled, use, useIndex, caret, {
      selected, nameSpan: nameAndSpan(selected.node).nameSpan, sourceExpression: authored,
      sourceOrder, resolutionSite, ownerSite
    });
  }
  const result = indexedRecordFieldSpellingAt(source, compiled, use, useIndex, caret, authored, lowered) ??
    optionalRecordSpellingAt(source, compiled, use, useIndex, caret, authored, lowered) ??
    geometryBuiltinSpellingAt(source, compiled, use, useIndex, caret, authored, lowered);
  return result && !shadows(binder, result.reference.pathText) ? {
    ...result, bindingProof: (candidate: string) => !shadows(binder, candidate) && result.bindingProof(candidate)
  } : null;
};

/** One physical header token may feed multiple generated geometry programs.
 * Admit its alternate spelling only when every exact part agrees on the
 * authored range and declaration and independently proves the candidate. */
const generatedHeaderScalarSpellingAt = (
  source: SourceSnapshot, compiled: CompiledDslDocument, head: Extract<DslStatement,{kind:"extract"}>,
  headIndex: number, caret: number
) => {
  const entries=generatedPartSourceValuesForSpelling(compiled,head,headIndex);
  const scopes=compiled.bindingAnalysis?.catalog.scopeIndex;
  if(!entries?.length||!scopes)return null;
  const proofs: NonNullable<ReturnType<typeof resolvedScalarExpressionSpellingAt>>[]=[];
  for(const {index,member,statementId,value} of entries){
    const construction=value.construction;
    const endpoint=rootGeometrySpellingEndpoint(compiled,index,statementId);
    const program=endpoint?.rootConstruction;
    const sourceOrder=endpoint?.sourceExecutionPosition;
    const scopeId=scopes.scopeOfStatement.get(index);
    if(!construction||program?.kind!==construction.kind||sourceOrder===undefined||!Number.isFinite(sourceOrder)||!scopeId)return null;
    const lowered=typedScalarSlots(program);
    const hits=scalarSlots(construction).flatMap((authored,ordinal)=>{
      if(!authored?.type||!lowered[ordinal])return [];
      const span=authored.ast.span;
      if(!Object.values(head.payloadSpans).some(candidate=>sameSpan(candidate,span)))return [];
      const exact=exactPhysicalSpan(compiled.spans,head,span);
      if(exact?.sourceRevision!==source.sourceRevision||!exact.segments.some(range=>
          classifyDslCaretHit(range,caret,source.normalizedSource.length)!=="none"))return [];
      const proof=resolvedScalarExpressionSpellingAt(source,compiled,member,index,caret,authored,lowered[ordinal]!,sourceOrder,
        {scopeId,statementIndex:index},{kind:"ownerless"});
      return proof?[proof]:[];
    });
    if(hits.length!==1)return null;
    proofs.push(hits[0]!);
  }
  const first=proofs[0]!;
  if(proofs.some(proof=>proof.range.from!==first.range.from||proof.range.to!==first.range.to||
      proof.reference.pathText!==first.reference.pathText||!sameSourceLexicalDeclaration(proof.declaration,first.declaration)))return null;
  return {...first,bindingProof:(candidate:string)=>proofs.every(proof=>proof.bindingProof(candidate))};
};

/** Approved shorthand A for an exact same-name supplied value
 * supplied in a local call. Never lose a checked earlier argument slot. */
export const localModuleSameNameArgumentSpellingEdits = (
  source: SourceSnapshot, compiled: CompiledDslDocument, useIndex: number, caret: number
) => {
  const use = compiled.statements[useIndex];
  const map = compiled.statementMap;
  const namespace = compiled.sourceLexicalNamespace;
  const analysis = compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis;
  if (use?.kind !== "moduleInstance" || use.sourceRevision !== source.sourceRevision ||
      !compiled.document || !namespace || !map || !analysis ||
      map.sourceRevision !== source.sourceRevision) return null;
  const useScope = namespace.scopeIndex.scopeOfStatement.get(useIndex);
  if (!useScope) return null;
  const picks = use.arguments.flatMap((argument, index) => {
    const exact = exactPhysicalSpan(compiled.spans, use, argument.valueSpan);
    const span = exact?.segments[0];
    return exact?.sourceRevision === source.sourceRevision && exact.segments.length === 1 && span &&
      source.normalizedSource.slice(span.from, span.to) === argument.value ? [{ argument, index, span }] : [];
  });
  const selected = selectDslCaretTarget(picks, caret, source.normalizedSource.length);
  if (!selected) return null;
  const { argument, index, span } = selected;
  const id = map.statementIdByStatementIndex?.get(useIndex);
  const instance = id ? analysis.instancesByStatementId.get(id) : undefined;
  const callee = instance?.callee;
  const runtime = compiled.moduleRuntimeContext;
  const graphCallee = runtime ? proveGraphArgumentCallee(source, compiled, useIndex, instance) : null;
  const definition = graphCallee?.definition ?? (callee ? analysis.definitionsByStatementId.get(callee.definitionStatementId) : undefined);
  if (!id || map.statementIndexByStatementId?.get(id) !== useIndex ||
      instance?.statementId !== id || instance.statementIndex !== useIndex ||
      instance.calleeResolution !== "resolved" || ((runtime || instance.authoredCalleeImport) && !graphCallee) ||
      !callee || !definition || callee.definitionStatementId !== definition.statementId ||
      callee.definitionStatementIndex !== definition.statementIndex ||
      (!graphCallee && map.statementIndexByStatementId?.get(definition.statementId) !== definition.statementIndex)) return null;
  const callerId = instance.callerModuleDefinitionStatementId;
  const caller = callerId ? analysis.definitionsByStatementId.get(callerId) : undefined;
  if (callerId !== null && (!caller || caller.statementId !== callerId ||
      map.statementIndexByStatementId?.get(callerId) !== caller.statementIndex ||
      moduleOwnerIndexOf(compiled.statements, useIndex) !== caller.statementIndex ||
      moduleOwnerIndexOf(compiled.statements, definition.statementIndex) !== caller.statementIndex ||
      namespace.scopeIndex.scopes.get(caller.bodyScopeId)?.openingStatementIndex !== caller.statementIndex)) return null;
  const callerGroups = referenceSpellingGroupPath(compiled, namespace, useScope,
    caller?.bodyScopeId ?? namespace.scopeIndex.rootScopeId, false);
  if ((!callerGroups && !graphCallee) || (caller && !callerGroups?.length)) return null;
  const checked = instance.parameterBindings.filter(binding => binding.argumentIndex === index);
  const binding = checked.length === 1 ? checked[0] : undefined;
  const formal = binding ? definition.parameters[binding.parameterIndex] : undefined;
  const expression = binding?.value?.kind === "scalar" ? binding.value.expression : undefined;
  const name = binding?.parameterName;
  const formalType = formal?.valueType;
  const selectedOptionalNumber = formal?.optional === true && formalType?.kind === "optional" &&
    formalType.valueType.kind === "number" && binding?.parameterValueType?.kind === "optional" &&
    binding.parameterValueType.valueType.kind === "number";
  const selectedDefaultableNumber = formal?.optional === false && formalType?.kind === "number" &&
    formal.defaultValue !== null && formal.defaultSpan !== null;
  const kind = selectedOptionalNumber ? "number" : formalType?.kind;
  const scalar = kind === "number" || kind === "boolean" || kind === "string";
  if (!name || !formal || formal.name !== name || formal.parameterIndex !== binding?.parameterIndex ||
      (!formal.required && !selectedOptionalNumber && !selectedDefaultableNumber) ||
      (!scalar && kind !== "point" && kind !== "line" && kind !== "array" && kind !== "record") || binding?.parameterValueType?.kind !== formalType?.kind ||
      binding.state !== "supplied" || binding.usesDefault || binding.argumentLabel !== argument.label ||
      !binding.argumentSpan || !sameSpan(binding.argumentSpan, argument.valueSpan) ||
      (argument.label !== null && argument.label !== name)) return null;
  const authored = parseDslSourceReference(argument.value);
  if (authored.kind !== "valid" || authored.reference.pathText !== argument.value ||
      authored.reference.property !== null || authored.reference.occurrenceIndex !== null) return null;
  const authoredPath = authored.reference.path;
  if (caller && authoredPath.absolute) return null;
  let actual: { statementId: string; statementIndex: number };
  if (scalar) {
    if (expression?.type?.kind !== kind || expression.ast.kind !== "reference" ||
        expression.ast.localArgumentDotSpan || expression.ast.name !== argument.value ||
        !sameSpan(expression.ast.nameSpan, argument.valueSpan) || expression.references.length !== 1) return null;
    const reference = expression.references[0]!;
    const target = reference.target;
    if (reference.resolution !== "resolved" || (target?.kind !== "documentBinding" && target?.kind !== "moduleLocal") ||
        (caller ? target.kind !== "moduleLocal" || target.carryBindingId ||
          moduleOwnerIndexOf(compiled.statements, target.statementIndex) !== caller.statementIndex
          : target.kind !== "documentBinding" || target.bindingId !== bindingIdForStableStatementId(target.statementId)) ||
        (target.identity && (target.identity.documentId !== analysis.documentId || target.identity.localIdentity !== target.statementId)) ||
        !sameSpan(reference.nameSpan, argument.valueSpan)) return null;
    actual = target;
  } else if (kind === "array") {
    const value = binding.value?.kind === "collection" ? binding.value : undefined;
    const arrays = namespace.geometryArraySemanticAnalysis;
    const statementIndex = value?.targetValueId ? map.statementIndexByStatementId?.get(value.targetValueId) : undefined;
    const semantic = arrays && statementIndex !== undefined ? collectionValueSemanticForStatement(arrays, statementIndex) : undefined;
    if (!value?.targetValueId || statementIndex === undefined || value.source !== argument.value ||
        !sameSpan(value.span, argument.valueSpan) || formalType?.kind !== "array" || formalType.elementType.kind !== "number" ||
        binding.parameterValueType?.kind !== "array" || binding.parameterValueType.elementType.kind !== "number" ||
        value.valueType.kind !== "array" || value.valueType.elementType.kind !== "number" ||
        semantic?.statementId !== value.targetValueId || semantic.ownerModuleDefinitionStatementIndex !== (caller?.statementIndex ?? null) ||
        semantic.value?.kind !== "literal" || semantic.declaredValueType?.kind !== "array" ||
        semantic.declaredValueType.elementType.kind !== "number") return null;
    actual = { statementId: value.targetValueId, statementIndex };
  } else if (kind === "record") {
    const reference = binding.value?.kind === "record" ? binding.value.reference : undefined;
    const target = reference?.target;
    const records = namespace.recordSemanticAnalysis;
    const record = target?.kind === "recordValue" ? records?.valuesByStatementIndex.get(target.statementIndex) : undefined;
    if (reference?.resolution !== "resolved" || reference.source !== argument.value || !sameSpan(reference.span, argument.valueSpan) ||
        reference.constructor !== null || !formal.recordTypeIdentity || reference.typeIdentity !== formal.recordTypeIdentity ||
        target?.kind !== "recordValue" || target.typeIdentity !== formal.recordTypeIdentity ||
        record?.statementId !== target.statementId || record.typeIdentity !== target.typeIdentity || !record.constructor ||
        records?.valuesByStatementId.get(target.statementId) !== record) return null;
    actual = target;
  } else {
    const reference = binding.value?.kind === "geometry" ? binding.value.reference : undefined;
    const target = reference?.target;
    if (reference?.resolution !== "resolved" || reference.source !== argument.value || reference.coordinate !== null ||
        reference.role !== (kind === "point" ? "pointReference" : "lineReference") || reference.expectedGeometryKind !== kind || !reference.nameSpan ||
        !sameSpan(reference.span, argument.valueSpan) || !sameSpan(reference.nameSpan, argument.valueSpan) ||
        target?.kind !== "sourceGeometry" || target.geometryKind !== kind || target.pointKey !== undefined ||
        target.stagePath?.length !== 1 || target.stagePath[0] !== "final") return null;
    actual = target;
  }
  if (map.statementIdByStatementIndex?.get(actual.statementIndex) !== actual.statementId ||
      map.statementIndexByStatementId?.get(actual.statementId) !== actual.statementIndex ||
      (caller && moduleOwnerIndexOf(compiled.statements, actual.statementIndex) !== caller.statementIndex)) return null;
  const supplier = resolveSourceLexicalPath(namespace, useIndex, authoredPath);
  if (supplier.kind !== "resolved" || supplier.declaration.statementId !== actual.statementId ||
      supplier.declaration.statementIndex !== actual.statementIndex) return null;
  const supplierGroups = referenceSpellingGroupPath(compiled, namespace, supplier.declaration.scopeId,
    caller?.bodyScopeId ?? namespace.scopeIndex.rootScopeId, false);
  if (!supplierGroups) return null;
  const qualifiedPath = { absolute: !caller, segments: [...supplierGroups, name] };
  let qualified: string;
  try {
    qualified = formatDslReferencePath(qualifiedPath);
  } catch {
    return null;
  }
  const matches = (path: DslReferencePath) => {
    const candidate = resolveSourceLexicalPath(namespace, useIndex, path);
    const declaration = candidate.kind === "resolved" ? candidate.declaration : undefined;
    if (!declaration || declaration.statementId !== actual.statementId ||
        declaration.statementIndex !== actual.statementIndex) return false;
    const sourceElement = compiled.sourceElementsByStatementIndex.get(actual.statementIndex);
    if (scalar || kind === "array" || kind === "record") {
      return declaration.kind === (kind === "record" ? "recordValue" : "typedDeclaration") &&
        declaration.statement.kind === "typedDeclaration" && declaration.statement.bindingKind === "const" &&
        declaration.statement.valueType?.kind === kind;
    }
    return declaration.kind === "geometry" && declaration.statement.kind === "element" &&
      declaration.statement.category === kind && !declaration.statement.extractPart &&
      (caller ? !!moduleBodyEntryAt(caller.bodyStatements, actual.statementIndex, actual.statementId,
        declaration.statement.kind, analysis.documentId)
        : !!sourceElement && sourceElement.id === map.elementIdByStatementIndex.get(actual.statementIndex));
  };
  if (!matches({ absolute: false, segments: [name] }) || !matches(qualifiedPath) || !matches(authoredPath)) return null;
  const pathEdit = (newText: string) => ({ ...span, expectedText: argument.value, newText });
  if (isModuleShorthandArgument(argument)) {
    return argument.value === name ? { expand: pathEdit(`${name}: ${qualified}`) } : null;
  }

  // Only the selected call is inspected. A later unsupported argument or
  // actual occurrence of this earlier explicit slot cannot authorize collapse.
  const canCollapse = instance.parameterBindings.every(later => {
    if (later.argumentIndex === null || later.argumentIndex <= index) return true;
    if (later.value?.kind !== "scalar") return false;
    for (const earlier of later.value.expression.localArgumentOccurrences?.values() ?? []) {
      if (earlier === expression || sameSpan(earlier.ast.span, argument.valueSpan) ||
          (expression && sameSpan(earlier.ast.span, expression.ast.span))) return false;
    }
    return true;
  });
  const label = argument.labelSpan;
  const whole = label && exactPhysicalSpan(compiled.spans, use, { start: label.start, end: argument.valueSpan.end });
  const range = whole ? whole.segments[0] : undefined;
  const expectedText = range ? source.normalizedSource.slice(range.from, range.to) : "";
  const middle = range && expectedText.startsWith(name) && expectedText.endsWith(argument.value)
    ? source.normalizedSource.slice(range.from + name.length, span.from) : "";
  const collapse = canCollapse && range && whole?.sourceRevision === source.sourceRevision && whole.segments.length === 1 &&
    range.to === span.to && /^[ \t]*:[ \t]*$/u.test(middle)
      ? { ...range, expectedText, newText: name } : undefined;
  const logical = compiled.spans.logicalStatementByRangeFrom.get(use.documentRange.from);
  const separated = /\s/u.test(logical?.logicalText[argument.valueSpan.start - 1] ?? "");
  return {
    ...(argument.value !== qualified && (argument.label === null || !qualifiedPath.absolute || separated) ? { expand: pathEdit(qualified) } : {}),
    ...(collapse ? { shorten: collapse } : argument.value !== name ? { shorten: pathEdit(name) } : {})
  };
};

/** G1: the exact root loop's named Group gives this generated receiver a
 * relative lexical spelling, without any whole-document template fallback. */
export const localGeneratedPropertySpellingSiteAt = (
  source: SourceSnapshot, compiled: CompiledDslDocument, useIndex: number, caret: number
) => {
  const use = compiled.statements[useIndex];
  const map = compiled.statementMap;
  const namespace = compiled.sourceLexicalNamespace;
  if (use?.kind !== "typedDeclaration" || use.bindingKind !== "const" || use.sourceRevision !== source.sourceRevision ||
      !compiled.document || compiled.moduleRuntimeContext || !map || map.sourceRevision !== source.sourceRevision ||
      !namespace || !use.enclosing || caret < use.documentRange.from || caret > use.documentRange.to) return null;
  const scopeIndex = namespace.scopeIndex;
  const rootLoopFor = (scopeId: string | undefined) => {
    while (scopeId) {
      const scope = scopeIndex.scopes.get(scopeId);
      if (!scope) return null;
      if (scope.kind === "forGroup") {
        if (scope.openingStatementIndex === null) return null;
        if (scope.parentId === scopeIndex.rootScopeId) return scope;
        const outer = scope.parentId ? scopeIndex.scopes.get(scope.parentId) : undefined;
        return outer?.kind === "forGroup" && outer.parentId === scopeIndex.rootScopeId &&
          outer.openingStatementIndex !== null ? scope : null;
      }
      if (scope.kind !== "namespace") return null;
      scopeId = scope.parentId ?? undefined;
    }
    return null;
  };
  const useScope = scopeIndex.scopeOfStatement.get(useIndex);
  if (useScope === undefined || scopeIndex.scopes.get(useScope)?.kind !== "namespace") return null;
  const loop = rootLoopFor(useScope);
  const id = map.statementIdByStatementIndex?.get(useIndex);
  const version = id ? compiled.bindingVersions?.versionsById.get(id) : undefined;
  const initializer = version?.kind === "declare" ? version.initializer : undefined;
  const semantic = compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis;
  const site = id ? semantic?.rootScalarExpressionsByStatementId.get(id) : undefined;
  if (!loop || !id || map.statementIndexByStatementId?.get(id) !== useIndex ||
      !use.payloadSpans.initializer || !site || !sameSpan(site.span, use.payloadSpans.initializer) ||
      !initializer || initializer.kind !== "geometryProperty" || initializer.type?.kind !== "number" ||
      version?.kind !== "declare" || version.declaredType.kind !== "number" ||
      version.initialState.kind === "poisoned" || version.scopeId !== useScope ||
      !initializer.forGroupOccurrenceTemplateElementId || initializer.elementId !== null) return null;
  const index = initializer.forGroupOccurrenceIndex;
  const compound = index?.kind === "binary" && index.operator === "+" &&
    index.left.kind === "reference" && index.right.kind === "numberLiteral" && index.right.value === 0 ? index : null;
  if (!index || (index.kind !== "numberLiteral" && index.kind !== "reference" && !compound)) return null;
  const props = site.expression.geometryProperties.filter(property =>
    sameSpan(property.elementNameSpan, initializer.elementNameSpan) &&
    sameSpan(property.propertySpan, initializer.propertySpan) && sameSpan(property.span, initializer.span));
  const property = props.length === 1 ? props[0] : undefined;
  const target = property?.target;
  if (property?.resolution !== "resolved" || property.geometryName !== initializer.elementName ||
      target?.kind !== "forGroupOccurrenceProperty" || target.property !== initializer.property ||
      !target.index || !sameSpan(target.index.ast.span, index.span) || !target.occurrenceRange ||
      target.occurrenceRange.start !== initializer.elementNameSpan.end ||
      !target.occurrenceIndexSpan || !sameSpan(target.occurrenceIndexSpan, index.span) ||
      JSON.stringify(target.stagePath ?? []) !== JSON.stringify(initializer.stagePath ?? []) ||
      map.statementIdByStatementIndex?.get(target.statementIndex) !== target.statementId ||
      map.statementIndexByStatementId?.get(target.statementId) !== target.statementIndex ||
      map.elementIdByStatementIndex.get(target.statementIndex) !== initializer.forGroupOccurrenceTemplateElementId ||
      compiled.sourceElementsByStatementIndex.get(target.statementIndex)?.id !== initializer.forGroupOccurrenceTemplateElementId ||
      (target.identity && target.identity.documentId !== semantic?.documentId)) return null;
  const parsed = parseDslSourceReference(initializer.elementName);
  if (parsed.kind !== "valid" || parsed.reference.path.absolute || parsed.reference.pathText !== initializer.elementName ||
      parsed.reference.property !== null || parsed.reference.occurrenceIndex !== null) return null;
  const proof = resolveSourceLexicalPathSegments(namespace, useIndex, parsed.reference.path);
  const declaration = proof.segments.at(-1);
  if (proof.lookup.kind !== "resolved" || declaration?.kind !== "geometry" ||
      declaration.statementId !== target.statementId || declaration.statementIndex !== target.statementIndex ||
      rootLoopFor(declaration.scopeId)?.id !== loop.id) return null;
  if (index.kind === "numberLiteral") {
    if (target.index.ast.kind !== "numberLiteral" || target.index.ast.value !== index.value ||
        !Number.isSafeInteger(index.value) || index.value < 0) return null;
    const selected = scalarSite(source, compiled, useIndex, caret, initializer);
    return selected?.node === initializer ? { reference: parsed.reference, range: selected.span, declaration,
      closedScopeId: loop.id, terminalNamespace: undefined } : null;
  }

  // Select the root const inside the proven exact shape independently from
  // the generated receiver and from the unchanged literal/operation.
  const sourceIndex = target.index.ast;
  const leaf = index.kind === "reference" ? index : compound?.left;
  const sourceLeaf = sourceIndex.kind === "reference" ? sourceIndex
    : compound && sourceIndex.kind === "binary" && sourceIndex.operator === "+" &&
      sourceIndex.left.kind === "reference" && sourceIndex.right.kind === "numberLiteral" &&
      sourceIndex.right.value === 0 && sameSpan(sourceIndex.right.span, compound.right.span)
      ? sourceIndex.left : undefined;
  const indexRead = target.index.references.length === 1 ? target.index.references[0] : undefined;
  const checked = indexRead?.target;
  if (leaf?.kind !== "reference" || leaf.type?.kind !== "number" || !leaf.bindingId ||
      target.index.type?.kind !== "number" || !sourceLeaf || sourceLeaf.name !== leaf.name ||
      !sameSpan(leaf.nameSpan, leaf.span) || !sameSpan(sourceLeaf.nameSpan, leaf.nameSpan) ||
      indexRead?.resolution !== "resolved" || checked?.kind !== "documentBinding" ||
      checked.bindingId !== leaf.bindingId || indexRead.name !== leaf.name ||
      !sameSpan(indexRead.nameSpan, leaf.nameSpan)) return null;
  const indexVersion = compiled.bindingVersions?.versionsById.get(checked.statementId);
  const localIndex = indexVersion?.scopeId === useScope;
  if (compound && (localIndex || loop.parentId !== scopeIndex.rootScopeId ||
      indexVersion?.kind !== "declare" || indexVersion.scopeId !== scopeIndex.rootScopeId ||
      indexVersion.bindingId !== checked.bindingId || indexVersion.initializer?.kind !== "numberLiteral" ||
      indexVersion.initializer.value !== 0)) return null;
  if (localIndex || loop.parentId !== scopeIndex.rootScopeId) {
    // The supported exact read is an already-available occurrence zero,
    // not an arbitrary loop-local computed value or a future ordinal.
    if (indexVersion?.kind !== "declare" || indexVersion.bindingId !== checked.bindingId ||
        indexVersion.initializer?.kind !== "numberLiteral" || indexVersion.initializer.value !== 0) return null;
    if (localIndex) {
      const control = indexVersion.control;
      const owner = control?.ownerChain[0];
      const loopIndex = loop.openingStatementIndex;
      if (loop.parentId !== scopeIndex.rootScopeId || loopIndex === null ||
          control?.kind !== "forGroup" || control.scopeId !== useScope || control.ownerChain.length !== 1 ||
          owner?.kind !== "forGroup" || owner.scopeId !== loop.id ||
          map.statementIdByStatementIndex?.get(loopIndex) !== owner.ownerStatementId ||
          checked.statementIndex >= useIndex || indexVersion.sourceOrder >= version.sourceOrder) return null;
    }
  }
  const indexPhysical = exactPhysicalSpan(compiled.spans, use, leaf.nameSpan);
  const indexStart = indexPhysical?.segments.length === 1 ? indexPhysical.segments[0]?.from : undefined;
  const selected = indexStart === undefined ? null : scalarSite(source, compiled, useIndex, indexStart, index);
  if (selected?.node !== leaf) return null;
  const result = resolvedScalarOccurrenceSpellingAt(source, compiled, use, useIndex, caret, {
    selected, nameSpan: leaf.nameSpan, sourceExpression: target.index, sourceOrder: version.sourceOrder,
    resolutionSite: { scopeId: useScope, statementIndex: useIndex },
    ownerSite: { kind: "initializer", bindingId: version.bindingId }
  });
  if (!result || result.declaration.scopeId !== (localIndex ? useScope : scopeIndex.rootScopeId) ||
      result.declaration.statementId !== checked.statementId || result.declaration.statementIndex !== checked.statementIndex) return null;
  if (classifyDslCaretHit(result.range, caret, source.normalizedSource.length) === "none") {
    // This additional proof only admits the selected compound-index const.
    if (compound) return null;
    const receiver = scalarSite(source, compiled, useIndex, caret, initializer);
    return receiver?.node === initializer ? { reference: parsed.reference, range: receiver.span, declaration,
      closedScopeId: loop.id, terminalNamespace: undefined } : null;
  }
  const candidateProof = (path: DslReferencePath) => {
    const resolved = resolveSourceLexicalPath(namespace, useIndex, path);
    return resolved.kind === "resolved" && resolved.declaration === result.declaration &&
      result.bindingProof(formatDslReferencePath(path));
  };
  return { ...result, ...(localIndex ? { closedScopeId: loop.id } : {}), terminalNamespace: undefined, candidateProof };
};

/** M1: a nested Module's parameter default is evaluated at its declaration
 * site, not in its body or at the caller. A named Group's primitive const
 * can be selected directly or inside bounded arithmetic; own parameters shadow bare names. */
export const localModuleParameterDefaultSpellingSiteAt = (
  source: SourceSnapshot, compiled: CompiledDslDocument, useIndex: number, caret: number
) => {
  const use = compiled.statements[useIndex];
  const map = compiled.statementMap;
  const ids = map?.statementIdByStatementIndex;
  const indexes = map?.statementIndexByStatementId;
  const namespace = compiled.sourceLexicalNamespace;
  const analysis = compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis;
  if (use?.kind !== "moduleDefinition" || use.sourceRevision !== source.sourceRevision ||
      !compiled.document || compiled.moduleRuntimeContext || !analysis || !namespace || !ids || !indexes ||
      map?.sourceRevision !== source.sourceRevision) return null;
  const id = ids.get(useIndex);
  const definition = id ? analysis.definitionsByStatementId.get(id) : undefined;
  const ownerIndex = moduleOwnerIndexOf(compiled.statements, useIndex);
  if (ownerIndex === null || moduleOwnerIndexOf(compiled.statements, ownerIndex) !== null ||
      !id || indexes.get(id) !== useIndex || definition?.statementId !== id ||
      definition.statementIndex !== useIndex || definition.parameters.length !== use.parameters.length) return null;
  const ownerId = ids.get(ownerIndex);
  const owner = ownerId ? analysis.definitionsByStatementId.get(ownerId) : undefined;
  const useScope = namespace.scopeIndex.scopeOfStatement.get(useIndex);
  if (!ownerId || indexes.get(ownerId) !== ownerIndex || owner?.statementId !== ownerId ||
      owner.statementIndex !== ownerIndex || !useScope || definition.declarationScopeId !== useScope ||
      namespace.scopeIndex.scopes.get(useScope)?.kind !== "namespace") return null;
  const closure = namespace.scopeIndex.scopes.get(owner.bodyScopeId);
  if (closure?.kind !== "module" || closure.openingStatementIndex !== ownerIndex) return null;
  for (let scopeId = useScope; scopeId !== owner.bodyScopeId;) {
    const scope = namespace.scopeIndex.scopes.get(scopeId);
    if (scope?.kind !== "namespace" || !scope.parentId) return null;
    scopeId = scope.parentId;
  }

  const picks = use.parameters.flatMap((parameter, index) => {
    const authored = parameter.defaultSpan;
    const checked = definition.parameters[index];
    const expression = checked?.defaultExpression;
    const kind = parameter.valueType?.kind;
    if (!authored || !checked?.defaultSpan || !sameSpan(checked.defaultSpan, authored) ||
        checked.definitionStatementId !== id || checked.parameterIndex !== index ||
        checked.name !== parameter.name || checked.defaultValue !== parameter.defaultValue ||
        (kind !== "number" && kind !== "boolean" && kind !== "string") || checked.valueType?.kind !== kind ||
        expression?.type?.kind !== kind || !sameSpan(expression.ast.span, authored)) return [];
    const direct = expression.ast.kind === "reference";
    if (!direct && (kind !== "number" ||
        (expression.ast.kind !== "binary" && expression.ast.kind !== "unary" && expression.ast.kind !== "group"))) return [];
    if (expression.ast.kind === "reference" && (!sameSpan(expression.ast.nameSpan, authored) ||
        expression.ast.name !== parameter.defaultValue || expression.references.length !== 1)) return [];
    const read = authoredScalarReadAt(source, compiled, use, caret, expression, true);
    if (!read || read.binder) return [];
    const occurrences = expression.references.filter(occurrence =>
      occurrence.name === read.node.name && sameSpan(occurrence.nameSpan, read.node.nameSpan));
    const occurrence = occurrences.length === 1 ? occurrences[0] : undefined;
    const target = occurrence?.target;
    if (occurrence?.resolution !== "resolved" ||
        target?.kind !== "moduleLocal" || target.carryBindingId ||
        (target.identity && (target.identity.documentId !== analysis.documentId || target.identity.localIdentity !== target.statementId)) ||
        moduleOwnerIndexOf(compiled.statements, target.statementIndex) !== ownerIndex ||
        indexes.get(target.statementId) !== target.statementIndex) return [];
    const parsed = parseDslSourceReference(read.node.name);
    return parsed.kind === "valid" && !parsed.reference.path.absolute && parsed.reference.property === null &&
      parsed.reference.occurrenceIndex === null && parsed.reference.pathText === read.node.name
      ? [{ span: read.span, reference: parsed.reference, target, kind }] : [];
  });
  const selected = selectDslCaretTarget(picks, caret, source.normalizedSource.length);
  if (!selected) return null;
  const input = { sourceNamespace: namespace, stableStatementIdByIndex: ids, parameterOverlays: [{
    bodyScopeId: owner.bodyScopeId, value: owner,
    parameters: owner.parameters.map(parameter => ({ index: parameter.parameterIndex, name: parameter.name, value: parameter }))
  }] };
  const resolve = (path: DslReferencePath) => {
    if (path.absolute || (path.segments.length === 1 && definition.parameters.some(parameter => parameter.name === path.segments[0]))) return null;
    const lookup = resolveModuleLexicalPath(input, useIndex, path);
    return lookup.kind === "resolved" ? lookup.declaration : null;
  };
  const declaration = resolve(selected.reference.path);
  if (declaration?.kind !== "typedDeclaration" || declaration.statement.kind !== "typedDeclaration" ||
      declaration.statement.bindingKind !== "const" || declaration.statement.valueType?.kind !== selected.kind ||
      declaration.scopeId !== useScope || declaration.statementId !== selected.target.statementId ||
      declaration.statementIndex !== selected.target.statementIndex) return null;
  const candidateProof = (path: DslReferencePath) => {
    const candidate = resolve(path);
    return sameSourceLexicalDeclaration(candidate,declaration);
  };
  return { reference: selected.reference, range: selected.span, declaration,
    closedScopeId: owner.bodyScopeId, terminalNamespace: undefined, candidateProof };
};

const moduleBodyEntryAt = (
  body: readonly ModuleBodyStatementSemantic[], useIndex: number, statementId: string,
  kind: DslStatement["kind"], documentId: DocumentId | undefined
) => {
  let low = 0, high = body.length;
  while (low < high) {
    const mid = low + Math.floor((high - low) / 2);
    if (body[mid]!.statementIndex < useIndex) low = mid + 1;
    else high = mid;
  }
  const entry = body[low];
  return entry?.statementIndex === useIndex && entry.statementId === statementId && entry.statementKind === kind &&
      body[low + 1]?.statementIndex !== useIndex &&
      (!entry.identity || entry.identity.documentId === documentId && entry.identity.localIdentity === statementId)
    ? entry : null;
};

const moduleSegmentPointSlots = [["start", "startPoint"], ["end", "endPoint"]] as const;

/** Prove the authored ordinary point in the supported static Module slots,
 * not a synthesized value or any one materialized occurrence. */
export const localModuleStaticGeometrySpellingSiteAt = (
  source: SourceSnapshot, compiled: CompiledDslDocument, use: DslStatement, useIndex: number, caret: number
) => {
  const map = compiled.statementMap;
  const namespace = compiled.sourceLexicalNamespace;
  const analysis = compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis;
  if (use.kind !== "element") return null;
  const label = use.category === "text" && use.construction === "label";
  const segment = use.category === "line" && use.construction === "segment";
  const context = compiled.moduleRuntimeContext;
  const graph = context?.graph;
  const savedGraph = context && graph && context.valid && graph.valid && context.analysis.graph === graph &&
    graph.rootSource.kind === "root-current" && graph.rootSource.sourceRevision === source.sourceRevision &&
    graph.rootSource.normalizedSource === source.normalizedSource && graph.dependencyFingerprints.size > 0;
  const offset = use.category === "point" && use.construction === "offset" && savedGraph;
  const polar = use.category === "point" && use.construction === "polar" && savedGraph &&
    context.documentFor(context.rootDocumentId)?.moduleSemanticAnalysis.instances.some(instance => {
      const dependency = instance.callee?.definitionIdentity?.documentId;
      const alias = instance.authoredCalleeImport;
      return instance.calleeResolution === "resolved" && instance.identity?.documentId === context.rootDocumentId &&
        dependency !== undefined && alias !== undefined && graph.dependencyFingerprints.has(dependency) &&
        graph.edges.some(edge => edge.status === "resolved" && edge.importerDocumentId === context.rootDocumentId &&
          edge.targetDocumentId === dependency && edge.importIdentity.localIdentity === alias.statementId);
    }) &&
    ["angle", "distance"].every(key => {
      const attrs = use.attrs.filter(attr => attr.key === key);
      return attrs.length === 1 && /^[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)$/u.test(attrs[0]!.value) &&
        Number.isFinite(Number(attrs[0]!.value));
    });
  const from = offset || polar;
  const intersection = use.category === "point" && use.construction === "intersection" && savedGraph &&
    [["index", "0"], ["extensions", "false"]].every(([key, allowed]) => {
      const attrs = use.attrs.filter(attr => attr.key === key);
      return attrs.length === 0 || (attrs.length === 1 && attrs[0]!.value === allowed);
    });
  const expected = intersection ? "line" : "point";
  const role = intersection ? "lineReference" : "pointReference";
  if ((!label && !segment && !from && !intersection) || use.extractPart || use.sourceRevision !== source.sourceRevision || !compiled.document ||
      !map || map.sourceRevision !== source.sourceRevision || !namespace || !analysis ||
      (compiled.moduleRuntimeContext && (!compiled.moduleRuntimeContext.valid ||
        analysis.documentId !== compiled.moduleRuntimeContext.rootDocumentId))) return null;
  const ids = map.statementIdByStatementIndex;
  if (!ids) return null;
  const useScope = namespace.scopeIndex.scopeOfStatement.get(useIndex);
  if (!useScope || namespace.scopeIndex.scopes.get(useScope)?.kind !== "namespace") return null;
  const ownerIndex = moduleOwnerIndexOf(compiled.statements, useIndex);
  if (ownerIndex === null) return null;
  const ownerId = ids.get(ownerIndex);
  const useId = ids.get(useIndex);
  const owner = ownerId ? analysis.definitionsByStatementId.get(ownerId) : undefined;
  if (!ownerId || !useId || !owner || owner.statementIndex !== ownerIndex ||
      map.statementIndexByStatementId?.get(ownerId) !== ownerIndex ||
      map.statementIndexByStatementId?.get(useId) !== useIndex ||
      referenceSpellingGroupPath(compiled, namespace, useScope, owner.bodyScopeId, false) === null) return null;

  const entry = moduleBodyEntryAt(owner.bodyStatements, useIndex, useId, use.kind, analysis.documentId);
  if (!entry) return null;
  // The unchanged side must also be an authored ordinary segment, not a
  // published member, generated path, parameter, or different stage.
  if (intersection) {
    const span = attributeValueSpan(use, "line2");
    if (!span || use.attrs.filter(attr => attr.key === "line2").length !== 1) return null;
    const sites = entry.geometryReferences.filter(site => !site.runtimeOnly && site.parameterKey === "line2Id" && sameSpan(site.span, span));
    const reference = sites.length === 1 ? sites[0]!.reference : null;
    const target = reference?.target;
    const line = target?.kind === "sourceGeometry" ? compiled.statements[target.statementIndex] : undefined;
    if (reference?.resolution !== "resolved" || reference.role !== "lineReference" || !sameSpan(reference.span, span) ||
        target?.kind !== "sourceGeometry" || target.geometryKind !== "line" || target.pointKey !== undefined ||
        target.stagePath?.length !== 1 || target.stagePath[0] !== "final" ||
        !target.identity || target.identity.documentId !== analysis.documentId || target.identity.localIdentity !== target.statementId ||
        ids.get(target.statementIndex) !== target.statementId ||
        map.statementIndexByStatementId?.get(target.statementId) !== target.statementIndex ||
        referenceSpellingGroupPath(compiled, namespace, namespace.scopeIndex.scopeOfStatement.get(target.statementIndex), owner.bodyScopeId, false) === null ||
        moduleOwnerIndexOf(compiled.statements, target.statementIndex) !== ownerIndex ||
        line?.kind !== "element" || line.category !== "line" || line.construction !== "segment" || line.extractPart) return null;
  }
  const keys = segment ? moduleSegmentPointSlots
    : intersection ? [["line1", "line1Id"]] as const
      : from ? [["from", "fromPoint"]] as const : [["anchor", "anchor"]] as const;
  const candidates = keys.flatMap(([attribute, key]) => {
    const span = attributeValueSpan(use, attribute);
    if (!span || ((from || intersection) && use.attrs.filter(arg => arg.key === attribute).length !== 1)) return [];
    if (segment || from || intersection) {
      const physical = exactPhysicalSpan(compiled.spans, use, span);
      const range = physical?.segments[0];
      if (!range || physical?.sourceRevision !== source.sourceRevision || physical.segments.length !== 1 ||
          classifyDslCaretHit(range, caret, source.normalizedSource.length) === "none") return [];
    }
    const slots = entry.geometryReferences.filter(site =>
      !site.runtimeOnly && site.parameterKey === key && sameSpan(site.span, span));
    return slots.length === 1 && slots[0] ? [{ span, reference: slots[0].reference }] : [];
  });
  if (candidates.length !== 1) return null;
  const { span: authoredSpan, reference: anchor } = candidates[0]!;
  if (anchor.resolution !== "resolved" || anchor.role !== role ||
      anchor.expectedGeometryKind !== expected || anchor.coordinate !== null ||
      !sameSpan(anchor.span, authoredSpan)) return null;

  let point = anchor;
  if (anchor.target?.kind === "geometryValue") {
    // Only label.anchor has an admitted inline-offset form.
    if (!label) return null;
    const target = anchor.target;
    const value = analysis.geometryValuesByStatementId.get(target.statementId);
    const offset = value?.construction;
    if (target.statementIndex !== useIndex || target.ownerModuleDefinitionStatementId !== ownerId ||
        target.declaredInterfaceType !== "point" || !value?.inlinePointOffset || value.statementIndex !== useIndex ||
        value.ownerModuleDefinitionStatementId !== ownerId || value.ownerModuleDefinitionStatementIndex !== ownerIndex ||
        offset?.kind !== "offsetPoint" || !sameSpan(offset.span, authoredSpan) ||
        offset.from.span.start !== authoredSpan.start ||
        !/^\s*-\s*\(/u.test(anchor.source.slice(offset.from.span.end - authoredSpan.start))) return null;
    point = offset.from;
  }
  const target = point.target;
  if (point.resolution !== "resolved" || point.role !== role ||
      point.expectedGeometryKind !== expected || point.coordinate !== null ||
      !point.nameSpan || !sameSpan(point.nameSpan, point.span) ||
      target?.kind !== "sourceGeometry" || target.geometryKind !== expected || target.pointKey !== undefined ||
      target.stagePath?.length !== 1 || target.stagePath[0] !== "final" ||
      (target.identity && (target.identity.documentId !== analysis.documentId || target.identity.localIdentity !== target.statementId)) ||
      moduleOwnerIndexOf(compiled.statements, target.statementIndex) !== ownerIndex ||
      ids.get(target.statementIndex) !== target.statementId ||
      map.statementIndexByStatementId?.get(target.statementId) !== target.statementIndex) return null;

  const physical = exactPhysicalSpan(compiled.spans, use, point.nameSpan);
  const range = physical?.segments[0];
  if (!range || physical?.sourceRevision !== source.sourceRevision || physical.segments.length !== 1 ||
      source.normalizedSource.slice(range.from, range.to) !== point.source ||
      classifyDslCaretHit(range, caret, source.normalizedSource.length) === "none") return null;
  const parsed = parseDslSourceReference(point.source);
  if (parsed.kind !== "valid" || parsed.reference.path.absolute || parsed.reference.path.moduleBody ||
      parsed.reference.pathText !== point.source || parsed.reference.property !== null ||
      parsed.reference.occurrenceIndex !== null || parsed.reference.postfix?.length) return null;
  const input = { sourceNamespace: namespace, stableStatementIdByIndex: ids, parameterOverlays: [{
    bodyScopeId: owner.bodyScopeId, value: owner,
    parameters: owner.parameters.map(parameter => ({ index: parameter.parameterIndex, name: parameter.name, value: parameter }))
  }] };
  const resolve = (path: DslReferencePath) => {
    const lookup = resolveModuleLexicalPath(input, useIndex, path);
    return lookup.kind === "resolved" ? lookup.declaration : null;
  };
  const declaration = resolve(parsed.reference.path);
  if (declaration?.kind !== "geometry" || declaration.statement.kind !== "element" ||
      declaration.statement.category !== expected || declaration.statement.extractPart ||
      declaration.statementId !== target.statementId || declaration.statementIndex !== target.statementIndex ||
      ((from || intersection) && (declaration.scopeId !== useScope || !target.identity)) ||
      (intersection && declaration.statement.construction !== "segment") ||
      (segment && referenceSpellingGroupPath(compiled, namespace, declaration.scopeId, owner.bodyScopeId, false) === null)) return null;
  return { reference: parsed.reference, range, declaration, closedScopeId: owner.bodyScopeId,
    terminalNamespace: undefined, shortenOnly: true as const,
    // A plain path to the same declaration at the same lookup position
    // preserves the compiler's final stage; never add a stage selector.
    candidateProof: (path: DslReferencePath) => !path.absolute && !path.moduleBody && resolve(path) === declaration };
};

/** Prove the authored generated part against the current closed Module's
 * typed endpoint slot. Shorten its receiver, not the member or property. */
export const localModuleGeneratedEndpointSpellingSiteAt = (
  source: SourceSnapshot, compiled: CompiledDslDocument, use: DslStatement, useIndex: number, caret: number
) => {
  const map = compiled.statementMap;
  const namespace = compiled.sourceLexicalNamespace;
  const analysis = compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis;
  if (use.kind !== "element" || use.construction !== "bezier" || !use.enclosing ||
      use.extractPart || use.sourceRevision !== source.sourceRevision || !compiled.document ||
      !map || map.sourceRevision !== source.sourceRevision || !namespace || !analysis ||
      (compiled.moduleRuntimeContext && (!compiled.moduleRuntimeContext.valid ||
        analysis.documentId !== compiled.moduleRuntimeContext.rootDocumentId))) return null;
  const ownerIndex = moduleOwnerIndexOf(compiled.statements, useIndex);
  if (ownerIndex === null) return null;
  const ownerId = map.statementIdByStatementIndex?.get(ownerIndex);
  const id = map.statementIdByStatementIndex?.get(useIndex);
  const owner = ownerId ? analysis.definitionsByStatementId.get(ownerId) : undefined;
  if (!ownerId || !id || !owner || owner.statementIndex !== ownerIndex ||
      map.statementIndexByStatementId?.get(ownerId) !== ownerIndex ||
      map.statementIndexByStatementId?.get(id) !== useIndex) return null;
  const boundary = namespace.scopeIndex.scopes.get(owner.bodyScopeId);
  const useScope = namespace.scopeIndex.scopeOfStatement.get(useIndex);
  if (boundary?.kind !== "module" || boundary.openingStatementIndex !== ownerIndex ||
      referenceSpellingGroupPath(compiled, namespace, useScope, boundary.id, false) === null) return null;
  const entry = moduleBodyEntryAt(owner.bodyStatements, useIndex, id, use.kind, analysis.documentId);
  const sites = (entry?.geometryReferences ?? []).flatMap(slot => {
    const original = slot.reference;
    const target = original.target;
    if (slot.runtimeOnly || (slot.parameterKey !== "startPoint" && slot.parameterKey !== "endPoint") ||
        original.resolution !== "resolved" || original.role !== "derivedPoint" || original.coordinate !== null ||
        original.expectedGeometryKind !== "point" || target?.kind !== "sourceGeometry" || target.geometryKind !== "line" ||
        !original.nameSpan || !sameSpan(slot.span, original.span) || target.stagePath?.length !== 1 ||
        target.stagePath[0] !== "final" ||
        (target.identity && (target.identity.documentId !== analysis.documentId || target.identity.localIdentity !== target.statementId)) ||
        map.statementIdByStatementIndex?.get(target.statementIndex) !== target.statementId ||
        map.statementIndexByStatementId?.get(target.statementId) !== target.statementIndex) return [];
    const reference = parseDslAuthoredGeometryOperandReference(original.source);
    const selectors = reference?.postfix;
    const member = selectors?.[0];
    if (!reference || reference.path.absolute || reference.occurrenceIndex !== null || selectors?.length !== 2 ||
        member?.kind !== "member" || member.optional ||
        (reference.property !== "start" && reference.property !== "end") || reference.property !== target.pointKey ||
        original.nameSpan.start !== slot.span.start + member.nameRange.start ||
        original.nameSpan.end !== slot.span.start + member.nameRange.end) return [];
    const full = exactPhysicalSpan(compiled.spans, use, slot.span);
    const span = full?.segments[0];
    if (!span || full?.sourceRevision !== source.sourceRevision || full.segments.length !== 1 ||
        source.normalizedSource.slice(span.from, span.to) !== original.source) return [];
    const resolve = (path: DslReferencePath) => {
      if (path.absolute) return null;
      const receiver = resolveSourceLexicalPath(namespace, useIndex, path, { authoredRolePath: true });
      if (receiver.kind !== "resolved" || receiver.declaration.statement.kind !== "extract" ||
          receiver.declaration.statement.declaration !== "transformCopy" ||
          moduleOwnerIndexOf(compiled.statements, receiver.declaration.statementIndex) !== ownerIndex) return null;
      const part = resolveSourceGeneratedPart(namespace, receiver.declaration, member.name);
      return part.kind === "resolved" && part.declaration.statementIndex === target.statementIndex &&
        part.declaration.statementId === target.statementId ? receiver.declaration : null;
    };
    const declaration = resolve(reference.path);
    if (!declaration) return [];
    const range = { from: span.from + reference.pathRange.start, to: span.from + reference.pathRange.end };
    if (source.normalizedSource.slice(range.from, range.to) !== reference.pathText) return [];
    return [{ span, reference, range, declaration, closedScopeId: boundary.id, terminalNamespace: undefined,
      candidateProof: (path: DslReferencePath) => resolve(path) === declaration }];
  });
  return selectDslCaretTarget(sites, caret, source.normalizedSource.length);
};

/** M1: borrow the authored fromPoint slot of an ordinary point offset in
 * this closed Module; do not find a target through an instance's result. */
export const localModuleBodyPointOffsetSpellingSiteAt = (
  source: SourceSnapshot, compiled: CompiledDslDocument, use: DslStatement, useIndex: number, caret: number
) => {
  const map = compiled.statementMap;
  const namespace = compiled.sourceLexicalNamespace;
  const analysis = compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis;
  if (use?.kind !== "element" || use.category !== "point" || use.construction !== "offset" ||
      use.extractPart || use.sourceRevision !== source.sourceRevision || !compiled.document ||
      compiled.moduleRuntimeContext || !analysis || !namespace || !map || map.sourceRevision !== source.sourceRevision) return null;
  const useScope = namespace.scopeIndex.scopeOfStatement.get(useIndex);
  const authoredSpan = attributeValueSpan(use, "from");
  if (!useScope || namespace.scopeIndex.scopes.get(useScope)?.kind !== "namespace" || !authoredSpan) return null;
  let ownerScope = namespace.scopeIndex.scopes.get(useScope);
  while (ownerScope?.kind === "namespace") {
    ownerScope = ownerScope.parentId ? namespace.scopeIndex.scopes.get(ownerScope.parentId) : undefined;
  }
  if (ownerScope?.kind !== "module" || ownerScope.openingStatementIndex === null) return null;
  const ownerIndex = ownerScope.openingStatementIndex;
  const ownerId = map.statementIdByStatementIndex?.get(ownerIndex);
  const owner = ownerId ? analysis.definitionsByStatementId.get(ownerId) : undefined;
  const id = map.statementIdByStatementIndex?.get(useIndex);
  if (!ownerId || owner?.statementIndex !== ownerIndex || owner.statementId !== ownerId ||
      map.statementIndexByStatementId?.get(ownerId) !== ownerIndex ||
      !id || map.statementIndexByStatementId?.get(id) !== useIndex) return null;
  const boundary = namespace.scopeIndex.scopes.get(owner.bodyScopeId);
  if (boundary?.kind !== "module" || boundary.openingStatementIndex !== ownerIndex) return null;
  const entry = moduleBodyEntryAt(owner.bodyStatements, useIndex, id, use.kind, analysis.documentId);
  const slots = entry?.geometryReferences.filter(slot => !slot.runtimeOnly && slot.parameterKey === "fromPoint" && sameSpan(slot.span, authoredSpan));
  const reference = slots?.length === 1 ? slots[0]?.reference : undefined;
  const target = reference?.target;
  if (target?.kind === "constructionInput") {
    if (reference?.resolution !== "resolved" || reference.role !== "derivedPoint" ||
        reference.expectedGeometryKind !== "point" || reference.coordinate !== null || !reference.nameSpan ||
        !sameSpan(reference.span, authoredSpan) || reference.nameSpan.start !== authoredSpan.start ||
        target.argument !== "from" || target.parameterKey !== "fromPoint" || target.interfaceType !== "point" ||
        target.coordinate || target.ownerStatementIndex >= useIndex ||
        map.statementIdByStatementIndex?.get(target.ownerStatementIndex) !== target.ownerStatementId ||
        map.statementIndexByStatementId?.get(target.ownerStatementId) !== target.ownerStatementIndex) return null;
    const supplier = compiled.statements[target.ownerStatementIndex];
    if (supplier?.kind !== "element" || supplier.category !== "point" || supplier.construction !== "offset" ||
        supplier.extractPart || moduleOwnerIndexOf(compiled.statements, target.ownerStatementIndex) !== ownerIndex) return null;
    const argument = attributeValueSpan(supplier, "from");
    const producer = moduleBodyEntryAt(owner.bodyStatements, target.ownerStatementIndex, target.ownerStatementId,
      supplier.kind, analysis.documentId);
    const selectedFrom = argument && producer?.geometryReferences.filter(slot =>
      !slot.runtimeOnly && slot.parameterKey === target.parameterKey && sameSpan(slot.span, argument));
    const point = selectedFrom?.length === 1 ? selectedFrom[0]?.reference : undefined;
    const original = point?.target;
    const supplied = target.sourceTarget;
    if (point?.resolution !== "resolved" || point.coordinate !== null ||
        original?.kind !== "sourceGeometry" || supplied?.kind !== "sourceGeometry" ||
        original.geometryKind !== "point" || supplied.geometryKind !== "point" ||
        original.pointKey !== undefined || supplied.pointKey !== undefined ||
        original.statementId !== supplied.statementId || original.statementIndex !== supplied.statementIndex ||
        original.stagePath?.length !== 1 || original.stagePath[0] !== "final" ||
        supplied.stagePath?.length !== 1 || supplied.stagePath[0] !== "final" ||
        map.statementIdByStatementIndex?.get(original.statementIndex) !== original.statementId ||
        moduleOwnerIndexOf(compiled.statements, original.statementIndex) !== ownerIndex) return null;
    const physical = exactPhysicalSpan(compiled.spans, use, reference.nameSpan);
    const whole = exactPhysicalSpan(compiled.spans, use, authoredSpan);
    const range = physical?.segments[0];
    const token = whole?.segments[0];
    if (!range || !token || physical?.sourceRevision !== source.sourceRevision || whole?.sourceRevision !== source.sourceRevision ||
        physical.segments.length !== 1 || whole.segments.length !== 1 || range.from !== token.from ||
        source.normalizedSource.slice(token.from, token.to) !== reference.source ||
        source.normalizedSource.slice(range.to, token.to) !== "#input#from" ||
        classifyDslCaretHit(range, caret, source.normalizedSource.length) === "none") return null;
    const name = source.normalizedSource.slice(range.from, range.to);
    const parsed = parseDslSourceReference(name);
    if (parsed.kind !== "valid" || parsed.reference.path.absolute || parsed.reference.pathText !== name ||
        parsed.reference.property !== null || parsed.reference.occurrenceIndex !== null) return null;
    const resolve = (path: DslReferencePath) => {
      if (path.absolute) return null;
      const result = resolveSourceLexicalPath(namespace, useIndex, path);
      return result.kind === "resolved" ? result.declaration : null;
    };
    const declaration = resolve(parsed.reference.path);
    if (declaration?.kind !== "geometry" || declaration.scopeId !== useScope ||
        declaration.statementId !== target.ownerStatementId || declaration.statementIndex !== target.ownerStatementIndex) return null;
    return { reference: parsed.reference, range, declaration, closedScopeId: owner.bodyScopeId, terminalNamespace: undefined,
      candidateProof: (path: DslReferencePath) => resolve(path) === declaration };
  }
  if (reference?.resolution !== "resolved" || reference.role !== "pointReference" ||
      reference.expectedGeometryKind !== "point" || reference.coordinate !== null ||
      !reference.nameSpan || !sameSpan(reference.nameSpan, authoredSpan) || !sameSpan(reference.span, authoredSpan) ||
      target?.kind !== "sourceGeometry" || target.geometryKind !== "point" || target.pointKey !== undefined ||
      target.stagePath?.length !== 1 || target.stagePath[0] !== "final" ||
      (target.identity && (target.identity.documentId !== analysis.documentId || target.identity.localIdentity !== target.statementId)) ||
      moduleOwnerIndexOf(compiled.statements, target.statementIndex) !== ownerIndex ||
      map.statementIdByStatementIndex?.get(target.statementIndex) !== target.statementId ||
      map.statementIndexByStatementId?.get(target.statementId) !== target.statementIndex) return null;
  const physical = exactPhysicalSpan(compiled.spans, use, authoredSpan);
  const range = physical?.segments[0];
  if (!range || physical?.sourceRevision !== source.sourceRevision || physical.segments.length !== 1 ||
      source.normalizedSource.slice(range.from, range.to) !== reference.source ||
      classifyDslCaretHit(range, caret, source.normalizedSource.length) === "none") return null;
  const parsed = parseDslSourceReference(reference.source);
  if (parsed.kind !== "valid" || parsed.reference.path.absolute || parsed.reference.property !== null ||
      parsed.reference.occurrenceIndex !== null || parsed.reference.pathText !== reference.source) return null;
  const proof = resolveSourceLexicalPathSegments(namespace, useIndex, parsed.reference.path);
  const declaration = proof.segments.at(-1);
  if (proof.lookup.kind !== "resolved" || declaration?.kind !== "geometry" || declaration.statement.kind !== "element" ||
      declaration.statement.extractPart || declaration.scopeId !== useScope ||
      declaration.statementId !== target.statementId || declaration.statementIndex !== target.statementIndex) return null;
  return { reference: parsed.reference, range, declaration, closedScopeId: owner.bodyScopeId, terminalNamespace: undefined };
};

/** Borrow the authored Number input property and the exact construction
 * argument retained by the closed Module compiler, not a runtime binding. */
const directModuleNumericInputOperandAt = (
  source: SourceSnapshot, compiled: CompiledDslDocument, use: DslStatement, useIndex: number,
  caret: number, initializer: DslSpan, expression: ModuleScalarExpressionSemantic, ownerIndex: number
) => {
  const map = compiled.statementMap;
  const namespace = compiled.sourceLexicalNamespace;
  const useScope = namespace?.scopeIndex.scopeOfStatement.get(useIndex);
  const ast = expression.ast;
  if (!map || !namespace || !useScope || expression.type?.kind !== "number" ||
      ast.kind !== "referenceAccess" || ast.receiver.kind !== "reference" ||
      !sameSpan(ast.span, initializer) || ast.postfix.length !== 2 ||
      expression.geometryProperties.length !== 1 || expression.references.length !== 1) return null;
  const [step, argument] = ast.postfix;
  if (step?.kind !== "geometry" || step.name !== "input" || step.optional ||
      argument?.kind !== "geometry" || argument.optional || argument.nameRange.end !== initializer.end ||
      ast.receiver.nameSpan.end !== step.markerRange.start || step.nameRange.end !== argument.markerRange.start) return null;
  const site = expression.geometryProperties[0]!;
  const binding = expression.references[0]!;
  const slot = site.target;
  if (site.resolution !== "resolved" || !sameSpan(site.span, initializer) ||
      !sameSpan(site.elementNameSpan, ast.receiver.nameSpan) || slot?.kind !== "constructionInputScalarSlot" ||
      binding.resolution !== "resolved" || binding.target?.kind !== "moduleLocal" ||
      binding.target.statementId !== slot.statementId || binding.target.statementIndex !== slot.statementIndex ||
      !sameSpan(binding.nameSpan, initializer) ||
      map.statementIdByStatementIndex?.get(slot.statementIndex) !== slot.ownerStatementId ||
      map.statementIndexByStatementId?.get(slot.ownerStatementId) !== slot.statementIndex ||
      moduleOwnerIndexOf(compiled.statements, slot.statementIndex) !== ownerIndex) return null;
  const producer = compiled.statements[slot.statementIndex];
  if(!producer||!authoredConstructionInputInterface(producer)||(producer.kind==="element"&&producer.extractPart)||
      namespace.scopeIndex.scopeOfStatement.get(slot.statementIndex)!==useScope)return null;
  const metadata = constructionInputMetadata(producer, argument.name, compiled.sourceElementsByStatementIndex.get(slot.statementIndex));
  if (metadata.kind !== "number" || !metadata.authored || metadata.parameterKey !== slot.parameterKey ||
      !sameSpan(metadata.authored.sourceSpan, slot.authoredSpan)) return null;
  const physical = exactPhysicalSpan(compiled.spans, use, ast.receiver.nameSpan);
  const whole = exactPhysicalSpan(compiled.spans, use, initializer);
  const range = physical?.segments[0];
  const token = whole?.segments[0];
  if (!range || !token || physical?.sourceRevision !== source.sourceRevision || whole?.sourceRevision !== source.sourceRevision ||
      physical.segments.length !== 1 || whole.segments.length !== 1 || range.from !== token.from ||
      source.normalizedSource.slice(range.from, range.to) !== ast.receiver.name ||
      source.normalizedSource.slice(range.to, token.to) !== `#input#${argument.name}` ||
      classifyDslCaretHit(range, caret, source.normalizedSource.length) === "none") return null;
  const parsed = parseDslSourceReference(ast.receiver.name);
  if (parsed.kind !== "valid" || parsed.reference.path.absolute || parsed.reference.pathText !== ast.receiver.name ||
      parsed.reference.property !== null || parsed.reference.occurrenceIndex !== null) return null;
  const resolve = (path: DslReferencePath) => {
    if (path.absolute) return null;
    const next = resolveSourceLexicalPath(namespace, useIndex, path);
    return next.kind === "resolved" ? next.declaration : null;
  };
  const declaration = resolve(parsed.reference.path);
  if(!declaration||!authoredConstructionInputInterface(declaration.statement)||declaration.scopeId!==useScope||
      declaration.statementId!==slot.ownerStatementId||declaration.statementIndex!==slot.statementIndex)return null;
  return { reference: parsed.reference, range, declaration, candidateProof: (path: DslReferencePath) => resolve(path) === declaration };
};

const modulePrimitiveConstReference = (
  source: SourceSnapshot, compiled: CompiledDslDocument, use: DslStatement, useIndex: number,
  expression: ModuleScalarExpressionSemantic, node: ScalarReferenceNode, kind: "number" | "boolean" | "string",
  ownerIndex: number
) => {
  const namespace = compiled.sourceLexicalNamespace;
  const map = compiled.statementMap;
  const analysis = compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis;
  const useScope = namespace?.scopeIndex.scopeOfStatement.get(useIndex);
  if (!namespace || !map || !analysis || !useScope || namespace.scopeIndex.scopes.get(useScope)?.kind !== "namespace" ||
      node.localArgumentDotSpan || !sameSpan(node.span, node.nameSpan)) return null;
  const selected = expression.references.filter(ref => ref.name === node.name &&
    sameSpan(ref.nameSpan, node.nameSpan) && sameSpan(ref.span, node.nameSpan));
  const checked = selected.length === 1 ? selected[0] : undefined;
  if (!checked || checked.authoredMember || checked.authoredCollectionIndexSpan || checked.blockedAuthoredMember) return null;
  const target = checked.target;
  if (checked.resolution !== "resolved" ||
      target?.kind !== "moduleLocal" || target.carryBindingId || target.statementIndex >= useIndex ||
      (target.identity && (target.identity.documentId !== analysis.documentId || target.identity.localIdentity !== target.statementId)) ||
      moduleOwnerIndexOf(compiled.statements, target.statementIndex) !== ownerIndex ||
      map.statementIdByStatementIndex?.get(target.statementIndex) !== target.statementId ||
      map.statementIndexByStatementId?.get(target.statementId) !== target.statementIndex) return null;
  const { name } = node;
  const physical = exactPhysicalSpan(compiled.spans, use, node.nameSpan);
  const range = physical?.segments[0];
  if (!range || physical?.sourceRevision !== source.sourceRevision || physical.segments.length !== 1 ||
      source.normalizedSource.slice(range.from, range.to) !== name) return null;
  const parsed = parseDslSourceReference(name);
  if (parsed.kind !== "valid" || parsed.reference.path.absolute || parsed.reference.property !== null ||
      parsed.reference.occurrenceIndex !== null || parsed.reference.pathText !== name) return null;
  const proof = resolveSourceLexicalPathSegments(namespace, useIndex, parsed.reference.path);
  const declaration = proof.segments.at(-1);
  if (proof.lookup.kind !== "resolved" || declaration?.kind !== "typedDeclaration" ||
      declaration.statement.kind !== "typedDeclaration" || declaration.statement.bindingKind !== "const" ||
      declaration.statement.valueType?.kind !== kind || declaration.scopeId !== useScope ||
      declaration.statementId !== target.statementId || declaration.statementIndex !== target.statementIndex) return null;
  return { reference: parsed.reference, declaration, range };
};

const directModulePrimitiveConstOperandAt = (
  source: SourceSnapshot, compiled: CompiledDslDocument, use: DslStatement, useIndex: number,
  caret: number, initializer: DslSpan, expression: ModuleScalarExpressionSemantic, ownerIndex: number,
  allowBoundedNumericOperand = false
) => {
  const kind = expression.type?.kind;
  if ((kind !== "number" && kind !== "boolean" && kind !== "string") ||
      (allowBoundedNumericOperand && kind !== "number") || !sameSpan(expression.ast.span, initializer)) return null;
  if (expression.ast.kind === "reference") {
    if (!sameSpan(expression.ast.nameSpan, initializer) || expression.references.length !== 1) return null;
  } else if (!allowBoundedNumericOperand || !expression.authoredReferenceRoles) return null;
  const chosen = authoredScalarReadAt(source, compiled, use, caret, expression, true);
  return chosen && !chosen.binder
    ? modulePrimitiveConstReference(source, compiled, use, useIndex, expression, chosen.node, kind, ownerIndex)
    : null;
};

/** Exact ordinary nominal field in a closed Module's primitive const. Keep
 * the immutable Record declaration and the field slot; spell the receiver only. */
const directModuleRecordFieldOperandAt = (
  source: SourceSnapshot, compiled: CompiledDslDocument, use: DslStatement, useIndex: number,
  caret: number, initializer: DslSpan, expression: ModuleScalarExpressionSemantic, ownerIndex: number
) => {
  const namespace = compiled.sourceLexicalNamespace;
  const map = compiled.statementMap;
  const analysis = compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis;
  const useScope = namespace?.scopeIndex.scopeOfStatement.get(useIndex);
  const ast = expression.ast;
  const kind = expression.type?.kind;
  if (!namespace || !map || !analysis || !useScope || (kind !== "number" && kind !== "boolean" && kind !== "string") ||
      ast.kind !== "referenceAccess" || ast.receiver.kind !== "reference" || ast.postfix.length !== 1 ||
      !sameSpan(ast.span, initializer) || expression.references.length !== 1 || expression.geometryProperties.length !== 1) return null;
  const member = ast.postfix[0];
  const receiver = ast.receiver;
  if (member?.kind !== "member" || member.optional || receiver.localArgumentDotSpan ||
      !sameSpan(receiver.span, receiver.nameSpan) || member.markerRange.start !== receiver.nameSpan.end ||
      member.nameRange.start !== member.markerRange.end || member.nameRange.end !== initializer.end) return null;
  const checked = expression.references[0]!;
  const projected = expression.geometryProperties[0]!;
  const target = checked.target;
  const projection = projected.target;
  if (checked.resolution !== "resolved" || checked.name !== `${receiver.name}.${member.name}` ||
      !sameSpan(checked.nameSpan, initializer) || !sameSpan(checked.span, initializer) ||
      target?.kind !== "recordField" || target.record.kind !== "recordValue" || target.type?.kind !== kind ||
      target.valueType.kind !== kind || target.fieldName !== member.name ||
      projected.resolution !== "resolved" || projected.type?.kind !== kind || !projected.authoredOrdinaryMember || projected.geometryName !== receiver.name ||
      projected.property !== member.name || !sameSpan(projected.elementNameSpan, receiver.nameSpan) ||
      !sameSpan(projected.propertySpan, member.nameRange) || !sameSpan(projected.span, initializer) ||
      projection?.kind !== "recordField" || projection.record.kind !== "recordValue" ||
      projection.record.statementId !== target.record.statementId || projection.record.statementIndex !== target.record.statementIndex ||
      projection.record.typeIdentity !== target.record.typeIdentity || projection.fieldName !== target.fieldName ||
      projection.field.recordStatementId !== target.field.recordStatementId || projection.field.fieldIndex !== target.field.fieldIndex) return null;
  const value = target.record;
  const records = namespace.recordSemanticAnalysis;
  const nominal = records?.definitionsByStatementId.get(value.typeIdentity);
  const field = nominal?.fields[target.field.fieldIndex];
  const record = records?.valuesByStatementIndex.get(value.statementIndex);
  if (!record?.constructor || record.typeIdentity !== value.typeIdentity ||
      record.constructor.targetTypeIdentity !== value.typeIdentity || record.statementId !== value.statementId ||
      records?.valuesByStatementId.get(value.statementId) !== record ||
      nominal?.statementId !== target.field.recordStatementId || field?.name !== member.name || field.type.kind !== kind ||
      field.identity.recordStatementId !== target.field.recordStatementId || field.identity.fieldIndex !== target.field.fieldIndex ||
      moduleOwnerIndexOf(compiled.statements, value.statementIndex) !== ownerIndex ||
      (value.identity && (value.identity.documentId !== analysis.documentId || value.identity.localIdentity !== value.statementId)) ||
      map.statementIdByStatementIndex?.get(value.statementIndex) !== value.statementId ||
      map.statementIndexByStatementId?.get(value.statementId) !== value.statementIndex) return null;
  const physical = exactPhysicalSpan(compiled.spans, use, receiver.nameSpan);
  const range = physical?.segments[0];
  if (!range || physical?.sourceRevision !== source.sourceRevision || physical.segments.length !== 1 ||
      source.normalizedSource.slice(range.from, range.to) !== receiver.name ||
      classifyDslCaretHit(range, caret, source.normalizedSource.length) === "none") return null;
  const parsed = parseDslSourceReference(receiver.name);
  if (parsed.kind !== "valid" || parsed.reference.path.absolute || parsed.reference.property !== null ||
      parsed.reference.occurrenceIndex !== null || parsed.reference.pathText !== receiver.name) return null;
  const prove = (path: DslReferencePath) => {
    if (path.absolute) return null;
    const next = resolveSourceLexicalPathSegments(namespace, useIndex, path);
    const candidate = next.segments.at(-1);
    return next.lookup.kind === "resolved" && candidate?.kind === "recordValue" &&
      candidate.scopeId === useScope && candidate.statementId === value.statementId && candidate.statementIndex === value.statementIndex
      ? candidate : null;
  };
  const declaration = prove(parsed.reference.path);
  if (!declaration || declaration.statement.kind !== "typedDeclaration" || declaration.statement.bindingKind !== "const") return null;
  return { reference: parsed.reference, range, declaration, candidateProof: (path: DslReferencePath) => prove(path) === declaration };
};

/** A literal index of an exact Module-local numeric collection. The index
 * expression and selected value occurrence are not part of the edit. */
const directModuleCollectionOperandAt = (
  source: SourceSnapshot, compiled: CompiledDslDocument, use: DslStatement, useIndex: number,
  caret: number, initializer: DslSpan, expression: ModuleScalarExpressionSemantic, ownerIndex: number
) => {
  const map = compiled.statementMap;
  const namespace = compiled.sourceLexicalNamespace;
  const useScope = namespace?.scopeIndex.scopeOfStatement.get(useIndex);
  const arrays = namespace?.geometryArraySemanticAnalysis;
  const ast = expression.ast;
  if (!namespace || !map || !arrays || !useScope || expression.type?.kind !== "number" ||
      ast.kind !== "referenceAccess" || ast.receiver.kind !== "reference" || ast.postfix.length !== 1 ||
      !sameSpan(ast.span, initializer) || expression.optionalMembers?.length) return null;
  const receiver = ast.receiver;
  const access = ast.postfix[0];
  if (!access || receiver.localArgumentDotSpan || !sameSpan(receiver.span, receiver.nameSpan)) return null;
  // The approved computed form edits only the receiver. Its same-Group const
  // and neutral offset still need the existing bounded ordinal proof below.
  const computedIndexReference = access.kind === "index" && access.index.kind === "binary" &&
    access.index.operator === "+" && access.index.left.kind === "reference" &&
    access.index.right.kind === "numberLiteral" && access.index.right.value === 0 ? access.index.left : null;
  const checked = (() => {
    if (access.kind === "index") {
      if ((access.index.kind !== "numberLiteral" && access.index.kind !== "reference" && !computedIndexReference) ||
          expression.geometryProperties.length || expression.references.length !== (access.index.kind === "numberLiteral" ? 1 : 2) ||
          access.range.start !== receiver.nameSpan.end || access.range.end !== initializer.end) return null;
      const matches = expression.references.filter(read => read.name === receiver.name && sameSpan(read.nameSpan, receiver.nameSpan));
      const occurrence = matches.length === 1 ? matches[0] : undefined;
      const target = occurrence?.target;
      return target?.kind === "collectionValue" && occurrence?.resolution === "resolved" &&
        occurrence.collectionValueId === target.statementId && occurrence.collectionElementType?.kind === "number" &&
        occurrence.targetSourceOrder === target.statementIndex && occurrence.collectionLength !== undefined &&
        occurrence.collectionLength !== null ? { target, length: occurrence.collectionLength } : null;
    }
    if (access.kind !== "member" || access.optional || access.name !== "length" || expression.references.length ||
        access.markerRange.start !== receiver.nameSpan.end || access.nameRange.start !== access.markerRange.end ||
        access.nameRange.end !== initializer.end || expression.geometryProperties.length !== 1) return null;
    const property = expression.geometryProperties[0];
    const target = property?.target;
    return property?.authoredOrdinaryMember && property.resolution === "resolved" && property.geometryName === receiver.name &&
      property.property === access.name && property.type?.kind === "number" &&
      sameSpan(property.elementNameSpan, receiver.nameSpan) && sameSpan(property.propertySpan, access.nameRange) &&
      sameSpan(property.span, initializer) && target?.kind === "collectionValueLength" &&
      target.valueId === target.statementId ? { target, length: target.length } : null;
  })();
  if (!checked) return null;
  const { target, length } = checked;
  if (typeof length !== "number" || !Number.isSafeInteger(length) || length < 0 ||
      target.valueType.kind !== "array" || target.valueType.elementType.kind !== "number" || target.statementIndex >= useIndex ||
      map.statementIdByStatementIndex?.get(target.statementIndex) !== target.statementId ||
      map.statementIndexByStatementId?.get(target.statementId) !== target.statementIndex) return null;
  const value = collectionValueSemanticForStatement(arrays, target.statementIndex);
  if (!value || value.ownerModuleDefinitionStatementIndex !== ownerIndex || value.statementId !== target.statementId ||
      value.statementIndex !== target.statementIndex || value.value?.kind !== "literal" ||
      value.declaredValueType?.kind !== "array" || value.declaredValueType.elementType.kind !== "number" ||
      collectionLengthForValueId(arrays, target.statementId) !== length) return null;
  const physical = exactPhysicalSpan(compiled.spans, use, receiver.nameSpan);
  const range = physical?.segments[0];
  if (!range || physical?.sourceRevision !== source.sourceRevision || physical.segments.length !== 1 ||
      source.normalizedSource.slice(range.from, range.to) !== receiver.name) return null;
  const parsed = parseDslSourceReference(receiver.name);
  if (parsed.kind !== "valid" || parsed.reference.path.absolute || parsed.reference.property !== null ||
      parsed.reference.occurrenceIndex !== null || parsed.reference.pathText !== receiver.name) return null;
  const find = (path: DslReferencePath) => {
    if (path.absolute) return null;
    const result = resolveSourceLexicalPathSegments(namespace, useIndex, path);
    const candidate = result.segments.at(-1);
    return result.lookup.kind === "resolved" && candidate?.kind === "typedDeclaration" && candidate.scopeId === useScope &&
      candidate.statement.kind === "typedDeclaration" && candidate.statement.bindingKind === "const" &&
      candidate.statementId === target.statementId && candidate.statementIndex === target.statementIndex ? candidate : null;
  };
  const declaration = find(parsed.reference.path);
  if (!declaration) return null;
  if (access.kind === "index") {
    const index = access.index;
    let ordinal: number;
    let indexSite: ReturnType<typeof modulePrimitiveConstReference> = null;
    if (index.kind === "numberLiteral") ordinal = index.value;
    else {
      const indexReference = index.kind === "reference" ? index : computedIndexReference;
      if (!indexReference || !expression.authoredReferenceRoles) return null;
      indexSite = modulePrimitiveConstReference(source, compiled, use, useIndex, expression, indexReference, "number", ownerIndex);
      if (!indexSite) return null;
      const analysis = compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis;
      const ownerId = map.statementIdByStatementIndex?.get(ownerIndex);
      const owner = ownerId ? analysis?.definitionsByStatementId.get(ownerId) : undefined;
      if (!analysis || !owner || owner.statementIndex !== ownerIndex || owner.statementId !== ownerId) return null;
      const entry = moduleBodyEntryAt(owner.bodyStatements, indexSite.declaration.statementIndex,
        indexSite.declaration.statementId, indexSite.declaration.statement.kind, analysis.documentId);
      const initializerEntry = entry?.scalarExpressions.length === 1 ? entry.scalarExpressions[0] : undefined;
      const indexInitializer = initializerEntry?.expression;
      if (!initializerEntry || initializerEntry.parameterKey !== null || indexInitializer?.type?.kind !== "number" ||
          indexInitializer.ast.kind !== "numberLiteral" || indexInitializer.references.length ||
          !sameSpan(indexInitializer.ast.span, initializerEntry.span)) return null;
      ordinal = indexInitializer.ast.value;
    }
    if (!Number.isSafeInteger(ordinal) || ordinal < 0 || ordinal >= length) return null;
    if (!computedIndexReference && indexSite && classifyDslCaretHit(indexSite.range, caret, source.normalizedSource.length) !== "none") return indexSite;
  }
  if (classifyDslCaretHit(range, caret, source.normalizedSource.length) === "none") return null;
  return { reference: parsed.reference, range, declaration, candidateProof: (path: DslReferencePath) => find(path) === declaration };
};

/** A point or line alias in a closed Module uses either a definition-owned
 * immutable construction value or a checked drawable at its final stage. The two
 * authorities stay distinct even if their coordinates are equal. */
const directModuleGeometryAliasOperandAt = (
  source: SourceSnapshot, compiled: CompiledDslDocument, use: DslStatement, useIndex: number, caret: number,
  initializer: DslSpan, entry: ModuleBodyStatementSemantic, ownerIndex: number, ownerId: string
) => {
  const map = compiled.statementMap;
  const namespace = compiled.sourceLexicalNamespace;
  const analysis = compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis;
  const useScope = namespace?.scopeIndex.scopeOfStatement.get(useIndex);
  const kind = use.kind === "typedDeclaration" ? use.valueType?.kind : undefined;
  if (!map || !namespace || !analysis || !useScope || (kind !== "point" && kind !== "line")) return null;
  const slots = entry.geometryReferences.filter(site => !site.runtimeOnly && site.parameterKey === null &&
    sameSpan(site.span, initializer));
  const reference = slots.length === 1 ? slots[0]!.reference : undefined;
  const target = reference?.target;
  const alias = analysis.geometryValuesByStatementIndex.get(useIndex);
  if (reference?.resolution !== "resolved" || reference.role !== (kind === "point" ? "pointReference" : "lineReference") ||
      reference.expectedGeometryKind !== kind || reference.coordinate !== null || !reference.nameSpan ||
      !sameSpan(reference.nameSpan, initializer) || !sameSpan(reference.span, initializer) ||
      alias?.initializer !== reference || alias.statementId !== entry.statementId ||
      alias.statementIndex !== useIndex || analysis.geometryValuesByStatementId.get(entry.statementId) !== alias ||
      alias.declaredValueType?.kind !== kind || alias.ownerModuleDefinitionStatementId !== ownerId ||
      alias.ownerModuleDefinitionStatementIndex !== ownerIndex ||
      (target?.kind !== "geometryValue" && target?.kind !== "sourceGeometry") || target.pointKey !== undefined ||
      (target.identity && (target.identity.documentId !== analysis.documentId || target.identity.localIdentity !== target.statementId)) ||
      map.statementIdByStatementIndex?.get(target.statementIndex) !== target.statementId ||
      map.statementIndexByStatementId?.get(target.statementId) !== target.statementIndex) return null;
  if (target.kind === "geometryValue") {
    const value = analysis.geometryValuesByStatementIndex.get(target.statementIndex);
    if (target.declaredInterfaceType !== kind || target.backingTarget !== null ||
        target.ownerModuleDefinitionStatementId !== ownerId || target.ownerModuleDefinitionStatementIndex !== ownerIndex ||
        !value || value.statementIndex !== target.statementIndex || value.statementId !== target.statementId ||
        analysis.geometryValuesByStatementId.get(target.statementId) !== value ||
        value.ownerModuleDefinitionStatementId !== ownerId || value.ownerModuleDefinitionStatementIndex !== ownerIndex ||
        value.declaredValueType?.kind !== kind || value.construction?.kind !== (kind === "point" ? "coordinate" : "segment") ||
        value.backingTarget !== null || isInlineGeometryOperand(value)) return null;
  } else {
    const owner = analysis.definitionsByStatementId.get(ownerId);
    const drawable = compiled.statements[target.statementIndex];
    const backing = alias.backingTarget;
    if (target.geometryKind !== kind || target.category !== kind ||
        target.stagePath?.length !== 1 || target.stagePath[0] !== "final" ||
        backing?.kind !== "sourceGeometry" || backing.statementId !== target.statementId ||
        backing.statementIndex !== target.statementIndex || backing.pointKey !== undefined ||
        backing.stagePath?.length !== 1 || backing.stagePath[0] !== "final" ||
        owner?.statementIndex !== ownerIndex || drawable?.kind !== "element" || drawable.category !== kind ||
        drawable.construction !== (kind === "point" ? "coordinate" : "segment") || drawable.extractPart || !moduleBodyEntryAt(owner.bodyStatements, target.statementIndex, target.statementId,
          drawable.kind, analysis.documentId)) return null;
  }
  const physical = exactPhysicalSpan(compiled.spans, use, initializer);
  const range = physical?.segments[0];
  if (!range || physical?.sourceRevision !== source.sourceRevision || physical.segments.length !== 1 ||
      source.normalizedSource.slice(range.from, range.to) !== reference.source ||
      classifyDslCaretHit(range, caret, source.normalizedSource.length) === "none") return null;
  const parsed = parseDslSourceReference(reference.source);
  if (parsed.kind !== "valid" || parsed.reference.path.absolute || parsed.reference.property !== null ||
      parsed.reference.occurrenceIndex !== null || parsed.reference.pathText !== reference.source) return null;
  const prove = (path: DslReferencePath) => {
    if (path.absolute) return null;
    const next = resolveSourceLexicalPathSegments(namespace, useIndex, path);
    const candidate = next.segments.at(-1);
    return next.lookup.kind === "resolved" && candidate?.scopeId === useScope &&
      candidate.statementId === target.statementId && candidate.statementIndex === target.statementIndex &&
      (target.kind === "geometryValue"
        ? candidate.statement.kind === "typedDeclaration" && candidate.statement.bindingKind === "const"
        : candidate.kind === "geometry" && candidate.statement.kind === "element" && candidate.statement.category === kind &&
          candidate.statement.construction === (kind === "point" ? "coordinate" : "segment"))
      ? candidate : null;
  };
  const declaration = prove(parsed.reference.path);
  return declaration ? { reference: parsed.reference, range, declaration,
    candidateProof: (path: DslReferencePath) => prove(path) === declaration } : null;
};

/** The compiler orders each definition's Record values by source index.
 * Match the authored alias with its checked target, not the materialized fields. */
const directModuleRecordAliasOperandAt = (
  source: SourceSnapshot, compiled: CompiledDslDocument, use: Extract<DslStatement, { kind: "typedDeclaration" }>,
  useIndex: number, caret: number, initializer: DslSpan, owner: ModuleDefinitionSemantic, id: string
) => {
  const namespace = compiled.sourceLexicalNamespace;
  const records = namespace?.recordSemanticAnalysis;
  const scope = namespace?.scopeIndex.scopeOfStatement.get(useIndex);
  const map = compiled.statementMap;
  if (!namespace || !records || !scope || !map || use.valueType?.kind !== "record") return null;
  const values = owner.recordValues;
  let lo = 0;
  let hi = values.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (values[mid]!.value.statementIndex < useIndex) lo = mid + 1;
    else hi = mid;
  }
  const selected = values[lo];
  const value = records.valuesByStatementIndex.get(useIndex);
  const reference = value?.reference;
  const target = selected?.target;
  const identity = value?.typeIdentity;
  // The preliminary Record analyzer may leave a qualified Module target
  // unbound; the definition-owned checked target below resolves its identity.
  if (!identity || !value || value.constructor || value.inlineCollectionMember || !reference ||
      value.statementId !== id || value.statementIndex !== useIndex || records.valuesByStatementId.get(id) !== value ||
      selected?.value.statementIndex !== useIndex || selected.value.statementId !== id || selected.value.typeIdentity !== identity ||
      selected.value.reference?.name !== reference.name || !sameSpan(selected.value.reference.span, initializer) ||
      values[lo + 1]?.value.statementIndex === useIndex || selected.valueExpression ||
      (reference.targetTypeIdentity !== null && reference.targetTypeIdentity !== identity) || !sameSpan(reference.span, initializer) ||
      target?.kind !== "recordValue" || target.typeIdentity !== identity || target.statementIndex >= useIndex ||
      map.statementIdByStatementIndex?.get(target.statementIndex) !== target.statementId ||
      map.statementIndexByStatementId?.get(target.statementId) !== target.statementIndex ||
      moduleOwnerIndexOf(compiled.statements, target.statementIndex) !== owner.statementIndex) return null;
  const producer = records.valuesByStatementIndex.get(target.statementIndex);
  if (!producer?.constructor || producer.inlineCollectionMember || producer.typeIdentity !== identity ||
      producer.statementId !== target.statementId || producer.statementIndex !== target.statementIndex ||
      records.valuesByStatementId.get(target.statementId) !== producer) return null;
  const physical = exactPhysicalSpan(compiled.spans, use, initializer);
  const range = physical?.segments[0];
  if (!range || physical?.sourceRevision !== source.sourceRevision || physical.segments.length !== 1 ||
      source.normalizedSource.slice(range.from, range.to) !== reference.name ||
      classifyDslCaretHit(range, caret, source.normalizedSource.length) === "none") return null;
  const parsed = parseDslSourceReference(reference.name);
  if (parsed.kind !== "valid" || parsed.reference.path.absolute || parsed.reference.pathText !== reference.name ||
      parsed.reference.occurrenceIndex !== null || parsed.reference.property !== null) return null;
  const prove = (path: DslReferencePath) => {
    if (path.absolute) return null;
    const found = resolveSourceLexicalPath(namespace, useIndex, path);
    const declaration = found.kind === "resolved" ? found.declaration : null;
    return declaration?.kind === "recordValue" && declaration.scopeId === scope &&
      declaration.statement.kind === "typedDeclaration" && declaration.statement.bindingKind === "const" &&
      declaration.statementId === target.statementId && declaration.statementIndex === target.statementIndex ? declaration : null;
  };
  const declaration = prove(parsed.reference.path);
  return declaration ? { reference: parsed.reference, range, declaration,
    candidateProof: (path: DslReferencePath) => prove(path) === declaration } : null;
};

/** A closed Module alias retains the exact source collection selected in
 * semantic analysis. Do not follow computed or materialized collection rows. */
const directModuleCollectionAliasOperandAt = (
  source: SourceSnapshot, compiled: CompiledDslDocument, use: Extract<DslStatement, { kind: "typedDeclaration" }>,
  useIndex: number, caret: number, initializer: DslSpan, ownerIndex: number, id: string
) => {
  const namespace = compiled.sourceLexicalNamespace;
  const arrays = namespace?.geometryArraySemanticAnalysis;
  const map = compiled.statementMap;
  const scope = namespace?.scopeIndex.scopeOfStatement.get(useIndex);
  if (!namespace || !arrays || !map || !scope || use.valueType?.kind !== "array" ||
      use.valueType.elementType.kind !== "number") return null;
  const value = collectionValueSemanticForStatement(arrays, useIndex);
  const alias = value?.value;
  if (value?.ownerModuleDefinitionStatementIndex !== ownerIndex || value.statementId !== id ||
      value.statementIndex !== useIndex || value.declaredValueType?.kind !== "array" ||
      value.declaredValueType.elementType.kind !== "number" || alias?.kind !== "alias" || !("valueType" in alias) ||
      alias.valueType.kind !== "array" || alias.valueType.elementType.kind !== "number" ||
      !sameSpan(alias.sourceSpan, initializer)) return null;
  const originalIndex = map.statementIndexByStatementId?.get(alias.targetValueId);
  const original = originalIndex === undefined ? undefined : collectionValueSemanticForStatement(arrays, originalIndex);
  if (originalIndex === undefined || originalIndex >= useIndex || original?.statementIndex !== originalIndex ||
      original.statementId !== alias.targetValueId || original.ownerModuleDefinitionStatementIndex !== ownerIndex ||
      original.declaredValueType?.kind !== "array" || original.declaredValueType.elementType.kind !== "number" ||
      original.value?.kind !== "literal" || map.statementIdByStatementIndex?.get(originalIndex) !== alias.targetValueId) return null;
  const physical = exactPhysicalSpan(compiled.spans, use, initializer);
  const range = physical?.segments[0];
  if (!range || physical?.sourceRevision !== source.sourceRevision || physical.segments.length !== 1 ||
      classifyDslCaretHit(range, caret, source.normalizedSource.length) === "none") return null;
  const name = source.normalizedSource.slice(range.from, range.to);
  const parsed = parseDslSourceReference(name);
  if (parsed.kind !== "valid" || parsed.reference.path.absolute || parsed.reference.pathText !== name ||
      parsed.reference.property !== null || parsed.reference.occurrenceIndex !== null) return null;
  const prove = (path: DslReferencePath) => {
    if (path.absolute) return null;
    const found = resolveSourceLexicalPath(namespace, useIndex, path);
    const declaration = found.kind === "resolved" ? found.declaration : null;
    return declaration?.kind === "typedDeclaration" && declaration.scopeId === scope &&
      declaration.statement.kind === "typedDeclaration" && declaration.statement.bindingKind === "const" &&
      declaration.statementId === original.statementId && declaration.statementIndex === originalIndex ? declaration : null;
  };
  const declaration = prove(parsed.reference.path);
  return declaration ? { reference: parsed.reference, range, declaration,
    candidateProof: (path: DslReferencePath) => prove(path) === declaration } : null;
};

/** Static names select the name operand, not a runtime scalar value use.
 * In a closed Module both retained routes must match the exact local Number. */
const localModuleStaticNameOperandAt = (
  source: SourceSnapshot, compiled: CompiledDslDocument, use: DslStatement, useIndex: number,
  caret: number, initializer: DslSpan, expression: ModuleScalarExpressionSemantic, ownerIndex: number
) => {
  const ast = expression.ast;
  if (!expression.authoredReferenceRoles || ast.kind !== "call" || !sameSpan(ast.span, initializer) ||
      ast.args.length !== 1 || (ast.name !== "nameOf" && ast.name !== "sourceName")) return null;
  const argument = ast.args[0];
  if (argument?.kind !== "positional" || argument.expression.kind !== "reference") return null;
  const node = argument.expression;
  if (node.localArgumentDotSpan || !sameSpan(node.span, node.nameSpan) || !sameSpan(argument.span, node.span)) return null;
  if (ast.name === "sourceName") {
    if (expression.type?.kind !== "optional" || expression.type.valueType.kind !== "string" ||
        expression.references.length !== 1 || expression.staticNames?.length) return null;
    const selected = modulePrimitiveConstReference(source, compiled, use, useIndex, expression, node, "number", ownerIndex);
    return selected && classifyDslCaretHit(selected.range, caret, source.normalizedSource.length) !== "none" ? selected : null;
  }

  const sites = expression.staticNames;
  const known = sites?.length === 1 ? sites[0] : undefined;
  const target = known?.target;
  const namespace = compiled.sourceLexicalNamespace;
  const map = compiled.statementMap;
  const scope = namespace?.scopeIndex.scopeOfStatement.get(useIndex);
  if (expression.type?.kind !== "string" || expression.references.length || !namespace || !map || !scope ||
      !known || target?.kind !== "local" || !sameSpan(known.callSpan, initializer) || !sameSpan(known.nameSpan, node.nameSpan))
    return null;
  const physical = exactPhysicalSpan(compiled.spans, use, node.nameSpan);
  const range = physical?.segments[0];
  if (!range || physical?.sourceRevision !== source.sourceRevision || physical.segments.length !== 1 ||
      source.normalizedSource.slice(range.from, range.to) !== node.name ||
      classifyDslCaretHit(range, caret, source.normalizedSource.length) === "none") return null;
  const read = parseDslSourceReference(node.name);
  if (read.kind !== "valid" || read.reference.path.absolute || read.reference.pathText !== node.name ||
      read.reference.property !== null || read.reference.occurrenceIndex !== null) return null;
  const prove = (path: DslReferencePath) => {
    if (path.absolute) return null;
    const found = resolveSourceLexicalPath(namespace, useIndex, path);
    const declaration = found.kind === "resolved" ? found.declaration : null;
    return declaration?.kind === "typedDeclaration" && declaration.scopeId === scope && declaration.name === known.value &&
      declaration.statement.kind === "typedDeclaration" && declaration.statement.bindingKind === "const" &&
      declaration.statement.valueType?.kind === "number" && declaration.statementId === target.statementId &&
      declaration.statementIndex < useIndex && map.statementIdByStatementIndex?.get(declaration.statementIndex) === target.statementId &&
      map.statementIndexByStatementId?.get(target.statementId) === declaration.statementIndex &&
      moduleOwnerIndexOf(compiled.statements, declaration.statementIndex) === ownerIndex ? declaration : null;
  };
  const declaration = prove(read.reference.path);
  return declaration ? { reference: read.reference, range, declaration,
    candidateProof: (path: DslReferencePath) => prove(path) === declaration } : null;
};

/** M1's simple initializer uses the same authored body even if the closed
 * Module has never been instantiated. Use the exact local scalar or
 * Record field, literal index, or same-definition geometry value. */
export const localModuleConstInitializerSpellingSiteAt = (
  source: SourceSnapshot, compiled: CompiledDslDocument, useIndex: number, caret: number
) => {
  const use = compiled.statements[useIndex];
  const map = compiled.statementMap;
  const namespace = compiled.sourceLexicalNamespace;
  const analysis = compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis;
  const type = use?.kind === "typedDeclaration" ? use.valueType : undefined;
  const kind = type?.kind;
  const optionalString = type?.kind === "optional" && type.valueType.kind === "string";
  if (use?.kind !== "typedDeclaration" || use.bindingKind !== "const" ||
      (kind !== "number" && kind !== "boolean" && kind !== "string" && kind !== "point" && kind !== "line" && kind !== "record" && kind !== "array" && !optionalString) ||
      !use.payloadSpans.initializer || use.sourceRevision !== source.sourceRevision ||
      !compiled.document || compiled.moduleRuntimeContext || !analysis || !namespace || !map ||
      map.sourceRevision !== source.sourceRevision) return null;
  const ownerIndex = moduleOwnerIndexOf(compiled.statements, useIndex);
  if (ownerIndex === null) return null;
  const ownerId = map.statementIdByStatementIndex?.get(ownerIndex);
  const owner = ownerId ? analysis.definitionsByStatementId.get(ownerId) : undefined;
  const id = map.statementIdByStatementIndex?.get(useIndex);
  if (!ownerId || owner?.statementIndex !== ownerIndex || owner.statementId !== ownerId ||
      map.statementIndexByStatementId?.get(ownerId) !== ownerIndex ||
      !id || map.statementIndexByStatementId?.get(id) !== useIndex) return null;
  const closedScopeId = owner.bodyScopeId;
  const boundary = namespace.scopeIndex.scopes.get(closedScopeId);
  const useScope = namespace.scopeIndex.scopeOfStatement.get(useIndex);
  if (boundary?.kind !== "module" || boundary.openingStatementIndex !== ownerIndex ||
      !useScope || namespace.scopeIndex.scopes.get(useScope)?.kind !== "namespace") return null;
  const initializer = use.payloadSpans.initializer;
  if (kind === "array") {
    const selected = directModuleCollectionAliasOperandAt(source, compiled, use, useIndex, caret, initializer, ownerIndex, id);
    return selected ? { ...selected, closedScopeId, terminalNamespace: undefined } : null;
  }
  if (kind === "record") {
    const selected = directModuleRecordAliasOperandAt(source, compiled, use, useIndex, caret, initializer, owner, id);
    return selected ? { ...selected, closedScopeId, terminalNamespace: undefined } : null;
  }
  const entry = moduleBodyEntryAt(owner.bodyStatements, useIndex, id, use.kind, analysis.documentId);
  if (kind === "point" || kind === "line") {
    const selected = entry && directModuleGeometryAliasOperandAt(source, compiled, use, useIndex, caret,
      initializer, entry, ownerIndex, ownerId);
    return selected ? { ...selected, closedScopeId, terminalNamespace: undefined } : null;
  }
  const site = entry?.scalarExpressions.length === 1 ? entry.scalarExpressions[0] : undefined;
  if (!site || site.parameterKey !== null || site.expression.type?.kind !== kind || !sameSpan(site.span, initializer)) return null;
  if (kind === "string" || optionalString) {
    const named = localModuleStaticNameOperandAt(source, compiled, use, useIndex, caret, initializer, site.expression, ownerIndex);
    if (named || optionalString) return named ? { ...named, closedScopeId, terminalNamespace: undefined } : null;
  }
  const selected = directModulePrimitiveConstOperandAt(source, compiled, use, useIndex, caret, initializer, site.expression, ownerIndex, kind === "number") ??
    directModuleNumericInputOperandAt(source, compiled, use, useIndex, caret, initializer, site.expression, ownerIndex) ??
    directModuleRecordFieldOperandAt(source, compiled, use, useIndex, caret, initializer, site.expression, ownerIndex) ??
    directModuleCollectionOperandAt(source, compiled, use, useIndex, caret, initializer, site.expression, ownerIndex);
  return selected ? { ...selected, closedScopeId, terminalNamespace: undefined } : null;
};

/** Closed Module collection headers keep the definition-owned collection
 * that materialization will resolve, even before there is any instance. */
export const localModuleCollectionForSourceSpellingSiteAt = (
  source: SourceSnapshot, compiled: CompiledDslDocument, useIndex: number, caret: number
) => {
  const use = compiled.statements[useIndex];
  const map = compiled.statementMap;
  const namespace = compiled.sourceLexicalNamespace;
  const arrays = namespace?.geometryArraySemanticAnalysis;
  const analysis = compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis;
  if (use?.kind !== "element" || use.type !== "forGroup" || !use.opensBlock || !use.forSource || !use.forSourceSpan ||
      use.forCarries?.length || !compiled.document || compiled.moduleRuntimeContext || !analysis || !namespace || !arrays ||
      use.sourceRevision !== source.sourceRevision || map?.sourceRevision !== source.sourceRevision) return null;
  const ownerIndex = moduleOwnerIndexOf(compiled.statements, useIndex);
  if (ownerIndex === null) return null;
  const ownerId = map.statementIdByStatementIndex?.get(ownerIndex);
  const owner = ownerId ? analysis.definitionsByStatementId.get(ownerId) : undefined;
  const id = map.statementIdByStatementIndex?.get(useIndex);
  const scopeId = namespace.scopeIndex.scopeOfStatement.get(useIndex);
  if (!ownerId || owner?.statementId !== ownerId || owner.statementIndex !== ownerIndex ||
      map.statementIndexByStatementId?.get(ownerId) !== ownerIndex || !id ||
      map.statementIndexByStatementId?.get(id) !== useIndex ||
      !moduleBodyEntryAt(owner.bodyStatements, useIndex, id, use.kind, analysis.documentId) ||
      !scopeId || namespace.scopeIndex.scopes.get(scopeId)?.kind !== "namespace") return null;
  const boundary = namespace.scopeIndex.scopes.get(owner.bodyScopeId);
  if (boundary?.kind !== "module" || boundary.openingStatementIndex !== ownerIndex) return null;
  for (let scope = scopeId; scope !== owner.bodyScopeId;) {
    const current = namespace.scopeIndex.scopes.get(scope);
    if (current?.kind !== "namespace" || !current.parentId) return null;
    scope = current.parentId;
  }
  const parsed = parseDslSourceReference(use.forSource);
  if (parsed.kind !== "valid" || parsed.reference.path.absolute || parsed.reference.pathText !== use.forSource ||
      parsed.reference.property !== null || parsed.reference.occurrenceIndex !== null) return null;
  const physical = exactPhysicalSpan(compiled.spans, use, use.forSourceSpan);
  const range = physical?.segments[0];
  if (!range || physical?.sourceRevision !== source.sourceRevision || physical.segments.length !== 1 ||
      source.normalizedSource.slice(range.from, range.to) !== use.forSource ||
      classifyDslCaretHit(range, caret, source.normalizedSource.length) === "none") return null;
  const resolve = (path: DslReferencePath) => {
    if (path.absolute) return null;
    const found = resolveSourceLexicalPath(namespace, useIndex, path);
    return found.kind === "resolved" ? found.declaration : null;
  };
  const declaration = resolve(parsed.reference.path);
  if (declaration?.kind !== "typedDeclaration" || declaration.scopeId !== scopeId ||
      declaration.statementIndex >= useIndex || declaration.statement.kind !== "typedDeclaration" ||
      declaration.statement.bindingKind !== "const" || declaration.statement.valueType?.kind !== "array" ||
      declaration.statement.valueType.elementType.kind !== "number" ||
      map.statementIdByStatementIndex?.get(declaration.statementIndex) !== declaration.statementId ||
      map.statementIndexByStatementId?.get(declaration.statementId) !== declaration.statementIndex) return null;
  const collection = collectionValueSemanticForStatement(arrays, declaration.statementIndex);
  if (collection?.ownerModuleDefinitionStatementIndex !== ownerIndex || collection.statementId !== declaration.statementId ||
      collection.statementIndex !== declaration.statementIndex || collection.value?.kind !== "literal" ||
      collection.declaredValueType?.kind !== "array" || collection.declaredValueType.elementType.kind !== "number") return null;
  return { reference: parsed.reference, range, declaration, closedScopeId: owner.bodyScopeId,
    terminalNamespace: undefined, candidateProof: (path: DslReferencePath) => resolve(path) === declaration };
};

/** Header, point and scalar slots borrow the same authored recipe/body pair.
 * Never traverse materialized Module recipes to prove a source edit. */
const localModuleAuthoredRecipeAt = (
  source: SourceSnapshot, compiled: CompiledDslDocument, useIndex: number
) => {
  const use = compiled.statements[useIndex];
  const map = compiled.statementMap;
  const namespace = compiled.sourceLexicalNamespace;
  const analysis = compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis;
  if (use?.kind !== "transformation" || use.sourceRevision !== source.sourceRevision ||
      map?.sourceRevision !== source.sourceRevision || !namespace || !analysis ||
      !compiled.document || compiled.moduleRuntimeContext) return null;
  const ownerIndex = moduleOwnerIndexOf(compiled.statements, useIndex);
  if (ownerIndex === null) return null;
  const ids = map.statementIdByStatementIndex;
  const ownerId = ids?.get(ownerIndex);
  const owner = ownerId ? analysis.definitionsByStatementId.get(ownerId) : undefined;
  const id = ids?.get(useIndex);
  if (!ownerId || owner?.statementIndex !== ownerIndex || owner.statementId !== ownerId ||
      map.statementIndexByStatementId?.get(ownerId) !== ownerIndex ||
      !id || map.statementIndexByStatementId?.get(id) !== useIndex) return null;
  const scopeId = owner.bodyScopeId;
  const boundary = namespace.scopeIndex.scopes.get(scopeId);
  if (scopeId !== `module:${ownerId}` || boundary?.kind !== "module" || boundary.openingStatementIndex !== ownerIndex) return null;
  const entry = moduleBodyEntryAt(owner.bodyStatements, useIndex, id, use.kind, analysis.documentId);
  const recipe = compiled.sourceTransformationSpelling?.recipesByStatementIndex.get(useIndex);
  if (!entry || recipe?.id !== id || recipe.sourceStatementId !== id || recipe.sourceStatementIndex !== useIndex ||
      recipe.construction !== use.construction || recipe.operation.kind !== use.construction ||
      !recipe.enabled || recipe.stageName !== transformationPrefixName(useIndex) || recipe.recipeOwnerPath.length ||
      recipe.runtimeSourceOrder !== undefined || recipe.runtimeInstancePath !== undefined) return null;
  return { use, map, namespace, analysis, ownerIndex, owner, ids, entry, recipe, closedScopeId: scopeId };
};

type LocalModuleAuthoredRecipe = NonNullable<ReturnType<typeof localModuleAuthoredRecipeAt>>;

/** Use the definition-owned recipe and body entry, even with no instance.
 * The closed Module boundary never acquires an absolute root spelling. */
const localModuleDirectRecipeHeaderSpellingSiteAt = (
  source: SourceSnapshot, compiled: CompiledDslDocument, useIndex: number, caret: number,
  { use, map, namespace, analysis, owner, ids, recipe }: LocalModuleAuthoredRecipe
) => {
  if (use.stageName !== null) return null;
  const targetCount = use.targets.length;
  const allowsPair = use.construction === "move" || use.construction === "mirrorMove";
  if (allowsPair ? targetCount !== 1 && targetCount !== 2
    : targetCount !== (use.construction === "edge" ? 2 : 1)) return null;
  if (recipe.targets.length !== targetCount) return null;
  const scope = namespace.scopeIndex.scopeOfStatement.get(useIndex);
  const groups = referenceSpellingGroupPath(compiled, namespace, scope, owner.bodyScopeId, false);
  if (!groups?.length) return null;
  const resolve = (path: DslReferencePath) => {
    if (path.absolute) return null;
    const found = resolveSourceLexicalPath(namespace, useIndex, path);
    return found.kind === "resolved" ? found.declaration : null;
  };
  const members = [];
  for (let ordinal = 0; ordinal < targetCount; ordinal++) {
    const authored = use.targets[ordinal]!;
    const target = recipe.targets[ordinal];
    if (!target || target.occurrenceIndex !== undefined || target.stagePath.length) return null;
    if (target.source !== authored.source) return null;
    const ordinary = parseDslSourceReference(authored.source);
    const hasEndpoint = use.construction === "extend" || use.construction === "edge";
    const reference = hasEndpoint ? parseDslAuthoredTransformationTarget(authored.source)
      : ordinary.kind === "valid" ? ordinary.reference : null;
    const endpoint = reference?.property ?? null;
    if (hasEndpoint && endpoint !== "start" && endpoint !== "end") return null;
    if (!reference || reference.path.absolute || reference.pathRange.start !== 0 ||
        reference.occurrenceIndex !== null || (!hasEndpoint && endpoint !== null) || target.endpointKey !== (endpoint ?? undefined) ||
        authored.source.slice(reference.pathRange.end) !== (endpoint ? `#${endpoint}` : "")) return null;
    const physical = exactPhysicalSpan(compiled.spans, use, authored.span);
    const whole = physical?.segments[0];
    if (!whole || physical?.sourceRevision !== source.sourceRevision || physical.segments.length !== 1 ||
        source.normalizedSource.slice(whole.from, whole.to) !== authored.source) return null;
    const range = { from: whole.from, to: whole.from + reference.pathRange.end };
    const declaration = resolve(reference.path);
    if (declaration?.kind !== "geometry" || declaration.scopeId !== scope ||
        declaration.statement.kind !== "element" || declaration.statement.category !== "line" ||
        declaration.statement.construction !== "segment" || declaration.statement.extractPart ||
        declaration.statementId !== target.ownerId || declaration.statementIndex >= useIndex ||
        ids?.get(declaration.statementIndex) !== declaration.statementId ||
        map.statementIndexByStatementId?.get(declaration.statementId) !== declaration.statementIndex ||
        !moduleBodyEntryAt(owner.bodyStatements, declaration.statementIndex, declaration.statementId,
          declaration.statement.kind, analysis.documentId)) return null;
    members.push({ reference, range, declaration });
  }
  if (members.length === 2 && members[0]?.declaration === members[1]?.declaration) return null;
  const hits = members.filter(({ range }) => classifyDslCaretHit(range, caret, source.normalizedSource.length) !== "none");
  if (hits.length !== 1) return null;
  const selected = hits[0]!;
  return { ...selected, closedScopeId: owner.bodyScopeId,
    terminalNamespace: undefined, candidateProof: (path: DslReferencePath) => resolve(path) === selected.declaration };
};

/** A direct point anchor must agree in the authored recipe and Module body. */
const localModuleRecipePointSpellingSiteAt = (
  source: SourceSnapshot, compiled: CompiledDslDocument, useIndex: number, caret: number,
  { use, map, namespace, analysis, owner, ids, entry, recipe }: LocalModuleAuthoredRecipe
) => {
  if (recipe.targets.length !== use.targets.length || recipe.targets.some((target, ordinal) =>
      target.source !== use.targets[ordinal]?.source || target.occurrenceIndex !== undefined || target.stagePath.length)) return null;
  const op = recipe.operation;
  const slots = op.kind === "extend" ? [{ attr: "to", key: "point", anchor: op.point }]
    : op.kind === "move" ? [
      { attr: "from", key: "startPoint", anchor: op.startPoint }, { attr: "to", key: "endPoint", anchor: op.endPoint }]
    : op.kind === "mirrorMove"
      ? [{ attr: "axis1", key: "axisPoint1", anchor: op.axisPoint1 }, { attr: "axis2", key: "axisPoint2", anchor: op.axisPoint2 }]
      : [];
  const scope = namespace.scopeIndex.scopeOfStatement.get(useIndex);
  if (!referenceSpellingGroupPath(compiled, namespace, scope, owner.bodyScopeId, false)?.length) return null;
  const resolve = (path: DslReferencePath) => {
    if (path.absolute) return null;
    const result = resolveSourceLexicalPath(namespace, useIndex, path);
    return result.kind === "resolved" ? result.declaration : null;
  };
  const hits = [];
  for (const { attr, key, anchor } of slots) {
    if (anchor?.mode !== "reference") continue;
    const span = attributeValueSpan(use, attr);
    if (!span) continue;
    const physical = exactPhysicalSpan(compiled.spans, use, span);
    const range = physical?.segments[0];
    if (!range || physical?.sourceRevision !== source.sourceRevision || physical.segments.length !== 1 ||
        classifyDslCaretHit(range, caret, source.normalizedSource.length) === "none") continue;
    const matches = entry.geometryReferences.filter(slot => !slot.runtimeOnly && slot.parameterKey === key && sameSpan(slot.span, span));
    const semantic = matches.length === 1 ? matches[0]?.reference : undefined;
    const target = semantic?.target;
    if (semantic?.resolution !== "resolved" || semantic.role !== "pointReference" ||
        semantic.expectedGeometryKind !== "point" || semantic.coordinate !== null || !semantic.nameSpan ||
        !sameSpan(semantic.nameSpan, span) || !sameSpan(semantic.span, span) ||
        source.normalizedSource.slice(range.from, range.to) !== semantic.source ||
        target?.kind !== "sourceGeometry" || target.geometryKind !== "point" || target.category !== "point" ||
        target.pointKey !== undefined || target.stagePath?.length !== 1 || target.stagePath[0] !== "final" ||
        target.statementId !== anchor.pointId || target.statementIndex >= useIndex) return null;
    const read = parseDslSourceReference(semantic.source);
    if (read.kind !== "valid" || read.reference.pathText !== semantic.source || read.reference.property !== null ||
        read.reference.occurrenceIndex !== null) return null;
    const declaration = resolve(read.reference.path);
    if (declaration?.kind !== "geometry" || declaration.scopeId !== scope ||
        declaration.statement.kind !== "element" || declaration.statement.type !== "freePoint" || declaration.statement.extractPart ||
        declaration.statementId !== target.statementId || declaration.statementIndex !== target.statementIndex ||
        ids?.get(target.statementIndex) !== target.statementId ||
        map.statementIndexByStatementId?.get(target.statementId) !== target.statementIndex ||
        !moduleBodyEntryAt(owner.bodyStatements, target.statementIndex, target.statementId,
          declaration.statement.kind, analysis.documentId)) return null;
    hits.push({ reference: read.reference, range, declaration });
  }
  if (hits.length !== 1) return null;
  const selected = hits[0]!;
  return { ...selected, closedScopeId: owner.bodyScopeId, terminalNamespace: undefined,
    candidateProof: (path: DslReferencePath) => resolve(path) === selected.declaration };
};

/** Borrow the same definition-owned direct measurement roles used by the
 * recipe compiler. Rename only a proven drawable path, never its slot,
 * endpoint suffix or source-use position. Instances are not query authority. */
const moduleRecipeMeasurementSpellingAt = (
  source: SourceSnapshot, compiled: CompiledDslDocument, useIndex: number, caret: number,
  { use, map, namespace, ownerIndex, analysis }: LocalModuleAuthoredRecipe,
  slot: DslSpan, expression: ModuleScalarExpressionSemantic
) => {
  const call = expression.ast;
  if (call.kind !== "call" || call.name !== "pathDistance" || !sameSpan(call.span, slot) ||
      expression.type?.kind !== "number" || !expression.authoredReferenceRoles ||
      expression.references.length || expression.geometryProperties.length ||
      expression.geometryBuiltinArguments.length !== 3 || call.args.length !== 3) return null;
  const signature = getBuiltinFunctionDefinition(call.name)?.signatures[0];
  if (signature?.callingStyle !== "named" || signature.parameters.length !== 3) return null;

  const roles = new Set<number>();
  const picks = [];
  for (const operand of expression.geometryBuiltinArguments) {
    const parameter = signature.parameters[operand.argumentIndex];
    const ref = operand.reference;
    const target = ref.target;
    if (!parameter || roles.has(operand.argumentIndex) || operand.builtinName !== call.name ||
        operand.expectedGeometryType !== parameter.type || operand.endpointKey ||
        ref.resolution !== "resolved" || ref.coordinate || !ref.nameSpan ||
        !sameSpan(operand.span, ref.span) || operand.span.start < slot.start || operand.span.end > slot.end ||
        target?.kind !== "sourceGeometry" || !target.stagePath?.length ||
        !target.stagePath.every(stage => stage.length > 0) || target.statementIndex >= useIndex ||
        moduleOwnerIndexOf(compiled.statements, target.statementIndex) !== ownerIndex ||
        map.statementIdByStatementIndex?.get(target.statementIndex) !== target.statementId ||
        map.statementIndexByStatementId?.get(target.statementId) !== target.statementIndex ||
        (target.identity && (target.identity.documentId !== analysis.documentId ||
          target.identity.localIdentity !== target.statementId))) return null;
    roles.add(operand.argumentIndex);
    const argument = call.args.find(candidate => candidate.kind === "named" && candidate.name === parameter.name);
    if (!argument || !sameSpan(argument.expression.span, operand.span)) return null;
    const name = exactPhysicalSpan(compiled.spans, use, ref.nameSpan);
    const range = name?.segments[0];
    if (!range || name?.sourceRevision !== source.sourceRevision || name.segments.length !== 1) return null;
    picks.push({ operand, target, range, span: range });
  }
  const selected = selectDslCaretTarget(picks, caret, source.normalizedSource.length);
  if (!selected) return null;
  const { operand, target, range } = selected;
  const whole = exactPhysicalSpan(compiled.spans, use, operand.span);
  const full = whole?.segments[0];
  if (!full || whole?.sourceRevision !== source.sourceRevision ||
      whole.segments.length !== 1 || full.from !== range.from) return null;
  const spelling = source.normalizedSource.slice(full.from, full.to);
  const plain = target.pointKey ? undefined : parseDslSourceReference(spelling);
  const reference = target.pointKey ? parseDslAuthoredGeometryOperandReference(spelling)
    : plain?.kind === "valid" ? plain.reference : null;
  if (!reference || reference.path.absolute || reference.occurrenceIndex !== null ||
      reference.property !== (target.pointKey ?? null) ||
      reference.pathText !== source.normalizedSource.slice(range.from, range.to) ||
      source.normalizedSource.slice(range.to, full.to) !== (target.pointKey ? `#${target.pointKey}` : "")) return null;
  const proof = resolveSourceLexicalPath(namespace, useIndex, reference.path);
  if (proof.kind !== "resolved" || proof.declaration.kind !== "geometry" ||
      proof.declaration.statementId !== target.statementId || proof.declaration.statementIndex !== target.statementIndex) return null;
  return { reference, declaration: proof.declaration, range, span: range };
};

/** The selected closed Module numeric slot is source-owned even when the
 * definition has no materialized instance. */
const moduleRecipeNumericSpellingSiteAt = (
  source: SourceSnapshot, compiled: CompiledDslDocument, useIndex: number, caret: number,
  authored: LocalModuleAuthoredRecipe
) => {
  const { use, map, namespace, analysis, ownerIndex, owner, entry, recipe, closedScopeId } = authored;
  const logical = compiled.spans.logicalStatementByRangeFrom.get(use.documentRange.from);
  if (!logical) return null;
  const slots = transformationNumericInputs(recipe.operation);
  const picks = [];
  for (const slot of slots) {
    const outer = attributeValueSpan(use, slot.argumentKey);
    const axis = slot.parameterPath.endsWith(".x") ? "x" : slot.parameterPath.endsWith(".y") ? "y" : undefined;
    const range = outer && (axis ? coordinateComponent(logical.logicalText, outer, axis) : outer);
    if (!range || !exactPhysicalSpan(compiled.spans, use, range)?.segments.some(segment =>
        classifyDslCaretHit(segment, caret, source.normalizedSource.length) !== "none")) continue;
    const matches = entry.scalarExpressions.filter(site => site.parameterKey === slot.parameterPath && sameSpan(site.span, range));
    const site = matches.length === 1 ? matches[0] : undefined;
    if (site?.expression.type?.kind !== "number") continue;
    const guarded = () => {
      const expr = site.expression;
      const ast = expr.ast;
      // Only the authored move coordinate branch is in scope. Keep the
      // activation parameter and the branch alternative entirely untouched.
      if (recipe.operation.kind !== "move" || slot.parameterPath !== "endPoint.x" ||
          !expr.authoredReferenceRoles || ast.kind !== "valueIf" || !sameSpan(ast.span, range) ||
          ast.condition.kind !== "reference" || ast.condition.localArgumentDotSpan ||
          ast.thenBranch.kind !== "reference" || ast.elseBranch?.kind !== "numberLiteral" ||
          expr.references.length !== 2 || expr.geometryProperties.length) return null;
      const condition = ast.condition;
      const guards = expr.references.filter(ref => ref.resolution === "resolved" && ref.name === condition.name &&
        sameSpan(ref.nameSpan, condition.nameSpan) && sameSpan(ref.span, condition.span));
      const parameter = guards.length === 1 ? guards[0]?.target : undefined;
      const slotParameter = parameter?.kind === "parameter" ? owner.parameters[parameter.parameterIndex] : undefined;
      if (parameter?.kind !== "parameter" || parameter.definitionStatementId !== owner.statementId ||
          (parameter.definitionIdentity && (parameter.definitionIdentity.documentId !== analysis.documentId ||
            parameter.definitionIdentity.localIdentity !== owner.statementId)) ||
          slotParameter?.parameterIndex !== parameter.parameterIndex || slotParameter.name !== condition.name ||
          slotParameter.valueType?.kind !== "boolean") return null;
      const operand = modulePrimitiveConstReference(source, compiled, use, useIndex, expr, ast.thenBranch, "number", ownerIndex);
      return operand && classifyDslCaretHit(operand.range, caret, source.normalizedSource.length) !== "none" ? operand : null;
    };
    const numeric = directModulePrimitiveConstOperandAt(source, compiled, use, useIndex, caret, range, site.expression, ownerIndex, true) ?? guarded();
    if (numeric) picks.push({ ...numeric, span: numeric.range });
    const measurement = moduleRecipeMeasurementSpellingAt(source, compiled, useIndex, caret, authored, range, site.expression);
    if (measurement) picks.push(measurement);
    for (const property of site.expression.geometryProperties) {
      const span = property.elementNameSpan;
      const target = property.target;
      if (property.resolution !== "resolved" || target?.kind !== "sourceGeometryProperty" ||
          property.type?.kind !== "number" || target.property !== property.property || !target.stagePath?.length ||
          !target.stagePath.every(stage => typeof stage === "string" && stage.length > 0) ||
          span.start < range.start || property.span.end > range.end ||
          span.end > property.propertySpan.start ||
          logical.logicalText.slice(span.end, property.propertySpan.end) !== `#${property.property}` ||
          moduleOwnerIndexOf(compiled.statements, target.statementIndex) !== ownerIndex ||
          map.statementIdByStatementIndex?.get(target.statementIndex) !== target.statementId ||
          map.statementIndexByStatementId?.get(target.statementId) !== target.statementIndex ||
          (target.identity && (target.identity.documentId !== analysis.documentId || target.identity.localIdentity !== target.statementId))) continue;
      const exact = exactPhysicalSpan(compiled.spans, use, span);
      const physical = exact?.segments[0];
      if (exact?.sourceRevision !== source.sourceRevision || exact.segments.length !== 1 || !physical ||
          classifyDslCaretHit(physical, caret, source.normalizedSource.length) === "none" ||
          source.normalizedSource.slice(physical.from, physical.to) !== property.geometryName) continue;
      const parsed = parseDslSourceReference(property.geometryName);
      if (parsed.kind !== "valid" || parsed.reference.path.absolute || parsed.reference.property !== null ||
          parsed.reference.occurrenceIndex !== null || parsed.reference.pathText !== property.geometryName) continue;
      const proof = resolveSourceLexicalPathSegments(namespace, useIndex, parsed.reference.path);
      const declaration = proof.segments.at(-1);
      if (proof.lookup.kind !== "resolved" || declaration?.kind !== "geometry" ||
          declaration.statementId !== target.statementId || declaration.statementIndex !== target.statementIndex) continue;
      picks.push({ span: physical, reference: parsed.reference, declaration });
    }
  }
  const selected = selectDslCaretTarget(picks, caret, source.normalizedSource.length);
  return selected ? { reference: selected.reference, declaration: selected.declaration,
    range: selected.span, closedScopeId, terminalNamespace: undefined } : null;
};

export const localModuleRecipeSpellingSiteAt = (
  source: SourceSnapshot, compiled: CompiledDslDocument, useIndex: number, caret: number
) => {
  const authored = localModuleAuthoredRecipeAt(source, compiled, useIndex);
  if (!authored || caret < authored.use.documentRange.from || caret > authored.use.documentRange.to) return null;
  return localModuleDirectRecipeHeaderSpellingSiteAt(source, compiled, useIndex, caret, authored) ??
    localModuleRecipePointSpellingSiteAt(source, compiled, useIndex, caret, authored) ??
    moduleRecipeNumericSpellingSiteAt(source, compiled, useIndex, caret, authored);
};

/** Source and compiler must independently agree on the current authored
 * token and its actual declaration version before any alternate is tried. */
const directNumericHeaderSlotSpellingAt = (
  source: SourceSnapshot, compiled: CompiledDslDocument, use: DslStatement, useIndex: number,
  key: string, scopeId: string, sourceOrder: number, caret: number,
  { axis, declarationScope = scopeId }: { axis?: "x" | "y"; declarationScope?: string } = {}
) => {
  const logical = compiled.spans.logicalStatementByRangeFrom.get(use.documentRange.from);
  const outer = attributeValueSpan(use, key);
  const slot = outer && (axis ? logical && coordinateComponent(logical.logicalText, outer, axis) : outer);
  if (!slot) return null;
  const parameterKey = axis ? `${key}:${axis}` : key;
  const numeric = compiled.numericBindings?.get(propertyBindingOccurrenceKey(useIndex, parameterKey));
  if (numeric?.parameterKey !== parameterKey || numeric.typedExpression?.kind !== "reference" ||
      numeric.typedExpression.type?.kind !== "number" || !numeric.typedExpression.bindingId ||
      numeric.typedExpression.nameSpan.start !== 0 || numeric.typedExpression.nameSpan.end !== slot.end - slot.start ||
      numeric.references.length !== 1) return null;
  const node = numeric.typedExpression;
  const proof = numeric.references[0]!;
  const selected = scalarSite(source, compiled, useIndex, caret, node, slot.start);
  if (!selected || !sameSpan(proof.nameSpan, slot) || proof.site.statementIndex !== useIndex ||
      proof.site.scopeId !== scopeId || proof.name !== node.name || proof.bindingId !== node.bindingId ||
      proof.physicalNameSpan?.sourceRevision !== source.sourceRevision || proof.physicalNameSpan.segments.length !== 1 ||
      proof.physicalNameSpan.segments[0]?.from !== selected.span.from || proof.physicalNameSpan.segments[0].to !== selected.span.to) return null;
  const result = resolvedScalarOccurrenceSpellingAt(source, compiled, use, useIndex, caret, {
    selected, nameSpan: slot, resolutionSite: { scopeId, statementIndex: useIndex },
    ownerSite: { kind: "ownerless" }, sourceOrder
  });
  if (!result || result.declaration.scopeId !== declarationScope) return null;
  const previous = logical?.logicalText[slot.start - 1] ?? "";
  const separated = /\s/u.test(previous) || (axis !== undefined && (previous === "(" || previous === ","));
  return { ...result, bindingProof: (name: string) =>
    (!name.startsWith("::") || separated) && result.bindingProof(name) };
};

/** Match a bound or step to its actual compiled numeric slot at the
 * header's scope and execution position, before its iteration binding. */
const rootRangeHeaderSpellingSiteAt = (
  source: SourceSnapshot, compiled: CompiledDslDocument, use: DslStatement, useIndex: number, caret: number
) => {
  if (use.kind !== "element" || use.type !== "forGroup" || !use.opensBlock || use.forSource !== undefined ||
      use.forCarries?.length || !compiled.document) return null;
  const map = compiled.statementMap;
  const namespace = compiled.sourceLexicalNamespace;
  const scopeId = namespace?.scopeIndex.scopeOfStatement.get(useIndex);
  const id = map?.elementIdByStatementIndex.get(useIndex);
  const info = id ? map?.byElementId.get(id) : undefined;
  if (!map || !namespace || !scopeId || staticSourceOwnerForStatement(namespace,useIndex)?.boundary.kind !== "root" ||
      !id || info?.sourceRevision !== source.sourceRevision || info.statementIndex !== useIndex ||
      compiled.sourceElementsByStatementIndex.get(useIndex)?.id !== id) return null;
  const sourceOrder = compiled.scalarExecutionPositionByRuntimeElementId?.get(id) ??
    (compiled.bindingVersions?.requiresExecutionOrdering ? undefined : info.statementIndex);
  if (sourceOrder === undefined) return null;
  for (const key of ["min", "max", "step"]) {
    const result = directNumericHeaderSlotSpellingAt(source, compiled, use, useIndex, key, scopeId, sourceOrder, caret);
    if (result) return result;
  }
  return null;
};

/** Borrow the compiled loop's selected collection, resolving from the
 * header (not the child scope where the iteration variable is active). */
const rootCollectionForSourceSpellingAt = (
  source: SourceSnapshot, compiled: CompiledDslDocument, use: DslStatement, useIndex: number, caret: number
) => {
  if (use.kind !== "element" || use.type !== "forGroup" || !use.opensBlock || !use.forSource || !use.forSourceSpan ||
      !compiled.document) return null;
  const map = compiled.statementMap;
  const runtime = compiled.moduleRuntimeContext;
  const authority=runtime?sourceOperationGraphRootForSnapshot(compiled,source):null;
  if(authority&&authority.status!=="ready")return null;
  const root=authority?.rootDocument;
  const namespace = compiled.sourceLexicalNamespace;
  const arrays = namespace?.geometryArraySemanticAnalysis;
  const loop = compiled.sourceElementsByStatementIndex.get(useIndex);
  const id = map?.elementIdByStatementIndex.get(useIndex);
  const owner = id ? map?.byElementId.get(id) : undefined;
  if (!namespace || !arrays || !id || !map || owner?.statementIndex !== useIndex ||
      owner.sourceRevision !== source.sourceRevision || loop?.type !== "forGroup" || loop.id !== id ||
      loop.iterationSource !== use.forSource || loop.iterationElementValueType?.kind !== "number" ||
      loop.iterationElementType?.kind !== "number" || loop.iterationSourceOrder === undefined) return null;
  const loopStatementId = map.statementIdByStatementIndex?.get(useIndex);
  if (runtime && (!loopStatementId || root?.statementIdByStatementIndex.get(useIndex) !== loopStatementId)) return null;
  if (use.forCarries?.length && (!loopStatementId || !rootSingleNumericCarryProof(compiled, use, useIndex, loopStatementId))) return null;
  const parsed = parseDslSourceReference(use.forSource);
  if (parsed.kind !== "valid" || parsed.reference.pathText !== use.forSource ||
      parsed.reference.property !== null || parsed.reference.occurrenceIndex !== null) return null;
  const physical = exactPhysicalSpan(compiled.spans, use, use.forSourceSpan);
  const range = physical?.segments[0];
  if (!range || physical?.sourceRevision !== source.sourceRevision || physical.segments.length !== 1 ||
      source.normalizedSource.slice(range.from, range.to) !== use.forSource ||
      classifyDslCaretHit(range, caret, source.normalizedSource.length) === "none") return null;
  const selected = resolveSourceLexicalPath(namespace, useIndex, parsed.reference.path);
  if (selected.kind !== "resolved" || selected.declaration.kind !== "typedDeclaration") return null;
  const { declaration } = selected;
  const { statementId, statementIndex, statement } = declaration;
  const value = collectionValueSemanticForStatement(arrays, statementIndex);
  if (statement.kind !== "typedDeclaration" || statement.bindingKind !== "const" || statement.valueType?.kind !== "array" ||
      statement.valueType.elementType.kind !== "number" || statementIndex >= useIndex ||
      loop.iterationSourceValueId !== statementId || !value?.value ||
      value.ownerModuleDefinitionStatementIndex !== null || value.statementId !== statementId ||
      map.statementIdByStatementIndex?.get(statementIndex) !== statementId ||
      map.statementIndexByStatementId?.get(statementId) !== statementIndex ||
      (runtime && root?.statementIdByStatementIndex.get(statementIndex) !== statementId)) return null;
  const bindingProof = (name: string) => {
    const candidate = parseDslSourceReference(name);
    const resolution = candidate.kind === "valid" ? resolveSourceLexicalPath(namespace, useIndex, candidate.reference.path) : null;
    return resolution?.kind === "resolved" && resolution.declaration === declaration;
  };
  return { reference: parsed.reference, range, declaration, bindingProof };
};

const rootSingleNumericCarryProof = (
  compiled: CompiledDslDocument, use: DslStatement, useIndex: number, statementId: string
) => {
  if (use.kind !== "element" || use.type !== "forGroup" || !use.opensBlock ||
      use.forCarries?.length !== 1 || !compiled.document || compiled.moduleRuntimeContext ||
      !compiled.bindingAnalysis || !compiled.bindingVersions) return null;
  const namespace = compiled.sourceLexicalNamespace;
  const map = compiled.statementMap;
  const scopes = namespace?.scopeIndex;
  const scopeId = scopes?.scopeOfStatement.get(useIndex);
  const loopScopeId = `for:${statementId}`;
  const loop = scopes?.scopes.get(loopScopeId);
  const carry = use.forCarries[0]!;
  const plan = compiled.bindingVersions.immutableForGroups?.get(statementId);
  const slot = plan?.carries.length === 1 ? plan.carries[0] : undefined;
  const entry = plan?.executionOwner;
  const key = map?.elementIdByStatementIndex.get(useIndex);
  const compiledLoop = compiled.sourceElementsByStatementIndex.get(useIndex);
  if (!map || !namespace || !scopes || !scopeId || scopes.scopes.get(scopeId)?.kind !== "namespace" ||
      loop?.kind !== "forGroup" || loop.parentId !== scopeId || loop.openingStatementIndex !== useIndex ||
      carry.valueType?.kind !== "number" || plan?.ownerStatementId !== statementId || !slot ||
      slot.declaredType.kind !== "number" || plan.geometryCarries?.length || plan.collectionCarries?.length ||
      plan.geometryCollectionCarries?.length || entry?.scopeId !== loopScopeId ||
      entry.iterationBindingId !== `binding:iteration:${statementId}` || entry.entrySourceOrder === undefined ||
      entry.exitSourceOrder <= entry.entrySourceOrder || !key || map.byElementId.get(key)?.statementIndex !== useIndex ||
      compiledLoop?.type !== "forGroup" || compiledLoop.id !== key ||
      (use.forSource !== undefined && (compiledLoop.iterationSource !== use.forSource || !compiledLoop.iterationSourceValueId ||
        compiledLoop.iterationElementValueType?.kind !== "number" || compiledLoop.iterationSourceOrder === undefined))) return null;
  const declarations = namespace.declarationsByScopeAndName.get(scopeId)?.get(carry.name);
  const declaration = declarations?.length === 1 ? declarations[0] : undefined;
  const catalog = compiled.bindingAnalysis.catalog;
  const binding = catalog.bindingsById.get(slot.bindingId);
  const next = slot.nextBindingId ? catalog.bindingsById.get(slot.nextBindingId) : undefined;
  if (declaration?.kind !== "carry" || declaration.statementIndex !== useIndex ||
      bindingIdForStableStatementId(declaration.statementId) !== slot.bindingId ||
      binding?.statementIndex !== useIndex || binding.name !== carry.name ||
      binding.effectiveScopeId !== loopScopeId || binding.declaredType?.kind !== "number" ||
      !binding.nameSpan || !sameSpan(binding.nameSpan, carry.nameSpan) || !next ||
      next.statementIndex <= useIndex || slot.nextSourceOrder <= entry.entrySourceOrder ||
      slot.nextSourceOrder >= entry.exitSourceOrder) return null;
  return { scopeId, loopScopeId, carry, next, slot, entrySourceOrder: entry.entrySourceOrder };
};

/** Check only a direct outer const, preserving the compiler's separate
 * immutable carry initializer/next plans and exact use scope. */
const rootCarryOperandSpellingAt = (
  source: SourceSnapshot, compiled: CompiledDslDocument, use: DslStatement, useIndex: number,
  statementId: string, caret: number
) => {
  let receiverScope: string;
  let siteScope: string;
  let span: DslSpan;
  let sourceOrder: number;
  let raw: string;
  let node: TypedScalarExpression;
  if (use.kind === "next") {
    const headerIndex = use.enclosing?.statementIndex;
    const map = compiled.statementMap;
    const header = headerIndex === undefined ? undefined : compiled.statements[headerIndex];
    const headerId = headerIndex === undefined ? undefined : map?.statementIdByStatementIndex?.get(headerIndex);
    if (!header || headerIndex === undefined || !headerId ||
        map?.statementIndexByStatementId?.get(headerId) !== headerIndex) return null;
    const proof = rootSingleNumericCarryProof(compiled, header, headerIndex, headerId);
    if (!proof || proof.next.statementIndex !== useIndex || proof.carry.name !== use.name ||
        compiled.sourceLexicalNamespace?.scopeIndex.scopeOfStatement.get(useIndex) !== proof.loopScopeId) return null;
    receiverScope = proof.scopeId;
    siteScope = proof.loopScopeId;
    span = use.expressionSpan;
    sourceOrder = proof.slot.nextSourceOrder;
    raw = use.expression;
    node = proof.slot.nextExpression;
  } else {
    const proof = rootSingleNumericCarryProof(compiled, use, useIndex, statementId);
    if (!proof) return null;
    receiverScope = proof.scopeId;
    siteScope = proof.scopeId;
    span = proof.carry.initializerSpan;
    sourceOrder = proof.entrySourceOrder;
    raw = proof.carry.initializer;
    node = proof.slot.initializer;
  }
  if (node.kind !== "reference" || node.type?.kind !== "number" || node.name !== raw ||
      !sameSpan(node.span, span) || !sameSpan(node.nameSpan, span)) return null;
  const selected = scalarSite(source, compiled, useIndex, caret, node);
  if (!selected) return null;
  const result = resolvedScalarOccurrenceSpellingAt(source, compiled, use, useIndex, caret, {
    selected, nameSpan: span, sourceOrder,
    resolutionSite: { scopeId: siteScope, statementIndex: useIndex }, ownerSite: { kind: "ownerless" }
  });
  return result?.declaration.scopeId === receiverScope ? result : null;
};

/** The layer compiler already selected this exact Boolean supplier. The
 * setting is not a Layer-name lookup and does not transfer Layer membership. */
const localLayerVisibilitySpellingAt = (
  source: SourceSnapshot, compiled: CompiledDslDocument, use: DslStatement, useIndex: number, caret: number
) => {
  if (use.kind !== "layerDeclaration" || use.configuration || compiled.moduleRuntimeContext) return null;
  const namespace = compiled.sourceLexicalNamespace;
  const map = compiled.statementMap;
  const bindings = compiled.bindingAnalysis?.catalog;
  const graph = compiled.bindingVersions;
  const value = compiled.document?.sourceLayerVisibilityValues?.get(useIndex);
  const scopeId = namespace?.scopeIndex.scopeOfStatement.get(useIndex);
  const scope = scopeId && namespace?.scopeIndex.scopes.get(scopeId);
  const attr = use.attrs.length === 1 && use.attrs[0]?.key === "visible" ? use.attrs[0] : undefined;
  if (!namespace || !map || !bindings || !graph || value?.kind !== "binding" || !scope ||
      (scope.kind !== "root" && scope.kind !== "namespace") || !attr) return null;
  const parsed = parseDslSourceReference(attr.value);
  if (parsed.kind !== "valid" || parsed.reference.pathText !== attr.value ||
      parsed.reference.property !== null || parsed.reference.occurrenceIndex !== null) return null;
  const physical = exactPhysicalSpan(compiled.spans, use, { start: attr.valueStart, end: attr.valueEnd });
  const range = physical?.segments[0];
  if (!range || physical?.sourceRevision !== source.sourceRevision || physical.segments.length !== 1 ||
      source.normalizedSource.slice(range.from, range.to) !== attr.value ||
      classifyDslCaretHit(range, caret, source.normalizedSource.length) === "none") return null;
  const base = resolveSourceLexicalPath(namespace, useIndex, parsed.reference.path);
  const binding = bindings.bindingsById.get(value.bindingId);
  if (base.kind !== "resolved" || base.declaration.kind !== "typedDeclaration" ||
      base.declaration.statement.kind !== "typedDeclaration" || base.declaration.statement.bindingKind !== "const" ||
      base.declaration.statement.valueType?.kind !== "boolean" ||
      base.declaration.statementIndex >= useIndex || binding?.kind !== "typed" || binding.mutability !== "const" ||
      binding.declaredType?.kind !== "boolean" || binding.resolutionMode !== "sourceLookup" ||
      binding.statementIndex !== base.declaration.statementIndex ||
      value.bindingId !== bindingIdForStableStatementId(base.declaration.statementId) ||
      map.statementIdByStatementIndex?.get(binding.statementIndex) !== base.declaration.statementId ||
      map.statementIndexByStatementId?.get(base.declaration.statementId) !== binding.statementIndex) return null;
  const ids = graph.versionIdsByBindingId.get(value.bindingId);
  const version = ids?.length === 1 ? graph.versionsById.get(ids[0]!) : undefined;
  if (version?.kind !== "declare" || version.bindingId !== value.bindingId || version.declaredType.kind !== "boolean" ||
      version.initialState.kind !== "uncomputed" || !version.initializer) return null;
  const declaration = base.declaration;
  const bindingProof = (candidate: string) => {
    if (candidate.startsWith("::") && source.normalizedSource[range.from - 1] === ":") return false;
    const proof = resolveCurrentBindingReference(bindings, candidate, { scopeId: scope.id, statementIndex: useIndex },
      { kind: "ownerless" });
    return proof?.kind === "resolved" && proof.binding === binding;
  };
  return { reference: parsed.reference, range, declaration, bindingProof };
};

const rootOutputNumericSpellingSiteAt = (
  source: SourceSnapshot, compiled: CompiledDslDocument, use: DslStatement, useIndex: number,
  statementId: string, caret: number
) => {
  if ((use.kind !== "layout" && use.kind !== "place" && use.kind !== "print" && use.kind !== "svg") ||
      compiled.moduleRuntimeContext || !compiled.document) return null;
  const scope = compiled.sourceLexicalNamespace?.scopeIndex;
  const map = compiled.statementMap;
  const reverse = map?.statementIndexByStatementId;
  const scopeId = scope?.scopeOfStatement.get(useIndex);
  if (!scope || !scopeId || !map || !reverse) return null;
  if (use.kind === "place") {
    const selected = sourcePlacementFor(compiled, use, useIndex, statementId);
    const owner = scope.scopes.get(scopeId);
    if (!selected || owner?.kind !== "layout" || owner.openingStatementIndex !== selected.ownerIndex ||
        owner.parentId !== scope.rootScopeId) return null;
    const proof = { declarationScope: scope.rootScopeId };
    for (const key of placeNumericAttrKeys) {
      const result = directNumericHeaderSlotSpellingAt(source, compiled, use, useIndex, key, scopeId, useIndex, caret, proof);
      if (result) return result;
    }
    for (const axis of ["x", "y"] as const) {
      const result = directNumericHeaderSlotSpellingAt(source, compiled, use, useIndex, placeAtAttrKey, scopeId,
        useIndex, caret, { ...proof, axis });
      if (result) return result;
    }
    return null;
  }
  if (scopeId !== scope.rootScopeId || map.byKey.get(`${use.kind}:${statementId}`)?.statementIndex !== useIndex) return null;
  const doc = compiled.document;
  const outputs = use.kind === "layout" ? doc.layouts : use.kind === "print" ? doc.printOutputs : doc.svgOutputs;
  if (!orderedProductFor<{ id: string }>(outputs, reverse, useIndex, statementId)) return null;
  const key = use.kind === "layout" ? layoutScaleAttrKey : use.kind === "print" ? printOverlapAttrKey : svgMarginAttrKey;
  return directNumericHeaderSlotSpellingAt(source, compiled, use, useIndex, key, scopeId, useIndex, caret);
};

/** C: in an exact root branch, Example, or simple range-loop body, a direct
 * numeric initializer can spell an immutable outer root binding. */
export const localControlledConstSpellingSiteAt = (
  source: SourceSnapshot, compiled: CompiledDslDocument, use: DslStatement, useIndex: number, caret: number
) => {
  const type = use.kind === "typedDeclaration" ? use.valueType?.kind : undefined;
  if (use.kind !== "typedDeclaration" || use.bindingKind !== "const" ||
      (type !== "number" && type !== "boolean" && type !== "string") ||
      !use.enclosing || !use.payloadSpans.initializer || !compiled.document || compiled.moduleRuntimeContext ||
      use.sourceRevision !== source.sourceRevision) return null;
  const namespace = compiled.sourceLexicalNamespace;
  const map = compiled.statementMap;
  const semantic = compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis;
  const catalog = compiled.bindingAnalysis?.catalog;
  const graph = compiled.bindingVersions;
  if (!namespace || !map || !semantic || !catalog || !graph || map.sourceRevision !== source.sourceRevision) return null;
  const index = namespace.scopeIndex;
  const scopeId = index.scopeOfStatement.get(useIndex);
  const scope = scopeId ? index.scopes.get(scopeId) : undefined;
  const openingIndex = use.enclosing.statementIndex;
  if (!scope || scope.parentId !== index.rootScopeId ||
      scope.openingStatementIndex !== openingIndex || useIndex < scope.entryStatementIndex ||
      useIndex >= scope.exitStatementIndex) return null;
  const opening = compiled.statements[openingIndex];
  const openingId = map.statementIdByStatementIndex?.get(openingIndex);
  if (!openingId || map.statementIndexByStatementId?.get(openingId) !== openingIndex) return null;
  const iteration = scope.kind === "forGroup" ? index.forGroupIterationSlots.get(scope.id) : undefined;
  const openingElement = compiled.sourceElementsByStatementIndex.get(openingIndex);
  const collectionLoop = opening?.kind === "element" && opening.forSource !== undefined &&
    openingElement?.type === "forGroup" && openingElement.id === map.elementIdByStatementIndex.get(openingIndex) &&
    openingElement.iterationSource === opening.forSource && openingElement.iterationElementValueType?.kind === "number" &&
    !!openingElement.iterationSourceValueId && openingElement.iterationSourceOrder !== undefined;
  const exactScope = scope.kind === "example" && opening?.kind === "example" && scope.id === `example:${openingId}`
    || scope.kind === use.enclosing.branch && opening?.kind === "element" && opening.type === "conditionalGroup" &&
      scope.id === `if:${openingId}:${use.enclosing.branch}`
    || scope.kind === "forGroup" && opening?.kind === "element" && opening.type === "forGroup" &&
      opening.opensBlock && !opening.forCarries?.length &&
      (opening.forSource === undefined || /^range\s*\(/u.test(opening.forSource.trim()) || collectionLoop) &&
      scope.id === `for:${openingId}` && iteration?.scopeId === scope.id && iteration.statementIndex === openingIndex;
  if (!exactScope || (type !== "number" && scope.kind !== "then" && scope.kind !== "else" && scope.kind !== "example")) return null;
  const id = map.statementIdByStatementIndex?.get(useIndex);
  if (!id || map.statementIndexByStatementId?.get(id) !== useIndex) return null;
  const ownerId = bindingIdForStableStatementId(id);
  const owner = catalog.bindingsById.get(ownerId);
  const version = graph.versionsById.get(id);
  const authored = semantic.rootScalarExpressionsByStatementId.get(id);
  const initializer = use.payloadSpans.initializer;
  if (owner?.kind !== "typed" || owner.mutability !== "const" || owner.resolutionMode !== "sourceLookup" ||
      owner.statementIndex !== useIndex || owner.effectiveScopeId !== scope.id ||
      version?.kind !== "declare" || version.scopeId !== scope.id || version.bindingId !== ownerId ||
      version.initialState.kind !== "uncomputed" || graph.versionIdsByBindingId.get(ownerId)?.length !== 1 ||
      version.initializer?.kind !== "reference" || version.initializer.type?.kind !== type ||
      !sameSpan(version.initializer.span, initializer) || !sameSpan(version.initializer.nameSpan, initializer) ||
      authored?.expression.type?.kind !== type || !sameSpan(authored.span, initializer)) return null;
  const selected = scalarSite(source, compiled, useIndex, caret, version.initializer);
  if (!selected) return null;
  const result = resolvedScalarOccurrenceSpellingAt(source, compiled, use, useIndex, caret, {
    selected, nameSpan: initializer, sourceExpression: authored.expression,
    resolutionSite: { scopeId: scope.id, statementIndex: useIndex },
    ownerSite: { kind: "initializer", bindingId: ownerId }, sourceOrder: version.sourceOrder
  });
  if (result?.declaration.scopeId !== index.rootScopeId || !result) return null;
  return iteration?.name ? {
    ...result, bindingProof: (name: string) => name !== iteration.name && result.bindingProof(name)
  } : result;
};

/** An authored #input# receiver is distinct from the synthetic scalar
 * reference produced by lowering. Reuse the exact compiled input binding
 * and selected source argument, never spell the internal synthetic name. */
const rootNumericConstructionInputSpellingSiteAt = (
  source: SourceSnapshot, compiled: CompiledDslDocument, use: DslStatement, useIndex: number,
  statementId: string, caret: number
) => {
  if (use.kind !== "typedDeclaration" || use.bindingKind !== "const" || use.valueType?.kind !== "number" ||
      !use.payloadSpans.initializer || compiled.moduleRuntimeContext || !compiled.stagedRootScalarReferenceRoles) return null;
  const namespace = compiled.sourceLexicalNamespace;
  const map = compiled.statementMap;
  const version = compiled.bindingVersions?.versionsById.get(statementId);
  const node = version?.kind === "declare" ? version.initializer : null;
  if (!namespace || !map || !version || version.bindingId !== bindingIdForStableStatementId(statementId) ||
      node?.kind !== "reference" || node.type?.kind !== "number" || !node.bindingId ||
      !isRootNumericConstructionInputBinding(node.bindingId) ||
      !sameSpan(node.nameSpan, use.payloadSpans.initializer) || !sameSpan(node.span, node.nameSpan)) return null;
  const physical = exactPhysicalSpan(compiled.spans, use, node.nameSpan);
  const whole = physical?.segments[0];
  if (!whole || physical?.sourceRevision !== source.sourceRevision || physical.segments.length !== 1) return null;
  const text = source.normalizedSource;
  const receiver = readDslReferencePathSegments(text, whole.from, whole.to);
  if (receiver.kind !== "valid") return null;
  const argument = /^#input#([A-Za-z_][A-Za-z0-9_]*)$/u.exec(text.slice(receiver.end, whole.to))?.[1];
  const range = { from: whole.from, to: receiver.end };
  if (!argument || classifyDslCaretHit(range, caret, text.length) === "none") return null;
  const start = whole.to - argument.length;
  const producer = compiled.numericConstructionInputReferences?.get(start);
  if (!producer || producer.argument !== argument || producer.referenceRange.from !== start ||
      producer.referenceRange.to !== whole.to) return null;
  const read = parseDslSourceReference(text.slice(range.from, range.to));
  if (read.kind !== "valid" || read.reference.pathText !== text.slice(range.from, range.to) ||
      read.reference.property !== null || read.reference.occurrenceIndex !== null) return null;
  const lookup = resolveSourceLexicalPathSegments(namespace, useIndex, read.reference.path);
  const declaration = lookup.segments.at(-1);
  if(lookup.lookup.kind!=="resolved"||!declaration||!authoredConstructionInputInterface(declaration.statement)||
      declaration.statement.kind==="element"&&declaration.statement.extractPart||
      map.statementIndexByStatementId?.get(declaration.statementId)!==declaration.statementIndex)return null;
  const metadata = constructionInputMetadata(declaration.statement, argument,
    compiled.sourceElementsByStatementIndex.get(declaration.statementIndex));
  if (metadata.kind !== "number" || !metadata.authored || metadata.authored.source !== producer.authoredSource ||
      node.bindingId !== numericConstructionInputBindingIdFor(declaration.statementId, metadata.parameterKey)) return null;
  const authored=authoredConstructionInputArgument(declaration.statement,argument);
  if(!authored)return null;
  const declarationSpan=exactPhysicalSpan(compiled.spans,declaration.statement,authored.keySpan);
  if (declarationSpan?.sourceRevision !== source.sourceRevision || declarationSpan.segments.length !== 1 ||
      declarationSpan.segments[0]?.from !== producer.declarationRange.from ||
      declarationSpan.segments[0].to !== producer.declarationRange.to) return null;
  const bindingProof = (candidate: string) => {
    const path = parseDslSourceReference(candidate);
    const next = path.kind === "valid" ? resolveSourceLexicalPathSegments(namespace, useIndex, path.reference.path) : null;
    return next?.lookup.kind === "resolved" && sameSourceLexicalDeclaration(next.lookup.declaration,declaration);
  };
  return { reference: read.reference, range, declaration, bindingProof };
};

/** A direct public numeric collection read: length or a literal index.
 * The edited receiver must retain the compiler-selected instance and slot;
 * the public name and the selected operation are never part of the edit. */
const rootPublicCollectionSpellingAt = (
  source: SourceSnapshot, compiled: CompiledDslDocument, use: DslStatement, useIndex: number,
  statementId: string, caret: number
) => {
  const namespace = compiled.sourceLexicalNamespace;
  const analysis = compiled.moduleSemanticAnalysis;
  const map = compiled.statementMap;
  const runtime = compiled.moduleRuntimeContext;
  if (use.kind !== "typedDeclaration" || use.bindingKind !== "const" || use.valueType?.kind !== "number" ||
      !use.payloadSpans.initializer || !compiled.document ||
      !namespace || !analysis || !map ||
      namespace.scopeIndex.scopeOfStatement.get(useIndex) !== namespace.scopeIndex.rootScopeId) return null;
  const authority=runtime?sourceOperationGraphRootForSnapshot(compiled,source):null;
  if(authority&&(authority.status!=="ready"||authority.rootDocument.statementIdByStatementIndex.get(useIndex)!==statementId))return null;
  const root=authority?.rootDocument;
  const version = compiled.bindingVersions?.versionsById.get(statementId);
  const node = version?.kind === "declare" ? version.initializer : undefined;
  const site = analysis.rootScalarExpressionsByStatementId.get(statementId);
  const ast = site?.expression.ast;
  if (!node || node.type?.kind !== "number" || (node.kind !== "geometryProperty" && node.kind !== "collectionIndex") ||
      !site || !ast || ast.kind !== "referenceAccess" || ast.receiver.kind !== "reference" ||
      ast.postfix.length !== 2 || !sameSpan(site.span, use.payloadSpans.initializer) ||
      !sameSpan(ast.span, site.span) || !sameSpan(node.span, site.span) ||
      ast.receiver.nameSpan.start !== ast.span.start) return null;
  const [member, access] = ast.postfix;
  if (member?.kind !== "member" || member.optional || !access ||
      ast.receiver.nameSpan.end !== member.markerRange.start) return null;
  const reference = site.expression.references.length === 1 ? site.expression.references[0] : undefined;
  const property = site.expression.geometryProperties.length === 1 ? site.expression.geometryProperties[0] : undefined;
  let target;
  if (node.kind === "collectionIndex") {
    if (access.kind !== "index" || access.index.kind !== "numberLiteral" || !Number.isSafeInteger(access.index.value) ||
        access.index.value < 0 || access.range.start !== member.nameRange.end || access.range.end !== ast.span.end ||
        node.index.kind !== "numberLiteral" || node.index.value !== access.index.value ||
        !sameSpan(node.index.span, access.index.span) || node.nameSpan.end !== member.nameRange.end ||
        reference?.resolution !== "resolved" || !reference.authoredCollectionIndexSpan ||
        !sameSpan(reference.authoredCollectionIndexSpan, ast.span) ||
        reference.target?.kind !== "deferredModuleCollectionExport") return null;
    target = reference.target;
  } else {
    if (access.kind !== "member" || access.optional || access.name !== "length" ||
        access.markerRange.start !== member.nameRange.end || access.nameRange.end !== ast.span.end ||
        node.property !== "length" || node.elementId !== null || !sameSpan(node.propertySpan, access.nameRange) ||
        property?.resolution !== "deferred" || !property.authoredOrdinaryMember ||
        property.target?.kind !== "deferredModuleCollectionExportLength" ||
        !sameSpan(property.span, ast.span)) return null;
    target = property.target;
  }
  const nameSpan = node.kind === "collectionIndex" ? node.nameSpan : node.elementNameSpan;
  if (nameSpan.start !== ast.span.start || nameSpan.end !== member.nameRange.end ||
      target.exportName !== member.name || !sameSpan(target.memberSpan, member.nameRange) ||
      target.valueType.elementType.kind !== "number") return null;
  const found = parseDslSourceReference(ast.receiver.name);
  if (found.kind !== "valid" || found.reference.pathText !== ast.receiver.name ||
      found.reference.property !== null || found.reference.occurrenceIndex !== null) return null;
  const resolve = (path: DslReferencePath) => resolveSourcePublicModuleMemberReceiver(namespace, useIndex, path, analysis, runtime);
  const receiver = resolve(found.reference.path);
  if (!receiver || receiver.instance.statementId !== target.instanceStatementId ||
      receiver.instance.statementIndex !== target.instanceStatementIndex) return null;
  const selected = proveModuleInstance(compiled, receiver.instance);
  if (!selected || selected.definition !== receiver.definition ||
      node.collectionValueId !== moduleCollectionValueIdFor(selected.path, target.exportedStatementId)) return null;
  const exported = receiver.definition.exports.find(item => item.name === member.name &&
    item.exportedStatementId === target.exportedStatementId && item.exportedStatementIndex === target.exportedStatementIndex);
  const slot = exported?.sourceSlot;
  const owner = receiver.owner;
  if (runtime) {
    const definition = receiver.instance.callee?.definitionIdentity;
    if (!definition || !owner || owner.documentId === runtime.rootDocumentId || owner.documentId !== definition.documentId ||
        owner.source.kind !== "dependency-saved" || owner.sourceIdentity.kind !== "dependency-saved" ||
        owner.source.savedSourceFingerprint !== owner.sourceIdentity.savedSourceFingerprint ||
        target.instanceIdentity?.documentId !== runtime.rootDocumentId ||
        target.instanceIdentity.localIdentity !== target.instanceStatementId ||
        root?.statementIdByStatementIndex.get(target.instanceStatementIndex) !== target.instanceStatementId ||
        target.exportedIdentity?.documentId !== definition.documentId ||
        target.exportedIdentity.localIdentity !== target.exportedStatementId ||
        exported?.exportedIdentity?.documentId !== definition.documentId ||
        exported.exportedIdentity.localIdentity !== target.exportedStatementId) return null;
  }
  const definingIds = owner?.statementIdByStatementIndex ?? map.statementIdByStatementIndex;
  const block = slot ? (owner?.statements ?? compiled.statements)[slot.blockStatementIndex] : undefined;
  if (exported?.kind !== "collection" || exported.valueType.elementType.kind !== "number" || !slot ||
      receiver.definition.sourceExportEntries?.[slot.entryIndex] !== slot ||
      slot.targetStatementId !== target.exportedStatementId || slot.targetStatementIndex !== target.exportedStatementIndex ||
      definingIds?.get(slot.targetStatementIndex) !== slot.targetStatementId ||
      definingIds?.get(slot.blockStatementIndex) !== slot.blockStatementId ||
      block?.kind !== "moduleExportBlock" || block.enclosing?.statementIndex !== receiver.definition.statementIndex ||
      block.entries[slot.entryIndex]?.name !== member.name) return null;
  const declaration = receiver.receiver.segments.at(-1);
  if (declaration?.kind !== "moduleInstance" || declaration.statementId !== target.instanceStatementId) return null;
  const physical = exactPhysicalSpan(compiled.spans, use, ast.receiver.nameSpan);
  const range = physical?.segments[0];
  if (!range || physical?.sourceRevision !== source.sourceRevision || physical.segments.length !== 1 ||
      source.normalizedSource.slice(range.from, range.to) !== ast.receiver.name ||
      classifyDslCaretHit(range, caret, source.normalizedSource.length) === "none") return null;
  const bindingProof = (candidate: string) => {
    const parsed = parseDslSourceReference(candidate);
    const next = parsed.kind === "valid" ? resolve(parsed.reference.path) : null;
    return next?.instance === receiver.instance && next.definition === receiver.definition && next.owner === owner;
  };
  return { reference: found.reference, range, declaration, bindingProof };
};

/** A direct numeric public member of a local or saved Module. Borrow the canonical
 * inspection identity check without requesting documentation or rebuilding
 * the graph. Change only the caller-side receiver token. */
const rootPublicNumberSpellingAt = (
  source: SourceSnapshot, compiled: CompiledDslDocument, use: DslStatement, useIndex: number,
  statementId: string, caret: number
) => {
  if (use.kind !== "typedDeclaration" || use.bindingKind !== "const" ||
      !use.payloadSpans.initializer || !compiled.document ||
      (use.valueType?.kind !== "number" && !(use.valueType?.kind === "optional" && use.valueType.valueType.kind === "string"))) return null;
  const runtime = compiled.moduleRuntimeContext;
  const semantic = compiled.moduleSemanticAnalysis;
  const namespace = compiled.sourceLexicalNamespace;
  const scope = namespace?.scopeIndex;
  if(!semantic||!namespace||!scope||scope.scopeOfStatement.get(useIndex)!==scope.rootScopeId)return null;
  const authority=runtime?sourceOperationGraphRootForSnapshot(compiled,source):null;
  if(authority&&(authority.status!=="ready"||authority.rootDocument.statementIdByStatementIndex.get(useIndex)!==statementId))return null;
  const root=authority?.rootDocument;
  const initializer = use.payloadSpans.initializer;
  const version = compiled.bindingVersions?.versionsById.get(statementId);
  const lowered = version?.kind === "declare" ? version.initializer : undefined;
  const authored = semantic.rootScalarExpressionsByStatementId.get(statementId);
  const outer = authored?.expression.ast;
  const site = authored?.expression.references.length === 1 ? authored.expression.references[0] : undefined;
  if (!lowered || !authored || !sameSpan(authored.span, initializer) || !sameSpan(lowered.span, initializer) ||
      !outer || !sameSpan(outer.span, initializer) || !site?.authoredMember) return null;

  let ast: ScalarExpressionAst = outer;
  let node: TypedScalarExpression = lowered;
  let supplierName: string | undefined;
  if (use.valueType.kind === "optional") {
    const arg = outer.kind === "call" && outer.name === "sourceName" && outer.args.length === 1 ? outer.args[0] : undefined;
    const scrutinee = lowered.kind === "valueMatch" ? lowered.scrutinee : undefined;
    const [none, some] = lowered.kind === "valueMatch" && lowered.arms.length === 2 ? lowered.arms : [];
    if (arg?.kind !== "positional" || scrutinee?.kind !== "valueIf" ||
        scrutinee.condition.kind !== "booleanLiteral" || scrutinee.condition.value !== true ||
        scrutinee.elseBranch.kind !== "noneLiteral" || none?.label !== "none" || none.expression.kind !== "noneLiteral" ||
        some?.label !== "some" || some.expression.kind !== "stringLiteral" ||
        !sameSpan(arg.span, arg.expression.span)) return null;
    ast = arg.expression;
    node = scrutinee.thenBranch;
    supplierName = some.expression.value;
  }
  if (node.kind !== "reference" || node.type?.kind !== "number" || !sameSpan(node.span, ast.span) ||
      !sameSpan(node.nameSpan, ast.span) || ast.kind !== "referenceAccess" || ast.receiver.kind !== "reference" ||
      ast.postfix.length !== 1) return null;
  const member = ast.postfix[0];
  if (member?.kind !== "member" || member.optional ||
      ast.receiver.nameSpan.start !== ast.span.start || ast.receiver.nameSpan.end !== member.markerRange.start ||
      member.nameRange.end !== ast.span.end) return null;
  const proven = proveModuleScalarExportIdentity(compiled, node, site);
  const foreign = proven?.instance.callee?.definitionIdentity;
  const target = proven?.target;
  if (!proven || !target || target.exportName !== member.name || !sameSpan(target.memberSpan, member.nameRange)) return null;
  const ownerProof=runtime&&foreign?sourceOperationGraphDocument(runtime,foreign.documentId):null;
  if (runtime) {
    if (!foreign || foreign.documentId === runtime.rootDocumentId ||
        target.exportedIdentity?.documentId !== foreign.documentId ||
        root?.statementIdByStatementIndex.get(target.instanceStatementIndex) !== target.instanceStatementId) return null;
    if(ownerProof?.status!=="ready"||ownerProof.document.source.kind!=="dependency-saved")return null;
  } else {
    const slot = proven.exported.sourceSlot;
    const block = slot && compiled.statements[slot.blockStatementIndex];
    const ids = compiled.statementMap?.statementIdByStatementIndex;
    if (!slot || block?.kind !== "moduleExportBlock" ||
        proven.selected.definition.sourceExportEntries?.[slot.entryIndex] !== slot ||
        ids?.get(slot.blockStatementIndex) !== slot.blockStatementId ||
        block.enclosing?.statementIndex !== proven.selected.definition.statementIndex ||
        block.entries[slot.entryIndex]?.name !== target.exportName || !scalarPublicSlotBackingMatches(proven.selected.definition,proven.exported,slot) ||
        ids?.get(slot.targetStatementIndex) !== slot.targetStatementId) return null;
  }
  if (supplierName !== undefined) {
    const definitionDocument=ownerProof?.status==="ready"?ownerProof.document:undefined;
    const supplier = (definitionDocument?.statements ?? compiled.statements)[target.exportedStatementIndex];
    // This exact direct operand is lowered to the *public* name, not the
    // backing declaration's name. No alias-chain/string-equality inference.
    if (supplier?.kind !== "typedDeclaration" || supplierName !== target.exportName ||
        !proven.exported.sourceSlot) return null;
  }
  const receiver = ast.receiver;
  const parsed = parseDslSourceReference(receiver.name);
  if (parsed.kind !== "valid" || parsed.reference.pathText !== receiver.name || parsed.reference.path.segments.at(-1) !== target.instanceName || parsed.reference.property !== null ||
      parsed.reference.occurrenceIndex !== null) return null;
  const receiverSegments = readDslReferencePathSegments(receiver.name, 0, receiver.name.length);
  const terminal = receiverSegments.kind === "valid" ? receiverSegments.segments.at(-1) : undefined;
  if (!terminal || !sameSpan(target.instanceSpan, {
    start: receiver.nameSpan.start + terminal.start, end: receiver.nameSpan.start + terminal.end
  })) return null;
  const physical = exactPhysicalSpan(compiled.spans, use, receiver.nameSpan);
  const whole = exactPhysicalSpan(compiled.spans, use, ast.span);
  const range = physical?.segments[0];
  const token = whole?.segments[0];
  if (!range || !token || physical?.sourceRevision !== source.sourceRevision || whole?.sourceRevision !== source.sourceRevision ||
      physical.segments.length !== 1 || whole.segments.length !== 1 || range.from !== token.from ||
      source.normalizedSource.slice(range.from, range.to) !== receiver.name ||
      source.normalizedSource.slice(range.to, token.to) !== `.${member.name}` ||
      classifyDslCaretHit(range, caret, source.normalizedSource.length) === "none") return null;
  const proof = (path: DslReferencePath) => {
    const resolved = resolveSourcePublicModuleMemberReceiver(namespace, useIndex, path, semantic, runtime);
    return resolved?.instance === proven.instance && resolved.definition === proven.selected.definition &&
      (!runtime || resolved.documentId === foreign?.documentId) ? resolved.receiver.segments.at(-1) : undefined;
  };
  const declaration = proof(parsed.reference.path);
  if (!declaration || declaration.statementId !== target.instanceStatementId) return null;
  return { reference: parsed.reference, range, declaration, bindingProof: (candidate: string) => {
    const alternate = parseDslSourceReference(candidate);
    return alternate.kind === "valid" && proof(alternate.reference.path) === declaration;
  } };
};

/** A direct field kept on a constructor-backed public Record borrows the
 * authored export slot and its already-lowered scalar binding. Never plan
 * Record lowering or inspect other instances in this explicit query. */
const rootPublicRecordFieldSpellingAt = (
  source: SourceSnapshot, compiled: CompiledDslDocument, use: DslStatement, useIndex: number,
  statementId: string, caret: number
) => {
  if (use.kind !== "typedDeclaration" || use.bindingKind !== "const" || !use.payloadSpans.initializer || !compiled.document) return null;
  const semantic = compiled.moduleSemanticAnalysis;
  const namespace = compiled.sourceLexicalNamespace;
  const map = compiled.statementMap;
  const runtime = compiled.moduleRuntimeContext;
  if(!semantic||!namespace||!map)return null;
  const authority=runtime?sourceOperationGraphRootForSnapshot(compiled,source):null;
  if(authority&&(authority.status!=="ready"||authority.rootDocument.statementIdByStatementIndex.get(useIndex)!==statementId))return null;
  const site = semantic.rootScalarExpressionsByStatementId.get(statementId);
  const ast = site?.expression.ast;
  const version = compiled.bindingVersions?.versionsById.get(statementId);
  const node = version?.kind === "declare" ? version.initializer : undefined;
  const reference = site?.expression.references.length === 1 ? site.expression.references[0] : undefined;
  const target = reference?.target;
  if (node?.kind !== "reference" || !node.type || !site || !sameSpan(site.span, use.payloadSpans.initializer) ||
      ast?.kind !== "referenceAccess" || ast.receiver.kind !== "reference" || ast.postfix.length !== 2 ||
      !sameSpan(ast.span, site.span) || !sameSpan(node.nameSpan, ast.span) ||
      reference?.resolution !== "resolved" || !sameSpan(reference.nameSpan, ast.span) ||
      target?.kind !== "recordField" || target.record.kind !== "deferredModuleRecordExport" ||
      target.type?.kind !== node.type.kind || target.property !== undefined || target.collectionIndex !== undefined ||
      (target.fieldPath && target.fieldPath.length !== 1)) return null;
  const record = target.record;
  const [member, field] = ast.postfix;
  if (member?.kind !== "member" || member.optional || member.name !== record.exportName ||
      !sameSpan(member.nameRange, record.memberSpan) || field?.kind !== "member" || field.optional || field.name !== target.fieldName) return null;
  const physical = exactPhysicalSpan(compiled.spans, use, ast.receiver.nameSpan);
  const whole = exactPhysicalSpan(compiled.spans, use, ast.span);
  const range = physical?.segments[0];
  const full = whole?.segments[0];
  if (!range || !full || physical?.sourceRevision !== source.sourceRevision || whole?.sourceRevision !== source.sourceRevision ||
      physical.segments.length !== 1 || whole.segments.length !== 1 || range.from !== full.from ||
      classifyDslCaretHit(range, caret, source.normalizedSource.length) === "none" ||
      source.normalizedSource.slice(range.from, range.to) !== ast.receiver.name ||
      source.normalizedSource.slice(range.to, full.to) !== `.${member.name}.${field.name}`) return null;
  const parsed = parseDslSourceReference(ast.receiver.name);
  if (parsed.kind !== "valid" || parsed.reference.pathText !== ast.receiver.name ||
      parsed.reference.path.segments.at(-1) !== record.instanceName ||
      parsed.reference.property !== null || parsed.reference.occurrenceIndex !== null) return null;
  const instance = semantic.instancesByStatementId.get(record.instanceStatementId);
  const selected = proveModuleInstance(compiled, instance);
  if (!instance || !selected || instance.statementIndex !== record.instanceStatementIndex ||
      (runtime && (record.instanceIdentity?.documentId !== runtime.rootDocumentId ||
        record.instanceIdentity?.localIdentity !== instance.statementId))) return null;
  const ownerId = instance.callee?.definitionIdentity?.documentId;
  const ownerProof=ownerId&&runtime?sourceOperationGraphDocument(runtime,ownerId):null;
  const owner=ownerProof?.status==="ready"?ownerProof.document:undefined;
  if(runtime&&(!owner||record.exportedIdentity?.documentId!==owner.documentId||
     record.exportedIdentity?.localIdentity!==record.exportedStatementId||
     (owner.documentId!==runtime.rootDocumentId&&owner.source.kind!=="dependency-saved")))return null;
  const ownerIds = owner?.statementIdByStatementIndex ?? map.statementIdByStatementIndex;
  const statements = owner?.statements ?? compiled.statements;
  const exported = selected.definition.exports.find(slot => slot.kind === "record" &&
    slot.name === record.exportName && slot.exportedStatementId === record.exportedStatementId);
  if (exported?.kind !== "record" || exported.exportedStatementIndex !== record.exportedStatementIndex ||
      exported.typeIdentity !== record.typeIdentity || exported.backingTarget.kind !== "recordValue" ||
      exported.backingTarget.statementId !== record.exportedStatementId) return null;
  const slot = exported.sourceSlot;
  const block = slot && statements[slot.blockStatementIndex];
  const backing = (owner?.sourceLexicalNamespace ?? namespace).recordSemanticAnalysis
    ?.valuesByStatementIndex.get(record.exportedStatementIndex);
  const memberIdentity = exported.definition.fields[target.field.fieldIndex]?.identity;
  if (!slot || block?.kind !== "moduleExportBlock" ||
      selected.definition.sourceExportEntries?.[slot.entryIndex] !== slot ||
      ownerIds?.get(slot.blockStatementIndex) !== slot.blockStatementId ||
      block.enclosing?.statementIndex !== selected.definition.statementIndex ||
      block.entries[slot.entryIndex]?.name !== record.exportName || slot.targetStatementId !== record.exportedStatementId ||
      slot.targetStatementIndex !== record.exportedStatementIndex ||
      ownerIds?.get(record.exportedStatementIndex) !== record.exportedStatementId ||
      backing?.statementId !== record.exportedStatementId || backing.typeIdentity !== record.typeIdentity || !backing.constructor ||
      memberIdentity?.recordStatementId !== target.field.recordStatementId ||
      memberIdentity.fieldIndex !== target.field.fieldIndex ||
      moduleRecordScalarBindingIdForPath(selected.path, backing.statementId, [target.field]) !== node.bindingId) return null;
  const resolve = (path: DslReferencePath) => {
    const found = resolveSourcePublicModuleMemberReceiver(namespace, useIndex, path, semantic, runtime);
    return found?.instance === instance && found.definition === selected.definition &&
      (!runtime || found.documentId === owner?.documentId) ? found.receiver.segments.at(-1) : undefined;
  };
  const declaration = resolve(parsed.reference.path);
  if (declaration?.statementId !== instance.statementId) return null;
  return { reference: parsed.reference, range, declaration, bindingProof: (spelling: string) => {
    const alternate = parseDslSourceReference(spelling);
    return alternate.kind === "valid" && resolve(alternate.reference.path) === declaration;
  } };
};

/** A direct public Module drawable may supply numeric effective Style values.
 * Prove the selected member against its existing runtime export and change
 * only the caller-side receiver, never the public member or Style suffix. */
const rootPublicNumericStyleSpellingAt = (
  source: SourceSnapshot, compiled: CompiledDslDocument, use: DslStatement, useIndex: number,
  statementId: string, caret: number
) => {
  if (use.kind !== "typedDeclaration" || use.bindingKind !== "const" || use.valueType?.kind !== "number" ||
      !use.payloadSpans.initializer) return null;
  const analysis = compiled.moduleSemanticAnalysis;
  const namespace = compiled.sourceLexicalNamespace;
  const map = compiled.statementMap;
  const scope = namespace?.scopeIndex;
  const runtime = compiled.moduleRuntimeContext;
  if (!analysis || !namespace || !map || !scope || scope.scopeOfStatement.get(useIndex) !== scope.rootScopeId) return null;
  const authority=runtime?sourceOperationGraphRootForSnapshot(compiled,source):null;
  if(authority&&(authority.status!=="ready"||authority.rootDocument.statementIdByStatementIndex.get(useIndex)!==statementId))return null;
  const root=authority?.rootDocument;
  const declarationVersion = compiled.bindingVersions?.versionsById.get(statementId);
  const node = declarationVersion?.kind === "declare" ? declarationVersion.initializer : undefined;
  const authored = analysis.rootScalarExpressionsByStatementId.get(statementId);
  const site = authored?.expression.geometryProperties.length === 1 ? authored.expression.geometryProperties[0] : undefined;
  const target = site?.target;
  const initializer = use.payloadSpans.initializer;
  const styleKey = node?.kind === "geometryProperty"
    ? node.property === "style.width" ? "width" : node.property === "style.fillOpacity" ? "fillOpacity" : null
    : null;
  if (node?.kind !== "geometryProperty" || node.type?.kind !== "number" || !styleKey ||
      !node.elementId || node.stagePath?.length || !authored || !sameSpan(authored.span, initializer) ||
      !sameSpan(node.span, initializer) || site?.resolution !== "deferred" || !site.authoredModuleMember ||
      site.geometryName !== node.elementName || site.property !== node.property || !sameSpan(site.span, node.span) ||
      !sameSpan(site.elementNameSpan, node.elementNameSpan) || !sameSpan(site.propertySpan, node.propertySpan) ||
      target?.kind !== "deferredModuleExportProperty" || target.property !== node.property ||
      !sameSpan(target.referenceSpan, node.span)) return null;
  const ast = authored.expression.ast;
  const member = ast.kind === "referenceAccess" && ast.postfix.length === 3 ? ast.postfix[0] : undefined;
  if (ast.kind !== "referenceAccess" || ast.receiver.kind !== "reference" || member?.kind !== "member" || member.optional ||
      member.name !== target.exportName || !sameSpan(member.nameRange, target.memberSpan) ||
      ast.receiver.nameSpan.start !== node.elementNameSpan.start || ast.receiver.nameSpan.end !== member.markerRange.start) return null;
  const sourceName = ast.receiver.name;
  const read = parseDslSourceReference(sourceName);
  if (read.kind !== "valid" || read.reference.pathText !== sourceName || read.reference.path.segments.at(-1) !== target.instanceName || read.reference.property !== null ||
      read.reference.occurrenceIndex !== null) return null;
  const receiverSegments = readDslReferencePathSegments(sourceName, 0, sourceName.length);
  const terminal = receiverSegments.kind === "valid" ? receiverSegments.segments.at(-1) : undefined;
  if (!terminal || !sameSpan(target.instanceSpan, {
    start: ast.receiver.nameSpan.start + terminal.start, end: ast.receiver.nameSpan.start + terminal.end
  })) return null;
  const whole = exactPhysicalSpan(compiled.spans, use, initializer);
  const physical = exactPhysicalSpan(compiled.spans, use, ast.receiver.nameSpan);
  const range = physical?.segments[0];
  const token = whole?.segments[0];
  if (!range || !token || physical?.sourceRevision !== source.sourceRevision || whole?.sourceRevision !== source.sourceRevision ||
      physical.segments.length !== 1 || whole.segments.length !== 1 || range.from !== token.from ||
      source.normalizedSource.slice(range.from, range.to) !== sourceName ||
      source.normalizedSource.slice(range.to, token.to) !== `.${member.name}#style#${styleKey}` ||
      classifyDslCaretHit(range, caret, source.normalizedSource.length) === "none") return null;
  const original = resolveSourceLexicalPath(namespace, useIndex, read.reference.path, { authoredRolePath: true });
  if (original.kind !== "resolved" || original.declaration.kind !== "moduleInstance" ||
      original.declaration.statementId !== target.instanceStatementId ||
      original.declaration.statementIndex !== target.instanceStatementIndex ||
      map.statementIdByStatementIndex?.get(target.instanceStatementIndex) !== target.instanceStatementId ||
      map.statementIndexByStatementId?.get(target.instanceStatementId) !== target.instanceStatementIndex) return null;
  const declaration = original.declaration;
  const origin = compiled.moduleMaterialization?.originByRuntimeElementId.get(node.elementId);
  if (origin?.kind !== "moduleBody" || origin.instancePath.length !== 1 ||
      origin.instancePath[0] !== declaration.statementId) return null;
  if (runtime) {
    const receiver = resolveSourcePublicModuleMemberReceiver(namespace, useIndex, read.reference.path, analysis, runtime);
    const instance = proveModuleInstance(compiled, receiver?.instance);
    const owner = receiver?.owner;
    const definitionId = receiver?.instance.callee?.definitionIdentity;
    if (!receiver || !instance || !definitionId || !owner || owner.documentId === runtime.rootDocumentId ||
        owner.source.kind !== "dependency-saved" || owner.sourceIdentity.kind !== "dependency-saved" ||
        owner.source.savedSourceFingerprint !== owner.sourceIdentity.savedSourceFingerprint ||
        target.instanceIdentity?.documentId !== runtime.rootDocumentId ||
        target.instanceIdentity.localIdentity !== declaration.statementId ||
        root?.statementIdByStatementIndex.get(target.instanceStatementIndex) !== declaration.statementId ||
        target.exportedIdentity?.documentId !== owner.documentId ||
        target.exportedIdentity.localIdentity !== origin.sourceStatementId ||
        origin.sourceIdentity?.documentId !== owner.documentId ||
        origin.sourceIdentity.localIdentity !== origin.sourceStatementId ||
        origin.moduleDefinitionIdentity?.documentId !== definitionId.documentId ||
        origin.moduleDefinitionIdentity.localIdentity !== definitionId.localIdentity ||
        owner.statementIdByStatementIndex.get(origin.sourceStatementIndex) !== origin.sourceStatementId) return null;
  }
  const resolve = compiled.moduleGeometryRuntime?.resolveRootAuthoredDrawableMember;
  if (resolve?.(useIndex, read.reference.path, member.name) !== node.elementId) return null;
  const bindingProof = (candidate: string) => {
    const parsed = parseDslSourceReference(candidate);
    return parsed.kind === "valid" && resolve(useIndex, parsed.reference.path, member.name) === node.elementId;
  };
  return { reference: read.reference, range, declaration, bindingProof };
};

/** The compiler folded a whole local nameOf initializer to a string but
 * retained its authored operand. Compound/binder contexts require their own
 * proof; this direct initializer has no intervening expression scope. */
const rootFoldedNameOfSpellingSiteAt = (
  source: SourceSnapshot, compiled: CompiledDslDocument, use: DslStatement, useIndex: number,
  statementId: string, caret: number
) => {
  if (use.kind !== "typedDeclaration" || use.bindingKind !== "const" || use.valueType?.kind !== "string" ||
      !use.payloadSpans.initializer || compiled.moduleRuntimeContext) return null;
  const namespace = compiled.sourceLexicalNamespace;
  const map = compiled.statementMap;
  const folded = compiled.bindingVersions?.versionsById.get(statementId);
  const sites = compiled.staticNameReferencesByStatementIndex?.get(useIndex);
  const proof = sites?.length === 1 ? sites[0] : undefined;
  if (!namespace || !map || !proof || folded?.kind !== "declare" ||
      folded.bindingId !== bindingIdForStableStatementId(statementId) || folded.initializer?.kind !== "stringLiteral" ||
      proof.nameSpan.start < use.payloadSpans.initializer.start ||
      proof.nameSpan.end > use.payloadSpans.initializer.end) return null;
  const physical = exactPhysicalSpan(compiled.spans, use, proof.nameSpan);
  const range = physical?.segments[0];
  if (!range || physical?.sourceRevision !== source.sourceRevision || physical.segments.length !== 1 ||
      source.normalizedSource.slice(range.from, range.to) !== proof.name ||
      classifyDslCaretHit(range, caret, source.normalizedSource.length) === "none") return null;
  const parsed = parseDslSourceReference(proof.name);
  if (parsed.kind !== "valid" || parsed.reference.pathText !== proof.name ||
      parsed.reference.property !== null || parsed.reference.occurrenceIndex !== null) return null;
  const resolve = (name: string) => resolveLocalReferenceNameDeclaration(namespace, useIndex, {
    kind: "reference", name, span: proof.nameSpan, nameSpan: proof.nameSpan
  });
  const declaration = resolve(proof.name);
  if (!declaration || declaration.statementId !== proof.statementId || folded.initializer.value !== declaration.name ||
      map.statementIdByStatementIndex?.get(declaration.statementIndex) !== proof.statementId ||
      map.statementIndexByStatementId?.get(proof.statementId) !== declaration.statementIndex) return null;
  if (declaration.kind === "geometry") {
    const elementId = map.elementIdByStatementIndex.get(declaration.statementIndex);
    if (declaration.statement.kind !== "element" || declaration.statement.extractPart || !elementId ||
        map.byElementId.get(elementId)?.statementIndex !== declaration.statementIndex ||
        compiled.sourceElementsByStatementIndex.get(declaration.statementIndex)?.id !== elementId) return null;
  } else if (declaration.kind !== "typedDeclaration" || declaration.statement.kind !== "typedDeclaration" ||
      declaration.statement.bindingKind !== "const") return null;
  const bindingProof = (name: string) => {
    const candidate = resolve(name);
    return sameSourceLexicalDeclaration(candidate,declaration);
  };
  return { reference: parsed.reference, range, declaration, bindingProof };
};

/** A source-owned carry is one immutable declaration even though each loop
 * frame has a different runtime value. Consume its resolved authored value
 * read, then ask the ordinary lexical resolver to prove alternate paths. */
export const sourceCarryReferenceSpellingSiteAt = (
  source: SourceSnapshot, compiled: CompiledDslDocument, useIndex: number, caret: number
) => {
  const namespace = compiled.sourceLexicalNamespace;
  if(!namespace?.carryDeclarations.length)return null;
  const use = compiled.statements[useIndex];
  const analysis = compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis;
  const ids = compiled.statementMap?.statementIdByStatementIndex;
  const statementId = ids?.get(useIndex);
  if (!use || !analysis || !statementId || use.sourceRevision !== source.sourceRevision ||
      compiled.statementMap?.statementIndexByStatementId?.get(statementId) !== useIndex) return null;
  const ownerIndex = moduleOwnerIndexOf(compiled.statements,useIndex);
  const ownerId = ownerIndex === null ? undefined : ids?.get(ownerIndex);
  const owner = ownerId ? analysis.definitionsByStatementId.get(ownerId) : undefined;
  if (ownerIndex !== null && (!owner || owner.statementIndex !== ownerIndex)) return null;
  const body = owner && moduleBodyEntryAt(owner.bodyStatements,useIndex,statementId,use.kind,analysis.documentId);
  const expressions: ModuleScalarExpressionSemantic[] = [];
  if (body) expressions.push(...body.scalarExpressions.map(site=>site.expression),...body.textTemplateHoles.map(site=>site.expression));
  if (owner) for (const carry of owner.immutableCarries ?? []) {
    if (carry.statementIndex === useIndex && carry.initializer) expressions.push(carry.initializer);
    if (carry.nextStatementIndex === useIndex && carry.next) expressions.push(carry.next);
  }
  if (!owner) {
    const scalar = analysis.rootScalarExpressionsByStatementId.get(statementId)?.expression;
    if (scalar) expressions.push(scalar);
    const elementId=compiled.statementMap?.elementIdByStatementIndex.get(useIndex);
    const elementSites=analysis.rootElementScalarExpressionsByStatementId.get(statementId) ?? (elementId
      ? analysis.rootElementScalarExpressionsByStatementId.get(elementId) : undefined);
    expressions.push(...(elementSites ?? []).map(site=>site.expression),
      ...(analysis.rootOptionalTextHolesByStatementId?.get(statementId) ?? []).map(site=>site.expression));
  }
  const siteFor = (name:string,range:{from:number;to:number},binder:LocalBinder|null,
    prove:(declaration:SourceLexicalDeclaration,bindingId:string)=>boolean) => {
    const parsed=parseDslSourceReference(name);
    if(parsed.kind!=="valid"||parsed.reference.pathText!==name||parsed.reference.property!==null||parsed.reference.occurrenceIndex!==null)return null;
    const lookup=resolveSourceLexicalPath(namespace,useIndex,parsed.reference.path);
    if(lookup.kind!=="resolved"||lookup.declaration.kind!=="carry")return null;
    const declaration=lookup.declaration;
    const bindingId=bindingIdForStableStatementId(declaration.statementId);
    if(!prove(declaration,bindingId)||
      moduleOwnerIndexOf(compiled.statements,declaration.statementIndex)!==ownerIndex||
      !sourceDeclarationMatchesPhysicalOwner(declaration,ids?.get(declaration.statementIndex)))return null;
    return {reference:parsed.reference,range,declaration,closedScopeId:owner?.bodyScopeId,terminalNamespace:undefined,
      candidateProof:(path:DslReferencePath)=>{
        if(shadows(binder,formatDslReferencePath(path)))return false;
        const next=resolveSourceLexicalPath(namespace,useIndex,path);
        return next.kind==="resolved"&&sameSourceLexicalDeclaration(next.declaration,declaration);
      }};
  };
  const matches = expressions.flatMap(expression=>{
    if(!expression.type)return [];
    const read=authoredScalarReadAt(source,compiled,use,caret,expression,false,true);
    if(!read)return [];
    const ref=expression.references.filter(site=>site.resolution==="resolved"&&sameSpan(site.nameSpan,read.node.nameSpan));
    const props=expression.geometryProperties.filter(site=>site.resolution==="resolved"&&sameSpan(site.elementNameSpan,read.node.nameSpan));
    const target=ref.length===1&&props.length===0?ref[0]!.target:props.length===1&&ref.length===0?props[0]!.target:null;
    if(!target||!("statementIndex" in target))return [];
    const site=siteFor(read.node.name,read.span,read.binder,(declaration,bindingId)=>{
      if(target.statementIndex!==declaration.statementIndex)return false;
      return target.kind==="moduleLocal"?target.carryBindingId===bindingId:
        target.kind==="documentBinding"||target.kind==="geometryCarry"?target.bindingId===bindingId:
        target.kind==="collectionValue"?ref[0]?.collectionValueId===immutableCarryCollectionValueId(bindingId)&&target.statementId===declaration.statementId:false;
    });
    return site?[site]:[];
  });
  // Alias, conditional and coalesced collection operands already carry the
  // same resolved collection identity. Use that receipt, never an inferred
  // runtime collection ID or a guessed same-spelled declaration.
  const addCollection=(value:DslArraySemanticValue<unknown>|GeometryArraySemanticValue<unknown>,binder:LocalBinder|null)=>{
    if(value.kind==="alias"){
      const physical=exactPhysicalSpan(compiled.spans,use,value.sourceSpan);
      const range=physical?.segments.length===1?physical.segments[0]:undefined;
      if(!range||physical?.sourceRevision!==source.sourceRevision||classifyDslCaretHit(range,caret,source.normalizedSource.length)==="none")return;
      const name=source.normalizedSource.slice(range.from,range.to);
      const site=siteFor(name,range,binder,(_declaration,bindingId)=>value.targetValueId===immutableCarryCollectionValueId(bindingId));
      if(site)matches.push(site);
    }else if(value.kind==="if"){
      addCollection(value.thenValue,binder);addCollection(value.elseValue,binder);
    }else if(value.kind==="match"){
      for(const arm of value.arms)addCollection(arm.value,arm.binder?{name:arm.binder,parent:binder}:binder);
    }else if(value.kind==="coalesce"){
      addCollection(value.left,binder);addCollection(value.right,binder);
    }
  };
  const collectionAnalysis=namespace.geometryArraySemanticAnalysis;
  const authoredCollection=collectionAnalysis&&collectionValueSemanticForStatement(collectionAnalysis,useIndex);
  if(authoredCollection?.value)addCollection(authoredCollection.value,null);
  if(use.kind==="next"||use.kind==="element"&&use.type==="forGroup")for(const value of compiled.sourceCarryCollectionValues??[]){
    if(value.statementIndex===useIndex&&value.value)addCollection(value.value,null);
  }

  return matches.length===1?matches[0]:null;
};

export const typedReferenceSpellingSiteAt = (
  source: SourceSnapshot, compiled: CompiledDslDocument, useIndex: number, caret: number
) => {
  const map = compiled.statementMap;
  const namespace = compiled.sourceLexicalNamespace;
  const semantic = compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis;
  const documentId = compiled.moduleRuntimeContext?.rootDocumentId ?? semantic?.documentId;
  const use = compiled.statements[useIndex];
  const catalog = compiled.bindingAnalysis?.catalog;
  const graph = compiled.bindingVersions;
  if (!namespace || !map || map.sourceRevision !== source.sourceRevision || !use ||
      use.sourceRevision !== source.sourceRevision || use.documentRange.to < caret) return null;
  if (use.kind === "recordDefinition" || use.kind === "recordComputedField")
    return recordDefinitionSpellingAt(source, compiled, use, useIndex, caret);
  const statementId = map.statementIdByStatementIndex?.get(useIndex);
  if (!statementId || map.statementIndexByStatementId?.get(statementId) !== useIndex) return null;
  if (!semantic || semantic.documentId !== documentId) return null;
  const retained = rootFoldedNameOfSpellingSiteAt(source, compiled, use, useIndex, statementId, caret) ??
    rootNumericConstructionInputSpellingSiteAt(source, compiled, use, useIndex, statementId, caret) ??
    rootPublicNumberSpellingAt(source, compiled, use, useIndex, statementId, caret) ??
    rootPublicRecordFieldSpellingAt(source, compiled, use, useIndex, statementId, caret) ??
    rootPublicCollectionSpellingAt(source, compiled, use, useIndex, statementId, caret) ??
    rootPublicNumericStyleSpellingAt(source, compiled, use, useIndex, statementId, caret) ??
    rootRangeHeaderSpellingSiteAt(source, compiled, use, useIndex, caret) ??
    rootCollectionForSourceSpellingAt(source, compiled, use, useIndex, caret) ??
    rootCarryOperandSpellingAt(source, compiled, use, useIndex, statementId, caret) ??
    rootOutputNumericSpellingSiteAt(source, compiled, use, useIndex, statementId, caret) ??
    localLayerVisibilitySpellingAt(source, compiled, use, useIndex, caret);
  if (retained || use.kind === "place") return retained;
  if(use.kind==="extract")return generatedHeaderScalarSpellingAt(source,compiled,use,useIndex,caret);
  const versionFor = (bindingId: string) => {
    const ids = graph?.versionIdsByBindingId.get(bindingId);
    if (ids?.length !== 1) return null;
    const version = graph?.versionsById.get(ids[0]!);
    return version?.kind === "declare" && version.bindingId === bindingId &&
      version.initialState.kind === "uncomputed" && version.initializer ? version : null;
  };
  let occurrence: ScalarOccurrence | null;
  if (use.kind === "typedDeclaration" && use.bindingKind === "const") {
    const ownerId = bindingIdForStableStatementId(statementId);
    const owner = catalog?.bindingsById.get(ownerId);
    const useVersion = versionFor(ownerId);
    const site = semantic.rootScalarExpressionsByStatementId.get(statementId);
    if (!owner || owner.kind !== "typed" || owner.mutability !== "const" ||
        owner.statementIndex !== useIndex || owner.resolutionMode !== "sourceLookup" ||
        !useVersion?.initializer || !site?.expression.type || !use.payloadSpans.initializer ||
        !sameSpan(site.span, use.payloadSpans.initializer)) {
      const whole = wholeRecordSpellingAt(source, compiled, use, useIndex, statementId, caret);
      if (whole) return whole;
      occurrence = recordConstructorScalarOccurrence(source, compiled, use, useIndex, statementId, caret);
      if (!occurrence) return constructionScalarSpellingAt(source, compiled, use, useIndex, statementId, caret, documentId) ??
        geometryCollectionOperandSpellingAt(source, compiled, use, useIndex, statementId, caret) ??
        collectionValueSpellingAt(source, compiled, use, useIndex, statementId, caret);
    } else {
      if(indexedRecordFieldSpellingHitAt(source,compiled,use,caret,site.expression)?.indexedContents)
        return indexedRecordFieldSpellingAt(source,compiled,use,useIndex,caret,site.expression,useVersion.initializer);
      const selected = scalarSite(source, compiled, useIndex, caret, useVersion.initializer);
      if (!selected) return indexedRecordFieldSpellingAt(source, compiled, use, useIndex, caret, site.expression, useVersion.initializer) ??
        optionalRecordSpellingAt(source, compiled, use, useIndex, caret, site.expression, useVersion.initializer) ??
        geometryBuiltinSpellingAt(source, compiled, use, useIndex, caret, site.expression, useVersion.initializer);
      occurrence = { selected, nameSpan: nameAndSpan(selected.node).nameSpan, sourceExpression: site.expression,
        resolutionSite: { scopeId: owner.effectiveScopeId, statementIndex: useIndex },
        ownerSite: { kind: "initializer", bindingId: ownerId }, sourceOrder: useVersion.sourceOrder };
    }
  } else {
    if(use.kind==="element"){
      const id=map.elementIdByStatementIndex.get(useIndex);
      const exactOwner=()=>id&&map.byElementId.get(id)?.statementIndex===useIndex&&compiled.sourceElementsByStatementIndex.get(useIndex)?.id===id;
      const optionalSites=semantic.rootOptionalTextHolesByStatementId?.get(statementId);
      const optionalSite=optionalSites?.some(site=>site.expression.references.some(ref=>ref.recordFieldCollectionIndexSpan))?slotAt(optionalSites,compiled,use,caret):undefined;
      if(optionalSite&&indexedRecordFieldSpellingHitAt(source,compiled,use,caret,optionalSite.expression)?.indexedContents){
        const template=compiled.textTemplates?.get(propertyBindingOccurrenceKey(useIndex,"text"));
        const hole=template&&slotAt(template.segments,compiled,use,caret);
        return exactOwner()&&hole?.kind==="hole"&&hole.holeKind!=="numeric"&&sameSpan(hole.contentSpan,optionalSite.contentSpan)?
          indexedRecordFieldSpellingAt(source,compiled,use,useIndex,caret,optionalSite.expression,hole.expression):null;
      }
      const sites=semantic.rootElementScalarExpressionsByStatementId.get(statementId);
      const site=sites?.some(site=>site.expression.references.some(ref=>ref.recordFieldCollectionIndexSpan))?slotAt(sites,compiled,use,caret):undefined;
      if(site&&indexedRecordFieldSpellingHitAt(source,compiled,use,caret,site.expression)?.indexedContents){
        if(!exactOwner()||!site.parameterKey)return null;
        const numeric=compiled.numericBindings?.get(propertyBindingOccurrenceKey(useIndex,site.parameterKey));
        if(numeric?.typedExpression&&numeric.parameterKey===site.parameterKey)
          return indexedRecordFieldSpellingAt(source,compiled,use,useIndex,caret,site.expression,numeric.typedExpression,site.span.start);
        const matches=compiled.materializedNumericBindings?.filter(entry=>entry.elementId===id&&entry.binding.parameterKey===site.parameterKey)??[];
        const typed=matches.length===1?matches[0]?.binding.typedExpression:undefined;
        if(!typed||!sameSpan(typed.span,site.span))return null;
        return indexedRecordFieldSpellingAt(source,compiled,use,useIndex,caret,site.expression,typed);
      }
    }
    occurrence = use.kind === "element" ? elementOccurrence(source, compiled, use, statementId, useIndex, caret)
      : use.kind === "transformation" ? transformationOccurrence(source, compiled, use, statementId, useIndex, caret) : null;
  }
  if (!occurrence) {
    if (use.kind === "element") {
      const geometryIndex = geometryCollectionOperandSpellingAt(source, compiled, use, useIndex, statementId, caret);
      if (geometryIndex) return geometryIndex;
      const optionalSites = semantic.rootOptionalTextHolesByStatementId?.get(statementId);
      const optionalSite = optionalSites && slotAt(optionalSites, compiled, use, caret);
      const templates = optionalSite && compiled.textTemplates?.get(propertyBindingOccurrenceKey(useIndex, "text"));
      const hole = templates && slotAt(templates.segments, compiled, use, caret);
      if (hole?.kind === "hole" && hole.holeKind !== "numeric" && optionalSite &&
          sameSpan(hole.contentSpan, optionalSite.contentSpan)) {
        const result = indexedRecordFieldSpellingAt(source, compiled, use, useIndex, caret, optionalSite.expression, hole.expression) ??
          optionalRecordSpellingAt(source, compiled, use, useIndex, caret, optionalSite.expression, hole.expression);
        const id = map.elementIdByStatementIndex.get(useIndex);
        if (result && id && map.byElementId.get(id)?.statementIndex === useIndex &&
          compiled.sourceElementsByStatementIndex.get(useIndex)?.id === id) return result;
      }
      const property = propertyScalarSpellingAt(source, compiled, use, useIndex, caret);
      if (property) return property;
      const sites = semantic.rootElementScalarExpressionsByStatementId.get(statementId);
      const site = sites && slotAt(sites, compiled, use, caret);
      const numeric = site?.parameterKey
        ? compiled.numericBindings?.get(propertyBindingOccurrenceKey(useIndex, site.parameterKey)) : undefined;
      if (site && numeric?.typedExpression && numeric.parameterKey === site.parameterKey) {
        const result = indexedRecordFieldSpellingAt(source, compiled, use, useIndex, caret, site.expression, numeric.typedExpression, site.span.start) ??
          optionalRecordSpellingAt(source, compiled, use, useIndex, caret, site.expression, numeric.typedExpression, site.span.start) ??
          geometryBuiltinSpellingAt(source, compiled, use, useIndex, caret, site.expression, numeric.typedExpression, site.span.start);
        const id = map.elementIdByStatementIndex.get(useIndex);
        if (result && id && map.byElementId.get(id)?.statementIndex === useIndex &&
            compiled.sourceElementsByStatementIndex.get(useIndex)?.id === id) return result;
      }
    }
    return constructionScalarSpellingAt(source, compiled, use, useIndex, statementId, caret, documentId);
  }
  return resolvedScalarOccurrenceSpellingAt(source, compiled, use, useIndex, caret, occurrence);
};
