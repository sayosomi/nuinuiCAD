import type { CompiledDslDocument } from "../dsl/dslDocument";
import { createDslSemanticOccurrenceIndex, dslSemanticIdentityKey, type DslSemanticOccurrence, type DslSemanticOccurrenceIndex } from "../dsl/dslSemanticOccurrenceIndex";
import { documentRecordTypeIdentity } from "../dsl/recordSemanticAnalysis";
import { parseDslReferenceToken, readDslReferencePathSegments } from "../dsl/dslReferenceTokens";
import { resolveSourceLexicalPath } from "../dsl/sourceLexicalNamespaceIndex";
import { createGraphExternalNamespaceResolver } from "./multiDocumentImportGraph";
import { reExportReferenceOccurrencesForNode, type MultiDocumentSemanticDocumentView } from "./multiDocumentLanguageQueries";
import type { MultiDocumentPublicApiEntry } from "./multiDocumentPublicApi";
import { sourceIdentityOf, sameDocumentSourceIdentity as sameSourceIdentity, type DocumentQualifiedSemanticIdentity, type MultiDocumentSourceSnapshot } from "./multiDocumentPrimitives";

const sameIdentity = (left: DocumentQualifiedSemanticIdentity<string>, right: DocumentQualifiedSemanticIdentity<string>) =>
  left.documentId === right.documentId && left.localIdentity === right.localIdentity;

export const compiledSourceIsExact = (
  source: MultiDocumentSourceSnapshot,
  compiled: CompiledDslDocument
) => {
  const analysis = compiled.moduleSemanticAnalysis;
  if (!analysis || analysis.documentId !== source.documentId) return false;
  if (!analysis.source || !sameSourceIdentity(analysis.source, sourceIdentityOf(source))) return false;
  if (compiled.moduleRuntimeContext && !compiled.moduleRuntimeContext.valid) return false;
  if (compiled.spans.sourceMap.source !== source.normalizedSource) return false;
  if (source.kind === "root-current" && compiled.spans.sourceMap.sourceRevision !== source.sourceRevision) return false;
  if (compiled.diagnostics.some((diagnostic) => diagnostic.severity === "error") || analysis.diagnostics.some((diagnostic) => diagnostic.severity === "error")) return false;
  return true;
};

/** Project only the alias segment of a proven graph-backed Module callee. */
export const moduleCallImportAliasReferences = (
  compiled: CompiledDslDocument, source: MultiDocumentSourceSnapshot
): MultiDocumentSemanticDocumentView["occurrences"] => {
  const context = compiled.moduleRuntimeContext;
  const analysis = compiled.moduleSemanticAnalysis;
  if (!context?.valid || !analysis || !compiledSourceIsExact(source, compiled)) return [];
  const graph = context.graph;
  const root = graph.nodes.get(source.documentId);
  if (!root || root.artifact.source !== graph.rootSource || analysis !== context.analysisFor(source.documentId)) return [];
  const resolve = createGraphExternalNamespaceResolver(graph, source.documentId);
  const directivesById = new Map(root.artifact.imports.map(directive => [directive.identity.localIdentity, directive]));
  return analysis.instances.flatMap(instance => {
    const statement = compiled.statements[instance.statementIndex];
    const callee = instance.callee?.definitionIdentity;
    if (!callee || instance.calleeResolution !== "resolved" || statement?.kind !== "moduleInstance" ||
        root.artifact.statementIdByStatementIndex.get(instance.statementIndex) !== instance.statementId) return [];
    const span = statement.moduleNamePhysicalSpan;
    if (!span || span.sourceRevision !== compiled.spans.sourceMap.sourceRevision || span.segments.length !== 1) return [];
    const { from, to } = span.segments[0]!;
    const ranges = readDslReferencePathSegments(source.normalizedSource, from, to);
    if (ranges.kind !== "valid" || ranges.end !== to || ranges.segments.length !== 2) return [];
    const lookup = resolveSourceLexicalPath(root.artifact.sourceLexicalNamespace, instance.statementIndex,
      parseDslReferenceToken(source.normalizedSource.slice(from, to)), { externalNamespaceResolver: resolve });
    if (lookup.kind !== "external") return [];
    const directive = directivesById.get(lookup.namespace.statementId);
    const entry = lookup.member.value as { family?: string; identity?: DocumentQualifiedSemanticIdentity<string> };
    if (!directive || entry.family !== "module" || !entry.identity || !sameIdentity(entry.identity, callee)) return [];
    const alias = ranges.segments[0]!;
    if (directive.alias !== alias.name || source.normalizedSource.slice(alias.start, alias.end) !== directive.alias) return [];
    return [{ kind: "reference", range: { from: alias.start, to: alias.end }, identity: directive.identity }];
  });
};

/** Split a compiler-proven imported nominal Record reference into its two
 * independently owned tokens. This is explicit navigation, not lint coverage. */
