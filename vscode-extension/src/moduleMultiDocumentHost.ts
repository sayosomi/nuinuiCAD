import { isStaticNamedAuthoredScope } from "@nuinuicad/nui-language";
import type { OpenDocumentAnalysisRegistry } from "./openDocumentAnalysisRegistry";
import { knotIdsForRevision, untouchedBezierKnotIdsForCandidate } from "@nuinuicad/nui-language/document";
import { compileDslDocument, scanWholeGeometryMeasurement, pureConstructionGraphDraftSlotsFor, numericVacancySlotsFor, isOrdinaryBlankReferenceArgument } from "@nuinuicad/nui-language";
import { createModuleRuntimeContext, hasIsolatedRootTransformCopyFailure } from "@nuinuicad/nui-language";
import {
  projectMultiDocumentModuleSemanticDocumentView,
  createMultiDocumentModuleRenameDocumentProof
} from "@nuinuicad/nui-language/workspace";
import {
  analyzeMultiDocumentModuleSemantics,
  moduleDeclarationContributor
} from "@nuinuicad/nui-language/workspace";
import { analyzeMultiDocumentLintDiagnostics } from "@nuinuicad/nui-language/workspace";
import type { MultiDocumentRenameDocumentProof } from "@nuinuicad/nui-language/workspace";
import type {
  MultiDocumentGraphNode,
  MultiDocumentImportGraph
} from "@nuinuicad/nui-language/workspace";
import {
  qualifySourceLocation,
  sourceIdentityOf,
  sameDocumentSourceIdentity,
  type DocumentId,
  type DocumentQualifiedSourceLocation,
  type DocumentSourceIdentity
} from "@nuinuicad/nui-language/workspace";
import {
  VscodeMultiDocumentHost,
  type VscodeMultiDocumentCompletionSemanticRootCompiler,
  type VscodeMultiDocumentDiagnostic,
  type VscodeMultiDocumentDiagnosticsProjector,
  type VscodeMultiDocumentHostOptions,
  type VscodeMultiDocumentRenameProofFactory,
  type VscodeMultiDocumentSemanticRootCompiler
} from "./multiDocumentHost";
import { createNuiDiagnosticSourceProjection } from "@nuinuicad/nui-language";
import { projectVscodeMultiDocumentCanvasRuntime } from "../../src/vscode/multiDocumentRuntimeTransport";
import type { CompilerDiagnostic } from "./compilerDiagnostics";

const sameStatementIds = (
  left: ReadonlyMap<number, string>,
  right: ReadonlyMap<number, string>
): boolean => left.size === right.size &&
  [...left].every(([statementIndex, statementId]) => right.get(statementIndex) === statementId);

type ModuleRootCompilation = {
  rootNode: MultiDocumentGraphNode<unknown>;
  analysis: ReturnType<typeof analyzeMultiDocumentModuleSemantics>;
  compiled: ReturnType<typeof compileDslDocument>;
};

/** Formal graphs may carry exact compiler diagnostics without publishing a
 * document or an authoring draft. Never use the editor draft as proof of
 * formal compilation failure. The caller still checks root identity. */
const isFormalDiagnosticOnly = (
  graph: Parameters<VscodeMultiDocumentSemanticRootCompiler>[0],
  compiled: ReturnType<typeof compileDslDocument>
): boolean => graph.rootPurpose === "formal-output" && compiled.document === null &&
  !compiled.unassignedReferenceDraft && compiled.diagnostics.some(diagnostic =>
    diagnostic.severity === "error" && diagnostic.code === "unassigned-geometry-reference");

