import { bindingIdForStableStatementId } from "../scalars/bindingCatalog";
import { sourceOperationGraphRootForSnapshot,sourceOperationGraphDocument } from "../document/sourceOperationAuthority";
import { orderedProductFor, sourcePlacementFor } from "./dslSourceOutputProducts";
import type { OutputLayerReference, PrintOutput, SvgOutput } from "../model/cadDocumentTypes";
import { geometryValueOccurrenceKey } from "../model/geometryValueOccurrence";
import type { DocumentId } from "../document/multiDocumentPrimitives";
import type { ScopeId } from "../scalars/lexicalScopeIndex";
import type { CadElement, LineEndpointReference, PointAnchor } from "../types/geometry";
import { isDerivedPointKeyForGeometryCategory, isLineEndpointPointKey, isLineLikeElement, isPointElement } from "../model/pointAnchors";
import { getParameterValue, getPointAnchor } from "../parameters/parameterAccess";
import { dslValueTypeForParameterDefinition, getParameterDefinitions } from "../parameters/parameterDefinitions";
import { constructionFor } from "./dslConstructions";
import { structuredReferenceSource } from "./dslStructuredReferenceSource";
import { classifyDslCaretHit, selectDslCaretTarget } from "./dslCaretTarget";
import { modifierPublicColorReference, parseModifierConstLiteral } from "./dslModifierAuthoring";
import { resolveDslPublicLayerVisibilityTarget } from "./dslLayerVisibility";
import { exactPhysicalSpan } from "./dslDiagnosticSpan";
import type { CompiledDslDocument } from "./dslDocument";
import { parseDslAuthoredGeometryOperandReference, parseDslSourceReference, type DslReferencePath } from "./dslReferenceTokens";
import type { DslSpan, DslStatement } from "./dslTypes";
import type { SourceSnapshot } from "./logicalStatementSourceMap";
import type { GeometryValueProgramNode, GeometryValueProgramTarget } from "./moduleGeometryValueProgram";
import { isModuleGeometryInterfaceAssignable, moduleGeometryInterfaceTypeOfElement, type ModuleGeometryInterfaceType } from "./moduleGeometryInterfaces";
import { isInlineGeometryOperand, unwrapModuleGeometrySourceTarget } from "./moduleSemanticTypes";
import type { ModuleGeometryConstructionSemantic, ModuleGeometryReferenceSemantic, ModuleGeometryValueExpressionSemantic, ModuleGeometryValueSemantic } from "./moduleSemanticTypes";
import { resolveModuleExportEntryTarget } from "./moduleLexicalResolution";
import { resolveSourceGeneratedPart, resolveSourceLexicalPath, resolveSourceLexicalPathSegments, resolveSourcePublicLayer, resolveSourcePublicStyleColorConst, resolveSourceStylePaletteReceiver, sourcePublicLayerSelectionIdentity, sourceNamedScopePath, sourceCarryClauseForDeclaration, type SourceLexicalNamespaceIndex } from "./sourceLexicalNamespaceIndex";

/** Named lexical scope chains; the internal cutover also permits pure namespaces. */
export const referenceSpellingGroupPath = (
  compiled: CompiledDslDocument,
  namespace: SourceLexicalNamespaceIndex,
  scopeId: ScopeId | undefined,
  boundary = namespace.scopeIndex.rootScopeId,
  includeNamedExtract = true
): string[] | null => sourceNamedScopePath(compiled.statements, namespace, scopeId, boundary, includeNamedExtract);

type ListMembers = { readonly authored: readonly string[]; readonly projected: readonly unknown[] };

type Slot =
  | { role: "point"; key: string; anchor: PointAnchor | null; ordinal?: number; count?: number; members?: ListMembers; memberKey?: string; aggregateKey?: string }
  | { role: "endpoint"; key: string; endpoint: LineEndpointReference | null }
  | { role: "path"; key: string; id: unknown; ordinal?: number; count?: number; members?: ListMembers }
  | { role: "materialized"; key: "source"; expected: ModuleGeometryInterfaceType }
  | { role: "offsetBase"; key: null; expected: "point"; semantic: ModuleGeometryReferenceSemantic; valueId: string }
  | { role: "initializer"; key: null; expected: ModuleGeometryInterfaceType; semantic: ModuleGeometryReferenceSemantic }
  | { role: "named"; key: null; expected: "point" | "path"; proofs: ModuleGeometryReferenceSemantic[] };
type Operand = { span: DslSpan; slot: Slot };

const endpoint = (value: unknown): LineEndpointReference | null =>
  value !== null && typeof value === "object" && "lineId" in value && typeof value.lineId === "string" &&
  "endpointKey" in value && (value.endpointKey === "start" || value.endpointKey === "end")
    ? { lineId: value.lineId, endpointKey: value.endpointKey } : null;

const elementOperands = (
  statement: Extract<DslStatement, { kind: "element" }>, element: CadElement, text: string
): Operand[] => {
  const construction = constructionFor(statement.category, statement.construction);
  const definitions = getParameterDefinitions(element);
  return construction?.args.flatMap((arg): Operand[] => {
    const span = statement.payloadSpans[arg.arg];
    if (!span) return [];
    const key = arg.parameterKey ?? arg.arg;
    if (construction.construction === "from" && key === "source" &&
        (element.type === "materializedPoint" || element.type === "materializedLine" || element.type === "materializedPath")) {
      const expected = moduleGeometryInterfaceTypeOfElement(statement);
      return expected ? [{ span, slot: { role: "materialized", key: "source", expected } }] : [];
    }
    if (arg.special === "points" && element.type === "polyline") {
      const members = structuredReferenceSource(statement, arg.arg, text, span)?.entries.map(item => item.leaf);
      if (!members || members.length !== element.points.length) return [];
      const proof = { authored: members.map(member => text.slice(member.start, member.end)), projected: element.points };
      return members.map((member, ordinal) => ({
        span: member, slot: { role: "point", key, anchor: element.points[ordinal] ?? null, ordinal,
          count: members.length, members: proof, memberKey: `points:${ordinal}` }
      }));
    }
    if (arg.special === "intermediates" && element.type === "bezierCurve") {
      const parsed = structuredReferenceSource(statement, arg.arg, text, span);
      if (!parsed || parsed.entries.length !== element.intermediatePoints.length) return [];
      return parsed.entries.flatMap((member, ordinal): Operand[] => {
        const compiledKnot = element.intermediatePoints[ordinal];
        return compiledKnot ? [{
          span: member.leaf,
          slot: { role: "point", key: `intermediates:${ordinal}:point`, aggregateKey: key, anchor: compiledKnot.point, ordinal, memberKey: `intermediate:${compiledKnot.id}:point` }
        }] : [];
      });
    }
    const definition = definitions.find(item => item.key === key);
    const type = dslValueTypeForParameterDefinition(definition);
    if (definition?.kind === "reference" && (type?.kind === "point" || type?.kind === "optional"))
      return [{ span, slot: { role: "point", key, anchor: getPointAnchor(element, key) } }];
    if (definition?.kind === "lineEndpointReference")
      return [{ span, slot: { role: "endpoint", key, endpoint: endpoint(getParameterValue(element, key)) } }];
    if (definition?.kind === "lineReference")
      return [{ span, slot: { role: "path", key, id: getParameterValue(element, key) } }];
    if (definition?.kind === "lineReferenceList" && type?.kind === "array") {
      const members = structuredReferenceSource(statement, arg.arg, text, span, true)?.entries.map(item => item.leaf);
      const ids: unknown = getParameterValue(element, key);
      if (!members || !Array.isArray(ids) || members.length !== ids.length) return [];
      const proof = { authored: members.map(member => text.slice(member.start, member.end)), projected: ids };
      return members.map((member, ordinal) => ({
        span: member, slot: { role: "path", key, id: ids[ordinal], ordinal, count: members.length, members: proof }
      }));
    }
    return [];
  }) ?? [];
};

const finalStage = (path: readonly string[] | undefined) => !path?.length || path.length === 1 && path[0] === "final";
const rawSidecarIs = (candidate: unknown, elementId: string, property: string | null, kind: "point" | "line") =>
  !!candidate && typeof candidate === "object" && "kind" in candidate && candidate.kind === "drawable" &&
  "elementId" in candidate && candidate.elementId === elementId && "geometryType" in candidate &&
  (kind === "line" ? candidate.geometryType === "line" || candidate.geometryType === "path" : candidate.geometryType === "point") &&
  ("pointKey" in candidate ? candidate.pointKey ?? null : null) === property &&
  (!("stagePath" in candidate) || candidate.stagePath === undefined ||
    Array.isArray(candidate.stagePath) && finalStage(candidate.stagePath));

