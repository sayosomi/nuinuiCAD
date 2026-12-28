import { mergeWitnessReferenceDiagnostic } from "./dslDiagnosticFactIdentity";
import { numericReferenceSourceSitesInStatement } from "./dslScalarGeometryCall";
import { isNumericExpression,makeNumericExpression } from "../geometry/numericExpressions";
import { numericVacancySourceDiagnostics } from "./dslNumericVacancyDiagnostics";
import { unassignedSlotBlankDiagnosticMatches, aggregateMarkerDiagnosticMatches } from "./moduleUnassignedReference";
import { isStaticNamedAuthoredScope } from "./sourceOwnership";
import { parseDslAuthoredTransformationTarget, parseDslSourceReference } from "./dslReferenceTokens";
import { resolveAuthoredSourceGeometryDeclaration } from "./sourceLexicalNamespaceIndex";
import { canonicalTransformationStageIdentity } from "./moduleSegmentMoveProof";
import { collectTransformationPrefixDeclarationsForSource } from "./dslCompiler";
import { moduleOwnerIndexOf } from "./moduleSemanticAnalysis";
import { transformationPrefixName, transformationStageKey } from "./transformationRecipes";
import { measurementDraftSourceFor,parameterMeasurementSourceFor, documentMeasurementCompletionWitness } from "./dslMeasurementDraftSource";
import { bindingIdForStableStatementId } from "../scalars/bindingCatalog";
import { authoredReferenceSlotOwnerFor, extractUnassignedSlotsFor, transformCopyHeadFor } from "./dslUnassignedReference";
import { generatedMemberCensus, generatedReferenceSlotsInHead, generatedMarkerSetMatches, sameGeneratedMarkerSource } from "./dslGeneratedReferenceSource";
import { projectAuthoringRootOnSavedGraph } from "../document/multiDocumentImportGraph";
import { analyzeMultiDocumentModuleSemantics, moduleDeclarationContributor } from "../document/multiDocumentModuleSemantics";
import type { CompileDslDocumentOptions, CompiledDslDocument } from "./dslDocument";
import { projectUnassignedAuthoredStatements, sameRetainedEdges, type UnassignedReferenceDraft } from "./dslUnassignedReferenceProjection";
import { prepareSourceSemanticGraphCandidate } from "../document/sourceSemanticRenameCandidate";
import { projectStatementIndexMap } from "./exampleSourceProjection";
import {
  authoredExampleGeometrySites, importedUnassignedModuleGeometryEdges, type GraphUnassignedReferenceTarget
} from "./moduleUnassignedReference";
import { createModuleRuntimeContext, type ModuleRuntimeContext, type ModuleRuntimeDocument } from "./moduleRuntimeContext";
import { unwrapModuleGeometrySourceTarget, type ModuleGeometryReferenceSite, type ModuleScalarExpressionSemantic } from "./moduleSemanticTypes";
import { moduleAngleMarkerFor } from "./moduleAngleUnassignedReference";
import { moduleScalarBindingIdFor } from "../scalars/moduleScalarRuntime";
import { authoredRuntimeSourceOccurrences, exactModuleDefinitionRuntimePaths, sourceOwnerForRuntimeElementId } from "./sourceOwnership";
import { typedDependencyEndpointId, type TypedDependencyEdge, type TypedDependencyEndpoint } from "../scalars/typedDependencyGraph";
import { geometryValueOccurrenceKey } from "../model/geometryValueOccurrence";
import { isModuleGeometryInterfaceAssignable, moduleGeometryInterfaceTypeOfElement } from "./moduleGeometryInterfaces";
import type { DslDiagnostic, ParseDslResult } from "./dslTypes";
import { exactPhysicalSpan } from "./dslDiagnosticSpan";
import type { DslPhysicalSpan } from "./logicalStatementSourceMap";

type AuthoredAnonymousStage = {
  documentId: ModuleRuntimeContext["rootDocumentId"];
  ownerId: string;
  ownerIndex: number;
  definitionId: string | null;
  transformationId: string;
  transformationIndex: number;
  stagePath: readonly string[];
  identity: readonly unknown[];
};

