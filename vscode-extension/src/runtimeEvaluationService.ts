import { prepareLocalRangeGeneratedInputInspection, admitsLocalRangeGeneratedInputResult } from "../../src/geometry/generatedOccurrenceInputInspection";
import type { DslLocalRangeInspectionSite } from "@nuinuicad/nui-language";
import { RustEvaluationProcess } from "../../src/node/rustEvaluationProcess";
import { equalFinite, isRuntimePublicationData } from "../../src/geometry/runtimePublicationEquality";
import {calculationOnlyInspectionEndpoint,calculationOnlyLoopEndpoints} from "../../src/geometry/calculationOnlyQuery";
import { queryDslGeneratedLegacyRangeTarget } from "@nuinuicad/nui-language";
import { generatedLegacyRangeSelectorFor, parseGeneratedLegacyRangeSelector, sameGeneratedLegacyRangeSelector, type GeneratedLegacyRangeSelector } from "../../src/geometry/generatedLegacyRangeInspection";
import { forGroupGeneratedElementId } from "../../src/geometry/forGroupExpansion";
import type { MultiDocumentSourceArtifact } from "@nuinuicad/nui-language/workspace";
import { queryDslEvaluationResult, queryDslLocalModuleRangeConstInstances, queryDslSavedModuleRangeConstInstances,
  type DslEvaluationResultTarget } from "@nuinuicad/nui-language";
import { localLoopInspectionSelectorFor, type LocalLoopInspectionSelector } from "../../src/scalars/localLoopInspectionCapture";
import { parseLocalLoopInspectionSelector, sameLocalLoopInspectionSelector, parseModuleLoopInspectionBatchSelector, sameModuleLoopInspectionBatchSelector, type ModuleLoopInspectionBatchSelector } from "../../src/scalars/localLoopInspectionPayload";
import { isCurrentTextRawNumericInspectionSelector, isCurrentDrawableNumericInspectionSelector, isCurrentDrawableNumericLiteralInspectionSelector, isCurrentDrawablePropertyInspectionSelector, isCurrentSelectedLegacyNumericInspectionSelector, isCurrentTransformationNumericInspectionSelector, materializedRuntimeElementId, queryDslLocalRangeInspectionSite, type ScalarInspectionSelector } from "@nuinuicad/nui-language";
import { isScalarInspectionSelector, sameScalarInspectionSelector } from "../../src/scalars/scalarInspection";
import type { LastGoodDslDocument } from "@nuinuicad/nui-language/document";
import {
  evaluateElementsReference
} from "../../src/geometry/evaluationEngine";
import {
  ScalarOutputDecodeError,
  type EvaluationPayload
} from "../../src/geometry/evaluationPayload";
import { buildEvaluationOptions } from "../../src/geometry/productionEvaluationContext";
import {
  evaluatePreparedRust,
  prepareRustEvaluation,
  type RustEvaluationTransport
} from "../../src/geometry/rustEvaluationRunner";
import type { SourceSnapshot } from "@nuinuicad/nui-language";
import type { EvaluationResult } from "../../src/types/geometry";
import type { NuiLanguageSession } from "@nuinuicad/nui-language";
import type { RustEvaluationProcessOwner } from "./rustEvaluationProcessOwner";
import type { VscodeGraphScalarEvaluationAuthority } from "./multiDocumentHost";

export type NuiRuntimeEvaluationSource = "reference" | "rust" | "fallback";

export type NuiRuntimeEvaluationProof = {
  documentKey: string;
  documentVersion: number;
  sourceRevision: number;
  normalizedSource: string;
} & (
  | { graph?: never; documentRevision: number; compiledDocumentRevision: number }
  | { graph: VscodeGraphScalarEvaluationAuthority["snapshot"]; documentRevision?: never; compiledDocumentRevision?: never }
);