// An array without an exact selected semantic site is usable only when
// every effective member agrees with its authored ordinal and compiled slot.
// Typed collections/Group expansion and unknown slots are not guessed here.
const sameList = (candidates: readonly unknown[], slot: Extract<Slot, { role: "point" | "path" }>) => {
  const proof = slot.members;
  if (!proof || candidates.length !== proof.projected.length || candidates.length !== proof.authored.length) return false;
  return candidates.every((candidate, ordinal) => {
    const authored = proof.authored[ordinal]!;
    const projected = proof.projected[ordinal];
    if (!candidate || typeof candidate !== "object") return false;
    if ("sourceText" in candidate && typeof candidate.sourceText === "string" &&
        candidate.sourceText.trim() !== authored.trim()) return false;
    if (slot.role === "path") {
      const parsed = parseDslSourceReference(authored);
      return parsed.kind === "valid" && parsed.reference.occurrenceIndex === null && parsed.reference.property === null &&
        typeof projected === "string" && rawSidecarIs(candidate, projected, null, "line");
    }
    const anchor = projected as PointAnchor | undefined;
    if (anchor?.mode === "coordinate") {
      if (!authored.startsWith("(") || !authored.endsWith(")") ||
          !("kind" in candidate) || candidate.kind !== "coordinate" ||
          !("anchor" in candidate) || !candidate.anchor || typeof candidate.anchor !== "object") return false;
      const hydrated = candidate.anchor as PointAnchor;
      return hydrated.mode === "coordinate" && (typeof anchor.x === "number" || typeof anchor.x === "string") &&
        (typeof anchor.y === "number" || typeof anchor.y === "string") && hydrated.x === anchor.x && hydrated.y === anchor.y;
    }
    const parsed = parseDslSourceReference(authored);
    if (parsed.kind !== "valid" || parsed.reference.occurrenceIndex !== null) return false;
    if (anchor?.mode === "reference") return parsed.reference.property === null &&
      rawSidecarIs(candidate, anchor.pointId, null, "point");
    return anchor?.mode === "derived" && parsed.reference.property === anchor.pointKey &&
      rawSidecarIs(candidate, anchor.elementId, anchor.pointKey, "line");
  });
};

const sidecarAllows = (
  compiled: CompiledDslDocument,
  useId: string | undefined,
  slot: Slot,
  targetId: string,
  property: string | null,
  kind: "point" | "line",
  exactSemantic: boolean
) => {
  if (!useId || slot.key === null) return slot.role !== "materialized";
  const runtime = compiled.moduleGeometryRuntime;
  const loweredFor = (key: string) => runtime?.geometryInputTargetsByRuntimeElementId.get(useId)?.get(key) ??
    compiled.geometryInputTargetsByElementId?.get(useId)?.get(key);
  const pendingFor = (key: string) => runtime?.geometryInputTargetSourcesByRuntimeElementId.get(useId)?.get(key);
  const lowered = loweredFor(slot.key);
  const pending = pendingFor(slot.key);
  if (slot.role === "point" && slot.aggregateKey &&
      (loweredFor(slot.aggregateKey) !== undefined || pendingFor(slot.aggregateKey) !== undefined)) return false;
  if (slot.role === "point" && slot.memberKey) {
    for (const member of [loweredFor(slot.memberKey), pendingFor(slot.memberKey)]) {
      if (member !== undefined && !rawSidecarIs(member, targetId, property, kind)) return false;
    }
  }
  if (slot.role === "materialized" && lowered === undefined) return false;
  for (const candidate of [lowered, pending]) {
    if (candidate === undefined) continue;
    if (Array.isArray(candidate)) {
      if ((slot.role !== "point" && slot.role !== "path") || candidate.length !== slot.count ||
          slot.ordinal === undefined || !rawSidecarIs(candidate[slot.ordinal], targetId, property, kind)) return false;
      if (!exactSemantic && !sameList(candidate, slot)) return false;
    } else if ("count" in slot && slot.count !== undefined || !rawSidecarIs(candidate, targetId, property, kind)) {
      return false;
    }
  }
  return true;
};

const semanticIs = (
  semantic: ModuleGeometryReferenceSemantic,
  index: number,
  statementId: string,
  property: string | null,
  rootDocumentId: DocumentId | undefined
) => semantic.resolution === "resolved" && semantic.target?.kind === "sourceGeometry" &&
  semantic.target.statementIndex === index && semantic.target.statementId === statementId &&
  (semantic.target.pointKey ?? null) === property && finalStage(semantic.target.stagePath) &&
  (semantic.target.identity === undefined || semantic.target.identity.localIdentity === statementId &&
    semantic.target.identity.documentId === rootDocumentId);

const sameSpan = (left: DslSpan, right: DslSpan) => left.start === right.start && left.end === right.end;

/** Verify all synthetic members belong to the one exact authored generated
 * declaration. Consumers of shared header operands must prove every member. */
export const generatedPartSourceValuesForSpelling = (
  compiled: CompiledDslDocument, head: Extract<DslStatement, { kind: "extract" }>, useIndex: number
) => {
  const map = compiled.statementMap;
  const semantic = compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis;
  if (!map || !semantic || !head.parts.length) return null;
  const entries=[];
  for (const [partIndex, part] of head.parts.entries()) {
    const index = useIndex + partIndex + 1;
    const member = compiled.statements[index];
    const statementId = map.statementIdByStatementIndex?.get(index);
    const elementId = map.elementIdByStatementIndex.get(index);
    const value = semantic.geometryValuesByStatementIndex.get(index);
    if (member?.kind !== "element" || member.extractPart?.declarationIndex !== useIndex ||
        member.extractPart.partIndex !== partIndex || member.extractPart.declaration !== head.declaration ||
        member.name !== part.name || member.sourceRevision !== head.sourceRevision ||
        member.documentRange.from !== head.documentRange.from || member.documentRange.to !== head.documentRange.to ||
        !elementId || compiled.sourceElementsByStatementIndex.get(index)?.id !== elementId ||
        !statementId || map.statementIndexByStatementId?.get(statementId) !== index ||
        value?.statementId !== statementId || value.statementIndex !== index) return null;
    entries.push({part,index,member,statementId,value});
  }
  return entries;
};

const namedOperands = (
  compiled: CompiledDslDocument, head: Extract<DslStatement, { kind: "extract" }>, useIndex: number
): Operand[] => {
  const entries=generatedPartSourceValuesForSpelling(compiled,head,useIndex);
  if(!entries)return [];
  const groups = new Map<string, { span: DslSpan; slot: Extract<Slot, { role: "named" }> }>();
  const add = (span: DslSpan | undefined, expected: "point" | "path", proof: ModuleGeometryReferenceSemantic | null) => {
    if (!span || !proof || !sameSpan(span, proof.span)) return false;
    const key = `${span.start}:${span.end}`;
    const existing = groups.get(key);
    if (existing) {
      if (existing.slot.expected !== expected) return false;
      existing.slot.proofs.push(proof);
    } else groups.set(key, { span, slot: { role: "named", key: null, expected, proofs: [proof] } });
    return true;
  };
  for (const {part,value} of entries) {
    const construction = value.construction;
    if (part.kind === "interval" && construction?.kind === "extractInterval") {
      if (!add(head.payloadSpans.source, "path", construction.source)) return [];
      if (typeof construction.left !== "string" && !add(part.leftSpan, "point", construction.left)) return [];
      if (typeof construction.right !== "string" && !add(part.rightSpan, "point", construction.right)) return [];
    } else if (part.kind === "source" && construction?.kind === "transformCopy") {
      if (!add(part.sourceSpan, construction.source.expectedGeometryKind === "point" ? "point" : "path", construction.source) ||
          !add(head.payloadSpans.startPoint, "point", construction.startPoint)) return [];
      if (head.payloadSpans.endPoint && !add(head.payloadSpans.endPoint, "point", construction.endPoint)) return [];
    } else return [];
  }
  return [...groups.values()];
};


type OffsetConstruction = Extract<ModuleGeometryConstructionSemantic, { kind: "offsetPoint" }>;
type OffsetSite = { construction: OffsetConstruction; valueId: string; parameterKey: string | null };

const touchesSpellingCaret = (compiled: CompiledDslDocument, use: DslStatement, span: DslSpan, caret: number) => {
  const projection = exactPhysicalSpan(compiled.spans, use, span);
  return projection?.sourceRevision === use.sourceRevision && projection.segments.some(segment =>
    classifyDslCaretHit(segment, caret, compiled.spans.sourceMap.source.length) !== "none");
};

type GeometryConstructionBranch = "left" | "right" | "thenBranch" | "elseBranch";

