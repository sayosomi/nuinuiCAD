export * from "./types/geometry";
export * from "./dsl/dslTypes";
export * from "./dsl/dslValueTypes";
export * from "./dsl/dslParser";
export * from "./dsl/dslCompiler";
export * from "./dsl/dslDocument";
export * from "./dsl/dslSerializer";
export * from "./dsl/dslSerializeElement";
export * from "./dsl/dslReferenceTokens";
export * from "./dsl/dslSemanticOccurrenceIndex";
export * from "./dsl/dslLintDiagnostics";
export * from "./dsl/dslDefinitionQuery";
export * from "./dsl/dslReferencesQuery";
export * from "./dsl/dslRenameQuery";
export * from "./dsl/dslHoverQuery";
export { mayHaveDslLocalArgumentAt, queryDslLocalArgumentUse } from "./dsl/dslLocalArgumentQueries";
export * from "./dsl/dslNavigationQuery";
export * from "./dsl/dslCanvasRevealQuery";
export * from "./dsl/dslRevealRuntimeProjection";
export * from "./dsl/dslGeneratedOccurrenceInputProof";
export * from "./dsl/dslCompletionQuery";
export * from "./dsl/dslCallParser";
export * from "./dsl/dslConstructionCategoryQuickFixQuery";
export * from "./dsl/dslDeclarationParser";
export * from "./dsl/dslDocumentSymbolQuery";
export * from "./dsl/dslSignatureHelpQuery";
export * from "./dsl/dslHighlight";
export * from "./dsl/dslFoldingQuery";
export * from "./dsl/dslFormattingQuery";
export * from "./dsl/dslGeometryReferenceRetargetQuery";
export * from "./dsl/dslOutputPreviewRevealQuery";
export { scanWholeGeometryMeasurement } from "./dsl/dslScalarGeometryCall";
export * from "./dsl/dslReferencePickQuery";
export * from "./dsl/sewingReferencePick";
export { sewingGeometryReference, sewingPublishedGeometry } from "./dsl/sewingBindings";
export { sewingArtworkTemplates } from "./dsl/sewingArtwork";
export { structuredPickScope, structuredAuthoredPickScope } from "./dsl/moduleUnassignedReference";
export { pureConstructionGraphDraftSlotsFor } from "./dsl/moduleUnassignedReference";
export { pureConstructionDraftSourceAt, pureConstructionDraftReplacementMatches, completedPureConstructionSourceAt, occupiedPureConstructionPickSource } from "./dsl/dslPureConstructionReferenceSource";
export { orderedConstructionReferenceSelectionCount, occupiedImmutableGeometryReferenceSource, occupiedConstructionPickSource, ordinaryConstructionDraftOwnerAt, ordinaryConstructionDraftSource, ordinaryConstructionDraftReplacementMatches, occupiedStructuredPickSource, occupiedStructuredPickCollectionSeed, structuredReplacementMatches } from "./dsl/dslStructuredReferenceSource";
export * from "./dsl/dslSourceValueStepQuery";
export * from "./dsl/dslReferenceSpellingQuery";
export { proveGraphModuleBodyOrigin, proveModuleInstance, sameRuntimePath } from "./dsl/dslModuleScalarSourceProof";
export * from "./dsl/dslSourceGeometryReferenceCopyQuery";
export * from "./dsl/dslRandomNumberSourceEditQuery";
export * from "./dsl/dslFixedColorQuery";
export * from "./dsl/dslThemeRoleColorQuery";
export * from "./dsl/dslTypoSuggestionQuery";
export * from "./dsl/dslValueStep";
export * from "./dsl/dslVersion";
export * from "./dsl/logicalStatementSourceMap";
export * from "./dsl/moduleSemanticTypes";
export * from "./dsl/moduleSemanticAnalysis";
export * from "./dsl/moduleMaterialization";
export * from "./dsl/moduleRuntimeContext";
export * from "./dsl/moduleDocumentationLocale";
export * from "./dsl/moduleGeometryInterfaces";
export * from "./dsl/sourceOwnership";
export * from "./dsl/nestedPublicCanvasMember";
export * from "./model/cadDocumentTypes";
export * from "./model/elementFactory";
export * from "./model/elementNames";
export * from "./model/pointAnchors";
export * from "./model/dependencies";
export * from "./parameters/parameterDefinitions";
export * from "./parameters/parameterAccess";
export * from "./geometry/numericExpressions";
export * from "./geometry/numericExpressionParser";
export * from "./geometry/numericExpressionLiteralSpan";
export * from "./geometry/numericGeometryProperties";
export * from "./scalars/types";
export * from "./scalars/expressionAst";
export * from "./scalars/expressionParser";
export * from "./scalars/expressionTokenizer";
export * from "./scalars/expressionTypecheck";
export * from "./scalars/bindingCatalog";
export * from "./scalars/bindingAnalysis";
export * from "./scalars/typedExpressionAst";
export * from "./scalars/typedDeclarationAnalysis";
export * from "./scalars/typedDependencyGraph";
export * from "./scalars/generatedReadOwnership";
export * from "./scalars/moduleDemandProjection";
export * from "./scalars/runtimeImpactClosure";
export * from "./scalars/scalarProgram";
export * from "./scalars/rangeValues";
export { moduleRecordCollectionBinderFieldIdForPath } from "./scalars/moduleScalarRuntime";
export * from "./nuiDiagnostics";
export * from "./nuiDiagnosticFingerprint";
export * from "./nuiLanguageSession";
export * from "./dsl/bindingCatalogAdapter";
export * from "./dsl/dslActivity";
export * from "./dsl/dslApplyArgs";
export * from "./dsl/dslArgScanner";
export * from "./dsl/dslCallAuthoringContext";
export * from "./dsl/dslCallCompletionCandidates";
export * from "./dsl/dslCallCompletionContext";
export * from "./dsl/dslCompilationGuard";
export * from "./dsl/dslCompiledGeometryProperty";
export * from "./dsl/dslCompletionContext";
export * from "./dsl/dslCompletionMetadata";
export * from "./dsl/dslConstructions";
export { numericConstructionInputBindingIdFor } from "./dsl/rootNumericConstructionInputs";
export { moduleNumericConstructionInputSlotIdFor } from "./dsl/dslConstructionInputMetadata";
export * from "./dsl/dslConstructionsSettings";
export * from "./dsl/dslDeclarationSerializer";
export * from "./dsl/dslDeclaredTypeCompletionContext";
export * from "./dsl/dslDiagnosticSpan";
export * from "./dsl/dslDocumentTestUtils";
export * from "./dsl/dslElementParameterToken";
export * from "./dsl/dslExportParser";
export * from "./dsl/dslExpressionFormat";
export * from "./dsl/dslGeometryArrayCompletionContext";
export * from "./dsl/dslModifierAuthoring";
export * from "./dsl/dslModifierAuthoringIndex";
export * from "./dsl/dslModifierCompletionContext";
export * from "./dsl/dslModuleCompletionContext";
export * from "./dsl/dslModuleParser";
export * from "./dsl/dslMultiDocumentSyntax";
export * from "./dsl/dslNameSelection";
export * from "./dsl/dslNumericTypeOptions";
export * from "./dsl/dslNumericTypeOptionsCompletionContext";
export * from "./dsl/dslParameterSpanScanner";
export * from "./dsl/dslParameterSpans";
export * from "./dsl/dslPrintLayoutAttributes";
export * from "./dsl/dslPrintLayoutBlockLocation";
export * from "./dsl/dslPrintLayoutPlacementIndex";
export * from "./dsl/dslPropertyReferenceSyntax";
export * from "./dsl/dslPropertyScalarCompletionContext";
export * from "./dsl/dslRecordParser";
export * from "./dsl/dslReferences";
export * from "./dsl/dslSettingsParser";
export * from "./dsl/dslStatementKeywords";
export * from "./dsl/dslStatementProjection";
export * from "./dsl/dslTemplateHoleCompletionContext";
export * from "./dsl/dslTokens";
export * from "./dsl/dslTypeParser";
export * from "./dsl/dslTypedDeclarationCompletionContext";
export * from "./dsl/dslTypedGeometryPropertyCompletionContext";
export * from "./dsl/dslTypedValueStep";
export * from "./dsl/dslTypoMatcher";
export * from "./dsl/dslValueSpans";
export * from "./dsl/dslVariableToken";
export * from "./dsl/expressionReferenceToken";
export * from "./dsl/geometryArrayExpression";
export * from "./dsl/geometryArrayRuntimeLowering";
export * from "./dsl/geometryArraySemanticAnalysis";
export * from "./dsl/geometryArraySemantics";
export * from "./dsl/geometryArraySourceAnnotations";
export * from "./dsl/geometryArrayTypes";
export * from "./dsl/lexicalScopeIndexAdapter";
export * from "./dsl/moduleBodySemantic";
export * from "./dsl/moduleCallGraph";
export * from "./dsl/moduleCompletionCandidates";
export * from "./dsl/moduleDocumentation";
export * from "./dsl/moduleExecutionCompiler";
export * from "./dsl/moduleGeometryArrayRuntime";
export * from "./dsl/moduleGeometryRuntime";
export * from "./dsl/moduleGeometryRuntimeLowering";
export * from "./dsl/moduleGeometryValueProgram";
export * from "./dsl/moduleLexicalResolution";
export * from "./dsl/moduleMutationOwnership";
export * from "./dsl/moduleScalarExpression";
export * from "./dsl/moduleSemanticEditor";
export * from "./dsl/recordSemanticAnalysis";
export * from "./dsl/sourceLexicalNamespaceIndex";
export * from "./dsl/transformationRecipes";
export * from "./geometry/numericExpressionInputAliases";
export * from "./geometry/numericExpressionProperties";
export * from "./geometry/numericExpressionTypes";
export * from "./model/cadIds";
export * from "./model/containers";
export * from "./model/drawingModifierInspection";
export * from "./model/elementActivity";
export * from "./model/occurrenceStyle";
export * from "./model/runtimeElementPublication";
export * from "./model/geometryValueOccurrence";
export * from "./model/groups";
export * from "./model/effectiveDrawableLayer";
export * from "./model/occurrenceLayer";
export { runtimeAncestors, runtimeDescendantIds } from "./model/containers";
export * from "./scalars/angleMath";
export * from "./scalars/bindingDiagnostics";
export * from "./scalars/bindingIssueDiagnostics";
export * from "./scalars/bindingProgramEligibility";
export * from "./scalars/bindingResolution";
export * from "./scalars/bindingResolutionSweepState";
export * from "./scalars/bindingVersions";
export * from "./scalars/builtinConstants";
export * from "./scalars/builtinFunctionSemantics";
export * from "./scalars/builtinFunctions";
export * from "./scalars/builtinGeometryArgumentResolution";
export * from "./scalars/conditionalGroupConditionCompiler";
export * from "./scalars/containerIndex";
export * from "./scalars/expressionReferenceCollector";
export * from "./scalars/forGroupMutationCore";
export * from "./scalars/lexicalScopeIndex";
export * from "./scalars/literalScanner";
export * from "./scalars/liveTypedBindingVisibility";
export * from "./scalars/moduleNumericRuntime";
export * from "./scalars/moduleScalarRuntime";
export * from "./scalars/numericBindingCompiler";
export * from "./scalars/numericLiteral";
export * from "./scalars/propertyBindingCompiler";
export * from "./scalars/recordScalarLowering";
export * from "./scalars/recordIterationFrame";
export * from "./scalars/scalarAssignability";
export * from "./scalars/scalarExpressionPositionClassifier";
export * from "./scalars/scalarJson";
export * from "./scalars/textTemplate";
export * from "./scalars/textTemplateScan";
export * from "./scalars/typedGeometryPropertyResolution";
export * from "./scalars/typedRenameAnalysis";
export * from "./scalars/typedRenameOccurrences";
export * from "./scalars/typedValueCandidates";
export * from "./scalars/typedVariableQuickFixes";
export * as dslDocument from "./dsl/dslDocument";
export * as builtinFunctions from "./scalars/builtinFunctions";

