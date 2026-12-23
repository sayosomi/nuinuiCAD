import { useLocalLabelFont } from "../components/useLocalLabelFont";
import { outputPlaceSnapPointsFor, outputPlaceSnapSnapshotFor, type OutputPlaceSnapPoint } from "../output/outputPlaceSnap";
import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type FocusEvent as ReactFocusEvent } from "react";
import { CommandRibbonView } from "../components/CommandRibbonView";
import { canvasThemeCssVariables, LEGACY_CANVAS_THEME } from "../components/canvasTheme";
import { compileFormalOutputFor, isLastGoodDslDocument, type LastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { evaluateElementsWithRust } from "../geometry/evaluationEngine";
import { evaluateOutputPlan, type OutputDrawable, type OutputPlan, type OutputText } from "../output/outputCore";
import { projectOutputPlanForPlaceTranslation } from "../output/outputPlaceDisplayProjection";
import { panViewportByScreenDelta, VIEWPORT_ZOOM_STEP } from "../geometry/viewport";
import { projectOutputPlaces } from "../output/outputPlaceProjection";
import {
  projectDslOutputPreviewRevealRuntimeTarget,
  queryDslOutputPreviewRevealSourceTarget,
  type DslDiagnosticPresentation,
  type DslOutputPreviewRevealRuntimeTarget
} from "@nuinuicad/nui-language";
import {
  resolveOutputPreviewReveal,
  type OutputPreviewRevealTarget
} from "../output/outputPreviewReveal";
import {
  effectiveCompiledDocument,
  type CadDocumentState,
  useCadDocumentStore
} from "../state/cadDocumentStore";
import {
  OUTPUT_PREVIEW_PLACE_DRAG_THRESHOLD_PX,
  OutputPreviewPlaceOverlay
} from "./OutputPreviewPlaceOverlay";
import { VscodeRustTransport } from "./vscodeRustTransport";
import {
  outputPreviewGraphAuthorityFor,
  outputPreviewRequiresGraph,
  outputPreviewSourceEditingFor,
  sameOutputPreviewGraphAuthority,
  type VscodeMultiDocumentGraphPublication,
  type VscodeMultiDocumentSourceLocation,
  type VscodeOutputPreviewGraphAuthority
} from "./multiDocumentGraphTransport";
import {
  outputPreviewDiagnosticSourceRangeFor,
  outputPreviewLayoutSourceRangeFor,
  outputPreviewPhysicalSpanFor,
  outputPreviewSourceDiagnosticIdentityFor
} from "./outputPreviewDiagnostics";
import {
  beginOutputPreviewPlaceDrag,
  outputPreviewPlaceCoordinatePatchesFor,
  outputPreviewPlaceDragProofIsCurrent,
  outputPreviewPlacePreviewSourceFor,
  type OutputPreviewPlaceCoordinatePatch,
  type OutputPreviewPlaceDragPlanIdentity,
  type OutputPreviewPlaceDragProof
} from "./outputPreviewPlaceDrag";
import {
  matchOutputPreviewPlaceHistoryTransition,
  outputPreviewPlaceHistoryEvidenceIsValid,
  OUTPUT_PREVIEW_PLACE_HISTORY_LIMIT,
  type MatchedOutputPreviewPlaceHistoryTransition,
  type OutputPreviewPlaceHistoryEvidence,
  type OutputPreviewPlaceHistoryGraphIdentity,
  type OutputPreviewPlaceHistoryOutputIdentity
} from "./outputPreviewPlaceHistoryProjection";
import {
  outputPreviewCandidateForKey,
  outputPreviewCandidatesFor,
  selectOutputPreviewCandidate,
  type OutputPreviewCandidate
} from "./outputPreviewSelection";
import {
  DEFAULT_OUTPUT_PREVIEW_VIEWPORT,
  fitOutputPreviewViewport,
  fitOutputPreviewRevealViewport,
  outputPreviewFitBoundsFor,
  outputPreviewScreenToWorld,
  outputPreviewWorldToScreen,
  resetOutputPreviewViewport,
  type OutputPreviewViewport,
  type OutputPreviewViewportSize,
  zoomOutputPreviewViewportAt
} from "./outputPreviewViewport";
import {
  outputPreviewGuideLinesFor,
  outputPreviewFillContourPathDataFor,
  outputPreviewPageRectsFor,
  outputPreviewPathDataFor,
  outputPreviewTextTransformFor
} from "./outputPreviewRendering";
import { LabelTextRuns } from "../components/LabelTextRuns";
import {
  vscodeWebviewContextDataFor,
  type ExtensionToVscodeMessage,
  type VscodeSurfaceCompilerFailure,
  type VscodeOutputPreviewRevealRequest,
  type VscodeOutputPreviewRevealResult,
  type VscodeWebviewApi
} from "./protocol";
import { VSCODE_CANVAS_RIBBON_ICON_SIZE } from "./vscodeCanvasRibbonConfig";
import { resolveVscodeLucideIcon, vscodeLucideIconName } from "./vscodeCanvasRibbonIcons";
import {
  vscodeViewportCoordinatesPresentationFor,
  vscodeViewportZoomPresentationFor
} from "./vscodeViewportStatus";
import { readVSCodeCanvasTheme } from "./vscodeCanvasTheme";
import { useNativePointerBoundaryFallback } from "../components/nativePointerBoundaryFallback";
import { webviewCanvasPresentationFor } from "./webviewCanvasPresentation";
import {
  useVscodeWebviewPresentation,
  webviewDiagnosticTextFor,
  webviewPresentationTextFor
} from "./webviewPresentation";
import { createVscodeSurfaceFeedbackIncarnationId } from "./surfaceFeedbackProtocol";

type OutputPreviewEvaluationState = {
  outputKey: string | null;
  sourceRevision: number | null;
  plan: OutputPlan | null;
  error: string | null;
  evaluating: boolean;
};

type OutputPreviewGraphContext = {
  authority: VscodeOutputPreviewGraphAuthority;
  compiled: LastGoodDslDocument;
  dependencyIdentity: string;
};

type OutputPreviewFailureDiagnostic = {
  severity: "error";
  code?: string;
  presentation?: DslDiagnosticPresentation;
  message: string;
  location: VscodeMultiDocumentSourceLocation;
};

type OutputPreviewGraphDiagnosticLocation = {
  documentUri: string;
  sourceRevision: number;
  range: { from: number; to: number };
  diagnosticIdentity: string;
  graphAuthority: VscodeOutputPreviewGraphAuthority;
};

type OutputPreviewHostSource = {
  uri: string | undefined;
  version: number;
  text: string;
  requiresGraph: boolean;
};

const graphAwaitsSource = (
  source: OutputPreviewHostSource,
  publication: VscodeMultiDocumentGraphPublication | null
): boolean => publication?.hostDocumentUri === source.uri &&
  publication?.documentVersion != null && publication.documentVersion > source.version;

const standaloneSourceRevisionForAcknowledgement = (
  source: OutputPreviewHostSource | null,
  documentVersion: number
): number | null => {
  if (!source || source.requiresGraph || source.version !== documentVersion) return null;
  const state = useCadDocumentStore.getState();
  return state.sourceText === source.text && Number.isSafeInteger(state.currentSourceRevision) &&
    state.currentSourceRevision >= 0
    ? state.currentSourceRevision
    : null;
};

type OutputPreviewPlaceDragPreviewState = {
  proof: OutputPreviewPlaceDragProof;
  basePlan: OutputPlan;
  plan: OutputPlan;
  outputKey: string;
  candidates: readonly OutputPreviewCandidate[];
  sourceText: string;
  compiledDocument: LastGoodDslDocument;
  documentUri: string | undefined;
  originalGraphAuthority: VscodeOutputPreviewGraphAuthority | null;
  graphAuthority: VscodeOutputPreviewGraphAuthority | null;
  graphDependencyIdentity: string | null;
  phase: "dragging" | "commit-pending";
  expectedSourceText?: string;
  expectedDocumentVersion?: number;
  coordinatePatches?: readonly OutputPreviewPlaceCoordinatePatch[];
  afterCoordinates?: { x: number; y: number };
};

type OutputPreviewPlaceHistoryEndpoint = {
  sourceText: string;
  documentVersion: number;
  graph: OutputPreviewPlaceHistoryGraphIdentity;
  plan: OutputPlan;
  compiledDocument: LastGoodDslDocument;
  candidates: readonly OutputPreviewCandidate[];
  outputKey: string;
  outputIdentity: OutputPreviewPlaceHistoryOutputIdentity;
};

type OutputPreviewPlaceHistoryRecord = {
  evidence: OutputPreviewPlaceHistoryEvidence;
  before: OutputPreviewPlaceHistoryEndpoint;
  after: OutputPreviewPlaceHistoryEndpoint;
};

type OutputPreviewPlaceHistoryProjection = {
  record: OutputPreviewPlaceHistoryRecord;
  sourceSide: "before" | "after";
  stage: "awaiting-source" | "provisional";
  expectedDocumentVersion: number;
  sourceText: string;
  compiledDocument: LastGoodDslDocument;
  candidates: readonly OutputPreviewCandidate[];
  outputKey: string;
  outputIdentity: OutputPreviewPlaceHistoryOutputIdentity;
  plan: OutputPlan;
  graph: OutputPreviewPlaceHistoryGraphIdentity;
  transition?: MatchedOutputPreviewPlaceHistoryTransition;
};

type OutputPreviewPlaceHistorySide = "before" | "after";

type OutputPreviewCurrentHistoryEndpoint = {
  record: OutputPreviewPlaceHistoryRecord;
  side: OutputPreviewPlaceHistorySide;
  endpoint: OutputPreviewPlaceHistoryEndpoint;
};

type OutputPreviewRevealState =
  | { status: "idle" }
  | {
      status: "pending";
      requestId: number;
      documentVersion: number;
      sourceRevision: number;
    }
  | {
      status: "resolved";
      requestId: number;
      documentVersion: number;
      sourceRevision: number;
      outputKey: string;
      plan: OutputPlan;
      highlightedDrawables: readonly OutputDrawable[];
    }
  | {
      status: "failed";
      requestId: number;
      documentVersion: number;
      sourceRevision: number;
      reason: Extract<VscodeOutputPreviewRevealResult, { status: "failed" }>["reason"];
    };

type OutputPreviewPanMode = "middle" | "space-primary";
type PanState = { pointerId: number; lastX: number; lastY: number; mode: OutputPreviewPanMode };
type OutputPreviewPrimaryGesture = {
  pointerId: number;
  startClientX: number;
  startClientY: number;
  startedOnBackground: boolean;
  moved: boolean;
  panOwned: boolean;
};
type OutputPreviewClientPoint = { clientX: number; clientY: number };
type OutputPreviewViewportClientOrigin = { left: number; top: number };

const diagnosticMessageFor = (
  state: Pick<ReturnType<typeof useCadDocumentStore.getState>, "diagnostics" | "bindingIssueDiagnostics">,
  presentation: Parameters<typeof webviewDiagnosticTextFor>[0]
): string => {
  const diagnostic = diagnosticForPreviewFailure(state);
  return diagnostic
    ? webviewDiagnosticTextFor(presentation, diagnostic)
    : webviewPresentationTextFor(
        presentation,
        "output.noValidPlan",
        "The current source cannot produce a valid output plan."
      );
};

const diagnosticForPreviewFailure = (
  state: Pick<ReturnType<typeof useCadDocumentStore.getState>, "diagnostics" | "bindingIssueDiagnostics">
) => [...state.diagnostics, ...state.bindingIssueDiagnostics]
  .find((diagnostic) => diagnostic.severity === "error") ?? state.diagnostics[0] ?? state.bindingIssueDiagnostics[0];

const outputKindLabel = (
  candidate: OutputPreviewCandidate,
  presentation: Parameters<typeof webviewPresentationTextFor>[0]
): string => webviewPresentationTextFor(
  presentation,
  candidate.kind === "print" ? "output.kind.print" : "output.kind.svg",
  candidate.kind === "print" ? "Print" : "SVG"
);

const normalizedSourceForDrag = (text: string): string => text.replace(/\r\n/g, "\n");

const localOutputCompilation = (state: Pick<CadDocumentState,
  "sourceText" | "docText" | "currentCompiled" | "doc" | "previewCompiledDocument"
>) => {
  const authored = state.currentCompiled;
  if (authored.spans.sourceMap.source !== normalizedSourceForDrag(state.sourceText)) return null;
  if (authored.statements.some((statement) => statement.kind === "example")) {
    const formal = compileFormalOutputFor(authored);
    return isLastGoodDslDocument(formal) ? formal : null;
  }
  return state.sourceText === state.docText ? effectiveCompiledDocument(state) : null;
};

const graphDependencyIdentityFor = (graph: VscodeMultiDocumentGraphPublication["graph"]): string | null => {
  if (!graph) return null;
  return JSON.stringify({
    valid: graph.valid,
    nodes: graph.nodes.map((node) => ({ documentId: node.documentId, valid: node.valid }))
      .sort((left, right) => left.documentId.localeCompare(right.documentId)),
    edges: graph.edges.map(({ importerDocumentId, importPath, alias, targetDocumentId, status }) => ({
      importerDocumentId, importPath, alias, targetDocumentId: targetDocumentId ?? null, status
    })).sort((left, right) => JSON.stringify(left).localeCompare(JSON.stringify(right))),
    dependencyFingerprints: [...graph.dependencyFingerprints]
      .map(({ documentId, savedSourceFingerprint }) => ({ documentId, savedSourceFingerprint }))
      .sort((left, right) => left.documentId.localeCompare(right.documentId))
  });
};
const outputPreviewPointerBoundaryFallbackShouldRun = (event: PointerEvent): boolean => {
  const target = event.target;
  return !(target instanceof Element && target.closest(".output-preview-place-popover"));
};
const isOutputPreviewViewportBackgroundTarget = (viewport: HTMLDivElement, target: EventTarget | null): boolean => {
  if (!(target instanceof Node) || !viewport.contains(target)) return false;
  let element = target instanceof Element ? target : target.parentElement;
  while (element && element !== viewport) {
    if (element.matches(
      "button, a[href], input, textarea, select, summary, [contenteditable], [tabindex], " +
      "[role='button'], [role='listbox'], [role='option'], .output-preview-place-popover"
    )) return false;
    element = element.parentElement;
  }
  return element === viewport || element?.closest("svg.output-preview-plane")?.parentElement === viewport;
};
const dragPlanIdentityForCandidate = (
  candidate: OutputPreviewCandidate | null
): OutputPreviewPlaceDragPlanIdentity | null => candidate ? {
  kind: candidate.kind,
  outputId: candidate.output.id,
  layoutId: candidate.output.layoutId
} : null;

const outputTextSvg = (
  drawable: OutputText,
  size: OutputPreviewViewportSize,
  viewport: OutputPreviewViewport,
  occurrenceIndex: number,
  fontFamily?: string
) => {
  const transform = outputPreviewTextTransformFor(drawable, size, viewport);
  const background = drawable.background;
  const key = `geometry-${occurrenceIndex}-${drawable.elementId}-text`;
  const label = (
    <LabelTextRuns
      key={key}
      text={drawable.text}
      x={0}
      y={0}
      anchor="first-baseline"
      fontSize={drawable.fontSizeMm}
      transform={transform}
      fill={drawable.colorHex}
      fontFamily={fontFamily ?? "HeiseiKakuGo-W5, sans-serif"}
      dataOutputPreviewLayer="geometry"
    />
  );
  if (!background) return label;
  const { bounds, colorHex } = background;
  return (
    <Fragment key={key}>
      <rect x={bounds.minX} y={-bounds.maxY}
        width={bounds.maxX - bounds.minX} height={bounds.maxY - bounds.minY}
        transform={transform} fill={colorHex} pointerEvents="none" aria-hidden="true"
        data-output-preview-text-background="true" />
      {label}
    </Fragment>
  );
};

const drawableSvg = (
  drawable: OutputDrawable,
  size: OutputPreviewViewportSize,
  viewport: OutputPreviewViewport,
  occurrenceIndex: number,
  fontFamily?: string
) => {
  if (drawable.kind === "text") return outputTextSvg(drawable, size, viewport, occurrenceIndex, fontFamily);
  const path = outputPreviewPathDataFor(drawable, size, viewport);
  if (!path) return null;
  const key = `geometry-${occurrenceIndex}-${drawable.elementId}-${drawable.kind}`;
  const fillContour = outputPreviewFillContourPathDataFor(drawable, size, viewport);
  const hasSeparateFill = drawable.fill !== undefined && fillContour !== null;
  const strokePath = (
    <path
      key={key}
      d={path}
      data-output-preview-layer="geometry"
      fill={hasSeparateFill ? "none" : drawable.fill?.colorHex ?? "none"}
      fillOpacity={hasSeparateFill ? undefined : drawable.fill?.opacity}
      stroke={drawable.stroke.widthMm > 0 ? drawable.stroke.colorHex : "none"}
      strokeWidth={drawable.stroke.widthMm * viewport.zoom}
      strokeDasharray={drawable.stroke.style === "dashed" ? "6 4" : drawable.stroke.style === "dotted" ? "1 3" : undefined}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  );
  if (!hasSeparateFill || !drawable.fill || !fillContour) return strokePath;
  return (
    <Fragment key={key}>
      <path
        d={fillContour}
        data-output-preview-layer="geometry"
        fill={drawable.fill.colorHex}
        fillOpacity={drawable.fill.opacity}
        stroke="none"
      />
      {strokePath}
    </Fragment>
  );
};

const highlightedDrawableSvg = (
  drawable: OutputDrawable,
  size: OutputPreviewViewportSize,
  viewport: OutputPreviewViewport,
  layer: "place-highlight" | "reveal-highlight",
  occurrenceIndex: number,
  fontFamily?: string
) => {
  if (drawable.kind === "text") {
    return (
      <LabelTextRuns
        key={`highlight-${layer}-${occurrenceIndex}-${drawable.elementId}-text`}
        text={drawable.text}
        x={0}
        y={0}
        anchor="first-baseline"
        fontSize={drawable.fontSizeMm}
        transform={outputPreviewTextTransformFor(drawable, size, viewport)}
        fill="var(--canvas-selection)"
        fontFamily={fontFamily ?? "HeiseiKakuGo-W5, sans-serif"}
        opacity={0.55}
        pointerEvents="none"
        dataOutputPreviewLayer={layer}
      />
    );
  }
  const path = outputPreviewPathDataFor(drawable, size, viewport);
  if (!path) return null;
  return (
    <path
      key={`highlight-${layer}-${occurrenceIndex}-${drawable.elementId}-${drawable.kind}`}
      d={path}
      data-output-preview-layer={layer}
      fill="none"
      stroke="var(--canvas-selection)"
      strokeWidth={Math.max(3, drawable.stroke.widthMm * viewport.zoom + 3)}
      strokeLinecap="round"
      strokeLinejoin="round"
      opacity={0.72}
      pointerEvents="none"
    />
  );
};

export const OutputPreviewApp = ({ api }: { api: VscodeWebviewApi }) => {
  const [surfaceFeedbackIncarnationId] = useState(createVscodeSurfaceFeedbackIncarnationId);
  const webviewPresentation = useVscodeWebviewPresentation();
  const canvasPresentationAdapter = useMemo(
    () => webviewCanvasPresentationFor(webviewPresentation),
    [webviewPresentation]
  );
  const [hostSource, setHostSource] = useState<OutputPreviewHostSource | null>(null);
  const [awaitingSource, setAwaitingSource] = useState(false);
  const [surfaceCompilerFailure, setSurfaceCompilerFailure] = useState<VscodeSurfaceCompilerFailure | null>(null);
  const hostSourceRef = useRef<OutputPreviewHostSource | null>(null);
  const surfaceCompilerFailureRef = useRef<VscodeSurfaceCompilerFailure | null>(null);
  const pendingAuthoritativeReadyRef = useRef<{ uri: string; version: number } | null>(null);
  const currentGraphReadyRef = useRef<{ uri: string; version: number } | null>(null);
  const [graphContext, setGraphContext] = useState<OutputPreviewGraphContext | null>(null);
  const graphContextRef = useRef<OutputPreviewGraphContext | null>(null);
  const [graphError, setGraphError] = useState<string | null>(null);
  const [graphDiagnosticLocation, setGraphDiagnosticLocation] = useState<OutputPreviewGraphDiagnosticLocation | null>(null);
  const pendingGraphRef = useRef<VscodeMultiDocumentGraphPublication | null>(null);
  const graphSequenceRef = useRef(0);
  const graphRevisionsRef = useRef(new Map<string, number>());
  const localSourceText = useCadDocumentStore((state) => state.sourceText);
  const localOutput = useCadDocumentStore(localOutputCompilation);
  const localSourceRevision = useCadDocumentStore((state) => state.currentSourceRevision);
  const localCompiled = useCadDocumentStore(effectiveCompiledDocument);
  const diagnostics = useCadDocumentStore((state) => state.diagnostics);
  const bindingIssueDiagnostics = useCadDocumentStore((state) => state.bindingIssueDiagnostics);
  const graphBound = hostSource?.requiresGraph === true;
  const sourceText = graphBound ? hostSource.text : localSourceText;
  const graphDiagnosticRevisionIsCurrent = graphDiagnosticLocation !== null &&
    graphDiagnosticLocation.documentUri === hostSource?.uri &&
    graphDiagnosticLocation.graphAuthority.documentVersion === hostSource?.version &&
    graphDiagnosticLocation.graphAuthority.rootSourceRevision === graphDiagnosticLocation.sourceRevision;
  const currentSourceRevision = graphContext?.authority.rootSourceRevision ??
    (graphDiagnosticRevisionIsCurrent ? graphDiagnosticLocation?.sourceRevision ?? localSourceRevision : localSourceRevision);
  const canonicalCompiledDocument = graphContext?.compiled ?? localOutput ?? localCompiled;
  const compilerFailureIsCurrent = surfaceCompilerFailure !== null &&
    hostSource?.uri === surfaceCompilerFailure.documentUri &&
    hostSource.version === surfaceCompilerFailure.documentVersion;
  const sourceIsCurrent = !compilerFailureIsCurrent && !awaitingSource && (graphBound ? graphContext !== null : localOutput !== null);
  const graphAuthority = graphContext?.authority;
  const [placeDragPreview, setPlaceDragPreview] = useState<OutputPreviewPlaceDragPreviewState | null>(null);
  const placeDragPreviewRef = useRef<OutputPreviewPlaceDragPreviewState | null>(null);
  const placeHistoryRef = useRef<OutputPreviewPlaceHistoryRecord[]>([]);
  const [placeHistoryProjection, setPlaceHistoryProjection] = useState<OutputPreviewPlaceHistoryProjection | null>(null);
  const placeHistoryProjectionRef = useRef<OutputPreviewPlaceHistoryProjection | null>(null);
  const setPlaceDragPreviewCurrent = useCallback((next: OutputPreviewPlaceDragPreviewState | null) => {
    placeDragPreviewRef.current = next;
    setPlaceDragPreview(next);
  }, []);
  const setPlaceHistoryProjectionCurrent = useCallback((next: OutputPreviewPlaceHistoryProjection | null) => {
    placeHistoryProjectionRef.current = next;
    setPlaceHistoryProjection(next);
  }, []);
  const clearPlaceHistory = useCallback(() => {
    placeHistoryRef.current = [];
    setPlaceHistoryProjectionCurrent(null);
  }, [setPlaceHistoryProjectionCurrent]);
  const [authoritativeContextGeneration, setAuthoritativeContextGeneration] = useState(0);
  const effectiveSourceText = placeDragPreview?.sourceText ?? placeHistoryProjection?.sourceText ?? sourceText;
  const compiledDocument = placeDragPreview?.compiledDocument ?? placeHistoryProjection?.compiledDocument ?? canonicalCompiledDocument;
  const canonicalCandidates = useMemo(
    () => sourceIsCurrent ? outputPreviewCandidatesFor(sourceText, canonicalCompiledDocument) : [],
    [canonicalCompiledDocument, sourceIsCurrent, sourceText]
  );
  const displayCandidates = placeDragPreview?.candidates ?? placeHistoryProjection?.candidates ?? canonicalCandidates;
  const [selectedOutputKey, setSelectedOutputKey] = useState<string | null>(null);
  const [viewport, setViewport] = useState<OutputPreviewViewport>(DEFAULT_OUTPUT_PREVIEW_VIEWPORT);
  const [viewportSize, setViewportSize] = useState<OutputPreviewViewportSize>({ width: 0, height: 0 });
  const latestViewportSizeRef = useRef(viewportSize);
  useLayoutEffect(() => {
    latestViewportSizeRef.current = viewportSize;
  }, [viewportSize]);
  const [viewportClientOrigin, setViewportClientOrigin] = useState<OutputPreviewViewportClientOrigin>({ left: 0, top: 0 });
  const [pointerClientPosition, setPointerClientPosition] = useState<OutputPreviewClientPoint | null>(null);
  const [evaluationState, setEvaluationState] = useState<OutputPreviewEvaluationState>({
    outputKey: null,
    sourceRevision: null,
    plan: null,
    error: null,
    evaluating: false
  });
  const [highlightedPlaceId, setHighlightedPlaceId] = useState<string | null>(null);
  const [canvasTheme, setCanvasTheme] = useState(LEGACY_CANVAS_THEME);
  const [clearPlaceInteractionKey, setClearPlaceInteractionKey] = useState(0);
  const [dismissPlaceInteractionKey, setDismissPlaceInteractionKey] = useState(0);
  const [pendingExportRequestId, setPendingExportRequestId] = useState<number | null>(null);
  const [revealState, setRevealState] = useState<OutputPreviewRevealState>({ status: "idle" });
  const workspaceRef = useRef<HTMLElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const panRef = useRef<PanState | null>(null);
  const primaryGestureRef = useRef<OutputPreviewPrimaryGesture | null>(null);
  const spaceHeldRef = useRef(false);
  const [reactHandledPointerEvents] = useState(() => new WeakSet<Event>());
  const latestHostDocumentVersionRef = useRef<number | null>(null);
  const outputPreviewPlaceCommitPendingRef = useRef<number | null>(null);
  const graphDragProofRef = useRef<OutputPreviewPlaceDragProof | null>(null);
  const pendingOpenRef = useRef<{ normalizedSourceOffset: number | null } | null>(null);
  const selectionGenerationRef = useRef(0);
  const fittedSelectionTokenRef = useRef<string | null>(null);
  const selectedOutputKeyRef = useRef<string | null>(selectedOutputKey);
  const latestPlanRef = useRef<OutputPlan | null>(null);
  const fitPlanRef = useRef<(plan: OutputPlan | null) => boolean>(() => false);
  const outputPlanEvaluationTailRef = useRef(Promise.resolve());
  const nextExportRequestIdRef = useRef(1);
  const nextPlanRequestIdRef = useRef(1);
  const surfaceFeedbackPresentationIdRef = useRef(0);
  const pendingGraphPlansRef = useRef(new Map<number, {
    authority: VscodeOutputPreviewGraphAuthority;
    candidate: OutputPreviewCandidate;
    resolve: (plan: OutputPlan) => void;
    reject: (error: Error) => void;
  }>());
  const contextGenerationRef = useRef(0);
  const requestCurrentExportRef = useRef<(expectedGrant?: Extract<ExtensionToVscodeMessage, { type: "outputPreviewExport" }>) => boolean>(() => false);
  const revealGenerationRef = useRef(0);
  const pendingRevealResponseRef = useRef<VscodeOutputPreviewRevealResult | null>(null);
  const preserveViewportForSelectionRef = useRef<string | null>(null);
  const rustTransport = useMemo(() => new VscodeRustTransport(api.postMessage), [api]);

  const markReactPointerEvent = (event: React.PointerEvent): void => {
    reactHandledPointerEvents.add(event.nativeEvent ?? event as unknown as Event);
  };

  const pointerWorldPoint = useMemo(
    () => pointerClientPosition
      ? outputPreviewScreenToWorld({
          x: pointerClientPosition.clientX - viewportClientOrigin.left,
          y: pointerClientPosition.clientY - viewportClientOrigin.top
        }, viewportSize, viewport)
      : null,
    [pointerClientPosition, viewport, viewportClientOrigin, viewportSize]
  );

  const measureViewport = useCallback(() => {
    const element = viewportRef.current;
    if (!element) return;
    const rect = element.getBoundingClientRect();
    if (
      !Number.isFinite(rect.left) ||
      !Number.isFinite(rect.top) ||
      !Number.isFinite(rect.width) ||
      !Number.isFinite(rect.height) ||
      rect.width < 0 ||
      rect.height < 0
    ) return;
    setViewportClientOrigin((current) => current.left === rect.left && current.top === rect.top
      ? current
      : { left: rect.left, top: rect.top });
    setViewportSize((current) => current.width === rect.width && current.height === rect.height
      ? current
      : { width: rect.width, height: rect.height });
  }, []);

  const fitPlan = useCallback((plan: OutputPlan | null): boolean => {
    if (!plan || viewportSize.width <= 0 || viewportSize.height <= 0) return false;
    const bounds = outputPreviewFitBoundsFor(plan);
    if (!bounds) return false;
    setViewport(fitOutputPreviewViewport(bounds, viewportSize));
    return true;
  }, [viewportSize]);

  const applyRevealViewportFit = useCallback((drawables: readonly OutputDrawable[]): void => {
    setViewport((current) => fitOutputPreviewRevealViewport(
      drawables,
      latestViewportSizeRef.current,
      current
    ) ?? current);
  }, []);

  const updateSelectedOutputKey = useCallback((nextKey: string | null, preserveViewport = false) => {
    if (selectedOutputKeyRef.current === nextKey) return;
    clearPlaceHistory();
    const pendingPlacement = placeDragPreviewRef.current;
    if (pendingPlacement && pendingPlacement.outputKey !== nextKey) {
      outputPreviewPlaceCommitPendingRef.current = null;
      graphDragProofRef.current = null;
      setPlaceDragPreviewCurrent(null);
    }
    preserveViewportForSelectionRef.current = preserveViewport ? nextKey : null;
    selectedOutputKeyRef.current = nextKey;
    selectionGenerationRef.current += 1;
    setSelectedOutputKey(nextKey);
  }, [clearPlaceHistory, setPlaceDragPreviewCurrent]);

  const clearExplicitReveal = useCallback(() => {
    revealGenerationRef.current += 1;
    pendingRevealResponseRef.current = null;
    preserveViewportForSelectionRef.current = null;
    setRevealState({ status: "idle" });
  }, []);

  const rejectPendingGraphPlans = useCallback(() => {
    for (const pending of pendingGraphPlansRef.current.values()) {
      pending.reject(new Error("The Output Preview graph changed during evaluation."));
    }
    pendingGraphPlansRef.current.clear();
  }, []);

  const currentHistoryEndpointFor = useCallback((
    source: OutputPreviewHostSource,
    nextSource?: string
  ): OutputPreviewCurrentHistoryEndpoint | null => {
    const context = graphContextRef.current;
    const selectedKey = selectedOutputKeyRef.current;
    const currentPlan = latestPlanRef.current;
    const matches = placeHistoryRef.current.flatMap((record) => {
      if (!outputPreviewPlaceHistoryEvidenceIsValid(record.evidence) || record.evidence.rootUri !== source.uri) return [];
      const matchingEndpoints = (["before", "after"] as const).flatMap((side) => {
        const endpoint = record[side];
        const target = record[side === "before" ? "after" : "before"];
        const candidate = outputPreviewCandidateForKey(endpoint.candidates, selectedKey);
        const graphMatches = endpoint.graph.authority === null
          ? !source.requiresGraph && context === null && endpoint.graph.dependencyIdentity === null
          : source.requiresGraph && context !== null &&
            sameOutputPreviewGraphAuthority(context.authority, endpoint.graph.authority) &&
            context.dependencyIdentity === endpoint.graph.dependencyIdentity;
        if (
          endpoint.documentVersion !== source.version || endpoint.sourceText !== normalizedSourceForDrag(source.text) ||
          (nextSource !== undefined && target.sourceText !== nextSource) ||
          endpoint.outputKey !== selectedKey || !graphMatches || currentPlan !== endpoint.plan || !candidate ||
          candidate.kind !== endpoint.outputIdentity.kind || candidate.output.id !== endpoint.outputIdentity.outputId ||
          candidate.output.layoutId !== endpoint.outputIdentity.layoutId ||
          endpoint.plan.kind !== endpoint.outputIdentity.kind || endpoint.plan.outputId !== endpoint.outputIdentity.outputId ||
          endpoint.plan.layoutId !== endpoint.outputIdentity.layoutId
        ) return [];
        return [{ record, side, endpoint }];
      });
      return matchingEndpoints;
    });
    if (nextSource === undefined) return matches.at(-1) ?? null;
    return matches.length === 1 ? matches[0]! : null;
  }, []);

  const invalidateAuthority = useCallback((preservePlacementPreview = false, preserveHistoryProjection = false) => {
    contextGenerationRef.current += 1;
    if (!preservePlacementPreview) outputPreviewPlaceCommitPendingRef.current = null;
    graphDragProofRef.current = null;
    requestCurrentExportRef.current = () => false;
    latestPlanRef.current = null;
    rejectPendingGraphPlans();
    setGraphDiagnosticLocation(null);
    setEvaluationState({ outputKey: null, sourceRevision: null, plan: null, error: null, evaluating: false });
    setPendingExportRequestId(null);
    if (!preservePlacementPreview) setPlaceDragPreviewCurrent(null);
    if (!preserveHistoryProjection) setPlaceHistoryProjectionCurrent(null);
    clearExplicitReveal();
    setAuthoritativeContextGeneration(contextGenerationRef.current);
  }, [clearExplicitReveal, rejectPendingGraphPlans, setPlaceDragPreviewCurrent, setPlaceHistoryProjectionCurrent]);

  const markCompilerFailure = useCallback((
    documentUri: string,
    documentVersion: number,
    message: string,
    notifyHost: boolean,
    sourceText?: string
  ) => {
    if (!documentUri) return;
    const currentVersion = latestHostDocumentVersionRef.current;
    const currentSource = hostSourceRef.current;
    const previousFailure = surfaceCompilerFailureRef.current;
    if ((currentVersion !== null && documentVersion < currentVersion) ||
        (currentSource?.uri && currentSource.uri !== documentUri) ||
        (previousFailure && previousFailure.documentVersion >= documentVersion)) return;
    const failure: VscodeSurfaceCompilerFailure = {
      type: "surfaceCompilerFailure",
      incarnationId: surfaceFeedbackIncarnationId,
      surface: "outputPreview",
      documentUri,
      documentVersion,
      message
    };
    surfaceCompilerFailureRef.current = failure;
    setSurfaceCompilerFailure(failure);
    const failedSource: OutputPreviewHostSource = {
      uri: documentUri,
      version: documentVersion,
      text: sourceText ?? (currentSource?.uri === documentUri ? currentSource.text : ""),
      requiresGraph: true
    };
    hostSourceRef.current = failedSource;
    setHostSource(failedSource);
    latestHostDocumentVersionRef.current = documentVersion;
    pendingAuthoritativeReadyRef.current = null;
    currentGraphReadyRef.current = null;
    setAwaitingSource(false);
    graphContextRef.current = null;
    setGraphContext(null);
    setGraphError(message);
    clearPlaceHistory();
    invalidateAuthority();
    if (notifyHost) api.postMessage(failure);
  }, [api, clearPlaceHistory, invalidateAuthority, surfaceFeedbackIncarnationId]);

  const receiveGraphPublication = useCallback((publication: VscodeMultiDocumentGraphPublication) => {
    const sequence = publication.outputPreview?.sequence;
    if (sequence === undefined || !Number.isSafeInteger(sequence) || sequence <= graphSequenceRef.current) return;
    const source = hostSourceRef.current;
    const pendingPlacement = placeDragPreviewRef.current;
    const activeHistoryProjection = placeHistoryProjectionRef.current;
    const historyGraphSource = publication.status === "current"
      ? publication.graph.rootSource.normalizedSource
      : undefined;
    const confirmedHistoryEndpoint = source ? currentHistoryEndpointFor(source, historyGraphSource) : null;
    if (source && publication.hostDocumentUri !== source.uri) {
      if (pendingPlacement?.phase === "commit-pending" && publication.status === "current") {
        setAwaitingSource(true);
        graphContextRef.current = null;
        setGraphContext(null);
        setGraphError(null);
        invalidateAuthority();
      }
      return;
    }
    setGraphDiagnosticLocation(null);
    const potentialHistoryEndpoint = source && publication.status !== "invalidated" && publication.status !== "unavailable" &&
      publication.hostDocumentUri === source.uri &&
      publication.documentVersion === source.version + 1 &&
      activeHistoryProjection === null
      ? confirmedHistoryEndpoint
      : null;
    const potentialHistoryTarget = potentialHistoryEndpoint
      ? potentialHistoryEndpoint.record[potentialHistoryEndpoint.side === "before" ? "after" : "before"]
      : null;
    const awaitingHistoryProjection = activeHistoryProjection?.stage === "awaiting-source"
      ? activeHistoryProjection
      : null;
    const awaitingHistoryEndpoint = awaitingHistoryProjection
      ? awaitingHistoryProjection.record[awaitingHistoryProjection.sourceSide]
      : null;
    const awaitingHistoryTarget = awaitingHistoryProjection
      ? awaitingHistoryProjection.record[awaitingHistoryProjection.sourceSide === "before" ? "after" : "before"]
      : null;
    const awaitingHistoryCandidate = awaitingHistoryProjection
      ? outputPreviewCandidateForKey(awaitingHistoryProjection.candidates, awaitingHistoryProjection.outputKey)
      : null;
    const awaitingHistoryEndpointMatchesSource = Boolean(
      awaitingHistoryProjection && awaitingHistoryEndpoint && source &&
      source.uri === awaitingHistoryProjection.record.evidence.rootUri &&
      source.version === awaitingHistoryEndpoint.documentVersion &&
      normalizedSourceForDrag(source.text) === awaitingHistoryProjection.sourceText &&
      awaitingHistoryProjection.sourceText === awaitingHistoryEndpoint.sourceText &&
      awaitingHistoryProjection.expectedDocumentVersion === source.version + 1 &&
      awaitingHistoryProjection.outputKey === awaitingHistoryEndpoint.outputKey &&
      awaitingHistoryProjection.outputKey === awaitingHistoryProjection.record.evidence.outputKey &&
      awaitingHistoryProjection.plan === awaitingHistoryEndpoint.plan &&
      awaitingHistoryProjection.graph.dependencyIdentity === awaitingHistoryEndpoint.graph.dependencyIdentity &&
      (awaitingHistoryProjection.graph.authority === null
        ? awaitingHistoryEndpoint.graph.authority === null
        : awaitingHistoryEndpoint.graph.authority !== null && sameOutputPreviewGraphAuthority(
          awaitingHistoryProjection.graph.authority,
          awaitingHistoryEndpoint.graph.authority
        )) &&
      awaitingHistoryCandidate?.kind === awaitingHistoryProjection.outputIdentity.kind &&
      awaitingHistoryCandidate.output.id === awaitingHistoryProjection.outputIdentity.outputId &&
      awaitingHistoryCandidate.output.layoutId === awaitingHistoryProjection.outputIdentity.layoutId &&
      awaitingHistoryProjection.outputIdentity.kind === awaitingHistoryProjection.record.evidence.outputIdentity.kind &&
      awaitingHistoryProjection.outputIdentity.outputId === awaitingHistoryProjection.record.evidence.outputIdentity.outputId &&
      awaitingHistoryProjection.outputIdentity.layoutId === awaitingHistoryProjection.record.evidence.outputIdentity.layoutId &&
      selectedOutputKeyRef.current === awaitingHistoryProjection.outputKey
    );
    const historyPublicationTarget = potentialHistoryTarget ?? awaitingHistoryTarget;
    const historyPublicationIdentity = potentialHistoryEndpoint?.record.evidence.outputIdentity ??
      awaitingHistoryProjection?.record.evidence.outputIdentity ?? null;
    const historyPublicationOutputKey = potentialHistoryEndpoint?.record.evidence.outputKey ??
      awaitingHistoryProjection?.record.evidence.outputKey ?? null;
    const historyPublicationEditing = publication.status === "current" && historyPublicationTarget &&
      historyPublicationIdentity && historyPublicationOutputKey
      ? outputPreviewSourceEditingFor(publication)
      : null;
    const historyPublicationCandidate = historyPublicationEditing && historyPublicationTarget && historyPublicationOutputKey
      ? outputPreviewCandidateForKey(
          outputPreviewCandidatesFor(historyPublicationTarget.sourceText, historyPublicationEditing.compiled),
          historyPublicationOutputKey
        )
      : null;
    const historyPublicationOutputMatches = Boolean(
      historyPublicationTarget && historyPublicationIdentity && historyPublicationOutputKey &&
      historyPublicationTarget.outputKey === historyPublicationOutputKey &&
      historyPublicationTarget.outputIdentity.kind === historyPublicationIdentity.kind &&
      historyPublicationTarget.outputIdentity.outputId === historyPublicationIdentity.outputId &&
      historyPublicationTarget.outputIdentity.layoutId === historyPublicationIdentity.layoutId &&
      historyPublicationCandidate?.key === historyPublicationOutputKey &&
      historyPublicationCandidate.kind === historyPublicationIdentity.kind &&
      historyPublicationCandidate.output.id === historyPublicationIdentity.outputId &&
      historyPublicationCandidate.output.layoutId === historyPublicationIdentity.layoutId &&
      selectedOutputKeyRef.current === historyPublicationOutputKey
    );
    const currentHistoryPublicationMatches = Boolean(
      publication.status === "current" && potentialHistoryEndpoint && potentialHistoryTarget && source &&
      publication.graph.valid &&
      publication.graph.rootSource.normalizedSource === potentialHistoryTarget.sourceText &&
      outputPreviewGraphAuthorityFor(
        publication,
        source.uri!,
        publication.documentVersion!,
        potentialHistoryTarget.sourceText
      ) &&
      graphDependencyIdentityFor(publication.graph) === potentialHistoryEndpoint.endpoint.graph.dependencyIdentity &&
      graphDependencyIdentityFor(publication.graph) === potentialHistoryTarget.graph.dependencyIdentity &&
      historyPublicationOutputMatches
    );
    const currentAwaitingHistoryPublicationMatches = Boolean(
      publication.status === "current" && awaitingHistoryProjection && awaitingHistoryEndpoint &&
      awaitingHistoryTarget && awaitingHistoryEndpointMatchesSource && source &&
      publication.hostDocumentUri === awaitingHistoryProjection.record.evidence.rootUri &&
      publication.hostDocumentUri === source.uri &&
      publication.documentVersion === awaitingHistoryProjection.expectedDocumentVersion &&
      publication.graph.valid &&
      publication.graph.rootSource.normalizedSource === awaitingHistoryTarget.sourceText &&
      outputPreviewGraphAuthorityFor(
        publication,
        source.uri!,
        awaitingHistoryProjection.expectedDocumentVersion,
        awaitingHistoryTarget.sourceText
      ) &&
      graphDependencyIdentityFor(publication.graph) === awaitingHistoryProjection.graph.dependencyIdentity &&
      graphDependencyIdentityFor(publication.graph) === awaitingHistoryTarget.graph.dependencyIdentity &&
      historyPublicationOutputMatches
    );
    if (potentialHistoryEndpoint && publication.status === "current" && !currentHistoryPublicationMatches) {
      clearPlaceHistory();
    }
    const awaitingHistoryPublicationMatches = Boolean(
      publication.status === "building" && awaitingHistoryProjection && awaitingHistoryEndpointMatchesSource &&
      source && publication.hostDocumentUri === awaitingHistoryProjection.record.evidence.rootUri &&
      publication.hostDocumentUri === source.uri &&
      publication.documentVersion === awaitingHistoryProjection.expectedDocumentVersion
    ) || currentAwaitingHistoryPublicationMatches;
    if (awaitingHistoryProjection && awaitingHistoryEndpointMatchesSource && source &&
        publication.hostDocumentUri === source.uri &&
        publication.documentVersion !== null &&
        publication.documentVersion >= awaitingHistoryProjection.expectedDocumentVersion &&
        !awaitingHistoryPublicationMatches) {
      clearPlaceHistory();
    }
    const potentialHistoryPublication = potentialHistoryEndpoint && (
      publication.status === "building" || currentHistoryPublicationMatches
    ) ? potentialHistoryEndpoint : null;
    if (potentialHistoryPublication && source && publication.documentVersion !== null) {
      const { record, side, endpoint } = potentialHistoryPublication;
      setPlaceHistoryProjectionCurrent({
        record,
        sourceSide: side,
        stage: "awaiting-source",
        expectedDocumentVersion: publication.documentVersion,
        sourceText: endpoint.sourceText,
        compiledDocument: endpoint.compiledDocument,
        candidates: endpoint.candidates,
        outputKey: endpoint.outputKey,
        outputIdentity: endpoint.outputIdentity,
        plan: endpoint.plan,
        graph: endpoint.graph
      });
    }
    const pendingGraphBuild = pendingPlacement?.phase === "commit-pending" &&
      publication.hostDocumentUri === pendingPlacement.documentUri &&
      (publication.documentVersion === pendingPlacement.expectedDocumentVersion || publication.documentVersion === null) &&
      (publication.status === "building" || publication.status === "invalidated");
    if (pendingGraphBuild) {
      graphSequenceRef.current = sequence;
      graphContextRef.current = null;
      setGraphContext(null);
      setAwaitingSource(true);
      setGraphError(null);
      invalidateAuthority(true);
      return;
    }
    if (publication.status === "current" && (
      publication.graph.rootDocumentId !== publication.hostDocumentUri ||
      publication.graph.rootSource.documentId !== publication.hostDocumentUri
    )) {
      if (activeHistoryProjection && publication.hostDocumentUri === source?.uri) {
        graphSequenceRef.current = sequence;
        clearPlaceHistory();
        invalidateAuthority();
      }
      if (pendingPlacement?.phase === "commit-pending" &&
        publication.hostDocumentUri === pendingPlacement.documentUri &&
        publication.documentVersion === pendingPlacement.expectedDocumentVersion) {
        graphSequenceRef.current = sequence;
        setGraphError("The Output Preview graph does not match the committed Source document.");
        setAwaitingSource(false);
        invalidateAuthority();
      }
      return;
    }
    if (!source || graphAwaitsSource(source, publication)) {
      const matchingPendingRoot = pendingPlacement?.phase === "commit-pending" &&
        publication.hostDocumentUri === pendingPlacement.documentUri &&
        publication.documentVersion === pendingPlacement.expectedDocumentVersion;
      let preservePendingPlacement = Boolean(
        matchingPendingRoot &&
        (publication.status === "building" || publication.status === "invalidated")
      );
      if (matchingPendingRoot && pendingPlacement && publication.status === "current") {
        const authority = outputPreviewGraphAuthorityFor(
          publication,
          pendingPlacement.documentUri!,
          pendingPlacement.expectedDocumentVersion!,
          pendingPlacement.expectedSourceText!
        );
        const editing = outputPreviewSourceEditingFor(publication);
        const dependencyIdentity = graphDependencyIdentityFor(publication.graph);
        preservePendingPlacement = Boolean(
          authority &&
          editing &&
          dependencyIdentity !== null &&
          dependencyIdentity === pendingPlacement.graphDependencyIdentity &&
          outputPreviewCandidateForKey(
            outputPreviewCandidatesFor(pendingPlacement.expectedSourceText!, editing.compiled),
            pendingPlacement.outputKey
          )
        );
      }
      const preserveHistoryProjection = Boolean(
        potentialHistoryPublication ||
        awaitingHistoryPublicationMatches
      );
      const pending = pendingGraphRef.current;
      if (sequence > (pending?.outputPreview?.sequence ?? 0) &&
        (publication.documentVersion ?? 0) >= (pending?.documentVersion ?? 0)) {
        pendingGraphRef.current = publication;
      }
      if (source) {
        setAwaitingSource(true);
        graphContextRef.current = null;
        setGraphContext(null);
        setGraphError(null);
        invalidateAuthority(preservePendingPlacement, preserveHistoryProjection);
      } else if (
        pendingPlacement?.phase === "commit-pending" &&
        publication.status === "current" &&
        !preservePendingPlacement
      ) {
        invalidateAuthority();
      }
      return;
    }
    const expectedPendingRoot = pendingPlacement?.phase === "commit-pending" &&
      source.uri === pendingPlacement.documentUri &&
      source.version === pendingPlacement.expectedDocumentVersion &&
      normalizedSourceForDrag(source.text) === pendingPlacement.expectedSourceText;
    if (!source.requiresGraph || !source.uri ||
      (pendingGraphRef.current?.documentVersion ?? 0) > source.version ||
      (publication.documentVersion !== null && publication.documentVersion !== source.version)) return;
    if (publication.status === "unavailable" && publication.documentVersion === source.version) {
      currentGraphReadyRef.current = null;
      pendingAuthoritativeReadyRef.current = null;
      markCompilerFailure(source.uri, source.version, "The document compiler is unavailable for this Source revision.", false);
      return;
    }
    if (publication.status === "current" && publication.documentVersion === source.version &&
        publication.hostDocumentUri === source.uri && publication.graph.rootDocumentId === source.uri &&
        publication.graph.rootSource.documentId === source.uri) {
      currentGraphReadyRef.current = { uri: source.uri, version: source.version };
    }
    let next: OutputPreviewGraphContext | null = null;
    let error: string | null = null;
    let graphAuthorityForFailure: VscodeOutputPreviewGraphAuthority | null = null;
    let graphDiagnosticForFailure: OutputPreviewFailureDiagnostic | undefined;
    if (publication.status === "current") {
      const authority = outputPreviewGraphAuthorityFor(publication, source.uri, source.version, normalizedSourceForDrag(source.text));
      if (!authority) {
        if (expectedPendingRoot || activeHistoryProjection) {
          graphSequenceRef.current = sequence;
          setGraphError("The Output Preview graph does not match the committed Source document.");
          setAwaitingSource(false);
          clearPlaceHistory();
          invalidateAuthority();
        }
        return;
      }
      graphAuthorityForFailure = authority;
      const newest = graphRevisionsRef.current.get(source.uri) ?? 0;
      if (authority.graphRevision <= newest) return;
      graphRevisionsRef.current.set(source.uri, authority.graphRevision);
      const editing = outputPreviewSourceEditingFor(publication);
      if (publication.outputPreview?.error !== undefined) {
        const errorProvenance = publication.outputPreview.errorSourceProvenance;
        const provenanceDiagnostic = errorProvenance?.diagnostic;
        if (errorProvenance && errorProvenance.documentUri === source.uri &&
            errorProvenance.sourceRevision === authority.rootSourceRevision &&
            sameOutputPreviewGraphAuthority(errorProvenance.graphAuthority, authority) &&
            errorProvenance.graphAuthority.documentVersion === source.version &&
            errorProvenance.graphAuthority.hostDocumentUri === source.uri &&
            Number.isInteger(errorProvenance.range.from) && Number.isInteger(errorProvenance.range.to) &&
            errorProvenance.range.from >= 0 && errorProvenance.range.to > errorProvenance.range.from &&
            errorProvenance.range.to <= normalizedSourceForDrag(source.text).length &&
            errorProvenance.severity === "error" &&
            provenanceDiagnostic && provenanceDiagnostic.message === publication.outputPreview.error &&
            (provenanceDiagnostic.code !== undefined || provenanceDiagnostic.presentation !== undefined) &&
            outputPreviewSourceDiagnosticIdentityFor(
              errorProvenance.documentUri,
              errorProvenance.sourceRevision,
              { ...provenanceDiagnostic, severity: errorProvenance.severity }
            ) === errorProvenance.diagnosticIdentity) {
          const matchingDiagnostics = publication.graph.diagnostics.filter((diagnostic) => {
            const location = diagnostic.location;
            return (diagnostic.code !== undefined || diagnostic.presentation !== undefined) &&
              location.source.kind === "root-current" &&
              location.source.documentId === errorProvenance.documentUri &&
              location.source.sourceRevision === errorProvenance.sourceRevision &&
              location.range.from === errorProvenance.range.from &&
              location.range.to === errorProvenance.range.to &&
              outputPreviewSourceDiagnosticIdentityFor(
                errorProvenance.documentUri,
                errorProvenance.sourceRevision,
                { ...diagnostic, severity: errorProvenance.severity }
              ) === errorProvenance.diagnosticIdentity;
          });
          if (matchingDiagnostics.length === 1) {
            graphDiagnosticForFailure = { ...matchingDiagnostics[0], severity: errorProvenance.severity };
          } else if (matchingDiagnostics.length === 0) {
            graphDiagnosticForFailure = {
              severity: errorProvenance.severity,
              message: provenanceDiagnostic.message,
              ...(provenanceDiagnostic.code === undefined ? {} : { code: provenanceDiagnostic.code }),
              ...(provenanceDiagnostic.presentation === undefined ? {} : { presentation: provenanceDiagnostic.presentation }),
              location: {
                source: {
                  kind: "root-current",
                  documentId: errorProvenance.documentUri,
                  sourceRevision: errorProvenance.sourceRevision
                },
                range: { ...errorProvenance.range }
              }
            };
          }
        }
        error = publication.outputPreview.error;
      } else if (editing) {
        next = {
          authority,
          compiled: editing.compiled,
          dependencyIdentity: graphDependencyIdentityFor(publication.graph) ?? ""
        };
      } else {
        const firstGraphDiagnostic = publication.graph.diagnostics[0];
        graphDiagnosticForFailure = firstGraphDiagnostic
          ? { ...firstGraphDiagnostic, severity: "error" }
          : undefined;
        error = graphDiagnosticForFailure?.message ?? "";
      }
    } else if (publication.status !== "building") {
      error = "";
    }
    graphSequenceRef.current = sequence;
    const preservePendingPlacement = Boolean(
      expectedPendingRoot && pendingPlacement && publication.status === "current" && next &&
      pendingPlacement.graphDependencyIdentity !== null &&
      next.dependencyIdentity === pendingPlacement.graphDependencyIdentity &&
      outputPreviewCandidateForKey(
        outputPreviewCandidatesFor(source.text, next.compiled), pendingPlacement.outputKey
      )
    );
    const currentHistoryProjection = placeHistoryProjectionRef.current;
    const historySourceMatches = Boolean(
      currentHistoryProjection?.stage === "provisional" &&
      source.uri === currentHistoryProjection.record.evidence.rootUri &&
      source.version === currentHistoryProjection.expectedDocumentVersion &&
      currentHistoryProjection.sourceText === normalizedSourceForDrag(source.text)
    );
    let preserveHistoryProjection = false;
    if (confirmedHistoryEndpoint && (
      !next || !sameOutputPreviewGraphAuthority(next.authority, confirmedHistoryEndpoint.endpoint.graph.authority ?? undefined) ||
      next.dependencyIdentity !== confirmedHistoryEndpoint.endpoint.graph.dependencyIdentity
    )) clearPlaceHistory();
    if (historySourceMatches && currentHistoryProjection) {
      if (publication.status === "building" && publication.documentVersion === source.version) {
        preserveHistoryProjection = true;
      } else if (next && publication.status === "current") {
        const expectedEndpoint = currentHistoryProjection.record[currentHistoryProjection.sourceSide];
        const candidates = outputPreviewCandidatesFor(source.text, next.compiled);
        const candidate = outputPreviewCandidateForKey(candidates, currentHistoryProjection.outputKey);
        const identityMatches = Boolean(
          publication.graph.valid && candidate && candidate.kind === currentHistoryProjection.outputIdentity.kind &&
          candidate.output.id === currentHistoryProjection.outputIdentity.outputId &&
          candidate.output.layoutId === currentHistoryProjection.outputIdentity.layoutId &&
          next.dependencyIdentity === expectedEndpoint.graph.dependencyIdentity
        );
        if (identityMatches) {
          preserveHistoryProjection = true;
          setPlaceHistoryProjectionCurrent({
            ...currentHistoryProjection,
            compiledDocument: next.compiled,
            candidates,
            graph: { authority: next.authority, dependencyIdentity: next.dependencyIdentity }
          });
        } else {
          clearPlaceHistory();
        }
      } else if (publication.status !== "building") {
        clearPlaceHistory();
      }
    }
    if (preservePendingPlacement && pendingPlacement && next) {
      setPlaceDragPreviewCurrent({ ...pendingPlacement, graphAuthority: next.authority });
    }
    graphContextRef.current = next;
    setGraphContext(next);
    setGraphError(error);
    setAwaitingSource(false);
    invalidateAuthority(preservePendingPlacement, preserveHistoryProjection);
    const graphDiagnosticLocation = graphDiagnosticForFailure?.location;
    if (!next && error && graphDiagnosticForFailure && graphAuthorityForFailure &&
        graphDiagnosticLocation?.source.kind === "root-current" &&
        graphDiagnosticLocation.source.documentId === source.uri &&
        graphDiagnosticLocation.source.sourceRevision === graphAuthorityForFailure.rootSourceRevision &&
        Number.isInteger(graphDiagnosticLocation.range.from) && Number.isInteger(graphDiagnosticLocation.range.to) &&
        graphDiagnosticLocation.range.from >= 0 && graphDiagnosticLocation.range.to > graphDiagnosticLocation.range.from &&
        graphDiagnosticLocation.range.to <= normalizedSourceForDrag(source.text).length) {
      const range = graphDiagnosticLocation.range;
      setGraphDiagnosticLocation({
        documentUri: source.uri,
        sourceRevision: graphDiagnosticLocation.source.sourceRevision,
        range,
        diagnosticIdentity: outputPreviewSourceDiagnosticIdentityFor(
          source.uri,
          graphDiagnosticLocation.source.sourceRevision,
          graphDiagnosticForFailure
        ),
        graphAuthority: graphAuthorityForFailure
      });
    }
    const pendingReady = pendingAuthoritativeReadyRef.current;
    if (publication.status === "current" && pendingReady && source.uri === pendingReady.uri &&
        source.version === pendingReady.version &&
        currentGraphReadyRef.current?.uri === pendingReady.uri &&
        currentGraphReadyRef.current.version === pendingReady.version &&
        surfaceCompilerFailureRef.current?.documentVersion !== pendingReady.version) {
      pendingAuthoritativeReadyRef.current = null;
      api.postMessage({
        type: "webviewAuthoritativeDocumentReady",
        documentVersion: pendingReady.version,
        incarnationId: surfaceFeedbackIncarnationId
      });
    }
  }, [api, clearPlaceHistory, currentHistoryEndpointFor, invalidateAuthority, markCompilerFailure,
    setPlaceDragPreviewCurrent, setPlaceHistoryProjectionCurrent, surfaceFeedbackIncarnationId]);

  const evaluateOutputPlanSerially = useCallback((request: Parameters<typeof evaluateOutputPlan>[0]) => {
    const evaluation = outputPlanEvaluationTailRef.current.then(() => evaluateOutputPlan(request));
    outputPlanEvaluationTailRef.current = evaluation.then(() => undefined, () => undefined);
    return evaluation;
  }, []);

  const evaluateOutputPlanWithRust = useCallback((
    document: LastGoodDslDocument,
    output: Parameters<typeof evaluateOutputPlan>[0]["output"]
  ) => evaluateOutputPlanSerially({
    compiledDocument: document,
    output,
    evaluate: (elements, options) => evaluateElementsWithRust(elements, options, rustTransport.transport)
  }), [evaluateOutputPlanSerially, rustTransport]);

  const evaluateCandidate = useCallback((
    compiled: LastGoodDslDocument,
    candidate: OutputPreviewCandidate,
    context: OutputPreviewGraphContext | null
  ): Promise<OutputPlan> => {
    if (!context) return evaluateOutputPlanWithRust(compiled, candidate.output);
    if (graphContextRef.current !== context) return Promise.reject(new Error("The Output Preview graph changed during evaluation."));
    const requestId = nextPlanRequestIdRef.current++;
    return new Promise((resolve, reject) => {
      pendingGraphPlansRef.current.set(requestId, { authority: context.authority, candidate, resolve, reject });
      api.postMessage({ type: "outputPreviewPlanRequest", requestId, graphAuthority: context.authority, outputKey: candidate.key });
    });
  }, [api, evaluateOutputPlanWithRust]);

  const applyOpenSelection = useCallback((normalizedSourceOffset: number | null) => {
    const state = useCadDocumentStore.getState();
    const source = hostSourceRef.current;
    const context = graphContextRef.current;
    if (placeHistoryProjectionRef.current || (source && graphAwaitsSource(source, pendingGraphRef.current))) return;
    const compiled = context?.compiled ?? (!source?.requiresGraph ? localOutputCompilation(state) : null);
    if (!compiled) {
      pendingOpenRef.current = { normalizedSourceOffset };
      return;
    }
    const currentCandidates = context && source
      ? outputPreviewCandidatesFor(source.text, context.compiled)
      : outputPreviewCandidatesFor(state.sourceText, compiled);
    const selected = selectOutputPreviewCandidate({
      candidates: currentCandidates,
      cursorOffset: normalizedSourceOffset,
      existingKey: selectedOutputKeyRef.current
    });
    pendingOpenRef.current = null;
    updateSelectedOutputKey(selected?.key ?? null);
  }, [updateSelectedOutputKey]);

  useEffect(() => {
    selectedOutputKeyRef.current = selectedOutputKey;
  }, [selectedOutputKey]);

  useEffect(() => useCadDocumentStore.subscribe((state, previous) => {
    if (state.currentSourceRevision !== previous.currentSourceRevision) clearExplicitReveal();
  }), [clearExplicitReveal]);

  useLayoutEffect(() => {
    measureViewport();
    const element = viewportRef.current;
    if (!element) return undefined;
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measureViewport);
    observer?.observe(element);
    window.addEventListener("resize", measureViewport);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", measureViewport);
    };
  }, [measureViewport]);

  useEffect(() => {
    if (!sourceIsCurrent) return;
    if (pendingOpenRef.current !== null) {
      applyOpenSelection(pendingOpenRef.current.normalizedSourceOffset);
    }
  }, [applyOpenSelection, canonicalCandidates, sourceIsCurrent]);

  useEffect(() => {
    if (!sourceIsCurrent) return;
    const fallbackKey = canonicalCandidates[0]?.key ?? null;
    const currentKey = selectedOutputKeyRef.current;
    if (outputPreviewCandidateForKey(canonicalCandidates, currentKey) || currentKey === fallbackKey) return;
    updateSelectedOutputKey(fallbackKey);
  }, [canonicalCandidates, selectedOutputKey, sourceIsCurrent, updateSelectedOutputKey]);

  const canonicalSelectedCandidate = outputPreviewCandidateForKey(canonicalCandidates, selectedOutputKey);
  const selectedCandidate = placeDragPreview || placeHistoryProjection
    ? outputPreviewCandidateForKey(displayCandidates, selectedOutputKey)
    : canonicalSelectedCandidate;

  useEffect(() => {
    let cancelled = false;
    const generation = contextGenerationRef.current;
    if (!sourceIsCurrent) {
      return () => { cancelled = true; };
    }
    if (!canonicalSelectedCandidate) {
      const pending = placeDragPreviewRef.current;
      if (pending?.phase === "commit-pending" && !hostSourceRef.current?.requiresGraph) {
        outputPreviewPlaceCommitPendingRef.current = null;
        setPlaceDragPreviewCurrent(null);
      }
      return () => { cancelled = true; };
    }
    const candidate = canonicalSelectedCandidate;
    void evaluateCandidate(canonicalCompiledDocument, candidate, graphContext).then((plan) => {
      if (cancelled || generation !== contextGenerationRef.current) return;
      const pending = placeDragPreviewRef.current;
      if (
        plan.kind !== candidate.kind ||
        plan.outputId !== candidate.output.id ||
        plan.layoutId !== candidate.output.layoutId ||
        plan.rustPayload.kind !== candidate.kind
      ) throw new Error("The Output Preview plan does not match the current output.");
      const currentSource = hostSourceRef.current;
      const exactPendingSource = pending?.phase === "commit-pending" &&
        pending.outputKey === candidate.key &&
        currentSource !== null &&
        currentSource?.version === pending.expectedDocumentVersion &&
        currentSource.uri === pending.documentUri &&
        normalizedSourceForDrag(currentSource.text) === pending.expectedSourceText &&
        latestHostDocumentVersionRef.current === pending.expectedDocumentVersion;
      const exactPendingAuthority = exactPendingSource && (pending.graphAuthority === null
        ? !graphContextRef.current
        : Boolean(graphContextRef.current &&
          sameOutputPreviewGraphAuthority(graphContextRef.current.authority, pending.graphAuthority) &&
          graphContextRef.current.dependencyIdentity === pending.graphDependencyIdentity));
      if (exactPendingAuthority && pending?.phase === "commit-pending" && currentSource &&
          pending.coordinatePatches && pending.afterCoordinates && pending.documentUri &&
          pending.expectedSourceText && pending.expectedDocumentVersion === currentSource.version &&
          canonicalSelectedCandidate && canonicalSelectedCandidate.key === pending.outputKey &&
          plan.placements.filter((placement) => placement.id === pending.proof.placeId).length === 1 &&
          pending.basePlan.placements.filter((placement) => placement.id === pending.proof.placeId).length === 1 &&
          plan.placements.find((placement) => placement.id === pending.proof.placeId)?.at.x === pending.afterCoordinates.x &&
          plan.placements.find((placement) => placement.id === pending.proof.placeId)?.at.y === pending.afterCoordinates.y &&
          pending.basePlan.placements.find((placement) => placement.id === pending.proof.placeId)?.at.x === pending.proof.x.literal &&
          pending.basePlan.placements.find((placement) => placement.id === pending.proof.placeId)?.at.y === pending.proof.y.literal) {
        const afterGraphContext = graphContextRef.current;
        const outputIdentity: OutputPreviewPlaceHistoryOutputIdentity = {
          kind: candidate.kind,
          outputId: candidate.output.id,
          layoutId: candidate.output.layoutId
        };
        const beforeGraph: OutputPreviewPlaceHistoryGraphIdentity = {
          authority: pending.originalGraphAuthority,
          dependencyIdentity: pending.graphDependencyIdentity
        };
        const afterGraph: OutputPreviewPlaceHistoryGraphIdentity = {
          authority: afterGraphContext?.authority ?? null,
          dependencyIdentity: afterGraphContext?.dependencyIdentity ?? null
        };
        const evidence: OutputPreviewPlaceHistoryEvidence = {
          rootUri: pending.documentUri,
          beforeSource: pending.proof.normalizedSourceSnapshot,
          afterSource: normalizedSourceForDrag(pending.expectedSourceText),
          beforeDocumentVersion: pending.proof.documentVersion,
          afterDocumentVersion: pending.expectedDocumentVersion,
          proof: pending.proof,
          patches: pending.coordinatePatches,
          beforeCoordinates: { x: pending.proof.x.literal, y: pending.proof.y.literal },
          afterCoordinates: { ...pending.afterCoordinates },
          outputKey: candidate.key,
          outputIdentity,
          beforeGraph,
          afterGraph
        };
        const afterCandidates = outputPreviewCandidatesFor(currentSource.text, canonicalCompiledDocument);
        const beforeIdentityMatches = pending.basePlan.kind === outputIdentity.kind &&
          pending.basePlan.outputId === outputIdentity.outputId && pending.basePlan.layoutId === outputIdentity.layoutId;
        const afterIdentityMatches = plan.kind === outputIdentity.kind && plan.outputId === outputIdentity.outputId &&
          plan.layoutId === outputIdentity.layoutId &&
          (() => {
            const confirmedCandidate = outputPreviewCandidateForKey(afterCandidates, candidate.key);
            return confirmedCandidate?.kind === candidate.kind &&
              confirmedCandidate.output.id === candidate.output.id &&
              confirmedCandidate.output.layoutId === candidate.output.layoutId;
          })();
        if (beforeIdentityMatches && afterIdentityMatches && outputPreviewPlaceHistoryEvidenceIsValid(evidence)) {
          const endpoint = (
            sourceText: string,
            documentVersion: number,
            graph: OutputPreviewPlaceHistoryGraphIdentity,
            endpointPlan: OutputPlan,
            compiledDocument: LastGoodDslDocument,
            candidates: readonly OutputPreviewCandidate[]
          ): OutputPreviewPlaceHistoryEndpoint => ({
            sourceText,
            documentVersion,
            graph,
            plan: endpointPlan,
            compiledDocument,
            candidates,
            outputKey: candidate.key,
            outputIdentity
          });
          placeHistoryRef.current = [...placeHistoryRef.current, {
            evidence,
            before: endpoint(
              evidence.beforeSource,
              evidence.beforeDocumentVersion,
              beforeGraph,
              pending.basePlan,
              pending.compiledDocument,
              pending.candidates
            ),
            after: endpoint(
              evidence.afterSource,
              evidence.afterDocumentVersion,
              afterGraph,
              plan,
              canonicalCompiledDocument,
              afterCandidates
            )
          }].slice(-OUTPUT_PREVIEW_PLACE_HISTORY_LIMIT);
        }
      }
      if (pending?.phase === "commit-pending") {
        if (!exactPendingAuthority) fittedSelectionTokenRef.current = null;
        outputPreviewPlaceCommitPendingRef.current = null;
        setPlaceDragPreviewCurrent(null);
      }
      const historyProjection = placeHistoryProjectionRef.current;
      if (historyProjection?.stage === "provisional" && currentSource &&
          currentSource.uri === historyProjection.record.evidence.rootUri &&
          currentSource.version === historyProjection.expectedDocumentVersion &&
          normalizedSourceForDrag(currentSource.text) === historyProjection.sourceText &&
          candidate.key === historyProjection.outputKey &&
          candidate.kind === historyProjection.outputIdentity.kind &&
          candidate.output.id === historyProjection.outputIdentity.outputId &&
          candidate.output.layoutId === historyProjection.outputIdentity.layoutId &&
          (historyProjection.graph.authority === null
            ? !currentSource.requiresGraph && graphContextRef.current === null
            : Boolean(graphContextRef.current &&
              sameOutputPreviewGraphAuthority(graphContextRef.current.authority, historyProjection.graph.authority) &&
              graphContextRef.current.dependencyIdentity === historyProjection.graph.dependencyIdentity))) {
        const currentGraphIdentity: OutputPreviewPlaceHistoryGraphIdentity = {
          authority: graphContextRef.current?.authority ?? null,
          dependencyIdentity: graphContextRef.current?.dependencyIdentity ?? null
        };
        const rebaseEndpoint = (record: OutputPreviewPlaceHistoryRecord): OutputPreviewPlaceHistoryRecord => {
          if (record.evidence.rootUri !== currentSource.uri) return record;
          const rebaseSide = (endpoint: OutputPreviewPlaceHistoryEndpoint): OutputPreviewPlaceHistoryEndpoint =>
            endpoint.sourceText !== historyProjection.sourceText || endpoint.outputKey !== candidate.key ||
              endpoint.outputIdentity.kind !== candidate.kind || endpoint.outputIdentity.outputId !== candidate.output.id ||
              endpoint.outputIdentity.layoutId !== candidate.output.layoutId ||
              endpoint.graph.dependencyIdentity !== currentGraphIdentity.dependencyIdentity
              ? endpoint
              : {
                  ...endpoint,
                  documentVersion: currentSource.version,
                  graph: currentGraphIdentity,
                  plan,
                  compiledDocument: canonicalCompiledDocument,
                  candidates: canonicalCandidates
                };
          return { ...record, before: rebaseSide(record.before), after: rebaseSide(record.after) };
        };
        placeHistoryRef.current = placeHistoryRef.current.map(rebaseEndpoint);
        setPlaceHistoryProjectionCurrent(null);
      }
      setEvaluationState({
        outputKey: candidate.key,
        sourceRevision: currentSourceRevision,
        plan,
        evaluating: false,
        error: null
      });
    }).catch((error: unknown) => {
      if (cancelled || generation !== contextGenerationRef.current) return;
      if (placeDragPreviewRef.current?.phase === "commit-pending") {
        outputPreviewPlaceCommitPendingRef.current = null;
        setPlaceDragPreviewCurrent(null);
        clearPlaceHistory();
      } else if (placeHistoryProjectionRef.current?.stage === "provisional") {
        clearPlaceHistory();
      }
      setEvaluationState({
        outputKey: candidate.key,
        sourceRevision: currentSourceRevision,
        plan: null,
        evaluating: false,
        error: error instanceof Error ? error.message : String(error)
      });
    });
    return () => { cancelled = true; };
  }, [bindingIssueDiagnostics, canonicalCandidates, canonicalCompiledDocument, canonicalSelectedCandidate, currentSourceRevision,
    diagnostics, evaluateCandidate, graphContext, sourceIsCurrent, clearPlaceHistory, setPlaceDragPreviewCurrent,
    setPlaceHistoryProjectionCurrent]);

  const activePlan = sourceIsCurrent
    && evaluationState.sourceRevision === currentSourceRevision
    && canonicalSelectedCandidate
    && evaluationState.outputKey === canonicalSelectedCandidate.key
    ? evaluationState.plan
    : null;

  const previewFont = useLocalLabelFont(activePlan?.rustPayload.labelFont);
  const previewFontReady = !activePlan?.rustPayload.labelFont || previewFont?.ready === true;
  const previewFontFamily = previewFont?.ready ? previewFont.family : undefined;
  const exportablePlan = previewFontReady && !placeDragPreview && !placeHistoryProjection
    && activePlan
    && !activePlan.empty
    && evaluationState.sourceRevision === currentSourceRevision
    && canonicalSelectedCandidate
    && activePlan.outputId === canonicalSelectedCandidate.output.id
    && activePlan.rustPayload.kind === activePlan.kind
    ? activePlan
    : null;

  const exportProposal = useMemo(() => ({
    documentVersion: hostSource?.version ?? null,
    graphAuthority,
    outputKey: exportablePlan && canonicalSelectedCandidate ? canonicalSelectedCandidate.key : null,
    format: exportablePlan?.kind === "print" ? "pdf" as const : exportablePlan?.kind === "svg" ? "svg" as const : null,
    generation: authoritativeContextGeneration
  }), [authoritativeContextGeneration, canonicalSelectedCandidate, exportablePlan, graphAuthority, hostSource?.version]);
  const proposalRef = useRef<{ candidate: typeof exportProposal; id: number } | null>(null);
  const nextProposalId = useRef(1);
  type ObservedExportState = Extract<ExtensionToVscodeMessage, { type: "outputPreviewExportState" }> & {
    candidate?: typeof exportProposal;
  };
  const hostExportStateRef = useRef<ObservedExportState | null>(null);
  const [hostExportState, setHostExportState] = useState<ObservedExportState | null>(null);

  useLayoutEffect(() => {
    const onExportState = ({ data }: MessageEvent<ExtensionToVscodeMessage>) => {
      if (data.type !== "outputPreviewExportState" || data.incarnationId !== surfaceFeedbackIncarnationId ||
          !Number.isSafeInteger(data.sequence)) return;
      const proposal = proposalRef.current;
      const candidate = proposal && proposal.id === data.acceptedProposalId ? proposal.candidate : undefined;
      if (hostExportStateRef.current && hostExportStateRef.current.sequence >= data.sequence) return;
      const current = { ...data, candidate };
      hostExportStateRef.current = current;
      setHostExportState(current);
    };
    window.addEventListener("message", onExportState);
    return () => window.removeEventListener("message", onExportState);
  }, [surfaceFeedbackIncarnationId]);

  useLayoutEffect(() => {
    const id = nextProposalId.current++;
    proposalRef.current = { candidate: exportProposal, id };
    api.postMessage({
      type: "outputPreviewExportAvailability",
      documentVersion: exportProposal.documentVersion,
      graphAuthority: exportProposal.graphAuthority,
      outputKey: exportProposal.outputKey,
      format: exportProposal.format,
      incarnationId: surfaceFeedbackIncarnationId,
      proposalId: id
    });
  }, [api, exportProposal, surfaceFeedbackIncarnationId]);

  const matchingExportState = hostExportState?.documentVersion === exportProposal.documentVersion
    ? hostExportState : null;
  const dirtyExportSource = matchingExportState?.dirty === true;
  const exportGrant = matchingExportState && !matchingExportState.dirty &&
    matchingExportState.candidate === exportProposal ? matchingExportState : null;
  const exportSourceValidity = matchingExportState?.sourceValidity;
  const exportDisabledReason = dirtyExportSource
    ? webviewPresentationTextFor(webviewPresentation, "output.ribbon.saveSource", "Save the Source before exporting.")
    : exportSourceValidity === "error"
      ? webviewPresentationTextFor(webviewPresentation, "output.ribbon.fixSourceErrors", "Fix Source errors before exporting.")
      : exportSourceValidity === "pending"
        ? webviewPresentationTextFor(webviewPresentation, "output.ribbon.checkingSource", "Checking the Source for export…")
        : exportSourceValidity === "unavailable"
          ? webviewPresentationTextFor(webviewPresentation, "output.ribbon.sourceValidityUnavailable", "The current Source could not be verified for export.")
          : "";

  const requestCurrentExport = useCallback((expectedGrant?: Extract<ExtensionToVscodeMessage, { type: "outputPreviewExport" }>): boolean => {
    const documentVersion = latestHostDocumentVersionRef.current;
    // The command can follow the grant on the message channel before React
    // paints it. Validate the received identity, not the timing of that paint.
    const current = hostExportStateRef.current;
    const grant = current && !current.dirty && current.documentVersion === documentVersion &&
      current.candidate === exportProposal ? current : null;
    if (expectedGrant && (expectedGrant.incarnationId !== surfaceFeedbackIncarnationId ||
        expectedGrant.exportStateSequence !== grant?.sequence)) return false;
    if (placeDragPreviewRef.current || placeHistoryProjectionRef.current || !exportablePlan || !canonicalSelectedCandidate || documentVersion === null || pendingExportRequestId !== null || !grant) return false;
    const requestId = nextExportRequestIdRef.current;
    nextExportRequestIdRef.current += 1;
    setPendingExportRequestId(requestId);
    if (exportablePlan.kind === "print" && exportablePlan.rustPayload.kind === "print") {
      api.postMessage({
        type: "outputPreviewExportRequest",
        incarnationId: surfaceFeedbackIncarnationId,
        exportStateSequence: grant.sequence,
        requestId,
        documentVersion,
        outputKey: canonicalSelectedCandidate.key,
        outputName: exportablePlan.outputName,
        ...(graphAuthority ? { graphAuthority } : {}),
        format: "pdf",
        payload: exportablePlan.rustPayload
      });
      return true;
    }
    if (exportablePlan.kind === "svg" && exportablePlan.rustPayload.kind === "svg") {
      api.postMessage({
        type: "outputPreviewExportRequest",
        incarnationId: surfaceFeedbackIncarnationId,
        exportStateSequence: grant.sequence,
        requestId,
        documentVersion,
        outputKey: canonicalSelectedCandidate.key,
        outputName: exportablePlan.outputName,
        ...(graphAuthority ? { graphAuthority } : {}),
        format: "svg",
        payload: exportablePlan.rustPayload
      });
      return true;
    }
    setPendingExportRequestId(null);
    return false;
  }, [api, canonicalSelectedCandidate, exportablePlan, exportProposal, graphAuthority, pendingExportRequestId, surfaceFeedbackIncarnationId]);

  useLayoutEffect(() => {
    requestCurrentExportRef.current = requestCurrentExport;
  }, [requestCurrentExport]);

  useEffect(() => {
    latestPlanRef.current = activePlan;
    fitPlanRef.current = fitPlan;
  }, [activePlan, fitPlan]);

  const handleRevealRequest = useCallback((message: VscodeOutputPreviewRevealRequest): void => {
    const state = useCadDocumentStore.getState();
    const context = graphContextRef.current;
    const hostSource = hostSourceRef.current;
    const authority = context?.authority;
    const sourceRevision = authority?.rootSourceRevision ?? state.currentSourceRevision;
    const graphAction = authority ? { graphAuthority: authority } : {};
    const generation = ++revealGenerationRef.current;
    const fail = (reason: Extract<VscodeOutputPreviewRevealResult, { status: "failed" }>["reason"]): void => {
      pendingRevealResponseRef.current = {
        type: "outputPreviewRevealResult",
        requestId: message.requestId,
        documentVersion: message.documentVersion,
        ...graphAction,
        status: "failed",
        reason
      };
      setRevealState({
        status: "failed",
        requestId: message.requestId,
        documentVersion: message.documentVersion,
        sourceRevision,
        reason
      });
    };

    if (placeHistoryProjectionRef.current || latestHostDocumentVersionRef.current !== message.documentVersion) {
      fail("stale");
      return;
    }
    if (hostSource && graphAwaitsSource(hostSource, pendingGraphRef.current)) {
      fail("stale");
      return;
    }
    if (!sameOutputPreviewGraphAuthority(authority, message.graphAuthority)) {
      fail("stale");
      return;
    }
    const compiled = context?.compiled ?? (!hostSource?.requiresGraph ? localOutputCompilation(state) : null);
    if (!compiled) {
      fail("current-target-unavailable");
      return;
    }

    const normalizedSource = normalizedSourceForDrag(context && hostSource ? hostSource.text : state.sourceText);
    if (!Number.isInteger(message.normalizedSourceOffset) || message.normalizedSourceOffset < 0 || message.normalizedSourceOffset > normalizedSource.length) {
      fail("current-target-unavailable");
      return;
    }
    if (!compiled.document || !compiled.statementMap) {
      fail("current-target-unavailable");
      return;
    }

    let target: OutputPreviewRevealTarget | undefined = message.runtimeTarget;
    if (!context) {
      const sourceTarget = queryDslOutputPreviewRevealSourceTarget({
        source: { normalizedSource, sourceRevision },
        compiled,
        position: message.normalizedSourceOffset
      });
      if (sourceTarget.status === "resolved") {
        if (sourceTarget.target.kind === "group" || sourceTarget.target.kind === "geometry" || sourceTarget.target.kind === "semantic" || sourceTarget.target.kind==="geometrySet") {
          const runtimeTarget = projectDslOutputPreviewRevealRuntimeTarget({
            target: sourceTarget.target,
            compiled,
            moduleGeometryRuntime: compiled.moduleGeometryRuntime,
            elements: compiled.document.elements
          });
          if (runtimeTarget.status === "resolved") target = runtimeTarget.target as DslOutputPreviewRevealRuntimeTarget;
        } else {
          target = sourceTarget.target;
        }
      }
    }
    if (!target) {
      fail("current-target-unavailable");
      return;
    }
    const revealTarget = target;

    const candidates = outputPreviewCandidatesFor(normalizedSource, compiled);
    pendingRevealResponseRef.current = null;
    setRevealState({
      status: "pending",
      requestId: message.requestId,
      documentVersion: message.documentVersion,
      sourceRevision
    });

    const evaluateCandidates = async (): Promise<OutputPlan[]> => {
      const plans: OutputPlan[] = [];
      for (const candidate of candidates) {
        plans.push(await evaluateCandidate(compiled, candidate, context));
      }
      return plans;
    };
    const revealIsCurrent = (): boolean => {
      const current = useCadDocumentStore.getState();
      return generation === revealGenerationRef.current &&
        latestHostDocumentVersionRef.current === message.documentVersion &&
        (context ? graphContextRef.current === context : (
          current.currentSourceRevision === sourceRevision &&
          localOutputCompilation(current) === compiled
        ));
    };
    void evaluateCandidates().then((plans) => {
      if (!revealIsCurrent()) return;
      const resolved = resolveOutputPreviewReveal({
        target: revealTarget,
        elements: compiled.document!.elements,
        plans,
        selectedOutputKey: selectedOutputKeyRef.current
      });
      if (resolved.status === "failed") {
        pendingRevealResponseRef.current = {
          type: "outputPreviewRevealResult",
          requestId: message.requestId,
          documentVersion: message.documentVersion,
          ...graphAction,
          status: "failed",
          reason: "no-containing-output"
        };
        setRevealState({
          status: "failed",
          requestId: message.requestId,
          documentVersion: message.documentVersion,
          sourceRevision,
          reason: "no-containing-output"
        });
        return;
      }

      preserveViewportForSelectionRef.current = resolved.outputKey;
      applyRevealViewportFit(resolved.highlightedDrawables);
      if (selectedOutputKeyRef.current !== resolved.outputKey) updateSelectedOutputKey(resolved.outputKey, true);
      setEvaluationState({
        outputKey: resolved.outputKey,
        sourceRevision,
        plan: resolved.plan,
        evaluating: false,
        error: null
      });
      pendingRevealResponseRef.current = {
        type: "outputPreviewRevealResult",
        requestId: message.requestId,
        documentVersion: message.documentVersion,
        ...graphAction,
        status: "resolved",
        outputKey: resolved.outputKey
      };
      setRevealState({
        status: "resolved",
        requestId: message.requestId,
        documentVersion: message.documentVersion,
        sourceRevision,
        outputKey: resolved.outputKey,
        plan: resolved.plan,
        highlightedDrawables: resolved.highlightedDrawables
      });
    }).catch(() => {
      if (revealIsCurrent()) fail("evaluation-failed");
    });
  }, [applyRevealViewportFit, evaluateCandidate, updateSelectedOutputKey]);

  useLayoutEffect(() => {
    const response = pendingRevealResponseRef.current;
    if (!response || revealState.status === "idle" || revealState.requestId !== response.requestId) return;
    pendingRevealResponseRef.current = null;
    api.postMessage(response);
  }, [api, revealState]);

  useLayoutEffect(() => {
    if (
      !sourceIsCurrent ||
      revealState.status !== "resolved" ||
      revealState.sourceRevision !== currentSourceRevision ||
      revealState.outputKey !== selectedOutputKey
    ) return;
    applyRevealViewportFit(revealState.highlightedDrawables);
  }, [applyRevealViewportFit, currentSourceRevision, revealState, selectedOutputKey, sourceIsCurrent, viewportSize]);

  useLayoutEffect(() => {
    if (!sourceIsCurrent || placeDragPreview || placeHistoryProjection) return;
    const plan = activePlan;
    if (!plan) return;
    const identity = `${plan.kind}:${plan.outputId}`;
    const fitToken = `${selectionGenerationRef.current}:${identity}`;
    if (preserveViewportForSelectionRef.current === selectedOutputKey) {
      preserveViewportForSelectionRef.current = null;
      fittedSelectionTokenRef.current = fitToken;
      return;
    }
    if (fittedSelectionTokenRef.current === fitToken) return;
    if (fitPlan(plan)) fittedSelectionTokenRef.current = fitToken;
  }, [activePlan, fitPlan, placeDragPreview, placeHistoryProjection, sourceIsCurrent, selectedOutputKey]);

  useEffect(() => {
    const refreshCanvasTheme = () => setCanvasTheme(readVSCodeCanvasTheme());
    refreshCanvasTheme();
    const onMessage = (event: MessageEvent<ExtensionToVscodeMessage>) => {
      const message = event.data;
      if (rustTransport.handleMessage(message)) return;
      if (message.type === "surfaceFeedbackIncarnationChallenge") {
        api.postMessage({
          type: "surfaceFeedbackIncarnationAcknowledgement",
          challengeId: message.challengeId,
          incarnationId: surfaceFeedbackIncarnationId
        });
        return;
      }
      if (message.type === "surfaceCompilerFailure") {
        if (message.surface !== "outputPreview" || message.incarnationId !== surfaceFeedbackIncarnationId) return;
        markCompilerFailure(message.documentUri, message.documentVersion, message.message, false);
        return;
      }
      if (message.type === "canvasThemeChanged") {
        refreshCanvasTheme();
        return;
      }
      if (message.type === "outputPreviewOpen") {
        if (latestHostDocumentVersionRef.current !== message.documentVersion || placeHistoryProjectionRef.current) return;
        clearExplicitReveal();
        applyOpenSelection(message.normalizedSourceOffset);
        return;
      }
      if (message.type === "outputPreviewFit") {
        fitPlanRef.current(latestPlanRef.current);
        return;
      }
      if (message.type === "outputPreviewResetView") {
        setViewport(resetOutputPreviewViewport());
        return;
      }
      if (message.type === "outputPreviewClearFocus") {
        clearExplicitReveal();
        setClearPlaceInteractionKey((current) => current + 1);
        return;
      }
      if (message.type === "outputPreviewReveal") {
        handleRevealRequest(message);
        return;
      }
      if (message.type === "outputPreviewExport") {
        requestCurrentExportRef.current(message);
        return;
      }
      if (message.type === "outputPreviewExportResult") {
        setPendingExportRequestId((current) => current === message.requestId ? null : current);
        return;
      }
      if (message.type === "outputPreviewPlanResult") {
        const pending = pendingGraphPlansRef.current.get(message.requestId);
        if (!pending || !sameOutputPreviewGraphAuthority(message.graphAuthority, pending.authority)) return;
        pendingGraphPlansRef.current.delete(message.requestId);
        if ("error" in message) {
          pending.reject(new Error(message.error));
        } else if (
          message.plan.kind === pending.candidate.kind &&
          message.plan.outputId === pending.candidate.output.id &&
          message.plan.layoutId === pending.candidate.output.layoutId &&
          message.plan.rustPayload.kind === pending.candidate.kind
        ) {
          pending.resolve(message.plan);
        } else {
          pending.reject(new Error("The Output Preview plan does not match the current output."));
        }
        return;
      }
      if (message.type === "multiDocumentGraphPublication") {
        receiveGraphPublication(message);
        return;
      }
      if (message.type === "replaceTextDocument" || message.type === "commitText") {
        const previous = hostSourceRef.current;
        const uri = message.hostDocumentUri ?? (message.type === "commitText" ? previous?.uri ?? "" : "");
        const sameRoot = previous?.uri === uri;
        const pendingPlacement = placeDragPreviewRef.current;
        const currentFailure = surfaceCompilerFailureRef.current;
        if (previous && message.type === "commitText" && !sameRoot) return;
        if (previous && sameRoot && message.documentVersion < previous.version) return;
        if (currentFailure && currentFailure.documentUri === uri && currentFailure.documentVersion === message.documentVersion) {
          const failedSource: OutputPreviewHostSource = {
            uri,
            version: message.documentVersion,
            text: message.sourceText,
            requiresGraph: true
          };
          hostSourceRef.current = failedSource;
          setHostSource(failedSource);
          latestHostDocumentVersionRef.current = message.documentVersion;
          setAwaitingSource(false);
          pendingAuthoritativeReadyRef.current = null;
          currentGraphReadyRef.current = null;
          return;
        }
        if (currentFailure && (currentFailure.documentUri !== uri || currentFailure.documentVersion < message.documentVersion)) {
          surfaceCompilerFailureRef.current = null;
          setSurfaceCompilerFailure(null);
        }
        if (previous && sameRoot && previous.version === message.documentVersion) {
          if (previous.text === message.sourceText) {
            const expectedCommitReplay = pendingPlacement?.phase === "commit-pending" &&
              previous.uri === pendingPlacement.documentUri &&
              previous.version === pendingPlacement.expectedDocumentVersion &&
              normalizedSourceForDrag(previous.text) === pendingPlacement.expectedSourceText &&
              uri === pendingPlacement.documentUri &&
              message.documentVersion === pendingPlacement.expectedDocumentVersion &&
              normalizedSourceForDrag(message.sourceText) === pendingPlacement.expectedSourceText;
            if (pendingPlacement?.phase === "commit-pending" && !expectedCommitReplay) {
              setPlaceDragPreviewCurrent(null);
              outputPreviewPlaceCommitPendingRef.current = null;
            }
            if (previous.requiresGraph) {
              pendingAuthoritativeReadyRef.current = uri ? { uri, version: message.documentVersion } : null;
              const currentGraph = currentGraphReadyRef.current;
              if (uri && currentGraph && currentGraph.uri === uri && currentGraph.version === message.documentVersion) {
                pendingAuthoritativeReadyRef.current = null;
                api.postMessage({
                  type: "webviewAuthoritativeDocumentReady",
                  documentVersion: message.documentVersion,
                  incarnationId: surfaceFeedbackIncarnationId
                });
              } else if (pendingGraphRef.current) {
                const pending = pendingGraphRef.current;
                pendingGraphRef.current = null;
                receiveGraphPublication(pending);
              }
            } else {
              const sourceRevision = standaloneSourceRevisionForAcknowledgement(previous, message.documentVersion);
              if (sourceRevision === null) return;
              api.postMessage({
                type: "webviewAuthoritativeDocumentReady",
                documentVersion: message.documentVersion,
                incarnationId: surfaceFeedbackIncarnationId,
                sourceRevision
              });
            }
          } else if (
            pendingPlacement?.phase === "commit-pending" &&
            sameRoot &&
            uri === pendingPlacement.documentUri
          ) {
            setAwaitingSource(true);
            graphContextRef.current = null;
            setGraphContext(null);
            setGraphError("The Output Preview Source does not match the pending place commit.");
            invalidateAuthority();
          }
          return;
        }
        let requiresGraph: boolean;
        try {
          requiresGraph = outputPreviewRequiresGraph(message.sourceText, message.namespaceTransition);
        } catch (error) {
          const details = error instanceof Error ? error.message : String(error);
          markCompilerFailure(uri, message.documentVersion, `Unexpected internal compiler failure: ${details}`, true, message.sourceText);
          return;
        }
        const matchingPlacementCommit = previous !== null && message.type === "commitText" && message.reason === "edit" &&
          pendingPlacement?.phase === "commit-pending" &&
          previous?.uri === pendingPlacement.documentUri &&
          previous.version === pendingPlacement.proof.documentVersion &&
          normalizedSourceForDrag(previous.text) === pendingPlacement.proof.normalizedSourceSnapshot &&
          uri === pendingPlacement.documentUri &&
          message.documentVersion === pendingPlacement.expectedDocumentVersion &&
          normalizedSourceForDrag(message.sourceText) === pendingPlacement.expectedSourceText;
        let historyProjectionForSource: OutputPreviewPlaceHistoryProjection | null = null;
        if (previous && message.type === "commitText" && (message.reason === "undo" || message.reason === "redo")) {
          const transition = matchOutputPreviewPlaceHistoryTransition({
            evidence: placeHistoryRef.current.map((record) => record.evidence),
            rootUri: uri,
            currentSource: normalizedSourceForDrag(previous.text),
            nextSource: normalizedSourceForDrag(message.sourceText),
            currentDocumentVersion: previous.version,
            nextDocumentVersion: message.documentVersion,
            reason: message.reason
          });
          const record = transition
            ? placeHistoryRef.current.find((candidate) => candidate.evidence === transition.evidence) ?? null
            : null;
          if (transition && record) {
            const currentSide: OutputPreviewPlaceHistorySide = transition.direction === "undo" ? "after" : "before";
            const targetSide: OutputPreviewPlaceHistorySide = currentSide === "before" ? "after" : "before";
            const currentEndpoint = record[currentSide];
            const targetEndpoint = record[targetSide];
            const awaitingHistorySource = placeHistoryProjectionRef.current?.stage === "awaiting-source"
              ? placeHistoryProjectionRef.current
              : null;
            const currentEndpointIsConfirmed = awaitingHistorySource
              ? awaitingHistorySource.expectedDocumentVersion === message.documentVersion &&
                awaitingHistorySource.sourceText === currentEndpoint.sourceText &&
                awaitingHistorySource.outputKey === currentEndpoint.outputKey &&
                awaitingHistorySource.plan === currentEndpoint.plan &&
                awaitingHistorySource.outputIdentity.kind === currentEndpoint.outputIdentity.kind &&
                awaitingHistorySource.outputIdentity.outputId === currentEndpoint.outputIdentity.outputId &&
                awaitingHistorySource.outputIdentity.layoutId === currentEndpoint.outputIdentity.layoutId &&
                awaitingHistorySource.graph.dependencyIdentity === currentEndpoint.graph.dependencyIdentity &&
                (awaitingHistorySource.graph.authority === null
                  ? currentEndpoint.graph.authority === null
                  : currentEndpoint.graph.authority !== null && sameOutputPreviewGraphAuthority(
                    awaitingHistorySource.graph.authority, currentEndpoint.graph.authority
                  ))
              : (() => {
                  const currentEndpointMatch = currentHistoryEndpointFor(previous, targetEndpoint.sourceText);
                  return currentEndpointMatch?.record === record && currentEndpointMatch.side === currentSide;
                })();
            const currentCandidate = outputPreviewCandidateForKey(currentEndpoint.candidates, selectedOutputKeyRef.current);
            const targetCandidate = outputPreviewCandidateForKey(targetEndpoint.candidates, record.evidence.outputKey);
            const planIdentityMatches = currentCandidate?.key === record.evidence.outputKey &&
              currentCandidate.kind === record.evidence.outputIdentity.kind &&
              currentCandidate.output.id === record.evidence.outputIdentity.outputId &&
              currentCandidate.output.layoutId === record.evidence.outputIdentity.layoutId &&
              targetCandidate?.kind === record.evidence.outputIdentity.kind &&
              targetCandidate.output.id === record.evidence.outputIdentity.outputId &&
              targetCandidate.output.layoutId === record.evidence.outputIdentity.layoutId &&
              currentEndpoint.plan.kind === record.evidence.outputIdentity.kind &&
              currentEndpoint.plan.outputId === record.evidence.outputIdentity.outputId &&
              currentEndpoint.plan.layoutId === record.evidence.outputIdentity.layoutId;
            const graphShapeMatches = (currentEndpoint.graph.authority !== null) === previous.requiresGraph &&
              (targetEndpoint.graph.authority !== null) === requiresGraph;
            let projectedPlan: OutputPlan | null = null;
            if (currentEndpointIsConfirmed && planIdentityMatches && graphShapeMatches &&
                currentEndpoint.sourceText === normalizedSourceForDrag(previous.text) &&
                currentEndpoint.documentVersion === previous.version &&
                selectedOutputKeyRef.current === record.evidence.outputKey &&
                targetEndpoint.sourceText === normalizedSourceForDrag(message.sourceText)) {
              try {
                projectedPlan = projectOutputPlanForPlaceTranslation({
                  acceptedPlan: currentEndpoint.plan,
                  placeId: record.evidence.proof.placeId,
                  delta: {
                    x: transition.toCoordinates.x - transition.fromCoordinates.x,
                    y: transition.toCoordinates.y - transition.fromCoordinates.y
                  }
                });
              } catch {
                projectedPlan = null;
              }
            }
            if (projectedPlan && projectedPlan.kind === record.evidence.outputIdentity.kind &&
                projectedPlan.outputId === record.evidence.outputIdentity.outputId &&
                projectedPlan.layoutId === record.evidence.outputIdentity.layoutId &&
                projectedPlan.placements.filter((placement) => placement.id === record.evidence.proof.placeId).length === 1 &&
                projectedPlan.placements.find((placement) => placement.id === record.evidence.proof.placeId)?.at.x === transition.toCoordinates.x &&
                projectedPlan.placements.find((placement) => placement.id === record.evidence.proof.placeId)?.at.y === transition.toCoordinates.y) {
              historyProjectionForSource = {
                record,
                sourceSide: targetSide,
                stage: "provisional",
                expectedDocumentVersion: message.documentVersion,
                sourceText: targetEndpoint.sourceText,
                compiledDocument: targetEndpoint.compiledDocument,
                candidates: targetEndpoint.candidates,
                outputKey: targetEndpoint.outputKey,
                outputIdentity: targetEndpoint.outputIdentity,
                plan: projectedPlan,
                graph: targetEndpoint.graph,
                transition
              };
            }
          }
          if (!historyProjectionForSource) clearPlaceHistory();
        } else if (!matchingPlacementCommit) {
          clearPlaceHistory();
        }
        const next = { uri, version: message.documentVersion, text: message.sourceText, requiresGraph };
        hostSourceRef.current = next;
        setHostSource(next);
        setAwaitingSource(graphAwaitsSource(next, pendingGraphRef.current));
        latestHostDocumentVersionRef.current = message.documentVersion;
        pendingAuthoritativeReadyRef.current = null;
        currentGraphReadyRef.current = null;
        pendingOpenRef.current = null;
        if (previous && !sameRoot) {
          if (uri) graphRevisionsRef.current.delete(uri);
          updateSelectedOutputKey(null);
        }
        graphContextRef.current = null;
        setGraphContext(null);
        setGraphError(null);
        if (historyProjectionForSource) setPlaceHistoryProjectionCurrent(historyProjectionForSource);
        invalidateAuthority(matchingPlacementCommit, historyProjectionForSource !== null);
        if (!next.requiresGraph) {
          try {
            if (message.type === "replaceTextDocument" || previous?.requiresGraph) {
              useCadDocumentStore.getState().replaceTextDocument(message.sourceText, {
                currentFilePath: null, dirtySinceSave: false, namespaceTransition: message.namespaceTransition
              });
            } else {
              useCadDocumentStore.getState().commitText(message.sourceText, "editor");
            }
          } catch (error) {
            const details = error instanceof Error ? error.message : String(error);
            markCompilerFailure(uri, message.documentVersion, `Unexpected internal compiler failure: ${details}`, true, message.sourceText);
            return;
          }
        }
        if (next.requiresGraph) {
          pendingAuthoritativeReadyRef.current = { uri, version: message.documentVersion };
        } else {
          const sourceRevision = standaloneSourceRevisionForAcknowledgement(next, message.documentVersion);
          if (sourceRevision === null) return;
          api.postMessage({
            type: "webviewAuthoritativeDocumentReady",
            documentVersion: message.documentVersion,
            incarnationId: surfaceFeedbackIncarnationId,
            sourceRevision
          });
        }
        const pending = pendingGraphRef.current;
        if (pending && (pending.hostDocumentUri !== uri || pending.documentVersion === null || pending.documentVersion <= next.version)) {
          pendingGraphRef.current = null;
          receiveGraphPublication(pending);
        }
      }
    };
    window.addEventListener("message", onMessage);
    api.postMessage({ type: "webviewReady", incarnationId: surfaceFeedbackIncarnationId });
    return () => {
      window.removeEventListener("message", onMessage);
      rejectPendingGraphPlans();
      rustTransport.dispose();
      placeHistoryRef.current = [];
      placeHistoryProjectionRef.current = null;
    };
  }, [api, applyOpenSelection, clearExplicitReveal, clearPlaceHistory, currentHistoryEndpointFor,
    handleRevealRequest, invalidateAuthority, markCompilerFailure, receiveGraphPublication, rejectPendingGraphPlans,
    rustTransport, setPlaceDragPreviewCurrent, setPlaceHistoryProjectionCurrent,
    surfaceFeedbackIncarnationId, updateSelectedOutputKey]);

  const handleWheel = (event: React.WheelEvent<HTMLDivElement>) => {
    event.preventDefault();
    const rect = event.currentTarget.getBoundingClientRect();
    setPointerClientPosition({ clientX: event.clientX, clientY: event.clientY });
    setViewport((current) => zoomOutputPreviewViewportAt(
      current,
      Math.pow(VIEWPORT_ZOOM_STEP, -event.deltaY / 100),
      {
        x: event.clientX - rect.left,
        y: event.clientY - rect.top,
        width: rect.width,
        height: rect.height
      }
    ));
  };

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    markReactPointerEvent(event);
    primaryGestureRef.current = null;
    if (event.button === 0) {
      primaryGestureRef.current = {
        pointerId: event.pointerId,
        startClientX: event.clientX,
        startClientY: event.clientY,
        startedOnBackground: isOutputPreviewViewportBackgroundTarget(event.currentTarget, event.target),
        moved: false,
        panOwned: spaceHeldRef.current || panRef.current !== null
      };
    }
    if (event.button === 0 && spaceHeldRef.current) {
      if (primaryGestureRef.current) primaryGestureRef.current.panOwned = true;
      event.preventDefault();
      setPointerClientPosition({ clientX: event.clientX, clientY: event.clientY });
      event.currentTarget.setPointerCapture?.(event.pointerId);
      panRef.current = {
        pointerId: event.pointerId,
        lastX: event.clientX,
        lastY: event.clientY,
        mode: "space-primary"
      };
      return;
    }
    if (event.button !== 1) return;
    event.preventDefault();
    setPointerClientPosition({ clientX: event.clientX, clientY: event.clientY });
    event.currentTarget.setPointerCapture?.(event.pointerId);
    panRef.current = { pointerId: event.pointerId, lastX: event.clientX, lastY: event.clientY, mode: "middle" };
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    markReactPointerEvent(event);
    setPointerClientPosition({ clientX: event.clientX, clientY: event.clientY });
    const primaryGesture = primaryGestureRef.current;
    if (primaryGesture?.pointerId === event.pointerId) {
      if ((event.buttons & 1) === 0) {
        primaryGestureRef.current = null;
      } else {
        const moved = Math.hypot(
          event.clientX - primaryGesture.startClientX,
          event.clientY - primaryGesture.startClientY
        ) >= OUTPUT_PREVIEW_PLACE_DRAG_THRESHOLD_PX;
        primaryGestureRef.current = {
          ...primaryGesture,
          moved: primaryGesture.moved || moved,
          panOwned: primaryGesture.panOwned || panRef.current?.pointerId === event.pointerId
        };
      }
    }
    const pan = panRef.current;
    if (!pan || pan.pointerId !== event.pointerId) return;
    if (pan.mode === "space-primary" && (event.buttons & 1) === 0) {
      stopPan(event);
      return;
    }
    setViewport((current) => panViewportByScreenDelta(
      current,
      event.clientX - pan.lastX,
      event.clientY - pan.lastY
    ));
    panRef.current = { ...pan, lastX: event.clientX, lastY: event.clientY };
  };

  const stopPan = (event: React.PointerEvent<HTMLDivElement>) => {
    markReactPointerEvent(event);
    setPointerClientPosition({ clientX: event.clientX, clientY: event.clientY });
    if (event.type === "pointercancel" || event.type === "lostpointercapture") {
      if (primaryGestureRef.current?.pointerId === event.pointerId) primaryGestureRef.current = null;
    }
    if (panRef.current?.pointerId === event.pointerId) panRef.current = null;
  };

  const handlePointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    const gesture = primaryGestureRef.current;
    const releaseMoved = gesture?.pointerId === event.pointerId && Math.hypot(
      event.clientX - gesture.startClientX,
      event.clientY - gesture.startClientY
    ) >= OUTPUT_PREVIEW_PLACE_DRAG_THRESHOLD_PX;
    const panOwned = gesture?.pointerId === event.pointerId && (
      gesture.panOwned || panRef.current?.pointerId === event.pointerId
    );
    stopPan(event);
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    primaryGestureRef.current = null;
    if (
      event.button !== 0 ||
      !gesture.startedOnBackground ||
      gesture.moved ||
      releaseMoved ||
      panOwned ||
      !isOutputPreviewViewportBackgroundTarget(event.currentTarget, event.target)
    ) return;
    clearExplicitReveal();
    setDismissPlaceInteractionKey((current) => current + 1);
  };

  const stopSpacePan = useCallback(() => {
    if (panRef.current?.mode !== "space-primary") return;
    const viewport = viewportRef.current;
    try {
      viewport?.releasePointerCapture(panRef.current.pointerId);
    } catch {
      // Pointer capture can already be gone after pointercancel/lostpointercapture.
    }
    panRef.current = null;
  }, []);

  const clearSpaceOwnership = useCallback(() => {
    spaceHeldRef.current = false;
    stopSpacePan();
  }, [stopSpacePan]);

  const handleViewportBlur = useCallback((event: ReactFocusEvent<HTMLDivElement>) => {
    const relatedTarget = event.relatedTarget;
    if (relatedTarget instanceof Node && event.currentTarget.contains(relatedTarget)) return;
    clearSpaceOwnership();
  }, [clearSpaceOwnership]);

  const handleViewportKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (
      (event.key !== " " && event.code !== "Space") ||
      !event.currentTarget.contains(document.activeElement)
    ) return;
    event.preventDefault();
    event.stopPropagation();
    spaceHeldRef.current = true;
  };

  useEffect(() => {
    const isSpaceKey = (event: KeyboardEvent): boolean => event.key === " " || event.code === "Space";
    const onKeyUp = (event: KeyboardEvent) => {
      if (isSpaceKey(event)) clearSpaceOwnership();
    };
    window.addEventListener("keyup", onKeyUp, { capture: true });
    window.addEventListener("blur", clearSpaceOwnership);
    return () => {
      window.removeEventListener("keyup", onKeyUp, { capture: true });
      window.removeEventListener("blur", clearSpaceOwnership);
      clearSpaceOwnership();
    };
  }, [clearSpaceOwnership]);

  const zoomViewportAtCenter = useCallback((zoomFactor: number) => {
    const size = latestViewportSizeRef.current;
    setViewport((current) => zoomOutputPreviewViewportAt(current, zoomFactor, {
      x: size.width / 2,
      y: size.height / 2,
      width: size.width,
      height: size.height
    }));
  }, []);

  const handlePointerLeave = (event: React.PointerEvent<HTMLDivElement>) => {
    markReactPointerEvent(event);
    if (primaryGestureRef.current?.pointerId === event.pointerId) primaryGestureRef.current = null;
    setPointerClientPosition(null);
  };

  useNativePointerBoundaryFallback({
    targetRef: viewportRef,
    handlers: {
      pointerdown: handlePointerDown,
      pointermove: handlePointerMove,
      pointerup: handlePointerUp,
      pointercancel: stopPan,
      lostpointercapture: stopPan,
      pointerleave: handlePointerLeave
    },
    reactHandledEvents: reactHandledPointerEvents,
    shouldFallback: outputPreviewPointerBoundaryFallbackShouldRun
  });

  const navigateToSourceRange = (range: { from: number; to: number } | null) => {
    const documentVersion = latestHostDocumentVersionRef.current;
    if (!range || documentVersion === null || placeDragPreviewRef.current || placeHistoryProjectionRef.current) return;
    api.postMessage({
      type: "outputPreviewSourceNavigation",
      documentVersion,
      ...(graphAuthority ? { graphAuthority } : {}),
      range
    });
  };

  const navigateToSelectedOutput = () => navigateToSourceRange(canonicalSelectedCandidate?.sourceRange ?? null);

  const plan = placeDragPreview?.plan ?? placeHistoryProjection?.plan ?? activePlan;
  const placeProjections = useMemo(
    () => plan ? projectOutputPlaces({ compiledDocument, plan }) : [],
    [compiledDocument, plan]
  );
  const highlightedPlace = highlightedPlaceId
    ? placeProjections.find((projection) => projection.placeId === highlightedPlaceId) ?? null
    : null;
  const highlightedRevealDrawables = sourceIsCurrent &&
    revealState.status === "resolved" &&
    revealState.sourceRevision === currentSourceRevision &&
    revealState.outputKey === selectedOutputKey
    ? revealState.highlightedDrawables
    : [];

  const currentDragPlanIdentity = dragPlanIdentityForCandidate(canonicalSelectedCandidate);
  const dragProofIsCurrent = useCallback((proof: OutputPreviewPlaceDragProof): boolean => {
    const state = useCadDocumentStore.getState();
    const context = graphContextRef.current;
    const source = hostSourceRef.current;
    if (placeHistoryProjectionRef.current || (source?.requiresGraph && (!context || graphDragProofRef.current !== proof))) return false;
    const sourceText = source?.requiresGraph ? source.text : state.sourceText;
    const compiled = localOutputCompilation(state);
    const currentCandidates = source?.requiresGraph
      ? context ? outputPreviewCandidatesFor(sourceText, context.compiled) : []
      : compiled ? outputPreviewCandidatesFor(sourceText, compiled) : [];
    const currentCandidate = outputPreviewCandidateForKey(currentCandidates, selectedOutputKeyRef.current);
    return outputPreviewPlaceDragProofIsCurrent({
      proof,
      normalizedSource: normalizedSourceForDrag(sourceText),
      currentSourceRevision: context?.authority.rootSourceRevision ?? state.currentSourceRevision,
      documentVersion: latestHostDocumentVersionRef.current,
      plan: dragPlanIdentityForCandidate(currentCandidate)
    });
  }, []);

  const beginPlaceDrag = useCallback((projection: (typeof placeProjections)[number], sourcePoint?: OutputPlaceSnapPoint) => {
    if (
      outputPreviewPlaceCommitPendingRef.current !== null ||
      placeHistoryProjectionRef.current !== null ||
      placeDragPreview ||
      !plan || plan !== activePlan ||
      !currentDragPlanIdentity ||
      !canonicalSelectedCandidate ||
      plan.placements.filter((placement) => placement.id === projection.placeId).length !== 1
    ) return null;
    const admission = beginOutputPreviewPlaceDrag({
      projection,
      normalizedSource: normalizedSourceForDrag(sourceText),
      currentSourceRevision,
      documentVersion: latestHostDocumentVersionRef.current,
      plan
    });
    if (!admission) return null;
    const placement = plan.placements.find(candidate => candidate.id === projection.placeId)!;
    const verifiedPoint = sourcePoint?.placeId === projection.placeId
      ? outputPlaceSnapPointsFor(placement).find(candidate =>
        candidate.drawableIndex === sourcePoint.drawableIndex &&
        candidate.segmentIndex === sourcePoint.segmentIndex && candidate.endpoint === sourcePoint.endpoint &&
        candidate.point.x === sourcePoint.point.x && candidate.point.y === sourcePoint.point.y)
      : undefined;
    if (sourcePoint && !verifiedPoint) return null;
    const proof: OutputPreviewPlaceDragProof = {
      ...admission,
      snap: {
        source: verifiedPoint?.point ?? { x: admission.x.literal, y: admission.y.literal },
        candidates: outputPlaceSnapSnapshotFor(plan, projection.placeId)
      }
    };
    if (graphContextRef.current) graphDragProofRef.current = proof;
    const context = graphContextRef.current;
    const source = hostSourceRef.current;
    setPlaceDragPreviewCurrent({
      proof,
      basePlan: plan,
      plan,
      outputKey: canonicalSelectedCandidate.key,
      candidates: canonicalCandidates,
      sourceText,
      compiledDocument: canonicalCompiledDocument,
      documentUri: source?.uri,
      originalGraphAuthority: context?.authority ?? null,
      graphAuthority: context?.authority ?? null,
      graphDependencyIdentity: context?.dependencyIdentity ?? null,
      phase: "dragging"
    });
    return proof;
  }, [activePlan, canonicalCandidates, canonicalCompiledDocument, canonicalSelectedCandidate, currentDragPlanIdentity, currentSourceRevision, placeDragPreview, plan, setPlaceDragPreviewCurrent, sourceText]);

  const previewPlaceDrag = useCallback((
    proof: OutputPreviewPlaceDragProof,
    coordinates: { x: number; y: number }
  ): boolean => {
    const current = placeDragPreviewRef.current;
    if (placeHistoryProjectionRef.current || !current || current.proof !== proof || current.phase !== "dragging" || !dragProofIsCurrent(proof)) {
      if (current?.proof === proof && current.phase === "dragging") setPlaceDragPreviewCurrent(null);
      return false;
    }
    let plan: OutputPlan | null;
    try {
      plan = projectOutputPlanForPlaceTranslation({
        acceptedPlan: current.basePlan,
        placeId: proof.placeId,
        delta: { x: coordinates.x - proof.x.literal, y: coordinates.y - proof.y.literal }
      });
    } catch {
      setPlaceDragPreviewCurrent(null);
      return false;
    }
    if (!plan) {
      setPlaceDragPreviewCurrent(null);
      return false;
    }
    setPlaceDragPreviewCurrent({ ...current, plan });
    return true;
  }, [dragProofIsCurrent, setPlaceDragPreviewCurrent]);

  const cancelPlaceDrag = useCallback((proof: OutputPreviewPlaceDragProof) => {
    if (graphDragProofRef.current === proof) graphDragProofRef.current = null;
    const current = placeDragPreviewRef.current;
    if (current?.proof === proof && current.phase === "dragging") setPlaceDragPreviewCurrent(null);
  }, [setPlaceDragPreviewCurrent]);

  const commitPlaceDrag = useCallback((
    proof: OutputPreviewPlaceDragProof,
    coordinates: { x: number; y: number }
  ): boolean => {
    const current = placeDragPreviewRef.current;
    if (placeHistoryProjectionRef.current || outputPreviewPlaceCommitPendingRef.current !== null || !current || current.proof !== proof ||
      current.phase !== "dragging" || !dragProofIsCurrent(proof)) {
      if (current?.proof === proof && current.phase === "dragging") setPlaceDragPreviewCurrent(null);
      return false;
    }
    const patches = outputPreviewPlaceCoordinatePatchesFor(proof, coordinates);
    if (patches === null) {
      setPlaceDragPreviewCurrent(null);
      return false;
    }
    if (graphDragProofRef.current === proof) graphDragProofRef.current = null;
    if (patches.length === 0) {
      setPlaceDragPreviewCurrent(null);
      return true;
    }
    const expectedSourceText = outputPreviewPlacePreviewSourceFor(proof, coordinates);
    const expectedDocumentVersion = proof.documentVersion + 1;
    if (expectedSourceText === null || !Number.isSafeInteger(expectedDocumentVersion)) {
      setPlaceDragPreviewCurrent(null);
      return false;
    }
    setPlaceDragPreviewCurrent({
      ...current,
      phase: "commit-pending",
      expectedSourceText,
      expectedDocumentVersion,
      coordinatePatches: patches,
      afterCoordinates: { x: coordinates.x, y: coordinates.y }
    });
    outputPreviewPlaceCommitPendingRef.current = proof.documentVersion;
    api.postMessage({
      type: "outputPreviewPlaceCommit",
      documentVersion: proof.documentVersion,
      ...(current.originalGraphAuthority ? { graphAuthority: current.originalGraphAuthority } : {}),
      normalizedSourceSnapshot: proof.normalizedSourceSnapshot,
      statementRange: proof.statementRange,
      patches
    });
    return true;
  }, [api, dragProofIsCurrent, setPlaceDragPreviewCurrent]);

  const currentDiagnostic = graphBound ? undefined : diagnosticForPreviewFailure({ diagnostics, bindingIssueDiagnostics });
  const diagnosticSourceRange = useMemo(
    () => outputPreviewDiagnosticSourceRangeFor(sourceText, currentSourceRevision, currentDiagnostic),
    [currentDiagnostic, currentSourceRevision, sourceText]
  );
  const localPreviewDiagnostic = currentDiagnostic;
  const localPreviewDiagnosticSourceRange = useMemo(
    () => outputPreviewDiagnosticSourceRangeFor(sourceText, currentSourceRevision, localPreviewDiagnostic),
    [currentSourceRevision, localPreviewDiagnostic, sourceText]
  );
  const currentSourceCompilerFailure = !compilerFailureIsCurrent && !awaitingSource && sourceIsCurrent &&
    !graphBound && selectedCandidate === null && currentDiagnostic?.severity === "error";
  const selectedOutputEvaluationFailure = !compilerFailureIsCurrent && !awaitingSource && !currentSourceCompilerFailure && sourceIsCurrent &&
    selectedCandidate != null && evaluationState.outputKey === selectedCandidate.key &&
    evaluationState.sourceRevision === currentSourceRevision && evaluationState.error !== null;
  const graphDiagnosticIsCurrent = graphBound && !compilerFailureIsCurrent && !awaitingSource && !sourceIsCurrent &&
    graphDiagnosticLocation !== null && graphDiagnosticLocation.documentUri === hostSource?.uri &&
    graphDiagnosticLocation.sourceRevision === currentSourceRevision &&
    graphDiagnosticLocation.graphAuthority.hostDocumentUri === hostSource?.uri &&
    graphDiagnosticLocation.graphAuthority.documentVersion === hostSource?.version &&
    graphDiagnosticLocation.graphAuthority.rootSourceRevision === currentSourceRevision;
  const sourceNavigationRange = diagnosticSourceRange ?? canonicalSelectedCandidate?.sourceRange ?? null;
  const previewError = compilerFailureIsCurrent ? surfaceCompilerFailure.message : awaitingSource ? null : currentSourceCompilerFailure
    ? diagnosticMessageFor({ diagnostics, bindingIssueDiagnostics }, webviewPresentation)
    : sourceIsCurrent
    ? selectedCandidate && evaluationState.outputKey === selectedCandidate.key ? evaluationState.error : null
    : graphBound
      ? graphError === null ? null : graphError || diagnosticMessageFor({ diagnostics: [], bindingIssueDiagnostics: [] }, webviewPresentation)
      : diagnosticMessageFor({ diagnostics, bindingIssueDiagnostics }, webviewPresentation);
  useEffect(() => {
    const documentVersion = hostSource?.version;
    if (documentVersion === undefined) return;
    const surfaceDiagnostics: Array<{
      id: string;
      severity: "error" | "warning";
      message: string;
      physicalSpan?: { sourceRevision: number; segments: readonly { from: number; to: number }[] };
      sourceProvenance?: {
        documentUri: string;
        sourceRevision: number;
        kind: "diagnostic" | "related-output";
        diagnosticIdentity?: string;
        outputKey?: string;
        outputId?: string;
        layoutId?: string;
        graphAuthority?: VscodeOutputPreviewGraphAuthority;
      };
    }> = [];
    if (previewError) {
      const documentUri = hostSource?.uri;
      const currentGraphAuthority = graphAuthority?.hostDocumentUri === documentUri ? graphAuthority : undefined;
      const selectedOutputRange = selectedOutputEvaluationFailure ? canonicalSelectedCandidate?.sourceRange ?? null : null;
      const physicalSpan = outputPreviewPhysicalSpanFor(
        sourceText,
        currentSourceRevision,
        selectedOutputEvaluationFailure
          ? selectedOutputRange
          : graphDiagnosticIsCurrent
            ? graphDiagnosticLocation.range
            : localPreviewDiagnosticSourceRange
      );
      const sourceProvenance = physicalSpan && documentUri
        ? selectedOutputEvaluationFailure && canonicalSelectedCandidate
          ? {
              documentUri,
              sourceRevision: physicalSpan.sourceRevision,
              kind: "related-output" as const,
              outputKey: canonicalSelectedCandidate.key,
              outputId: canonicalSelectedCandidate.output.id,
              layoutId: canonicalSelectedCandidate.output.layoutId,
              ...(currentGraphAuthority ? { graphAuthority: currentGraphAuthority } : {})
            }
          : graphDiagnosticIsCurrent && graphDiagnosticLocation
            ? {
                documentUri,
                sourceRevision: physicalSpan.sourceRevision,
                kind: "diagnostic" as const,
                diagnosticIdentity: graphDiagnosticLocation.diagnosticIdentity,
                graphAuthority: graphDiagnosticLocation.graphAuthority
              }
          : !compilerFailureIsCurrent && !awaitingSource && !graphBound && localPreviewDiagnostic
            ? {
                documentUri,
                sourceRevision: physicalSpan.sourceRevision,
                kind: "diagnostic" as const,
                diagnosticIdentity: outputPreviewSourceDiagnosticIdentityFor(
                  documentUri,
                  physicalSpan.sourceRevision,
                  localPreviewDiagnostic
                ),
                ...(currentGraphAuthority ? { graphAuthority: currentGraphAuthority } : {})
              }
            : undefined
        : undefined;
      const selectedFailureMessage = selectedOutputEvaluationFailure && canonicalSelectedCandidate
        ? webviewPresentationTextFor(
            webviewPresentation,
            "output.surface.unavailableSelected",
            "Output Preview is unavailable while evaluating output {output} / layout {layout}: {error}",
            {
              output: canonicalSelectedCandidate.output.id,
              layout: canonicalSelectedCandidate.output.layoutId,
              error: previewError
            }
          )
        : webviewPresentationTextFor(
            webviewPresentation,
            "output.surface.unavailable",
            "Output Preview is unavailable: {error}",
            { error: previewError }
          );
      surfaceDiagnostics.push({
        id: "output-preview-unavailable",
        severity: "error",
        message: selectedFailureMessage,
        ...(physicalSpan && sourceProvenance ? { physicalSpan, sourceProvenance } : {})
      });
    }
    if (plan?.kind === "print" && plan.print?.warning?.kind === "physical-paper-overflow") {
      const selectedLayoutRange = !placeDragPreview &&
        evaluationState.sourceRevision === currentSourceRevision &&
        evaluationState.outputKey === canonicalSelectedCandidate?.key &&
        canonicalSelectedCandidate?.kind === "print" &&
        canonicalSelectedCandidate.output.id === plan.outputId &&
        canonicalSelectedCandidate.output.layoutId === plan.layoutId
        ? outputPreviewLayoutSourceRangeFor(
          sourceText,
          currentSourceRevision,
          canonicalCompiledDocument,
          plan.layoutId
        ) ?? canonicalSelectedCandidate.sourceRange
        : null;
      const physicalSpan = outputPreviewPhysicalSpanFor(sourceText, currentSourceRevision, selectedLayoutRange);
      const documentUri = hostSource?.uri;
      const sourceProvenance = physicalSpan && documentUri && canonicalSelectedCandidate &&
        canonicalSelectedCandidate.output.id === plan.outputId &&
        canonicalSelectedCandidate.output.layoutId === plan.layoutId
        ? {
            documentUri,
            sourceRevision: physicalSpan.sourceRevision,
            kind: "related-output" as const,
            outputKey: canonicalSelectedCandidate.key,
            outputId: plan.outputId,
            layoutId: plan.layoutId,
            ...(graphAuthority?.hostDocumentUri === documentUri ? { graphAuthority } : {})
          }
        : undefined;
      surfaceDiagnostics.push({
        id: `physical-paper-overflow:${plan.outputId}:${plan.layoutId}`,
        severity: "warning",
        message: webviewPresentationTextFor(
          webviewPresentation,
          "output.surface.physicalPaperOverflow",
          "The selected print output layout extends beyond the physical paper. Portions outside the paper may be omitted from PDF output.",
          { output: plan.outputId, layout: plan.layoutId }
        ),
        ...(physicalSpan && sourceProvenance ? { physicalSpan, sourceProvenance } : {})
      });
    }
    api.postMessage({
      type: "surfaceDiagnosticsPublication",
      incarnationId: surfaceFeedbackIncarnationId,
      surface: "outputPreview",
      documentVersion,
      presentationId: ++surfaceFeedbackPresentationIdRef.current,
      ...(graphContext ? { graphAuthority: graphContext.authority } : {}),
      outputIdentity: {
        outputKey: selectedOutputKey,
        ...(canonicalSelectedCandidate ? {
          kind: canonicalSelectedCandidate.kind,
          outputId: canonicalSelectedCandidate.output.id,
          layoutId: canonicalSelectedCandidate.output.layoutId
        } : {})
      },
      diagnostics: surfaceDiagnostics
    });
  }, [api, awaitingSource, canonicalCompiledDocument, canonicalSelectedCandidate, compilerFailureIsCurrent, currentSourceRevision, evaluationState, graphAuthority, graphBound, graphContext, graphDiagnosticIsCurrent, graphDiagnosticLocation, hostSource, localPreviewDiagnostic, localPreviewDiagnosticSourceRange, placeDragPreview, plan, previewError, selectedOutputEvaluationFailure, selectedOutputKey, sourceText, surfaceFeedbackIncarnationId, webviewPresentation]);
  const pageRects = plan ? outputPreviewPageRectsFor(plan, viewportSize, viewport) : [];
  const guideLines = plan ? outputPreviewGuideLinesFor(plan, viewportSize, viewport) : [];
  const paperBounds = plan?.kind === "svg" ? plan.bounds : null;
  const paperRect = paperBounds && viewportSize.width > 0
    ? (() => {
        const topLeft = outputPreviewWorldToScreen({ x: paperBounds.minX, y: paperBounds.maxY }, viewportSize, viewport);
        return { x: topLeft.x, y: topLeft.y, width: paperBounds.width * viewport.zoom, height: paperBounds.height * viewport.zoom };
      })()
    : null;
  const dragContextKey = `${authoritativeContextGeneration}:${currentSourceRevision}:${selectedOutputKey ?? "none"}`;

  return (
    <main
      ref={workspaceRef}
      className="output-preview-workspace vscode-canvas-webview"
      style={canvasThemeCssVariables(canvasTheme)}
    >
      <header className="output-preview-toolbar">
        <div className="output-preview-output-group">
          <select
            aria-label={webviewPresentationTextFor(webviewPresentation, "output.selector.label", "Output")}
            value={selectedOutputKey ?? ""}
            onChange={(event) => {
              clearExplicitReveal();
              updateSelectedOutputKey(event.target.value || null);
            }}
          disabled={canonicalCandidates.length === 0 || placeDragPreview !== null || placeHistoryProjection !== null}
          >
          {displayCandidates.length === 0 ? (
              <option value="">{webviewPresentationTextFor(webviewPresentation, "output.selector.noOutputs", "No outputs")}</option>
            ) : null}
          {displayCandidates.map((candidate) => (
              <option key={candidate.key} value={candidate.key}>
                {outputKindLabel(candidate, webviewPresentation)} · {candidate.output.name}
              </option>
            ))}
          </select>
          <CommandRibbonView
            className="output-preview-command-ribbon"
            showHandle={false}
            viewportAwareTooltips
            tooltipBoundaryRef={workspaceRef}
            ribbon={{
              id: "output-preview-ribbon",
              label: webviewPresentationTextFor(webviewPresentation, "output.ribbon.title", "Output Preview"),
              x: null,
              y: 0,
              orientation: "horizontal",
              iconSize: VSCODE_CANVAS_RIBBON_ICON_SIZE,
              items: [
                {
                  id: "output-preview-source-navigation",
                  type: "command",
                  commandId: "outputPreviewSourceNavigation",
                  icon: vscodeLucideIconName("crosshair"),
                  label: webviewPresentationTextFor(webviewPresentation, "output.ribbon.goToSource", "Go to Source"),
                  description: "",
                  showLabel: false,
                  available: Boolean(canonicalSelectedCandidate) && !placeDragPreview && !placeHistoryProjection,
                  nativeDisabled: !canonicalSelectedCandidate || placeDragPreview !== null || placeHistoryProjection !== null
                }
              ]
            }}
            iconResolver={resolveVscodeLucideIcon}
            onCommand={(item) => {
              if (item.commandId === "outputPreviewSourceNavigation") navigateToSelectedOutput();
            }}
          />
        </div>
        {exportablePlan ? (
          <>
            <CommandRibbonView
              className="output-preview-export-ribbon"
              showHandle={false}
              viewportAwareTooltips
              tooltipBoundaryRef={workspaceRef}
              ribbon={{
                id: "output-preview-export-ribbon",
                label: webviewPresentationTextFor(webviewPresentation, "output.ribbon.exportTitle", "Output Export"),
                x: null,
                y: 0,
                orientation: "horizontal",
                iconSize: VSCODE_CANVAS_RIBBON_ICON_SIZE,
                items: [{
                  id: "output-preview-export",
                  type: "command",
                  commandId: "outputPreviewExport",
                  icon: vscodeLucideIconName("file-down"),
                  label: webviewPresentationTextFor(
                    webviewPresentation,
                    exportablePlan.kind === "print" ? "output.ribbon.exportPdf" : "output.ribbon.exportSvg",
                    exportablePlan.kind === "print" ? "Export PDF" : "Export SVG"
                  ),
                  description: exportDisabledReason,
                  showLabel: true,
                  available: exportGrant !== null && pendingExportRequestId === null,
                  nativeDisabled: exportGrant === null || pendingExportRequestId !== null
                }]
              }}
              iconResolver={resolveVscodeLucideIcon}
              onCommand={(item) => {
                if (item.commandId === "outputPreviewExport") requestCurrentExport();
              }}
            />
            {exportDisabledReason ? <span className="output-preview-status" role="status">{exportDisabledReason}</span> : null}
          </>
        ) : null}
        <CommandRibbonView
          className="output-preview-reset-ribbon"
          showHandle={false}
          viewportAwareTooltips
          tooltipBoundaryRef={workspaceRef}
          ribbon={{
            id: "output-preview-reset-ribbon",
            label: webviewPresentationTextFor(webviewPresentation, "output.ribbon.title", "Output Preview"),
            x: null,
            y: 0,
            orientation: "horizontal",
            iconSize: VSCODE_CANVAS_RIBBON_ICON_SIZE,
            items: [{
              id: "output-preview-reset",
              type: "command",
              commandId: "outputPreviewResetView",
              icon: vscodeLucideIconName("rotate-ccw"),
              label: webviewPresentationTextFor(webviewPresentation, "output.ribbon.reset", "Reset Output Preview Pan and Zoom"),
              description: "",
              showLabel: false,
              available: true
            }]
          }}
          iconResolver={resolveVscodeLucideIcon}
          onCommand={(item) => {
            if (item.commandId === "outputPreviewResetView") api.postMessage({ type: "outputPreviewResetView" });
          }}
        />
        <CommandRibbonView
          className="output-preview-fit-ribbon"
          showHandle={false}
          viewportAwareTooltips
          tooltipBoundaryRef={workspaceRef}
          ribbon={{
            id: "output-preview-fit-ribbon",
            label: webviewPresentationTextFor(webviewPresentation, "output.ribbon.title", "Output Preview"),
            x: null,
            y: 0,
            orientation: "horizontal",
            iconSize: VSCODE_CANVAS_RIBBON_ICON_SIZE,
            items: [
              {
                id: "output-preview-fit",
                type: "command",
                commandId: "outputPreviewFit",
                icon: vscodeLucideIconName("maximize"),
                label: webviewPresentationTextFor(webviewPresentation, "output.ribbon.fit", "Fit Output Preview"),
                description: "",
                showLabel: false,
                available: Boolean(plan),
                nativeDisabled: !plan
              }
            ]
          }}
          iconResolver={resolveVscodeLucideIcon}
          onCommand={(item) => {
            if (item.commandId === "outputPreviewFit") api.postMessage({ type: "outputPreviewFit" });
          }}
        />
        <CommandRibbonView
          className="output-preview-zoom-ribbon"
          showHandle={false}
          viewportAwareTooltips
          tooltipBoundaryRef={workspaceRef}
          ribbon={{
            id: "output-preview-zoom-ribbon",
            label: webviewPresentationTextFor(webviewPresentation, "output.ribbon.title", "Output Preview"),
            x: null,
            y: 0,
            orientation: "horizontal",
            iconSize: VSCODE_CANVAS_RIBBON_ICON_SIZE,
            items: [
              {
                id: "output-preview-zoom-out",
                type: "command",
                commandId: "outputPreviewZoomOut",
                icon: vscodeLucideIconName("minus"),
                label: webviewPresentationTextFor(webviewPresentation, "output.ribbon.zoomOut", "Zoom out"),
                description: "",
                showLabel: false,
                available: true
              },
              vscodeViewportZoomPresentationFor(
                "output-preview-zoom-percent",
                viewport,
                webviewPresentationTextFor(webviewPresentation, "output.zoomPercent.label", "Output Preview zoom"),
                webviewPresentationTextFor(webviewPresentation, "output.zoomPercent.description", "Current Output Preview zoom.")
              ),
              {
                id: "output-preview-zoom-in",
                type: "command",
                commandId: "outputPreviewZoomIn",
                icon: vscodeLucideIconName("plus"),
                label: webviewPresentationTextFor(webviewPresentation, "output.ribbon.zoomIn", "Zoom in"),
                description: "",
                showLabel: false,
                available: true
              }
            ]
          }}
          iconResolver={resolveVscodeLucideIcon}
          onCommand={(item) => {
            if (item.commandId === "outputPreviewZoomOut") zoomViewportAtCenter(1 / VIEWPORT_ZOOM_STEP);
            if (item.commandId === "outputPreviewZoomIn") zoomViewportAtCenter(VIEWPORT_ZOOM_STEP);
          }}
        />
        <CommandRibbonView
          className="output-preview-viewport-status-ribbon"
          showHandle={false}
          viewportAwareTooltips
          tooltipBoundaryRef={workspaceRef}
          ribbon={{
            id: "output-preview-viewport-status-ribbon",
            label: webviewPresentationTextFor(webviewPresentation, "output.ribbon.title", "Output Preview"),
            x: null,
            y: 0,
            orientation: "horizontal",
            iconSize: VSCODE_CANVAS_RIBBON_ICON_SIZE,
            items: [vscodeViewportCoordinatesPresentationFor(
              "output-preview-viewport-status",
              pointerWorldPoint,
              webviewPresentationTextFor(webviewPresentation, "output.viewportStatus.label", "Output Preview status"),
              webviewPresentationTextFor(webviewPresentation, "output.viewportStatus.description", "Current Output Preview pointer position."),
              {
                x: webviewPresentationTextFor(webviewPresentation, "viewport.status.x", "X"),
                y: webviewPresentationTextFor(webviewPresentation, "viewport.status.y", "Y")
              }
            )]
          }}
          iconResolver={resolveVscodeLucideIcon}
        />
        {placeHistoryProjection ? (
          <span className="output-preview-status" role="status">
            {webviewPresentationTextFor(
              webviewPresentation,
              "output.historyProjection.provisional",
              "Re-evaluating — display is provisional (not current)"
            )}
          </span>
        ) : evaluationState.evaluating || placeDragPreview?.phase === "commit-pending" ? (
          <span className="output-preview-status">
            {webviewPresentationTextFor(webviewPresentation, "output.evaluating", "Evaluating…")}
          </span>
        ) : null}
      </header>
      <div
        ref={viewportRef}
        className="output-preview-viewport"
        tabIndex={0}
        data-vscode-context={vscodeWebviewContextDataFor("blank")}
        onBlur={handleViewportBlur}
        onKeyDown={handleViewportKeyDown}
        onWheel={handleWheel}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={stopPan}
        onLostPointerCapture={stopPan}
        onPointerLeave={handlePointerLeave}
        onAuxClick={(event) => event.preventDefault()}
      >
        {previewError || (activePlan?.rustPayload.labelFont && previewFont?.error) ? (
          <div className="output-preview-state output-preview-error" role="alert">
            <strong>{webviewPresentationTextFor(webviewPresentation, "output.unavailable", "Output Preview unavailable")}</strong>
            <span>{previewError ?? webviewPresentationTextFor(webviewPresentation, "output.labelFontUnavailable", "The selected installed label font could not be loaded in Output Preview.")}</span>
            {sourceNavigationRange && !placeHistoryProjection ? (
              <button type="button" onClick={() => navigateToSourceRange(sourceNavigationRange)}>
                {webviewPresentationTextFor(webviewPresentation, "output.goToSource", "Go to source")}
              </button>
            ) : null}
          </div>
        ) : (!sourceIsCurrent && placeDragPreview?.phase !== "commit-pending" && !placeHistoryProjection) ||
          (sourceIsCurrent && Boolean(selectedCandidate) && (!plan || !previewFontReady)) ? (
          <div className="output-preview-state" role="status">
            <strong>{webviewPresentationTextFor(webviewPresentation, "output.evaluating", "Evaluating…")}</strong>
          </div>
        ) : !selectedCandidate ? (
          <div className="output-preview-state" role="status">
            <strong>{webviewPresentationTextFor(webviewPresentation, "output.noOutputs", "No print or SVG outputs")}</strong>
            <span>{webviewPresentationTextFor(webviewPresentation, "output.addDeclaration", "Add a print or svg declaration in the Source Editor.")}</span>
          </div>
        ) : plan?.empty ? (
          <div className="output-preview-state" role="status">
            <strong>{webviewPresentationTextFor(webviewPresentation, "output.emptySelection", "There are no output targets.")}</strong>
          </div>
        ) : plan ? (
          <>
            <svg
              className="output-preview-plane"
              width="100%"
              height="100%"
              aria-label={webviewPresentationTextFor(webviewPresentation, "output.previewAriaLabel", "Output preview")}
            >
              {paperRect ? <rect {...paperRect} data-output-preview-layer="output-fill" fill="#ffffff" /> : null}
              {pageRects.map((page, index) => <rect key={`page-fill-${index}`} {...page} data-output-preview-layer="page-fill" fill="#ffffff" />)}
              {plan.drawables.map((drawable, index) => drawableSvg(drawable, viewportSize, viewport, index, previewFontFamily))}
              {highlightedRevealDrawables.map((drawable, index) => highlightedDrawableSvg(drawable, viewportSize, viewport, "reveal-highlight", index, previewFontFamily))}
              {highlightedPlace?.drawables.map((drawable, index) => highlightedDrawableSvg(drawable, viewportSize, viewport, "place-highlight", index, previewFontFamily))}
              {pageRects.map((page, index) => <rect key={`page-boundary-${index}`} {...page} data-output-preview-layer="page-boundary" fill="none" stroke="#9aa0a6" strokeWidth={1} />)}
              {guideLines.map((guide, index) => <line key={`guide-${index}`} {...guide} data-output-preview-layer="overlap-guide" stroke="#70757a" strokeWidth={1} strokeDasharray="6 4" />)}
            </svg>
            <OutputPreviewPlaceOverlay
              projections={placeProjections}
              snapPlan={placeDragPreview?.phase === "dragging" ? placeDragPreview.basePlan :
                placeDragPreview || placeHistoryProjection ? null : activePlan}
              sourceText={effectiveSourceText}
              viewportSize={viewportSize}
              viewport={viewport}
              onNavigate={navigateToSourceRange}
              onHighlightPlaceIdChange={setHighlightedPlaceId}
              spacePrimaryPanActiveRef={spaceHeldRef}
              clearInteractionKey={clearPlaceInteractionKey}
              dismissInteractionKey={dismissPlaceInteractionKey}
              focusViewport={() => viewportRef.current?.focus()}
              presentation={canvasPresentationAdapter}
              placeContextMenuData={vscodeWebviewContextDataFor("place")}
              dragContextKey={dragContextKey}
              onBeginDrag={beginPlaceDrag}
              onPreviewDrag={previewPlaceDrag}
              onCommitDrag={commitPlaceDrag}
              onCancelDrag={cancelPlaceDrag}
            />
          </>
        ) : null}
      </div>
    </main>
  );
};
