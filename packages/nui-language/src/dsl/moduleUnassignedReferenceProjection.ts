import { moduleMeasurementDraftSourceFor } from "./dslMeasurementDraftSource";
import { bindingIdForStableStatementId } from "../scalars/bindingCatalog";
import { authoredReferenceSlotOwnerFor, extractUnassignedSlotsFor, transformCopyHeadFor } from "./dslUnassignedReference";
import { projectAuthoringRootOnSavedGraph } from "../document/multiDocumentImportGraph";
import { analyzeMultiDocumentModuleSemantics, moduleDeclarationContributor } from "../document/multiDocumentModuleSemantics";
import type { CompileDslDocumentOptions, CompiledDslDocument } from "./dslDocument";
import { projectUnassignedAuthoredStatements, type UnassignedReferenceDraft } from "./dslUnassignedReferenceProjection";
import { prepareSourceSemanticGraphCandidate } from "../document/sourceSemanticRenameCandidate";
import { projectStatementIndexMap } from "./exampleSourceProjection";
import {
  authoredExampleGeometrySites, importedUnassignedModuleGeometryEdges, type GraphUnassignedReferenceTarget
} from "./moduleUnassignedReference";
import { createModuleRuntimeContext, type ModuleRuntimeContext, type ModuleRuntimeDocument } from "./moduleRuntimeContext";
import { unwrapModuleGeometrySourceTarget, type ModuleGeometryReferenceSite, type ModuleScalarExpressionSemantic } from "./moduleSemanticTypes";
import { moduleAngleMarkerFor } from "./moduleAngleUnassignedReference";
import { moduleScalarBindingIdFor } from "../scalars/moduleScalarRuntime";
import { geometryValueOccurrenceKey } from "../model/geometryValueOccurrence";
import { isModuleGeometryInterfaceAssignable, moduleGeometryInterfaceTypeOfElement } from "./moduleGeometryInterfaces";
import type { ParseDslResult } from "./dslTypes";

const authoredGeometryEdges = (context: ModuleRuntimeContext) => {
  const root = context.documentFor(context.rootDocumentId);
  if (!root) return [];
  const result: { consumer: string; producer: string; key: string; readsOwnFinalGeometry: boolean }[] = [];
  const add = (consumer: string, sites: readonly ModuleGeometryReferenceSite[]) => {
    for (const site of sites) {
      if (site.runtimeOnly || !site.reference.target || site.reference.resolution !== "resolved") continue;
      const resolved = unwrapModuleGeometrySourceTarget(site.reference.target);
      const target = resolved.target;
      if (target.kind !== "sourceGeometry" || target.identity?.documentId !== context.rootDocumentId ||
          root.statementIdByStatementIndex.get(target.statementIndex) !== target.identity.localIdentity) continue;
      const producer = target.identity.localIdentity;
      result.push({
        consumer, producer,
        key: JSON.stringify([consumer, producer, site.parameterKey, site.span, target.category, target.stagePath, resolved.pointKey]),
        readsOwnFinalGeometry: consumer === producer && target.stagePath?.length === 1 && target.stagePath[0] === "final"
      });
    }
  };
  for (const [consumer, sites] of root.moduleSemanticAnalysis.rootGeometryReferencesByStatementId) add(consumer, sites);
  for (const definition of root.moduleSemanticAnalysis.definitions) {
    for (const body of definition.bodyStatements) {
      if (root.statementIdByStatementIndex.get(body.statementIndex) === body.statementId) add(body.statementId, body.geometryReferences);
    }
  }
  return result;
};

/** Projection may hide a real inter-statement cycle by deleting all its
 * statements. Check the authored graph before deletion, without omission
 * links and without interpreting same-statement stage edges as recursion. */
const hasDraftDependencyCycle = (excluded: ReadonlySet<string>, consumers: ReadonlyMap<string, ReadonlySet<string>>) => {
  const incoming = new Map([...excluded].map(id => [id, 0]));
  for (const producer of excluded) {
    for (const consumer of consumers.get(producer) ?? []) {
      const count = incoming.get(consumer);
      if (consumer !== producer && count !== undefined) incoming.set(consumer, count + 1);
    }
  }
  const ready = [...excluded].filter(id => incoming.get(id) === 0);
  for (let index = 0; index < ready.length; index++) {
    const producer = ready[index]!;
    for (const consumer of consumers.get(producer) ?? []) {
      const count = incoming.get(consumer);
      if (consumer === producer || count === undefined) continue;
      incoming.set(consumer, count - 1);
      if (count === 1) ready.push(consumer);
    }
  }
  return ready.length !== excluded.size;
};

type ScalarClosure = {
  definitionId: string;
  readerId: string;
  kind: "pathDistance" | "length";
  railId: string;
};