export type NuiRuntimeEvaluationSnapshot = {
  proof: NuiRuntimeEvaluationProof;
  compiled: LastGoodDslDocument;
  evaluation: EvaluationResult;
  source: NuiRuntimeEvaluationSource;
  rustEligible: boolean;
};

export type NuiRuntimeEvaluationRequest = {
  documentKey: string;
  documentVersion: number;
  source: SourceSnapshot;
  session: NuiLanguageSession;
  graphAuthority?: VscodeGraphScalarEvaluationAuthority;
  inspectionSelector?: ScalarInspectionSelector;
  calculationOnlyQueryEndpointId?: string;
  graphSelectedCaret?: { line: number; character: number };
  generatedLegacyRange?: { caret: { line: number; character: number }; selector: GeneratedLegacyRangeSelector };
  localLoopInspection?: { caret: { line: number; character: number }; selector: LocalLoopInspectionSelector };
  moduleLoopInspection?: {caret: {line: number; character: number}; selector: ModuleLoopInspectionBatchSelector;
    external?: {artifact: MultiDocumentSourceArtifact; isCurrent: () => boolean} };
  selectedModuleInstanceIds?: readonly string[];
  allowRustFallback?: boolean;
  /** Explicit graph publication reads require a fresh correlated native response. */
  requireNativeWireReceipt?: boolean;
  isCancelled?: () => boolean;
};

export type NuiRuntimeEvaluationServiceDependencies = {
  rustProcessOwner: Pick<RustEvaluationProcessOwner, "get">;
  isDocumentCurrent: (documentKey: string, documentVersion: number) => boolean;
};

type CapturedDocument = {
  proof: NuiRuntimeEvaluationProof;
  compiled: LastGoodDslDocument;
  session: NuiLanguageSession;
  inspectionSelector?: ScalarInspectionSelector;
  calculationOnlyQueryEndpointIds: readonly string[];
  graphLineInspection?: NonNullable<DslEvaluationResultTarget["graphLineRead"]>;
  graphIndexedInspection?: true;
  localLoopInspectionSelector?: LocalLoopInspectionSelector;
  localRangeGeneratedInput?: NonNullable<DslLocalRangeInspectionSite["generatedInput"]>;
  generatedLegacyRangeSelector?: GeneratedLegacyRangeSelector;
  moduleLoopInspectionBatchSelector?: ModuleLoopInspectionBatchSelector;
  selectedModuleInstanceIds?: readonly string[];
  allowRustFallback: boolean;
  requireNativeWireReceipt: boolean;
};

type CachedDocument = {
  captured: CapturedDocument;
  snapshot: NuiRuntimeEvaluationSnapshot;
};

type InFlightDocument = {
  captured: CapturedDocument;
  promise: Promise<NuiRuntimeEvaluationSnapshot | undefined>;
};

type EvaluationAttempt = Pick<
  NuiRuntimeEvaluationSnapshot,
  "evaluation" | "source" | "rustEligible"
>;

/** One fresh native invocation with exact wire custody, shared by explicit
 * graph and selected generated-input reads. The caller owns current-source and operation-specific proof. */
export const requestCorrelatedNativeEvaluation = async (process: unknown,input: unknown):Promise<EvaluationPayload>=>{
  if (!(process instanceof RustEvaluationProcess)) throw new Error("Native graph publication unavailable");
  const invocation={};
  const wire=await process.requestWithWireReceipt(input,invocation);
  if(!isRuntimePublicationData(wire.payload,false)||
     RustEvaluationProcess.prototype.verifyWireReceipt.call(process,wire,input,invocation).status!=="correlated-native-response")
    throw new Error("Native graph publication changed");
  return structuredClone(wire.payload) as EvaluationPayload;
};

const sameProof = (left: NuiRuntimeEvaluationProof, right: NuiRuntimeEvaluationProof): boolean =>
  left.documentKey === right.documentKey &&
  left.documentVersion === right.documentVersion &&
  left.sourceRevision === right.sourceRevision &&
  left.normalizedSource === right.normalizedSource && left.graph === right.graph &&
  left.documentRevision === right.documentRevision &&
  left.compiledDocumentRevision === right.compiledDocumentRevision;

