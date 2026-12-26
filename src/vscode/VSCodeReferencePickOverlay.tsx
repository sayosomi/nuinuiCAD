import {
  activeBrowseRow,
  navigateReferencePickTree,
  referencePickPopupCanScroll,
  referencePickPopupForWheel
} from "./referencePickTreeNavigation";
import type { RefObject } from "react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { CanvasIdentityCandidate } from "../components/DrawingCanvasTypes";
import { hitTestCanvasGeometryReceipts, type ScreenPoint } from "../components/DrawingCanvasHitTest";
import { useCanvasOverlayData } from "../components/useCanvasOverlayData";
import { type ViewportSize, worldToScreen } from "../components/canvasViewport";
import { canvasThemeCssVariables, type CanvasTheme } from "../components/canvasTheme";
import { CanvasOverlapCandidateMenu, CanvasPointCandidatePreview } from "../components/CanvasOverlapCandidateMenu";
import { VSCodeReferencePickCandidateTree } from "./VSCodeReferencePickCandidateTree";
import { candidateWheelDeltaFor } from "../components/canvasCandidateWheel";
import type { NumericComputedGeometryProperty } from "../geometry/numericExpressions";
import {
  filterReferencePickGeometryHits,
  hitTestReferencePickPoints
} from "../model/referencePickHitTest";
import type { ReferencePickPointHit } from "../model/referencePickHitTest";
import {
  referencePickCandidateOptionKey,
  type ReferencePickCandidate,
  type ReferencePickCandidateOption,
  type ReferencePickNumericPropertyOption
} from "../model/referencePickCandidates";
import {
  referencePickBrowseTree,
  referencePickCandidatePresentationForHits,
  visibleReferencePickBrowseRows,
  type ReferencePickBrowseRow,
  type ReferencePickCandidateMenuHit,
  type ReferencePickCandidateExplanation,
  type PresentedReferencePickGeometryOption
} from "./referencePickCandidatePresentation";
import {
  referencePickDraftKey,
  sameReferencePickHover,
  type ReferencePickHover
} from "../model/referencePickSession";
import type { CanvasViewport } from "../state/cadUiStore";
import type { CadElement, EvaluationResult } from "../types/geometry";
import type { CanvasPresentation } from "../components/canvasPresentation";
import { canvasLayerVisibleElementIds, type CanvasLayerPresentation } from "../model/canvasLayerPresentation";
import {
  referencePickCanvasEvaluationFor,
  referencePickHoverForCanvasOption,
  type ReferencePickCandidatePreview,
  type VscodeReferencePickCanvasSessionLike
} from "./referencePickCanvasSession";
import {
  referencePickAuthoredText
} from "./referencePickProtocol";

import type { CanvasHostOverlayLayout } from "../components/canvasHostAdapter";

type HoverCandidatePreview = ReferencePickCandidatePreview & {
  visibleCandidates: readonly ReferencePickCandidate[];
  evaluation: EvaluationResult;
  screenFrame: string;
  fillAvailable: boolean;
  paintedFillIsCurrent?: () => boolean;
};

type VSCodeReferencePickOverlayProps = {
  canvasFocusRef: RefObject<HTMLDivElement | null>;
  viewportSize: ViewportSize;
  visibleTopInset?: number;
  canvasViewport: CanvasViewport;
  canvasTheme: CanvasTheme;
  elements: CadElement[];
  evaluation: EvaluationResult;
  canvasLayerPresentation?: CanvasLayerPresentation;
  paintedFillHit?: CanvasHostOverlayLayout["paintedFillHit"];
  session: VscodeReferencePickCanvasSessionLike;
  showCanvasGeometryNames?: boolean;
  rankPointHits?: (hits: ReferencePickPointHit[]) => ReferencePickPointHit[];
  onCandidatePreview?: (preview: ReferencePickCandidatePreview | null) => void;
  onHover: (hover: ReferencePickHover | null) => void;
  onSelect: (selection: ReferencePickHover | null, paintedFillIsCurrent?: () => boolean) => void;
  onSelectNumericProperty?: (property: NumericComputedGeometryProperty) => void;
  onConfirm: () => void;
  onCancel: () => void;
  presentation?: CanvasPresentation;
};

const pointerScreenPoint = (event: PointerEvent, viewport: HTMLDivElement) => {
  const rect = viewport.getBoundingClientRect();
  return { x: event.clientX - rect.left, y: event.clientY - rect.top };
};

const eventTargetsReferencePickUi = (event: Event): boolean =>
  event.target instanceof Element && Boolean(event.target.closest(
    "[data-reference-pick-ui='true'], [data-canvas-mode-chrome='true']"
  ));

const geometryOptionFor = (candidate: ReferencePickCandidate) => candidate.options.find((option) =>
  option.kind === "geometry" ||
  (option.kind === "numericProperty" && option.subgeometry.kind === "body")
) ?? candidate.options.find((option) => option.kind === "geometry" || option.kind === "numericProperty");

const numericPropertyOptionForHover = (
  candidate: ReferencePickCandidate,
  hover: ReferencePickHover
): ReferencePickNumericPropertyOption | null => {
  const option = candidate.options.find((candidateOption) =>
    candidateOption.kind === "numericProperty" &&
    candidateOption.reference.base === hover.reference.base &&
    (candidateOption.reference.pointKey ?? null) === (hover.reference.pointKey ?? null) &&
    candidateOption.subgeometry.kind === hover.numericSubgeometry?.kind &&
    (candidateOption.subgeometry.kind !== "point" ||
      (hover.numericSubgeometry?.kind === "point" &&
        candidateOption.subgeometry.anchor.elementId === hover.numericSubgeometry.anchor.elementId &&
        candidateOption.subgeometry.anchor.pointKey === hover.numericSubgeometry.anchor.pointKey))
  );
  return option?.kind === "numericProperty" ? option : null;
};

type PointerCandidateHit = ReferencePickCandidateMenuHit & { paintedFillIsCurrent?: () => boolean };

type ReferencePickCandidateMenu = {
  anchor: ScreenPoint;
  hits: readonly PointerCandidateHit[];
  detailHits: readonly PointerCandidateHit[];
  detailsExpanded: boolean;
  /** Preserve the established keyboard navigation of non-painted Pick lists. */
  activeIndex?: number;
  activeHit?: PointerCandidateHit | null;
  paintedNavigation?: true;
  requestId: number;
  browse?: {
    request: VscodeReferencePickCanvasSessionLike["request"];
    expanded: ReadonlySet<string>;
    activeId?: string;
  };
};

const visibleReferencePickCandidateHits = (
  menu: ReferencePickCandidateMenu,
  candidates: readonly ReferencePickCandidate[]
): readonly PointerCandidateHit[] => (menu.detailsExpanded
  ? [...menu.hits, ...menu.detailHits]
  : menu.hits).filter(hit => (hit.paintedFillIsCurrent?.() ?? true) && candidates.some(candidate =>
    candidate.elementId === hit.candidateElementId && candidate.options.some(option =>
      referencePickCandidateOptionKey(option) === referencePickCandidateOptionKey(hit.option)
    )
  ));

type ReferencePickNumericPropertyMenu = {
  anchor: ScreenPoint;
  candidateElementId: string;
  reference: ReferencePickHover["reference"];
  optionKey: string;
  properties: readonly NumericComputedGeometryProperty[];
  activeIndex: number;
  requestId: number;
};

const visibleNumericMenuProperties = (
  menu: ReferencePickNumericPropertyMenu,
  candidates: readonly ReferencePickCandidate[]
): readonly NumericComputedGeometryProperty[] => {
  const option = candidates.find(candidate => candidate.elementId === menu.candidateElementId)
    ?.options.find(option => referencePickCandidateOptionKey(option) === menu.optionKey);
  return option?.kind === "numericProperty"
    ? menu.properties.filter(property => option.properties.includes(property))
    : [];
};

