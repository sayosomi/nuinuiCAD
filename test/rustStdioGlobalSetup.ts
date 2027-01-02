import { execFile } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  statSync
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import type { TestProject, TestSpecification, WatcherTriggerPattern } from "vitest/node";

const providedBinaryKey = "rustStdioParityBinaryPath";
const providedFixtureBinaryKey = "rustFixtureParityBinaryPath";
const buildTimeoutMs = 5 * 60 * 1000;
const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const cargoManifest = join(repositoryRoot, "rust-evaluator", "Cargo.toml");
const cargoTargetDirectory = join(repositoryRoot, "rust-evaluator", "target", "issue-1656-vitest");
const stdioBinaryName = process.platform === "win32" ? "evaluation_stdio.exe" : "evaluation_stdio";
const fixtureBinaryName = process.platform === "win32" ? "evaluate_fixture.exe" : "evaluate_fixture";
const stdioBinaryPath = join(cargoTargetDirectory, "debug", stdioBinaryName);
const fixtureBinaryPath = join(cargoTargetDirectory, "debug", "examples", fixtureBinaryName);
type RustArtifact = "stdio" | "fixture";

const stdioTargetTestFiles = new Set([
  resolve(repositoryRoot, "src/node/rustLabelPreview.integration.test.ts"),
  resolve(repositoryRoot, "src/dsl/generatedOccurrenceInputInspection.integration.test.ts"),
  resolve(repositoryRoot, "test/issue3277GeneratedImmutableFrame.integration.test.ts"),
  resolve(repositoryRoot, "test/issue3282ConditionalGeometryBuiltin.integration.test.ts"),
  resolve(repositoryRoot, "test/issue3287ScopedOrdinalReceipts.integration.test.ts"),
  resolve(repositoryRoot, "test/issue3299GeneratedModuleGeometryBinderRust.integration.test.ts"),
  resolve(repositoryRoot, "test/issue3315CarryCollectionPoint.integration.test.ts"),
  resolve(repositoryRoot, "test/issue3321ScalarCarryCollectionMember.integration.test.ts"),
  resolve(repositoryRoot, "test/issue2163LoopMemberRuntime.integration.test.ts"),
  resolve(repositoryRoot, "test/issue3312ImmutableCollectionSelection.integration.test.ts"),
  resolve(repositoryRoot, "test/issue3353GeometryCarryDirectIteration.integration.test.ts"),
  resolve(repositoryRoot, "test/issue3319GeneratedModuleOperationSource.integration.test.ts"),
  resolve(repositoryRoot, "test/issue3320OrderedRecordCarryReadiness.integration.test.ts"),
  resolve(repositoryRoot, "test/issue3331SelectedRecordCarry.integration.test.ts"),
  resolve(repositoryRoot, "test/issue3395NestedRecordFrame.integration.test.ts"),
  resolve(repositoryRoot, "test/issue3337MappedCarryEditProof.integration.test.ts"),
  resolve(repositoryRoot, "test/generatedModuleInvocationOrdinalRust.integration.test.ts"),
  resolve(repositoryRoot, "test/typedOrdinalPropertyMetadataRust.integration.test.ts"),
  resolve(repositoryRoot, "test/transitiveGeneratedModuleControlRust.integration.test.ts"),
  resolve(repositoryRoot, "test/rootCarrySparseDemandRust.integration.test.ts"),
  resolve(repositoryRoot, "test/rootPublicGeometryScalarCarryRust.integration.test.ts"),
  resolve(repositoryRoot, "test/generatedGeometryInputExecutionDomainRust.integration.test.ts"),
  resolve(repositoryRoot, "test/independentGeneratedReadAvailabilityRust.integration.test.ts"),
  resolve(repositoryRoot, "test/qualifiedGeneratedBuiltinRust.integration.test.ts"),
  resolve(repositoryRoot, "test/standaloneSnapshotRust.integration.test.ts"),
  resolve(repositoryRoot, "test/runtimePublicationNativeEvidence.integration.test.ts"),
  resolve(repositoryRoot, "test/authoredFromMoveOrder.integration.test.ts"),
  resolve(repositoryRoot, "test/printCalibrationPdf.integration.test.ts"),
  resolve(repositoryRoot, "vscode-extension/src/printCalibrationPicker.test.ts"),
  resolve(repositoryRoot, "test/relativePathStationNative.integration.test.ts"),
  resolve(repositoryRoot, "test/nativeScheduleReceipt.integration.test.ts"),
  resolve(repositoryRoot, "src/vscode/VSCodeDrawingCanvas.test.tsx"),
  resolve(repositoryRoot, "src/vscode/canvasMixedPolarDrag.test.ts"),
  resolve(repositoryRoot, "src/vscode/referencePickMeasurementReceipt.test.ts"),
  resolve(repositoryRoot, "src/dsl/dslAuthoredRuntimeOwnership.test.ts"),
  resolve(repositoryRoot, "src/dsl/revealCopyRoleLedger.test.ts"),
  resolve(repositoryRoot, "test/sourcePositionReferences.integration.test.ts"),
  resolve(repositoryRoot, "test/tangentAngleGroupedRust.integration.test.ts"),
  resolve(repositoryRoot, "src/dsl/bezierNamedKnots.integration.test.ts"),
  resolve(repositoryRoot, "test/geometryConstConversionRust.integration.test.ts"),
  resolve(repositoryRoot, "test/immutableGeometryRevealRust.integration.test.ts"),
  resolve(repositoryRoot, "test/valueOperationDragRust.integration.test.ts"),
  resolve(repositoryRoot, "test/constReaderRust.integration.test.ts"),
  resolve(repositoryRoot, "test/publicGeneratedGeometryValueRust.integration.test.ts"),
  resolve(repositoryRoot, "test/moduleDemandRust.integration.test.ts"),
  resolve(repositoryRoot, "test/moduleDemandQueryRust.integration.test.ts"),
  resolve(repositoryRoot, "test/coordinateOffsetConversionRust.integration.test.ts"),
  resolve(repositoryRoot, "test/issue2943GeneratedPartRenameRust.integration.test.ts"),
  resolve(repositoryRoot, "test/runtimeScalarDiagnosticDuplicateRust.integration.test.ts"),
  resolve(repositoryRoot, "test/rootConstPointRust.integration.test.ts"),
  resolve(repositoryRoot, "test/geometryValueScalarSelectorRust.integration.test.ts"),
  resolve(repositoryRoot, "test/scalarInspectionRust.integration.test.ts"),
  resolve(repositoryRoot, "test/issue1947SingleCarryPhaseInspection.integration.test.ts"),
  resolve(repositoryRoot, "test/drawablePropertyInspectionRust.integration.test.ts"),
  resolve(repositoryRoot, "test/issue2151RawTextOperatorInspection.integration.test.ts"),
  resolve(repositoryRoot, "test/issue1948OutputNumericInspection.integration.test.ts"),
  resolve(repositoryRoot, "src/dsl/issue3035CarryIdentity.test.ts"),
  resolve(repositoryRoot, "src/dsl/issue2983OptionalBinder.test.ts"),
  resolve(repositoryRoot, "src/dsl/geometryArrayCoordinateExpressions.integration.test.ts"),
  resolve(repositoryRoot, "test/issue2094DynamicVisibleRust.integration.test.ts"),
  resolve(repositoryRoot, "test/issue2310LayerVisibilityRust.integration.test.ts"),
  resolve(repositoryRoot, "test/issue2432IterationScopeRust.integration.test.ts"),
  resolve(repositoryRoot, "test/issue2556NestedOrderedCarryRust.integration.test.ts"),
  resolve(repositoryRoot, "test/issue2557NestedOrdinaryForRust.integration.test.ts"),
  resolve(repositoryRoot, "test/issue2551NumberArrayTextRust.integration.test.ts"),
  resolve(repositoryRoot, "test/issue2550NegativeNumberArrayRust.integration.test.ts"),
  resolve(repositoryRoot, "test/issue2533RecordArrayAliasRust.integration.test.ts"),
  resolve(repositoryRoot, "test/issue2441BooleanIterationNumericIfRust.integration.test.ts"),
  resolve(repositoryRoot, "test/issue2442OrderedStringIterationRust.integration.test.ts"),
  resolve(repositoryRoot, "test/moduleOptionalPointIterationRust.integration.test.ts"),
  resolve(repositoryRoot, "test/numericConstructionInput.integration.test.ts"),
  resolve(repositoryRoot, "test/transformCopyModulePointParameter.integration.test.ts"),
  resolve(repositoryRoot, "test/moduleBodyPointRootRust.integration.test.ts"),
  resolve(repositoryRoot, "test/geometrySetSelectionRust.integration.test.ts"),
  resolve(repositoryRoot, "test/geometrySetApplyRust.integration.test.ts"),
  resolve(repositoryRoot, "test/geometrySetPlacementRust.integration.test.ts"),
  resolve(repositoryRoot, "test/moduleBodyGeometryRootRust.integration.test.ts"),
  resolve(repositoryRoot, "test/vscodeGraphForwarding.integration.test.tsx"),
  resolve(repositoryRoot, "vscode-extension/src/extension.test.ts"),
  resolve(repositoryRoot, "vscode-extension/src/extensionSourceCommands.test.ts"),
  resolve(repositoryRoot, "vscode-extension/src/extensionExampleCopyScope.test.ts"),
  resolve(repositoryRoot, "vscode-extension/src/extensionEdgeContact.test.ts"),
  resolve(repositoryRoot, "test/issue2923EdgeContactRust.integration.test.ts"),
  resolve(repositoryRoot, "test/issue2555ForwardedExportOccurrence.integration.test.ts"),
  resolve(repositoryRoot, "vscode-extension/src/extensionReferencePick.test.ts"),
  resolve(repositoryRoot, "vscode-extension/src/extensionReferencePickConstruction.test.ts"),
  resolve(repositoryRoot, "vscode-extension/src/extensionReferencePickOrdinaryConstruction.test.ts"),
  resolve(repositoryRoot, "vscode-extension/src/extensionReferencePickMeasurementConstruction.test.ts"),
  resolve(repositoryRoot, "vscode-extension/src/extensionReferencePickModuleConstruction.test.ts"),
  resolve(repositoryRoot, "vscode-extension/src/extensionReferencePickAuthoringConstruction.test.ts"),
  resolve(repositoryRoot, "vscode-extension/src/extensionReferencePickSewing.test.ts"),
  resolve(repositoryRoot, "vscode-extension/src/extensionReferencePickUnassignedSnippet.test.ts"),
  resolve(repositoryRoot, "vscode-extension/src/groupResponsibilityBaseline.test.ts"),
  resolve(repositoryRoot, "vscode-extension/src/sparseConversionHost.test.ts"),
  resolve(repositoryRoot, "vscode-extension/src/issue3337MappedCarryEditHost.test.ts"),
  resolve(repositoryRoot, "vscode-extension/src/activityGateTransitionHost.test.ts"),
  resolve(repositoryRoot, "vscode-extension/src/namespaceCanvasHost.test.ts"),
  resolve(repositoryRoot, "vscode-extension/src/extensionMutation.test.ts"),
  resolve(repositoryRoot, "vscode-extension/src/issue3306NestedPublicMember.test.ts"),
  resolve(repositoryRoot, "vscode-extension/src/extensionReadonlyOverlap.test.ts"),
  resolve(repositoryRoot, "vscode-extension/src/referencePickCommandFeature.test.ts"),
  resolve(repositoryRoot, "vscode-extension/src/showEvaluationResultCommandFeature.test.ts"),
  resolve(repositoryRoot, "vscode-extension/src/geometryReferenceRetargetCommandFeature.test.ts"),
  resolve(repositoryRoot, "vscode-extension/src/multiDocumentHost.test.ts"),
  resolve(repositoryRoot, "src/vscode/OutputPreviewApp.test.tsx"),
  resolve(repositoryRoot, "src/vscode/VSCodeApp.test.tsx"),
  resolve(repositoryRoot, "test/moduleQualifiedGeometryPropertyRust.integration.test.ts"),
  resolve(repositoryRoot, "test/rootTransformationMeasurementRust.integration.test.ts"),
  resolve(repositoryRoot, "test/movePivotRust.integration.test.ts"),
  resolve(repositoryRoot, "test/moduleConditionalTransformationRust.integration.test.ts"),
  resolve(repositoryRoot, "test/issue1649ConstExtend.integration.test.ts"),
  resolve(repositoryRoot, "test/issue1410HighOrderLineAngleRust.integration.test.ts"),
  resolve(repositoryRoot, "test/issue1442GeometryCarryReference.integration.test.ts"),
  resolve(repositoryRoot, "test/issue1446PointIndexedMaterialization.integration.test.ts"),
  resolve(repositoryRoot, "test/moduleCollectionCarryRust.integration.test.ts"),
  resolve(repositoryRoot, "test/issue3143NestedGeneratedConstructionInput.integration.test.ts"),
  resolve(repositoryRoot, "test/issue3145GeometryBuiltinOrdinal.integration.test.ts"),
  resolve(repositoryRoot, "test/issue3117GeometryCarryFinalProperty.integration.test.ts"),
  resolve(repositoryRoot, "test/issue3125OwnInputGeneratedIndex.integration.test.ts"),
  resolve(repositoryRoot, "test/issue3120RecordFieldArrayIndex.integration.test.ts"),
  resolve(repositoryRoot, "test/issue3109ConditionalGeometryMap.integration.test.ts"),
  resolve(repositoryRoot, "test/issue3160GeometryCollectionMatchFrame.integration.test.ts"),
  resolve(repositoryRoot, "test/issue3110GeometryCarryLength.integration.test.ts"),
  resolve(repositoryRoot, "test/issue3166RecordIterationScope.integration.test.ts"),
  resolve(repositoryRoot, "test/issue3157WholeRecordFrame.integration.test.ts"),
  resolve(repositoryRoot, "test/issue3300ConditionalRecordIteration.integration.test.ts"),
  resolve(repositoryRoot, "test/issue3200CarryGeometryDemand.integration.test.ts"),
  resolve(repositoryRoot, "test/issue3202ConditionalGeometryCarry.integration.test.ts"),
  resolve(repositoryRoot, "test/issue3206ConditionalFramePreparation.integration.test.ts"),
  resolve(repositoryRoot, "test/issue3196FixedDrawableSelection.integration.test.ts"),
  resolve(repositoryRoot, "test/issue3201GeometryCollectionForward.integration.test.ts"),
  resolve(repositoryRoot, "test/issue3309ConditionalConsumerReadiness.integration.test.ts"),
  resolve(repositoryRoot, "test/issue3178OptionalRecordExample.integration.test.ts"),
  resolve(repositoryRoot, "test/issue3174RootCarryNextRecordField.integration.test.ts"),
  resolve(repositoryRoot, "test/issue3155RecordMatchConstructor.integration.test.ts"),
  resolve(repositoryRoot, "test/issue3179SelectedRecordFieldContents.integration.test.ts"),
  resolve(repositoryRoot, "test/issue3187RecordGeometryOperand.integration.test.ts"),
  resolve(repositoryRoot, "test/issue3186OptionalRecordFieldProjection.integration.test.ts"),
  resolve(repositoryRoot, "test/issue3193CarryCollectionRead.integration.test.ts"),
  resolve(repositoryRoot, "test/issue3186LazyGuard.integration.test.ts"),
  resolve(repositoryRoot, "test/issue3181NestedRecordScalarBindings.integration.test.ts"),
  resolve(repositoryRoot, "test/issue3210ComputedRecordOwner.integration.test.ts"),
  resolve(repositoryRoot, "test/issue3212ComputedRecordSelection.integration.test.ts"),
  resolve(repositoryRoot, "test/issue3215ComputedRecordMatchBinder.integration.test.ts"),
  resolve(repositoryRoot, "test/issue3218RecordMapOptionalLift.integration.test.ts"),
  resolve(repositoryRoot, "test/issue3191SelectedRecordConstructor.integration.test.ts"),
  resolve(repositoryRoot, "test/issue3217NestedRecordControlProjection.integration.test.ts"),
  resolve(repositoryRoot, "test/issue3190SavedRecordGeometryField.integration.test.ts"),
  resolve(repositoryRoot, "test/issue3209RecordCoalesceGeometry.integration.test.ts"),
  resolve(repositoryRoot, "test/issue3392RecordGeometryMatch.integration.test.ts"),
  resolve(repositoryRoot, "test/issue3401RequiredRecordNone.integration.test.ts"),
  resolve(repositoryRoot, "test/issue3401OptionalRecordReference.integration.test.ts"),
  resolve(repositoryRoot, "test/issue3213RecordAliasCycle.integration.test.ts"),
  resolve(repositoryRoot, "test/issue3216ModuleRecordAliasCycle.integration.test.ts"),
  resolve(repositoryRoot, "test/issue3216NestedModuleRecordAliasCycle.integration.test.ts"),
  resolve(repositoryRoot, "test/issue3386RecordScalarOwner.integration.test.ts"),
  resolve(repositoryRoot, "test/issue3156RecordCoalesceMap.integration.test.ts"),
  resolve(repositoryRoot, "test/issue3162OptionalRecordMapSource.integration.test.ts"),
  resolve(repositoryRoot, "test/issue3164NestedRecordMapBinder.integration.test.ts"),
  resolve(repositoryRoot, "test/issue3163ExternalOptionalRecordCollection.integration.test.ts"),
  resolve(repositoryRoot, "test/issue3149ConditionalRecordFieldContents.integration.test.ts"),
  resolve(repositoryRoot, "test/issue3154PublicRecordTwoIndex.integration.test.ts"),
  resolve(repositoryRoot, "test/issue3195PublicSingletonRecordFieldIndex.integration.test.ts"),
  resolve(repositoryRoot, "test/issue3205OptionalRecordText.integration.test.ts"),
  resolve(repositoryRoot, "test/issue3344OptionalRecordOrdinaryAccess.integration.test.ts"),
  resolve(repositoryRoot, "test/issue3123GeometryMatch.integration.test.ts"),
  resolve(repositoryRoot, "test/issue3126MeasurementMatchIndex.integration.test.ts"),
  resolve(repositoryRoot, "test/issue3131ModuleCarryCollectionIteration.integration.test.ts"),
  resolve(repositoryRoot, "test/issue3310GeometryCarrySourceAuthority.integration.test.ts"),
  resolve(repositoryRoot, "test/issue3314ModuleCarryGeometryInput.integration.test.ts"),
  resolve(repositoryRoot, "test/issue3316BelongingRange.integration.test.ts"),
  resolve(repositoryRoot, "test/issue2585ModuleLocalOptionalRecordRust.integration.test.ts"),
  resolve(repositoryRoot, "test/issue2518RootOptionalRecordRust.integration.test.ts"),
  resolve(repositoryRoot, "test/issue1412LineAngleInteractionRust.integration.test.ts"),
  resolve(repositoryRoot, "test/issue1415ScalarMetamorphicRust.integration.test.ts"),
  resolve(repositoryRoot, "test/issue1417ControlFlowMetamorphicRust.integration.test.ts"),
  resolve(repositoryRoot, "test/issue1419EvaluatorBoundaryCalibrationRust.integration.test.ts"),
  resolve(repositoryRoot, "test/issue1421EvaluatorStrategyRust.integration.test.ts"),
  resolve(repositoryRoot, "test/issue1421SensitivityRust.integration.test.ts"),
  resolve(repositoryRoot, "test/issue1423EvaluatorStrategyRust.integration.test.ts"),
  resolve(repositoryRoot, "test/issue1426MutationSensitiveRust.integration.test.ts"),
  resolve(repositoryRoot, "test/issue1428TargetedStage7Rust.integration.test.ts"),
  resolve(repositoryRoot, "test/issue1515PatternEvaluation.integration.test.ts"),
  resolve(repositoryRoot, "src/dsl/moduleMultiDocumentRuntime.integration.test.ts"),
  resolve(repositoryRoot, "src/dsl/moduleInstanceView.integration.test.ts"),
  resolve(repositoryRoot, "src/dsl/moduleExportShorthand.test.ts"),
  resolve(repositoryRoot, "src/output/outputCore.issue1458.test.ts"),
  resolve(repositoryRoot, "src/output/outputCore.issue1748.integration.test.ts"),
  resolve(repositoryRoot, "src/output/outputCore.issue1780.integration.test.ts"),
  resolve(repositoryRoot, "src/output/outputCore.issue1795.integration.test.ts"),
  resolve(repositoryRoot, "src/output/outputCore.issue2405.integration.test.ts"),
  resolve(repositoryRoot, "src/output/outputCore.issue2416.integration.test.ts"),
  resolve(repositoryRoot, "src/output/sewingJson.integration.test.ts"),
  resolve(repositoryRoot, "vscode-extension/src/sewingExport.test.ts"),
  resolve(repositoryRoot, "test/issue1493ModuleEvaluation.integration.test.ts"),
  resolve(repositoryRoot, "src/model/referencePickCandidateScopes.test.ts"),
  resolve(repositoryRoot, "src/vscode/referencePickUnassignedDraft.test.ts"),
  resolve(repositoryRoot, "mcp-server/test/documentEvaluation.test.ts")
]);
const fixtureTargetTestFiles = new Set([
  resolve(repositoryRoot, "test/arithmeticOperatorNumericRuntimeRust.integration.test.ts"),
  resolve(repositoryRoot, "test/recordScalarNumericFallbackRust.integration.test.ts"),
  resolve(repositoryRoot, "test/geometryValueForRust.integration.test.ts"),
  resolve(repositoryRoot, "src/dsl/bezierNamedKnots.integration.test.ts"),
  resolve(repositoryRoot, "src/geometry/authoredGeometryReferenceResolution.test.ts"),
  resolve(repositoryRoot, "src/dsl/moduleScalarRuntime.integration.test.ts"),
  resolve(repositoryRoot, "src/dsl/moduleMaterialization.test.ts"),
  resolve(repositoryRoot, "src/geometry/geometryValueConstruction.integration.test.ts"),
  resolve(repositoryRoot, "src/geometry/textTemplateEvaluationIntegration.test.ts"),
  resolve(repositoryRoot, "src/document/inlineModulePlanner.test.ts")
]);

