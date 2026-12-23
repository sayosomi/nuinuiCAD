export * from "./document/multiDocumentPrimitives";
export * from "./document/multiDocumentImportGraph";
export * from "./document/multiDocumentPublicApi";
export * from "./document/multiDocumentModuleSemantics";
export * from "./document/multiDocumentModuleLanguage";
export {
  buildMultiDocumentSemanticOccurrenceIndex,
  isMultiDocumentPublicIdentity,
  planMultiDocumentRename,
  projectDslSemanticDocumentView,
  queryMultiDocumentDefinition,
  queryMultiDocumentImportFileTarget,
  queryMultiDocumentImportFileReferences,
  queryMultiDocumentReferences,
  selectProvenExportShorthandBacking,
  selectMultiDocumentSemanticOccurrenceAt,
  type DslSemanticIdentityResolver,
  type MultiDocumentDefinitionResult,
  type MultiDocumentReferencesResult,
  type MultiDocumentRenameDocumentPlan,
  type MultiDocumentRenameDocumentProof,
  type MultiDocumentRenameDocumentProofResult,
  type MultiDocumentRenameEdit,
  type MultiDocumentRenamePlan,
  type MultiDocumentRenamePlanResult,
  type MultiDocumentReverseImporterDiscovery,
  type MultiDocumentSemanticDocumentView,
  type MultiDocumentSemanticOccurrence,
  type MultiDocumentSemanticOccurrenceIndex
} from "./document/multiDocumentLanguageQueries";
export * from "./document/multiDocumentLintDiagnostics";
export * from "./workspace/currentCompiledSemanticSnapshot";
export { createDslHoverQueryView, type DslHoverQueryView } from "./dsl/dslHoverQueryView";
export { queryAuthoredSourceOperationOwner, type AuthoredSourceOperationOwner, type AuthoredSourceOperationResult, type SourceOperationFailure } from "./document/sourceOperationAuthority";
export * from "./document/sourceOperationIdentifier";
export * from "./document/sourceOperationTypedSite";
export * from "./document/sourceOperationReceipt";

export { querySourceDeclarationFacts, queryRuntimeDeclarationFacts, type SourceDeclarationFacts, type SourceDeclarationFactsResult } from "./document/sourceDeclarationFacts";