export const authoredGeometryConstructionAt = (
  compiled: CompiledDslDocument, use: DslStatement, useIndex: number, statementId: string,
  caret: number, documentId: DocumentId | undefined
): { construction: ModuleGeometryConstructionSemantic; branch: readonly GeometryConstructionBranch[] } | null => {
  if (use.kind !== "typedDeclaration") return null;
  const semantic = compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis;
  const value = semantic?.geometryValuesByStatementIndex.get(useIndex);
  if (!semantic?.stagedRootScalarReferenceRoles || !value || value.statementId !== statementId ||
      value.statementIndex !== useIndex || isInlineGeometryOperand(value) ||
      semantic.geometryValuesByStatementId.get(statementId) !== value ||
      value.ownerModuleDefinitionStatementId !== null || value.ownerModuleDefinitionStatementIndex !== null ||
      (value.identity && (value.identity.localIdentity !== statementId || value.identity.documentId !== documentId))) return null;
  const exact = (span: DslSpan) => touchesSpellingCaret(compiled, use, span, caret);
  const find = (expression: ModuleGeometryValueExpressionSemantic | null,
    branch: readonly GeometryConstructionBranch[]): ReturnType<typeof authoredGeometryConstructionAt> => {
    if (!expression || !exact(expression.span)) return null;
    if (expression.kind === "construction") return { construction: expression.construction, branch };
    if (expression.kind === "coalesce") return find(expression.left, [...branch, "left"]) ?? find(expression.right, [...branch, "right"]);
    if (expression.kind === "if") return find(expression.thenBranch, [...branch, "thenBranch"]) ??
      find(expression.elseBranch, [...branch, "elseBranch"]);
    // Match arms can introduce an overlay. Do not offer a spelling without
    // an owner for that selected arm; ordinary if/coalesce arms do not bind.
    return null;
  };
  return value.construction && exact(value.construction.span)
    ? { construction: value.construction, branch: [] } : find(value.valueExpression, []);
};

export const rootGeometrySpellingEndpoint = (compiled: CompiledDslDocument, useIndex: number, valueId: string) => {
  const key = geometryValueOccurrenceKey({ sourceStatementId: valueId, instancePath: [] });
  const edges = compiled.typedDependencyGraph?.directByEndpointId.get(`geometry-value:${key}`);
  const owner = edges?.find(edge => !edge.reason && edge.from.kind === "geometry-value" &&
    edge.from.id === key && edge.from.name === valueId && edge.from.statementIndex === useIndex)?.from;
  return owner?.kind === "geometry-value" && owner.rootConstruction ? owner : null;
};

export const geometrySpellingProgramAtBranch = (
  program: GeometryValueProgramNode | undefined, branch: readonly GeometryConstructionBranch[]
): GeometryValueProgramNode | undefined => {
  for (const arm of branch) {
    if ((arm === "left" || arm === "right") && program?.kind === "coalesce") program = program[arm];
    else if ((arm === "thenBranch" || arm === "elseBranch") && program?.kind === "if") program = program[arm];
    else return undefined;
  }
  return program;
};

/** Resolve the selected authored reference and the lowered slot of the same
 * immutable value. Branches are matched structurally, without evaluating them. */
export const authoredGeometryValueReferenceAt = (
  compiled: CompiledDslDocument, use: Extract<DslStatement, { kind: "typedDeclaration" }>,
  useIndex: number, statementId: string, caret: number, documentId: DocumentId | undefined
) => {
  const semantic = compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis;
  const owner = semantic?.geometryValuesByStatementIndex.get(useIndex);
  if (!semantic?.stagedRootScalarReferenceRoles || !owner || owner.statementId !== statementId ||
      owner.statementIndex !== useIndex || isInlineGeometryOperand(owner) ||
      semantic.geometryValuesByStatementId.get(statementId) !== owner ||
      owner.ownerModuleDefinitionStatementId !== null || owner.ownerModuleDefinitionStatementIndex !== null ||
      (owner.identity && (owner.identity.localIdentity !== statementId || owner.identity.documentId !== documentId))) return null;
  const endpoint = rootGeometrySpellingEndpoint(compiled, useIndex, statementId);
  if (!endpoint?.rootConstruction) return null;
  const exact = (span: DslSpan) => touchesSpellingCaret(compiled, use, span, caret);
  const walk = (authored: ModuleGeometryValueExpressionSemantic | null,
    lowered: GeometryValueProgramNode): { reference: ModuleGeometryReferenceSemantic; target: GeometryValueProgramTarget } | null => {
    if (!authored || !exact(authored.span)) return null;
    if (authored.kind === "reference" && lowered.kind === "reference") return { reference: authored.reference, target: lowered.target };
    if (authored.kind === "if" && lowered.kind === "if") {
      return walk(authored.thenBranch, lowered.thenBranch) ?? walk(authored.elseBranch, lowered.elseBranch);
    }
    if (authored.kind === "coalesce" && lowered.kind === "coalesce") {
      return walk(authored.left, lowered.left) ?? walk(authored.right, lowered.right);
    }
    // Match arms can add a local resolver overlay; no unguarded alternatives.
    return null;
  };
  const lowered = endpoint.rootConstruction;
  const direct = owner.initializer && use.payloadSpans.initializer && sameSpan(owner.initializer.span, use.payloadSpans.initializer);
  const selected = direct && owner.initializer && lowered.kind === "reference" && exact(owner.initializer.span)
    ? { reference: owner.initializer, target: lowered.target } : walk(owner.valueExpression, lowered);
  return selected && { ...selected, sourceOrder: endpoint.sourceExecutionPosition };
};

export const pointOffsetSpellingSiteAt = (
  compiled: CompiledDslDocument, use: DslStatement, useIndex: number, statementId: string,
  caret: number, rootDocumentId: DocumentId | undefined
): OffsetSite | null => {
  const semantic = compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis;
  if (!semantic?.stagedRootScalarReferenceRoles) return null;
  const exact = (span: DslSpan) => touchesSpellingCaret(compiled, use, span, caret);
  const proof = (value: ModuleGeometryValueSemantic, construction: OffsetConstruction, parameterKey: string | null): OffsetSite | null => {
    const { from } = construction;
    if (value.statementIndex !== useIndex || value.ownerModuleDefinitionStatementId !== null ||
        value.ownerModuleDefinitionStatementIndex !== null || value.declaredInterfaceType !== "point" ||
        (value.identity && (value.identity.localIdentity !== value.statementId || value.identity.documentId !== rootDocumentId)) ||
        from.role !== "pointReference" || from.expectedGeometryKind !== "point" ||
        !exact(construction.span)) return null;
    return { construction, valueId: value.statementId, parameterKey };
  };
  if (use.kind === "typedDeclaration") {
    const construction = authoredGeometryConstructionAt(compiled, use, useIndex, statementId, caret, rootDocumentId)?.construction;
    const value = semantic.geometryValuesByStatementIndex.get(useIndex);
    return value && construction?.kind === "offsetPoint" ? proof(value, construction, null) : null;
  }
  if (use.kind !== "element" || use.extractPart) return null;
  const sites = semantic.rootGeometryReferencesByStatementId.get(statementId);
  if (!sites) return null;
  const hits: OffsetSite[] = [];
  for (const site of sites) {
    const target = site.reference.target;
    if (site.runtimeOnly || !site.parameterKey || !exact(site.span) || site.reference.resolution !== "resolved" ||
        site.reference.role !== "pointReference" || target?.kind !== "geometryValue" ||
        target.statementIndex !== useIndex || target.declaredInterfaceType !== "point" ||
        target.ownerModuleDefinitionStatementId !== null) continue;
    const value = semantic.geometryValuesByStatementId.get(target.statementId);
    if (!value?.inlinePointOffset || value.statementId !== target.statementId || value.construction?.kind !== "offsetPoint" ||
        !sameSpan(value.construction.span, site.span) || !sameSpan(site.reference.span, site.span)) continue;
    const operand = proof(value, value.construction, site.parameterKey);
    if (operand) hits.push(operand);
  }
  return hits.length === 1 ? hits[0]! : null;
};

/** Use only the selected saved Layer owner in the exact current graph. */
const savedLayerSpellingOwner = (
  source: SourceSnapshot, compiled: CompiledDslDocument, useIndex: number, documentId: DocumentId | undefined
) => {
  const graph=sourceOperationGraphRootForSnapshot(compiled,source);
  if(graph.status!=="ready"||!documentId||documentId===graph.context.rootDocumentId)return undefined;
  const root=graph.rootDocument,owner=sourceOperationGraphDocument(graph.context,documentId);
  const id=compiled.statementMap?.statementIdByStatementIndex?.get(useIndex);
  if(!id||root.statementIdByStatementIndex.get(useIndex)!==id||
    owner.status!=="ready"||owner.document.source.kind!=="dependency-saved")return undefined;
  return owner.document;
};

/** For an already compiled public selector, a different lexical spelling
 * must reach the same caller-side instance. The export slot, its namespace
 * and its defining-document backing stay unchanged. */