const scalarClosureForModuleSegment = (
  authored: ParseDslResult, root: ModuleRuntimeDocument, index: number, marker: GraphUnassignedReferenceTarget
): ScalarClosure | null => {
  const segment = authored.statements[index];
  const railId = root.statementIdByStatementIndex.get(index);
  if (!railId || segment?.kind !== "element" || segment.category !== "line" || segment.construction !== "segment" ||
      segment.exported || segment.extractPart || marker.label !== "start" || marker.geometryInterface !== "point" ||
      marker.role !== "geometry" || marker.structuredSlot || marker.exampleInstanceIds?.length !== 1) return null;
  const owner = authoredReferenceSlotOwnerFor(authored.statements, segment);
  if (owner?.kind !== "module") return null;
  let enclosing = segment.enclosing;
  let depth = 0;
  while (enclosing && enclosing.statementIndex !== owner.definitionIndex) {
    const group = authored.statements[enclosing.statementIndex];
    if (group?.kind !== "group" || enclosing.branch !== "then" || ++depth > 2) return null;
    enclosing = group.enclosing;
  }
  if (!enclosing || enclosing.branch !== "then") return null;
  const definitionId = root.statementIdByStatementIndex.get(owner.definitionIndex);
  const definition = definitionId && root.moduleSemanticAnalysis.definitionsByStatementId.get(definitionId);
  if (!definition || definition.identity?.documentId !== root.documentId) return null;
  const instances = root.moduleSemanticAnalysis.instances.filter(instance =>
    instance.callee?.definitionIdentity?.documentId === root.documentId &&
    instance.callee.definitionIdentity.localIdentity === definitionId);
  const instance = instances[0];
  if (instances.length !== 1 || !instance || instance.statementId !== marker.exampleInstanceIds[0]) return null;
  const instanceSource = authored.statements[instance.statementIndex];
  const example = instanceSource?.enclosing;
  if (!example || example.branch !== "then" || authored.statements[example.statementIndex]?.kind !== "example") return null;
  const scopes = root.sourceLexicalNamespace?.scopeIndex;
  const scope = scopes?.scopeOfStatement.get(index);
  if (!scope || !scopes) return null;
  const pointId = (site: ModuleGeometryReferenceSite["reference"]) => {
    const target = site.target;
    const point = target?.kind === "sourceGeometry" ? authored.statements[target.statementIndex] : undefined;
    return site.resolution === "resolved" && target?.kind === "sourceGeometry" &&
      target.category === "point" && !target.pointKey && target.stagePath?.length === 1 && target.stagePath[0] === "final" &&
      root.statementIdByStatementIndex.get(target.statementIndex) === target.statementId &&
      target.identity?.documentId === root.documentId && target.identity.localIdentity === target.statementId &&
      scopes.scopeOfStatement.get(target.statementIndex) === scope &&
      point?.kind === "element" && point.category === "point" && !point.extractPart && !!point.name
      ? target.statementId : null;
  };
  const body = definition.bodyStatements.find(member => member.statementId === railId && member.statementIndex === index);
  const end = body?.geometryReferences.filter(site => !site.runtimeOnly && site.parameterKey === "endPoint");
  const endId = end?.length === 1 ? pointId(end[0]!.reference) : null;
  if (!endId) return null;
  const readers = definition.localScalars.filter(value => {
    const statement = authored.statements[value.statementIndex];
    const expr = value.initializer;
    if (root.statementIdByStatementIndex.get(value.statementIndex) !== value.statementId ||
        scopes.scopeOfStatement.get(value.statementIndex) !== scope || statement?.kind !== "typedDeclaration" ||
        statement.exported || value.type?.kind !== "number") return false;
    const ast = expr?.ast;
    if (expr && ast?.kind === "referenceAccess" && ast.postfix.length === 1 &&
        ast.postfix[0]?.kind === "geometry" && !ast.postfix[0].optional &&
        ast.postfix[0].name === "length" && expr.geometryProperties.length === 1) {
      const property = expr.geometryProperties[0];
      const target = property?.target;
      return property?.resolution === "resolved" && property.property === "length" &&
        target?.kind === "sourceGeometryProperty" && target.category === "line" && target.property === "length" &&
        !target.pointKey && target.statementIndex === index && target.statementId === railId &&
        target.identity?.documentId === root.documentId && target.identity.localIdentity === railId &&
        target.stagePath?.length === 1 && target.stagePath[0] === "final";
    }
    if (expr?.ast.kind !== "call" || expr.ast.name !== "pathDistance" || expr.geometryBuiltinArguments.length !== 3 ||
        !expr.geometryBuiltinArguments.every(arg => arg.builtinName === "pathDistance")) return false;
    const path = expr.geometryBuiltinArguments.find(arg => arg.argumentIndex === 0 && arg.expectedGeometryType === "path");
    const p1 = expr.geometryBuiltinArguments.find(arg => arg.argumentIndex === 1 && arg.expectedGeometryType === "point");
    const p2 = expr.geometryBuiltinArguments.find(arg => arg.argumentIndex === 2 && arg.expectedGeometryType === "point");
    const target = path?.reference.target;
    return path?.reference.resolution === "resolved" && target?.kind === "sourceGeometry" &&
      target.statementIndex === index && target.statementId === railId && target.category === "line" && !target.pointKey &&
      target.identity?.documentId === root.documentId && target.identity.localIdentity === railId &&
      target.stagePath?.length === 1 && target.stagePath[0] === "final" &&
      !!p1 && !!p2 && !!pointId(p1.reference) && !!pointId(p2.reference);
  });
  // Preserve the existing pathDistance admission before considering the
  // new witness. An independent length reader must not revoke that proof.
  const distanceReaders = readers.filter(reader => reader.initializer?.ast.kind === "call");
  const selected = distanceReaders.length ? distanceReaders : readers;
  if (selected.length !== 1) return null;
  return { definitionId: definition.statementId, readerId: selected[0]!.statementId, railId,
    kind: distanceReaders.length ? "pathDistance" : "length" };
};

/** Source-side scalar edges survive even when none of this Module can yet be
 * materialized. Only a separately proven pathDistance or whole length read can admit the
 * segment marker. Once admitted, each ordinary authored scalar read of this
 * exact Module contributes to the transitive closure, including geometry
 * builtins and numeric properties in consumers downstream of that distance. */
const authoredModuleScalarEdges = (root: ModuleRuntimeDocument, definitionId: string, includeAdditionalConsumers = false) => {
  const definition = root.moduleSemanticAnalysis.definitionsByStatementId.get(definitionId);
  const edges: { consumer: string; producer: string; key: string }[] = [];
  if (!definition) return edges;
  const ids = root.statementIdByStatementIndex;
  const members = new Set(definition.bodyStatementIds);
  const proven = (target: {
    statementIndex: number; statementId: string; identity?: { documentId: string; localIdentity: string }
  }) => ids.get(target.statementIndex) === target.statementId && members.has(target.statementId) &&
    target.identity?.documentId === root.documentId && target.identity.localIdentity === target.statementId;
  const addEdge = (consumer: string, producer: string, evidence: readonly unknown[]) =>
    edges.push({ consumer, producer, key: JSON.stringify([consumer, producer, ...evidence]) });
  const add = (consumer: string, expr: ModuleScalarExpressionSemantic) => {
    for (const { target, span, resolution } of expr.references) {
      if (resolution !== "resolved" || target?.kind !== "moduleLocal" || target.carryBindingId || !proven(target)) continue;
      addEdge(consumer, target.statementId, ["moduleLocal", span]);
    }
    for (const { reference, span, builtinName, argumentIndex, expectedGeometryType, endpointKey } of expr.geometryBuiltinArguments) {
      const target = reference.target;
      if (reference.resolution !== "resolved" || target?.kind !== "sourceGeometry" || !proven(target)) continue;
      addEdge(consumer, target.statementId, ["builtinArgument", span, builtinName, argumentIndex, expectedGeometryType,
        endpointKey, target.category, target.stagePath, target.pointKey]);
    }
    for (const { resolution, target, span, property } of expr.geometryProperties) {
      if (resolution !== "resolved" || target?.kind !== "sourceGeometryProperty" || !proven(target)) continue;
      addEdge(consumer, target.statementId, ["geometryProperty", span, property, target.property,
        target.category, target.stagePath, target.pointKey]);
    }
  };
  for (const value of definition.localScalars) {
    if (value.initializer && ids.get(value.statementIndex) === value.statementId) add(value.statementId, value.initializer);
  }
  for (const statement of definition.bodyStatements) {
    if (ids.get(statement.statementIndex) !== statement.statementId) continue;
    for (const site of statement.scalarExpressions) add(statement.statementId, site.expression);
    if (includeAdditionalConsumers) {
      for (const site of statement.textTemplateHoles) add(statement.statementId, site.expression);
      const instance = root.moduleSemanticAnalysis.instancesByStatementId.get(statement.statementId);
      if (instance?.callerModuleDefinitionStatementId === definitionId && instance.statementIndex === statement.statementIndex) {
        for (const binding of instance.parameterBindings) {
          if (binding.state === "supplied" && binding.value?.kind === "scalar") add(statement.statementId, binding.value.expression);
        }
      }
    }
  }
  return edges;
};