/** Request-local terminal identity is distinct from the unchanged Rust selector. */
export const sameSelectedModuleInstances = (left?: readonly string[], right?: readonly string[]): boolean =>
  left === right || !!left && !!right && left.length === right.length && left.every((id, index) => id === right[index]);

const sameCapturedDocument = (left: CapturedDocument, right: CapturedDocument): boolean =>
  left.session === right.session && left.compiled === right.compiled && sameProof(left.proof, right.proof) &&
  left.allowRustFallback === right.allowRustFallback && left.requireNativeWireReceipt === right.requireNativeWireReceipt &&
  left.graphIndexedInspection === right.graphIndexedInspection &&
  sameSelectedModuleInstances(left.calculationOnlyQueryEndpointIds, right.calculationOnlyQueryEndpointIds) &&
  sameSelectedModuleInstances(left.selectedModuleInstanceIds, right.selectedModuleInstanceIds) &&
  sameScalarInspectionSelector(left.inspectionSelector, right.inspectionSelector) &&
  sameLocalLoopInspectionSelector(left.localLoopInspectionSelector, right.localLoopInspectionSelector) &&
  (!left.localRangeGeneratedInput && !right.localRangeGeneratedInput ||
    equalFinite(left.localRangeGeneratedInput,right.localRangeGeneratedInput)) &&
  sameGeneratedLegacyRangeSelector(left.generatedLegacyRangeSelector, right.generatedLegacyRangeSelector) &&
  sameModuleLoopInspectionBatchSelector(left.moduleLoopInspectionBatchSelector, right.moduleLoopInspectionBatchSelector);

const mustFailClosedAfterRustError = (
  scalarProgram: ReturnType<typeof buildEvaluationOptions>["scalarProgram"],
  error: unknown
): boolean => scalarProgram !== undefined || error instanceof ScalarOutputDecodeError;

export class NuiRuntimeEvaluationService {
  private readonly cachedByDocument = new Map<string, CachedDocument>();
  private readonly inFlightByDocument = new Map<string, Set<InFlightDocument>>();
  private readonly epochByDocument = new Map<string, number>();
  private disposed = false;

  constructor(private readonly dependencies: NuiRuntimeEvaluationServiceDependencies) {}

  evaluateCurrent(
    request: NuiRuntimeEvaluationRequest
  ): Promise<NuiRuntimeEvaluationSnapshot | undefined> {
    if (this.disposed || request.isCancelled?.()) return Promise.resolve(undefined);

    const captured = this.captureCurrentDocument(request);
    if (!captured) return Promise.resolve(undefined);

    const cached = this.cachedByDocument.get(request.documentKey);
    if (cached && sameCapturedDocument(cached.captured, captured)) {
      return this.forCaller(request, Promise.resolve(cached.snapshot));
    }

    const flights = this.inFlightByDocument.get(request.documentKey) ?? new Set<InFlightDocument>();
    for (const inFlight of flights) {
      if (sameCapturedDocument(inFlight.captured, captured)) return this.forCaller(request, inFlight.promise);
    }

    const capturedEpoch = this.epochFor(request.documentKey);
    const guardedPromise = this.evaluateCaptured(captured)
      .then((attempt) => {
        if (!attempt || !this.acceptsCompletion(request, captured, capturedEpoch)) return undefined;

        const snapshot: NuiRuntimeEvaluationSnapshot = {
          proof: captured.proof,
          compiled: captured.compiled,
          evaluation: attempt.evaluation,
          source: attempt.source,
          rustEligible: attempt.rustEligible
        };
        this.cachedByDocument.set(request.documentKey, { captured, snapshot });
        return snapshot;
      })
      .finally(() => {
        flights.delete(flight);
        if (flights.size === 0 && this.inFlightByDocument.get(request.documentKey) === flights) {
          this.inFlightByDocument.delete(request.documentKey);
        }
      });

    const flight = { captured, promise: guardedPromise };
    flights.add(flight);
    this.inFlightByDocument.set(request.documentKey, flights);
    return this.forCaller(request, guardedPromise);
  }