const publicOutputLayerSpellingSiteAt = (
  source: SourceSnapshot, compiled: CompiledDslDocument, useIndex: number, caret: number,
  layer: OutputLayerReference, from: number
) => {
  const publicLayer = layer.publicLayer;
  const namespace = compiled.sourceLexicalNamespace;
  const analysis = compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis;
  const ids = compiled.statementMap?.statementIdByStatementIndex;
  const indexes = compiled.statementMap?.statementIndexByStatementId;
  const runtime = compiled.moduleRuntimeContext;
  if (!publicLayer || !namespace || !ids || !indexes || !analysis) return null;
  const reference = parseDslAuthoredGeometryOperandReference(layer.reference);
  const member = reference?.postfix?.length === 1 ? reference.postfix[0] : undefined;
  if (!reference || member?.kind !== "member" || member.optional || member.name !== publicLayer.slotName ||
      reference.pathRange.start !== 0 || reference.path.segments.length < 2) return null;
  const range = { from, to: from + reference.pathRange.end };
  if (source.normalizedSource.slice(range.from, range.to) !== reference.pathText ||
      classifyDslCaretHit(range, caret, source.normalizedSource.length) === "none") return null;

  const selected = resolveSourcePublicLayer(namespace, useIndex, reference.path, member.name, analysis, runtime);
  const declaration = selected?.receiver.segments.at(-1);
  if (!selected || declaration?.kind !== "moduleInstance") return null;
  const owner = savedLayerSpellingOwner(source, compiled, useIndex, selected.documentId);
  if (runtime ? !owner : publicLayer.documentId !== undefined) return null;
  const definitionIds = owner?.statementIdByStatementIndex ?? ids;
  const definitionStatements = owner?.statements ?? compiled.statements;
  const { instance, definition, slot } = selected;
  if (instance.callerModuleDefinitionStatementId !== null || selected.documentId !== publicLayer.documentId ||
      publicLayer.receiverStatementId !== instance.statementId || publicLayer.moduleStatementId !== definition.statementId ||
      publicLayer.instancePath.length !== selected.instancePath.length ||
      !publicLayer.instancePath.every((value, index) => value === selected.instancePath[index]) ||
      declaration.statementIndex !== instance.statementIndex || indexes.get(instance.statementId) !== instance.statementIndex ||
      definitionIds.get(definition.statementIndex) !== definition.statementId ||
      (runtime ? definition.identity?.documentId !== owner?.documentId
        : definition.documentId !== undefined && definition.documentId !== analysis.documentId) ||
      !slot.layerKeywordSpan || !slot.publicLayerKeywordSpan || slot.name !== publicLayer.slotName ||
      slot.targetStatementId !== publicLayer.layerStatementId ||
      slot.blockStatementId !== publicLayer.slotBlockStatementId || slot.entryIndex !== publicLayer.slotEntryIndex ||
      definitionIds.get(slot.blockStatementIndex) !== slot.blockStatementId ||
      definitionStatements[slot.blockStatementIndex]?.enclosing?.statementIndex !== definition.statementIndex) return null;
  const target = resolveModuleExportEntryTarget({
    sourceNamespace: owner?.sourceLexicalNamespace ?? namespace,
    stableStatementIdByIndex: definitionIds,
    parameterOverlays: [{ bodyScopeId: definition.bodyScopeId, value: definition,
      parameters: definition.parameters.map(parameter => ({ index: parameter.parameterIndex, name: parameter.name, value: parameter })) }]
  }, slot.blockStatementIndex, definition.bodyScopeId, slot.targetSegments.map(segment => segment.name), true);
  if (target.kind !== "resolved" || target.declarations.length !== slot.declarationStatementIds.length ||
      !target.declarations.every((segment, index) => segment.statementId === slot.declarationStatementIds[index])) return null;
  const backing = target.declarations.at(-1);
  if (backing?.kind !== "layer" || backing.statementId !== slot.targetStatementId ||
      backing.statementIndex !== slot.targetStatementIndex || definitionIds.get(backing.statementIndex) !== backing.statementId ||
      selected.declaration.statementId !== backing.statementId ||
      backing.name !== layer.name || backing.scopeId !== layer.scopeId ||
      layer.identity !== sourcePublicLayerSelectionIdentity(publicLayer.instancePath, selected.documentId, backing.statementId)) return null;
  const candidateProof = (path: DslReferencePath): boolean => {
    const candidate = resolveSourcePublicLayer(namespace, useIndex, path, member.name, analysis, runtime);
    return candidate?.instance === instance && candidate.definition === definition && candidate.slot === slot &&
      candidate.declaration === selected.declaration && candidate.documentId === selected.documentId;
  };
  return { reference, range, declaration, terminalNamespace: undefined, candidateProof };
};

/** The existing public visibility compiler emits successful settings in
 * authored statement order. Borrow that selected row and canonical export
 * resolver; never traverse unrelated Layers or runtime occurrences. */
export const publicLayerVisibilityReceiverSpellingSiteAt = (
  source: SourceSnapshot, compiled: CompiledDslDocument, useIndex: number, caret: number
) => {
  const use = compiled.statements[useIndex];
  const doc = compiled.document;
  const map = compiled.statementMap;
  const namespace = compiled.sourceLexicalNamespace;
  const analysis = compiled.moduleSemanticAnalysis;
  if (use?.kind !== "layerDeclaration" || use.configuration?.kind !== "public" || !use.nameSpan ||
      use.sourceRevision !== source.sourceRevision || map?.sourceRevision !== source.sourceRevision ||
      !doc || !namespace || !analysis ||
      !doc.sourceLayerVisibilityValues?.has(useIndex)) return null;
  const id = map.statementIdByStatementIndex?.get(useIndex);
  if (!id || map.statementIndexByStatementId?.get(id) !== useIndex) return null;
  const runtime = compiled.moduleRuntimeContext;
  const rows = doc.sourcePublicLayerVisibilityConfigurations;
  if (!rows) return null;
  let low = 0, high = rows.length;
  while (low < high) {
    const mid = low + Math.floor((high - low) / 2);
    if (rows[mid]!.statementIndex < useIndex) low = mid + 1;
    else high = mid;
  }
  const row = rows[low];
  if (row?.statementIndex !== useIndex || row.reference !== use.configuration.reference ||
      (low > 0 && rows[low - 1]!.statementIndex >= useIndex) ||
      (low + 1 < rows.length && rows[low + 1]!.statementIndex <= useIndex) || row.instancePath.length !== 1) return null;
  const selected = resolveDslPublicLayerVisibilityTarget(namespace, useIndex, row.reference, analysis, runtime);
  if (!selected || selected.proof.documentId !== row.definitionDocumentId ||
      selected.proof.instancePath.length !== row.instancePath.length ||
      selected.proof.instancePath[0] !== row.instancePath[0] ||
      selected.proof.declaration.statementId !== row.layerStatementId ||
      selected.proof.instance.callerModuleDefinitionStatementId !== null) return null;
  const { authored, member, proof } = selected;
  const owner = savedLayerSpellingOwner(source, compiled, useIndex, proof.documentId);
  if (runtime ? !owner : row.definitionDocumentId !== undefined) return null;
  const parsed = parseDslSourceReference(authored.pathText);
  if (parsed.kind !== "valid" || parsed.reference.property !== null || parsed.reference.occurrenceIndex !== null ||
      parsed.reference.pathText !== authored.pathText) return null;
  const offset = use.nameSpan.start;
  const physical = exactPhysicalSpan(compiled.spans, use, {
    start: offset + authored.pathRange.start, end: offset + authored.pathRange.end
  });
  const name = exactPhysicalSpan(compiled.spans, use, use.nameSpan);
  const range = physical?.segments[0];
  const whole = name?.segments[0];
  if (!range || !whole || physical?.sourceRevision !== source.sourceRevision || name?.sourceRevision !== source.sourceRevision ||
      physical.segments.length !== 1 || name.segments.length !== 1 || range.from !== whole.from ||
      source.normalizedSource.slice(whole.from, whole.to) !== row.reference ||
      source.normalizedSource.slice(range.from, range.to) !== authored.pathText ||
      classifyDslCaretHit(range, caret, source.normalizedSource.length) === "none") return null;
  const declaration = proof.receiver.segments.at(-1);
  if (!declaration || declaration.kind !== "moduleInstance" || declaration.statementId !== proof.instance.statementId ||
      map.statementIndexByStatementId?.get(declaration.statementId) !== declaration.statementIndex) return null;
  const candidateProof = (path: DslReferencePath) => {
    const next = resolveSourcePublicLayer(namespace, useIndex, path, member.name, analysis, runtime);
    return next?.instance === proof.instance && next.definition === proof.definition &&
      next.slot === proof.slot && next.declaration === proof.declaration && next.documentId === proof.documentId;
  };
  return { reference: parsed.reference, range, declaration, terminalNamespace: undefined, candidateProof };
};

/** Match the root Style compiler's active color property and exact export.
 * A receiver edit must keep the instance as well as the public color slot. */