export * from "./dsl/dslEvaluationResultQuery";

export {
  geometryConstConversionDirectionAt,
  usesLocalModuleGraphForGeometryConstConversion,
  verifyGeometryConstConversionSemantics,
  type GeometryConstConversionDirection,
  type GeometryConstConversionSemanticCandidate,
  type GeometryConstConversionSemanticResult
} from "./dsl/dslGeometryConstConversionQuery";

export { authoredFromDrawable } from "./dsl/authoredFromMove";

export {
  authoredDrawableGroupMoveOfferAt,
  queryMoveElementSource,
  queryMoveElementDestinations,
  namespaceMoveInsertionBoundaries,
  prepareNamespaceMoveAtBoundary,
  planMoveElementReferenceProof,
  prepareStaticSegmentOrderChange,
  type MoveElementSource,
  type MoveElementDestination,
  type MoveElementRefusal,
  type MoveElementRefusalDetail
} from "./dsl/dslMoveElementToGroup";

export {
  sourcePointConversionAvailabilityAt, constantPointNumericAst, pointConversionNumericDefault, canConvertOffsetToCoordinateAt,
  planCoordinateOffsetConversion,
  moduleCoordinatePointStatementAt,
  planAbsolutePointConversion,
  canConvertXyOffsetToPolarAt, formatPolarConversionNumber, isXyOffsetAt,
  planXyOffsetToPolar,
  type CoordinateOffsetConversionPlan,
  type CoordinateOffsetDirection
} from "./dsl/dslCoordinateOffsetConversionQuery";

