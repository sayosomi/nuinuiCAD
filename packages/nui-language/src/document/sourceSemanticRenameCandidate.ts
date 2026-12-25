import { compileDslDocument, sourceInterpretationFor, type CompiledDslDocument } from "../dsl/dslDocument";
import { parseDslSnapshot } from "../dsl/dslParser";
import { untouchedBezierKnotIdsForCandidate } from "./bezierKnotReconciliation";
import { exactRenameEditsMatchSource, type DirectConstRelocation, type ExactRenameEdit } from "./typedRenameSplice";
import { createModuleRuntimeContext } from "../dsl/moduleRuntimeContext";
import { analyzeMultiDocumentSource, hasCurrentSupportedVersion, createGraphExternalNamespaceResolver, resolvedFileRootImportEdge } from "./multiDocumentImportGraph";
import { analyzeMultiDocumentModuleSemantics, moduleDeclarationContributor } from "./multiDocumentModuleSemantics";
import { buildMultiDocumentPublicApiCatalog } from "./multiDocumentPublicApi";
import { bindDocumentRecordSemantics } from "./multiDocumentRecordSemantics";

/** Recompile a local source rename against its exact saved dependency owners.
 * An explicit import-alias candidate keeps the same edge ID and saved target.
 * Public cross-file renames retain their separate graph/catalog proof. */
export const compileSourceSemanticRenameCandidate = (
  source: string, before: CompiledDslDocument, aliasRename?: { statementId: string; name: string },
  direct?: { plan: DirectConstRelocation; additionalEdits: readonly ExactRenameEdit[] }
): CompiledDslDocument | null => {
  const ids = direct
    ? directConstRelocationCandidateIds(before, source, direct.plan, direct.additionalEdits)
    : before.statementMap?.statementIdByStatementIndex;
  if (direct && (!ids || aliasRename)) return null;
  const { stagedRootScalarReferenceRoles, namespaceTransition } = sourceInterpretationFor(before);
  if (!before.moduleRuntimeContext) return aliasRename ? null : compileDslDocument(source, {
    assignedStatementIds: ids ?? undefined, stagedRootScalarReferenceRoles, namespaceTransition
  });
  const candidate = prepareSourceSemanticGraphCandidate(source, before, ids ?? undefined, aliasRename);
  if (!candidate?.context.valid) return null;
  return compileDslDocument(source, {
    preparsed: candidate.parsed, sourceRevision: candidate.sourceRevision, assignedStatementIds: ids ?? undefined,
    moduleRuntimeContext: candidate.context, stagedRootScalarReferenceRoles, namespaceTransition
  });
};

/** Compile one counterfactual authored edit with the same statement roster,
 * exact saved graph, and only compiler-proven untouched knot identities.
 * Operation-specific semantic, diagnostic, and runtime proof is still
 * required before the candidate may be committed. */
export const compileAuthoredSourceOperationCandidate=(
  source:string,before:CompiledDslDocument,
  translateUntouchedRange:(from:number,to:number)=>{from:number;to:number}|null
):CompiledDslDocument|null=>{
  const ids=before.statementMap?.statementIdByStatementIndex;
  const revision=before.spans.sourceMap.sourceRevision+1;
  if(!ids||!Number.isSafeInteger(revision))return null;
  const interpretation=sourceInterpretationFor(before);
  const graph=before.moduleRuntimeContext?prepareSourceSemanticGraphCandidate(source,before,ids):null;
  if(before.moduleRuntimeContext&&!graph?.context.valid)return null;
  const sourceRevision=graph?.sourceRevision??revision;
  const preparsed=graph?.parsed??parseDslSnapshot({normalizedSource:source,sourceRevision},
    interpretation.stagedRootScalarReferenceRoles,interpretation.namespaceTransition);
  return compileDslDocument(source,{...interpretation,preparsed,sourceRevision,assignedStatementIds:ids,
    assignedIntermediateIds:untouchedBezierKnotIdsForCandidate(before,source,preparsed.statements,ids,translateUntouchedRange),
    ...(graph?{moduleRuntimeContext:graph.context}:{})});
};