export const publicStyleColorSpellingSiteAt = (
  source: SourceSnapshot, compiled: CompiledDslDocument, useIndex: number, caret: number
) => {
  const use = compiled.statements[useIndex];
  const namespace = compiled.sourceLexicalNamespace;
  const analysis = compiled.moduleSemanticAnalysis;
  const map = compiled.statementMap;
  const runtime = compiled.moduleRuntimeContext;
  const ownerIndex = use?.enclosing?.statementIndex;
  if (use?.kind !== "modifierProperty" || ownerIndex === undefined || !compiled.document ||
      !namespace || !analysis || map?.sourceRevision !== source.sourceRevision ||
      (runtime && (!runtime.valid || analysis.documentId !== runtime.rootDocumentId))) return null;
  const owner = compiled.statements[ownerIndex];
  const ownerId = map.statementIdByStatementIndex?.get(ownerIndex);
  const scopeId = namespace.scopeIndex.scopeOfStatement.get(ownerIndex);
  const scope = scopeId ? namespace.scopeIndex.scopes.get(scopeId) : undefined;
  if (owner?.kind !== "modifierDefinition" || !ownerId || map.statementIndexByStatementId?.get(ownerId) !== ownerIndex ||
      (scope?.kind !== "root" && scope?.kind !== "group" && !(compiled.namespaceTransition && scope?.kind === "namespace")) ||
      !namespace.declarationsByScopeAndName.get(scope.id)?.get(owner.name)?.some(entry =>
        entry.kind === "style" && entry.statementId === ownerId && entry.statementIndex === ownerIndex)) return null;
  const graph=runtime?sourceOperationGraphRootForSnapshot(compiled,source):null;
  if(graph&&(graph.status!=="ready"||graph.rootDocument.statementIdByStatementIndex.get(ownerIndex)!==ownerId))return null;
  const root=graph?.rootDocument;
  const property = use.property;
  if (owner.properties.find(entry => entry.key === property.key) !== property) return null;
  const authored = modifierPublicColorReference(property.key, property.value);
  if (!authored) return null;
  const { receiver, member } = authored;
  const parsed = parseDslSourceReference(receiver.pathText);
  if (parsed.kind !== "valid" || parsed.reference.pathText !== receiver.pathText) return null;
  const physical = exactPhysicalSpan(compiled.spans, use, {
    start: property.valueSpan.start + receiver.pathRange.start, end: property.valueSpan.start + receiver.pathRange.end
  });
  const range = physical?.segments[0];
  if (!range || physical?.sourceRevision !== source.sourceRevision || physical.segments.length !== 1 ||
      source.normalizedSource.slice(range.from, range.to) !== receiver.pathText ||
      classifyDslCaretHit(range, caret, source.normalizedSource.length) === "none") return null;
  const resolve = (path: DslReferencePath) => {
    const palette = resolveSourceStylePaletteReceiver(namespace, ownerIndex, path, analysis, runtime);
    return palette && resolveSourcePublicStyleColorConst(namespace, palette, member.name);
  };
  const proof = resolve(receiver.path);
  const declaration = proof?.receiver.segments.at(-1);
  if (!proof || proof.instance.callerModuleDefinitionStatementId !== null ||
      declaration?.kind !== "moduleInstance" || declaration.statementId !== proof.instance.statementId ||
      map.statementIndexByStatementId?.get(declaration.statementId) !== declaration.statementIndex ||
      proof.backing.statement.kind !== "typedDeclaration" ||
      parseModifierConstLiteral(property.key, proof.backing.statement.initializer).kind !== "fixed") return null;
  if (runtime) {
    const identity = proof.instance.callee?.definitionIdentity;
    const owner = proof.owner;
    const ownerProof=identity?sourceOperationGraphDocument(runtime,identity.documentId):null;
    if (!identity || !owner || ownerProof?.status!=="ready"||ownerProof.document!==owner||proof.documentId !== identity.documentId ||
        owner.documentId !== identity.documentId || proof.definition.identity?.localIdentity !== identity.localIdentity ||
        root?.statementIdByStatementIndex.get(declaration.statementIndex) !== declaration.statementId ||
        owner.statementIdByStatementIndex.get(proof.slot.blockStatementIndex) !== proof.slot.blockStatementId ||
        owner.statementIdByStatementIndex.get(proof.slot.targetStatementIndex) !== proof.backing.statementId ||
        (owner===root?owner.source.kind!=="root-current":owner.source.kind!=="dependency-saved"))return null;
  }
  const candidateProof = (path: DslReferencePath) => {
    if (path.absolute && source.normalizedSource[range.from - 1] === ":") return false;
    const next = resolve(path);
    return next?.instance === proof.instance && next.definition === proof.definition &&
      next.slot === proof.slot && next.backing === proof.backing && next.owner === proof.owner;
  };
  return { reference: parsed.reference, range, declaration, candidateProof, terminalNamespace: undefined };
};

export const outputOrPlacementReferenceSpellingSiteAt = (
  source: SourceSnapshot, compiled: CompiledDslDocument, useIndex: number, caret: number
) => {
  const use = compiled.statements[useIndex];
  const map = compiled.statementMap;
  const namespace = compiled.sourceLexicalNamespace;
  const doc = compiled.document;
  if ((use?.kind !== "print" && use?.kind !== "svg" && use?.kind !== "place") || !doc || !namespace || !map ||
      map.sourceRevision !== source.sourceRevision || use.sourceRevision !== source.sourceRevision ||
      caret < use.documentRange.from || caret > use.documentRange.to) return null;
  const id = map.statementIdByStatementIndex?.get(useIndex);
  const reverse = map.statementIndexByStatementId;
  if (!id || !reverse || reverse.get(id) !== useIndex) return null;
  const occurrenceAt = (raw: string, logical: DslSpan) => {
    const physical = exactPhysicalSpan(compiled.spans, use, logical);
    const range = physical?.segments[0];
    return physical?.sourceRevision === source.sourceRevision && physical.segments.length === 1 && range &&
      source.normalizedSource.slice(range.from, range.to) === raw &&
      classifyDslCaretHit(range, caret, source.normalizedSource.length) !== "none" ? { raw, range } : null;
  };
  const attrAt = (key: "layout" | "origin") => {
    const matching = use.attrs.filter(attr => attr.key === key);
    const attr = matching.length === 1 ? matching[0] : undefined;
    return attr ? occurrenceAt(attr.value, { start: attr.valueStart, end: attr.valueEnd }) : null;
  };
  const prove = (
    raw: string, range: { from: number; to: number }, expectedId: string,
    kind: "layout" | "group" | "geometrySet" | "geometry" | "layer" | "moduleInstance" | "extract"
  ) => {
    const parsed = parseDslSourceReference(raw);
    if (parsed.kind !== "valid" || parsed.reference.property !== null || parsed.reference.occurrenceIndex !== null ||
        parsed.reference.pathText !== raw) return null;
    const terminalNamespace: "layer" | undefined = kind === "layer" ? "layer" : undefined;
    const result = resolveSourceLexicalPathSegments(namespace, useIndex, parsed.reference.path, { terminalNamespace });
    const declaration = result.segments.at(-1);
    if (result.lookup.kind !== "resolved" || declaration?.kind !== kind || declaration.statementId !== expectedId) return null;
    return { reference: parsed.reference, range, declaration, terminalNamespace };
  };

  if (use.kind === "place") {
    const selected = sourcePlacementFor(compiled, use, useIndex, id);
    const placement = selected?.placement;
    if (!placement) return null;
    const targetSpan = use.payloadSpans.group;
    const group = targetSpan ? occurrenceAt(use.group, targetSpan) : null;
    const origin = attrAt("origin");
    if (group && origin) return null;
    const provePublicOrigin = (expectedReceiverId?: string) => {
      if (!origin || placement.origin.kind !== "point") return null;
      const { pointId } = placement.origin;
      const ref = parseDslAuthoredGeometryOperandReference(origin.raw);
      const member = ref?.postfix?.[0];
      if (!ref || ref.postfix?.length !== 1 || member?.kind !== "member" || member.optional) return null;
      const receiver = resolveSourceLexicalPath(namespace, useIndex, ref.path, { authoredRolePath: true });
      if (receiver.kind !== "resolved" || receiver.declaration.kind !== "moduleInstance" ||
          (expectedReceiverId !== undefined && receiver.declaration.statementId !== expectedReceiverId)) return null;
      const resolveDrawable = compiled.moduleGeometryRuntime?.resolveRootAuthoredDrawableMember;
      if (!resolveDrawable || resolveDrawable(useIndex, ref.path, member.name) !== pointId) return null;
      const range = { from: origin.range.from, to: origin.range.from + ref.pathRange.end };
      if (classifyDslCaretHit(range, caret, source.normalizedSource.length) === "none") return null;
      const site = prove(ref.pathText, range, receiver.declaration.statementId, "moduleInstance");
      return site ? { ...site, candidateProof: (path: DslReferencePath) =>
        resolveDrawable(useIndex, path, member.name) === pointId } : null;
    };
    const proveOrdinaryOrigin = () => {
      if (!origin || placement.origin.kind !== "point") return null;
      const pointIndex = map.byElementId.get(placement.origin.pointId)?.statementIndex;
      const pointId = pointIndex === undefined ? undefined : map.statementIdByStatementIndex?.get(pointIndex);
      const point = pointIndex === undefined ? undefined : compiled.sourceElementsByStatementIndex.get(pointIndex);
      if (!pointId || reverse.get(pointId) !== pointIndex || !point || !isPointElement(point) ||
          point.id !== placement.origin.pointId) return null;
      if (placement.geometrySetTarget) {
        const ref = parseDslAuthoredGeometryOperandReference(origin.raw);
        const member = ref?.postfix?.[0];
        if (ref && ref.postfix?.length === 1 && member?.kind === "member" && !member.optional) {
          const receiver = resolveSourceLexicalPath(namespace, useIndex, ref.path, { authoredRolePath: true });
          if (receiver.kind !== "resolved" || (receiver.declaration.kind !== "geometry" && receiver.declaration.kind !== "extract")) return null;
          const selected = resolveSourceGeneratedPart(namespace, receiver.declaration, member.name);
          if (selected.kind !== "resolved" || selected.declaration.statementId !== pointId) return null;
          const range = { from: origin.range.from + ref.pathRange.start, to: origin.range.from + ref.pathRange.end };
          if (classifyDslCaretHit(range, caret, source.normalizedSource.length) === "none") return null;
          const site = prove(ref.pathText, range, receiver.declaration.statementId, receiver.declaration.kind);
          return site ? { ...site, candidateProof: (path: DslReferencePath) => {
            const next = resolveSourceLexicalPath(namespace, useIndex, path, { authoredRolePath: true });
            if (next.kind !== "resolved") return false;
            const target = resolveSourceGeneratedPart(namespace, next.declaration, member.name);
            return target.kind === "resolved" && target.declaration.statementId === pointId;
          }} : null;
        }
      }
      return prove(origin.raw, origin.range, pointId, "geometry");
    };
    if(placement.geometrySetTarget){
      const targetId=placement.geometrySetTarget.statementId;
      if(group)return prove(group.raw,group.range,targetId,"geometrySet");
      return provePublicOrigin()??proveOrdinaryOrigin();
    }
    const instance = compiled.moduleMaterialization?.executionStatements.find(entry =>
      entry.runtimeElementId === placement.groupId && entry.type === "moduleInstance" && entry.instancePath.length === 1);
    if (instance) {
      const { sourceStatementId, sourceStatementIndex } = instance;
      if (reverse.get(sourceStatementId) !== sourceStatementIndex ||
          map.statementIdByStatementIndex?.get(sourceStatementIndex) !== sourceStatementId) return null;
      if (group) return prove(group.raw, group.range, sourceStatementId, "moduleInstance");
      if (!origin) return null;
      if (placement.origin.kind === "localOrigin") return prove(origin.raw, origin.range, sourceStatementId, "moduleInstance");
      return provePublicOrigin(sourceStatementId) ?? proveOrdinaryOrigin();
    }
    const groupIndex = map.byElementId.get(placement.groupId)?.statementIndex;
    const groupId = groupIndex === undefined ? undefined : map.statementIdByStatementIndex?.get(groupIndex);
    if (groupIndex === undefined || !groupId || reverse.get(groupId) !== groupIndex ||
        compiled.sourceElementsByStatementIndex.get(groupIndex)?.id !== placement.groupId) return null;
    if (group) return prove(group.raw, group.range, groupId, "group");
    if (!origin) return null;
    if (placement.origin.kind === "localOrigin") return prove(origin.raw, origin.range, groupId, "group");
    const publicOrigin = provePublicOrigin();
    if (publicOrigin) return publicOrigin;
    return proveOrdinaryOrigin();
  }

  if (map.byKey.get(`${use.kind}:${id}`)?.statementIndex !== useIndex) return null;
  const outputs: readonly (PrintOutput | SvgOutput)[] = use.kind === "print" ? doc.printOutputs : doc.svgOutputs;
  const output = orderedProductFor(outputs, reverse, useIndex, id);
  if (!output) return null;
  const selected = selectDslCaretTarget(output.layers.map(layer => ({
    layer, span: { from: layer.sourceSpan.start, to: layer.sourceSpan.end }
  })), caret, source.normalizedSource.length);
  const layout = attrAt("layout");
  if (layout && selected) return null;
  if (layout) {
    const index = reverse.get(output.layoutId);
    if (index === undefined || map.byKey.get(`layout:${output.layoutId}`)?.statementIndex !== index ||
        !orderedProductFor(doc.layouts, reverse, index, output.layoutId)) return null;
    return prove(layout.raw, layout.range, output.layoutId, "layout");
  }
  if (!selected || selected.layer.kind === "allByName" || selected.layer.scopeId === "builtin" ||
      selected.span.from < use.documentRange.from || selected.span.to > use.documentRange.to ||
      source.normalizedSource.slice(selected.span.from, selected.span.to) !== selected.layer.reference) return null;
  if (selected.layer.publicLayer) return publicOutputLayerSpellingSiteAt(
    source, compiled, useIndex, caret, selected.layer, selected.span.from);
  const layer = prove(selected.layer.reference, selected.span, selected.layer.identity, "layer");
  return layer?.declaration.name === selected.layer.name && layer.declaration.scopeId === selected.layer.scopeId ? layer : null;
};