export const qualifiedRecordImportReferences = (
  compiled: CompiledDslDocument, source: MultiDocumentSourceSnapshot, index: DslSemanticOccurrenceIndex
) => {
  const references: Array<MultiDocumentSemanticDocumentView["occurrences"][number]> = [];
  const replaced = new Set<string>();
  const context = compiled.moduleRuntimeContext;
  if (!context?.valid || !compiledSourceIsExact(source, compiled)) return { references, replaced };
  const graph = context.graph;
  const root = graph.nodes.get(source.documentId);
  if (!root || root.artifact.source !== graph.rootSource || !root.artifact.imports.length) {
    return { references, replaced };
  }
  const resolve = createGraphExternalNamespaceResolver(graph, source.documentId);
  const directivesById = new Map(root.artifact.imports.map(item => [item.identity.localIdentity, item]));
  const statements = root.artifact.parsed.statements;
  let statementIndex = 0;
  for (const occurrence of index.occurrences) {
    if (occurrence.kind !== "reference" || occurrence.identity.kind !== "recordType") continue;
    const { from, to } = occurrence;
    while (statements[statementIndex + 1] && statements[statementIndex + 1]!.documentRange.from <= from) statementIndex++;
    const statement = statements[statementIndex];
    if (!statement || statement.documentRange.from > from || statement.documentRange.to < to) continue;
    const ranges = readDslReferencePathSegments(source.normalizedSource, from, to);
    if (ranges.kind !== "valid" || ranges.end !== to || ranges.segments.length !== 2) continue;
    const lookup = resolveSourceLexicalPath(root.artifact.sourceLexicalNamespace, statementIndex,
      parseDslReferenceToken(source.normalizedSource.slice(from, to)), { externalNamespaceResolver: resolve });
    if (lookup.kind !== "external") continue;
    const entry = lookup.member.value as MultiDocumentPublicApiEntry;
    const directive = directivesById.get(lookup.namespace.statementId);
    if (!directive || entry.family !== "record" ||
        documentRecordTypeIdentity(entry.identity.documentId, entry.identity.localIdentity) !== occurrence.identity.statementId) continue;
    const [alias, member] = ranges.segments;
    if (alias!.name !== directive.alias || source.normalizedSource.slice(alias!.start, alias!.end) !== directive.alias) continue;
    references.push(
      { kind: "reference", identity: directive.identity, range: { from: alias!.start, to: alias!.end } },
      { kind: "reference", identity: entry.identity, range: { from: member!.start, to: member!.end } }
    );
    replaced.add(`${from}:${to}:${dslSemanticIdentityKey(occurrence.identity)}`);
  }
  return { references, replaced };
};


/** Add precisely the graph-owned alias tokens to the canonical rename view.
 * The graph contributes only those identifiers it owns; existing local
 * identities, including the imported Record member, keep their Core identity. */
export const createRenameSemanticOccurrenceIndex = (compiled:CompiledDslDocument):DslSemanticOccurrenceIndex => {
  const core=createDslSemanticOccurrenceIndex(compiled);
  const graph=compiled.moduleRuntimeContext?.graph;
  const root=graph?.nodes.get(graph.rootDocumentId);
  if(!graph?.valid||!root||!root.artifact.imports.length||!compiledSourceIsExact(graph.rootSource,compiled))return core;
  const source=graph.rootSource;
  const importIds=new Set(root.artifact.imports.map(item=>item.identity.localIdentity));
  const result:DslSemanticOccurrence[]=[];
  const alias=(item:{kind:"declaration"|"reference";identity:DocumentQualifiedSemanticIdentity<string>;range:{from:number;to:number}})=>{
    if(item.identity.documentId!==source.documentId||!importIds.has(item.identity.localIdentity))return;
    result.push({...item.range,kind:item.kind,identity:{kind:"source",statementId:item.identity.localIdentity}});
  };
  for(const item of root.artifact.imports)alias({kind:"declaration",identity:item.identity,range:item.aliasLocation.range});
  for(const item of reExportReferenceOccurrencesForNode(graph,root))alias({...item,range:item.location.range});
  for(const item of moduleCallImportAliasReferences(compiled,source))alias(item);
  const records=qualifiedRecordImportReferences(compiled,source,core);
  for(const item of records.references)alias(item);
  const adapted=core.occurrences.map(item=>{
    if(!records.replaced.has(`${item.from}:${item.to}:${dslSemanticIdentityKey(item.identity)}`))return item;
    const members=records.references.filter(reference=>reference.range.from>item.from&&reference.range.to===item.to&&
      !(reference.identity.documentId===source.documentId&&importIds.has(reference.identity.localIdentity)));
    const member=members.length===1?members[0]:undefined;
    return member?{...item,from:member.range.from,to:member.range.to}:item;
  });
  const declarationsByIdentity=new Map(core.declarationsByIdentity);
  for(const item of result)if(item.kind==="declaration")
    declarationsByIdentity.set(dslSemanticIdentityKey(item.identity),[{from:item.from,to:item.to}]);
  return {occurrences:[...adapted,...result],declarationsByIdentity};
};
