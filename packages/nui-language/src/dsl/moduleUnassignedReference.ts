import { authoredRecordImportsForAnalysis, documentRecordTypeIdentity } from "./recordSemanticAnalysis";
import { scanUnassignedScalarGeometryCall } from "./dslScalarGeometryUnassignedCall";
import { moduleAngleMarkerFor, moduleAnglePointOwnerFor } from "./moduleAngleUnassignedReference";
import { scalarTypesEqual } from "../scalars/types";
import { scanLabelTextTemplate } from "../scalars/textTemplateScan";
import { parseDslSourceReference } from "./dslReferenceTokens";
import { isModuleGeometryInterfaceAssignable, moduleGeometryInterfaceTypeOfElement } from "./moduleGeometryInterfaces";
import { resolveSourceLexicalPath } from "./sourceLexicalNamespaceIndex";
import type { DslModuleArgument, DslStatement, DslStructuredReferenceMarker, ParseDslResult } from "./dslTypes";
import type { ModuleGeometryPropertySourceTarget, ModuleGeometrySourceTarget, ModuleScalarExpressionSemantic, ModuleScalarSourceTarget } from "./moduleSemanticTypes";
import type { ModuleRuntimeContext, ModuleRuntimeDocument } from "./moduleRuntimeContext";
import { provenRootExampleBoundary } from "./exampleSourceProjection";
import { physicalSpanForLogicalRange } from "./logicalStatementSourceMap";
import { authoredReferenceSlotOwnerFor, extractUnassignedSlotsFor, isPrivateTextLabel, structuredReferenceMarkersFor, transformCopyUnassignedSlotsFor, unassignedReferenceForOrdinaryArgument, UNASSIGNED_GEOMETRY_REFERENCE_TOKEN } from "./dslUnassignedReference";

type ExampleDistanceOwner = {
  enclosingStatementId: string;
  fixedOperandStatementIds: Readonly<Record<number, string>>;
};

export type ModuleBezierAngleProof = {
  ownerStatementId: string;
  definitionId: string;
  parameterKey: "startHandleAngleDeg" | "endHandleAngleDeg";
  fixedPointIds: Readonly<Partial<Record<number, string>>>;
  allowedPointIds: readonly string[];
};

export type GraphUnassignedReferenceTarget = {
  label: string;
  logicalSpan: DslModuleArgument["valueSpan"];
  physicalSpan: NonNullable<DslModuleArgument["valuePhysicalSpan"]>;
  geometryInterface: "point" | "line" | "path";
  role: "geometry" | "endpoint";
  range: { from: number; to: number };
  phase?: "stageHeader" | "stagePoint";
  stageOrdinal?: number;
  structuredSlot?: { index: number; field?: "point" | "source" | "left" | "right" | "lengthReceiver" | "coordinateReceiver" | "coordinateAngle" | "coordinateDistance" | "bezierAngle"; name?: string };
  exampleInstanceIds?: readonly string[];
  /** The Source slot is owned by this top-level Example, not by an instantiated Module body. */
  authoredExampleStatementId?: string;
  /** This first Example-only slice uses whole ordinary geometry from that Example. */
  ordinaryExampleCandidatesOnly?: true;
  /** This anchor releases a Text label only after validating its runtime drawable. */
  textLabelAnchor?: true;
  /** Example distance accepts only ordinary points in one exact saved-graph owner. */
  exampleDistance?: ExampleDistanceOwner;
  /** Example pathDistance also proves the ordinary path and on-path candidates. */
  examplePathDistance?: ExampleDistanceOwner & { allowOpenPolyline: boolean };
  /** Shared literal Text: both exact Example calls read the same authored point. */
  sharedModuleTextAnchor?: true;
  coordinateReceiverProperty?: "x" | "y";
  coordinateAngleFixedPointId?: string;
  /** Whole coordinate-distance axis, scoped to ordinary points in the same authored owner. */
  coordinateDistanceFixedPointId?: string;
  moduleBezierAngle?: ModuleBezierAngleProof;
};

/**
 * The original graph may have incomplete-value diagnostics. Its current,
 * document-qualified callee and checked signature still own the authored slot;
 * this proof alone does not authorize materialization or candidate geometry.
 */
export const resolveModuleUnassignedArguments = (
  authored: ParseDslResult,
  context: ModuleRuntimeContext,
  statementIndex: number
) => {
  const { graph, analysis, rootDocumentId } = context;
  const root = context.documentFor(rootDocumentId);
  const source = graph.rootSource;
  if (!graph.valid || analysis.graph !== graph || graph.rootDocumentId !== rootDocumentId ||
      !root || root.source !== source || source.normalizedSource !== authored.sourceMap.source ||
      source.sourceRevision !== authored.sourceRevision) return [];
  const statement = authored.statements[statementIndex];
  if (!statement || statement.kind !== "moduleInstance" || root.statements[statementIndex] !== statement) return [];
  const statementId = root.statementIdByStatementIndex.get(statementIndex);
  if (!statementId) return [];
  const instance = root.moduleSemanticAnalysis.instancesByStatementId.get(statementId);
  if (!instance || instance.statementIndex !== statementIndex ||
      instance.identity?.documentId !== rootDocumentId || instance.identity.localIdentity !== statementId ||
      instance.calleeResolution !== "resolved") return [];
  const callerId = instance.callerModuleDefinitionStatementId;
  const exampleInstanceIds = callerId
    ? exampleInstancesForBodyStatement(authored, root, statement, statementId, callerId)
    : undefined;
  if (callerId && !exampleInstanceIds?.length) return [];
  const imported = instance.authoredCalleeImport;
  const callee = instance.callee;
  const definitionId = callee?.definitionIdentity;
  if (!definitionId) return [];
  const defining = context.documentFor(definitionId.documentId);
  const location = callee.definitionLocation;
  if (definitionId.documentId === rootDocumentId) {
    if (imported || defining !== root || location?.source.kind !== "root-current" ||
        location.source.documentId !== rootDocumentId || location.source.sourceRevision !== source.sourceRevision ||
        root.statementIdByStatementIndex.get(callee.definitionStatementIndex) !== definitionId.localIdentity ||
        root.statements[callee.definitionStatementIndex]?.kind !== "moduleDefinition") return [];
  } else if (!imported || defining?.source.kind !== "dependency-saved" || location?.source.kind !== "dependency-saved" ||
      location.source.documentId !== defining.source.documentId ||
      location.source.savedSourceFingerprint !== defining.source.savedSourceFingerprint ||
      graph.dependencyFingerprints.get(definitionId.documentId) !== defining.source.savedSourceFingerprint ||
      !graph.edges.some(edge => edge.status === "resolved" && edge.importerDocumentId === rootDocumentId &&
        edge.importIdentity.localIdentity === imported.statementId && edge.targetDocumentId === definitionId.documentId)) return [];
  const definition = context.definitionFor(definitionId);
  if (!definition || definition.statementId !== definitionId.localIdentity) return [];

  const counts = namedArgumentCounts(statement);
  return statement.arguments.flatMap((argument) => {
    if (!argument.label || counts.get(argument.label) !== 1 || argument.value !== UNASSIGNED_GEOMETRY_REFERENCE_TOKEN) return [];
    const matches = definition.parameters.filter(parameter => parameter.name === argument.label);
    const parameter = matches[0];
    const kind = parameter?.type?.kind;
    if (matches.length !== 1 || !parameter?.required || (kind !== "point" && kind !== "line" && kind !== "path")) return [];
    const physical = argument.valuePhysicalSpan;
    const range = physical?.segments[0];
    if (!range || physical.sourceRevision !== authored.sourceRevision || physical.segments.length !== 1 ||
        source.normalizedSource.slice(range.from, range.to) !== UNASSIGNED_GEOMETRY_REFERENCE_TOKEN) return [];
    return [{ argument, definitionId, parameterIndex: parameter.parameterIndex, label: argument.label,
      logicalSpan: argument.valueSpan, physicalSpan: physical, geometryInterface: kind, role: "geometry" as const, range, ...(exampleInstanceIds ? { exampleInstanceIds } : {}) }];
  });
};