  invalidateDocument(documentKey: string): void {
    this.epochByDocument.set(documentKey, this.epochFor(documentKey) + 1);
    this.cachedByDocument.delete(documentKey);
    this.inFlightByDocument.delete(documentKey);
  }

  closeDocument(documentKey: string): void {
    this.invalidateDocument(documentKey);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.cachedByDocument.clear();
    this.inFlightByDocument.clear();
    this.epochByDocument.clear();
  }

  private captureCurrentDocument(
    request: NuiRuntimeEvaluationRequest
  ): CapturedDocument | undefined {
    if (!this.dependencies.isDocumentCurrent(request.documentKey, request.documentVersion)) {
      return undefined;
    }

    if (request.inspectionSelector !== undefined && !isScalarInspectionSelector(request.inspectionSelector)) return undefined;
    const graph = request.graphAuthority;
    const local = graph ? null : request.session.runtimeEvaluationSnapshot();
    const compiled = graph?.compiled ?? local?.compiled;
    if (!compiled) return undefined;
    const loopRequest = request.localLoopInspection;
    let localLoopInspectionSelector: LocalLoopInspectionSelector | undefined;
    let localRangeGeneratedInput: CapturedDocument["localRangeGeneratedInput"];
    if (loopRequest) {
      if (graph || request.inspectionSelector || request.selectedModuleInstanceIds) return undefined;
      const selector = parseLocalLoopInspectionSelector(loopRequest.selector);
      const site = selector && queryDslLocalRangeInspectionSite(compiled, loopRequest.caret);
      if (!site || !sameLocalLoopInspectionSelector(selector, localLoopInspectionSelectorFor(site))) return undefined;
      localLoopInspectionSelector = selector;
      localRangeGeneratedInput = site.generatedInput;
    }
    const batchRequest = request.moduleLoopInspection;
    let moduleLoopInspectionBatchSelector: ModuleLoopInspectionBatchSelector | undefined;
    if (batchRequest) {
      const external = batchRequest.external;
      if (Boolean(graph) !== Boolean(external) || (external && !external.isCurrent()) ||
          loopRequest || request.inspectionSelector || request.selectedModuleInstanceIds) return undefined;
      const selector = parseModuleLoopInspectionBatchSelector(batchRequest.selector);
      const sites = selector && (external
        ? queryDslSavedModuleRangeConstInstances(compiled, external.artifact, batchRequest.caret)
        : queryDslLocalModuleRangeConstInstances(compiled, batchRequest.caret));
      const expected = sites && parseModuleLoopInspectionBatchSelector({
        kind:"module-instances", instances:sites.map(localLoopInspectionSelectorFor)
      });
      if (!selector || !expected || !sameModuleLoopInspectionBatchSelector(selector, expected)) return undefined;
      moduleLoopInspectionBatchSelector = selector;
    }
    const generatedRequest = request.generatedLegacyRange;
    let generatedLegacyRangeSelector: GeneratedLegacyRangeSelector | undefined;
    if (generatedRequest) {
      if (graph || request.inspectionSelector || loopRequest || batchRequest || request.selectedModuleInstanceIds) return undefined;
      const provided = parseGeneratedLegacyRangeSelector(generatedRequest.selector);
      const target = provided && queryDslGeneratedLegacyRangeTarget(compiled, generatedRequest.caret);
      generatedLegacyRangeSelector = target ? generatedLegacyRangeSelectorFor(compiled, target) : undefined;
      if (!generatedLegacyRangeSelector || !sameGeneratedLegacyRangeSelector(provided, generatedLegacyRangeSelector)) return undefined;
    }
    const selected = request.selectedModuleInstanceIds;
    if (selected !== undefined) {
      if (!request.inspectionSelector || request.inspectionSelector.ownerKind !== undefined ||
          selected.length === 0 || selected.length > 256) return undefined;
      const materialization = compiled.moduleMaterialization;
      const terminal = materialization?.runtimeIdentityByElementId.get(selected[selected.length - 1]!);
      // This host-local receipt set is one canonical runtime prefix, not a
      // selector for additional scalar observations or arbitrary instances.
      if (!materialization || terminal?.kind !== "moduleInstance" || terminal.path.length !== selected.length) return undefined;
      for (let index = 0; index < selected.length; index++) {
        const id = selected[index]!;
        const prefix = terminal.path.slice(0, index + 1);
        const origin = materialization.originByRuntimeElementId.get(id);
        const identity = materialization.runtimeIdentityByElementId.get(id);
        if (id !== materializedRuntimeElementId("moduleInstance", prefix) || origin?.kind !== "moduleInstance" ||
            identity?.kind !== "moduleInstance" || !sameSelectedModuleInstances(identity.path, prefix) ||
            !sameSelectedModuleInstances(origin.runtimeInstancePath ?? origin.instancePath, prefix)) return undefined;
      }
    }
    const graphSource = graph?.snapshot.graph.rootSource;
    const normalizedSource = graphSource?.normalizedSource ?? local?.sourceText;
    const sourceRevision = graphSource?.sourceRevision ?? local?.sourceRevision;
    if (normalizedSource === undefined || sourceRevision === undefined ||
        normalizedSource !== request.source.normalizedSource || sourceRevision !== request.source.sourceRevision ||
        graph && (graph.session !== request.session || !graph.isCurrent() ||
          graph.snapshot.documentVersion !== request.documentVersion || graph.snapshot.compiled !== compiled ||
          compiled.moduleRuntimeContext?.graph !== graph.snapshot.graph ||
          !compiled.moduleRuntimeContext.valid || !graph.snapshot.graph.valid ||
          compiled.spans.sourceMap.sourceRevision !== sourceRevision ||
          compiled.spans.sourceMap.source !== normalizedSource ||
          compiled.statementMap.sourceRevision !== sourceRevision ||
          request.inspectionSelector?.ownerKind !== undefined) ||
        request.inspectionSelector?.ownerKind === "drawableNumeric" &&
          !isCurrentDrawableNumericInspectionSelector(compiled, request.inspectionSelector) ||
        request.inspectionSelector?.ownerKind === "drawableNumericLiteral" &&
          !isCurrentDrawableNumericLiteralInspectionSelector(compiled, request.inspectionSelector) ||
        request.inspectionSelector?.ownerKind === "drawableProperty" &&
          !isCurrentDrawablePropertyInspectionSelector(compiled,request.inspectionSelector) ||
        request.inspectionSelector?.ownerKind === "textRawNumeric" &&
          !isCurrentTextRawNumericInspectionSelector(compiled,request.inspectionSelector) ||
        request.inspectionSelector?.ownerKind === "drawableLegacyNumeric" &&
          !isCurrentSelectedLegacyNumericInspectionSelector(compiled, request.inspectionSelector) ||
        request.inspectionSelector?.mode === "transformation" &&
          !isCurrentTransformationNumericInspectionSelector(compiled, request.inspectionSelector)
    ) return undefined;

    const requested = request.inspectionSelector;
    const graphLineCallerId = requested?.ownerKind === undefined ? requested?.graphLineCallerId : undefined;
    let graphLineInspection: CapturedDocument["graphLineInspection"];
    let graphIndexedInspection: true | undefined;
    if (request.graphSelectedCaret || graphLineCallerId) {
      if (!graph || !request.graphSelectedCaret) return undefined;
      // Re-select just this Source role from the captured compiler artifact.
      // Runtime input never accepts a caller-provided alias/backing receipt.
      const canonical = queryDslEvaluationResult(compiled, request.graphSelectedCaret);
      if (!canonical?.selector || !sameScalarInspectionSelector(requested, canonical.selector)) return undefined;
      if (canonical.graphLineRead) {
        if (!graphLineCallerId || !selected ||
            !sameSelectedModuleInstances(selected, canonical.graphLineRead.selectedModuleInstanceIds)) return undefined;
        graphLineInspection = canonical.graphLineRead;
      } else {
        if (!(canonical.graphMappedRead || canonical.graphGeneratedRead) || graphLineCallerId ||
            !sameSelectedModuleInstances(selected, canonical.graphMappedRead?.selectedModuleInstanceIds)) return undefined;
        graphIndexedInspection = true;
      }
    }

    const loops = moduleLoopInspectionBatchSelector?.instances ?? (localLoopInspectionSelector ? [localLoopInspectionSelector] : undefined);
    const explicit = request.calculationOnlyQueryEndpointId;
    if (loops && explicit !== undefined) return undefined;
    const inspection = calculationOnlyInspectionEndpoint(compiled, request.inspectionSelector);
    if (inspection && explicit !== undefined && explicit !== inspection) return undefined;
    const endpoint = explicit ?? inspection;
    const calculationOnlyQueryEndpointIds = loops ? calculationOnlyLoopEndpoints(compiled, loops)
      : endpoint !== undefined ? [endpoint] : [];
    if (!calculationOnlyQueryEndpointIds) return undefined;

    return {
      proof: {
        documentKey: request.documentKey,
        documentVersion: request.documentVersion,
        sourceRevision,
        normalizedSource,
        ...(graph ? { graph: graph.snapshot } : {
          documentRevision: local!.documentRevision,
          compiledDocumentRevision: local!.compiledDocumentRevision
        })
      },
      compiled,
      session: request.session,
      allowRustFallback: !graph && !localRangeGeneratedInput && !generatedLegacyRangeSelector && request.allowRustFallback !== false && !request.requireNativeWireReceipt,
      requireNativeWireReceipt: request.requireNativeWireReceipt === true || !!localRangeGeneratedInput,
      ...(localRangeGeneratedInput ? {localRangeGeneratedInput} : {}),
      ...(request.inspectionSelector ? { inspectionSelector: request.inspectionSelector } : {}),
      calculationOnlyQueryEndpointIds,
      ...(graphLineInspection ? { graphLineInspection } : {}),
      ...(graphIndexedInspection ? { graphIndexedInspection } : {}),
      ...(localLoopInspectionSelector ? { localLoopInspectionSelector } : {}),
      ...(generatedLegacyRangeSelector ? { generatedLegacyRangeSelector } : {}),
      ...(moduleLoopInspectionBatchSelector ? {moduleLoopInspectionBatchSelector} : {}),
      ...(selected ? { selectedModuleInstanceIds: [...selected] } : {})
    };
  }