/** The authored list is in the selected statement. Expanded runtimes are
 * not member ordinals, and are deliberately never read by this query. */
export const mirrorCopySpellingSiteAt = (
  source: SourceSnapshot, compiled: CompiledDslDocument, useIndex: number, caret: number
) => {
  const statement = compiled.statements[useIndex];
  const namespace = compiled.sourceLexicalNamespace;
  const map = compiled.statementMap;
  if (!compiled.document || !namespace || !map || statement?.kind !== "element" ||
      statement.type !== "symmetricCopyLine" || statement.construction !== "mirrorCopy" ||
      statement.sourceRevision !== source.sourceRevision || map.sourceRevision !== source.sourceRevision ||
      caret < statement.documentRange.from || caret > statement.documentRange.to) return null;
  const id = map.statementIdByStatementIndex?.get(useIndex);
  if (!id || map.statementIndexByStatementId?.get(id) !== useIndex) return null;
  const index = namespace.scopeIndex;
  const boundaryFor = (start: string | undefined) => {
    for (let scopeId = start; scopeId;) {
      const scope = index.scopes.get(scopeId);
      if (!scope) return null;
      if (scope.kind === "root" || scope.kind === "module") return scope;
      if (scope.kind !== "group" && scope.kind !== "extract" && !(compiled.namespaceTransition && scope.kind === "namespace")) return null;
      scopeId = scope.parentId ?? undefined;
    }
    return null;
  };
  const boundary = boundaryFor(index.scopeOfStatement.get(useIndex));
  if (!boundary) return null;
  const logical = compiled.spans.logicalStatementByRangeFrom.get(statement.documentRange.from);
  const valueSpan = statement.payloadSpans.baseLines;
  if (!logical || !valueSpan) return null;
  const members = structuredReferenceSource(statement, "baseLines", logical.logicalText, valueSpan)?.entries.map(item => item.leaf);
  if (!members) return null;
  const picks = members.flatMap(span => {
    const physical = exactPhysicalSpan(compiled.spans, statement, span);
    const range = physical?.segments[0];
    if (!range || physical?.sourceRevision !== source.sourceRevision || physical.segments.length !== 1 ||
        classifyDslCaretHit(range, caret, source.normalizedSource.length) === "none") return [];
    const raw = logical.logicalText.slice(span.start, span.end);
    return source.normalizedSource.slice(range.from, range.to) === raw ? [{ raw, span: range }] : [];
  });
  const selected = selectDslCaretTarget(picks, caret, source.normalizedSource.length);
  if (!selected) return null;
  const parsed = parseDslSourceReference(selected.raw);
  if (parsed.kind !== "valid" || parsed.reference.pathText !== selected.raw || parsed.reference.property !== null ||
      parsed.reference.occurrenceIndex !== null) return null;
  const resolved = resolveSourceLexicalPathSegments(namespace, useIndex, parsed.reference.path);
  const declaration = resolved.segments.at(-1);
  if (resolved.lookup.kind !== "resolved" || !declaration || boundaryFor(declaration.scopeId)?.id !== boundary.id) return null;
  if (declaration.kind !== "geometry" || declaration.statement.kind !== "element" ||
      declaration.statement.type === "symmetricCopyLine" ||
      !isModuleGeometryInterfaceAssignable(moduleGeometryInterfaceTypeOfElement(declaration.statement), "path")) return null;
  return { reference: parsed.reference, range: selected.span, declaration, terminalNamespace: undefined,
    closedScopeId: boundary.kind === "module" ? boundary.id : undefined };
};