const structuredGraphTargets = (
  authored: ParseDslResult,
  label: string,
  markers: readonly DslStructuredReferenceMarker[],
  exampleInstanceIds?: readonly string[]
): GraphUnassignedReferenceTarget[] => markers.flatMap(marker => {
  const physicalSpan = marker.physicalSpan;
  const range = physicalSpan.segments[0];
  if (physicalSpan.sourceRevision !== authored.sourceRevision || physicalSpan.segments.length !== 1 ||
      !range || authored.sourceMap.source.slice(range.from, range.to) !== UNASSIGNED_GEOMETRY_REFERENCE_TOKEN) return [];
  return [{ label, logicalSpan: marker.span, physicalSpan, geometryInterface: marker.geometryInterface,
    role: "geometry", range, structuredSlot: { index: marker.index, field: marker.field },
    ...(marker.coordinateReceiverProperty ? { coordinateReceiverProperty: marker.coordinateReceiverProperty } : {}),
    ...(exampleInstanceIds ? { exampleInstanceIds } : {}) }];
});

const hasLiteralTextAnchorMarker = (statement: Extract<DslStatement, { kind: "element" }>) => {
  const texts = statement.attrs.filter(attribute => attribute.key === "text");
  const anchors = statement.attrs.filter(attribute => attribute.key === "anchor");
  if (texts.length !== 1 || anchors.length !== 1 || anchors[0]?.value !== UNASSIGNED_GEOMETRY_REFERENCE_TOKEN) return false;
  const raw = texts[0]!.value;
  const literal = scanLabelTextTemplate(raw, { start: 0, end: raw.length });
  return literal && literal.kind !== "error" && !literal.concatenated &&
    literal.segments.every(segment => segment.kind === "literal");
};

const callsOfDefinition = (context: ModuleRuntimeContext, definitionId: string) =>
  context.analysis.instances.filter(instance => instance.callee?.definitionIdentity?.documentId === context.rootDocumentId &&
    instance.callee.definitionIdentity.localIdentity === definitionId);

/** All calls of this definition in the current graph must be the two direct
 * authored children of the one top-level Example, not just two matches in
 * the subset of visible Example calls. The definition-side scope is separate. */
const sharedTextAnchorExampleIds = (
  authored: ParseDslResult, context: ModuleRuntimeContext, root: ModuleRuntimeDocument,
  statement: Extract<DslStatement, { kind: "element" }>, index: number, directIds: readonly string[]
) => {
  if (directIds.length !== 2 || new Set(directIds).size !== 2 ||
      authored.statements[index] !== statement) return null;
  const owner = authoredReferenceSlotOwnerFor(authored.statements, statement);
  const groups = statement.enclosing;
  const inner = groups?.branch === "then" ? authored.statements[groups.statementIndex] : undefined;
  const outerIndex = inner?.enclosing?.branch === "then" ? inner.enclosing.statementIndex : undefined;
  const outer = outerIndex === undefined ? undefined : authored.statements[outerIndex];
  if (owner?.kind !== "module" || inner?.kind !== "group" || outer?.kind !== "group" ||
      outer.enclosing?.branch !== "then" || outer.enclosing.statementIndex !== owner.definitionIndex) return null;

  const example = provenRootExampleBoundary(authored)?.openerIndex;
  const definitionId = root.statementIdByStatementIndex.get(owner.definitionIndex);
  if (example === undefined || !definitionId) return null;
  const calls = callsOfDefinition(context, definitionId);
  if (calls.length !== 2 || calls.some(call => {
    const instance = root.statements[call.statementIndex];
    return call.identity?.documentId !== root.documentId || !directIds.includes(call.statementId) ||
      instance?.kind !== "moduleInstance" || instance.enclosing?.branch !== "then" ||
      instance.enclosing.statementIndex !== example;
  })) return null;

  return hasLiteralTextAnchorMarker(statement) ? directIds : null;
};

/** A whole angle call in a private Bézier field, in one exact static Group
 * occurrence. This is deliberately not a general scalar-expression marker. */