/** Rebind one hypothetical root against the current immutable saved owners.
 * A planner may inspect the candidate lexical namespace before materialization;
 * a valid semantic context remains mandatory for executable verification. */
export const prepareSourceSemanticGraphCandidate = (
  source: string,
  before: CompiledDslDocument,
  ids: ReadonlyMap<number, string> | undefined,
  aliasRename?: { statementId: string; name: string }
) => prepareSourceSemanticGraphCandidateInternal(source,before,ids,aliasRename,false);

const prepareSourceSemanticGraphCandidateInternal = (
  source: string,
  before: CompiledDslDocument,
  ids: ReadonlyMap<number, string> | undefined,
  aliasRename: { statementId: string; name: string }|undefined,
  diagnosticOnly: boolean
) => {
  const lexical=prepareSourceLexicalGraphCandidateInternal(source,before,ids,aliasRename,diagnosticOnly,false);
  if(!lexical)return null;
  const {stagedRootScalarReferenceRoles,graph,...sourceFacts}=lexical;
  const analysis=analyzeMultiDocumentModuleSemantics(graph,{stagedRootScalarReferenceRoles});
  return {...sourceFacts,context:createModuleRuntimeContext(graph,analysis),stagedRootScalarReferenceRoles};
};

/** Hypothetical lexical custody is intentionally not a typed/runtime
 * compiler candidate. A requalification planner can repair temporarily
 * unresolved names before any semantic analysis is attempted. */
export const prepareSourceLexicalGraphCandidate=(source:string,before:CompiledDslDocument,ids:ReadonlyMap<number,string>)=>{
  const candidate=prepareSourceLexicalGraphCandidateInternal(source,before,ids,undefined,false,true);
  return candidate?{parsed:candidate.parsed,namespace:candidate.namespace,sourceRevision:candidate.sourceRevision}:null;
};

