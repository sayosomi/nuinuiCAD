import type { DocumentId } from "../document/multiDocumentPrimitives";
import { geometryValueOccurrenceKey } from "../model/geometryValueOccurrence";
import type { ScalarExpressionAst, ScalarReferenceNode } from "../scalars/expressionAst";
import { bindingIdForStableStatementId } from "../scalars/bindingCatalog";
import { resolveCurrentBindingReference, type BindingReferenceSite } from "../scalars/bindingResolution";
import { beforeStatement, readBindingVersionAtPosition } from "../scalars/bindingVersions";
import { propertyBindingOccurrenceKey } from "../scalars/propertyBindingCompiler";
import { inheritedCallLocalArgument, type TypedScalarExpression, type TypedScalarReferenceNode, type TypedScalarGeometryPropertyReferenceNode } from "../scalars/typedExpressionAst";
import { classifyDslCaretHit, selectDslCaretTarget } from "./dslCaretTarget";
import { constructionFor } from "./dslConstructions";
import { exactPhysicalSpan } from "./dslDiagnosticSpan";
import type { CompiledDslDocument } from "./dslDocument";
import { authoredGeometryConstructionAt, pointOffsetSpellingSiteAt } from "./dslReferenceSpellingSite";
import { parseDslSourceReference } from "./dslReferenceTokens";
import type { DslSpan, DslStatement } from "./dslTypes";
import type { GeometryValueProgramNode } from "./moduleGeometryValueProgram";
import type { SourceSnapshot } from "./logicalStatementSourceMap";
import type { ModuleGeometryConstructionSemantic, ModuleScalarExpressionSemantic } from "./moduleSemanticTypes";
import { resolveSourceLexicalPath, type SourceLexicalDeclaration } from "./sourceLexicalNamespaceIndex";

const sameSpan = (a: DslSpan, b: DslSpan): boolean => a.start === b.start && a.end === b.end;

type SpellingNode = TypedScalarReferenceNode | TypedScalarGeometryPropertyReferenceNode;
const nameAndSpan = (node: SpellingNode) => node.kind === "reference"
  ? { name: node.name, nameSpan: node.nameSpan }
  : { name: node.elementName, nameSpan: node.elementNameSpan };

type LocalBinder = { name: string; parent: LocalBinder | null };
const shadows = (binder: LocalBinder | null, candidate: string): boolean => {
  for (; binder; binder = binder.parent) if (binder.name === candidate) return true;
  return false;
};