const authoredGeometryEdges = (context: ModuleRuntimeContext, proveAnonymous = false) => {
  const root = context.documentFor(context.rootDocumentId);
  if (!root) return [];
  const parsed = context.graph.nodes.get(context.rootDocumentId)?.artifact.parsed;
  let prefixes: ReturnType<typeof collectTransformationPrefixDeclarationsForSource> | undefined;
  const anonymousStageFor = (ownerId: string, ownerIndex: number, stagePath?: readonly string[]): AuthoredAnonymousStage | undefined => {
    if (stagePath?.length !== 1) return;
    const match = /^\$prefix:(0|[1-9]\d*)$/.exec(stagePath[0]!);
    if (!match) return;
    const transformationIndex = Number(match[1]);
    prefixes ??= collectTransformationPrefixDeclarationsForSource({
      statements: root.statements, stableStatementIdByIndex: root.statementIdByStatementIndex,
      sourceNamespace: root.sourceLexicalNamespace,
      stagedAuthoredEndpoint: root.moduleSemanticAnalysis.stagedRootScalarReferenceRoles
    });
    const author = root.statements[transformationIndex];
    const transformationId = root.statementIdByStatementIndex.get(transformationIndex);
    if (!transformationId || root.statementMap.statementIndexByStatementId?.get(transformationId) !== transformationIndex ||
        author?.kind !== "transformation" || author.stageName !== null ||
        stagePath[0] !== transformationPrefixName(transformationIndex) ||
        prefixes.get(ownerId)?.filter(declaration => declaration.occurrenceIndex === undefined &&
          declaration.stagePath.length === 1 && declaration.stagePath[0] === stagePath[0]).length !== 1) return;
    const authorSource = parsed?.logicalStatementByRangeFrom.get(author.documentRange.from);
    if (!authorSource || authorSource.range.to !== author.documentRange.to ||
        authorSource.range.sourceRevision !== author.sourceRevision) return;
    const definitionIndex = moduleOwnerIndexOf(root.statements, transformationIndex);
    if (moduleOwnerIndexOf(root.statements, ownerIndex) !== definitionIndex) return;
    const definitionId = definitionIndex === null ? null : root.statementIdByStatementIndex.get(definitionIndex);
    if (definitionId === undefined) return;
    return { documentId: root.documentId, ownerId, ownerIndex, definitionId, transformationId, transformationIndex, stagePath,
      identity: [root.documentId, ownerId, definitionId, transformationId, author.construction,
        author.sourceRevision, author.documentRange.from, author.documentRange.to, authorSource.logicalText] };
  };
  const result: { consumer: string; producer: string; key: string; canonicalKey: string;
    anonymousStage?: AuthoredAnonymousStage; readsOwnFinalGeometry: boolean;
    rejectedTypeSpan?: DslPhysicalSpan }[] = [];
  const add = (consumer: string, sites: readonly ModuleGeometryReferenceSite[]) => {
    const consumerIndex = root.statementMap.statementIndexByStatementId?.get(consumer);
    const consumerStatement = consumerIndex === undefined ? undefined : root.statements[consumerIndex];
    for (const site of sites) {
      if (site.runtimeOnly) continue;
      const rejected = site.reference.resolution === "invalid" && !site.reference.target
        ? site.reference.rejectedTypeTarget : undefined;
      const input = rejected ?? (site.reference.resolution === "resolved" ? site.reference.target : null);
      if (!input) continue;
      const resolved = unwrapModuleGeometrySourceTarget(input);
      const target = resolved.target;
      if ((target.kind !== "sourceGeometry"&&target.kind!=="geometryValue") || target.identity?.documentId !== context.rootDocumentId ||
          root.statementIdByStatementIndex.get(target.statementIndex) !== target.identity.localIdentity) continue;
      const producer = target.identity.localIdentity;
      const rejectedTypeSpan = rejected && consumerStatement && parsed && site.reference.nameSpan
        ? exactPhysicalSpan({ sourceMap: parsed.sourceMap, logicalStatementByRangeFrom: parsed.logicalStatementByRangeFrom },
          consumerStatement, site.reference.nameSpan) : undefined;
      if (rejected && !rejectedTypeSpan) continue;
      const anonymousStage = proveAnonymous && target.kind === "sourceGeometry" && !rejected
        ? anonymousStageFor(producer, target.statementIndex, target.stagePath) : undefined;
      const keyFor = (stage: unknown) => JSON.stringify([consumer, producer, site.parameterKey, site.span,
        target.kind === "sourceGeometry" ? target.category : target.declaredInterfaceType, stage, resolved.pointKey,
        ...(rejected ? ["rejected-type"] : [])]);
      result.push({
        consumer, producer,
        key: keyFor(target.stagePath),
        canonicalKey: keyFor(anonymousStage ? { authoredStage: anonymousStage.identity } : target.stagePath),
        ...(anonymousStage ? { anonymousStage } : {}),
        readsOwnFinalGeometry: consumer === producer && target.stagePath?.length === 1 && target.stagePath[0] === "final",
        ...(rejectedTypeSpan ? { rejectedTypeSpan } : {})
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
  while (enclosing && enclosing.statementIndex !== owner.definitionIndex) {
    const group = authored.statements[enclosing.statementIndex];
    if (!isStaticNamedAuthoredScope(group) || enclosing.branch !== "then") return null;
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
const authoredScalarEdges = (root: ModuleRuntimeDocument, definitionId?: string, includeAdditionalConsumers = false) => {
  const definition = definitionId ? root.moduleSemanticAnalysis.definitionsByStatementId.get(definitionId) : undefined;
  const edges: { consumer: string; producer: string; key: string }[] = [];
  if (definitionId && !definition) return edges;
  const ids = root.statementIdByStatementIndex;
  const members = definition && new Set(definition.bodyStatementIds);
  const proven = (target: {
    statementIndex: number; statementId: string; identity?: { documentId: string; localIdentity: string }
  }) => ids.get(target.statementIndex) === target.statementId && (!members || members.has(target.statementId)) &&
    target.identity?.documentId === root.documentId && target.identity.localIdentity === target.statementId;
  const addEdge = (consumer: string, producer: string, evidence: readonly unknown[]) =>
    edges.push({ consumer, producer, key: JSON.stringify([consumer, producer, ...evidence]) });
  const add = (consumer: string, expr: ModuleScalarExpressionSemantic) => {
    for (const { target, span, resolution } of expr.references) {
      if (resolution !== "resolved" || !target) continue;
      if(definition){
        if(target.kind!=="moduleLocal"||target.carryBindingId||!proven(target))continue;
      }else if(target.kind!=="documentBinding"||!proven(target)||target.bindingId!==bindingIdForStableStatementId(target.statementId))continue;
      addEdge(consumer, target.statementId, [target.kind, span]);
    }
    for (const { reference, span, builtinName, argumentIndex, expectedGeometryType, endpointKey } of expr.geometryBuiltinArguments) {
      const target = reference.target;
      if (reference.resolution !== "resolved" || (target?.kind !== "sourceGeometry"&&target?.kind!=="geometryValue") || !proven(target)) continue;
      addEdge(consumer, target.statementId, ["builtinArgument", span, builtinName, argumentIndex, expectedGeometryType,
        endpointKey, target.kind==="sourceGeometry"?target.category:target.declaredInterfaceType, target.stagePath, target.pointKey]);
    }
    for (const { resolution, target, span, property } of expr.geometryProperties) {
      if (resolution !== "resolved" || (target?.kind !== "sourceGeometryProperty"&&target?.kind!=="geometryValueProperty") || !proven(target)) continue;
      addEdge(consumer, target.statementId, ["geometryProperty", span, property, target.property,
        target.kind==="sourceGeometryProperty"?target.category:target.declaredInterfaceType, target.stagePath, target.pointKey]);
    }
  };
  if(!definition){
    const analysis=root.moduleSemanticAnalysis;
    for(const [consumer,site] of analysis.rootScalarExpressionsByStatementId)add(consumer,site.expression);
    for(const [consumer,sites] of analysis.rootElementScalarExpressionsByStatementId)for(const site of sites)add(consumer,site.expression);
    if(includeAdditionalConsumers){
      for(const [consumer,sites] of analysis.rootOptionalTextHolesByStatementId??[])for(const site of sites)add(consumer,site.expression);
      for(const instance of analysis.instances){
        if(instance.callerModuleDefinitionStatementId || ids.get(instance.statementIndex)!==instance.statementId)continue;
        for(const binding of instance.parameterBindings)if(binding.state==="supplied"&&binding.value?.kind==="scalar")add(instance.statementId,binding.value.expression);
      }
    }
    return edges;
  }
  for (const value of definition.localScalars) {
    if (value.initializer && ids.get(value.statementIndex) === value.statementId) add(value.statementId, value.initializer);
  }
  for (const statement of definition.bodyStatements) {
    if (ids.get(statement.statementIndex) !== statement.statementId) continue;
    for (const site of statement.scalarExpressions) add(statement.statementId, site.expression);
    if (includeAdditionalConsumers) {
      for (const site of statement.textTemplateHoles) add(statement.statementId, site.expression);
      const instance = root.moduleSemanticAnalysis.instancesByStatementId.get(statement.statementId);
      if (instance?.callerModuleDefinitionStatementId === definition.statementId && instance.statementIndex === statement.statementIndex) {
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
  const pureSeedDefinitions=new Set<string>();
  let pureSeed=false;
  const extractSeeds = new Map<number, ReturnType<typeof extractUnassignedSlotsFor>>();
  const copyMembers = new Set<string>();
  const markerRanges: { from: number; to: number; allowsScalarMarkerDiagnostic: boolean }[] = [];
  let moduleAngle: ReturnType<typeof moduleAngleMarkerFor>;
  let wholeMeasurement: ReturnType<typeof measurementDraftSourceFor>;
  let parameterMeasurement: ReturnType<typeof parameterMeasurementSourceFor>;
  const allTargets = [...targets.values()].flat();
  const numericVacancy=allTargets.some(slot=>slot.numericVacancy);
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
      const measurement = measurementDraftSourceFor(authored,context,index);
      if (measurement) {
        if (wholeMeasurement) return;
        wholeMeasurement = measurement;
      }
    }
    const markers = targets.get(index) ?? [];
    if(markers.some(marker=>marker.parameterMeasurement)){
      const proof=parameterMeasurementSourceFor(authored,context,index);
      if(parameterMeasurement||!proof||markers.length!==proof.slots.length||targets.size!==1||
         markers.some(slot=>!slot.parameterMeasurement||!proof.slots.some(source=>source.structuredSlot?.index===slot.structuredSlot?.index&&
           source.range.from===slot.range.from&&source.range.to===slot.range.to)))return;
      parameterMeasurement=proof;
    }
    if (markers.length) {
      if(markers.some(marker=>marker.pureConstruction||marker.numericVacancy)){
        // Typed scalar and geometry vacancies can coexist in a direct
        // construction or a resolved Module call. Their own slot authorities
        // and the diagnostic-only witness prove the distinct physical cells.
        if(markers.some(marker=>!marker.pureConstruction&&!marker.numericVacancy)&&
           (markers.some(marker=>marker.pureConstruction)||(statement.kind!=="element"&&statement.kind!=="moduleInstance")||
            markers.some(marker=>!marker.numericVacancy&&(marker.structuredSlot||marker.phase||marker.parameterMeasurement))))return;
        const scope=authoredReferenceSlotOwnerFor(authored.statements,statement);
        if(!scope)return;
        pureSeed=true;
        if(scope.kind==="module"){
          const definitionId=oldIds.get(scope.definitionIndex);if(!definitionId)return;
          pureSeedDefinitions.add(definitionId);ordinarySeedDefinitions.add(scope.definitionIndex);
        }
      }
      if (markers.length === 1 && markers[0]!.label === "start" && statement.kind === "element") {
        solePointMarker = { index, marker: markers[0]! };
      }
      if (markers.some(marker => marker.authoredExampleStatementId)) authoredExampleSlots.add(index);
      const id = oldIds.get(index);
      if (!id) return;
      if (statement.kind === "extract" && !markers.every(marker=>marker.numericVacancy)&&!generatedMarkerSetMatches(generatedReferenceSlotsInHead(authored, statement), markers)) return;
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
        allowsScalarMarkerDiagnostic: !!marker.pureConstruction || !!marker.moduleBezierAngle || !!angle || !!wholeMeasurement || !!parameterMeasurement || marker.structuredSlot?.field === "lengthReceiver" ||
          (marker.structuredSlot?.field === "coordinateReceiver" || marker.structuredSlot?.field === "coordinateAngle" || marker.structuredSlot?.field === "coordinateDistance") })));
    }
  }
  const copyOwners = new Map<number, { id: string; members: readonly string[] }>();
  // A complete copy can transitively read an ordinary incomplete Module
  // drawable. Index its exact head/parts before building the closure, even
  // when the copy itself contributes no marker.
  if (copySeeds.size || ordinarySeedDefinitions.size) {
    for (const [index, statement] of authored.statements.entries()) {
      if (statement.kind !== "extract" || statement.declaration !== "transformCopy") continue;
      const owner = transformCopyHeadFor(authored, index);
      const census = owner && generatedMemberCensus(authored.statements, oldIds, index);
      if (!owner || !census || [...census.members.values()].some(member => copyMembers.has(member.id))) continue;
      const { id, members } = census;
      if (!copySeeds.size) {
        const scope = authoredReferenceSlotOwnerFor(authored.statements, owner);
        if (scope?.kind !== "module" || !ordinarySeedDefinitions.has(scope.definitionIndex)) continue;
      }
      const ids = [...members.values()].map(member => member.id);
      ids.forEach(member => copyMembers.add(member));
      copyOwners.set(index, { id, members: ids });
    }
    if ([...copySeeds].some(index => !copyOwners.has(index))) return;
  }
  const extractMembers = new Set<string>();
  const extractOwners = new Map<number, {id: string; members: readonly string[]}>();
  if (extractSeeds.size) {
    for (const [index, markers] of extractSeeds) {
      const head = authored.statements[index];
      const census = generatedMemberCensus(authored.statements, oldIds, index);
      if (head?.kind !== "extract" || head.declaration !== "extract" || !census ||
          [...census.members.values()].some(member => extractMembers.has(member.id))) return;
      const leaves = generatedReferenceSlotsInHead(authored, head);
      for (const marker of markers) {
        if (leaves.filter(leaf => sameGeneratedMarkerSource(leaf, marker)).length !== 1) return;
        if (!marker.structuredSlot) continue;
        const member = census.members.get(marker.structuredSlot.index);
        if (!member || member.name !== marker.structuredSlot.name) return;
        seeds.add(member.id);
      }
      for (const member of census.members.values()) extractMembers.add(member.id);
      extractOwners.set(index, { id: census.id, members: [...census.members.values()].map(member => member.id) });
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
  if(parameterMeasurement&&(wholeMeasurement||moduleAngle||bezierProof||seeds.size!==1||
     markerRanges.length!==parameterMeasurement.slots.length))return;
  const activeMeasurement=wholeMeasurement??parameterMeasurement;
  if (!seeds.size || (moduleAngle && (seeds.size !== 1 || markerRanges.length !== 1) && !mixedOrdinaryId) ||
      authored.unassignedReferenceStatementIndexes?.some(index => {
    const id = oldIds.get(index);
    return !id || !seeds.has(id);
  })) return;
  const markerDiagnostic = (diagnostic: DslDiagnostic) =>
    [...targets].some(([index,slots])=>slots.some(slot=>unassignedSlotBlankDiagnosticMatches(authored,index,slot,diagnostic)||
      aggregateMarkerDiagnosticMatches(authored,slot,diagnostic))) ||
    diagnostic.physicalSpan?.sourceRevision === authored.sourceRevision &&
    diagnostic.physicalSpan.segments.length > 0 && diagnostic.physicalSpan.segments.every(segment =>
      markerRanges.some(marker =>
        (diagnostic.code === "invalid-source-reference" ||
          marker.allowsScalarMarkerDiagnostic && diagnostic.code === "module-unexpected-token") &&
        segment.from >= marker.from && segment.to <= marker.to));
  const scalarClosure = seeds.size === 1 && markerRanges.length === 1 && solePointMarker
    ? scalarClosureForModuleSegment(authored, root, solePointMarker.index, solePointMarker.marker) : null;
  const lengthClosure = scalarClosure?.kind === "length" ? scalarClosure : null;
  const includeAdditionalConsumers = Boolean(moduleAngle || activeMeasurement || lengthClosure || bezierProof || pureSeed);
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
  if(pureSeedDefinitions.size>1)return;
  const scalarDefinitionId = activeMeasurement?.definitionId ?? moduleAngle?.definitionId ?? scalarClosure?.definitionId ?? bezierProof?.definitionId ?? [...pureSeedDefinitions][0];
  const scalarEdges = scalarDefinitionId || activeMeasurement || pureSeed ? authoredScalarEdges(root, scalarDefinitionId, includeAdditionalConsumers) : [];
  if (scalarClosure && !scalarEdges.some(edge => edge.consumer === scalarClosure.readerId &&
      edge.producer === scalarClosure.railId)) return;
  for (const { producer, consumer } of scalarEdges) link(producer, consumer);
  for (const { producer, consumer } of authoredEdges) link(producer, consumer);
  // Static recipe headers are authored consumers of their target owners.
  // A reached recipe omits all its exact targets together, so a partially
  // filled multi-target stage cannot publish an untransformed target.
  const stageTargets=new Map<string,readonly string[]>();
  for(const [index,statement] of authored.statements.entries()){
    if(statement.kind!=="transformation")continue;
    const id=oldIds.get(index),scope=authoredReferenceSlotOwnerFor(authored.statements,statement);
    if(!id||!scope||!statement.targets.length)continue;
    const endpoint=statement.construction==="extend"||statement.construction==="edge";
    const owners=statement.targets.map(item=>{
      const ordinary=parseDslSourceReference(item.source);
      const parsed=parseDslAuthoredTransformationTarget(item.source)??(ordinary.kind==="valid"?ordinary.reference:null);
      if(!parsed||parsed.occurrenceIndex!==null||parsed.path.absolute||
         (endpoint?parsed.property!=="start"&&parsed.property!=="end":parsed.property!==null))return null;
      const members=parsed.postfix?.filter(part=>part.kind==="member")??[];
      if(members.length>1||parsed.postfix?.some(part=>part.kind==="index"||part.optional))return null;
      const member=members[0]?.kind==="member"?members[0].name:undefined;
      const found=resolveAuthoredSourceGeometryDeclaration(root.sourceLexicalNamespace,index,parsed.path,member);
      if(!found||found.statementIndex>=index||oldIds.get(found.statementIndex)!==found.statementId)return null;
      const owner=authored.statements[found.statementIndex];
      if(owner?.kind!=="element"||owner.exported)return null;
      const sourceOwner=owner.extractPart?authored.statements[owner.extractPart.declarationIndex]:owner;
      if(!sourceOwner||JSON.stringify(authoredReferenceSlotOwnerFor(authored.statements,sourceOwner))!==JSON.stringify(scope))return null;
      return found.statementId;
    });
    if(owners.some(owner=>!owner))continue;
    const checked=owners.filter((owner):owner is string=>!!owner);
    stageTargets.set(id,checked);
    for(const owner of checked)link(owner,id);
  }
  // Module-occurrence rows aggregate value/drawable publications for base
  // snapshot evaluation; they are not authored consumers to be omitted.
  // Confirm the exact terminal aggregate membership in the canonical
  // materialization/program before excluding this structural edge. Unknown
  // or observed occurrences still fail closed under the ordinary closure.
  const structuralOccurrence=(edge:TypedDependencyEdge)=>{
    if(edge.from.kind!=="module-occurrence"||edge.kind!=="geometry"||edge.span!==null||edge.reason||edge.activation||
       edge.requiredness!=="required"||typed.reverseByEndpointId.get(typedDependencyEndpointId(edge.from))?.length)return false;
    const matches=bindingAnalysis.moduleMaterialization?.instanceBaseGeometrySnapshots.filter(snapshot=>
      edge.from.id==="module-occurrence:"+snapshot.instanceId)??[];
    const snapshot=matches[0];if(matches.length!==1||!snapshot)return false;
    if(edge.to.kind==="element")return snapshot.descendantIds.includes(edge.to.id);
    if(edge.to.kind!=="geometry-value")return false;
    const values=bindingAnalysis.geometryValueProgram?.filter(value=>geometryValueOccurrenceKey(value.occurrence)===edge.to.id)??[];
    const value=values[0],path=snapshot.instancePath;return values.length===1&&!!value&&!!path?.length&&
      value.occurrence.instancePath.length>=path.length&&path.every((step,i)=>value.occurrence.instancePath[i]===step);
  };
  const authoredEndpointId=(endpoint:TypedDependencyEndpoint)=>{
    const direct=oldIds.get(endpoint.statementIndex);
    const elementId=endpoint.kind==="element"?endpoint.id:endpoint.kind==="geometry-stage"||endpoint.kind==="transformation-recipe"||endpoint.kind==="style-property"?endpoint.ownerId:undefined;
    if(elementId&&bindingAnalysis.statementMap){
      const owner=sourceOwnerForRuntimeElementId({...bindingAnalysis,statementMap:bindingAnalysis.statementMap},elementId);
      if(owner){
        if(owner.sourceDocumentId&&owner.sourceDocumentId!==context.rootDocumentId)return undefined;
        return oldIds.get(owner.sourceStatementIndex)===owner.sourceStatementId?owner.sourceStatementId:undefined;
      }
      if(bindingAnalysis.moduleMaterialization?.originByRuntimeElementId.has(elementId))return undefined;
    }
    return direct;
  };
  for (const edge of typed.edges) {
    if(structuralOccurrence(edge))continue;
    const producer = authoredEndpointId(edge.to);
    const consumer = authoredEndpointId(edge.from);
    if (!producer || edge.reason) continue;
    link(producer, consumer ?? "");
  }

  // An unfinished root scalar can hide independent type errors in its
  // consumers, or make a retained conditional/Text/Record consumer silently
  // resolve an outer same-name binding. Build one private complete typed
  // graph against the same saved graph; this is source evidence only, not a
  // path/point feasibility or native edit authorization. Its actual typed
  // closure supplements the incomplete binding graph before any deletion.
  let documentMeasurementWitness:CompiledDslDocument|undefined;
  if(activeMeasurement&&!activeMeasurement.definitionId){
    const provisional=new Set(seeds);
    for(const producer of provisional)for(const consumer of consumers.get(producer)??[])provisional.add(consumer);
    const source=documentMeasurementCompletionWitness(authored,context,activeMeasurement,provisional);
    if(!source)return;
    const witness=prepareSourceSemanticGraphCandidate(source,{
      ...bindingAnalysis,statements:authored.statements,moduleRuntimeContext:context,
      moduleSemanticAnalysis:root.moduleSemanticAnalysis
    },oldIds);
    if(!witness?.context.valid)return;
    const checked=compile(witness.parsed,{
      ...options,sourceRevision:witness.sourceRevision,assignedStatementIds:oldIds,
      moduleRuntimeContext:witness.context,skipScalarGeometryUnassignedDraft:true
    });
    if(!checked.document||checked.diagnostics.some(item=>item.severity==="error")||!checked.typedDependencyGraph||
       [...oldIds].some(([index,id])=>checked.statementMap?.statementIdByStatementIndex?.get(index)!==id))return;
    documentMeasurementWitness=checked;
    for(const edge of checked.typedDependencyGraph.edges){
      const producer=oldIds.get(edge.to.statementIndex),consumer=oldIds.get(edge.from.statementIndex);
      if(producer&&!edge.reason)link(producer,consumer??"");
    }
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
    yield* stageTargets.get(producer) ?? [];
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
        authoredScalarEdges(root, standalone.definitionId).map(edge => edge.key) : []);
      if (scalarEdges.some(edge => ordinaryReaders.has(edge.producer) && !standaloneScalarKeys.has(edge.key)) ||
          moduleEdges.some(edge => edge.scalarRead &&
            (ordinaryReaders.has(edge.producerId) ||
              edge.exportDocumentId === context.rootDocumentId && ordinaryReaders.has(edge.exportStatementId)))) return;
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
  // A rejected typed consumer remains bound to its actual lexical owner.
  // Permit its *execution-only* omission only if that owner is already in
  // the unfinished closure and the exact diagnostic refers to this edge.
  // Preserve the diagnostic on authored Source; no outer-name fallback.
  const withheldSourceDiagnostics: DslDiagnostic[] = [];
  // After filling the last numeric vacancy an ordinary geometry cell may
  // remain. Continue checking occupied numeric source sites in that
  // ordinary closure whenever a canonical retained type witness is possible.
  const ordinaryNumericRemainder=!numericVacancy&&allTargets.every(slot=>!slot.structuredSlot&&!slot.phase&&!slot.parameterMeasurement)&&
    [...excluded].some(id=>{
      const index=root.statementMap.statementIndexByStatementId?.get(id);
      const statement=index===undefined?undefined:authored.statements[index];
      return !!statement&&numericReferenceSourceSitesInStatement(statement).some(site=>site.expression!==""&&
        isNumericExpression(makeNumericExpression(site.expression)));
    });
  if(numericVacancy||ordinaryNumericRemainder){
    const checked=numericVacancySourceDiagnostics(authored,{...bindingAnalysis,statements:authored.statements,moduleRuntimeContext:context,
      moduleSemanticAnalysis:root.moduleSemanticAnalysis},oldIds,targets,excluded);
    if(!checked&&numericVacancy)return;
    for(const diagnostic of checked??[]){
      const id=diagnostic.statementIndex===undefined?undefined:oldIds.get(diagnostic.statementIndex);
      // An error outside the original withheld closure prevents a valid
      // projection rather than authorizing the release of a different owner.
      if(!id||!excluded.has(id)){if(numericVacancy)return;continue;}
      withheldSourceDiagnostics.push(diagnostic);
    }
    // Retain independently known source reference errors when the canonical
    // type witness could not report the precise same failure as the resolver.
    for(const [id,diagnostics] of root.moduleSemanticAnalysis.rootScalarSourceReferenceDiagnostics??[]){
      if(!excluded.has(id))continue;
      for(const diagnostic of diagnostics){
        if(!markerDiagnostic(diagnostic))mergeWitnessReferenceDiagnostic(withheldSourceDiagnostics,diagnostic,authored.sourceRevision);
      }
    }
  }
  for (const diagnostic of root.moduleSemanticAnalysis.diagnostics) {
    if (diagnostic.severity !== "error" || markerDiagnostic(diagnostic)) continue;
    const matching = diagnostic.code === "module-geometry-type-mismatch" && diagnostic.physicalSpan?.sourceRevision === authored.sourceRevision
      ? authoredEdges.filter(edge => edge.rejectedTypeSpan?.sourceRevision === authored.sourceRevision &&
        JSON.stringify(edge.rejectedTypeSpan.segments) === JSON.stringify(diagnostic.physicalSpan!.segments))
      : [];
    if (matching.length !== 1 || !excluded.has(matching[0]!.producer) || !excluded.has(matching[0]!.consumer)) return;
    withheldSourceDiagnostics.push(diagnostic);
  }
  if (ordinarySeedDefinitions.size && [...copyOwners].some(([index, copy]) =>
      !copySeeds.has(index) && excluded.has(copy.id))) {
    // A resolved authored read of the statement's own final geometry is a
    // true self-cycle, unlike internal typed edges between its stages.
    if (authoredEdges.some(edge => edge.readsOwnFinalGeometry && excluded.has(edge.consumer)) ||
        hasDraftDependencyCycle(excluded, consumers)) return;
  }
  if(numericVacancy&&(scalarEdges.some(edge=>edge.producer===edge.consumer&&excluded.has(edge.consumer))||authoredEdges.some(edge=>edge.readsOwnFinalGeometry&&excluded.has(edge.consumer))||hasDraftDependencyCycle(excluded,consumers)))return;
  if (activeMeasurement && (activeMeasurement.fixedOperands.some(operand=>excluded.has(operand.sourceStatementId)) ||
      authoredEdges.some(edge=>edge.readsOwnFinalGeometry&&excluded.has(edge.consumer)) || hasDraftDependencyCycle(excluded,consumers)))return;
  if (moduleAngle && excluded.has(moduleAngle.fixedPointId)) return;
  if (bezierProof && (Object.values(bezierProof.fixedPointIds).some(id => id && excluded.has(id)) ||
      authoredEdges.some(edge => edge.readsOwnFinalGeometry && excluded.has(edge.consumer)) ||
      hasDraftDependencyCycle(excluded, consumers))) return;
  if ([...targets.values()].some(slots => slots.some(slot =>
      slot.coordinateDistanceFixedPointId && excluded.has(slot.coordinateDistanceFixedPointId)))) return;
  const indexById = root.statementMap.statementIndexByStatementId;
  if (!indexById) return;
  for (const id of excluded) {
    const index = indexById.get(id);
    const statement = index === undefined ? undefined : authored.statements[index];
    if (!statement || statement.opensBlock || (statement.kind !== "moduleInstance" &&
      !((statement.kind === "element" && !statement.exported && (!statement.extractPart || copyMembers.has(id) || extractMembers.has(id))) ||
        (statement.kind === "extract" && index !== undefined && (copyOwners.get(index)?.id === id || extractOwners.get(index)?.id === id)) ||
        (statement.kind === "typedDeclaration" && !statement.exported) ||
        (statement.kind === "transformation" && stageTargets.get(id)?.every(target=>excluded.has(target)))))) return;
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
  if (!projectedContext.valid) return;
  const retainedAuthoredEdges = authoredEdges.filter(edge => !excluded.has(edge.consumer));
  const projectedAuthoredEdges = authoredGeometryEdges(projectedContext);
  const edgeKeysEqual = (key: "key" | "canonicalKey") => JSON.stringify(projectedAuthoredEdges.map(edge => edge[key]).sort()) ===
    JSON.stringify(retainedAuthoredEdges.map(edge => edge[key]).sort());
  const movedAnonymousStages = edgeKeysEqual("key") ? [] : (() => {
    // The ordinary raw-equality path does not rebuild the prefix inventory.
    const beforeProven=authoredGeometryEdges(context,true).filter(edge=>!excluded.has(edge.consumer));
    const afterProven=authoredGeometryEdges(projectedContext,true);
    if (JSON.stringify(beforeProven.map(edge=>edge.canonicalKey).sort())!==
        JSON.stringify(afterProven.map(edge=>edge.canonicalKey).sort())) return null;
    const group = (edges: typeof projectedAuthoredEdges) => {
      const grouped = new Map<string, typeof edges>();
      for (const edge of edges) {
        const list = grouped.get(edge.canonicalKey) ?? [];
        list.push(edge);
        grouped.set(edge.canonicalKey, list);
      }
      return grouped;
    };
    const beforeByCanonical = group(beforeProven);
    const changed = new Map<string, AuthoredAnonymousStage>();
    for (const [key, after] of group(afterProven)) {
      const before = beforeByCanonical.get(key);
      if (!before) return null;
      if (JSON.stringify(before.map(edge => edge.key).sort()) === JSON.stringify(after.map(edge => edge.key).sort())) continue;
      const stage = after[0]?.anonymousStage;
      if (before.length !== 1 || after.length !== 1 || !before[0]?.anonymousStage || !stage) return null;
      changed.set(JSON.stringify(stage.identity), stage);
    }
    return changed.size ? [...changed.values()] : null;
  })();
  if (!movedAnonymousStages) return;

  const projectedDocument = projectedContext.documentFor(projectedContext.rootDocumentId);
  if ((scalarDefinitionId || activeMeasurement || pureSeed) && (!projectedDocument || JSON.stringify(authoredScalarEdges(projectedDocument, scalarDefinitionId, includeAdditionalConsumers).map(edge => edge.key).sort()) !==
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
  // Source-stage positional normalization is not a runtime proof. Check
  // every concrete retained owner against the canonical recipe/plan
  // publication of the exact unchanged authored transformation.
  if (movedAnonymousStages.length) {
    const canonical = canonicalTransformationStageIdentity(projected);
    if (!canonical || !projected.statementMap) return;
    const recipes = projected.runtimeTransformationRecipes ?? projected.transformationRecipes ?? [];
    for (const stage of movedAnonymousStages) {
      const owners = authoredRuntimeSourceOccurrences({ ...projected, statementMap: projected.statementMap },
        stage.ownerIndex, stage.documentId);
      if (!owners) return;
      // Static authored drawables have exactly one template per concrete
      // call, including zero for a genuinely dormant definition. Prove the
      // complete call roster; a missing owner in one of many is not absence.
      const paths = stage.definitionId ? exactModuleDefinitionRuntimePaths({ ...projected, statementMap: projected.statementMap },
        {documentId:stage.documentId,localIdentity:stage.definitionId}) : [{source:[],runtime:[]}];
      if (!paths || JSON.stringify(paths.map(path=>JSON.stringify([path.source,path.runtime])).sort()) !==
        JSON.stringify(owners.map(owner=>JSON.stringify([owner.sourceInstancePath,owner.runtimeInstancePath])).sort())) return;
      for (const { owner, runtimeInstancePath } of owners) {
        if (owner.sourceStatementId !== stage.ownerId ||
            (owner.origin?.kind === "moduleBody" ? owner.origin.moduleDefinitionStatementId : null) !== stage.definitionId ||
            !canonical.has(transformationStageKey(owner.runtimeElementId, undefined, stage.stagePath))) return;
        const publications = recipes.filter(recipe => recipe.sourceStatementId === stage.transformationId &&
          recipe.sourceStatementIndex === stage.transformationIndex && recipe.stageName === stage.stagePath[0] &&
          JSON.stringify(recipe.runtimeInstancePath ?? []) === JSON.stringify(runtimeInstancePath) &&
          recipe.targets.some(target => target.ownerId === owner.runtimeElementId && target.occurrenceIndex === undefined));
        if (publications.length !== 1) return;
      }
    }
  }
  if(documentMeasurementWitness){
    const before=canonicalTransformationStageIdentity(documentMeasurementWitness),after=canonicalTransformationStageIdentity(projected);
    if(!before||!after||!projected.typedDependencyGraph||!documentMeasurementWitness.typedDependencyGraph||
       !sameRetainedEdges(documentMeasurementWitness.typedDependencyGraph.edges,projected.typedDependencyGraph.edges,oldIds,ids,excluded,{before,after}))return;
  }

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
  if (activeMeasurement) {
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
      if(!moduleAngle||parameterMeasurement)return;
      wholeMeasurement=undefined;
    }
  }
  const projection = { compiled: projected, excludedStatementIds: excluded,
    ...(withheldSourceDiagnostics.length ? { withheldSourceDiagnostics } : {}) };
  const finalMeasurement=wholeMeasurement??parameterMeasurement;
  if (finalMeasurement) {
    const ownerId="scalarId" in finalMeasurement?finalMeasurement.scalarId:finalMeasurement.ownerStatementId;
    const useIndex = root.statementMap.statementIndexByStatementId?.get(ownerId);
    if (useIndex === undefined) return;
    const select = bindingAnalysis.sourceLexicalNamespace?.geometryArraySemanticAnalysis?.resolveGeometryStageSelection;
    const fixedOperands = finalMeasurement.fixedOperands.map(operand => {
      const statementIndex = root.statementMap.statementIndexByStatementId?.get(operand.sourceStatementId);
      const stagePath = operand.stagePath ?? (select && statementIndex !== undefined ? select({
        statementId: operand.sourceStatementId, statementIndex, useStatementIndex: useIndex, members: []
      }).stagePath : undefined);
      return {...operand,stagePath};
    });
    if (fixedOperands.some(operand=>!operand.stagePath)) return;
    return "scalarId" in finalMeasurement?{ ...projection,
      measurementSource: {...finalMeasurement,fixedOperands}, missingScalarGeometryOwnerStatementId: ownerId }:
      { ...projection,parameterMeasurementSource:{...finalMeasurement,fixedOperands} };
  }
  if (moduleAngle) {
    const instanceId = moduleAngle.slot.exampleInstanceIds?.[0];
    const instance = instanceId && root.moduleSemanticAnalysis.instancesByStatementId.get(instanceId);
    if (!instance) return;
    return { ...projection, missingScalarGeometryOwnerStatementId: moduleAngle.scalarId,
      missingScalarGeometryBindingId: moduleScalarBindingIdFor(context.runtimePathForInstance([], instance),
        moduleAngle.definitionId, moduleAngle.scalarId),
      moduleAnglePointOwners: new Set(moduleAngle.allowedPointIds.filter(id => !excluded.has(id))) };
  }
  if (lengthClosure) {
    const instanceId = solePointMarker?.marker.exampleInstanceIds?.[0];
    const instance = instanceId && root.moduleSemanticAnalysis.instancesByStatementId.get(instanceId);
    if (!instance) return;
    return { ...projection, moduleLengthClosure: {
      definitionId: lengthClosure.definitionId,
      readerBindingId: moduleScalarBindingIdFor(context.runtimePathForInstance([], instance),
        lengthClosure.definitionId, lengthClosure.readerId)
    } };
  }

  if (bezierProof) return { ...projection, moduleBezierAngle: {
    proof: bezierProof, pointOwnerIds: new Set(bezierProof.allowedPointIds.filter(id => !excluded.has(id)))
  } };
  return projection;
};