type VitestSelectionContext = TestProject["vitest"] & { filenamePattern?: string[] };
type CargoBuildError = Error & {
  code?: number | string | null;
  killed?: boolean;
  signal?: NodeJS.Signals | null;
  stdout?: string;
  stderr?: string;
};

const conditionalStdioTargetTestFiles = new Set([
  resolve(repositoryRoot, "test/evaluationParity.test.ts"),
  resolve(repositoryRoot, "test/issue1701ExtractMoveConst.test.ts")
]);
const isStdioTargetSpecification = (specification: TestSpecification) => {
  const file = resolve(specification.moduleId);
  return stdioTargetTestFiles.has(file) ||
    (file === resolve(repositoryRoot, "src/output/outputCore.issue1509.integration.test.ts") &&
      process.env.ISSUE1509_VALIDATE_ONLY !== "1") ||
    (conditionalStdioTargetTestFiles.has(file) && process.env.VITE_RUN_RUST_PARITY === "1");
};

const conditionalFixtureTargetTestFiles = new Set([
  resolve(repositoryRoot, "test/evaluationParity.test.ts"),
  resolve(repositoryRoot, "test/pathDistanceRuntime.test.ts"),
  resolve(repositoryRoot, "test/extractDeclarationRuntime.test.ts"),
  resolve(repositoryRoot, "test/extractIntervalRuntime.test.ts"),
  resolve(repositoryRoot, "test/transformCopyDeclarationRuntime.test.ts"),
  resolve(repositoryRoot, "test/tangentAngleRuntime.test.ts")
]);
const isFixtureTargetSpecification = (specification: TestSpecification) => {
  const file = resolve(specification.moduleId);
  // Keep conditional suites aligned with their workers' explicit parity flag.
  return fixtureTargetTestFiles.has(file) ||
    (conditionalFixtureTargetTestFiles.has(file) && process.env.VITE_RUN_RUST_PARITY === "1");
};