const moduleRootCompilationFor = (
  graph: Parameters<VscodeMultiDocumentSemanticRootCompiler>[0],
  identityContext?: Parameters<VscodeMultiDocumentSemanticRootCompiler>[1],
  stagedRootScalarReferenceRoles?: true
): ModuleRootCompilation | null => {
  if (!graph.valid || graph.rootSource.kind !== "root-current") return null;
  const rootNode = graph.nodes.get(graph.rootDocumentId);
  if (!rootNode || !rootNode.valid || rootNode.artifact.source !== graph.rootSource) return null;

  const analysis = analyzeMultiDocumentModuleSemantics(graph, { stagedRootScalarReferenceRoles });
  if (analysis.graph !== graph || !analysis.analysesByDocument.has(graph.rootDocumentId)) {
    return null;
  }
  const context = createModuleRuntimeContext(graph, analysis);
  if (context.graph !== graph || context.rootDocumentId !== graph.rootDocumentId) return null;
  if (!context.valid && !context.isolatedRootTransformCopyDiagnostic &&
      !rootNode.artifact.parsed.statements.some((statement,index) => numericVacancySlotsFor(rootNode.artifact.parsed,index,context).length>0||(statement.kind === "moduleInstance"
        ? statement.arguments.some(argument => argument.value === "<?>")
        : statement.kind === "extract"
          ? statement.attrs.some(attribute => attribute.value === "<?>") || statement.parts.some(part => part.kind === "source" ? part.source === "<?>" : part.left === "<?>" || part.right === "<?>")
          : statement.kind === "transformation" && (statement.construction === "edge" || statement.construction === "extend" || statement.construction === "move" || statement.construction === "mirrorMove")
            ? statement.targets.some(target => target.source === "<?>") || statement.attrs.some(attr => attr.value === "<?>")
            : statement.kind === "typedDeclaration" ? pureConstructionGraphDraftSlotsFor(rootNode.artifact.parsed,context,index).length>0 ||
                scanWholeGeometryMeasurement(statement.initializer)?.operands.some(operand => operand.arg.value === "<?>")
              : statement.kind === "element" && statement.attrs.some(attribute => attribute.value.includes("<?>")||isOrdinaryBlankReferenceArgument(statement,attribute.key))))) return null;

  const proof = identityContext?.counterfactual;
  let counterfactualIds: ReadonlyMap<number, readonly string[]> | undefined;
  if(proof){
    const previousGraph=proof.previous.moduleRuntimeContext?.graph;
    const old=proof.previous.spans.sourceMap.source, next=graph.rootSource.normalizedSource;
    if(identityContext?.previous || previousGraph?.rootDocumentId!==graph.rootDocumentId ||
        previousGraph.rootSource.normalizedSource!==old ||
        previousGraph.rootSource.sourceRevision!==proof.previous.spans.sourceMap.sourceRevision)return null;
    const edit=proof.edit;
    const from=edit?.range.from??old.length,to=edit?.range.to??old.length,replacement=edit?.replacement??"";
    if(!Number.isSafeInteger(from)||!Number.isSafeInteger(to)||from<0||to<from||to>old.length||
      old.slice(0,from)+replacement+old.slice(to)!==next)return null;
    const shift=replacement.length-(to-from);
    counterfactualIds=untouchedBezierKnotIdsForCandidate(proof.previous,next,rootNode.artifact.parsed.statements,
      rootNode.artifact.statementIdByStatementIndex,(start,end)=>end<=from?{from:start,to:end}:
        start>=to?{from:start+shift,to:end+shift}:null);
  }
  const knots = identityContext?.previous ? knotIdsForRevision(identityContext.previous, graph.rootSource.normalizedSource, rootNode.artifact.parsed.statements, rootNode.artifact.statementIdByStatementIndex, identityContext.restoreKnotHistory) : null;
  const compiled = compileDslDocument(graph.rootSource.normalizedSource, {
    assignedIntermediateIds: counterfactualIds ?? knots?.ids,
    preparsed: rootNode.artifact.parsed,
    namespaceTransition: rootNode.artifact.parsed.namespaceTransition,
    sourceRevision: graph.rootSource.sourceRevision,
    stagedRootScalarReferenceRoles,
    assignedStatementIds: rootNode.artifact.statementIdByStatementIndex,
    moduleRuntimeContext: context
  });
  if (!context.valid && !context.isolatedRootTransformCopyDiagnostic && !compiled.unassignedReferenceDraft &&
      !isFormalDiagnosticOnly(graph, compiled)) return null;
  if (!compiled.unassignedReferenceDraft) knots?.retain(compiled);
  return { rootNode, analysis, compiled };
};