export const ordinaryReferenceSpellingSiteAt = (
  source: SourceSnapshot, compiled: CompiledDslDocument, useIndex: number, caret: number
) => {
  const map = compiled.statementMap;
  const namespace = compiled.sourceLexicalNamespace;
  const use = compiled.statements[useIndex];
  if (!map || !namespace || map.sourceRevision !== source.sourceRevision ||
      !use || use.sourceRevision !== source.sourceRevision || use.documentRange.to < caret) return null;
  const logical = compiled.spans.logicalStatementByRangeFrom.get(use.documentRange.from);
  if (!logical) return null;
  const text = logical.logicalText;
  const semantic = compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis;
  const rootDocumentId = compiled.moduleRuntimeContext?.rootDocumentId ?? semantic?.documentId;
  if (compiled.moduleRuntimeContext && semantic?.documentId !== rootDocumentId) return null;
  const statementId = map.statementIdByStatementIndex?.get(useIndex);
  if (statementId !== undefined && map.statementIndexByStatementId?.get(statementId) !== useIndex) return null;
  const useId = map.elementIdByStatementIndex.get(useIndex);
  const offset = statementId ? pointOffsetSpellingSiteAt(compiled, use, useIndex, statementId, caret, rootDocumentId) : null;
  let operands: Operand[];
  if (offset) {
    if (use.kind === "element" && (!useId || compiled.sourceElementsByStatementIndex.get(useIndex)?.id !== useId ||
        map.byElementId.get(useId)?.statementIndex !== useIndex)) return null;
    operands = [{ span: offset.construction.from.span, slot: {
      role: "offsetBase", key: null, expected: "point", semantic: offset.construction.from, valueId: offset.valueId
    } }];
  } else if (use.kind === "element" && !use.extractPart) {
    const element = compiled.sourceElementsByStatementIndex.get(useIndex);
    if (!useId || element?.id !== useId || map.byElementId.get(useId)?.statementIndex !== useIndex) return null;
    operands = elementOperands(use, element, text);
  } else if (use.kind === "extract") {
    operands = namedOperands(compiled, use, useIndex);
  } else if (use.kind === "typedDeclaration") {
    const type = use.valueType?.kind;
    const initializer = semantic?.geometryValuesByStatementIndex.get(useIndex)?.initializer;
    if (!initializer || (type !== "point" && type !== "line" && type !== "path") ||
        text.slice(initializer.span.start, initializer.span.end) !== use.initializer) return null;
    operands = [{ span: initializer.span, slot: { role: "initializer", key: null, expected: type, semantic: initializer } }];
  } else {
    return null;
  }

  const candidates = operands.flatMap(operand => {
    const raw = text.slice(operand.span.start, operand.span.end);
    const authored = semantic?.stagedRootScalarReferenceRoles ? parseDslAuthoredGeometryOperandReference(raw) : null;
    const parsed = authored ? null : parseDslSourceReference(raw);
    const reference = authored ?? (parsed?.kind === "valid" ? parsed.reference : null);
    if (!reference || reference.occurrenceIndex !== null ||
        (semantic?.stagedRootScalarReferenceRoles && !authored && reference.property !== null)) return [];
    const relative = (span: DslSpan): DslSpan => ({
      start: operand.span.start + span.start, end: operand.span.start + span.end
    });
    const full = exactPhysicalSpan(compiled.spans, use, relative(reference.fullRange));
    const token = full?.segments[0];
    if (full?.sourceRevision !== source.sourceRevision || full.segments.length !== 1 || !token ||
        source.normalizedSource.slice(token.from, token.to) !== reference.source) return [];
    const member = authored?.postfix?.[0]?.kind === "member" ? authored.postfix[0] : null;
    return [{ ...operand, reference, span: token, pathSpan: relative(reference.pathRange),
      member: member ? { name: member.name, span: relative(member.nameRange) } : null }];
  });
  if (candidates.filter(candidate => candidate.span.from <= caret && caret <= candidate.span.to).length > 1) return null;
  const selected = selectDslCaretTarget(candidates, caret, source.normalizedSource.length);
  if (!selected) return null;
  const { reference, slot, pathSpan, member } = selected;
  const receiver = resolveSourceLexicalPath(namespace, useIndex, reference.path,
    member ? { authoredRolePath: true } : {});
  if (receiver.kind !== "resolved") return null;
  const lookup = member ? resolveSourceGeneratedPart(namespace, receiver.declaration, member.name) : receiver;
  // Module member paths have a separate proof owner; only named generated
  // parts can use the ordinary lexical receiver-spelling command.
  if (lookup.kind !== "resolved" || lookup.declaration.kind !== "geometry") return null;
  const declaration = lookup.declaration;
  const targetId = map.elementIdByStatementIndex.get(declaration.statementIndex);
  const target = compiled.sourceElementsByStatementIndex.get(declaration.statementIndex);
  const targetStatementId = map.statementIdByStatementIndex?.get(declaration.statementIndex);
  if (!targetId || target?.id !== targetId || map.byElementId.get(targetId)?.statementIndex !== declaration.statementIndex ||
      targetStatementId !== undefined && (targetStatementId !== declaration.statementId ||
        map.statementIndexByStatementId?.get(targetStatementId) !== declaration.statementIndex)) return null;
  const targetStatement = declaration.statement;
  if (targetStatement.kind !== "element" || target.type === "symmetricCopyLine") return null;
  const property = reference.property;
  const actual = moduleGeometryInterfaceTypeOfElement(targetStatement);
  const shape = property === null
    ? isPointElement(target) ? "point" : isLineLikeElement(target) ? actual : null
    : isDerivedPointKeyForGeometryCategory(targetStatement.category as Parameters<typeof isDerivedPointKeyForGeometryCategory>[0], property) &&
      isLineLikeElement(target) ? "point" : null;
  if (shape === null) return null;
  const semanticSites = statementId === undefined ? [] : semantic?.rootGeometryReferencesByStatementId.get(statementId) ?? [];
  const selectedNameSpan = member?.span ?? pathSpan;
  const exactSites = semanticSites.filter(site => site.parameterKey === slot.key &&
    (site.reference.nameSpan ?? site.span).start === selectedNameSpan.start &&
    (site.reference.nameSpan ?? site.span).end === selectedNameSpan.end);
  if (member && exactSites.length !== 1) return null;
  const roleMatches = (reference: ModuleGeometryReferenceSemantic) => {
    if (slot.role === "point") return reference.role === (property === null ? "pointReference" : "derivedPoint");
    if (slot.role === "endpoint") return reference.role === "lineEndpointReference";
    if (slot.role === "path") return reference.role === (slot.count === undefined ? "lineReference" : "lineReferenceList");
    return true;
  };
  if (exactSites.length > 1 || exactSites.some(site => site.runtimeOnly || !roleMatches(site.reference) ||
      !semanticIs(site.reference, declaration.statementIndex, declaration.statementId, property, rootDocumentId))) return null;
  if (slot.role === "point" &&
      (shape !== "point" || (property === null
        ? slot.anchor?.mode !== "reference" || slot.anchor.pointId !== targetId
        : slot.anchor?.mode !== "derived" || slot.anchor.elementId !== targetId || slot.anchor.pointKey !== property))) return null;
  if (slot.role === "endpoint" &&
      (property === null || !isLineEndpointPointKey(property) || slot.endpoint?.lineId !== targetId ||
       slot.endpoint.endpointKey !== property)) return null;
  if (slot.role === "path" && (property !== null || shape === "point" || slot.id !== targetId)) return null;
  if (slot.role === "materialized" && (!isModuleGeometryInterfaceAssignable(shape, slot.expected) || exactSites.length !== 1))
    return null;
  if (slot.role === "offsetBase") {
    if (shape !== "point" || !semanticIs(slot.semantic, declaration.statementIndex, declaration.statementId, property, rootDocumentId)) return null;
    const occurrence = geometryValueOccurrenceKey({ sourceStatementId: slot.valueId, instancePath: [] });
    const edges = compiled.typedDependencyGraph?.directByEndpointId.get(`geometry-value:${occurrence}`);
    if (!edges?.some(edge => !edge.reason && edge.kind === "geometry" && edge.from.kind === "geometry-value" &&
        edge.from.id === occurrence && edge.from.statementIndex === useIndex &&
        edge.to.kind === "geometry-stage" && edge.to.ownerId === targetId && finalStage(edge.to.stagePath))) return null;
  }
  if (slot.role === "initializer" && (!isModuleGeometryInterfaceAssignable(shape, slot.expected) ||
      !semanticIs(slot.semantic, declaration.statementIndex, declaration.statementId, property, rootDocumentId))) return null;
  if (slot.role === "named" && (!isModuleGeometryInterfaceAssignable(shape, slot.expected) ||
      !slot.proofs.every(proof => semanticIs(proof, declaration.statementIndex, declaration.statementId, property, rootDocumentId)))) return null;
  const geometryKind = actual === "point" ? "point" : "line";
  if (!sidecarAllows(compiled, useId, slot, targetId, property, geometryKind, exactSites.length === 1)) return null;
  const path = exactPhysicalSpan(compiled.spans, use, pathSpan);
  const range = path?.segments[0];
  if (path?.sourceRevision !== source.sourceRevision || path.segments.length !== 1 || !range ||
      source.normalizedSource.slice(range.from, range.to) !== reference.pathText) return null;
  return { declaration, targetId, reference, range, generatedMember: member?.name, receiver: receiver.declaration };
};

/** A geometry value is a source declaration and an occurrence, not the
 * drawable placed by a consumer such as `from(source: ...)`. */