const isWithinDirectory = (directory: string, candidate: string) => {
  const pathFromDirectory = relative(directory, candidate);
  return pathFromDirectory === "" || (
    pathFromDirectory !== ".." &&
    !pathFromDirectory.startsWith(`..${process.platform === "win32" ? "\\" : "/"}`) &&
    !isAbsolute(pathFromDirectory)
  );
};

const writeCargoDiagnostics = (stdout: string, stderr: string) => {
  if (stdout) process.stdout.write(stdout.endsWith("\n") ? stdout : `${stdout}\n`);
  if (stderr) process.stderr.write(stderr.endsWith("\n") ? stderr : `${stderr}\n`);
};

const buildArguments = (artifact: RustArtifact) => artifact === "stdio"
  ? ["build", "--quiet", "--manifest-path", cargoManifest, "--bin", "evaluation_stdio"]
  : ["build", "--quiet", "--manifest-path", cargoManifest, "--example", "evaluate_fixture"];

const artifactBinaryPath = (artifact: RustArtifact) => artifact === "stdio" ? stdioBinaryPath : fixtureBinaryPath;
const artifactBinaryName = (artifact: RustArtifact) => artifact === "stdio" ? stdioBinaryName : fixtureBinaryName;
const artifactLabel = (artifact: RustArtifact) => artifact === "stdio" ? "evaluation_stdio" : "evaluate_fixture";
const artifactProvidedKey = (artifact: RustArtifact) => artifact === "stdio" ? providedBinaryKey : providedFixtureBinaryKey;