const prepareSourceLexicalGraphCandidateInternal = (
  source: string,
  before: CompiledDslDocument,
  ids: ReadonlyMap<number, string> | undefined,
  aliasRename: { statementId: string; name: string }|undefined,
  diagnosticOnly: boolean,
  allowUnrepairedReferences:boolean
) => {
  const context = before.moduleRuntimeContext;
  const { stagedRootScalarReferenceRoles, namespaceTransition } = sourceInterpretationFor(before);
  if (!context) return null;
  const graph = context.graph;
  const root = graph.nodes.get(graph.rootDocumentId);
  const revision = before.spans.sourceMap.sourceRevision;
  if ((!context.valid&&!diagnosticOnly) || context.analysis.graph!==graph || !graph.valid || !root || !ids || root.artifact.source.kind !== "root-current" ||
      root.artifact.source.normalizedSource !== before.spans.sourceMap.source ||
      root.artifact.source.sourceRevision !== revision || !Number.isSafeInteger(revision + 1)) return null;
  const snapshot = { ...graph.rootSource, normalizedSource: source, sourceRevision: revision + 1 };
  const artifact = analyzeMultiDocumentSource(snapshot, {
    statementIdByStatementIndex: ids, declarationContributors: [moduleDeclarationContributor],
    stagedAuthoredEndpoint: stagedRootScalarReferenceRoles, namespaceTransition
  });
  const validForPurpose=allowUnrepairedReferences
    ? hasCurrentSupportedVersion(artifact.parsed)&&!artifact.parsed.diagnostics.some(row=>row.severity==="error")&&
      !artifact.sourceLexicalNamespace.diagnostics.some(row=>row.severity==="error"&&row.code==="source-namespace-collision")
    : artifact.syntaxValid;
  if (!validForPurpose || artifact.parsed.statements.length !== before.statements.length ||
      artifact.statementIdByStatementIndex.size !== ids.size ||
      [...ids].some(([index, identity]) => artifact.statementIdByStatementIndex.get(index) !== identity) ||
      artifact.imports.length !== root.artifact.imports.length || artifact.imports.some((item, index) => {
        const old = root.artifact.imports[index]!;
        return item.identity.localIdentity !== old.identity.localIdentity || item.importPath !== old.importPath ||
          item.alias !== (old.identity.localIdentity === aliasRename?.statementId ? aliasRename.name : old.alias);
      }) || artifact.reExports.length !== root.artifact.reExports.length || artifact.reExports.some((item, index) => {
        const old = root.artifact.reExports[index]!;
        if (item.exportedName !== old.exportedName) return true;
        if (item.importAlias === old.importAlias) return false;
        const edge = resolvedFileRootImportEdge(root.artifact.sourceLexicalNamespace, root.imports, old.importAlias);
        return !aliasRename || edge?.importIdentity.localIdentity !== aliasRename.statementId || item.importAlias !== aliasRename.name;
      })) return null;
  const publicApi = buildMultiDocumentPublicApiCatalog({ documentId: snapshot.documentId, declarations: artifact.declarations,
    reExports: artifact.reExports, resolveImportCatalog: alias => {
      const edge = resolvedFileRootImportEdge(artifact.sourceLexicalNamespace, root.imports, alias);
      return edge?.targetDocumentId ? graph.nodes.get(edge.targetDocumentId)?.publicApi ?? null : null;
    } });
  const namespace = bindDocumentRecordSemantics(artifact, root.imports.flatMap(edge => {
    const dependency = edge.status === "resolved" && edge.targetDocumentId ? graph.nodes.get(edge.targetDocumentId) : undefined;
    return dependency ? [dependency.artifact] : [];
  }), createGraphExternalNamespaceResolver(graph, snapshot.documentId));
  // The lexical-only relocation stage does not confer a valid public
  // API, type or execution context. Broken references may be exactly what
  // the planner must requalify; final semantic compilation still refuses
  // every candidate with an invalid API or unresolved namespace facts.
  if (!allowUnrepairedReferences&&(!publicApi.valid || namespace.diagnostics.some(d => d.severity === "error"))) return null;
  const imports = root.imports.map((edge, index) => ({ ...edge,
    alias: artifact.imports[index]!.alias, importLocation: artifact.imports[index]!.location, aliasLocation: artifact.imports[index]!.aliasLocation }));
  const nextRoot = { ...root, imports, artifact: { ...artifact, sourceLexicalNamespace: namespace }, publicApi,
    publicApiDiagnostics: publicApi.diagnostics, sourceDiagnostics: [...artifact.parsed.diagnostics, ...namespace.diagnostics] };
  const nextGraph = { ...graph, rootSource: snapshot, nodes: new Map(graph.nodes).set(snapshot.documentId, nextRoot),
    edges: graph.edges.map(edge => edge.importerDocumentId === snapshot.documentId
      ? imports.find(candidate => candidate.importIdentity.localIdentity === edge.importIdentity.localIdentity)! : edge) };
  return { parsed: artifact.parsed, namespace, graph:nextGraph, sourceRevision: snapshot.sourceRevision, stagedRootScalarReferenceRoles };
};

/** A source-only diagnostic witness shares the exact saved graph rebinding
 * path. An incompletely typed root may be analyzed solely here; the private
 * hypothetical compiler result is never returned as geometry, candidate,
 * edit, dependency, or retention authority. */
export const compileSourceSemanticDiagnosticWitness=(
  source:string,before:CompiledDslDocument,ids:ReadonlyMap<number,string>
)=>{
  const candidate=prepareSourceSemanticGraphCandidateInternal(source,before,ids,undefined,true);
  if(!candidate)return null;
  const compiled=compileDslDocument(source,{
    ...sourceInterpretationFor(before),preparsed:candidate.parsed,sourceRevision:candidate.sourceRevision,
    assignedStatementIds:ids,moduleRuntimeContext:candidate.context,skipScalarGeometryUnassignedDraft:true
  });
  // A second authoring projection may withhold the very fields we are
  // checking. Do not infer successful typing from its candidate document.
  if(compiled.unassignedReferenceDraft)return null;
  const diagnostics=[...compiled.diagnostics,...compiled.bindingIssueDiagnostics??[]].filter(diagnostic=>diagnostic.severity==="error");
  return compiled.document||diagnostics.length?{sourceRevision:candidate.sourceRevision,diagnostics}:null;
};