export const projectGraphUnassignedReferenceDraft = (
  authored: ParseDslResult,
  bindingAnalysis: CompiledDslDocument,
  context: ModuleRuntimeContext,
  targets: ReadonlyMap<number, readonly GraphUnassignedReferenceTarget[]>,
  options: CompileDslDocumentOptions,
  compile: (parsed: ParseDslResult, options: CompileDslDocumentOptions) => CompiledDslDocument
): UnassignedReferenceDraft | undefined => {
  if (options.sourcePurpose === "formal-output") return;
  const root = context.documentFor(context.rootDocumentId);
  const typed = bindingAnalysis.typedDependencyGraph;
  if (root?.source.kind !== "root-current" || !typed || root.source.normalizedSource !== authored.sourceMap.source ||
      root.source.sourceRevision !== authored.sourceRevision) return;
  const oldIds = root.statementIdByStatementIndex;
  const seeds = new Set<string>();
  const authoredExampleSlots = new Set<number>();
  const copySeeds = new Set<number>();
  const ordinarySeedDefinitions = new Set<number>();
  const extractSeeds = new Map<number, ReturnType<typeof extractUnassignedSlotsFor>>();
  const copyMembers = new Set<string>();
  const markerRanges: { from: number; to: number; allowsScalarMarkerDiagnostic: boolean }[] = [];
  let sharedTextAnchor = false;
  let moduleAngle: ReturnType<typeof moduleAngleMarkerFor>;
  let wholeMeasurement: ReturnType<typeof moduleMeasurementDraftSourceFor>;
  const allTargets = [...targets.values()].flat();
  const bezierSlots = allTargets.filter(slot => slot.moduleBezierAngle);
  const bezierProof = bezierSlots[0]?.moduleBezierAngle;
  if (bezierProof && (targets.size !== 1 || bezierSlots.length !== allTargets.length ||
      bezierSlots.length > 2 || new Set(bezierSlots.map(slot => slot.structuredSlot?.index)).size !== bezierSlots.length ||
      bezierSlots.some(slot => slot.moduleBezierAngle !== bezierProof))) return;
  let solePointMarker: { index: number; marker: GraphUnassignedReferenceTarget } | undefined;
  for (const [index, statement] of authored.statements.entries()) {
    if (statement.kind !== "moduleInstance" && statement.kind !== "element" && statement.kind !== "extract" &&
        statement.kind !== "typedDeclaration") continue;
    const angle = statement.kind === "typedDeclaration" ? moduleAngleMarkerFor(authored, context, index) : undefined;
    if (angle) {
      if (moduleAngle) return;
      moduleAngle = angle;
    }
    if (statement.kind === "typedDeclaration") {
      const measurement = moduleMeasurementDraftSourceFor(authored,context,index);
      if (measurement) {
        if (wholeMeasurement) return;
        wholeMeasurement = measurement;
      }
    }
    const markers = targets.get(index) ?? [];
    if (markers.length) {
      if (markers.some(marker => marker.sharedModuleTextAnchor)) sharedTextAnchor = true;
      if (markers.length === 1 && markers[0]!.label === "start" && statement.kind === "element") {
        solePointMarker = { index, marker: markers[0]! };
      }
      if (markers.some(marker => marker.authoredExampleStatementId)) authoredExampleSlots.add(index);
      const id = oldIds.get(index);
      if (!id) return;
      if (statement.kind === "extract" && statement.declaration === "extract") {
        const exact = extractUnassignedSlotsFor(authored, index);
        if (!exact.length || exact.length !== markers.length) return;
        extractSeeds.set(index, exact);
        if (exact.some(marker => marker.label === "source")) seeds.add(id);
      } else {
        seeds.add(id);
        if (statement.kind === "extract" && statement.declaration === "transformCopy") copySeeds.add(index);
        if (statement.kind === "element" && !statement.exported && !statement.extractPart) {
          const owner = authoredReferenceSlotOwnerFor(authored.statements, statement);
          if (owner?.kind === "module") ordinarySeedDefinitions.add(owner.definitionIndex);
        }
      }
      markerRanges.push(...markers.map(marker => ({ ...marker.range,
        allowsScalarMarkerDiagnostic: !!marker.moduleBezierAngle || !!angle || !!wholeMeasurement || !!marker.examplePathDistance || !!marker.exampleDistance || marker.structuredSlot?.field === "lengthReceiver" ||
          (marker.structuredSlot?.field === "coordinateReceiver" || marker.structuredSlot?.field === "coordinateAngle" || marker.structuredSlot?.field === "coordinateDistance") })));
    }
  }
  if (sharedTextAnchor && markerRanges.length !== 1) return;
  const copyOwners = new Map<number, { id: string; members: readonly string[] }>();
  // A complete copy can transitively read an ordinary incomplete Module
  // drawable. Index its exact head/parts before building the closure, even
  // when the copy itself contributes no marker.
  if (copySeeds.size || ordinarySeedDefinitions.size) {
    const publishedMembers = new Map<number, { id: string; ordinal: number; name: string }[]>();
    for (const [index, statement] of authored.statements.entries()) {
      if (statement.kind !== "element" || statement.extractPart?.declaration !== "transformCopy") continue;
      const id = oldIds.get(index);
      if (!id) continue;
      const { declarationIndex, partIndex } = statement.extractPart;
      const head = authored.statements[declarationIndex];
      if (head?.kind !== "extract" || head.declaration !== "transformCopy" ||
          statement.enclosing?.statementIndex !== declarationIndex || statement.enclosing.branch !== "then" ||
          statement.sourceRevision !== head.sourceRevision || statement.documentRange.from !== head.documentRange.from ||
          statement.documentRange.to !== head.documentRange.to) continue;
      const entries = publishedMembers.get(declarationIndex) ?? [];
      entries.push({ id, ordinal: partIndex, name: statement.name });
      publishedMembers.set(declarationIndex, entries);
    }
    for (const [index, members] of publishedMembers) {
      const owner = transformCopyHeadFor(authored, index);
      const id = oldIds.get(index);
      if (!id || !owner || members.length !== owner.parts.length ||
          new Set(members.map(member => member.ordinal)).size !== members.length ||
          new Set(members.map(member => member.id)).size !== members.length ||
          members.some(member => owner.parts[member.ordinal]?.name !== member.name || copyMembers.has(member.id))) continue;
      if (!copySeeds.size) {
        const scope = authoredReferenceSlotOwnerFor(authored.statements, owner);
        if (scope?.kind !== "module" || !ordinarySeedDefinitions.has(scope.definitionIndex)) continue;
      }
      const ids = members.map(member => member.id);
      ids.forEach(member => copyMembers.add(member));
      copyOwners.set(index, { id, members: ids });
    }
    if ([...copySeeds].some(index => !copyOwners.has(index))) return;
  }
  const extractMembers = new Set<string>();
  const extractOwners = new Map<number, {id: string; members: readonly string[]}>();
  if (extractSeeds.size) {
    const publishedMembersByOwner = new Map<number, Map<number, { id: string; name: string }>>();
    for (const [index, statement] of authored.statements.entries()) {
      if (statement.kind !== "element" || statement.extractPart?.declaration !== "extract") continue;
      const {declarationIndex,partIndex} = statement.extractPart;
      if (!extractSeeds.has(declarationIndex)) continue;
      const head = authored.statements[declarationIndex];
      const id = oldIds.get(index);
      if (!id || extractMembers.has(id) || head?.kind !== "extract" || head.declaration !== "extract" ||
          statement.enclosing?.statementIndex !== declarationIndex || statement.enclosing.branch !== "then" ||
          statement.sourceRevision !== head.sourceRevision || statement.documentRange.from !== head.documentRange.from ||
          statement.documentRange.to !== head.documentRange.to) return;
      const members = publishedMembersByOwner.get(declarationIndex) ?? new Map<number, { id: string; name: string }>();
      if (members.has(partIndex)) return;
      members.set(partIndex, {id,name:statement.name});
      publishedMembersByOwner.set(declarationIndex, members);
      extractMembers.add(id);
    }
    for (const [index, markers] of extractSeeds) {
      const head = authored.statements[index];
      const members = publishedMembersByOwner.get(index);
      const id = oldIds.get(index);
      if (head?.kind !== "extract" || head.declaration !== "extract" || !id ||
          !members || members.size !== head.parts.length) return;
      for (const [ordinal, part] of head.parts.entries()) if (members.get(ordinal)?.name !== part.name) return;
      for (const marker of markers) {
        if (!marker.structuredSlot) continue;
        const member = members.get(marker.structuredSlot.index);
        if (!member || member.name !== marker.structuredSlot.name) return;
        seeds.add(member.id);
      }
      extractOwners.set(index, { id, members: [...members.values()].map(member => member.id) });
    }
  }
  const ordinaryMarker = moduleAngle && solePointMarker;
  const mixedOrdinaryId = (() => {
    if (!moduleAngle || !ordinaryMarker || seeds.size !== 2 || markerRanges.length !== 2) return;
    const { index, marker } = ordinaryMarker;
    const ordinary = authored.statements[index];
    const scalarIndex = root.statementMap.statementIndexByStatementId?.get(moduleAngle.scalarId);
    const id = oldIds.get(index);
    const scopes = root.sourceLexicalNamespace.scopeIndex.scopeOfStatement;
    const scope = scopes.get(index);
    if (!id || !scope || !seeds.has(id) || scalarIndex === undefined || scopes.get(scalarIndex) !== scope ||
        ordinary?.kind !== "element" || ordinary.construction !== "segment" || ordinary.category !== "line" ||
        ordinary.exported || ordinary.extractPart || marker.exampleInstanceIds?.length !== 1 ||
        marker.exampleInstanceIds[0] !== moduleAngle.slot.exampleInstanceIds?.[0] ||
        !root.moduleSemanticAnalysis.definitionsByStatementId.get(moduleAngle.definitionId)?.bodyStatementIds.includes(id)) return;
    return id;
  })();
  // The legacy mixed ordinary/angle transaction is not one whole
  // measurement. Keep its independent closure proof until it migrates.
  if(mixedOrdinaryId && wholeMeasurement?.scalarId===moduleAngle?.scalarId)wholeMeasurement=undefined;
  if (bezierProof && (moduleAngle || wholeMeasurement) || wholeMeasurement &&
      (moduleAngle && moduleAngle.scalarId!==wholeMeasurement.scalarId || seeds.size!==1 ||
      markerRanges.length!==wholeMeasurement.slots.length)) return;
  if (!seeds.size || (moduleAngle && (seeds.size !== 1 || markerRanges.length !== 1) && !mixedOrdinaryId) ||
      authored.unassignedReferenceStatementIndexes?.some(index => {
    const id = oldIds.get(index);
    return !id || !seeds.has(id);
  }) || root.moduleSemanticAnalysis.diagnostics.some(diagnostic => diagnostic.severity === "error" &&
    !(diagnostic.physicalSpan?.sourceRevision === authored.sourceRevision &&
      diagnostic.physicalSpan.segments.length > 0 && diagnostic.physicalSpan.segments.every(segment =>
        markerRanges.some(marker =>
          (diagnostic.code === "invalid-source-reference" ||
            marker.allowsScalarMarkerDiagnostic && diagnostic.code === "module-unexpected-token") &&
          segment.from >= marker.from && segment.to <= marker.to))))) return;
  const scalarClosure = seeds.size === 1 && markerRanges.length === 1 && solePointMarker
    ? scalarClosureForModuleSegment(authored, root, solePointMarker.index, solePointMarker.marker) : null;
  const lengthClosure = scalarClosure?.kind === "length" ? scalarClosure : null;
  const includeAdditionalConsumers = Boolean(moduleAngle || wholeMeasurement || lengthClosure || bezierProof);
  const moduleEdges = importedUnassignedModuleGeometryEdges(context, includeAdditionalConsumers);
  if (!moduleEdges) return;
  const consumers = new Map<string, Set<string>>();
  const link = (producer: string, consumer: string) => {
    if (!consumers.has(producer)) consumers.set(producer, new Set());
    consumers.get(producer)!.add(consumer);
  };
  for (const { producerId, consumerId, exportStatementId, exportDocumentId } of moduleEdges) {
    link(producerId, consumerId);
    if (exportDocumentId === context.rootDocumentId) link(exportStatementId, consumerId);
  }
  const authoredEdges = authoredGeometryEdges(context);
  const scalarDefinitionId = wholeMeasurement?.definitionId ?? moduleAngle?.definitionId ?? scalarClosure?.definitionId ?? bezierProof?.definitionId;
  const scalarEdges = scalarDefinitionId ? authoredModuleScalarEdges(root, scalarDefinitionId, includeAdditionalConsumers) : [];
  if (scalarClosure && !scalarEdges.some(edge => edge.consumer === scalarClosure.readerId &&
      edge.producer === scalarClosure.railId)) return;
  for (const { producer, consumer } of scalarEdges) link(producer, consumer);
  for (const { producer, consumer } of authoredEdges) link(producer, consumer);
  for (const edge of typed.edges) {
    const producer = oldIds.get(edge.to.statementIndex);
    const consumer = oldIds.get(edge.from.statementIndex);
    if (!producer || edge.reason) continue;
    link(producer, consumer ?? "");
  }

  // A reached copy consumes its authored inputs once and publishes all
  // parts together. If any canonical member enters the closure, omit the
  // head and all its siblings; independent same-named heads have other IDs.
  const copyOmissions = new Map<string, readonly string[]>();
  for (const { id, members } of copyOwners.values()) {
    copyOmissions.set(id, members);
    for (const member of members) copyOmissions.set(member, [id]);
  }
  function* downstreamForOmission(producer: string) {
    yield* consumers.get(producer) ?? [];
    yield* copyOmissions.get(producer) ?? [];
  }

  for (const {id,members} of extractOwners.values()) for (const member of members) link(id,member);

  // This slice only composes disjoint consumers. If the two edits meet
  // at an authored reader (or reach the other seed), neither gets authority.
  if (moduleAngle && mixedOrdinaryId) {
    const reach = (seed: string) => {
      const closure = new Set([seed]);
      for (const producer of closure) {
        for (const consumer of downstreamForOmission(producer)) closure.add(consumer);
      }
      return closure;
    };
    const angleReaders = reach(moduleAngle.scalarId);
    const ordinaryReaders = reach(mixedOrdinaryId);
    if ([...ordinaryReaders].some(id => angleReaders.has(id))) return;
    // A valid witness alone does not prove the standalone closure that will
    // remain after the angle edit. Check that every reachable outgoing edge
    // is also recognized in that mode (e.g. pathDistance does not yet omit
    // text-template consumers). Do not offer a one-way composition.
    const standalone = ordinaryMarker &&
      scalarClosureForModuleSegment(authored, root, ordinaryMarker.index, ordinaryMarker.marker);
    if (standalone?.kind !== "length") {
      const standaloneScalarKeys = new Set(standalone ?
        authoredModuleScalarEdges(root, standalone.definitionId).map(edge => edge.key) : []);
      if (scalarEdges.some(edge => ordinaryReaders.has(edge.producer) && !standaloneScalarKeys.has(edge.key)) ||
          moduleEdges.some(edge => edge.scalarRead &&
            (ordinaryReaders.has(edge.producerId) ||
              edge.exportDocumentId === context.rootDocumentId && ordinaryReaders.has(edge.exportStatementId)))) return;
    }
  }
  const exampleScalarDistance = [...targets].flatMap(([index, slots]) =>
    slots.flatMap(slot => {
      const scope = slot.exampleDistance ?? slot.examplePathDistance;
      return scope ? [{ index, scope, slot, allowExpandedReaders: slot.examplePathDistance?.allowOpenPolyline === true }] : [];
    }))[0];
  const distanceClosure = new Set<string>();
  let distanceBindingId: string | undefined;
  let distanceOwnerId: string | undefined;
  if (exampleScalarDistance) {
    const { index, scope, allowExpandedReaders } = exampleScalarDistance;
    const statement = authored.statements[index];
    const ownerId = oldIds.get(index);
    const enclosingIndex = statement?.enclosing?.statementIndex;
    if (targets.size !== 1 || markerRanges.length !== 1 || statement?.kind !== "typedDeclaration" || !ownerId ||
        enclosingIndex === undefined || oldIds.get(enclosingIndex) !== scope.enclosingStatementId) return;
    const selectedBindingId = bindingIdForStableStatementId(ownerId);
    distanceOwnerId = ownerId;
    distanceBindingId = selectedBindingId;
    distanceClosure.add(ownerId);

    // The unfinished call can remove normal binding-analysis edges. Restore
    // only exact authored edges to this binding; the closure guard below
    // proves that every reached statement is in the same editable scope.
    const dependsOnDistance = (expression: ModuleScalarExpressionSemantic) =>
      expression.references.some(ref => ref.resolution === "resolved" && ref.target?.kind === "documentBinding" &&
        ref.target.bindingId === selectedBindingId && ref.target.statementIndex === index &&
        ref.target.statementId === ownerId && ref.target.identity?.documentId === root.documentId &&
        ref.target.identity.localIdentity === ownerId);
    const analysis = root.moduleSemanticAnalysis;
    if (allowExpandedReaders) {
      const restoreBindingReads = (consumer: string, expression: ModuleScalarExpressionSemantic) => {
        for (const ref of expression.references) {
          const target = ref.resolution === "resolved" && ref.target?.kind === "documentBinding" ? ref.target : null;
          if (target?.identity?.documentId === root.documentId && target.identity.localIdentity === target.statementId &&
              oldIds.get(target.statementIndex) === target.statementId &&
              target.bindingId === bindingIdForStableStatementId(target.statementId)) link(target.statementId, consumer);
        }
      };
      for (const [consumer, site] of analysis.rootScalarExpressionsByStatementId) restoreBindingReads(consumer, site.expression);
      for (const [consumer, sites] of analysis.rootElementScalarExpressionsByStatementId) {
        for (const site of sites) restoreBindingReads(consumer, site.expression);
      }
      for (const [consumer, sites] of analysis.rootOptionalTextHolesByStatementId ?? []) {
        for (const site of sites) restoreBindingReads(consumer, site.expression);
      }
    }
    for (const [consumer, site] of analysis.rootScalarExpressionsByStatementId) {
      if (!dependsOnDistance(site.expression)) continue;
      if (!allowExpandedReaders) return;
      distanceClosure.add(consumer);
      link(ownerId, consumer);
    }
    for (const sites of analysis.rootOptionalTextHolesByStatementId?.values() ?? []) {
      if (sites.some(site => dependsOnDistance(site.expression))) return;
    }
    for (const [consumer, sites] of analysis.rootElementScalarExpressionsByStatementId) {
      for (const { parameterKey, expression } of sites) {
        if (!dependsOnDistance(expression)) continue;
        const at = root.statementMap.statementIndexByStatementId?.get(consumer);
        const drawable = at === undefined ? undefined : authored.statements[at];
        const directAxis = drawable?.kind === "element" && drawable.category === "point" &&
          drawable.construction === "coordinate" && (parameterKey === "x" || parameterKey === "y") &&
          expression.ast.kind === "reference" && expression.ast.name === statement.name && expression.references.length === 1;
        if (drawable?.kind !== "element" || drawable.exported || drawable.extractPart ||
            drawable.enclosing?.branch !== "then" || drawable.enclosing.statementIndex !== enclosingIndex ||
            (!allowExpandedReaders && !directAxis)) return;
        distanceClosure.add(consumer);
        link(ownerId, consumer);
      }
    }
    if (exampleScalarDistance.slot.exampleDistance) {
      // An incomplete const can make the compiler omit typed edges (ordinary
      // Text, statement conditions, and other expression owners). Check the
      // dependency closure on an exact private completion before deleting it.
      // The fixed ordinary point is a legal witness even when used twice.
      const fixedId = Object.values(scope.fixedOperandStatementIds)[0];
      const fixedIndex = fixedId && root.statementMap.statementIndexByStatementId?.get(fixedId);
      const fixed = typeof fixedIndex === "number" ? authored.statements[fixedIndex] : undefined;
      if (fixed?.kind !== "element" || fixed.category !== "point") return;
      const { from, to } = exampleScalarDistance.slot.range;
      const source = authored.sourceMap.source;
      const completedSource = source.slice(0, from) + fixed.name + source.slice(to);
      const witness = prepareSourceSemanticGraphCandidate(completedSource, {
        ...bindingAnalysis, statements: authored.statements, moduleRuntimeContext: context,
        moduleSemanticAnalysis: root.moduleSemanticAnalysis
      }, oldIds);
      if (!witness?.context.valid) return;
      const checked = compile(witness.parsed, {
        ...options, sourceRevision: witness.sourceRevision, assignedStatementIds: oldIds,
        moduleRuntimeContext: witness.context, skipScalarGeometryUnassignedDraft: true
      });
      if (!checked.document || checked.diagnostics.some(item => item.severity === "error") ||
          !checked.typedDependencyGraph || checked.bindingAnalysis?.catalog.bindingsById.get(selectedBindingId)?.statementIndex !== index ||
          [...oldIds].some(([at, id]) =>
            checked.statementMap?.statementIdByStatementIndex?.get(at) !== id)) return;
      const graphReaders = new Set<string>();
      for (const edge of checked.typedDependencyGraph.edges) {
        if (edge.to.kind !== "binding" || edge.to.id !== selectedBindingId) continue;
        if (edge.to.statementIndex !== index) return;
        const reader = oldIds.get(edge.from.statementIndex);
        if (edge.reason || !reader || !distanceClosure.has(reader)) return;
        graphReaders.add(reader);
      }
      if ([...distanceClosure].some(id => id !== ownerId && !graphReaders.has(id))) return;
    }
  }
  const excluded = seeds;
  const queue = [...seeds];
  for (let cursor = 0; cursor < queue.length; cursor += 1) {
    for (const consumer of downstreamForOmission(queue[cursor]!)) {
      if (!consumer) return;
      if (!excluded.has(consumer)) {
        excluded.add(consumer);
        queue.push(consumer);
      }
    }
  }
  if (ordinarySeedDefinitions.size && [...copyOwners].some(([index, copy]) =>
      !copySeeds.has(index) && excluded.has(copy.id))) {
    // A resolved authored read of the statement's own final geometry is a
    // true self-cycle, unlike internal typed edges between its stages.
    if (authoredEdges.some(edge => edge.readsOwnFinalGeometry && excluded.has(edge.consumer)) ||
        hasDraftDependencyCycle(excluded, consumers)) return;
  }
  if (wholeMeasurement?.fixedOperands.some(operand=>excluded.has(operand.sourceStatementId))) return;
  if (moduleAngle && excluded.has(moduleAngle.fixedPointId)) return;
  if (bezierProof && (Object.values(bezierProof.fixedPointIds).some(id => id && excluded.has(id)) ||
      authoredEdges.some(edge => edge.readsOwnFinalGeometry && excluded.has(edge.consumer)) ||
      hasDraftDependencyCycle(excluded, consumers))) return;
  if ([...targets.values()].some(slots => slots.some(slot =>
      slot.coordinateDistanceFixedPointId && excluded.has(slot.coordinateDistanceFixedPointId)))) return;
  const indexById = root.statementMap.statementIndexByStatementId;
  if (!indexById) return;
  if (exampleScalarDistance) {
    if (Object.values(exampleScalarDistance.scope.fixedOperandStatementIds).some(id => excluded.has(id)) ||
        [...distanceClosure].some(id => !excluded.has(id))) return;
    for (const id of excluded) {
      if (id === distanceOwnerId) continue;
      const at = indexById.get(id);
      const dependent = at === undefined ? undefined : authored.statements[at];
      if (dependent?.enclosing?.branch !== "then" ||
          oldIds.get(dependent.enclosing.statementIndex) !== exampleScalarDistance.scope.enclosingStatementId) return;
      if (!exampleScalarDistance.allowExpandedReaders) {
        if (!distanceClosure.has(id)) return;
        continue;
      }
      const ordinaryDrawable = dependent.kind === "element" && !dependent.exported && !dependent.extractPart &&
        (dependent.category === "point" || dependent.category === "line" || dependent.category === "curve" ||
          dependent.category === "path");
      const ordinaryScalar = dependent.kind === "typedDeclaration" && !dependent.exported &&
        dependent.valueType?.kind === "number";
      if (dependent.opensBlock || (!ordinaryDrawable && !ordinaryScalar)) return;
    }
  }
  for (const id of excluded) {
    const index = indexById.get(id);
    const statement = index === undefined ? undefined : authored.statements[index];
    if (!statement || statement.opensBlock || (statement.kind !== "moduleInstance" &&
      !((statement.kind === "element" && !statement.exported && (!statement.extractPart || copyMembers.has(id) || extractMembers.has(id))) ||
        (statement.kind === "extract" && index !== undefined && (copyOwners.get(index)?.id === id || extractOwners.get(index)?.id === id)) ||
        (statement.kind === "typedDeclaration" && !statement.exported)))) return;
  }
  const retained = projectUnassignedAuthoredStatements(authored, oldIds, excluded);
  if (!retained) return;
  const ids = projectStatementIndexMap(oldIds, retained.indexes);
  if (!ids) return;
  const retainedStatements = retained.parsed.statements.slice();
  for (const definition of root.moduleSemanticAnalysis.definitions) {
    for (const slot of definition.exports) {
      if (!excluded.has(slot.exportedStatementId)) continue;
      const source = slot.sourceSlot;
      const index = source && retained.indexes.get(source.blockStatementIndex);
      const block = index === undefined ? undefined : retainedStatements[index];
      const authoredSlot = source && block?.kind === "moduleExportBlock" ? block.entries[source.entryIndex] : undefined;
      if (!source || index === undefined || block?.kind !== "moduleExportBlock" || !authoredSlot ||
          source.targetStatementId !== slot.exportedStatementId || oldIds.get(source.blockStatementIndex) !== source.blockStatementId ||
          authoredSlot.name !== source.name || authoredSlot.nameSpan.start !== source.nameSpan.start ||
          authoredSlot.nameSpan.end !== source.nameSpan.end) return;
      retainedStatements[index] = { ...block, entries: block.entries.map((entry, at) =>
        at === source.entryIndex ? { ...entry, unassignedDraftExcluded: true } : entry) };
    }
  }
  const parsed = { ...retained.parsed, statements: retainedStatements };
  const graph = projectAuthoringRootOnSavedGraph(context.graph, parsed, ids, [moduleDeclarationContributor]);
  if (!graph) return;
  const projectedContext = createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph));
  if (!projectedContext.valid || JSON.stringify(authoredGeometryEdges(projectedContext).map(edge => edge.key).sort()) !==
    JSON.stringify(authoredEdges.filter(edge => !excluded.has(edge.consumer)).map(edge => edge.key).sort())) return;

  const projectedDocument = projectedContext.documentFor(projectedContext.rootDocumentId);
  if (scalarDefinitionId && (!projectedDocument || JSON.stringify(authoredModuleScalarEdges(projectedDocument, scalarDefinitionId, includeAdditionalConsumers).map(edge => edge.key).sort()) !==
      JSON.stringify(scalarEdges.filter(edge => !excluded.has(edge.consumer)).map(edge => edge.key).sort()))) return;

  const exportKeys = (value: typeof root.moduleSemanticAnalysis, omit?: ReadonlySet<string>) => value.definitions.flatMap(definition =>
    definition.exports.flatMap(slot => omit?.has(slot.exportedStatementId) ? [] : [JSON.stringify([
      definition.statementId, slot.name, slot.kind, slot.exportedStatementId, slot.sourceSlot?.blockStatementId,
      slot.sourceSlot?.entryIndex
    ])])).sort();
  const projectedRoot = projectedContext.analysisFor(projectedContext.rootDocumentId);
  if (!projectedRoot || JSON.stringify(exportKeys(root.moduleSemanticAnalysis, excluded)) !==
    JSON.stringify(exportKeys(projectedRoot))) return;
  const retainedModuleEdges = importedUnassignedModuleGeometryEdges(projectedContext, includeAdditionalConsumers);
  if (!retainedModuleEdges ||
      JSON.stringify(retainedModuleEdges) !== JSON.stringify(moduleEdges.filter(edge => !excluded.has(edge.consumerId)))) return;
  const projected = compile(parsed, {
    ...options,
    assignedStatementIds: ids,
    assignedIntermediateIds: projectStatementIndexMap(options.assignedIntermediateIds, retained.indexes),
    assignedElementIds: projectStatementIndexMap(options.assignedElementIds, retained.indexes),
    moduleRuntimeContext: projectedContext
  });
  if (!projected.document || projected.diagnostics.some(item => item.severity === "error") ||
      [...ids].some(([index, id]) => projected.statementMap?.statementIdByStatementIndex?.get(index) !== id)) return;
  // A public fixed operand may remain deferred in Source analysis. The
  // existing edge proof identifies its exact publication; require that the
  // retained graph lowers it to that same concrete occurrence and type.
  for (const index of authoredExampleSlots) {
    const sites = authoredExampleGeometrySites(authored, root, index);
    if (!sites) return;
    for (const { consumerId, site } of sites) {
      const reference = site.reference;
      if (reference.resolution !== "deferred") continue;
      const target = reference.target;
      if (target?.kind !== "deferredModuleExport") return;
      const edges = moduleEdges.filter(edge => edge.consumerId === consumerId && edge.producerId === target.instanceStatementId &&
        edge.exportName === target.exportName && edge.argument === site.parameterKey && edge.from === site.span.start && edge.to === site.span.end);
      const edge = edges.length === 1 ? edges[0] : undefined;
      const instance = projectedContext.instanceFor(target.instanceIdentity);
      const binding = projected.moduleGeometryRuntime?.resolvePublishedGeometryInput?.(target, []);
      if (!edge || !instance || !binding ||
          binding.exported.exportedIdentity?.documentId !== edge.exportDocumentId ||
          binding.exported.exportedIdentity.localIdentity !== edge.exportStatementId ||
          binding.exported.ownerModuleDefinitionStatementId !== edge.exportDefinitionId) return;
      const path = projectedContext.runtimePathForInstance([], instance);
      if (binding.instancePath.length !== path.length || path.some((part, ordinal) => binding.instancePath[ordinal] !== part)) return;

      const input = binding.input;
      const expected = target.expectedInterfaceType ?? target.expectedGeometryKind;
      if (input.kind === "coordinate") {
        // An inline coordinate can be an exact supplied point parameter. Its
        // typed coordinate belongs to the canonical argument binding, not to
        // a missing synthetic drawable or to the caller's argument spelling.
        if (expected !== "point" || target.pointKey || target.stagePath?.length ||
            binding.coordinate?.x?.type?.kind !== "number" || binding.coordinate.y?.type?.kind !== "number") return;
        continue;
      }
      if ((input.kind !== "drawable" && input.kind !== "geometryValue") ||
          (target.pointKey !== undefined && input.pointKey !== target.pointKey) ||
          (target.stagePath && JSON.stringify(input.stagePath) !== JSON.stringify(target.stagePath)) ||
          !isModuleGeometryInterfaceAssignable(input.geometryType, expected)) return;
      const graph = projected.typedDependencyGraph;
      if (!graph) return;
      if (input.kind === "drawable") {
        // Forwarded parameters can name a caller or sibling drawable. The
        // binding proves its provenance; the retained graph proves that the
        // resolved drawable and its exact requested stage still exist.
        if (!projected.document.elements.some(element => element.id === input.elementId) ||
            !graph.evaluationOrder.includes(input.elementId) ||
            (input.stagePath?.length && !(input.stagePath.length === 1 && ["base", "final"].includes(input.stagePath[0]!)) &&
              !graph.transformationPlans.some(plan => plan.outputStages.some(stage => stage.ownerId === input.elementId &&
                JSON.stringify(stage.stagePath) === JSON.stringify(input.stagePath))))) return;
        continue;
      }
      if (input.occurrence.mappedMemberIndex !== undefined || input.occurrence.runtimeGeneration !== undefined ||
          (input.stagePath?.length && (input.stagePath.length !== 1 || input.stagePath[0] !== "final"))) return;
      const key = geometryValueOccurrenceKey(input.occurrence);
      const program = projected.geometryValueProgram?.filter(entry => geometryValueOccurrenceKey(entry.occurrence) === key);
      const value = program?.length === 1 ? program[0] : undefined;
      if (!value || value.sourceStatementId !== input.occurrence.sourceStatementId || value.lazy ||
          !isModuleGeometryInterfaceAssignable(value.declaredInterfaceType, input.pointKey ? "path" : expected) ||
          graph.geometryValueExecutionPositionByOccurrence.get(key) !== value.executionPosition) return;
    }
  }
  if (sharedTextAnchor && excluded.size !== 1) return;
  if (wholeMeasurement) {
    // The static tuple projection admits exactly numeric const and drawable
    // release owners. Preserve the established one-hole angle path for other
    // reader families until their runtime closure proof also migrates.
    const staticClosure = [...excluded].every(id=>{
      const index=indexById.get(id);
      const owner=index===undefined?undefined:authored.statements[index];
      return owner?.kind==="typedDeclaration" && owner.valueType?.kind==="number" ||
        owner?.kind==="element" && !!moduleGeometryInterfaceTypeOfElement(owner) && !owner.extractPart;
    });
    if(!staticClosure){
      if(!moduleAngle)return;
      wholeMeasurement=undefined;
    }
  }
  if (wholeMeasurement) {
    const useIndex = root.statementMap.statementIndexByStatementId?.get(wholeMeasurement.scalarId);
    if (useIndex === undefined) return;
    const select = bindingAnalysis.sourceLexicalNamespace?.geometryArraySemanticAnalysis?.resolveGeometryStageSelection;
    const fixedOperands = wholeMeasurement.fixedOperands.map(operand => {
      const statementIndex = root.statementMap.statementIndexByStatementId?.get(operand.sourceStatementId);
      const stagePath = operand.stagePath ?? (select && statementIndex !== undefined ? select({
        statementId: operand.sourceStatementId, statementIndex, useStatementIndex: useIndex, members: []
      }).stagePath : undefined);
      return {...operand,stagePath};
    });
    if (fixedOperands.some(operand=>!operand.stagePath)) return;
    return { compiled: projected, excludedStatementIds: excluded,
      measurementSource: {...wholeMeasurement,fixedOperands}, missingScalarGeometryOwnerStatementId: wholeMeasurement.scalarId };
  }
  if (moduleAngle) {
    const instanceId = moduleAngle.slot.exampleInstanceIds?.[0];
    const instance = instanceId && root.moduleSemanticAnalysis.instancesByStatementId.get(instanceId);
    if (!instance) return;
    return { compiled: projected, excludedStatementIds: excluded, missingScalarGeometryOwnerStatementId: moduleAngle.scalarId,
      missingScalarGeometryBindingId: moduleScalarBindingIdFor(context.runtimePathForInstance([], instance),
        moduleAngle.definitionId, moduleAngle.scalarId),
      moduleAnglePointOwners: new Set(moduleAngle.allowedPointIds.filter(id => !excluded.has(id))) };
  }
  if (lengthClosure) {
    const instanceId = solePointMarker?.marker.exampleInstanceIds?.[0];
    const instance = instanceId && root.moduleSemanticAnalysis.instancesByStatementId.get(instanceId);
    if (!instance) return;
    return { compiled: projected, excludedStatementIds: excluded, moduleLengthClosure: {
      definitionId: lengthClosure.definitionId,
      readerBindingId: moduleScalarBindingIdFor(context.runtimePathForInstance([], instance),
        lengthClosure.definitionId, lengthClosure.readerId)
    } };
  }
  if (distanceBindingId && distanceOwnerId) {
    return { compiled: projected, excludedStatementIds: excluded, missingScalarGeometryOwnerStatementId: distanceOwnerId,
      missingScalarGeometryBindingId: distanceBindingId };
  }
  if (bezierProof) return { compiled: projected, excludedStatementIds: excluded, moduleBezierAngle: {
    proof: bezierProof, pointOwnerIds: new Set(bezierProof.allowedPointIds.filter(id => !excluded.has(id)))
  } };
  return { compiled: projected, excludedStatementIds: excluded };
};