  private acceptsCompletion(
    request: NuiRuntimeEvaluationRequest,
    captured: CapturedDocument,
    capturedEpoch: number
  ): boolean {
    if (
      this.disposed ||
      this.epochFor(request.documentKey) !== capturedEpoch ||
      !this.dependencies.isDocumentCurrent(request.documentKey, request.documentVersion)
    ) return false;

    const current = this.captureCurrentDocument(request);
    return Boolean(current && sameCapturedDocument(current, captured));
  }

  private async evaluateCaptured(captured: CapturedDocument): Promise<EvaluationAttempt | undefined> {
    const elements = captured.compiled.document.elements;
    const { calculationOnlyQueryEndpointIds } = captured;
    const ordinaryOptions = buildEvaluationOptions({
      compiledDocument: captured.compiled,
      evaluationLimitIndex: captured.compiled.document.evaluationLimitIndex
    });
    const baseOptions={...ordinaryOptions,...(calculationOnlyQueryEndpointIds.length ? {calculationOnlyQueryEndpointIds} : {})};
    const selector = captured.inspectionSelector;
    const loop = captured.localLoopInspectionSelector;
    const batch = captured.moduleLoopInspectionBatchSelector;
    const generated = captured.generatedLegacyRangeSelector;
    const options = generated ? { ...baseOptions, generatedLegacyRangeSelector: generated }
      : loop ? { ...baseOptions, localLoopInspectionSelector: loop }
      : batch ? {...baseOptions, moduleLoopInspectionBatchSelector:batch}
      : selector ? { ...baseOptions, inspectionSelector: selector,
        ...(captured.graphLineInspection ? { graphLineInspection: captured.graphLineInspection } : {}) } : baseOptions;
    // Typed drawable inspection still requires its compiler-produced program.
    if ((selector?.ownerKind === "drawableNumeric" || selector?.ownerKind==="drawableProperty"&&selector.sourceKind!=="literal") &&
      !options.scalarProgram) return undefined;
    const transformation = selector?.mode === "transformation";
    if (transformation && (!options.transformationRecipes?.length || !options.transformationNumericBindingEntries?.length ||
        options.moduleMaterialization)) return undefined;
    let prepared = prepareRustEvaluation(elements, options);
    const generatedInput=captured.localRangeGeneratedInput;
    if(generatedInput){
      const input=prepared.rustEligible && prepareLocalRangeGeneratedInputInspection(generatedInput,prepared.input);
      if(!input || input.inspectionSelector?.mode!=="localRangeGeneratedInput") return undefined;
      prepared={...prepared,input};
    }
    const paired=prepared.input.inspectionSelector?.mode==="localRangeGeneratedInput" ? prepared.input.inspectionSelector.selector : undefined;
    const selected = captured.selectedModuleInstanceIds;
    const accepts = (evaluation: EvaluationResult) => (!selector ||
      sameScalarInspectionSelector(selector, evaluation.inspectionResult?.selector)) &&
      (!loop || sameLocalLoopInspectionSelector(loop, evaluation.localLoopInspectionResult?.selector)) &&
      (!generatedInput || !!paired && admitsLocalRangeGeneratedInputResult(evaluation,paired,generatedInput.producerId)) &&
      (!batch || sameModuleLoopInspectionBatchSelector(batch, evaluation.moduleLoopInspectionBatchResult?.selector)) &&
      (!generated || !evaluation.localLoopInspectionResult &&
        sameGeneratedLegacyRangeSelector(generated, evaluation.generatedLegacyRangeInspectionResult?.selector) &&
        evaluation.generatedLegacyRangeInspectionResult?.rows.every(row => {
          const id = forGroupGeneratedElementId({
            forGroupId: generated.ownerElementId, templateElementId: generated.templateElementId, iterationIndex: row.ordinal
          });
          const point = evaluation.computedGeometry.get(id);
          return row.generatedElementId === id && point?.kind === "point" &&
            Object.is(point[generated.parameterKey], row.coordinate);
        })) &&
      (!selected || selected.every(id => evaluation.instanceBaseGeometry?.has(id) &&
        evaluation.evaluatedElementIds?.has(id) && evaluation.effectiveEnabledElementIds?.has(id) &&
        !evaluation.conditionInactiveElementIds?.has(id)));

    if (!prepared.rustEligible) {
      if (captured.requireNativeWireReceipt || calculationOnlyQueryEndpointIds.length || generated || captured.graphLineInspection || captured.graphIndexedInspection) return undefined;
      const mode = options.bindingVersions?.requiresExecutionOrdering === true ? "ordered" : "ordinary";
      if (selector && !transformation && selector.mode !== mode) return undefined;
      const evaluation = evaluateElementsReference(elements, options);
      if (!accepts(evaluation)) return undefined;
      return {
        evaluation,
        source: "reference",
        rustEligible: false
      };
    }

    const mode = prepared.input.bindingVersions ? "ordered"
      : prepared.input.scalarProgram || selector?.ownerKind === "drawableNumericLiteral" ||
        selector?.ownerKind==="drawableProperty"&&selector.sourceKind==="literal" ||
        (selector?.ownerKind === "drawableLegacyNumeric" || selector?.ownerKind === "textRawNumeric") ? "ordinary" : undefined;
    if (transformation) {
      const compiledTransformations = prepared.input.transformationRecipes;
      if (!compiledTransformations || !("recipes" in compiledTransformations) ||
          compiledTransformations.recipes !== options.transformationRecipes ||
          compiledTransformations.numericBindings !== options.transformationNumericBindingEntries) return undefined;
    }
    if (captured.graphLineInspection && !prepared.input.moduleMaterialization?.selectedGraphLineProof) return undefined;
    const wire = prepared.input.inspectionSelector;
    if (selector && ((!transformation && selector.mode !== mode) || wire?.mode === "localRange" || wire?.mode === "moduleLoopBatch" || wire?.mode === "generatedLegacyRange" || wire?.mode === "generatedOccurrenceInputs" || wire?.mode === "localRangeGeneratedInput" ||
        !sameScalarInspectionSelector(selector, wire))) return undefined;
    if (loop && (generatedInput ? !paired || !sameLocalLoopInspectionSelector(loop,paired.localRange) :
      wire?.mode !== "localRange" || !sameLocalLoopInspectionSelector(loop, wire.selector))) return undefined;
    if (batch && (wire?.mode !== "moduleLoopBatch" || !sameModuleLoopInspectionBatchSelector(batch, wire.selector))) return undefined;
    if (generated && (wire?.mode !== "generatedLegacyRange" || !sameGeneratedLegacyRangeSelector(generated, wire.selector))) return undefined;
    const transport: RustEvaluationTransport = async (input) => {
      const process = this.dependencies.rustProcessOwner.get();
      if (!captured.requireNativeWireReceipt) return process.request(input) as Promise<EvaluationPayload>;
      // This is the existing native request/response custody check, not
      // another geometry calculation or a measurement protocol. The exact
      // compiler input and native response must belong to this invocation.
      return requestCorrelatedNativeEvaluation(process,input);
    };

    try {
      const evaluation = selected
        ? await evaluatePreparedRust(prepared, transport, selected)
        : await evaluatePreparedRust(prepared, transport);
      if (!accepts(evaluation)) return undefined;
      return {
        evaluation,
        source: "rust",
        rustEligible: true
      };
    } catch (error) {
      // Match the production compatibility policy: ordinary Rust transport
      // failures may use the TypeScript reference path, while scalar-program
      // or scalar-output failures must fail closed rather than inventing
      // current runtime values.
      if (calculationOnlyQueryEndpointIds.length || !captured.allowRustFallback || selector || loop || batch || mustFailClosedAfterRustError(options.scalarProgram, error)) return undefined;
      return {
        evaluation: evaluateElementsReference(elements, options),
        source: "fallback",
        rustEligible: true
      };
    }
  }

  private forCaller(
    request: NuiRuntimeEvaluationRequest,
    shared: Promise<NuiRuntimeEvaluationSnapshot | undefined>
  ): Promise<NuiRuntimeEvaluationSnapshot | undefined> {
    if (!request.isCancelled) return shared;
    return shared.then((snapshot) => request.isCancelled?.() ? undefined : snapshot);
  }

  private epochFor(documentKey: string): number {
    return this.epochByDocument.get(documentKey) ?? 0;
  }
}

export const createNuiRuntimeEvaluationService = (
  dependencies: NuiRuntimeEvaluationServiceDependencies
): NuiRuntimeEvaluationService => new NuiRuntimeEvaluationService(dependencies);