const exactModuleRootCompile = (stagedRootScalarReferenceRoles?: true): VscodeMultiDocumentSemanticRootCompiler =>
  function exactModuleRootCompile(graph, identityContext) {
    const prepared = moduleRootCompilationFor(graph, identityContext, stagedRootScalarReferenceRoles);
    if (!prepared) return null;
    const { rootNode, analysis, compiled } = prepared;
    const rootAnalysis = analysis.analysesByDocument.get(graph.rootDocumentId);
    const hasModuleStatements = rootNode.artifact.parsed.statements.some(
      (statement) => statement.kind === "moduleDefinition" || statement.kind === "moduleInstance"
    );
    const compiledStatementIds = compiled.statementMap?.statementIdByStatementIndex;
    if (!hasModuleStatements &&
        !compiled.diagnostics.some((diagnostic) => diagnostic.severity === "error") &&
        compiled.spans.sourceMap.source === graph.rootSource.normalizedSource &&
        compiled.spans.sourceMap.sourceRevision === graph.rootSource.sourceRevision) {
      return compiled;
    }
    if (
      !rootAnalysis ||
      (compiled.diagnostics.some((diagnostic) => diagnostic.severity === "error") &&
        !hasIsolatedRootTransformCopyFailure(compiled.moduleRuntimeContext, compiled.diagnostics) &&
        !compiled.unassignedReferenceDraft && !isFormalDiagnosticOnly(graph, compiled)) ||
      compiled.spans.sourceMap.source !== graph.rootSource.normalizedSource ||
      compiled.spans.sourceMap.sourceRevision !== graph.rootSource.sourceRevision ||
      compiled.moduleRuntimeContext?.graph !== graph ||
      compiled.moduleRuntimeContext?.rootDocumentId !== graph.rootDocumentId ||
      compiled.moduleSemanticAnalysis !== rootAnalysis ||
      !compiledStatementIds ||
      !sameStatementIds(compiledStatementIds, rootNode.artifact.statementIdByStatementIndex)
    ) return null;
    return compiled;
  };

/**
 * Build the Completion-only root semantic view. The graph builder still marks
 * an incomplete root invalid, but it has loaded the root's imports through the
 * existing saved-artifact/public-catalog path. Only the root validity bit and
 * root semantic diagnostics are relaxed here; every dependency must remain
 * exact and valid before the shared Module runtime context is admitted.
 */
const completionModuleRootCompile = (stagedRootScalarReferenceRoles?: true): VscodeMultiDocumentCompletionSemanticRootCompiler => ({ graph, source }) => {
  if (
    graph.rootDocumentId !== source.documentId ||
    graph.rootSource.kind !== "root-current" ||
    graph.rootSource.normalizedSource !== source.normalizedSource ||
    graph.rootSource.sourceRevision !== source.sourceRevision ||
    graph.diagnostics.length > 0
  ) return null;

  const rootNode = graph.nodes.get(source.documentId);
  if (!rootNode || rootNode.artifact.source !== graph.rootSource || !rootNode.publicApi.valid) return null;
  if (graph.edges.some((edge) => edge.status !== "resolved")) return null;
  if ([...graph.nodes].some(([documentId, node]) =>
    documentId !== source.documentId && (!node.valid || !node.publicApi.valid)
  )) return null;
  if ([...graph.dependencyFingerprints].some(([documentId]) => documentId === source.documentId)) return null;
  for (const [documentId] of graph.nodes) {
    if (documentId !== source.documentId && !graph.dependencyFingerprints.has(documentId)) return null;
  }

  const completionNodes = new Map<DocumentId, MultiDocumentGraphNode<unknown>>();
  for (const [documentId, node] of graph.nodes) {
    completionNodes.set(
      documentId,
      documentId === source.documentId ? { ...node, valid: true } : node
    );
  }
  const completionGraph: MultiDocumentImportGraph<unknown> = {
    ...graph,
    nodes: completionNodes,
    valid: true
  };
  const analysis = analyzeMultiDocumentModuleSemantics(completionGraph, { stagedRootScalarReferenceRoles });
  const rootAnalysis = analysis.analysesByDocument.get(source.documentId);
  if (!rootAnalysis || analysis.analysesByDocument.size !== completionGraph.nodes.size) return null;
  if (analysis.diagnostics.some((diagnostic) => diagnostic.location.source.documentId !== source.documentId)) return null;

  const completionAnalysis = {
    ...analysis,
    valid: true,
    diagnostics: []
  };
  const context = createModuleRuntimeContext(completionGraph, completionAnalysis);
  if (
    !context.valid ||
    context.graph !== completionGraph ||
    context.rootDocumentId !== source.documentId
  ) return null;

  const compiled = compileDslDocument(source.normalizedSource, {
    preparsed: rootNode.artifact.parsed,
    namespaceTransition: rootNode.artifact.parsed.namespaceTransition,
    sourceRevision: source.sourceRevision,
    stagedRootScalarReferenceRoles,
    assignedStatementIds: rootNode.artifact.statementIdByStatementIndex
  });
  if (
    !compiled.sourceLexicalNamespace ||
    compiled.spans.sourceMap.source !== source.normalizedSource ||
    compiled.spans.sourceMap.sourceRevision !== source.sourceRevision
  ) return null;
  // The tolerant compile may have no executable StatementMap. Its source
  // namespace still has to come from the exact bound saved graph, including
  // the nominal Record identities used by the Module signature. A separate
  // standalone namespace can otherwise describe an incompatible identity.
  const namespace=context.documentFor(source.documentId)?.sourceLexicalNamespace;
  if(!namespace)return null;
  return {
    ...compiled,
    sourceLexicalNamespace:namespace,
    moduleSemanticAnalysis: rootAnalysis,
    moduleRuntimeContext: context
  };
};