const runCargoBuild = (artifact: RustArtifact = "stdio") => new Promise<{ stdout: string; stderr: string }>((resolveBuild, rejectBuild) => {
  execFile(
    "cargo",
    buildArguments(artifact),
    {
      cwd: repositoryRoot,
      env: { ...process.env, CARGO_TARGET_DIR: cargoTargetDirectory },
      encoding: "utf8",
      timeout: buildTimeoutMs,
      killSignal: "SIGKILL",
      maxBuffer: 32 * 1024 * 1024
    },
    (error, stdout, stderr) => {
      if (error) {
        const buildError = error as CargoBuildError;
        buildError.stdout = stdout;
        buildError.stderr = stderr;
        rejectBuild(buildError);
        return;
      }
      resolveBuild({ stdout, stderr });
    }
  );
});

const createSnapshot = (artifact: RustArtifact = "stdio") => {
  const binaryPath = artifactBinaryPath(artifact);
  const binaryName = artifactBinaryName(artifact);
  const builtBinaryStats = statSync(binaryPath);
  if (!builtBinaryStats.isFile() || (builtBinaryStats.mode & 0o111) === 0) {
    throw new Error(`Cargo output is missing or not executable: ${binaryPath}`);
  }

  const snapshotPrefix = artifact === "stdio" ? "nuinuicad-issue-1656-rust-" : "nuinuicad-issue-1855-rust-";
  const snapshotDirectory = mkdtempSync(join(tmpdir(), snapshotPrefix));
  try {
    const realRepositoryRoot = realpathSync(repositoryRoot);
    const realSnapshotDirectory = realpathSync(snapshotDirectory);
    if (isWithinDirectory(realRepositoryRoot, realSnapshotDirectory)) {
      throw new Error(`Rust binary snapshot must be outside the checkout: ${realSnapshotDirectory}`);
    }

    const snapshotBinaryPath = join(snapshotDirectory, binaryName);
    copyFileSync(binaryPath, snapshotBinaryPath);
    chmodSync(snapshotBinaryPath, 0o555);
    const snapshotStats = statSync(snapshotBinaryPath);
    if (!snapshotStats.isFile() || (snapshotStats.mode & 0o111) === 0 || (snapshotStats.mode & 0o222) !== 0) {
      throw new Error(`Rust binary snapshot is missing, non-executable, or writable: ${snapshotBinaryPath}`);
    }
    return { directory: snapshotDirectory, binary: snapshotBinaryPath };
  } catch (error) {
    rmSync(snapshotDirectory, { recursive: true, force: true });
    throw error;
  }
};