const liveBrowseHits = (
  hits: readonly ReferencePickCandidateMenuHit[],
  candidates: readonly ReferencePickCandidate[]
): ReferencePickCandidateMenuHit[] => {
  const candidatesById = new Map(candidates.map(candidate => [candidate.elementId, candidate]));
  return hits.flatMap(hit => {
    const key = referencePickCandidateOptionKey(hit.option);
    const option = candidatesById.get(hit.candidateElementId)?.options.find(option =>
      referencePickCandidateOptionKey(option) === key
    );
    if (!option) return [];
    if (option.kind !== "numericProperty" || hit.option.kind !== "numericProperty") {
      return [option === hit.option ? hit : { ...hit, option }];
    }
    const properties = hit.option.properties.filter(property => option.properties.includes(property));
    if (!properties.length) return [];
    if (option === hit.option) return [hit];
    return [{ ...hit, option: { ...option, properties } }];
  });
};

const referencePickAuthorityLabel = (hit: ReferencePickCandidateMenuHit): string =>
  hit.option.authority?.status === "incompatible" ? "不適合" : "未検証";

const referencePickMenuKey = (menu: ReferencePickCandidateMenu): string => JSON.stringify([
  menu.requestId,
  menu.anchor,
  menu.hits.map((hit) => [hit.candidateElementId, referencePickCandidateOptionKey(hit.option)]),
  menu.detailHits.map((hit) => [hit.candidateElementId, referencePickCandidateOptionKey(hit.option)]),
  menu.detailsExpanded
]);

const referencePickCandidateExplanationText = (
  explanation: ReferencePickCandidateExplanation,
  presentation: CanvasPresentation | undefined
): string => {
  const key = `canvas.referencePick.option.${explanation}`;
  const fallbacks: Record<ReferencePickCandidateExplanation, string> = {
    individualOccurrence: "This generated occurrence",
    allOccurrences: "All generated occurrences",
    sourceGeometry: "Source geometry"
  };
  return presentation?.text(key, fallbacks[explanation]) ?? fallbacks[explanation];
};

const presentedHit = (
  item: PresentedReferencePickGeometryOption
): ReferencePickCandidateMenuHit => ({
  candidateElementId: item.candidateElementId,
  option: item.option,
  explanation: item.explanation
});

const referencePickPropertyHelp = (
  property: NumericComputedGeometryProperty,
  presentation: CanvasPresentation | undefined
): string => {
  const intermediatePoint = property.match(/^intermediatePoints\[(\d+)\]\.(x|y|incomingHandleAngleDeg|incomingHandleLength|outgoingHandleAngleDeg|outgoingHandleLength)$/);
  if (intermediatePoint) {
    const index = Number(intermediatePoint[1]);
    const propertyName = intermediatePoint[2];
    return presentation?.text(
      `canvas.referencePick.propertyHelp.intermediatePoint.${propertyName}`,
      "",
      { index }
    ) ?? "";
  }
  return presentation?.text(`canvas.referencePick.propertyHelp.${property}`, "") ?? "";
};