const scalarSite = (
  source: SourceSnapshot, compiled: CompiledDslDocument, useIndex: number, caret: number,
  ast: TypedScalarExpression, offset = 0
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
    switch (node.kind) {
      case "reference":
      case "geometryProperty": {
        const { name, nameSpan } = nameAndSpan(node);
        const span = hit(nameSpan);
        if (span && source.normalizedSource.slice(span.from, span.to) === name) hits.push({ node, span, binder });
        break;
      }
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
      case "collectionIndex": visit(node.index, binder); break;
    }
  };
  visit(ast, null);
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
  // A parent Bezier RHS containing a same-call argument is lowered by the
  // numeric owner even when the source semantic scalar site isn't published.
  // Join the fixed parent slots through the existing authored payload spans.
  const bezierSlot = !sourceSite && use.category === "curve" && use.construction === "bezier"
    ? constructionFor(use.category, use.construction)?.args.find(arg => {
        if (arg.arg !== "startAngle" && arg.arg !== "startLength" && arg.arg !== "endAngle" && arg.arg !== "endLength") return false;
        const span = use.payloadSpans[arg.arg];
        return span && exactPhysicalSpan(compiled.spans, use, span)?.segments.some(segment =>
          classifyDslCaretHit(segment, caret, source.normalizedSource.length) !== "none");
      })
    : undefined;
  const parameterKey = sourceSite?.parameterKey ?? bezierSlot?.parameterKey;
  const slotSpan = sourceSite?.span ?? (bezierSlot && use.payloadSpans[bezierSlot.arg]);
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
  if (node.kind === "geometryProperty") return sourceSite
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
  caret: number, expression: ModuleScalarExpressionSemantic
): AuthoredRead | undefined => {
  const hits: AuthoredRead[] = [];
  const project = (span: DslSpan) => exactPhysicalSpan(compiled.spans, use, span);
  const touches = (range: { from: number; to: number }) =>
    classifyDslCaretHit(range, caret, source.normalizedSource.length) !== "none";
  const visit = (node: ScalarExpressionAst, binder: LocalBinder | null): void => {
    const projected = project(node.span);
    if (projected?.sourceRevision !== source.sourceRevision || !projected.segments.some(touches)) return;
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
        for (const postfix of node.postfix) if (postfix.kind === "index") visit(postfix.index, binder);
        break;
      case "collectionIndex": visit(node.index, binder); break;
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
  ownerSite: Parameters<typeof resolveCurrentBindingReference>[3]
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
  const position = beforeStatement(sourceOrder);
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
  const matches = edges?.filter(edge => edge.kind === "initializer" && !edge.reason &&
    edge.from.kind === "geometry-value" && edge.from.id === key && edge.from.name === valueId &&
    edge.from.statementIndex === useIndex && edge.to.kind === "binding" && edge.to.id === id);
  const endpoint = matches?.[0]?.from;
  if (endpoint?.kind !== "geometry-value" || matches?.some(edge => edge.from !== endpoint)) return null;
  let program = endpoint.rootConstruction;
  for (const arm of authored?.branch ?? []) {
    if ((arm === "left" || arm === "right") && program?.kind === "coalesce") program = program[arm];
    else if ((arm === "thenBranch" || arm === "elseBranch") && program?.kind === "if") program = program[arm];
    else return null;
  }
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

/** Source and compiler must independently agree on the current authored
 * token and its actual declaration version before any alternate is tried. */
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
  if (!namespace || !semantic || !map || map.sourceRevision !== source.sourceRevision ||
      semantic.documentId !== documentId || !use ||
      use.sourceRevision !== source.sourceRevision || use.documentRange.to < caret) return null;
  const statementId = map.statementIdByStatementIndex?.get(useIndex);
  if (!statementId || map.statementIndexByStatementId?.get(statementId) !== useIndex) return null;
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
        !sameSpan(site.span, use.payloadSpans.initializer))
      return constructionScalarSpellingAt(source, compiled, use, useIndex, statementId, caret, documentId);
    const selected = scalarSite(source, compiled, useIndex, caret, useVersion.initializer);
    occurrence = selected ? { selected, nameSpan: nameAndSpan(selected.node).nameSpan, sourceExpression: site.expression,
      resolutionSite: { scopeId: owner.effectiveScopeId, statementIndex: useIndex },
      ownerSite: { kind: "initializer", bindingId: ownerId }, sourceOrder: useVersion.sourceOrder } : null;
  } else {
    occurrence = use.kind === "element" ? elementOccurrence(source, compiled, use, statementId, useIndex, caret) : null;
  }
  if (!occurrence) return constructionScalarSpellingAt(source, compiled, use, useIndex, statementId, caret, documentId);
  const { selected: { node, span: range, binder }, nameSpan, sourceExpression, ownerSite, resolutionSite, sourceOrder } = occurrence;
  if (!node.type) return null;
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
      if (!value || value.inlinePointOffset || value.statementId !== declaration.statementId ||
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
    if (!useLogical || useLogical.logicalText.slice(nameSpan.end, propertySpan.end) !== "#" + node.property) return null;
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
  if (sourceExpression && !originalBindingMatches(sourceExpression, name, nameSpan, declaration, node.bindingId, documentId)) return null;
  const bindingProof = boundedConstProof(compiled, declaration, node.bindingId, sourceOrder, binder, resolutionSite, ownerSite);
  return bindingProof ? { declaration, reference, range, bindingProof } : null;
};