type DiagnosticSourceProjection = ReturnType<typeof createNuiDiagnosticSourceProjection>;

const relatedInformationForCompilerDiagnostic = (
  projection: DiagnosticSourceProjection,
  sourceIdentity: DocumentSourceIdentity,
  diagnostic: CompilerDiagnostic
): readonly { message: string; location: DocumentQualifiedSourceLocation; presentation?: CompilerDiagnostic["presentation"] }[] =>
  (diagnostic.relatedInformation ?? []).flatMap((related) => {
    const range = projection.toOffsets(related.range);
    return range ? [{
      message: related.message,
      location: qualifySourceLocation(sourceIdentity, range),
      ...(related.presentation ? { presentation: related.presentation } : {})
    }] : [];
  });

const projectCompilerDiagnostic = (
  projection: DiagnosticSourceProjection,
  sourceIdentity: DocumentSourceIdentity,
  diagnostic: CompilerDiagnostic
): VscodeMultiDocumentDiagnostic | null => {
  const range = projection.toOffsets(diagnostic.range);
  if (!range) return null;
  const relatedInformation = relatedInformationForCompilerDiagnostic(projection, sourceIdentity, diagnostic);
  return {
    severity: diagnostic.severity,
    message: diagnostic.message,
    location: qualifySourceLocation(sourceIdentity, range),
    ...(diagnostic.presentation ? { presentation: diagnostic.presentation } : {}),
    ...(diagnostic.suffixPresentation ? { suffixPresentation: diagnostic.suffixPresentation } : {}),
    ...(relatedInformation.length > 0 ? { relatedInformation } : {}),
    ...(diagnostic.code === undefined ? {} : { code: diagnostic.code })
  };
};

const projectDslDiagnostic = (
  projection: DiagnosticSourceProjection,
  sourceIdentity: DocumentSourceIdentity,
  diagnostic: import("@nuinuicad/nui-language").DslDiagnostic
): VscodeMultiDocumentDiagnostic | null => {
  const revision = sourceIdentity.kind === "root-current" ? sourceIdentity.sourceRevision : 0;
  if (diagnostic.location && !sameDocumentSourceIdentity(diagnostic.location.source, sourceIdentity)) return null;
  const owned = diagnostic.location ? {
    ...diagnostic, exactSpanOnly: true as const,
    physicalSpan: { sourceRevision: revision, segments: [diagnostic.location.range] }
  } : diagnostic;
  const projected = projection.toOwnedDiagnostic(owned, revision);
  return projected ? projectCompilerDiagnostic(projection, sourceIdentity, projected) : null;
};

const diagnosticKey = (diagnostic: VscodeMultiDocumentDiagnostic): string => JSON.stringify([
  diagnostic.severity,
  diagnostic.code,
  diagnostic.presentation ?? null,
  diagnostic.suffixPresentation ?? null,
  diagnostic.code === undefined && diagnostic.presentation === undefined ? diagnostic.message : null,
  diagnostic.location,
  (diagnostic.relatedInformation ?? []).map((related) => ({
    location: related.location,
    presentation: related.presentation ?? null,
    message: related.presentation === undefined ? related.message : null
  }))
]);

