import type { CompiledDslDocument } from "../dsl/dslDocument";
import {
  buildMultiDocumentSemanticOccurrenceIndex, queryMultiDocumentDefinition, queryMultiDocumentReferences, selectMultiDocumentSemanticDeclaration,
  selectMultiDocumentSemanticOccurrenceAt, type MultiDocumentSemanticOccurrence, type MultiDocumentSemanticOccurrenceIndex, type MultiDocumentReverseImporterDiscovery
} from "./multiDocumentLanguageQueries";
import { projectMultiDocumentModuleSemanticDocumentView } from "./multiDocumentModuleLanguage";
import {
  sameDocumentSourceIdentity, sameDocumentSourceSnapshot, sourceIdentityOf,
  type DocumentQualifiedSemanticIdentity, type DocumentQualifiedSourceLocation, type RootCurrentSourceSnapshot, type MultiDocumentSourceSnapshot
} from "./multiDocumentPrimitives";
import {
  authoredGraphReadOnlyRangeMatches, queryAuthoredSourceOperationOwner, sourceOperationGraphContext, type AuthoredSourceOperationOwner, type SourceOperationFailure
} from "./sourceOperationAuthority";

export type SourceIdentifierOperationOwner = {
  occurrenceKind: MultiDocumentSemanticOccurrence["kind"];
  identity: DocumentQualifiedSemanticIdentity<string>;
  occurrence: AuthoredSourceOperationOwner;
  declaration: AuthoredSourceOperationOwner;
};

export type SourceIdentifierOperationResult =
  | { status: "ready"; identifier: SourceIdentifierOperationOwner }
  | SourceOperationFailure
  | { status: "missing" | "ambiguous" | "stale"; reason: "identifier" | "declaration" };

/** No second occurrence index or name resolver: use the same compiler/family
 * projection and caret selection that the three existing language queries
 * use. The occurrence location and declaring identity are separate facts. */
export const querySourceIdentifierOperation = (input: {
  compiled: CompiledDslDocument;
  source: RootCurrentSourceSnapshot;
  position: number;
}): SourceIdentifierOperationResult => {
  const authority = sourceOperationGraphContext(input.compiled);
  if (authority.status !== "ready") return authority;
  const graph = authority.context.graph;
  if (!sameDocumentSourceSnapshot(input.source, graph.rootSource)) return { status: "stale", reason: "document" };
  if (!Number.isSafeInteger(input.position) || input.position < 0 || input.position > input.source.normalizedSource.length) {
    return { status: "stale", reason: "range" };
  }
  const view = projectMultiDocumentModuleSemanticDocumentView({ source: input.source, compiled: input.compiled });
  const index = buildMultiDocumentSemanticOccurrenceIndex({ graph, documentViews: [view] });
  if (!index.valid) return { status: "stale", reason: "identifier" };
  const selection = selectMultiDocumentSemanticOccurrenceAt(index, input.source.documentId, input.position);
  if (selection.status !== "ready") return { status: selection.status, reason: "identifier" };
  const item = selection.occurrence;
  const declaration = selectMultiDocumentSemanticDeclaration(index, item.identity);
  if (declaration.status !== "ready") return { status: declaration.status, reason: "declaration" };
  const target = declaration.occurrence;
  const declarationSource = index.sourceByDocument.get(item.identity.documentId);
  if (!declarationSource || target.location.source.documentId !== item.identity.documentId ||
      !sameDocumentSourceIdentity(target.location.source, sourceIdentityOf(declarationSource)) ||
      !sameDocumentSourceIdentity(item.location.source, sourceIdentityOf(input.source))) {
    return { status: "stale", reason: "declaration" };
  }
  const prove = (source: NonNullable<typeof declarationSource>, occurrence: MultiDocumentSemanticOccurrence) =>
    queryAuthoredSourceOperationOwner({
      compiled: input.compiled, source, range: occurrence.location.range,
      expectedText: source.normalizedSource.slice(occurrence.location.range.from, occurrence.location.range.to)
    });
  const occurrence = prove(input.source, item);
  if (occurrence.status !== "ready") return occurrence;
  const declaringOwner = prove(declarationSource, target);
  if (declaringOwner.status !== "ready") return declaringOwner;
  return { status: "ready", identifier: {
    occurrenceKind: item.kind, identity: { ...item.identity },
    occurrence: occurrence.owner, declaration: declaringOwner.owner
  } };
};

type SourceReadOnlyIdentifierQuery={
  compiled:CompiledDslDocument;source:RootCurrentSourceSnapshot;position:number;index:MultiDocumentSemanticOccurrenceIndex;
  compilerForSource?:(source:MultiDocumentSourceSnapshot)=>CompiledDslDocument|undefined
};

const readOnlyQueryGraphIsCurrent=(input:SourceReadOnlyIdentifierQuery)=>{
  const authority=sourceOperationGraphContext(input.compiled);
  return authority.status==="ready"&&authority.context.graph===input.index.graph&&
    sameDocumentSourceSnapshot(input.source,authority.context.graph.rootSource);
};

const locationIsProven=(input:SourceReadOnlyIdentifierQuery,indexes:readonly MultiDocumentSemanticOccurrenceIndex[],location:DocumentQualifiedSourceLocation)=>{
  const candidates=indexes.flatMap(index=>{
    const source=index.sourceByDocument.get(location.source.documentId);
    return source&&sameDocumentSourceIdentity(location.source,sourceIdentityOf(source))?[source]:[];
  });
  const source=candidates[0];
  if(!source||candidates.some(other=>!sameDocumentSourceSnapshot(source,other)))return false;
  const compiled=input.compilerForSource?.(source)??input.compiled;
  return authoredGraphReadOnlyRangeMatches({compiled,source,range:location.range});
};

/** Reuse the registered consumer's canonical graph occurrence index for
 * F12. A dirty dependent declaration has its own exact active compiler;
 * never project saved coordinates into that differently-versioned text.
 * The read-only proof cannot be used as a Source edit receipt. */
export const querySourceDefinitionOperationInIndex=(input:SourceReadOnlyIdentifierQuery)=>{
  if(!readOnlyQueryGraphIsCurrent(input))return null;
  const result=queryMultiDocumentDefinition({index:input.index,documentId:input.source.documentId,position:input.position});
  if(!result||![result.reference,result.target].every(location=>locationIsProven(input,[input.index],location)))return null;
  return result;
};

/** Share the same graph and authored read-only ownership proof for
 * reference search. The canonical reverse discovery decides which
 * document versions and identities are eligible; only their proved
 * physical occurrences are published. A missing declaration is not an
 * authorized identity, and this partial read-only result is not a rename. */
export const querySourceReferencesOperationInIndex=(input:SourceReadOnlyIdentifierQuery&{
  reverseImporters?:MultiDocumentReverseImporterDiscovery
})=>{
  if(!readOnlyQueryGraphIsCurrent(input))return null;
  const result=queryMultiDocumentReferences({index:input.index,documentId:input.source.documentId,
    position:input.position,reverseImporters:input.reverseImporters});
  if(!result)return null;
  const indexes=[input.index,...input.reverseImporters?.indexes??[]];
  if(!locationIsProven(input,indexes,result.declaration))return null;
  return {...result,references:result.references.filter(location=>locationIsProven(input,indexes,location))};
};