/** Assign old IDs to actual reparsed ranges of an exact direct-const split.
 * A relocated declaration is the sole exception to span translation. All
 * other statements must map one-to-one, including the original table. */
export const directConstRelocationCandidateIds = (
  compiled: CompiledDslDocument,
  editedSource: string,
  plan: DirectConstRelocation,
  additionalEdits: readonly ExactRenameEdit[]
): ReadonlyMap<number, string> | null => {
  const ids = compiled.statementMap?.statementIdByStatementIndex;
  if (!ids) return null;
  const source = compiled.spans.sourceMap.source;
  const replacements = [plan.insertion, plan.mapping, ...additionalEdits]
    .sort((a, b) => a.from - b.from || a.to - b.to);
  if (!exactRenameEditsMatchSource(source, replacements, true) ||
      additionalEdits.some(edit => edit.from === edit.to)) return null;
  const applied = replacements.reduceRight((text, edit) =>
    text.slice(0, edit.from) + edit.newText + text.slice(edit.to), source);
  if (applied !== editedSource) return null;
  const interpretation = sourceInterpretationFor(compiled);
  const parsed = parseDslSnapshot({ normalizedSource: editedSource,
    sourceRevision: compiled.spans.sourceMap.sourceRevision + 1 }, interpretation.stagedRootScalarReferenceRoles, interpretation.namespaceTransition);
  if (parsed.diagnostics.some(diagnostic => diagnostic.severity === "error") ||
      parsed.statements.length !== compiled.statements.length) return null;
  const translate = (offset: number, beforeInsertion = false) => {
    let shifted = offset;
    for (const edit of replacements) {
      if (edit.to <= offset && !(beforeInsertion && edit.from === offset && edit.to === offset)) {
        shifted += edit.newText.length - (edit.to - edit.from);
      } else if (edit.from < offset && offset < edit.to) return null;
    }
    return shifted;
  };
  const idByNewIndex = new Map<number, string>();
  const newIndexByOldIndex = new Map<number, number>();
  const visited = new Set<number>();
  for (const [oldIndex, prior] of compiled.statements.entries()) {
    const moved = oldIndex === plan.declarationIndex;
    const from = moved ? translate(plan.insertion.from, true) : translate(prior.documentRange.from);
    if (from === null) return null;
    const matches = parsed.statements.flatMap((candidate, index) => {
      if (candidate.documentRange.from !== from || candidate.kind !== prior.kind) return [];
      const expected = moved && plan.renameRole === "backing" ? plan.newName : prior.name;
      return candidate.name === expected ? [index] : [];
    });
    if (matches.length !== 1 || visited.has(matches[0]!)) return null;
    const newIndex = matches[0]!;
    const candidate = parsed.statements[newIndex]!;
    if (moved && (candidate.kind !== "typedDeclaration" || candidate.directModuleExportConst)) return null;
    visited.add(newIndex);
    newIndexByOldIndex.set(oldIndex, newIndex);
    const identity = ids.get(oldIndex);
    if (identity) idByNewIndex.set(newIndex, identity);
  }
  const assignedBlock = parsed.statements[newIndexByOldIndex.get(plan.blockIndex)!];
  const assignedDecl = parsed.statements[newIndexByOldIndex.get(plan.declarationIndex)!];
  if (assignedBlock?.kind !== "moduleExportBlock" || assignedDecl?.kind !== "typedDeclaration" ||
      assignedBlock.enclosing?.statementIndex !== assignedDecl.enclosing?.statementIndex) return null;
  const mappedEntry = assignedBlock.entries[plan.entryIndex];
  if (!mappedEntry || mappedEntry.shorthand || mappedEntry.directConstSpan ||
      mappedEntry.name !== (plan.renameRole === "public" ? plan.newName : plan.oldName) ||
      mappedEntry.targetSegments.length !== 1 || mappedEntry.targetSegments[0]?.name !== assignedDecl.name ||
      idByNewIndex.size !== ids.size) return null;
  return idByNewIndex;
};