export const projectVscodeModuleDiagnostics = (
  { graph, compiled }: Parameters<VscodeMultiDocumentDiagnosticsProjector>[0],
  stagedRootScalarReferenceRoles?: true
): ReturnType<VscodeMultiDocumentDiagnosticsProjector> => {
  const diagnostics: VscodeMultiDocumentDiagnostic[] = [];
  const projections = new Map<string, DiagnosticSourceProjection>();
  const projectionFor = (source: string): DiagnosticSourceProjection => {
    const cached = projections.get(source);
    if (cached) return cached;
    const projection = createNuiDiagnosticSourceProjection(source);
    projections.set(source, projection);
    return projection;
  };
  const sourceForLocation = (location: DocumentQualifiedSourceLocation) => {
    const source = graph.nodes.get(location.source.documentId)?.artifact.source;
    return source && sameDocumentSourceIdentity(sourceIdentityOf(source), location.source) &&
      projectionFor(source.normalizedSource).fromOffsets(location.range) ? source : null;
  };
  const graphAuthoredSummaryKeys = new Set<string>();
  const summaryKey = (row: Pick<VscodeMultiDocumentDiagnostic,"code"|"message"|"location"|"presentation"|"suffixPresentation"|"severity">) =>
    JSON.stringify([row.severity,row.code,row.message,row.presentation??null,row.suffixPresentation??null,row.location]);
  const add = (diagnostic: VscodeMultiDocumentDiagnostic | null): void => {
    if (diagnostic) diagnostics.push(diagnostic);
  };
  const addQualified = (
    severity: "error" | "warning",
    code: string,
    message: string,
    location: DocumentQualifiedSourceLocation,
    relatedLocations: readonly DocumentQualifiedSourceLocation[] = [],
    presentation: VscodeMultiDocumentDiagnostic["presentation"] = { key: `diagnostic.${code}` }
  ): void => {
    if (!sourceForLocation(location)) return;
    const relatedInformation = relatedLocations.filter(related=>sourceForLocation(related))
      .map(related=>({message,location:related,presentation}));
    add({
      severity,
      code,
      message,
      presentation,
      location,
      ...(relatedInformation.length > 0 ? { relatedInformation } : {})
    });
  };

  for (const diagnostic of graph.diagnostics) {
    addQualified("error", diagnostic.code, diagnostic.message, diagnostic.location, diagnostic.relatedLocations, diagnostic.presentation);
  }

  for (const node of graph.nodes.values()) {
    const sourceIdentity = sourceIdentityOf(node.artifact.source);
    for (const diagnostic of node.sourceDiagnostics) {
      add(projectDslDiagnostic(projectionFor(node.artifact.source.normalizedSource), sourceIdentity, diagnostic));
    }
    for (const diagnostic of node.publicApiDiagnostics) {
      addQualified(
        "error",
        diagnostic.code,
        diagnostic.message,
        diagnostic.location,
        diagnostic.relatedLocations,
        diagnostic.presentation
      );
    }
  }

  const root = graph.rootSource;
  const draftGraph = compiled?.unassignedReferenceDraft?.compiled.moduleRuntimeContext?.graph;
  const targets = compiled?.graphUnassignedReferenceTargets;
  const roots = targets?.size === 1 ? [...targets][0] : undefined;
  const owner = roots ? compiled?.statements[roots[0]] : undefined;
  const slot = roots?.[1].length === 1 ? roots[1][0] : undefined;
  let authored = owner?.enclosing;
  while (authored && isStaticNamedAuthoredScope(compiled?.statements[authored.statementIndex]) &&
      authored.branch === "then") {
    authored = compiled?.statements[authored.statementIndex]?.enclosing;
  }
  const ordinaryExample = authored && authored.branch === "then" &&
    compiled?.statements[authored.statementIndex]?.kind === "example" && !compiled.statements[authored.statementIndex]?.enclosing &&
    slot?.authoredExampleStatementId === compiled.statementMap?.statementIdByStatementIndex?.get(authored.statementIndex) &&
    !!slot?.authoredExampleStatementId;
  // This ordinary slice was proved with no saved input or one independent
  // saved Module that still materializes in the exact editing projection.
  const draft = compiled?.unassignedReferenceDraft?.compiled;
  const usedSavedModule = graph.dependencyFingerprints.size === 1 &&
    compiled?.moduleSemanticAnalysis?.instances.some(instance => {
      const callee = instance.callee?.definitionIdentity;
      const alias = instance.authoredCalleeImport;
      if (!callee || !alias || callee.documentId === graph.rootDocumentId ||
          instance.calleeResolution !== "resolved" || instance.identity?.documentId !== graph.rootDocumentId ||
          !graph.dependencyFingerprints.has(callee.documentId) ||
          !graph.edges.some(edge => edge.status === "resolved" && edge.importerDocumentId === graph.rootDocumentId &&
            edge.targetDocumentId === callee.documentId && edge.importIdentity.localIdentity === alias.statementId)) return false;
      return Array.from(draft?.moduleMaterialization?.originByRuntimeElementId.values() ?? []).some(origin =>
        origin.kind === "moduleInstance" && origin.sourceDocumentId === graph.rootDocumentId &&
        origin.sourceStatementId === instance.statementId && origin.moduleDefinitionIdentity?.documentId === callee.documentId &&
        origin.moduleDefinitionIdentity.localIdentity === callee.localIdentity);
    });
  // A retained saved instance alone does not establish independent
  // coexistence: the unfinished segment could still read its public end.
  const ownerId = roots && compiled?.statementMap?.statementIdByStatementIndex?.get(roots[0]);
  const scopes = compiled?.sourceLexicalNamespace?.scopeIndex.scopeOfStatement;
  const ownerScope = roots && scopes?.get(roots[0]);
  const numericLiteral = (value: string, requireFinite: boolean) =>
    /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(value.trim()) &&
    (!requireFinite || Number.isFinite(Number(value)));
  const independentCoordinateAt = (parameterKey: "startPoint" | "endPoint", requireFinite = false) => {
    const sites = ownerId && compiled?.moduleSemanticAnalysis?.rootGeometryReferencesByStatementId.get(ownerId)
      ?.filter(site => !site.runtimeOnly && site.parameterKey === parameterKey);
    const reference = sites && sites.length === 1 ? sites[0]?.reference : undefined;
    const target = reference?.target;
    const node = target?.kind === "sourceGeometry" ? compiled?.statements[target.statementIndex] : undefined;
    return !!ownerScope && reference?.resolution === "resolved" && target?.kind === "sourceGeometry" &&
      target.identity?.documentId === graph.rootDocumentId && !target.pointKey &&
      target.stagePath?.length === 1 && target.stagePath[0] === "final" &&
      compiled?.statementMap?.statementIdByStatementIndex?.get(target.statementIndex) === target.statementId &&
      scopes?.get(target.statementIndex) === ownerScope &&
      node?.kind === "element" && node.category === "point" && node.construction === "coordinate" &&
      node.attrs.filter(attr => attr.key === "x" || attr.key === "y").length === 2 &&
      node.attrs.filter(attr => attr.key === "x" || attr.key === "y").every(attr =>
        numericLiteral(attr.value, requireFinite));
  };
  const ordinaryOwner = !compiled?.statements.some(statement => statement.kind === "moduleDefinition") &&
    !slot?.exampleInstanceIds;
  const ordinaryStart = ordinaryOwner && (graph.dependencyFingerprints.size === 0 ||
    usedSavedModule && independentCoordinateAt("endPoint")) &&
    (authored ? !!ordinaryExample : slot?.authoredExampleStatementId === undefined);
  // End slots require a materialized independent saved Module and the
  // sole exact core diagnostic. The typed graph has already proved the
  // fixed start and authoring scope of its Example end slot.
  const analysis = analyzeMultiDocumentModuleSemantics(graph, { stagedRootScalarReferenceRoles });
  const onlyPlaceholderDiagnostic = compiled?.diagnostics.length === 1 && !compiled.bindingIssueDiagnostics?.length &&
    graph.diagnostics.length === 0 && analysis.diagnostics.length === 0;
  const ordinaryEnd = ordinaryOwner && slot?.label === "end" && usedSavedModule &&
    (authored ? !!ordinaryExample && slot.ordinaryExampleCandidatesOnly === true
      : slot.authoredExampleStatementId === undefined && independentCoordinateAt("startPoint", true)) &&
    onlyPlaceholderDiagnostic;
  // Warn only for the existing typed XY Offset operand in the exact ordinary
  // Example envelope. Pick and formal compilation keep their own contracts.
  // A single saved file is not necessarily a single used Module. For this
  // Offset slice require one authored instance, even if two calls would use
  // the same declaration. Keep the established segment admission separate.
  const singleSavedOffsetInstance = usedSavedModule &&
    compiled?.statements.filter(statement => statement.kind === "moduleInstance").length === 1;
  const ordinaryExampleOffset = ordinaryOwner && !!ordinaryExample && slot?.label === "from" &&
    slot.role === "geometry" && slot.ordinaryExampleCandidatesOnly === true &&
    owner?.kind === "element" && owner.category === "point" && owner.construction === "offset" && !!owner.name &&
    (graph.dependencyFingerprints.size === 0 || singleSavedOffsetInstance) &&
    ["dx", "dy"].every(key => {
      const attrs = owner.attrs.filter(attribute => attribute.key === key);
      return attrs.length === 1 && numericLiteral(attrs[0]!.value, true);
    }) &&
    onlyPlaceholderDiagnostic;
  const moduleE1 = graph.dependencyFingerprints.size > 0 && slot?.exampleInstanceIds?.length === 1;
  const marker = stagedRootScalarReferenceRoles && (slot?.label === "start" && (moduleE1 || ordinaryStart) || ordinaryEnd || ordinaryExampleOffset) &&
    compiled?.document === null && compiled.moduleRuntimeContext?.graph === graph &&
    compiled.spans.sourceMap.source === root.normalizedSource &&
    compiled.spans.sourceMap.sourceRevision === root.sourceRevision &&
    draftGraph?.rootSource === root && draftGraph.dependencyFingerprints === graph.dependencyFingerprints &&
    (ordinaryExampleOffset || owner?.kind === "element" && owner.category === "line" && owner.construction === "segment") &&
    slot?.geometryInterface === "point" &&
    slot.physicalSpan.sourceRevision === root.sourceRevision && slot.physicalSpan.segments.length === 1 &&
    slot.physicalSpan.segments[0]?.from === slot.range.from && slot.physicalSpan.segments[0]?.to === slot.range.to &&
    root.normalizedSource.slice(slot.range.from, slot.range.to) === "<?>" ? slot.range : undefined;
  const placeholderDiagnostic = marker && compiled?.diagnostics.find(diagnostic => {
    const span = diagnostic.physicalSpan;
    return diagnostic.code === "unassigned-geometry-reference" && diagnostic.severity === "error" &&
      (!(ordinaryEnd || ordinaryExampleOffset) || diagnostic.statementIndex === roots?.[0] &&
        diagnostic.presentation?.key === "diagnostic.unassigned-geometry-reference" &&
        diagnostic.presentation.parameters?.parameter === slot?.label) &&
      span?.sourceRevision === root.sourceRevision && span.segments.length === 1 &&
      span.segments[0]?.from === marker.from && span.segments[0]?.to === marker.to;
  });
  for (const diagnostic of analysis.diagnostics) {
    const raw = diagnostic.authoredDiagnostic;
    const physical = raw?.physicalSpan;
    const seg = physical?.segments.length === 1 ? physical.segments[0] : undefined;
    if (moduleE1 && marker && placeholderDiagnostic && diagnostic.code === "module-semantic-invalid" && diagnostic.location.source.kind === "root-current" &&
        diagnostic.location.source.documentId === graph.rootDocumentId && raw?.line === owner?.line &&
        raw?.code === "invalid-source-reference" && raw.presentation?.key === "diagnostic.invalid-source-reference" &&
        raw.presentation.parameters?.reference === "<?>" && physical?.sourceRevision === root.sourceRevision && seg &&
        seg.from >= marker.from && seg.to <= marker.to && seg.to > seg.from) continue;
    if (raw) {
      graphAuthoredSummaryKeys.add(summaryKey({...diagnostic,severity:"error"}));
      const source=sourceForLocation(diagnostic.location);
      if (!source) continue;
      const projected=projectDslDiagnostic(projectionFor(source.normalizedSource),sourceIdentityOf(source),raw);
      if (projected) {
        // Preserve the aggregate code/severity policy, but never substitute
        // its structural statement envelope for the author's exact range.
        add({...projected,severity:"error",code:diagnostic.code,message:diagnostic.message,
          presentation:diagnostic.presentation??projected.presentation});
      }
      continue;
    }
    addQualified(
      "error",
      diagnostic.code,
      diagnostic.message,
      diagnostic.location,
      diagnostic.relatedLocations,
      diagnostic.presentation
    );
  }

  for (const diagnostic of analyzeMultiDocumentLintDiagnostics({ graph, moduleAnalysis: analysis })) {
    addQualified(
      diagnostic.severity,
      diagnostic.code,
      diagnostic.message,
      diagnostic.location,
      [],
      diagnostic.presentation
    );
  }

  const diagnosticCompiled = compiled ?? moduleRootCompilationFor(graph, undefined, stagedRootScalarReferenceRoles)?.compiled ?? null;
  if (diagnosticCompiled && diagnosticCompiled.spans.sourceMap.source === graph.rootSource.normalizedSource &&
      diagnosticCompiled.spans.sourceMap.sourceRevision === graph.rootSource.sourceRevision) {
    const sourceIdentity = sourceIdentityOf(graph.rootSource);
    const base = [
      ...diagnosticCompiled.diagnostics.map(diagnostic => diagnostic === placeholderDiagnostic
        ? { ...diagnostic, severity: "warning" as const, message: "The geometry reference is a placeholder. Pick in Canvas or enter a reference.",
            presentation: { key: "diagnostic.authoring-geometry-placeholder" } }
        : diagnostic),
      ...(diagnosticCompiled.bindingIssueDiagnostics ?? [])
    ];
    for (const diagnostic of base) {
      const location = diagnostic.location;
      if (!location) {
        add(projectDslDiagnostic(projectionFor(graph.rootSource.normalizedSource),sourceIdentity,diagnostic));
        continue;
      }
      if (location.source.kind === "dependency-saved" && diagnosticCompiled.moduleRuntimeContext?.graph !== graph) continue;
      const source=sourceForLocation(location);
      if (!source || (!diagnostic.relatedInformation?.length && graphAuthoredSummaryKeys.has(summaryKey({...diagnostic,location})))) continue;
      // A document-qualified compiler diagnostic is never reinterpreted as
      // a root line/column. Its exact owner is the only position authority.
      add(projectDslDiagnostic(projectionFor(source.normalizedSource),sourceIdentityOf(source),diagnostic));
    }

  }

  const unique = new Map<string, VscodeMultiDocumentDiagnostic>();
  for (const diagnostic of diagnostics) unique.set(diagnosticKey(diagnostic), diagnostic);
  return [...unique.values()];
};