export { moduleScalarBindingIdFor, moduleParameterScalarBindingIdFor } from "./scalars/moduleScalarRuntime";
export { compileDslLayerVisibilityValues } from "./dsl/dslLayerVisibility";
export { compileDslLayerVisibilityCandidate, planDslLayerVisibilityEdit, planDslLayerVisibilityOperation, readDslLocalPublicLayerResetWitness, resolveDslLocalPublicLayerResetTarget } from "./dsl/dslLayerVisibilityEditQuery";
export type { DslLayerVisibilityEditTarget, DslLayerVisibilityOperation, DslLayerVisibilitySourceEdit, DslLocalPublicLayerResetWitness } from "./dsl/dslLayerVisibilityEditQuery";

export { occupiedModuleStagePointSlotForTarget } from "./dsl/moduleStagePointUnassignedReferenceProjection";
export { rootStageSlotForPick } from "./dsl/dslRootStageUnassignedReference";

export { isUnassignedScalarGeometryName } from "./dsl/dslAngleUnassignedReference";

export { isLegacyCoordinateKey, legacyBezierCoordinate, legacyPolylineCoordinate, type LegacyCoordinateKey, prepareSelectedLegacyCoordinateArithmeticExcerpt, readSelectedLegacyCoordinateArithmeticExcerpt, selectLegacyCoordinateArithmeticTarget, type SelectedLegacyCoordinateArithmeticTarget } from "./dsl/dslSelectedLegacyNumericProvenance";
export { createSelectedNumericSpanProjection } from "./geometry/selectedNumericSpanProjection";