const installRustSourceWatchTriggers = (
  project: TestProject,
  selectedStdioFiles: string[],
  selectedFixtureFiles: string[]
) => {
  if (!project.vitest.config.watch) return;

  const root = resolve(project.vitest.config.root).replace(/\\/g, "/");
  const escapedRoot = root.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const rustInputsTrigger: WatcherTriggerPattern = {
    pattern: new RegExp(`^${escapedRoot}/rust-evaluator/(?:Cargo\\.(?:toml|lock)|build\\.rs|src/.+\\.rs)$`),
    testsToRun: () => [...selectedStdioFiles, ...selectedFixtureFiles]
      .map((file) => relative(project.vitest.config.root, file).replace(/\\/g, "/"))
  };
  const triggers: WatcherTriggerPattern[] = [];
  if (selectedStdioFiles.length > 0 || selectedFixtureFiles.length > 0) triggers.push(rustInputsTrigger);
  if (selectedFixtureFiles.length > 0) {
    triggers.push({
      pattern: new RegExp(`^${escapedRoot}/rust-evaluator/examples/evaluate_fixture\\.rs$`),
      testsToRun: () => selectedFixtureFiles
        .map((file) => relative(project.vitest.config.root, file).replace(/\\/g, "/"))
    });
  }
  project.vitest.config.watchTriggerPatterns = [...(project.vitest.config.watchTriggerPatterns ?? []), ...triggers];
};