const moduleRenameProofFactory: VscodeMultiDocumentRenameProofFactory = ({
  primaryGraph,
  primaryIndex,
  reverseIndexes,
  reverseGraphs,
  compiledByDocument
}) => {
  if (primaryIndex.graph !== primaryGraph || !primaryIndex.valid) return null;
  const primaryCompiled = compiledByDocument.get(primaryGraph.rootDocumentId);
  const context = primaryCompiled?.moduleRuntimeContext;
  const analysis = context?.analysis;
  if (
    !primaryCompiled ||
    !context ||
    !context.valid ||
    context.graph !== primaryGraph ||
    !analysis ||
    analysis.graph !== primaryGraph ||
    !analysis.valid ||
    reverseIndexes.some((index) => !index.valid) ||
    reverseGraphs.some((graph) => !graph.valid) ||
    reverseIndexes.length !== reverseGraphs.length ||
    reverseIndexes.some((index, indexPosition) => index.graph !== reverseGraphs[indexPosition]) ||
    reverseGraphs.some((graph) => !compiledByDocument.has(graph.rootDocumentId))
  ) return null;

  const proof: MultiDocumentRenameDocumentProof = createMultiDocumentModuleRenameDocumentProof({
    graph: primaryGraph,
    analysis,
    graphs: reverseGraphs,
    compiledByDocument
  });
  return proof;
};

const moduleMultiDocumentHostOptions = (stagedRootScalarReferenceRoles?: true): VscodeMultiDocumentHostOptions => ({
  stagedRootScalarReferenceRoles,
  declarationContributors: [moduleDeclarationContributor],
  semanticRootCompiler: exactModuleRootCompile(stagedRootScalarReferenceRoles),
  completionSemanticRootCompiler: completionModuleRootCompile(stagedRootScalarReferenceRoles),
  diagnosticsProjector: input => projectVscodeModuleDiagnostics(input, stagedRootScalarReferenceRoles),
  canvasRuntimeProjector: projectVscodeMultiDocumentCanvasRuntime,
  semanticDocumentViewProjector: projectMultiDocumentModuleSemanticDocumentView,
  renameProofFactory: moduleRenameProofFactory
});

/** Production VS Code host: one generic graph lifecycle with Module seams. */
export const createVscodeModuleMultiDocumentHost = (
  openDocumentAnalysis?: OpenDocumentAnalysisRegistry,
  stagedRootScalarReferenceRoles?: true
): VscodeMultiDocumentHost => new VscodeMultiDocumentHost({
  ...moduleMultiDocumentHostOptions(stagedRootScalarReferenceRoles),
  openDocumentAnalysis
});