export const VSCodeReferencePickOverlay = ({
  canvasFocusRef,
  viewportSize,
  visibleTopInset,
  canvasViewport,
  canvasTheme,
  elements,
  evaluation,
  canvasLayerPresentation,
  paintedFillHit,
  session,
  showCanvasGeometryNames = false,
  rankPointHits,
  onCandidatePreview,
  onHover,
  onSelect,
  onSelectNumericProperty,
  onConfirm,
  onCancel,
  presentation
}: VSCodeReferencePickOverlayProps) => {
  const candidatePreviewSupported = Boolean(onCandidatePreview && session.target &&
    session.draft.multiplicity === "single" && session.target.role !== "numericPropertyBase");
  const [hoverPreview, setHoverPreview] = useState<HoverCandidatePreview | null>(null);
  const candidateScreenFrame = JSON.stringify([viewportSize.width, viewportSize.height, canvasViewport.zoom, canvasViewport.panX, canvasViewport.panY]);
  const [candidateMenu, setCandidateMenuState] = useState<ReferencePickCandidateMenu | null>(null);
  const [menuRowPreview, setMenuRowPreview] = useState<{
    elementId: string;
    optionKey: string;
    input: "pointer" | "focus";
  } | null>(null);
  const candidateMenuRef = useRef<ReferencePickCandidateMenu | null>(null);
  const candidateWheelRemainderRef = useRef(0);
  const setCandidateMenu = useCallback((next: ReferencePickCandidateMenu | null) => {
    const previous = candidateMenuRef.current;
    if (next || previous) setHoverPreview(null);
    if (!previous || !next || referencePickMenuKey(previous) !== referencePickMenuKey(next)) {
      candidateWheelRemainderRef.current = 0;
      setMenuRowPreview(null);
    }
    const initialized = next && !next.browse && next.activeHit === undefined && !next.paintedNavigation &&
      [...next.hits, ...next.detailHits].some(hit => hit.paintedFillIsCurrent)
      ? { ...next, paintedNavigation: true as const, activeHit: next.hits[0] ?? null }
      : next;
    candidateMenuRef.current = initialized;
    setCandidateMenuState(initialized);
  }, []);
  const toggleCandidateDetails = useCallback(() => {
    const menu = candidateMenuRef.current;
    if (!menu || menu.requestId !== session.request.requestId || menu.detailHits.length === 0) return;
    const detailsExpanded = !menu.detailsExpanded;
    setCandidateMenu({
      ...menu,
      detailsExpanded,
      ...(menu.paintedNavigation
        ? { activeHit: detailsExpanded || menu.activeHit && menu.hits.includes(menu.activeHit) ? menu.activeHit : null }
        : { activeIndex: detailsExpanded || (menu.activeIndex ?? 0) < menu.hits.length ? menu.activeIndex : 0 })
    });
    canvasFocusRef.current?.focus({ preventScroll: true });
  }, [canvasFocusRef, session.request.requestId, setCandidateMenu]);
  const [numericPropertyMenu, setNumericPropertyMenuState] = useState<ReferencePickNumericPropertyMenu | null>(null);
  const numericPropertyMenuRef = useRef<ReferencePickNumericPropertyMenu | null>(null);
  const numericPropertyWheelRemainderRef = useRef(0);
  const setNumericPropertyMenu = useCallback((next: ReferencePickNumericPropertyMenu | null) => {
    const previous = numericPropertyMenuRef.current;
    const sameMenu = previous && next &&
      previous.requestId === next.requestId &&
      previous.anchor.x === next.anchor.x &&
      previous.anchor.y === next.anchor.y &&
      previous.candidateElementId === next.candidateElementId &&
      previous.optionKey === next.optionKey &&
      previous.properties.length === next.properties.length &&
      previous.properties.every((property, index) => property === next.properties[index]);
    if (!sameMenu) numericPropertyWheelRemainderRef.current = 0;
    numericPropertyMenuRef.current = next;
    setNumericPropertyMenuState(next);
  }, []);
  const pointerCursorOriginalRef = useRef<string | null>(null);
  const setPointerCandidateCursor = useCallback((selectable: boolean) => {
    const viewport = canvasFocusRef.current;
    if (!viewport) return;
    if (selectable) {
      if (pointerCursorOriginalRef.current === null) pointerCursorOriginalRef.current = viewport.style.cursor;
      viewport.style.cursor = "pointer";
      return;
    }
    if (pointerCursorOriginalRef.current !== null) {
      viewport.style.cursor = pointerCursorOriginalRef.current;
      pointerCursorOriginalRef.current = null;
    }
  }, [canvasFocusRef]);
  useEffect(() => () => setPointerCandidateCursor(false), [setPointerCandidateCursor, session.request.requestId, session.draft.status]);
  const canvasVisibleCandidates = useMemo(() => {
    if (!canvasLayerPresentation) return session.candidates;
    const visibleIds = canvasLayerVisibleElementIds(
      new Set(session.candidates.map(candidate => candidate.elementId)),
      canvasLayerPresentation
    );
    return session.candidates.filter(candidate => visibleIds.has(candidate.elementId));
  }, [canvasLayerPresentation, session.candidates]);
  const candidateEvaluation = useMemo(() => referencePickCanvasEvaluationFor({
    target: session.target, candidates: canvasVisibleCandidates
  }, evaluation), [canvasVisibleCandidates, evaluation, session.target]);
  const overlay = useCanvasOverlayData({
    evaluation: candidateEvaluation,
    elements,
    selectedElementId: null,
    pointPickCandidates: [],
    viewportSize,
    canvasViewport,
    canvasLayerPresentation,
    resolveImageSourceUrl: (sourcePath) => sourcePath
  });

  const pointHitsAt = useCallback((screen: ScreenPoint): ReferencePickPointHit[] => hitTestReferencePickPoints({
    screen,
    candidates: canvasVisibleCandidates,
    worldToScreen: (point) => worldToScreen(point, viewportSize, canvasViewport)
  }), [canvasViewport, canvasVisibleCandidates, viewportSize]);

  const wholeGeometryIds = useMemo(() => new Set(canvasVisibleCandidates.filter(candidate =>
    candidate.options.some(option => option.kind === "geometry")).map(candidate => candidate.elementId)), [canvasVisibleCandidates]);
  const includePaintedFill = paintedFillHit && session.draft.status === "active" &&
    (session.mode === "retarget" ||
      session.target?.role === "geometry" && session.target.expectedGeometryInterface !== "point");
  // The proof belongs to this particular active Pick request. A later
  // request cannot revive a retired painted-interior permission, even if
  // the pixels have not changed. Paint redraw equivalence remains owned by
  // DrawingCanvas's existing isCurrent receipt.
  const paintedPickAuthority = useMemo(() => includePaintedFill
    ? { requestId: session.request.requestId } : null, [includePaintedFill, session.request.requestId]);
  const paintAuthorityRef = useRef<typeof paintedPickAuthority>(null);
  useLayoutEffect(() => {
    paintAuthorityRef.current = paintedPickAuthority;
    return () => { paintAuthorityRef.current = null; };
  }, [paintedPickAuthority]);
  const geometryHitsAt = useCallback((screen: ScreenPoint) => {
    const hits = hitTestCanvasGeometryReceipts({
      screen,
      paintedFillHit: includePaintedFill && paintedPickAuthority ? (id, point) => {
        if (paintAuthorityRef.current !== paintedPickAuthority) return undefined;
        const geometry = wholeGeometryIds.has(id) ? candidateEvaluation.computedGeometry.get(id) : undefined;
        const hit = geometry ? paintedFillHit(geometry, point) : undefined;
        return hit ? {
          rank: hit.rank,
          isCurrent: () => paintAuthorityRef.current === paintedPickAuthority && hit.isCurrent()
        } : undefined;
      } : undefined,
      lines: overlay.overlayLines,
      arcs: overlay.overlayArcs,
      curves: overlay.overlayCurves,
      offsetLines: overlay.overlayOffsetLines,
      joinedPaths: overlay.overlayJoinedPaths,
      polylines: overlay.overlayPolylines,
      images: overlay.overlayImages,
      texts: overlay.overlayTexts,
      points: overlay.overlayPoints
    });
    // Retain the evidence belonging to the actual winning hit. A stroke
    // sharing an ID with an interior projection must not acquire fill proof.
    return filterReferencePickGeometryHits(hits, canvasVisibleCandidates)
      .map(hit => ({ ...hit, paintedFillIsCurrent: hit.paintedFillReceipt?.isCurrent }));
  }, [overlay, canvasVisibleCandidates, candidateEvaluation, includePaintedFill, paintedFillHit, paintedPickAuthority, wholeGeometryIds]);

  // A drawable hit can expose several authored choices (including bulk
  // versus an occurrence). The existing click classification is also the
  // authority for deciding whether a hover has one exact option to display.
  const geometryChoicesForHits = useCallback((geometryHits: ReturnType<typeof geometryHitsAt>) => {
    if (session.target?.syntax === "transformationTarget" && session.target?.role === "geometry") {
      const hitCandidates = geometryHits.flatMap((hit) => {
        const candidate = canvasVisibleCandidates.find((item) => item.elementId === hit.elementId);
        return candidate ? [candidate] : [];
      });
      const candidatePresentation = referencePickCandidatePresentationForHits(hitCandidates);
      const withPaintAuthority = (hit: PointerCandidateHit) => ({
        ...hit, paintedFillIsCurrent: geometryHits.find(geometry => geometry.elementId === hit.candidateElementId)?.paintedFillIsCurrent
      });
      return {
        hits: candidatePresentation.primary.map(presentedHit).map(withPaintAuthority),
        detailHits: candidatePresentation.details.map(presentedHit).map(withPaintAuthority)
      };
    }
    const seen = new Set<string>();
    const hits = geometryHits.flatMap(hit => {
      const candidate = canvasVisibleCandidates.find(item => item.elementId === hit.elementId);
      return candidate?.options.flatMap(option => {
        if (option.kind !== "geometry") return [];
        const key = referencePickDraftKey(option.reference);
        if (seen.has(key)) return [];
        seen.add(key);
        return [{ candidateElementId: candidate.elementId, option, paintedFillIsCurrent: hit.paintedFillIsCurrent }];
      }) ?? [];
    });
    return { hits, detailHits: [] };
  }, [canvasVisibleCandidates, session.target]);
  const hitAt = useCallback((screen: { x: number; y: number },
    unique?: (candidate: ReferencePickCandidate, option: ReferencePickCandidateOption, paintedFillIsCurrent?: () => boolean) => void): ReferencePickHover | null => {
    if (!session.target || session.target.expectedGeometryInterface === "point" && session.target.role !== "numericPropertyBase") {
      const hits = pointHitsAt(screen);
      const hit = hits[0];
      const candidate = hit && canvasVisibleCandidates.find((item) => item.elementId === hit.candidateElementId);
      if (candidate && hit) {
        if (hits.length === 1) unique?.(candidate, hit.option);
        return referencePickHoverForCanvasOption(candidate, hit.option);
      }
      if (session.target) return null;
    }
    if (session.target?.role === "numericPropertyBase") {
      const hit = pointHitsAt(screen)[0];
      const candidate = hit && canvasVisibleCandidates.find((item) => item.elementId === hit.candidateElementId);
      if (candidate && hit) return referencePickHoverForCanvasOption(candidate, hit.option);
    }

    const hits = geometryHitsAt(screen);
    const hit = hits[0];
    if (!hit) return null;
    const candidate = canvasVisibleCandidates.find((item) => item.elementId === hit.elementId);
    const option = candidate ? geometryOptionFor(candidate) : undefined;
    if (unique && candidate && hits.length === 1 && session.target && session.target.role !== "numericPropertyBase") {
      const choices = geometryChoicesForHits(hits);
      const exact = choices.hits[0] ?? choices.detailHits[0];
      if (choices.hits.length + choices.detailHits.length === 1 && exact?.candidateElementId === candidate.elementId) {
        unique(candidate, exact.option, exact.paintedFillIsCurrent);
      }
    }
    return candidate && option ? referencePickHoverForCanvasOption(candidate, option) : null;
  }, [geometryHitsAt, geometryChoicesForHits, pointHitsAt, canvasVisibleCandidates, session.target]);

  const numericPropertyForHit = useCallback((hover: ReferencePickHover | null) => {
    if (!hover) return null;
    const candidate = canvasVisibleCandidates.find((item) => item.elementId === hover.candidateElementId);
    return candidate ? numericPropertyOptionForHover(candidate, hover) : null;
  }, [canvasVisibleCandidates]);

  const activateNumericProperty = useCallback((
    property: NumericComputedGeometryProperty | undefined,
    menu = numericPropertyMenuRef.current
  ) => {
    if (!menu || menu.requestId !== session.request.requestId || session.draft.status !== "active") return;
    const properties = visibleNumericMenuProperties(menu, canvasVisibleCandidates);
    if (!properties.length) {
      setNumericPropertyMenu(null);
      return;
    }
    if (!property || !properties.includes(property)) return;
    onSelectNumericProperty?.(property);
    setNumericPropertyMenu(null);
    canvasFocusRef.current?.focus({ preventScroll: true });
  }, [canvasFocusRef, canvasVisibleCandidates, onSelectNumericProperty, session.draft.status, session.request.requestId, setNumericPropertyMenu]);

  const selectCandidateHit = useCallback((
    menu: Pick<ReferencePickCandidateMenu, "anchor" | "requestId">,
    hit: PointerCandidateHit,
    property?: NumericComputedGeometryProperty
  ) => {
    const candidate = canvasVisibleCandidates.find(item => item.elementId === hit.candidateElementId);
    if (!candidate || hit.paintedFillIsCurrent?.() === false) return;
    const hover = referencePickHoverForCanvasOption(candidate, hit.option);
    if (hit.paintedFillIsCurrent) onSelect(hover, hit.paintedFillIsCurrent);
    else onSelect(hover);
    if (hit.option.kind === "numericProperty") {
      const numericMenu = {
        anchor: menu.anchor,
        candidateElementId: hit.candidateElementId,
        reference: hit.option.reference,
        optionKey: referencePickCandidateOptionKey(hit.option),
        properties: hit.option.properties,
        activeIndex: 0,
        requestId: menu.requestId
      };
      if (property) activateNumericProperty(property, numericMenu);
      else setNumericPropertyMenu(numericMenu);
    }
    setCandidateMenu(null);
    canvasFocusRef.current?.focus({ preventScroll: true });
  }, [activateNumericProperty, canvasFocusRef, canvasVisibleCandidates, onSelect, setCandidateMenu, setNumericPropertyMenu]);

  const activateCandidate = useCallback((expected: PointerCandidateHit | null | undefined) => {
    const menu = candidateMenuRef.current;
    if (!menu || menu.requestId !== session.request.requestId || !expected) return;
    if (visibleReferencePickCandidateHits(menu, canvasVisibleCandidates).includes(expected)) {
      selectCandidateHit(menu, expected);
    }
  }, [canvasVisibleCandidates, selectCandidateHit, session.request.requestId]);

  const browseHits = candidateMenu?.browse ? candidateMenu.hits : null;
  const browseTree = useMemo(() => browseHits
    ? referencePickBrowseTree(liveBrowseHits(browseHits, canvasVisibleCandidates), session.stagedAuthoredMembers)
    : [], [browseHits, canvasVisibleCandidates, session.stagedAuthoredMembers]);
  const restoreCanvasFocus = useCallback(() => canvasFocusRef.current?.focus({ preventScroll: true }), [canvasFocusRef]);
  const browseMenuIsCurrent = useCallback((menu: ReferencePickCandidateMenu) =>
    menu.browse?.request === session.request && !session.target && session.draft.status === "active",
    [session.draft.status, session.request, session.target]);

  const navigateBrowseCandidate = useCallback((key: string | number, clickedId?: string) => {
    const menu = candidateMenuRef.current;
    if (!menu?.browse || !browseMenuIsCurrent(menu)) return;
    const browse = menu.browse;
    const rows = visibleReferencePickBrowseRows(browseTree, browse.expanded);
    const result = navigateReferencePickTree(rows, browse, key, clickedId);
    if (result?.kind === "activate") {
      selectCandidateHit(menu, result.node.hit, result.node.property);
    } else if (result?.kind === "navigate") {
      setCandidateMenu({ ...menu, browse: { request: session.request, ...result.state } });
    }
  }, [browseMenuIsCurrent, browseTree, selectCandidateHit, session.request, setCandidateMenu]);

  const cycleCandidate = useCallback((offset: number) => {
    const menu = candidateMenuRef.current;
    if (!menu || menu.requestId !== session.request.requestId) return;
    if (menu.browse) {
      navigateBrowseCandidate(offset);
      return;
    }
    const visibleHits = visibleReferencePickCandidateHits(menu, canvasVisibleCandidates);
    if (visibleHits.length === 0) {
      setCandidateMenu(null);
      return;
    }
    const current = menu.paintedNavigation ? menu.activeHit ? visibleHits.indexOf(menu.activeHit) : -1 : menu.activeIndex ?? 0;
    const index = current < 0
      ? offset < 0 ? visibleHits.length - 1 : 0
      : ((current + offset) % visibleHits.length + visibleHits.length) % visibleHits.length;
    setMenuRowPreview(null);
    setCandidateMenu({ ...menu, ...(menu.paintedNavigation ? { activeHit: visibleHits[index] } : { activeIndex: index }) });
  }, [canvasVisibleCandidates, navigateBrowseCandidate, session.request.requestId, setCandidateMenu]);

  const cycleNumericProperty = useCallback((offset: number) => {
    const menu = numericPropertyMenuRef.current;
    if (!menu || menu.requestId !== session.request.requestId) return;
    const properties = visibleNumericMenuProperties(menu, canvasVisibleCandidates);
    if (!properties.length) {
      setNumericPropertyMenu(null);
      return;
    }
    const next = ((menu.activeIndex + offset) % properties.length + properties.length) % properties.length;
    setNumericPropertyMenu({ ...menu, activeIndex: next });
  }, [canvasVisibleCandidates, session.request.requestId, setNumericPropertyMenu]);

  const handleReferencePickWheel = useCallback((event: WheelEvent) => {
    if (session.draft.status !== "active") return;
    const requestId = session.request.requestId;
    const popup = referencePickPopupForWheel(event);
    const numericMenu = numericPropertyMenuRef.current;
    if (numericMenu && numericMenu.requestId === requestId) {
      if (!popup) return;
      event.stopImmediatePropagation();
      if (referencePickPopupCanScroll(popup, event)) return;
      event.preventDefault();
      const next = candidateWheelDeltaFor({
        remainder: numericPropertyWheelRemainderRef.current,
        deltaY: event.deltaY,
        deltaMode: event.deltaMode,
        viewportHeight: viewportSize.height
      });
      numericPropertyWheelRemainderRef.current = next.remainder;
      if (next.cycles !== 0) cycleNumericProperty(next.cycles);
      return;
    }
    const pointMenu = candidateMenuRef.current;
    if (!pointMenu || pointMenu.requestId !== requestId || !popup) return;
    event.stopImmediatePropagation();
    if (referencePickPopupCanScroll(popup, event)) return;
    event.preventDefault();
    const next = candidateWheelDeltaFor({
      remainder: candidateWheelRemainderRef.current,
      deltaY: event.deltaY,
      deltaMode: event.deltaMode,
      viewportHeight: viewportSize.height
    });
    candidateWheelRemainderRef.current = next.remainder;
    if (next.cycles !== 0) cycleCandidate(next.cycles);
  }, [cycleNumericProperty, cycleCandidate, session.draft.status, session.request.requestId, viewportSize.height]);

  useEffect(() => {
    const viewport = canvasFocusRef.current;
    if (!viewport || session.draft.status !== "active") return;
    viewport.addEventListener("wheel", handleReferencePickWheel, { capture: true, passive: false });
    return () => viewport.removeEventListener("wheel", handleReferencePickWheel, { capture: true });
  }, [canvasFocusRef, handleReferencePickWheel, session.draft.status]);

  useEffect(() => {
    candidateWheelRemainderRef.current = 0;
    numericPropertyWheelRemainderRef.current = 0;
    if (candidateMenuRef.current?.requestId !== session.request.requestId) {
      candidateMenuRef.current = null;
    }
    if (numericPropertyMenuRef.current?.requestId !== session.request.requestId) {
      numericPropertyMenuRef.current = null;
    }
  }, [session.draft.status, session.request.requestId]);

  useEffect(() => {
    const viewport = canvasFocusRef.current;
    if (!viewport || session.draft.status !== "active" || session.request.preserveSourceFocus) return;
    viewport.focus({ preventScroll: true });
  }, [canvasFocusRef, session.request.preserveSourceFocus, session.request.requestId, session.draft.status]);

  useEffect(() => {
    const viewport = canvasFocusRef.current;
    if (!viewport || session.draft.status !== "active") return;

    const handlePointerMove = (event: PointerEvent) => {
      if (eventTargetsReferencePickUi(event)) {
        setPointerCandidateCursor(false);
        setHoverPreview(null);
        return;
      }
      const preview: { value: HoverCandidatePreview | null } = { value: null };
      const next = hitAt(pointerScreenPoint(event, viewport), candidatePreviewSupported ? (candidate, option, paintedFillIsCurrent) => {
        preview.value = { request: session.request, candidate, option,
          visibleCandidates: canvasVisibleCandidates, evaluation, screenFrame: candidateScreenFrame,
          fillAvailable: Boolean(includePaintedFill), paintedFillIsCurrent };
      } : undefined);
      const wanted = preview.value;
      setHoverPreview(previous => previous?.request === wanted?.request &&
        previous?.candidate === wanted?.candidate && previous?.option === wanted?.option &&
        previous?.evaluation === wanted?.evaluation && previous?.screenFrame === wanted?.screenFrame &&
        previous?.fillAvailable === wanted?.fillAvailable &&
        previous?.paintedFillIsCurrent === wanted?.paintedFillIsCurrent &&
        previous?.visibleCandidates.length === wanted?.visibleCandidates.length &&
        previous?.visibleCandidates.every((candidate,index) => candidate === wanted?.visibleCandidates[index]) !== false
        ? previous : wanted);
      setPointerCandidateCursor(next !== null);
      if (!sameReferencePickHover(next, session.draft.hover)) onHover(next);
    };
    const handlePointerLeave = () => {
      setPointerCandidateCursor(false);
      setHoverPreview(null);
      if (session.draft.hover) onHover(null);
    };
    const handlePointerDown = (event: PointerEvent) => {
      if (event.button !== 0) return;
      const pointMenu = candidateMenuRef.current;
      if (pointMenu && pointMenu.requestId === session.request.requestId) {
        if (eventTargetsReferencePickUi(event)) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        setCandidateMenu(null);
        viewport.focus();
        return;
      }
      const numericMenu = numericPropertyMenuRef.current;
      if (numericMenu && numericMenu.requestId === session.request.requestId && eventTargetsReferencePickUi(event)) return;
      if (eventTargetsReferencePickUi(event)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      const screen = pointerScreenPoint(event, viewport);
      if (!session.target) {
        const geometryHits = geometryHitsAt(screen).flatMap(hit => {
          const candidate = canvasVisibleCandidates.find(candidate => candidate.elementId === hit.elementId);
          return candidate?.options.flatMap(option =>
            option.kind === "geometry" || (option.kind === "numericProperty" && option.subgeometry.kind === "body")
              ? [{ candidateElementId: candidate.elementId, option, paintedFillIsCurrent: hit.paintedFillIsCurrent }] : []
          ) ?? [];
        });
        const seen = new Set<string>();
        const hits = [...pointHitsAt(screen), ...geometryHits].filter(hit => {
          const key = JSON.stringify([hit.candidateElementId, referencePickCandidateOptionKey(hit.option)]);
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        });
        const menu = { anchor: screen, hits, detailHits: [], detailsExpanded: false, requestId: session.request.requestId };
        setNumericPropertyMenu(null);
        if (hits.length > 1) {
          setCandidateMenu(session.mode === "retarget" ? menu : { ...menu, browse: { request: session.request, expanded: new Set() } });
        } else if (hits[0]) {
          selectCandidateHit(menu, hits[0]);
        } else {
          onSelect(null);
        }
        viewport.focus();
        return;
      }
      if (session.target?.expectedGeometryInterface === "point" && session.target.role !== "numericPropertyBase") {
        const hits = pointHitsAt(screen);
        if (hits.length > 1) {
          setCandidateMenu({
            anchor: screen, hits: session.target.syntax === "transformationTarget" ? hits : rankPointHits?.(hits) ?? hits, detailHits: [], detailsExpanded: false,
            requestId: session.request.requestId
          });
        } else {
          const hit = hits[0];
          const candidate = hit && canvasVisibleCandidates.find((item) => item.elementId === hit.candidateElementId);
          onSelect(candidate && hit ? referencePickHoverForCanvasOption(candidate, hit.option) : null);
        }
      } else {
        if (session.target?.role !== "numericPropertyBase") {
          const { hits, detailHits } = geometryChoicesForHits(geometryHitsAt(screen));
          if (hits.length + detailHits.length > 1) {
            setCandidateMenu({
              anchor: screen, hits, detailHits, detailsExpanded: false,
              requestId: session.request.requestId
            });
          } else {
            const hit = hits[0] ?? detailHits[0];
            const candidate = hit && canvasVisibleCandidates.find(item => item.elementId === hit.candidateElementId);
            const hover = candidate && hit ? referencePickHoverForCanvasOption(candidate, hit.option) : null;
            if (hit?.paintedFillIsCurrent) onSelect(hover, hit.paintedFillIsCurrent);
            else onSelect(hover);
          }
          viewport.focus();
          return;
        }
        const semanticHits = pointHitsAt(screen);
        if (semanticHits.length > 1) {
          setCandidateMenu({
            anchor: screen,
            hits: semanticHits,
            detailHits: [],
            detailsExpanded: false,
            requestId: session.request.requestId
          });
          viewport.focus();
          return;
        }
        const semanticHit = semanticHits[0];
        const semanticCandidate = semanticHit && canvasVisibleCandidates.find((item) => item.elementId === semanticHit.candidateElementId);
        const hit = semanticCandidate && semanticHit
          ? referencePickHoverForCanvasOption(semanticCandidate, semanticHit.option)
          : hitAt(screen);
        const option = numericPropertyForHit(hit);
        setNumericPropertyMenu(
          session.target?.role === "numericPropertyBase" &&
          session.target?.numericProperty?.kind === "propertySelectionRequired" &&
          hit &&
          option
            ? {
                anchor: screen,
                candidateElementId: hit.candidateElementId,
                reference: hit.reference,
                optionKey: referencePickCandidateOptionKey(option),
                properties: option.properties,
                activeIndex: 0,
                requestId: session.request.requestId
              }
            : null
        );
        onSelect(hit);
      }
      viewport.focus();
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      const numericMenu = numericPropertyMenuRef.current;
      if (numericMenu && numericMenu.requestId === session.request.requestId) {
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault();
          event.stopImmediatePropagation();
          cycleNumericProperty(event.key === "ArrowDown" ? 1 : -1);
          return;
        }
        if (event.key === "Enter") {
          event.preventDefault();
          event.stopImmediatePropagation();
          const properties = visibleNumericMenuProperties(numericMenu, canvasVisibleCandidates);
          activateNumericProperty(properties[numericMenu.activeIndex % properties.length]);
          return;
        }
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopImmediatePropagation();
          setNumericPropertyMenu(null);
          onSelect(null);
          viewport.focus();
          return;
        }
      }
      const pointMenu = candidateMenuRef.current;
      if (pointMenu && pointMenu.requestId === session.request.requestId) {
        const disclosureFocused = event.target instanceof Element && Boolean(
          event.target.closest("[data-reference-pick-disclosure='true']")
        );
        if (
          pointMenu.detailHits.length > 0 && disclosureFocused &&
          (event.key === "Enter" || event.key === " ")
        ) {
          event.preventDefault();
          event.stopImmediatePropagation();
          toggleCandidateDetails();
          return;
        }
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault();
          event.stopImmediatePropagation();
          cycleCandidate(event.key === "ArrowDown" ? 1 : -1);
          return;
        }
        if (pointMenu.browse && ["Enter", "ArrowLeft", "ArrowRight"].includes(event.key)) {
          event.preventDefault();
          event.stopImmediatePropagation();
          navigateBrowseCandidate(event.key);
          return;
        }
        if (event.key === "Enter") {
          const focusedOptionOwnsEnter = event.target instanceof Element && Boolean(
            event.target.closest("[data-reference-pick-focused-option='true']")
          );
          if (focusedOptionOwnsEnter) return;
          event.preventDefault();
          event.stopImmediatePropagation();
          const liveHits = visibleReferencePickCandidateHits(pointMenu, canvasVisibleCandidates);
          activateCandidate(pointMenu.paintedNavigation ? pointMenu.activeHit
            : liveHits[(pointMenu.activeIndex ?? 0) % liveHits.length]);
          return;
        }
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopImmediatePropagation();
          setCandidateMenu(null);
          viewport.focus();
          return;
        }
      }
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopImmediatePropagation();
        onCancel();
        return;
      }
      if (eventTargetsReferencePickUi(event)) return;
      if (event.key === "Enter") {
        const canConfirm = session.draft.role === "numericPropertyBase"
          ? Boolean(session.draft.numericProperty?.draft)
          : session.draft.multiplicity === "multiple" || session.draft.draftReferences.length === 1;
        if (!canConfirm) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        onConfirm();
      }
    };

    viewport.addEventListener("pointermove", handlePointerMove, true);
    viewport.addEventListener("pointerleave", handlePointerLeave, true);
    viewport.addEventListener("pointerdown", handlePointerDown, true);
    window.addEventListener("keydown", handleKeyDown, true);
    return () => {
      viewport.removeEventListener("pointermove", handlePointerMove, true);
      viewport.removeEventListener("pointerleave", handlePointerLeave, true);
      viewport.removeEventListener("pointerdown", handlePointerDown, true);
      window.removeEventListener("keydown", handleKeyDown, true);
    };
  }, [candidatePreviewSupported, candidateScreenFrame, evaluation, includePaintedFill,
    activateNumericProperty,
    activateCandidate,
    canvasFocusRef,
    cycleNumericProperty,
    cycleCandidate,
    hitAt,
    geometryHitsAt,
    geometryChoicesForHits,
    navigateBrowseCandidate,
    numericPropertyForHit,
    onCancel,
    onConfirm,
    onHover,
    onSelect,
    pointHitsAt,
    rankPointHits,
    selectCandidateHit,
    canvasVisibleCandidates,
    session.draft,
    session.mode,
    session.request,
    session.target,
    setNumericPropertyMenu,
    setPointerCandidateCursor,
    setCandidateMenu,
    toggleCandidateDetails
  ]);

  const draftKeys = useMemo(
    () => new Set([
      ...session.draft.draftReferences.map(referencePickDraftKey),
      ...(session.draft.numericProperty?.draft ? [referencePickDraftKey(session.draft.numericProperty.draft.reference)] : [])
    ]),
    [session.draft.draftReferences, session.draft.numericProperty]
  );
  const hoverKey = session.draft.hover
    ? `${session.draft.hover.candidateElementId}:${referencePickDraftKey(session.draft.hover.reference)}`
    : null;
  const geometryStateByElementId = useMemo(() => {
    const result = new Map<string, { candidate: boolean; draft: boolean; hover: boolean }>();
    for (const candidate of canvasVisibleCandidates) {
      const option = geometryOptionFor(candidate);
      if (!option) continue;
      result.set(candidate.elementId, {
        candidate: true,
        draft: candidate.options.some(item => draftKeys.has(referencePickDraftKey(item.reference))),
        hover: candidate.options.some(item => hoverKey === `${candidate.elementId}:${referencePickDraftKey(item.reference)}`)
      });
    }
    return result;
  }, [draftKeys, hoverKey, canvasVisibleCandidates]);
  const generatedGeometryIdentityCandidates = useMemo(() => {
    if (!showCanvasGeometryNames) return [];
    const authoredElementIds = new Set(elements.map((element) => element.id));
    const seenElementIds = new Set<string>();
    return overlay.overlayIdentityCandidates.filter((candidate: CanvasIdentityCandidate) => {
      if (
        candidate.kind === "point" ||
        !candidate.name?.trim() ||
        authoredElementIds.has(candidate.elementId) ||
        !geometryStateByElementId.has(candidate.elementId) ||
        seenElementIds.has(candidate.elementId)
      ) return false;
      seenElementIds.add(candidate.elementId);
      return true;
    });
  }, [elements, geometryStateByElementId, overlay.overlayIdentityCandidates, showCanvasGeometryNames]);

  const geometryStyle = (elementId: string) => {
    const state = geometryStateByElementId.get(elementId);
    if (!state) return null;
    if (state.draft) return {
      stroke: "var(--canvas-selection)",
      strokeWidth: 5,
      opacity: 0.9,
      strokeDasharray: undefined
    };
    if (state.hover) return {
      stroke: "var(--canvas-pick-candidate)",
      strokeWidth: 4,
      opacity: 0.95,
      strokeDasharray: "8 4"
    };
    return {
      stroke: "var(--canvas-pick-candidate)",
      strokeWidth: 2.5,
      opacity: 1,
      strokeDasharray: undefined
    };
  };

  const renderGeometry = (previewElementId?: string) => {
    const styleFor = (elementId: string) => previewElementId === undefined
      ? geometryStyle(elementId)
      : elementId === previewElementId ? {
        "data-reference-pick-menu-preview": elementId,
        stroke: "var(--canvas-pick-candidate)",
        strokeWidth: 4,
        opacity: 0.95,
        strokeDasharray: "8 4"
      } : null;
    return (
      <>
        {overlay.overlayLines.map(({ line, start, end }) => {
          const style = styleFor(line.elementId);
          return style ? (
            <line key={`reference-pick-line-${line.elementId}`} x1={start.x} y1={start.y} x2={end.x} y2={end.y} {...style} />
          ) : null;
        })}
        {overlay.overlayArcs.map(({ arc, points }) => {
          const style = styleFor(arc.elementId);
          return style ? (
            <polyline key={`reference-pick-arc-${arc.elementId}`} points={points.map((point) => `${point.x},${point.y}`).join(" ")} fill="none" {...style} />
          ) : null;
        })}
        {overlay.overlayCurves.map(({ curve, points }) => {
          const style = styleFor(curve.elementId);
          return style ? (
            <polyline key={`reference-pick-curve-${curve.elementId}`} points={points.map((point) => `${point.x},${point.y}`).join(" ")} fill="none" {...style} />
          ) : null;
        })}
        {overlay.overlayOffsetLines.map(({ line, points }) => {
          const style = styleFor(line.elementId);
          return style ? (
            <polyline key={`reference-pick-offset-${line.elementId}`} points={points.map((point) => `${point.x},${point.y}`).join(" ")} fill="none" {...style} />
          ) : null;
        })}
        {overlay.overlayJoinedPaths.map(({ line, points }) => {
          const style = styleFor(line.elementId);
          return style ? (
            <polyline key={`reference-pick-joined-path-${line.elementId}`} points={points.map((point) => `${point.x},${point.y}`).join(" ")} fill="none" {...style} />
          ) : null;
        })}
        {overlay.overlayPolylines.map(({ polyline, points }) => {
          const style = styleFor(polyline.elementId);
          return style ? (
            <polyline key={`reference-pick-polyline-${polyline.elementId}`} points={points.map((point) => `${point.x},${point.y}`).join(" ")} fill="none" {...style} />
          ) : null;
        })}
      </>
    );
  };

  type ReferencePickOverlayPoint = {
    candidateElementId: string;
    option: ReferencePickPointHit["option"];
  };
  const pointOptions = useMemo<ReferencePickOverlayPoint[]>(() => canvasVisibleCandidates.flatMap((candidate) =>
    candidate.options.flatMap<ReferencePickOverlayPoint>((option): ReferencePickOverlayPoint[] => {
      if (option.kind === "point") return [{ candidateElementId: candidate.elementId, option }];
      if (option.kind === "numericProperty" && option.point) {
        return [{ candidateElementId: candidate.elementId, option: { ...option, point: option.point } }];
      }
      return [];
    })
  ), [canvasVisibleCandidates]);
  useLayoutEffect(() => {
    const pointMenu = candidateMenuRef.current;
    if (pointMenu && !pointMenu.browse && (pointMenu.requestId !== session.request.requestId || session.draft.status !== "active")) {
      setCandidateMenu(null);
    } else if (pointMenu?.browse) {
      const hits = browseMenuIsCurrent(pointMenu) ? liveBrowseHits(pointMenu.hits, canvasVisibleCandidates) : [];
      if (!hits.length) {
        setCandidateMenu(null);
      } else if (hits.length !== pointMenu.hits.length || hits.some((hit, index) => hit !== pointMenu.hits[index])) {
        setCandidateMenu({ ...pointMenu, hits });
      }
    } else if (pointMenu && pointMenu.requestId === session.request.requestId) {
      const hits = visibleReferencePickCandidateHits(pointMenu, canvasVisibleCandidates);
      if (!hits.length) setCandidateMenu(null);
      else if (pointMenu.activeHit && !hits.includes(pointMenu.activeHit)) {
        // Removing a row must not move keyboard authority onto a different
        // candidate. Arrow/wheel navigation or an exact row click rearms it.
        setCandidateMenu({ ...pointMenu, activeHit: null });
      }
    }
    const propertyMenu = numericPropertyMenuRef.current;
    if (propertyMenu && propertyMenu.requestId === session.request.requestId) {
      const properties = visibleNumericMenuProperties(propertyMenu, canvasVisibleCandidates);
      if (!properties.length) setNumericPropertyMenu(null);
      else if (properties.length !== propertyMenu.properties.length) {
        setNumericPropertyMenu({ ...propertyMenu, properties, activeIndex: propertyMenu.activeIndex % properties.length });
      }
    }
  }, [browseMenuIsCurrent, canvasVisibleCandidates, includePaintedFill, paintedFillHit, session.draft.status, session.request.requestId, setCandidateMenu, setNumericPropertyMenu]);

  // DrawingCanvas commits its new paint scope in the parent layout phase.
  // Drop expired fill rows once that scope is installed, not while rendering
  // against the previous complete paint receipt.
  useEffect(() => {
    const menu = candidateMenuRef.current;
    if (!menu || menu.browse || menu.requestId !== session.request.requestId) return;
    const current = (hit: PointerCandidateHit) => hit.paintedFillIsCurrent?.() ?? true;
    const hits = menu.hits.filter(current), detailHits = menu.detailHits.filter(current);
    if (hits.length === menu.hits.length && detailHits.length === menu.detailHits.length) return;
    if (!hits.length && !detailHits.length) {
      setCandidateMenu(null);
      return;
    }
    setCandidateMenu({
      ...menu, hits, detailHits,
      activeHit: menu.activeHit && current(menu.activeHit) ? menu.activeHit : null
    });
  }, [paintedFillHit, session.request.requestId, setCandidateMenu]);

  const currentBrowseMenu = candidateMenu?.browse && browseMenuIsCurrent(candidateMenu) ? candidateMenu : null;
  const browseRows = currentBrowseMenu?.browse
    ? visibleReferencePickBrowseRows(browseTree, currentBrowseMenu.browse.expanded)
    : [];
  const browseActiveRow = activeBrowseRow(browseRows, currentBrowseMenu?.browse?.activeId);
  const browseRowDetail = (node: ReferencePickBrowseRow["node"]) => {
    if (node.kind === "branch") return [
      node.explanation && referencePickCandidateExplanationText(node.explanation, presentation),
      node.drawableLabel
    ].filter(Boolean).join(" · ");
    const { hit, property } = node;
    const detail = property
      ? [referencePickAuthoredText(hit.option.reference, property, session.stagedAuthoredMembers), referencePickPropertyHelp(property, presentation)]
      : ["正規参照"];
    return [...detail, referencePickAuthorityLabel(hit)].filter(Boolean).join(" · ");
  };
  const candidateMenuHits = candidateMenu && !candidateMenu.browse && session.draft.status === "active" && candidateMenu.requestId === session.request.requestId
    ? visibleReferencePickCandidateHits(candidateMenu, canvasVisibleCandidates)
    : [];
  const currentCandidateMenu = session.draft.status === "active" && candidateMenu?.requestId === session.request.requestId
    ? candidateMenuHits.length > 0 ? candidateMenu : null
    : null;
  const visibleCandidateMenuHits = currentCandidateMenu ? candidateMenuHits : [];
  const activeCandidateIndex = !currentCandidateMenu ? -1 : currentCandidateMenu.paintedNavigation
    ? currentCandidateMenu.activeHit ? visibleCandidateMenuHits.indexOf(currentCandidateMenu.activeHit) : -1
    : (currentCandidateMenu.activeIndex ?? 0) % visibleCandidateMenuHits.length;
  const livePreviewHit = menuRowPreview ? visibleCandidateMenuHits.find(hit =>
    hit.candidateElementId === menuRowPreview.elementId &&
    referencePickCandidateOptionKey(hit.option) === menuRowPreview.optionKey
  ) : undefined;
  // Discard the row identity before paint; a removed option must not reclaim
  // the preview if a later visibility update makes it eligible again.
  if (menuRowPreview && !livePreviewHit) setMenuRowPreview(null);
  const previewHit = livePreviewHit ?? visibleCandidateMenuHits[activeCandidateIndex];
  const previewOption = previewHit && canvasVisibleCandidates.find(candidate =>
    candidate.elementId === previewHit.candidateElementId
  )?.options.find(option => referencePickCandidateOptionKey(option) === referencePickCandidateOptionKey(previewHit.option));
  const menuPreviewCandidate = previewHit && canvasVisibleCandidates.find(candidate =>
    candidate.elementId === previewHit.candidateElementId);
  const showCandidatePreview = candidatePreviewSupported && session.draft.status === "active";
  const liveHoverPreview = hoverPreview && hoverPreview.request === session.request &&
    hoverPreview.evaluation === evaluation && hoverPreview.screenFrame === candidateScreenFrame &&
    hoverPreview.fillAvailable === Boolean(includePaintedFill) && hoverPreview.paintedFillIsCurrent?.() !== false &&
    canvasVisibleCandidates.length === hoverPreview.visibleCandidates.length &&
    canvasVisibleCandidates.every((candidate, index) => candidate === hoverPreview.visibleCandidates[index]) &&
    canvasVisibleCandidates.includes(hoverPreview.candidate) &&
    hoverPreview.candidate.options.includes(hoverPreview.option) ? hoverPreview : null;
  if (hoverPreview && !liveHoverPreview) setHoverPreview(null);
  const displayCandidate = !showCandidatePreview ? undefined : candidateMenu || numericPropertyMenu
    ? menuPreviewCandidate : liveHoverPreview?.candidate;
  const displayOption = !showCandidatePreview ? undefined : candidateMenu || numericPropertyMenu
    ? previewOption : liveHoverPreview?.option;
  useLayoutEffect(() => {
    onCandidatePreview?.(displayCandidate && displayOption && displayOption.kind !== "numericProperty"
      ? { request:session.request, candidate:displayCandidate, option:displayOption } : null);
  }, [displayCandidate, displayOption, session.request, onCandidatePreview]);
  useLayoutEffect(() => () => onCandidatePreview?.(null), [onCandidatePreview]);
  const previewPoint = previewOption && previewOption.kind !== "geometry" && previewOption.point
    ? worldToScreen(previewOption.point, viewportSize, canvasViewport)
    : null;
  const onOptionPreview = (index: number, input: "pointer" | "focus", active: boolean) => {
    const hit = visibleCandidateMenuHits[index];
    if (!hit || candidateMenuRef.current !== currentCandidateMenu) return;
    const elementId = hit.candidateElementId;
    const optionKey = referencePickCandidateOptionKey(hit.option);
    setMenuRowPreview(previous => active ? { elementId, optionKey, input }
      : previous?.elementId === elementId && previous.optionKey === optionKey && previous.input === input
        ? null : previous);
  };
  const candidateOwnersByOptionKey = new Map<string, Set<string>>();
  for (const hit of [
    ...(currentCandidateMenu?.hits ?? []),
    ...(currentCandidateMenu?.detailHits ?? [])
  ]) {
    const key = referencePickCandidateOptionKey(hit.option);
    const owners = candidateOwnersByOptionKey.get(key) ?? new Set<string>();
    owners.add(hit.candidateElementId);
    candidateOwnersByOptionKey.set(key, owners);
  }
  const candidateOwnerNamesById = new Map<string, string>();
  for (const geometry of evaluation.computedGeometry.values()) {
    const name = geometry.name.trim();
    if (name) candidateOwnerNamesById.set(geometry.elementId, name);
  }
  for (const element of elements) {
    const name = element.name.trim();
    if (name && !candidateOwnerNamesById.has(element.id)) candidateOwnerNamesById.set(element.id, name);
  }
  const candidateOwnerDetailFor = (hit: ReferencePickCandidateMenuHit) => {
    const owners = candidateOwnersByOptionKey.get(referencePickCandidateOptionKey(hit.option));
    if (!owners || owners.size <= 1) return "";
    const path=hit.option.presentationPath;
    if(path){
      const source=[...path.scopes.map(scope=>scope.label),path.name].join("::");
      const ordinal=[...owners].indexOf(hit.candidateElementId)+1;
      const caption=path.occurrenceLabel??(source!==referencePickAuthoredText(hit.option.reference,undefined,session.stagedAuthoredMembers)
        ? source:undefined);
      // An ordinal is local to this exact menu; it is never a runtime or
      // authored reference selector. Equal readable captions stay distinguishable.
      return caption?`${caption} · #${ordinal}`:`#${ordinal}`;
    }
    const referenceName = referencePickAuthoredText(hit.option.reference, undefined, session.stagedAuthoredMembers);
    const ownerNames = [...owners].map(ownerId => candidateOwnerNamesById.get(ownerId) ?? "");
    const hasDistinctReadableOwnerNames = ownerNames.every(name => name && name !== referenceName) &&
      new Set(ownerNames).size === ownerNames.length;
    return hasDistinctReadableOwnerNames
      ? candidateOwnerNamesById.get(hit.candidateElementId) ?? hit.candidateElementId
      : hit.candidateElementId;
  };
  const pointMenuCandidates = visibleCandidateMenuHits.map((hit, index) => ({
    id: `${index}-${hit.candidateElementId}-${referencePickCandidateOptionKey(hit.option)}`,
    name: referencePickAuthoredText(hit.option.reference, undefined, session.stagedAuthoredMembers),
    detail: [
      hit.explanation ? referencePickCandidateExplanationText(hit.explanation, presentation) : "",
      hit.option.label.trim() !== referencePickAuthoredText(hit.option.reference, undefined, session.stagedAuthoredMembers)
        ? hit.option.label.trim()
        : "",
      candidateOwnerDetailFor(hit)
    ].filter(Boolean).join(" · ")
  }));
  const numericMenuProperties = numericPropertyMenu && session.draft.status === "active" &&
    numericPropertyMenu.requestId === session.request.requestId
    ? visibleNumericMenuProperties(numericPropertyMenu, canvasVisibleCandidates)
    : [];
  const currentNumericPropertyMenu = numericMenuProperties.length > 0 && numericPropertyMenu
    ? { ...numericPropertyMenu, properties: numericMenuProperties }
    : null;
  const numericPropertyMenuCandidates = currentNumericPropertyMenu?.properties.map((property, index) => ({
    id: `${index}-${property}`,
    name: [session.stagedAuthoredMembers
      ? referencePickAuthoredText(currentNumericPropertyMenu.reference, property, session.stagedAuthoredMembers)
      : property, referencePickPropertyHelp(property, presentation)].filter(Boolean).join(" — "),
    detail: referencePickAuthoredText(currentNumericPropertyMenu.reference, undefined, session.stagedAuthoredMembers)
  })) ?? [];
  const geometryMenuLabel = presentation?.text(
    "canvas.referencePick.menu.geometryCandidates", "Reference Pick geometry candidates"
  ) ?? "Reference Pick geometry candidates";
  return (
    <>
      <svg
        data-reference-pick-visuals="true"
        viewBox={`0 0 ${viewportSize.width} ${viewportSize.height}`}
        style={{
          ...canvasThemeCssVariables(canvasTheme),
          position: "absolute",
          inset: 0,
          width: "100%",
          height: "100%",
          pointerEvents: "none",
          overflow: "visible"
        }}
        aria-hidden="true"
      >
        {renderGeometry()}
        {generatedGeometryIdentityCandidates.map((candidate) => (
          <text
            key={`reference-pick-geometry-identity-${candidate.elementId}`}
            data-reference-pick-geometry-identity={candidate.elementId}
            x={candidate.representativeScreen.x + 8}
            y={candidate.representativeScreen.y - 8}
            fill="var(--canvas-foreground)"
            style={{ fontSize: 12, pointerEvents: "none" }}
          >
            {candidate.name}
          </text>
        ))}
        {pointOptions.map(({ candidateElementId, option }) => {
          const candidate = canvasVisibleCandidates.find((item) => item.elementId === candidateElementId);
          if (!candidate) return null;
          const screen = worldToScreen(option.point, viewportSize, canvasViewport);
          const key = referencePickDraftKey(option.reference);
          const isDraft = draftKeys.has(key);
          const isHover = sameReferencePickHover(
            session.draft.hover,
            referencePickHoverForCanvasOption(candidate, option)
          );
          return (
            <circle
              key={`reference-pick-point-${candidateElementId}-${referencePickCandidateOptionKey(option)}`}
              cx={screen.x}
              cy={screen.y}
              r={isDraft ? 7 : isHover ? 8 : 6}
              fill={isDraft ? "var(--canvas-selection)" : "var(--canvas-background)"}
              stroke={isDraft ? "var(--canvas-selection)" : "var(--canvas-pick-candidate)"}
              strokeWidth={isDraft ? 2.5 : isHover ? 3 : 1.5}
              opacity={isDraft || isHover ? 0.95 : 0.72}
            />
          );
        })}
        {previewHit && previewPoint ? (
          <CanvasPointCandidatePreview candidateId={previewHit.candidateElementId} screen={previewPoint} />
        ) : previewHit && previewOption ? renderGeometry(previewHit.candidateElementId) : null}
      </svg>
      {session.draft.status === "active" ? (
        <>
          <div
            data-reference-pick-frame="true"
            aria-hidden="true"
            style={{
              ...canvasThemeCssVariables(canvasTheme),
              position: "absolute",
              inset: 0,
              boxSizing: "border-box",
              border: "4px solid var(--canvas-accent)",
              pointerEvents: "none",
              zIndex: 4
            }}
          />
        </>
      ) : null}
      {currentBrowseMenu?.browse && browseActiveRow ? (
        <div data-reference-pick-ui="true">
          <VSCodeReferencePickCandidateTree
            anchor={currentBrowseMenu.anchor}
            viewportSize={viewportSize}
            visibleTopInset={visibleTopInset}
            rows={browseRows}
            expanded={currentBrowseMenu.browse.expanded}
            activeId={browseActiveRow.node.id}
            ariaLabel={geometryMenuLabel}
            detailFor={browseRowDetail}
            onActivate={id => navigateBrowseCandidate("click", id)}
            onRestoreFocus={restoreCanvasFocus}
          />
        </div>
      ) : null}
      {currentCandidateMenu ? (
        <div data-reference-pick-ui="true">
          <CanvasOverlapCandidateMenu
            anchor={currentCandidateMenu.anchor}
            candidates={pointMenuCandidates}
            activeIndex={activeCandidateIndex}
            viewportSize={viewportSize}
            visibleTopInset={visibleTopInset}
            idPrefix="reference-pick-point-candidate"
            className="reference-pick-candidate-menu"
            referencePickAffordance
            ariaLabel={session.target?.expectedGeometryInterface === "point" || session.target?.role === "numericPropertyBase"
              ? presentation?.text("canvas.referencePick.menu.pointCandidates", "Reference Pick point candidates") ?? "Reference Pick point candidates"
              : geometryMenuLabel}
            disclosure={currentCandidateMenu.detailHits.length > 0 ? {
              label: presentation?.text(
                "canvas.referencePick.menu.otherCandidates",
                "Other candidates / Details"
              ) ?? "Other candidates / Details",
              expanded: currentCandidateMenu.detailsExpanded,
              onToggle: toggleCandidateDetails
            } : undefined}
            activateFocusedOptionOnEnter={currentCandidateMenu.detailHits.length > 0}
            onFocusViewport={() => canvasFocusRef.current?.focus()}
            onOptionPreview={onOptionPreview}
            onActivate={index => activateCandidate(visibleCandidateMenuHits[index])}
          />
        </div>
      ) : null}
      {currentNumericPropertyMenu ? (
        <div data-reference-pick-ui="true">
          <CanvasOverlapCandidateMenu
            anchor={currentNumericPropertyMenu.anchor}
            candidates={numericPropertyMenuCandidates}
            activeIndex={currentNumericPropertyMenu.activeIndex}
            viewportSize={viewportSize}
            visibleTopInset={visibleTopInset}
            idPrefix="reference-pick-numeric-property"
            referencePickAffordance
            ariaLabel={presentation?.text(
              "canvas.referencePick.menu.numericProperties",
              "Reference Pick numeric properties"
            ) ?? "Reference Pick numeric properties"}
            onFocusViewport={() => canvasFocusRef.current?.focus()}
            onActivate={index => activateNumericProperty(numericMenuProperties[index])}
          />
        </div>
      ) : null}
    </>
  );
};