type RustStdioSetupDependencies = {
  runCargoBuild: (artifact?: RustArtifact) => ReturnType<typeof runCargoBuild>;
  createSnapshot: (artifact?: RustArtifact) => ReturnType<typeof createSnapshot>;
  removeSnapshot: (directory: string, options: { recursive: true; force: true }) => void;
};

const productionDependencies: RustStdioSetupDependencies = {
  runCargoBuild,
  createSnapshot,
  removeSnapshot: rmSync
};

export const createRustStdioGlobalSetup = (
  dependencies: RustStdioSetupDependencies = productionDependencies
) => async (project: TestProject): Promise<(() => void) | void> => {
  const vitest = project.vitest as VitestSelectionContext;
  const selectedSpecifications = await project.vitest.getRelevantTestSpecifications(vitest.filenamePattern);
  const selectedStdioTargets = selectedSpecifications.filter(isStdioTargetSpecification);
  const selectedFixtureTargets = selectedSpecifications.filter(isFixtureTargetSpecification);
  if (selectedStdioTargets.length === 0 && selectedFixtureTargets.length === 0) return;

  const selectedStdioFiles = [...new Set(selectedStdioTargets.map((specification) => resolve(specification.moduleId)))];
  const selectedFixtureFiles = [...new Set(selectedFixtureTargets.map((specification) => resolve(specification.moduleId)))];
  const selectedArtifacts: RustArtifact[] = [
    ...(selectedStdioFiles.length > 0 ? ["stdio" as const] : []),
    ...(selectedFixtureFiles.length > 0 ? ["fixture" as const] : [])
  ];
  const snapshots = new Set<string>();
  installRustSourceWatchTriggers(project, selectedStdioFiles, selectedFixtureFiles);

  const buildQueue = { current: Promise.resolve() as Promise<void> };
  const prepareForRun = (artifacts: RustArtifact[]) => {
    const buildSelectedArtifacts = async () => {
      const providedKeys = artifacts.map(artifactProvidedKey);
      for (const providedKey of providedKeys) project.provide(providedKey as never, "" as never);

      const stagedSnapshots: Array<{
        artifact: RustArtifact;
        snapshot: ReturnType<typeof createSnapshot>;
        startedAt: number;
      }> = [];
      try {
        for (const artifact of artifacts) stagedSnapshots.push(await buildAndSnapshot(artifact));

        for (const { artifact, snapshot } of stagedSnapshots) {
          project.provide(artifactProvidedKey(artifact) as never, snapshot.binary as never);
        }
        for (const { artifact, snapshot, startedAt } of stagedSnapshots) {
          snapshots.add(snapshot.directory);
          console.info(
            `[nuinuicad] Rust ${artifactLabel(artifact)} build completed in ${(performance.now() - startedAt).toFixed(1)} ms; snapshot ${snapshot.binary}`
          );
        }
      } catch (error) {
        for (const providedKey of providedKeys) project.provide(providedKey as never, "" as never);
        for (const { snapshot } of stagedSnapshots) {
          try {
            dependencies.removeSnapshot(snapshot.directory, { recursive: true, force: true });
          } catch (cleanupError) {
            console.error(`[nuinuiCAD] Failed to remove staged Rust snapshot ${snapshot.directory}: ${String(cleanupError)}`);
          }
        }
        throw error;
      }
    };
    const nextBuild = buildQueue.current.then(buildSelectedArtifacts, buildSelectedArtifacts);
    buildQueue.current = nextBuild;
    return nextBuild;
  };

  const buildAndSnapshot = async (artifact: RustArtifact) => {
    const label = artifactLabel(artifact);
    const startedAt = performance.now();
    let stdout = "";
    let stderr = "";
    try {
      ({ stdout, stderr } = await dependencies.runCargoBuild(artifact));
    } catch (error) {
      const buildError = error as CargoBuildError;
      writeCargoDiagnostics(buildError.stdout ?? stdout, buildError.stderr ?? stderr);
      const elapsedMs = performance.now() - startedAt;
      const failureReason = buildError.killed
        ? `timed out or was killed after the ${buildTimeoutMs} ms limit`
        : `exit code ${String(buildError.code ?? "unknown")}${buildError.signal ? `, signal ${buildError.signal}` : ""}`;
      const message = `[nuinuicad] Rust ${label} Cargo build failed after ${elapsedMs.toFixed(1)} ms (${failureReason})`;
      console.error(message);
      throw new Error(message, { cause: error });
    }

    writeCargoDiagnostics(stdout, stderr);
    try {
      const snapshot = dependencies.createSnapshot(artifact);
      return { artifact, snapshot, startedAt };
    } catch (error) {
      const message = `[nuinuicad] Rust ${label} build succeeded, but its executable snapshot could not be published: ${String(error)}`;
      console.error(message);
      throw new Error(message, { cause: error });
    }
  };

  project.onTestsRerun(async (specifications) => {
    const artifacts: RustArtifact[] = [];
    if (specifications.some(isStdioTargetSpecification)) artifacts.push("stdio");
    if (specifications.some(isFixtureTargetSpecification)) artifacts.push("fixture");
    if (artifacts.length > 0) await prepareForRun(artifacts);
  });

  await prepareForRun(selectedArtifacts);
  return () => {
    for (const snapshotDirectory of snapshots) {
      dependencies.removeSnapshot(snapshotDirectory, { recursive: true, force: true });
    }
  };
};

export default createRustStdioGlobalSetup();