const moduleBezierAngleTargets = (
  authored: ParseDslResult, context: ModuleRuntimeContext, root: ModuleRuntimeDocument,
  statement: Extract<DslStatement, { kind: "element" }>, index: number, directIds: readonly string[]
): GraphUnassignedReferenceTarget[] => {
  const marker = UNASSIGNED_GEOMETRY_REFERENCE_TOKEN;
  const fields = statement.attrs.filter(a => (a.key === "startAngle" || a.key === "endAngle") && a.value.includes(marker));
  const field = fields[0];
  if (statement.category !== "curve" || statement.construction !== "bezier" || statement.extractPart ||
      !statement.nameSpan || fields.length !== 1 || !field || !/^angle\s*\(/u.test(field.value) ||
      statement.attrs.filter(a => a.key === field.key).length !== 1 ||
      statement.attrs.some(a => a !== field && a.value.includes(marker)) ||
      !context.graph.dependencyFingerprints.size || directIds.length !== 1) return [];
  const owner = authoredReferenceSlotOwnerFor(authored.statements, statement);
  if (owner?.kind !== "module") return [];
  let enclosing = statement.enclosing;
  let depth = 0;
  while (enclosing && enclosing.statementIndex !== owner.definitionIndex) {
    const group = authored.statements[enclosing.statementIndex];
    if (enclosing.branch !== "then" || group?.kind !== "group" || ++depth > 2) return [];
    enclosing = group.enclosing;
  }
  if (!depth || enclosing?.branch !== "then") return [];
  const definitionId = root.statementIdByStatementIndex.get(owner.definitionIndex);
  const ownerStatementId = root.statementIdByStatementIndex.get(index);
  const definition = definitionId && root.moduleSemanticAnalysis.definitionsByStatementId.get(definitionId);
  if (!definitionId || !ownerStatementId || !definition ||
      definition.identity?.documentId !== root.documentId || definition.identity.localIdentity !== definitionId ||
      !definition.bodyStatementIds.includes(ownerStatementId)) return [];
  const calls = callsOfDefinition(context, definitionId);
  const call = calls[0];
  const boundary = provenRootExampleBoundary(authored);
  const instance = call && authored.statements[call.statementIndex];
  if (!boundary || calls.length !== 1 || !call || call.statementId !== directIds[0] ||
      call.calleeResolution !== "resolved" || call.identity?.documentId !== root.documentId ||
      call.identity.localIdentity !== call.statementId || root.statementIdByStatementIndex.get(call.statementIndex) !== call.statementId ||
      instance?.kind !== "moduleInstance" || instance.enclosing?.branch !== "then" ||
      instance.enclosing.statementIndex !== boundary.openerIndex) return [];
  const operands = scanUnassignedScalarGeometryCall(field.value);
  if (!operands || operands.length !== 2 || operands.some(o => o.geometryInterface !== "point")) return [];
  const pointOwners = moduleAnglePointOwnerFor(authored, root, index, definition.bodyStatementIds, true);
  if (!pointOwners) return [];
  const fixedPointIds: Partial<Record<number, string>> = {};
  const markers: DslStructuredReferenceMarker[] = [];
  const logical = authored.logicalStatementByRangeFrom.get(statement.documentRange.from);
  if (!logical) return [];
  for (const { arg, ordinal } of operands) {
    if (arg.value !== marker) {
      const parsed = parseDslSourceReference(arg.value);
      if (parsed.kind !== "valid" || parsed.reference.property !== null || parsed.reference.occurrenceIndex !== null ||
          parsed.reference.postfix?.length) return [];
      const id = pointOwners.exactPoint(parsed.reference.path);
      if (!id) return [];
      fixedPointIds[ordinal] = id;
      continue;
    }
    const span = { start: field.valueStart + arg.valueSpan.start, end: field.valueStart + arg.valueSpan.end };
    const physicalSpan = physicalSpanForLogicalRange(authored.sourceMap, logical, span);
    if (!physicalSpan) return [];
    markers.push({ field: "bezierAngle", index: ordinal, geometryInterface: "point", span, physicalSpan });
  }
  if (!markers.length) return [];
  const { allowedPointIds } = pointOwners;
  const proof: ModuleBezierAngleProof = { ownerStatementId, definitionId, fixedPointIds, allowedPointIds,
    parameterKey: field.key === "startAngle" ? "startHandleAngleDeg" : "endHandleAngleDeg" };
  const targets = structuredGraphTargets(authored, field.key, markers, directIds);
  return targets.length === markers.length ? targets.map(slot => ({ ...slot, moduleBezierAngle: proof })) : [];
};

/** Resolve private authored drawable slots for an exact same-file Example.
 * Only ordinary geometry slots can also use a unique static Group occurrence. */
export const resolveExampleModuleUnassignedReferences = (
  authored: ParseDslResult, context: ModuleRuntimeContext, statementIndex: number
): GraphUnassignedReferenceTarget[] => {
  const root = context.documentFor(context.rootDocumentId);
  const statement = authored.statements[statementIndex];
  if (!context.graph.valid || context.analysis.graph !== context.graph || !root || root.source !== context.graph.rootSource ||
      authored.sourceRevision !== context.graph.rootSource.sourceRevision || authored.sourceMap !== context.graph.nodes.get(context.rootDocumentId)?.artifact.parsed.sourceMap ||
      statement?.kind !== "element" || statement.exported || root.statements[statementIndex] !== statement) return [];
  const statementId = root.statementIdByStatementIndex.get(statementIndex);
  const directIds = statementId ? exampleInstancesForBodyStatement(authored, root, statement, statementId) : [];
  if (statement.category === "curve" && statement.construction === "bezier" &&
      statement.attrs.some(a => (a.key === "startAngle" || a.key === "endAngle") && a.value.includes(UNASSIGNED_GEOMETRY_REFERENCE_TOKEN))) {
    return moduleBezierAngleTargets(authored, context, root, statement, statementIndex, directIds);
  }
  const text = isPrivateTextLabel(statement);
  const exampleInstanceIds = directIds.length || text || !statementId ? directIds
    : exampleInstancesForBodyStatement(authored, root, statement, statementId, undefined, "unique-grouped");
  const owner = text && hasLiteralTextAnchorMarker(statement) ? authoredReferenceSlotOwnerFor(authored.statements, statement) : null;
  const definitionId = owner?.kind === "module" ? root.statementIdByStatementIndex.get(owner.definitionIndex) : undefined;
  // Do not mistake one direct occurrence plus an unadmitted grouped/formal
  // call for the previously supported truly single-instance literal Text.
  const extraCalls = definitionId !== undefined && callsOfDefinition(context, definitionId).length !== 1;
  const needsSharedProof = text && (exampleInstanceIds.length !== 1 || extraCalls);
  const shared = needsSharedProof
    ? sharedTextAnchorExampleIds(authored, context, root, statement, statementIndex, directIds) : null;
  if (!exampleInstanceIds.length || (needsSharedProof && !shared)) return [];
  const grouped = !directIds.length;
  const textAttribute = text ? statement.attrs.find(attribute => attribute.key === "text") : undefined;
  const measured = text && provesTextMeasurement(authored, root, statementIndex, textAttribute);
  let groupedHasStructuredSlot = false;
  const targets = statement.attrs.flatMap((attribute): GraphUnassignedReferenceTarget[] => {
    const logical = authored.logicalStatementByRangeFrom.get(statement.documentRange.from);
    const structured = logical && structuredReferenceMarkersFor(statement, attribute,
      span => physicalSpanForLogicalRange(authored.sourceMap, logical, span));
    if (structured?.length) {
      groupedHasStructuredSlot = grouped;
      return !grouped && (!text || measured)
        ? structuredGraphTargets(authored, attribute.key, structured, exampleInstanceIds) : [];
    }
    const marker = unassignedReferenceForOrdinaryArgument(statement, attribute);
    const physicalSpan = attribute.physicalSpan;
    const range = physicalSpan?.segments[0];
    if (!marker || !physicalSpan || physicalSpan.sourceRevision !== authored.sourceRevision ||
        physicalSpan.segments.length !== 1 || !range ||
        authored.sourceMap.source.slice(range.from, range.to) !== UNASSIGNED_GEOMETRY_REFERENCE_TOKEN) return [];
    return [{ label: attribute.key, logicalSpan: { start: attribute.valueStart, end: attribute.valueEnd },
      physicalSpan, geometryInterface: marker.geometryInterface, role: marker.role, range,
      exampleInstanceIds, ...(text && attribute.key === "anchor" ? { textLabelAnchor: true as const } : {}) }];
  });
  if (shared) {
    const target = targets.length === 1 ? targets[0] : undefined;
    return target?.textLabelAnchor && target.geometryInterface === "point" && target.role === "geometry" && !target.structuredSlot
      ? [{ ...target, sharedModuleTextAnchor: true }] : [];
  }
  return grouped && (groupedHasStructuredSlot || targets.length !== 1) ? [] : targets;
};

const exampleInstancesForBodyStatement = (
  authored: ParseDslResult, root: ModuleRuntimeDocument, statement: DslStatement, statementId: string,
  expectedDefinitionId?: string, occurrenceScope: "direct" | "unique-grouped" = "direct"
) => {
  const scope = authoredReferenceSlotOwnerFor(authored.statements, statement);
  if (scope?.kind !== "module") return [];
  const ownerId = root.statementIdByStatementIndex.get(scope.definitionIndex);
  if (expectedDefinitionId && expectedDefinitionId !== ownerId) return [];
  const definition = ownerId && root.moduleSemanticAnalysis.definitionsByStatementId.get(ownerId);
  if (!definition || definition.identity?.documentId !== root.documentId ||
      !definition.bodyStatementIds.includes(statementId)) return [];
  const calls = root.moduleSemanticAnalysis.instances.filter(instance =>
    instance.callee?.definitionIdentity?.documentId === root.documentId &&
    instance.callee.definitionIdentity.localIdentity === ownerId);
  const exampleIndex = occurrenceScope === "unique-grouped" ? provenRootExampleBoundary(authored)?.openerIndex : undefined;
  if (occurrenceScope === "unique-grouped" && (exampleIndex === undefined || calls.length !== 1)) return [];
  return calls.flatMap(instance => {
    const source = authored.statements[instance.statementIndex];
    if (instance.identity?.documentId !== root.documentId || instance.identity.localIdentity !== instance.statementId ||
        instance.calleeResolution !== "resolved" || source?.kind !== "moduleInstance" ||
        root.statements[instance.statementIndex] !== source ||
        root.statementIdByStatementIndex.get(instance.statementIndex) !== instance.statementId) return [];
    if (occurrenceScope === "direct") return source.enclosing &&
      authored.statements[source.enclosing.statementIndex]?.kind === "example" ? [instance.statementId] : [];
    let cursor = source.enclosing;
    if (!cursor || authored.statements[cursor.statementIndex]?.kind !== "group") return [];
    while (cursor?.branch === "then") {
      if (cursor.statementIndex === exampleIndex) return [instance.statementId];
      const ancestor: DslStatement | undefined = authored.statements[cursor.statementIndex];
      if (ancestor?.kind !== "group" || root.statements[cursor.statementIndex] !== ancestor ||
          !root.statementIdByStatementIndex.has(cursor.statementIndex)) break;
      cursor = ancestor.enclosing;
    }
    return [];
  });
};

const provesTextMeasurement = (authored: ParseDslResult, root: ModuleRuntimeDocument, index: number,
  text: Extract<DslStatement, { kind: "element" }>["attrs"][number] | undefined
) => {
  if (!text) return false;
  const scan = scanLabelTextTemplate(text.value, { start: 0, end: text.value.length });
  if (!scan || scan.kind === "error" || scan.concatenated) return false;
  let count = 0;
  for (const segment of scan.segments) {
    if (segment.kind !== "hole") continue;
    count++;
    const content = text.value.slice(segment.contentSpan.start, segment.contentSpan.end);
    if (content === `${UNASSIGNED_GEOMETRY_REFERENCE_TOKEN}#length`) continue;
    const suffix = "#length";
    if (!content.endsWith(suffix)) return false;
    const parsed = parseDslSourceReference(content.slice(0, -suffix.length));
    if (parsed.kind !== "valid" || parsed.reference.property !== null ||
        parsed.reference.occurrenceIndex !== null || parsed.reference.path.absolute ||
        parsed.reference.path.segments.length !== 1) return false;
    const lookup = resolveSourceLexicalPath(root.sourceLexicalNamespace, index, parsed.reference.path);
    if (lookup.kind !== "resolved" || lookup.declaration.kind !== "geometry" ||
        !isModuleGeometryInterfaceAssignable(moduleGeometryInterfaceTypeOfElement(authored.statements[lookup.declaration.statementIndex]), "path")) return false;
  }
  return count > 0;
};

const resolveOrdinaryGraphUnassignedReferences = (
  authored: ParseDslResult, context: ModuleRuntimeContext, index: number
): GraphUnassignedReferenceTarget[] => {
  const root = context.documentFor(context.rootDocumentId);
  const statement = authored.statements[index];
  if (!root || root.source !== context.graph.rootSource || !context.graph.valid || context.analysis.graph !== context.graph ||
      context.graph.rootSource.sourceRevision !== authored.sourceRevision ||
      context.graph.nodes.get(context.rootDocumentId)?.artifact.parsed.sourceMap !== authored.sourceMap ||
      statement?.kind !== "element" || root.statements[index] !== statement) return [];
  const lengthAttribute = statement.attrs.find(attribute =>
    attribute.structuredReferenceMarkers?.some(marker => marker.field === "lengthReceiver"));
  const anchor = isPrivateTextLabel(statement)
    ? statement.attrs.find(attribute => attribute.key === "anchor" && attribute.unassignedReference?.geometryInterface === "point")
    : undefined;
  const text = lengthAttribute ?? (anchor && statement.attrs.find(attribute => attribute.key === "text"));
  const measured = provesTextMeasurement(authored, root, index, text);
  if (lengthAttribute && (!measured || statement.attrs.some(attribute => attribute.unassignedReference && attribute !== anchor))) return [];
  return statement.attrs.flatMap(attribute => {
    if (attribute.structuredReferenceMarkers?.length)
      return structuredGraphTargets(authored, attribute.key, attribute.structuredReferenceMarkers);
    const marker = attribute.unassignedReference;
    const physicalSpan = attribute.physicalSpan;
    const range = physicalSpan?.segments[0];
    if (!marker || !physicalSpan || physicalSpan.sourceRevision !== authored.sourceRevision || physicalSpan.segments.length !== 1 ||
        !range || authored.sourceMap.source.slice(range.from, range.to) !== UNASSIGNED_GEOMETRY_REFERENCE_TOKEN) return [];
    return [{ label: attribute.key, logicalSpan: { start: attribute.valueStart, end: attribute.valueEnd },
      physicalSpan, geometryInterface: marker.geometryInterface, role: marker.role, range,
      ...((measured || statement.enclosing) && attribute === anchor ? { textLabelAnchor: true as const } : {}) }];
  });
};

const resolveExtractHeadUnassignedReferences = (
  authored: ParseDslResult, context: ModuleRuntimeContext, index: number
): GraphUnassignedReferenceTarget[] => {
  const root = context.documentFor(context.rootDocumentId);
  if (!root || root.source !== context.graph.rootSource || !context.graph.valid || context.analysis.graph !== context.graph ||
      context.graph.rootSource.sourceRevision !== authored.sourceRevision ||
      context.graph.nodes.get(context.rootDocumentId)?.artifact.parsed.sourceMap !== authored.sourceMap ||
      root.statements[index] !== authored.statements[index] || !root.statementIdByStatementIndex.has(index)) return [];
  const head = authored.statements[index];
  if (head?.kind !== "extract") return [];
  const slots = head.declaration === "extract"
    ? extractUnassignedSlotsFor(authored, index) : transformCopyUnassignedSlotsFor(authored, index);
  if (!slots.length) return [];
  const scope = authoredReferenceSlotOwnerFor(authored.statements, head);
  if (scope?.kind === "file" || scope?.kind === "example") return slots;
  const ownerId = root.statementIdByStatementIndex.get(index);
  if (scope?.kind !== "module" || !ownerId) return [];
  const exampleInstanceIds = exampleInstancesForBodyStatement(authored, root, head, ownerId);
  return exampleInstanceIds.length === 1 ? slots.map(slot => ({ ...slot, exampleInstanceIds })) : [];
};

/** An Example end needs a proven fixed point in its authoring scope and
 * a separately used root import. The marker schema alone proves neither. */
const exampleSegmentEndIsProven = (
  authored: ParseDslResult, context: ModuleRuntimeContext, root: ModuleRuntimeDocument,
  index: number, exampleIndex: number
): boolean => {
  const statement = root.statements[index];
  const parent = statement?.enclosing;
  if (parent?.branch !== "then" || authored.unassignedReferenceStatementIndexes?.length ||
      context.graph.dependencyFingerprints.size !== 1) return false;
  let cursor = parent;
  let groups = 0;
  while (cursor.statementIndex !== exampleIndex) {
    const group = root.statements[cursor.statementIndex];
    if (group?.kind !== "group" || group !== authored.statements[cursor.statementIndex] ||
        !root.statementIdByStatementIndex.has(cursor.statementIndex) ||
        group.enclosing?.branch !== "then" || ++groups > 2) return false;
    cursor = group.enclosing;
  }
  const usedSavedModule = root.moduleSemanticAnalysis.instances.some(instance => {
    const callee = instance.callee?.definitionIdentity;
    const alias = instance.authoredCalleeImport;
    const declaration = root.statements[instance.statementIndex];
    return declaration?.kind === "moduleInstance" && !declaration.enclosing &&
      instance.calleeResolution === "resolved" && instance.identity?.documentId === root.documentId &&
      callee && alias && callee.documentId !== root.documentId && context.graph.dependencyFingerprints.has(callee.documentId) &&
      context.graph.edges.some(edge => edge.status === "resolved" && edge.importerDocumentId === root.documentId &&
        edge.targetDocumentId === callee.documentId && edge.importIdentity.localIdentity === alias.statementId);
  });
  if (!usedSavedModule) return false;
  const fixedSites = authoredExampleGeometrySites(authored, root, index)?.filter(({ site }) => site.parameterKey === "startPoint");
  const fixed = fixedSites?.length === 1 ? fixedSites[0]?.site.reference : undefined;
  const target = fixed?.target;
  if (fixed?.resolution !== "resolved" || fixed.role !== "pointReference" ||
      fixed.expectedGeometryKind !== "point" || target?.kind !== "sourceGeometry" ||
      target.identity?.documentId !== root.documentId ||
      target.identity.localIdentity !== target.statementId || target.pointKey ||
      target.stagePath?.length !== 1 || target.stagePath[0] !== "final" ||
      root.statementIdByStatementIndex.get(target.statementIndex) !== target.statementId) return false;
  const node = root.statements[target.statementIndex];
  if (node?.kind !== "element" || node.category !== "point" || node.construction !== "coordinate" ||
      node.exported || node.extractPart || node.enclosing?.branch !== "then" || node.enclosing.statementIndex !== parent.statementIndex) return false;
  return (["x", "y"] as const).every(key => {
    const values = node.attrs.filter(attr => attr.key === key);
    const value = values.length === 1 ? values[0]?.value.trim() : undefined;
    return value !== undefined && /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(value) && Number.isFinite(Number(value));
  });
};

/** Recognize the end value only at the graph-owned boundary. A source
 * parser cannot tell whether the saved Module is used or start is resolved;
 * marking at parse time changes ordinary invalid-reference errors. */
const resolveExampleSegmentEnd = (
  authored: ParseDslResult, context: ModuleRuntimeContext, index: number,
  statement: Extract<DslStatement, { kind: "element" }>
): GraphUnassignedReferenceTarget[] => {
  if (statement.category !== "line" || statement.construction !== "segment" ||
      statement.exported || statement.extractPart) return [];
  const owner = authoredReferenceSlotOwnerFor(authored.statements, statement);
  const root = context.documentFor(context.rootDocumentId);
  const source = context.graph.rootSource;
  if (owner?.kind !== "example" || !root || root.statements[index] !== statement ||
      root.source !== source || !context.graph.valid || context.analysis.graph !== context.graph ||
      source.sourceRevision !== authored.sourceRevision ||
      context.graph.nodes.get(context.rootDocumentId)?.artifact.parsed.sourceMap !== authored.sourceMap ||
      root.moduleSemanticAnalysis.definitions.some(definition => definition.identity?.documentId === root.documentId) ||
      !exampleSegmentEndIsProven(authored, context, root, index, owner.exampleIndex)) return [];
  const holes = statement.attrs.filter(attribute => attribute.value.includes(UNASSIGNED_GEOMETRY_REFERENCE_TOKEN));
  const attribute = holes.length === 1 && holes[0]?.key === "end" ? holes[0] : undefined;
  const marker = attribute && unassignedReferenceForOrdinaryArgument(statement, attribute);
  const physicalSpan = attribute?.physicalSpan;
  const range = physicalSpan?.segments[0];
  if (!attribute || marker?.geometryInterface !== "point" || marker.role !== "geometry" ||
      physicalSpan?.sourceRevision !== authored.sourceRevision || physicalSpan.segments.length !== 1 || !range ||
      source.normalizedSource.slice(range.from, range.to) !== UNASSIGNED_GEOMETRY_REFERENCE_TOKEN) return [];
  return [{ label: "end", logicalSpan: { start: attribute.valueStart, end: attribute.valueEnd },
    physicalSpan, range, geometryInterface: "point", role: "geometry" }];
};

/** Only whole paths declared as an ordinary line in the Example are eligible.
 * Open/closed status is subsequently checked on the exact evaluated geometry. */
export const isOrdinaryExampleDistancePath = (statement: DslStatement, allowOpenPolyline: boolean): boolean =>
  statement.kind === "element" && statement.category === "line" &&
  (statement.construction === "segment" || (allowOpenPolyline && statement.construction === "polyline"));

/** Prove a single point distance or named pathDistance slot in a private Example const. This
 * is an editor-only Graph admission, not a general parser marker. */
export const exampleScalarDistanceSlotFor = (
  authored: ParseDslResult, context: ModuleRuntimeContext, index: number
): GraphUnassignedReferenceTarget | undefined => {
  const { graph, rootDocumentId } = context;
  const root = context.documentFor(rootDocumentId);
  const statement = authored.statements[index];
  if (!root || !graph.valid || context.analysis.graph !== graph || root.source !== graph.rootSource ||
      root.source.kind !== "root-current" || root.source.sourceRevision !== authored.sourceRevision ||
      root.source.normalizedSource !== authored.sourceMap.source || root.statements !== authored.statements ||
      statement?.kind !== "typedDeclaration" || statement.exported || statement.valueType?.kind !== "number" ||
      statement.enclosing?.branch !== "then" || !statement.initializer.includes(UNASSIGNED_GEOMETRY_REFERENCE_TOKEN)) return;
  const distanceOperands = scanUnassignedScalarGeometryCall(statement.initializer, "distance");
  const operands = distanceOperands ?? scanUnassignedScalarGeometryCall(statement.initializer);
  if (operands?.length !== (distanceOperands ? 2 : 3) ||
      distanceOperands?.some(operand => operand.geometryInterface !== "point")) return;
  const holes = operands.filter(operand => operand.arg.value === UNASSIGNED_GEOMETRY_REFERENCE_TOKEN);
  const missing = holes[0];
  if (holes.length !== 1 || !missing || (!distanceOperands && !missing.arg.key)) return;

  const exampleIndex = provenRootExampleBoundary(authored)?.openerIndex;
  if (exampleIndex === undefined) return;
  const exampleId = root.statementIdByStatementIndex.get(exampleIndex);
  const ownerIndex = statement.enclosing.statementIndex;
  const ownerId = root.statementIdByStatementIndex.get(ownerIndex);
  const scopes = root.sourceLexicalNamespace.scopeIndex;
  const ownerScope = scopes.scopeOfStatement.get(index);
  if (!exampleId || !ownerId || !ownerScope) return;

  // Follow only authored static Groups and verify each lexical parent against
  // the source opener. Dynamic occurrences do not share an editable owner.
  let openerIndex = ownerIndex;
  let scopeId = ownerScope;
  for (let depth = 0; ; depth++) {
    const opener = authored.statements[openerIndex];
    const scope = scopes.scopes.get(scopeId);
    if (scope?.openingStatementIndex !== openerIndex) return;
    if (openerIndex === exampleIndex) {
      if (scope.kind !== "example" || scope.id !== `example:${exampleId}` || scope.parentId !== scopes.rootScopeId) return;
      break;
    }
    if (depth === 2 || opener?.kind !== "group" || opener.enclosing?.branch !== "then" ||
        scope.kind !== "group" || !scope.parentId ||
        scope.id !== `group:${root.statementIdByStatementIndex.get(openerIndex)}`) return;
    openerIndex = opener.enclosing.statementIndex;
    scopeId = scope.parentId;
  }

  const isActualImportUse = (use: DslStatement): boolean => {
    let enclosing = use.enclosing;
    if (!enclosing) return true;
    while (enclosing?.branch === "then") {
      if (enclosing.statementIndex === exampleIndex) return true;
      const group: DslStatement | undefined = authored.statements[enclosing.statementIndex];
      if (group?.kind !== "group") return false;
      enclosing = group.enclosing;
    }
    return false;
  };
  const savedAliasTarget = (importId: string) => {
    const edge = graph.edges.find(edge => edge.status === "resolved" && edge.importerDocumentId === rootDocumentId &&
      edge.importIdentity.documentId === rootDocumentId && edge.importIdentity.localIdentity === importId);
    const target = edge?.targetDocumentId;
    return target && graph.dependencyFingerprints.has(target) ? target : undefined;
  };
  const savedPublication = (importId: string, memberName: string) => {
    const target = savedAliasTarget(importId);
    const member = target && graph.nodes.get(target)?.publicApi.publicEntriesByName.get(memberName);
    return member && graph.dependencyFingerprints.has(member.identity.documentId) ? member : undefined;
  };
  const exactImportUse = (statement: DslStatement, importIndex: number, importId: string, memberName: string,
    span: {start: number; end: number}, spelling: string) => {
    const directive = authored.statements[importIndex];
    if (directive?.kind !== "import" || root.statementIdByStatementIndex.get(importIndex) !== importId) return false;
    const logical = authored.logicalStatementByRangeFrom.get(statement.documentRange.from);
    const expectedName = `${directive.alias}::${memberName}`;
    return logical?.logicalText.slice(span.start, span.end) === spelling &&
      (spelling === expectedName || spelling === `::${expectedName}`);
  };
  const usedSavedImport = root.moduleSemanticAnalysis.instances.some(instance => {
    const call = root.statements[instance.statementIndex];
    const defining = instance.callee?.definitionIdentity;
    const alias = instance.authoredCalleeImport;
    if (call?.kind !== "moduleInstance" || !isActualImportUse(call) || instance.calleeResolution !== "resolved" ||
        instance.identity?.documentId !== rootDocumentId || instance.identity.localIdentity !== instance.statementId ||
        root.statementIdByStatementIndex.get(instance.statementIndex) !== instance.statementId ||
        !defining || !alias) return false;
    if (!distanceOperands) return savedAliasTarget(alias.statementId) === defining.documentId;
    if (!exactImportUse(call, alias.statementIndex, alias.statementId, alias.memberName, alias.span, call.moduleName)) return false;
    const member = savedPublication(alias.statementId, alias.memberName);
    return member?.family === "module" && member.identity.documentId === defining.documentId &&
      member.identity.localIdentity === defining.localIdentity;
  });
  const records = distanceOperands ? root.sourceLexicalNamespace.recordSemanticAnalysis : undefined;
  const usedSavedRecord = !usedSavedImport && records && authoredRecordImportsForAnalysis(records).some(row => {
    const declaration = authored.statements[row.statementIndex];
    if (row.ownerIndex !== null || declaration?.kind !== "typedDeclaration" || !isActualImportUse(declaration) ||
        root.statementIdByStatementIndex.get(row.statementIndex) !== row.statementId ||
        !exactImportUse(declaration, row.importStatementIndex, row.importStatementId, row.memberName, row.span, row.name)) return false;
    const member = savedPublication(row.importStatementId, row.memberName);
    return member?.family === "record" &&
      documentRecordTypeIdentity(member.identity.documentId, member.identity.localIdentity) === row.nominalIdentity;
  });
  if (!usedSavedImport && !usedSavedRecord) return;

  const allowOpenPolyline = root.moduleSemanticAnalysis.definitions.some(definition =>
    definition.identity?.documentId === rootDocumentId &&
    root.statementIdByStatementIndex.get(definition.statementIndex) === definition.statementId);
  const fixedOperandStatementIds: Record<number, string> = {};
  for (const fixed of operands) {
    if (fixed === missing) continue;
    const reference = parseDslSourceReference(fixed.arg.value);
    if (reference.kind !== "valid" || reference.reference.path.absolute || reference.reference.path.moduleBody ||
        reference.reference.path.segments.length !== 1 || reference.reference.property !== null ||
        reference.reference.occurrenceIndex !== null || reference.reference.postfix?.length) return;
    const resolved = resolveSourceLexicalPath(root.sourceLexicalNamespace, index, reference.reference.path);
    if (resolved.kind !== "resolved" || resolved.declaration.kind !== "geometry" ||
        resolved.declaration.scopeId !== ownerScope) return;
    const operand = resolved.declaration.statement;
    if (operand.kind !== "element" ||
        (fixed.geometryInterface === "point" ? operand.category !== "point" : !isOrdinaryExampleDistancePath(operand, allowOpenPolyline)) ||
        operand.extractPart || operand.exported || operand.enclosing?.branch !== "then" ||
        operand.enclosing.statementIndex !== ownerIndex ||
        root.statementIdByStatementIndex.get(resolved.declaration.statementIndex) !== resolved.declaration.statementId) return;
    fixedOperandStatementIds[fixed.ordinal] = resolved.declaration.statementId;
  }

  const initializer = statement.payloadSpans?.initializer;
  const logical = authored.logicalStatementByRangeFrom.get(statement.documentRange.from);
  if (!initializer || !logical) return;
  const { start, end } = missing.arg.valueSpan;
  const logicalSpan = { start: initializer.start + start, end: initializer.start + end };
  const physicalSpan = physicalSpanForLogicalRange(authored.sourceMap, logical, logicalSpan);
  const range = physicalSpan?.segments[0];
  if (!physicalSpan || physicalSpan.sourceRevision !== authored.sourceRevision || physicalSpan.segments.length !== 1 ||
      !range || root.source.normalizedSource.slice(range.from, range.to) !== UNASSIGNED_GEOMETRY_REFERENCE_TOKEN) return;
  return {
    label: missing.arg.key ?? `distance ${missing.ordinal + 1}`, logicalSpan, physicalSpan, range, geometryInterface: missing.geometryInterface, role: "geometry",
    structuredSlot: { index: missing.ordinal }, authoredExampleStatementId: exampleId, ordinaryExampleCandidatesOnly: true,
    ...(distanceOperands ? { exampleDistance: { enclosingStatementId: ownerId, fixedOperandStatementIds } } :
      { examplePathDistance: { enclosingStatementId: ownerId, allowOpenPolyline, fixedOperandStatementIds } })
  };
};

/** One fixed ordinary point in exactly the authored owner's innermost static
 * Group (or root/Example itself). The marker already proved the call shape. */
const coordinateMeasurementFixedPoint = (root: ModuleRuntimeDocument, index: number,
  statement: Extract<DslStatement, { kind: "element" }>, slot: GraphUnassignedReferenceTarget,
  builtin?: "distance"): string | undefined => {
  const axis = statement.attrs.find(attr => attr.key === slot.label);
  const operands = axis && scanUnassignedScalarGeometryCall(axis.value, builtin);
  const fixed = operands && operands.find(operand => operand.ordinal !== slot.structuredSlot?.index);
  const parsed = fixed && parseDslSourceReference(fixed.arg.value);
  const resolved = parsed?.kind === "valid" && resolveSourceLexicalPath(root.sourceLexicalNamespace, index, parsed.reference.path);
  if (!resolved || resolved.kind !== "resolved" || resolved.declaration.kind !== "geometry") return;
  const point = resolved.declaration.statement;
  if (point.kind !== "element" || point.category !== "point" || !point.nameSpan || point.exported || point.extractPart ||
      point.enclosing?.branch !== statement.enclosing?.branch || point.enclosing?.statementIndex !== statement.enclosing?.statementIndex ||
      resolved.declaration.statementId === root.statementIdByStatementIndex.get(index) ||
      root.statementIdByStatementIndex.get(resolved.declaration.statementIndex) !== resolved.declaration.statementId) return;
  return resolved.declaration.statementId;
};

export const resolveGraphUnassignedReferences = (
  authored: ParseDslResult, context: ModuleRuntimeContext, index: number
): GraphUnassignedReferenceTarget[] => {
  const statement = authored.statements[index];
  if (!statement) return [];
  if (statement.kind === "typedDeclaration") {
    const angle = moduleAngleMarkerFor(authored, context, index);
    return angle ? [angle.slot] : [];
  }
  if (statement.kind === "moduleInstance") return resolveModuleUnassignedArguments(authored, context, index);
  const slots = statement.kind === "extract" ? resolveExtractHeadUnassignedReferences(authored, context, index)
    : statement.kind === "element"
      ? statement.attrs.some(attr => attr.unassignedReference || attr.structuredReferenceMarkers?.length)
        ? resolveOrdinaryGraphUnassignedReferences(authored, context, index)
        : authoredReferenceSlotOwnerFor(authored.statements, statement)?.kind === "example"
          ? resolveExampleSegmentEnd(authored, context, index, statement)
          : resolveExampleModuleUnassignedReferences(authored, context, index)
      : [];
  const owner = slots.length ? authoredReferenceSlotOwnerFor(authored.statements, statement) : null;
  const coordinateDistance = slots[0]?.structuredSlot?.field === "coordinateDistance";
  const root = context.documentFor(context.rootDocumentId);
  let coordinateDistanceFixedPointId: string | undefined;
  if (coordinateDistance) {
    if (!root || !context.graph.dependencyFingerprints.size || slots.length !== 1 || statement.kind !== "element" ||
        (owner?.kind !== "file" && owner?.kind !== "example")) return [];
    coordinateDistanceFixedPointId = coordinateMeasurementFixedPoint(root, index, statement, slots[0]!, "distance");
    if (!coordinateDistanceFixedPointId) return [];
    if (owner.kind === "file") {
      let parent = statement.enclosing;
      let depth = 0;
      while (parent) {
        const group = authored.statements[parent.statementIndex];
        if (parent.branch !== "then" || group?.kind !== "group" || root.statements[parent.statementIndex] !== group ||
            !root.statementIdByStatementIndex.has(parent.statementIndex) || ++depth > 2) return [];
        parent = group.enclosing;
      }
      return slots.map(slot => ({ ...slot, coordinateDistanceFixedPointId }));
    }
  }
  if (owner?.kind !== "example") return slots;
  const exampleId = root?.statementIdByStatementIndex.get(owner.exampleIndex);
  if (!exampleId || !root || slots.length !== 1 || provenRootExampleBoundary(authored)?.openerIndex !== owner.exampleIndex) return [];
  const exampleOnly = !root.moduleSemanticAnalysis.definitions.some(definition => definition.identity?.documentId === root.documentId);
  const coordinateReceiver = slots[0]?.structuredSlot?.field === "coordinateReceiver";
  const coordinateAngle = slots[0]?.structuredSlot?.field === "coordinateAngle";
  let coordinateAngleFixedPointId: string | undefined;
  if (coordinateAngle) {
    if (exampleOnly || !context.graph.dependencyFingerprints.size || statement.kind !== "element") return [];
    coordinateAngleFixedPointId = coordinateMeasurementFixedPoint(root, index, statement, slots[0]!);
    if (!coordinateAngleFixedPointId) return [];
  }
  if (coordinateDistance && exampleOnly) return [];
  if (coordinateReceiver) {
    const slot = slots[0]!;
    if (!context.graph.dependencyFingerprints.size || !slot.coordinateReceiverProperty ||
        (exampleOnly && (root.statements.some(row => row.kind === "moduleDefinition") ||
          statement.enclosing?.statementIndex !== owner.exampleIndex || statement.enclosing.branch !== "then" ||
          slot.label === slot.coordinateReceiverProperty))) return [];
  }
  if (exampleOnly || coordinateReceiver || coordinateAngle || coordinateDistance) {
    // Example can own these ordinary slots without declaring a Module. Keep
    // the exact Example boundary and admit only the separately proven sites.
    const slot = slots[0]!;
    const supported = statement.kind === "element" ?
      (statement.category === "line" && statement.construction === "segment" && (slot.label === "start" || slot.label === "end" && slot.geometryInterface === "point" && slot.role === "geometry") ||
        statement.category === "point" && statement.construction === "offset" && slot.label === "from") :
      statement.kind === "extract" && statement.declaration === "transformCopy" &&
        slot.label === "parts" && slot.structuredSlot?.field === "source";
    if ((!supported && !coordinateReceiver && !coordinateAngle && !coordinateDistance) || root.statements[index] !== statement) return [];
    let parent = statement.enclosing;
    let groups = 0;
    while (parent?.branch === "then" && parent.statementIndex !== owner.exampleIndex) {
      const group = authored.statements[parent.statementIndex];
      if (group?.kind !== "group" || root.statements[parent.statementIndex] !== group ||
          !root.statementIdByStatementIndex.has(parent.statementIndex) || ++groups > 2) return [];
      parent = group.enclosing;
    }
    if (parent?.branch !== "then" || parent.statementIndex !== owner.exampleIndex) return [];
  }
  // The unfinished owner (and a copy's generated members) is withheld from
  // evaluation. Prove its other geometry arguments via the original binding
  // graph rather than treating their absence from the projection as success.
  const sites = authoredExampleGeometrySites(authored, root, index);
  const logical = authored.logicalStatementByRangeFrom.get(statement.documentRange.from);
  if (!sites || !logical || sites.some(({ site }) => {
    const reference = site.reference;
    if (reference.resolution === "resolved") return false;
    if (reference.resolution === "deferred" && reference.target?.kind === "deferredModuleExport" &&
        reference.target.instanceIdentity?.documentId === root.documentId) return false;
    const span = physicalSpanForLogicalRange(authored.sourceMap, logical, site.span);
    return !span || !slots.some(slot => span.segments.every(segment =>
      segment.from >= slot.range.from && segment.to <= slot.range.to));
  })) return [];
  return slots.map(slot => ({ ...slot, authoredExampleStatementId: exampleId,
    ...(exampleOnly || coordinateReceiver || coordinateAngle || coordinateDistance ? { ordinaryExampleCandidatesOnly: true as const } : {}),
    ...(coordinateAngleFixedPointId ? { coordinateAngleFixedPointId } : {}),
    ...(coordinateDistanceFixedPointId ? { coordinateDistanceFixedPointId } : {}) }));
};

/** Source-owned fixed inputs include the generated member rows of a copy head. */
export const authoredExampleGeometrySites = (authored: ParseDslResult, root: ModuleRuntimeDocument, index: number) => {
  const ownerIndexes = authored.statements[index]?.kind === "extract" ? [index, ...authored.statements.flatMap((candidate, memberIndex) =>
    candidate.kind === "element" && candidate.extractPart?.declarationIndex === index ? [memberIndex] : [])] : [index];
  const ids = ownerIndexes.map(ownerIndex => root.statementIdByStatementIndex.get(ownerIndex));
  if (ids.some(id => !id)) return;
  return ids.flatMap(consumerId => consumerId ? (root.moduleSemanticAnalysis.rootGeometryReferencesByStatementId.get(consumerId) ?? [])
    .filter(site => !site.runtimeOnly).map(site => ({ consumerId, site })) : []);
};

/**
 * Initial mixed-authoring envelope: a sole exact ordinary root segment slot.
 * The ordinary and special owners still have to prove their own closures.
 */
export const rootOrdinarySegmentDraftSlot = (authored: ParseDslResult, context: ModuleRuntimeContext) => {
  const indexes = authored.unassignedReferenceStatementIndexes;
  if (indexes?.length !== 1) return null;
  const index = indexes[0]!;
  const statement = authored.statements[index];
  if (statement?.kind !== "element" || statement.enclosing || statement.exported || statement.extractPart ||
      statement.construction !== "segment" || statement.type !== "line" || statement.attrs.length !== 2 ||
      new Set(statement.attrs.map(attribute => attribute.key)).size !== 2 ||
      statement.attrs.some(attribute => attribute.key !== "start" && attribute.key !== "end")) return null;
  const slots = resolveGraphUnassignedReferences(authored, context, index);
  if (slots.length !== 1 || slots[0]!.geometryInterface !== "point" || slots[0]!.role !== "geometry") return null;
  return { index, slots };
};

const namedArgumentCounts = (statement: Extract<DslStatement, { kind: "moduleInstance" }>) => {
  const counts = new Map<NonNullable<DslModuleArgument["label"]>, number>();
  for (const { label } of statement.arguments) {
    if (label) counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  return counts;
};

/** Recover geometry consumers from the semantic owner before runtime export
 * materialization. The edge is from the exact authored consumer to the
 * instance and its checked defining export, not to a generated element ID. */
export const importedUnassignedModuleGeometryEdges = (context: ModuleRuntimeContext, includeScalarReads = false) => {
  const root = context.documentFor(context.rootDocumentId);
  if (!root || context.analysis.graph !== context.graph || !context.graph.valid) return null;
  const indexById = root.statementMap.statementIndexByStatementId;
  if (!indexById) return null;
  const edges: {
    consumerId: string; producerId: string; exportDefinitionId: string; exportStatementId: string; exportDocumentId: string;
    exportName: string; argument: string | null; from: number; to: number;
    scalarRead?: { role: string; property?: string; pointKey?: string; stagePath?: readonly string[] };
  }[] = [];
  const { rootDocumentId } = context;
  type ExportTarget = Extract<ModuleGeometrySourceTarget | ModuleGeometryPropertySourceTarget | ModuleScalarSourceTarget,
    { kind: "deferredModuleExport" | "deferredModuleExportProperty" | "deferredModuleScalarExport" }>;
  const add = (consumerId: string, target: ExportTarget, argument: string | null, span: DslModuleArgument["valueSpan"],
    scalarRead?: typeof edges[number]["scalarRead"]) => {
    if (target.instanceIdentity?.documentId !== rootDocumentId) return true;
    const index = indexById.get(consumerId);
    const consumer = index === undefined ? undefined : root.statements[index];
    const instance = context.instanceFor(target.instanceIdentity);
    const definition = context.definitionFor(instance?.callee?.definitionIdentity);
    const exportKind = target.kind === "deferredModuleScalarExport" ? "scalar" : "geometry";
    const publication = definition?.exports.filter(item => item.kind === exportKind && item.name === target.exportName);
    const slot = publication?.[0];
    const identity = slot?.exportedIdentity;
    if (!consumer || !instance || !definition?.identity || publication?.length !== 1 || !identity ||
        instance.statementId !== target.instanceStatementId || instance.statementIndex !== target.instanceStatementIndex ||
        identity.documentId !== definition.identity.documentId ||
        (target.kind === "deferredModuleScalarExport" && (slot?.kind !== "scalar" ||
          slot.exportedStatementId !== target.exportedStatementId || slot.exportedStatementIndex !== target.exportedStatementIndex ||
          !scalarTypesEqual(slot.declaredType, target.declaredType))) ||
        (target.exportedIdentity
          ? identity.documentId !== target.exportedIdentity.documentId || identity.localIdentity !== target.exportedIdentity.localIdentity
          : definition.identity.documentId !== rootDocumentId || !slot?.sourceSlot ||
            oldSlotTarget(root, slot.sourceSlot) !== identity.localIdentity)) return false;
    edges.push({ consumerId, producerId: instance.statementId, exportDefinitionId: definition.identity.localIdentity,
      exportStatementId: identity.localIdentity, exportDocumentId: identity.documentId,
      exportName: target.exportName, argument, from: span.start, to: span.end,
      ...(scalarRead ? { scalarRead } : {}) });
    return true;
  };
  const sitesByOwner = new Map(root.moduleSemanticAnalysis.rootGeometryReferencesByStatementId);
  for (const definition of root.moduleSemanticAnalysis.definitions) {
    for (const body of definition.bodyStatements) sitesByOwner.set(body.statementId, body.geometryReferences);
  }
  for (const [consumerId, sites] of sitesByOwner) {
    for (const site of sites) {
      const target = site.reference.target;
      if (target?.kind === "deferredModuleExport" && !site.runtimeOnly &&
          !add(consumerId, target, site.parameterKey, site.span)) return null;
    }
  }
  if (includeScalarReads) {
    // Each checked scalar site can read a scalar publication or consume a
    // geometry publication through a property or a builtin operand. Use
    // the exact publication for all three, not just the instance identity.
    const scalar = (consumer: string, expr: ModuleScalarExpressionSemantic, argument: string | null) => {
      for (const { resolution, target, span } of expr.references) {
        if (resolution === "resolved" && target?.kind === "deferredModuleScalarExport" &&
            !add(consumer, target, argument, span, { role: "scalar" })) return false;
      }
      for (const { resolution, target, span, property } of expr.geometryProperties) {
        if (resolution === "deferred" && target?.kind === "deferredModuleExportProperty" &&
            !add(consumer, target, argument, span, { role: "property", property,
              pointKey: target.pointKey, stagePath: target.stagePath })) return false;
      }
      for (const { reference, span, builtinName, argumentIndex, endpointKey } of expr.geometryBuiltinArguments) {
        const target = reference.target;
        if (reference.resolution === "deferred" && target?.kind === "deferredModuleExport" &&
            !add(consumer, target, argument, span, { role: `${builtinName}:${argumentIndex}`,
              pointKey: endpointKey ?? target.pointKey, stagePath: target.stagePath })) return false;
      }
      return true;
    };
    const analysis = root.moduleSemanticAnalysis;
    for (const [consumer, site] of analysis.rootScalarExpressionsByStatementId) {
      if (!scalar(consumer, site.expression, site.parameterKey)) return null;
    }
    for (const [consumer, sites] of analysis.rootElementScalarExpressionsByStatementId) {
      if (sites.some(site => !scalar(consumer, site.expression, site.parameterKey))) return null;
    }
    for (const [consumer, sites] of analysis.rootOptionalTextHolesByStatementId ?? []) {
      if (sites.some(site => !scalar(consumer, site.expression, null))) return null;
    }
    for (const definition of analysis.definitions) {
      for (const value of definition.localScalars) {
        if (value.initializer && !scalar(value.statementId, value.initializer, null)) return null;
      }
      for (const body of definition.bodyStatements) {
        if (body.scalarExpressions.some(site => !scalar(body.statementId, site.expression, site.parameterKey)) ||
            body.textTemplateHoles.some(site => !scalar(body.statementId, site.expression, null))) return null;
      }
    }
    for (const instance of analysis.instances) {
      for (const binding of instance.parameterBindings) {
        if (binding.state === "supplied" && binding.value?.kind === "scalar" &&
            !scalar(instance.statementId, binding.value.expression, String(binding.parameterIndex))) return null;
      }
    }
  }
  return edges;
};

const oldSlotTarget = (
  root: ModuleRuntimeDocument,
  slot: NonNullable<ModuleRuntimeDocument["moduleSemanticAnalysis"]["definitions"][number]["exports"][number]["sourceSlot"]>
) => {
  const block = root.statements[slot.blockStatementIndex];
  const entry = block?.kind === "moduleExportBlock" ? block.entries[slot.entryIndex] : undefined;
  return entry && entry.name === slot.name && entry.nameSpan.start === slot.nameSpan.start &&
    entry.nameSpan.end === slot.nameSpan.end && root.statementIdByStatementIndex.get(slot.blockStatementIndex) === slot.blockStatementId &&
    root.statementIdByStatementIndex.get(slot.targetStatementIndex) === slot.targetStatementId ? slot.targetStatementId : null;
};
