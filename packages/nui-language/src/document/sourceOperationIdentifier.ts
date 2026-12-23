import type { CompiledDslDocument } from "../dsl/dslDocument";
import {
  buildMultiDocumentSemanticOccurrenceIndex, queryMultiDocumentDefinition, selectMultiDocumentSemanticDeclaration,
  selectMultiDocumentSemanticOccurrenceAt, type MultiDocumentSemanticOccurrence, type MultiDocumentSemanticOccurrenceIndex
} from "./multiDocumentLanguageQueries";
import { projectMultiDocumentModuleSemanticDocumentView } from "./multiDocumentModuleLanguage";
import {
  sameDocumentSourceIdentity, sameDocumentSourceSnapshot, sourceIdentityOf,
  type DocumentQualifiedSemanticIdentity, type RootCurrentSourceSnapshot, type MultiDocumentSourceSnapshot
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

/** Reuse the registered consumer's canonical graph occurrence index for
 * F12. A dirty dependent declaration has its own exact active compiler;
 * never project saved coordinates into that differently-versioned text.
 * The read-only proof cannot be used as a Source edit receipt. */
export const querySourceDefinitionOperationInIndex=(input:{
  compiled:CompiledDslDocument;source:RootCurrentSourceSnapshot;position:number;index:MultiDocumentSemanticOccurrenceIndex;
  compilerForSource?:(source:MultiDocumentSourceSnapshot)=>CompiledDslDocument|undefined
})=>{
  const authority=sourceOperationGraphContext(input.compiled);
  if(authority.status!=="ready"||authority.context.graph!==input.index.graph||
    !sameDocumentSourceSnapshot(input.source,authority.context.graph.rootSource))return null;
  const result=queryMultiDocumentDefinition({index:input.index,documentId:input.source.documentId,position:input.position});
  if(!result)return null;
  for(const location of [result.reference,result.target]){
    const source=input.index.sourceByDocument.get(location.source.documentId);
    if(!source||!sameDocumentSourceIdentity(location.source,sourceIdentityOf(source)))return null;
    const compiled=input.compilerForSource?.(source)??input.compiled;
    if(!authoredGraphReadOnlyRangeMatches({compiled,source,range:location.range}))return null;
  }
  return result;
};