export const immutableGeometryOperandSpellingSiteAt = (
  source: SourceSnapshot, compiled: CompiledDslDocument, useIndex: number, caret: number
) => {
  const use = compiled.statements[useIndex];
  const map = compiled.statementMap;
  const namespace = compiled.sourceLexicalNamespace;
  const semantic = compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis;
  const documentId = compiled.moduleRuntimeContext?.rootDocumentId ?? semantic?.documentId;
  if ((!use || (use.kind !== "element" && use.kind !== "typedDeclaration")) ||
      (use.kind === "element" && use.extractPart) || use.sourceRevision !== source.sourceRevision ||
      map?.sourceRevision !== source.sourceRevision || !namespace || !semantic?.stagedRootScalarReferenceRoles ||
      semantic.documentId !== documentId) return null;
  const useStatementId = map.statementIdByStatementIndex?.get(useIndex);
  if (!useStatementId || map.statementIndexByStatementId?.get(useStatementId) !== useIndex) return null;
  const pure = use.kind === "typedDeclaration"
    ? authoredGeometryValueReferenceAt(compiled, use, useIndex, useStatementId, caret, documentId) : null;
  const sites = semantic.rootGeometryReferencesByStatementId.get(useStatementId);
  if (!sites || (use.kind === "typedDeclaration" && !pure)) return null;
  const hits = sites.flatMap(site => {
    const target = site.reference.target;
    const span = site.reference.nameSpan;
    if (site.runtimeOnly || (use.kind === "element" ? !site.parameterKey : site.reference !== pure?.reference) ||
        site.reference.resolution !== "resolved" ||
        (target?.kind !== "geometryValue" && !(use.kind === "element" && target?.kind === "geometryCarry" && !target.pointKey && !target.stagePath?.length) &&
          !(pure && target?.kind === "sourceGeometry" && !target.pointKey)) ||
        !span || !sameSpan(span, site.span) || !sameSpan(span, site.reference.span)) return [];
    const physical = exactPhysicalSpan(compiled.spans, use, span);
    return physical?.sourceRevision === source.sourceRevision && physical.segments.length === 1
      ? [{ site, span: physical.segments[0]!, target, parameter: site.parameterKey }] : [];
  });
  const hit = selectDslCaretTarget(hits, caret, source.normalizedSource.length);
  if (!hit) return null;
  const { site, span: range, target, parameter } = hit;
  if (target.kind === "geometryCarry") {
    // The same direct immutable-geometry input role may read a carried value.
    // Compare the actual compiler-owned target with the individual authored
    // carry, rather than trying to find a drawable or synthetic value ID.
    if (use.kind !== "element" || !parameter ||
        (site.reference.role !== "pointReference" && site.reference.role !== "lineReference")) return null;
    const elementId = map.elementIdByStatementIndex.get(useIndex);
    if (!elementId || map.byElementId.get(elementId)?.statementIndex !== useIndex ||
        compiled.sourceElementsByStatementIndex.get(useIndex)?.id !== elementId) return null;
    const authoredInput = compiled.geometryInputTargetsByElementId?.get(elementId)?.get(parameter);
    const actualInput = compiled.moduleGeometryRuntime?.geometryInputTargetsByRuntimeElementId.get(elementId)?.get(parameter);
    const matches = (input: typeof authoredInput) => input && "kind" in input &&
      input.kind === "geometryCarry" && input.bindingId === target.bindingId &&
      input.geometryType === target.geometryKind && !input.pointKey && !input.stagePath?.length;
    if (!matches(authoredInput ?? actualInput) || (actualInput && !matches(actualInput))) return null;
    const raw = source.normalizedSource.slice(range.from, range.to);
    const parsed = parseDslSourceReference(raw);
    if (parsed.kind !== "valid" || raw !== parsed.reference.pathText || site.reference.source !== raw ||
        parsed.reference.property !== null || parsed.reference.occurrenceIndex !== null) return null;
    const lexical = resolveSourceLexicalPath(namespace, useIndex, parsed.reference.path);
    if (lexical.kind !== "resolved" || lexical.declaration.kind !== "carry" ||
        lexical.declaration.statementId !== target.statementId || lexical.declaration.statementIndex !== target.statementIndex ||
        bindingIdForStableStatementId(lexical.declaration.statementId) !== target.bindingId ||
        !sourceCarryClauseForDeclaration(lexical.declaration, map.statementIdByStatementIndex?.get(target.statementIndex))) return null;
    return { declaration: lexical.declaration, reference: parsed.reference, range, bindingProof: () => true };
  }
  if (target.kind === "geometryValue" && (target.ownerModuleDefinitionStatementId !== null ||
      target.ownerModuleDefinitionStatementIndex !== null)) return null;
  if (target.identity && (target.identity.documentId !== documentId || target.identity.localIdentity !== target.statementId)) return null;
  if (use.kind === "element") {
    if (target.kind !== "geometryValue") return null;
    const elementId = map.elementIdByStatementIndex.get(useIndex);
    if (!parameter || !elementId || map.byElementId.get(elementId)?.statementIndex !== useIndex ||
        compiled.sourceElementsByStatementIndex.get(useIndex)?.id !== elementId) return null;
    const authoredInput = compiled.geometryInputTargetsByElementId?.get(elementId)?.get(parameter);
    const actualInput = compiled.moduleGeometryRuntime?.geometryInputTargetsByRuntimeElementId.get(elementId)?.get(parameter);
    const isSameOccurrence = (input: typeof authoredInput) => input && "kind" in input && input.kind === "geometryValue" &&
      input.occurrence.sourceStatementId === target.statementId && input.occurrence.instancePath.length === 0 &&
      input.occurrence.mappedMemberIndex === undefined && input.occurrence.runtimeGeneration === undefined &&
      input.geometryType === target.declaredInterfaceType && input.pointKey === undefined;
    if (!isSameOccurrence(authoredInput ?? actualInput)) return null;
    if (actualInput && !isSameOccurrence(actualInput)) {
      const { target: leaf, pointKey } = unwrapModuleGeometrySourceTarget(target);
      if (leaf.kind !== "sourceGeometry" || !("kind" in actualInput) || actualInput.kind !== "drawable" ||
          map.elementIdByStatementIndex.get(leaf.statementIndex) !== actualInput.elementId ||
          map.statementIdByStatementIndex?.get(leaf.statementIndex) !== leaf.statementId ||
          (leaf.identity && (leaf.identity.documentId !== documentId || leaf.identity.localIdentity !== leaf.statementId)) ||
          (actualInput.pointKey ?? null) !== (pointKey ?? null) ||
          JSON.stringify(actualInput.stagePath ?? []) !== JSON.stringify(leaf.stagePath ?? [])) return null;
    }
  } else {
    const lowered = pure?.target;
    if (!lowered || lowered.kind === "geometryInputTarget") return null;
    const { target: leaf, pointKey } = unwrapModuleGeometrySourceTarget(target);
    const statement = compiled.statements[target.statementIndex];
    const expected = target.kind === "geometryValue" ? target.declaredInterfaceType :
      statement?.kind === "element" ? moduleGeometryInterfaceTypeOfElement(statement) : null;
    if (!expected || !isModuleGeometryInterfaceAssignable(lowered.geometryType, expected)) return null;
    if (leaf.kind === "sourceGeometry") {
      const drawable = map.elementIdByStatementIndex.get(leaf.statementIndex);
      if (!drawable || map.statementIdByStatementIndex?.get(leaf.statementIndex) !== leaf.statementId ||
          (leaf.identity && (leaf.identity.documentId !== documentId || leaf.identity.localIdentity !== leaf.statementId)) ||
          ((lowered.kind !== undefined && lowered.kind !== "drawable") ||
            lowered.statementId !== drawable || (lowered.pointKey ?? null) !== (pointKey ?? null) ||
            JSON.stringify(lowered.stagePath ?? []) !== JSON.stringify(leaf.stagePath ?? []))) return null;
    } else if (leaf.kind !== "geometryValue" || lowered.kind !== "geometryValue" ||
        lowered.occurrence.sourceStatementId !== leaf.statementId || lowered.occurrence.instancePath.length !== 0 ||
        lowered.occurrence.mappedMemberIndex !== undefined || lowered.occurrence.runtimeGeneration !== undefined) return null;
  }
  if (site.reference.role !== "pointReference" && site.reference.role !== "lineReference") return null;
  const value = semantic.geometryValuesByStatementIndex.get(target.statementIndex);
  if (target.kind === "geometryValue" && (!value || isInlineGeometryOperand(value) || value.statementId !== target.statementId ||
      semantic.geometryValuesByStatementId.get(target.statementId) !== value ||
      value.declaredInterfaceType !== target.declaredInterfaceType ||
      (value.identity && (value.identity.documentId !== documentId || value.identity.localIdentity !== value.statementId)) ||
      value.ownerModuleDefinitionStatementId !== null || value.ownerModuleDefinitionStatementIndex !== null)) return null;
  const raw = source.normalizedSource.slice(range.from, range.to);
  const parsed = parseDslSourceReference(raw);
  if (parsed.kind !== "valid" || raw !== parsed.reference.pathText || site.reference.source !== raw) return null;
  const reference = parsed.reference;
  const lexical = resolveSourceLexicalPath(namespace, useIndex, reference.path);
  if (lexical.kind !== "resolved" || lexical.declaration.kind !== (target.kind === "geometryValue" ? "typedDeclaration" : "geometry") ||
      lexical.declaration.statementId !== target.statementId || lexical.declaration.statementIndex !== target.statementIndex ||
      map.statementIndexByStatementId?.get(target.statementId) !== target.statementIndex ||
      map.statementIdByStatementIndex?.get(target.statementIndex) !== target.statementId) return null;
  return { declaration: lexical.declaration, reference, range, bindingProof: () => true };
};