export { prepareSelectedGeneratedLegacyCoordinateExcerpt, type SelectedGeneratedLegacyCoordinateTarget, type SelectedLegacyCoordinateReferenceTarget } from "./dsl/dslSelectedLegacyNumericProvenance";

export { proveStaticSiblingSegmentMovePreconditions, proveFormalStaticSegmentMoveCorrespondence, canonicalTransformationStageIdentity, canonicalRetainedTransformationPlansMatch, type AuthoredFromStageReadChange } from "./dsl/moduleSegmentMoveProof";

export { completedStagePointSlotForTarget, completedStagePointIdForReference, completedStageHeaderSourceForTarget, stageDraftReplacementMatches } from "./dsl/dslStageReferenceSource";

export { generatedDraftReferenceSourceAt, completedGeneratedReferenceSourceAt, generatedReferenceSourceForAnchor, generatedMemberCensus, emptyExtractRightDiagnosticSourceFor } from "./dsl/dslGeneratedReferenceSource";

export { staticModuleOccurrencesFor } from "./dsl/referencePickExampleOccurrenceScope";

export { geometryConstructionReferenceInventory, geometryPureConstructionReferenceInventory } from "./dsl/dslGeometryReferenceRole";
export * from "./dsl/geometrySetSelection";

export * from "./dsl/geometrySetRuntimeSelection";

export * from "./dsl/geometrySetApplyPlan";

export { isOrdinaryBlankReferenceArgument } from "./dsl/dslConstructionArgumentSource";

export { ordinaryBlankReferenceActivationRegion, ordinaryDirectReferenceActivationRegion } from "./dsl/dslConstructionArgumentSource";
export { completedModuleExportPickSource, moduleExportPickReaders } from "./dsl/dslModuleExportPickSource";
export { completedModuleScalarArgumentPickSource, moduleScalarArgumentPickTarget } from "./dsl/dslModuleScalarArgumentPickSource";

export { generatedNumericReferenceFieldsFor, generatedDeclarationKinds } from "./dsl/dslExtractDeclarationSchema";
export { compileGeometrySetEffectiveAttributes } from "./dsl/geometrySetEffectiveAttributes";
export { numericVacancySlotsFor,numericVacancyDraftSourceAt,numericVacancyReplacementMatches,numericDraftSourceDiagnosticsRetained } from "./dsl/dslNumericVacancySource";
