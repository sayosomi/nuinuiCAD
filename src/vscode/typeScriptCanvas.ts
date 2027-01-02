import type {ColdProbeIntent,ColdProbePreparation,ColdProbeReply} from '../../packages/pattern-runtime/src/cold-probe-contract'
import {continuesNativeSourceDisplay,type NativeSourceDisplayScope} from './typeScriptNativeSourceDisplay'
import { installPairedDragBrowserObserver,pairedDragFocusEvidence } from "../performance/pairedDragBrowserInstall";
import { typescriptPairedDragPaintGeometry } from "../performance/pairedDragGeometry";
import {typescriptPairedCanvasGeometry,type PairedCanvasGeometry} from "../performance/pairedCanvasGeometry";
import type {BenchmarkRenderSurface} from "../performance/benchmarkResultSchema";
import type {PrivateCenterPath} from '../../packages/pattern-runtime/src/demand-source-observation'
import {cartesianRole,motionNumber,observedMotionNumber,type MotionNumber,type SelectiveMotionRole} from '../../packages/pattern-runtime/src/contracts'
import {computedRevealAt,type ComputedReveal} from '../../packages/pattern-runtime/src/computed-reveal'
import type {CoordinateCreationScope} from '../../packages/pattern-runtime/src/coordinate-point-evidence'
import {acceptedPointCreationArtifact} from './typeScriptPointCreationProof'
import {PreviewArtifactReceiver,type PreviewArtifactKey,type PreviewArtifactPayload,type ResolvedPreviewArtifact} from './typeScriptPreviewArtifact'
import {nativeDragShortcut,nativeEditableHistoryShortcut} from './typeScriptCanvasNativeShortcut'
import {NumericActivationLane,matchesNumericOwnerReply,canSynchronizeNumericEpoch,isCurrentNumericScope,type NumericCanvasState,type NumericCanvasScope} from './typeScriptCanvasActivation'
import {bindVscodeWebviewEditableFocus} from './webviewEditableFocus'
import { TypeScriptReferencePick } from './typeScriptReferencePick'
import { acceptedPickCandidates, choicesByElement, fitPickViewport, pickPointLabels, referencePickOutputs, type PickCandidate, type PickChoice, type PickMenu, type PickShape } from './typeScriptPickCandidates'
import { candidateWheelDeltaFor, canvasCandidatePopupCanScroll, canvasCandidatePopupForWheel } from '../components/canvasCandidateWheel'
import { createPortal, flushSync } from 'react-dom'
import { CanvasHoverIdentityMenu } from '../components/CanvasHoverIdentityMenu'
import { CanvasModeStatus } from '../components/CanvasModeStatus'
import { createCanvasHover, obscuredNamesAtSelection, pointCursor } from './typeScriptCanvasHover'
import {structuralPathPointIds} from './typeScriptCanvasPointNames'
import { canvasSelection, clickSelection, rectangleBodyPaths, rectangleSelection } from './typeScriptCanvasSelection'
import { canvasRectangleMemberIds, RECTANGLE_DRAG_THRESHOLD_PX, rectangleUpdateMode, screenSelectionRectangleBetween } from '../components/canvasRectangleSelection'
import { CanvasSelectionRectangle } from '../components/CanvasSelectionRectangle'
import { PointDragAxisLockFeedback } from '../components/PointDragAxisLockFeedback'
import {projectBezierHandleMotion} from '../model/bezierHandleDragProjection'
import {typeScriptBezierHandles,typeScriptBezierHandleId,TS_BEZIER_HANDLE_HIT_RADIUS} from './typeScriptBezierHandles'
import {hitTestBezierHandles} from '../components/canvasInteractionHitTest'
import { MixedPolarDragGuide } from '../components/MixedPolarDragGuide'
import { projectFreePolarDrag, projectMixedPolarDrag, type MixedPolarDragConstraint } from '../model/mixedPolarDrag'
import { BrowserWorkerTransport } from '../../packages/pattern-runtime/src/browser'
import { PatternSession, StylePaintCustody, retireSelectiveDraftPredecessor,claimSelectiveDraftPredecessor, type SelectiveDraftPredecessor } from '../../packages/pattern-runtime/src/session'
import { createCanvasNavigation, nestedInstanceFrame, type CanvasNavigationSelection, type CanvasSourceTarget } from '../../packages/pattern-runtime/src/canvas-navigation'
import { privateObservedReferenceKind,sameReferenceOccurrence,referencePickUseRoster} from '../../packages/pattern-runtime/src/reference-pick'
import type { SourceSites, ArgumentEdit } from '../../packages/pattern-runtime/src/source-sites'
import { inspectSourceEvaluation, type InspectionQuery } from '../../packages/pattern-runtime/src/source-inspection'
import type { ExecutionAuthority, ExecutionResult, PreparedPattern, SelectiveMotionTiming, PrivateDraftScope } from '../../packages/pattern-runtime/src/contracts'
import type { CanvasGeometry, CanvasPosition, CanvasCubic, SourceOutput, SourceUse, SourceInspection, BindingInspection, NumericDragValues, PolarDragValues, BezierDragValues, CurveSideStepValues, StationDragValues, BezierHandle, PartTrace } from '@nuinuicad/sdk/development'
import { renderCanvasGeometry } from '../components/canvasRenderer'
import {projectTypeScriptPresentation,projectTypeScriptStyleProjection,type TypeScriptDrawingPresentation} from '../geometry/typeScriptPresentation'
import {styleVisibleGeometry,typeScriptRevealShape} from './typeScriptStyleVisibility'
import {CanvasLayerPanel} from '../components/CanvasLayerPanel'
import {typeScriptLayerPanelProps,paintLayerNavigationTargets,type PaintLayerNavigationIntent} from './typeScriptLayerPanel'
import {acceptTypeScriptLayerView,acceptTypeScriptLayerProjectionView,changeTypeScriptLayerView,type TypeScriptLayerViewFrame} from './typeScriptLayerView'
import {ImmutableGeometryRevealOverlay} from './ImmutableGeometryRevealOverlay'
import type {TemporaryRevealPresentation} from './canvasTemporaryRevealGeometry'
import {canvasFillInteriorHitTest,projectResolvedCanvasFills,type CanvasFillPresentation} from '../components/canvasFillPresentation'
import { type CanvasGeometryHitCandidate, POINT_HIT_RADIUS_PX, hitTestCanvasGeometry, hitTestCanvasGeometryAll, hitTestCanvasGeometryFrame, sampleBezierCurveScreenPoints, sampleArcLineScreenPoints, samplePolylineScreenPoints, sampleOffsetLineScreenPoints, sampleOffsetLineScreenRuns } from '../components/DrawingCanvasHitTest'
import { DEFAULT_CANVAS_VIEWPORT, MAX_CANVAS_ZOOM, VIEWPORT_ZOOM_STEP, normalizeCanvasZoom, screenToWorld, worldToScreen, panViewportByScreenDelta, zoomViewportAt, type Viewport, type ViewportSize } from '../geometry/viewport'
import { fitCanvasViewportToBounds } from '../geometry/canvasViewportFit'
import { logicalRangeChoiceLabels } from './typeScriptCanvasBelonging'
import { createCanvasRanges, drawingBounds } from './typeScriptCanvasRange'
import { containerScreenFrame } from '../components/moduleInstanceSelectionFrame'
import { createVSCodeCanvasThemeResolver } from './vscodeCanvasTheme'
import type { ComputedPoint, ComputedArcLine, ComputedPolyline, ComputedJoinedPath, ComputedOffsetLine } from '../types/geometry'
import { pointDragDeltaForScreenDisplacement } from '../components/canvasViewport'
import { DEFAULT_CANVAS_GRID_SETTINGS, normalizeCanvasGridSettings, snapWorldPointToGrid, type CanvasGridSettings } from '../components/canvasGrid'
import {projectTangentOffsetMotion,tangentMotionConstraint} from '../model/tangentOffsetDragProjection'
import {RelativePathStationGesture} from '../model/relativePathStationGesture'
import {typeScriptStationTraversal} from './typeScriptStationTraversal'
import {TypeScriptNumericDrag,TypeScriptSelectiveCartesianDrag,TypeScriptSelectivePolarDrag,TypeScriptSelectiveBetweenDrag,TypeScriptPolarDrag,TypeScriptBezierDrag,TypeScriptStationDrag,TypeScriptTangentDrag,TypeScriptCurveSideStep} from './typeScriptNumericDrag'
import type {CertifiedDragTarget,CertifiedPolarDragTarget,CertifiedBezierDragTarget,CertifiedStationDragTarget,CertifiedTangentDragTarget,CertifiedCurveSideStepTarget} from '../../packages/pattern-runtime/src/drag-target'
import {steppedCurveSide,dragInspectionRows,encodePolarInspections,motionZeros,restoreTargetZeros,bezierMotionZeros,restoreBezierTargetZeros,restoreStationTarget,type StationTargetReceipt,restoreTangentTarget,restoreCurveSideStepTarget,type CurveSideStepReceipt,type TangentTargetReceipt,type PolarInspectionReceipt,type PolarMotionZero,type PolarTargetZero,type BezierMotionZero,type BezierTargetZero} from './typeScriptDragTransport'
import {sameCanvasGeometry,canvasBodyKeys} from '../../packages/pattern-runtime/src/canvas-geometry'
import {encodePointConversionGeometry} from './typeScriptPointConversionTransport'
import { DEFAULT_CANVAS_DISPLAY, canvasDisplayDefaultsDataAttribute, decodeCanvasDisplayDefaults, type CanvasDisplayDefaults } from '../state/canvasDisplayDefaults'
import { representativeCanvasScreenRun } from '../components/canvasDirectionArrow'
import { canvasThemeCssVariables, type CanvasTheme } from '../components/canvasTheme'
import { pickCandidateIndex, pickOptionIndex } from '../model/pickCursorIndex'
import { vscodeCanvasContextDataFor } from './protocol'
import { CanvasSpaceInput, isCanvasSpaceKey } from '../components/canvasSpaceInput'
import { createTypeScriptCanvasOverlap } from './typeScriptCanvasOverlap'
import { TypeScriptCanvasDisplayOverlay, type TypeScriptDisplayPath, type TypeScriptDisplayPoint } from './typeScriptCanvasDisplayOverlay'
import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { VSCodeCanvasRibbonOverlay } from './VSCodeCanvasRibbonOverlay'
import { FLOATING_RIBBON_MARGIN } from '../components/commandRibbonFloatingGeometry'
import { VSCODE_CANVAS_RIBBON_GAP, normalizeVscodeCanvasRibbonPositions, type VscodeCanvasRibbonPositions, type VscodeCanvasRibbonCommandId } from './vscodeCanvasRibbonConfig'
import { webviewCanvasChromePresentationFor, webviewCanvasAxisLockPresentationFor, type VscodeWebviewPresentation } from './webviewPresentation'
import '../styles.css'
import './typeScriptCanvas.css'

export type PreviewKeyboardPickCandidate = PickCandidate
type KeyboardPickAction = 'prime'|'next'|'previous'|'nextOption'|'previousOption'|'apply'
export type PreviewTestInput = {action:'click'|'pan'|'zoom'|'fit'|'cancel'|'confirmOverlap'|'losePreviewArtifact';x:number;y:number} | {action:'dragStart'|'dragMove'|'dragEnd';x:number;y:number}
export type PreviewGridCommand = 'toggleCanvasGrid'|'toggleCanvasGridSnap'|'configureCanvasGrid'
export type PreviewDisplayCommand = 'toggleCanvasPoints'|'toggleCanvasPointNames'|'toggleCanvasGeometryNames'|'toggleCanvasDirectionArrows'|'toggleCanvasFills'
export type PreviewViewportCommand = 'zoomInCanvas'|'zoomOutCanvas'|'resetCanvasView'|'fitDrawing'
export type PreviewCanvasCommand = PreviewViewportCommand|PreviewDisplayCommand|'toggleCanvasDraggableTargets'|'clearCanvasSelection'|'selectInstance'|'selectParentGroup'
type DragMotionValues=NumericDragValues|PolarDragValues|BezierDragValues|CurveSideStepValues|StationDragValues
type DragRole='curveSide'|keyof NumericDragValues|keyof PolarDragValues|keyof BezierDragValues|keyof StationDragValues
export type PreviewHostMessage =
  | {type:'coldProbePrepared';generation:number;request:number;intent:ColdProbeIntent;prepared:ColdProbePreparation}
  | {type:'coldProbeGrant';generation:number;request:number;intent:ColdProbeIntent;computed:ComputedReveal}
  | {type:'cancelColdProbe';generation:number;request:number;intent:ColdProbeIntent;failed?:true}
  | {type:'pairedDragSource';generation:number;version:number;text:string}
  | {type:'numericInteraction';generation:number;epoch:number;enabled:boolean;claimed?:number;canvasState?:NumericCanvasState;activationFrom?:NumericCanvasState}
  | {type:'numericCanvasState';generation:number;state:NumericCanvasState}
  | {type:'numericActivationOwnerReceipt';generation:number;epoch:number;intent:number;state:NumericCanvasState}
  | {type:'rangeChoice';generation:number;request:number;index?:number}
  | {type:'canvasCommand';generation:number;commandId:PreviewCanvasCommand}
  | {type:'retireNativeSourceDisplay';generation:number}
  | {type:'paintMotionGrant'|'paintMotionCancel';generation:number;gesture:number}
  | {type:'resolvePaintLayerNavigation';generation:number;intent:PaintLayerNavigationIntent;sourceFingerprint:string}
  | {type:'canvasGrid';generation:number;grid:CanvasGridSettings}
  | {type:'draggableRoster';generation:number;request:number;paths:readonly (readonly string[])[]}
  | {type:'bezierRoster';generation:number;request:number;handles:readonly {path:readonly string[];handle:BezierHandle}[]}
  | {type:'keyboardPickRoster';generation:number;request:number;roster:number;retry?:boolean;candidates:readonly PreviewKeyboardPickCandidate[]}
  | {type:'canvasRibbonPresentation';generation:number;positions:VscodeCanvasRibbonPositions;presentation:VscodeWebviewPresentation;display:CanvasDisplayDefaults}
  | {type:'inspectSource';generation:number;request:number;file:string;offset:number;selectionStart:number;selectionEnd:number} | {type:'startNumericStep';expression?:true;generation:number;epoch:number;request:number;site:string;role:DragRole;delta:number;handle?:BezierHandle} | {type:'updateNumericStep'|'releaseNumericStep';generation:number;epoch:number;request:number;delta:number} | {type:'prepareNumericDrag'|'verifyNumericDrag';generation:number;epoch:number;request:number;pattern:PreparedPattern;authority:ExecutionAuthority;selectiveCartesian?:CertifiedDragTarget;selectivePolar?:CertifiedPolarDragTarget;selectiveBetween?:CertifiedStationDragTarget;selectiveEdit?:{edits:readonly ArgumentEdit[];operands:readonly {role:SelectiveMotionRole;original:MotionNumber;value:MotionNumber}[]};polarZeros?:readonly PolarTargetZero[];bezierZeros?:readonly BezierTargetZero[];stationReceipt?:StationTargetReceipt;tangentReceipt?:TangentTargetReceipt;curveSideReceipt?:CurveSideStepReceipt}
  | {type:'requestPointConversionFrame';generation:number;request:number}
  | {type:'startPointConversionBasePick';generation:number;request:number;candidates:readonly PreviewKeyboardPickCandidate[]}
  | {type:'verifyPointConversion';generation:number;request:number;pattern:PreparedPattern;authority:ExecutionAuthority;wasm:number[]}
  | {type:'finishPointConversion';generation:number;request:number}
  | {type:'startPointCreation';generation:number;run:number}
  | {type:'requestPointCreationFrame';generation:number;run:number;request:number}
  | {type:'verifyPointCreation';generation:number;run:number;request:number;pattern:PreparedPattern;authority:ExecutionAuthority;privateScope?:CoordinateCreationScope}
  | {type:'selectCreatedPoint';generation:number;run:number;path:readonly string[]}
  | {type:'finishPointCreation';generation:number;run:number;diagnostic?:string}
  | {type:'finishNumericDrag';generation:number;epoch:number;request:number;diagnostic?:string;committed?:boolean} | {type:'showReferenceDraft';generation:number;predecessor:number} | {type:'requestReferenceCopy';generation:number;request:number} | {type:'startReferencePick';generation:number;request:number;kind:'point'|'path';site:string;role:string;operation:string;provisionalGeneration?:number}
  | {type:'verifyReferencePick';generation:number;request:number;pattern:PreparedPattern;authority:ExecutionAuthority;selectiveEdit?:ArgumentEdit;selectiveDraft?:{scope:PrivateDraftScope;write:ArgumentEdit}}
  | ({type:'verifyReferenceCopy';generation:number;request:number;pattern:PreparedPattern;authority:ExecutionAuthority}&({wasm:number[];selective?:never}|{wasm?:never;selective:{edit:ArgumentEdit;site:string;role:string}}))
  | {type:'finishReferenceCopy';generation:number;request:number} | {type:'finishReferencePick';generation:number;request:number} | {type:'revealSource';generation:number;request:number;file:string;offset:number;selectionStart:number;selectionEnd:number} | {type:'definitionSource';generation:number;request:number} | {type:'applyReveal';generation:number;request:number} | {type:'testInput';generation:number;input:PreviewTestInput} | {type:'invalidate';generation:number;retainNativeSource?:NativeSourceDisplayScope;paintRefresh?:true;paintMotion?:number;diagnostic?:string;retireArtifact?:true;retainPrivateDraft?:PrivateDraftScope;pairedSourceVersion?:number;retainNumericDrag?:number;reuseSelectiveDrag?:{request:number;sourceFingerprint:string};retainPointCreation?:number;reusePointCreation?:{run:number;request:number;sourceFingerprint:string};retainPick?:{request:number;sourceFingerprint:string}} | {type:'accept';generation:number;restorePaths?:readonly (readonly string[])[];pairedDragSourceVersion?:number} |
  {type:'preview';generation:number;pattern:PreparedPattern;authority:ExecutionAuthority;freshSource?:true;artifact:PreviewArtifactPayload}
export type PreviewViewMessage =
  | {type:'coldProbeRequest';generation:number;request:number;intent:ColdProbeIntent;sourceFingerprint:string}
  | {type:'coldProbeResult';generation:number;request:number;intent:ColdProbeIntent;reply?:Extract<ColdProbeReply,{status:'cold-probe'}>}
  | {type:'coldProbeRetired';generation:number;request:number;intent:ColdProbeIntent}
  | {type:'coldProbeVerified';generation:number;request:number;site:string;computedName:string;geometry:readonly CanvasGeometry[];selectiveNativeCalls:number;selectiveNativeDispatches:number}
  | {type:'coldProbeArrived';generation:number;request:number;success:boolean}
  | {type:'pairedSourceReaction';generation:number;documentId:string;sourceVersion:number}
  | {type:'pairedCurrentFrame';generation:number;documentId:string;sourceFingerprint:string;geometry:PairedCanvasGeometry;surface:BenchmarkRenderSurface;webviewUserAgent:string;drawToRafMs:number;partEvaluations?:number;partReuses?:number;nativeConstructions?:number;hostReceivedAt?:number;hostAcceptedAt?:number;hostPanelOpenedAt?:number;hostReadyAt?:number;hostSourceFirstResponseAt?:number;sourceVersion?:number}
  | {type:'pointConversionFrame';generation:number;request:number;sourceFingerprint?:string;outputs?:readonly SourceOutput[];uses?:readonly SourceUse[];geometry?:string;inspections?:PolarInspectionReceipt;selected?:readonly SourceOutput[]}
  | {type:'pointConversionBaseChoice';generation:number;request:number;selected:SourceOutput;preferredExpression:string}
  | {type:'pointConversionBaseCancelled';generation:number;request:number}
  | {type:'pointConversionVerified';generation:number;request:number;sourceFingerprint:string;outputs?:readonly SourceOutput[];uses?:readonly SourceUse[];geometry?:string;inspections?:PolarInspectionReceipt}
  | {type:'pointConversionStatus';generation:number;request:number;state:string;diagnostic?:string}
  | {type:'pointCreationClick';generation:number;run:number;point:CanvasPosition}
  | {type:'pointCreationFrame';generation:number;run:number;request:number;privateRead?:true;sourceFingerprint?:string;outputs:readonly SourceOutput[];uses:readonly SourceUse[];geometry:readonly CanvasGeometry[]}
  | {type:'pointCreationVerified';generation:number;run:number;request:number;sourceFingerprint:string;privateVerified?:true;selectiveNativeCalls?:number;outputs?:readonly SourceOutput[];uses?:readonly SourceUse[];geometry?:readonly CanvasGeometry[]}
  | {type:'pointCreationFinished';generation:number;run:number}
  | {type:'pointCreationStarted';generation:number;run:number}
  | {type:'pointCreationStatus';generation:number;run:number;state:string;diagnostic?:string}
  | {type:'inspectionResult';generation:number;request:number;sourceFingerprint:string;query:InspectionQuery} | {type:'inspectionCopied';generation:number;request:number;copy:string} | {type:'returnGeometryStatus';generation:number;state:string} | {type:'namedObjectStatus';generation:number;state:string} | {type:'numericStepStatus';generation:number;request:number;state:string} | {type:'numericStepUnavailable';generation:number;epoch:number;request:number} | {type:'numericDragInputProcessed';generation:number;action:'dragStart'|'dragMove'|'dragEnd'} | {type:'numericDragPrepared';generation:number;request:number} | {type:'numericDragCommitDisplay';generation:number;request:number;geometry:readonly CanvasGeometry[]} | {type:'numericDragStart';stepFrame?:import('../../packages/pattern-runtime/src/drag-target').StepFrame;generation:number;epoch:number;request:number;selected:SourceOutput;stepRequest?:number;polarInspections?:PolarInspectionReceipt;bezier?:{handle:BezierHandle;outputs:readonly SourceOutput[];geometry:readonly CanvasGeometry[]}}
  | {type:'paintSourceCancelled'|'previewTerminalFailure';generation:number}
  | {type:'paintMotionRequest';generation:number;gesture:number;sourceFingerprint:string;path:readonly string[]}
  | {type:'paintMotionCandidate';generation:number;gesture:number;selected:SourceOutput}
  | {type:'paintMotionRetired';generation:number;gesture:number}
  | {type:'paintMotionQualified';generation:number;gesture:number;pointerId:number}
  | {type:'paintMotionTrace';generation:number;gesture:number;stage:string;capture:boolean;focused:boolean;scope:boolean}
  | {type:'paintLayerNavigationRequest';generation:number;sourceFingerprint:string;intent:PaintLayerNavigationIntent}
  | {type:'paintLayerNavigationResolved';generation:number;sourceFingerprint:string;intent:PaintLayerNavigationIntent;targets:readonly CanvasSourceTarget[]}
  | {type:'paintLayerNavigationRetired';generation:number;sourceGeneration:number;intent:PaintLayerNavigationIntent}
  | {type:'selectionAvailability';generation:number;selectionChanged:boolean;targets:readonly {path:readonly string[];site?:string}[];available:boolean;instanceAvailable:boolean;rangeAvailable:boolean}
  | {type:'chooseRange';generation:number;request:number;labels:string[]}
  | {type:'rangeSelection';generation:number;part?:readonly string[];group?:readonly string[];paths:CanvasNavigationSelection['paths']}
  | {type:'instanceSelection';generation:number;paths:readonly (readonly string[])[]}
  | {type:'draggableRosterRequest';generation:number;request:number;outputs:readonly SourceOutput[];polarInspections?:PolarInspectionReceipt}
  | {type:'bezierRosterRequest';generation:number;request:number;selected?:SourceOutput;outputs:readonly SourceOutput[];geometry:readonly CanvasGeometry[];polarInspections?:PolarInspectionReceipt}
  | {type:'draggableRosterCancel';generation:number;request:number}
  | {type:'draggableRosterObserved';generation:number;request:number;paths:readonly (readonly string[])[]}
  | {type:'numericDragCommit';selectiveValues?:readonly MotionNumber[];consumed?:number|'-0';stepOperands?:readonly (number|'-0')[];generation:number;epoch:number;request:number;values:DragMotionValues;polarZeros?:readonly PolarMotionZero[];bezierZeros?:readonly BezierMotionZero[];stationNegativeZero?:boolean;curveSideNegativeZero?:boolean;geometry:readonly CanvasGeometry[]}
  | {type:'numericDragVerified';selectiveVerified?:true;uses?:readonly SourceUse[];generation:number;epoch:number;request:number;sourceFingerprint:string;outputs?:readonly SourceOutput[];polarInspections?:PolarInspectionReceipt;geometry?:readonly CanvasGeometry[]}
  | {type:'numericDragBusy';generation:number;epoch:number;request:number}
  | {type:'numericDragCancelled';generation:number;epoch:number;request:number;diagnostic?:string}
  | {type:'numericDragRefused';generation:number;epoch:number;request:number;reason:string}
  | {type:'numericActivationHostState';generation:number;state:NumericCanvasState;activationFrom?:NumericCanvasState;viewStateAt?:number;computedAt?:number;testHeld?:boolean}
  | {type:'numericActivationOwnerProbe';generation:number;epoch:number;intent:number;scope:NumericCanvasScope}
  | {type:'numericActivationOwnerObserved';generation:number;epoch:number;intent:number;granted:boolean}
  | {type:'numericActivationOwnerIgnored';generation:number;epoch:number;intent:number}
  | {type:'numericActivationTrace';generation:number;epoch:number;pointerId:number;stage:'pending'|'held-move'|'owner-probe'|'owner-receipt'|'offer'|'consumed'|'retired';at:number;wallAt:number;moved:boolean;origin:CanvasPosition;latest:CanvasPosition;focus:boolean;activeElement:boolean;visible:boolean;captured:boolean}
  | {type:'numericDragFrame';generation:number;request:number;values:DragMotionValues;geometry:readonly CanvasGeometry[];trace:readonly PartTrace[];selectiveNativeCalls?:number;selectiveTiming?:Readonly<{inputAt:number;startedAt:number;completedAt:number;worker?:SelectiveMotionTiming}>;canvasPaintedAt?:number;paintPhases?:Readonly<Record<string,number>>;visibility?:DocumentVisibilityState;focused?:boolean;observedAt?:number} | {type:'referenceDraftFailurePending';generation:number} | {type:'referenceDraftDisplay';generation:number;predecessor:number;geometry:readonly CanvasGeometry[];viewport:Viewport;size:{width:number;height:number};status:string} | {type:'referenceCopyStatus';generation:number;request:number;diagnostic?:string} | {type:'referenceCopyResult';generation:number;request:number;expression:string} | {type:'acceptedDisplay';generation:number;sourceFingerprint:string;paintOnly?:true;artifactReceipt?:PreviewArtifactKey} | {type:'referencePickStatus';generation:number;request:number;status:string;diagnostic?:string;viewport?:Viewport;size?:{width:number;height:number}} | {type:'referenceCopyChoice';generation:number;request:number;selected?:SourceOutput;uses:readonly SourceUse[];centerPaths?:readonly PrivateCenterPath[]} | {type:'referencePickChoice';generation:number;request:number;selected:SourceOutput;preferredExpression:string;uses:readonly SourceUse[];centerPaths?:readonly PrivateCenterPath[]} | {type:'keyboardPickRequest';generation:number;request:number;roster:number;candidates:readonly SourceOutput[];uses:readonly SourceUse[]}
  | {type:'referencePickVerified';generation:number;request:number;sourceFingerprint:string;selectiveVerified?:true;selectiveNativeCalls?:number;outputs?:readonly SourceOutput[];uses?:readonly SourceUse[];centerPaths?:readonly PrivateCenterPath[];diagnostic?:string} | {type:'referenceCopyVerified';generation:number;request:number;sourceFingerprint:string;selectiveVerified?:true;outputs?:readonly SourceOutput[];uses?:readonly SourceUse[];centerPaths?:readonly PrivateCenterPath[];selectiveNativeCalls?:number;diagnostic?:string}
  | {type:'layerNavigation';generation:number;sourceFingerprint:string;kind:'definition'|'assignment';targets:readonly CanvasSourceTarget[]}
  | {type:'referenceCopyCancelled';generation:number;request:number} | {type:'referencePickCancelled';generation:number;request:number} | {type:'navigation';generation:number;request:number;target?:CanvasSourceTarget} | {type:'revealApplied';generation:number;request:number;paths:readonly (readonly string[])[];temporaryPaths?:readonly (readonly string[])[];computedName?:string;selectedPaths?:readonly (readonly string[])[]} | {type:'ready';documentId:string} | {type:'previewArtifactObserved';generation:number;phase:'seed'|'reference'|'workerStart'|'worker'|'confirmed'|'lost';bytes?:number;requests?:number;responses?:number} | {type:'previewArtifactMissing'|'previewArtifactRejected';generation:number;sourceFingerprint:string;key:PreviewArtifactKey} | {type:'candidate';generation:number;sourceFingerprint:string;paintOnly?:true;privateDrag?:number;pick?:number;creation?:number;artifactKey?:PreviewArtifactKey} | {type:'rendered';generation:number;selectiveNativeCalls?:number;selectiveNativeDispatches?:number;selectiveParts?:number;paintOnly?:true;selectedPaths?:readonly (readonly string[])[];grid?:CanvasGridSettings;viewName?:string;paths:readonly string[][];geometry?:readonly CanvasGeometry[];viewport?:Viewport;size?:{width:number;height:number};diagnostic?:string;warnings?:readonly string[]} |
  {type:'ribbonGridCommand';generation:number;commandId:PreviewGridCommand} |
  {type:'ribbonPositionCommit';generation:number;ribbonId:string;x:number;y:number} |
  {type:'selection';generation:number;paths?:CanvasNavigationSelection['paths'];path:readonly string[]|null;viewport:Viewport} | {type:'interaction';generation:number;viewport:Viewport;grid:CanvasGridSettings;size:ViewportSize;display?:CanvasDisplayDefaults}

type RendererMessage=PreviewViewMessage|{type:"webviewEditableFocus";focused:boolean}
const api=(window as Window & {acquireVsCodeApi?:()=>{postMessage(m:RendererMessage&{previewInstance?:string}):void}}).acquireVsCodeApi?.()
if(!api)throw Error('VS Code Webview API required')
const previewInstance=document.documentElement.dataset.previewInstance
const postToHost=(m:RendererMessage)=>api.postMessage(previewInstance?{...m,previewInstance}:m)
bindVscodeWebviewEditableFocus({postMessage:message=>{
  if(message.type==='webviewEditableFocus')postToHost(message)
}})
const nonce=document.documentElement.dataset.previewNonce
if(!nonce)throw Error('Trusted Canvas isolation nonce missing')
const resolveCanvasTheme=createVSCodeCanvasThemeResolver()
const observe=document.documentElement.dataset.previewObservation==='true'
const observePaired=observe&&document.documentElement.dataset.previewPairedCapture==='true'
let pairedPaintSequence=0
const send=(m:PreviewViewMessage)=>{if(m.type==='coldProbeRequest'||m.type==='coldProbeResult'||m.type==='coldProbeRetired'||m.type==='paintLayerNavigationRetired'||m.type==='paintLayerNavigationRequest'||m.type==='paintLayerNavigationResolved'||m.type==='paintMotionRequest'||m.type==='paintMotionCandidate'||m.type==='paintMotionRetired'||m.type==='numericDragBusy'||m.type==='numericActivationOwnerProbe'||m.type==='pointConversionBaseChoice'||m.type==='pointConversionBaseCancelled'||m.type==='pointConversionFrame'||m.type==='pointConversionVerified'||m.type==='pointCreationClick'||m.type==='pointCreationFrame'||m.type==='pointCreationVerified'||m.type==='pointCreationFinished'||m.type==='pointCreationStarted'||m.type==='chooseRange'||m.type==='paintSourceCancelled'||m.type==='previewTerminalFailure'||m.type==='selectionAvailability'||m.type==='draggableRosterRequest'||m.type==='bezierRosterRequest'||m.type==='draggableRosterCancel'||m.type==='keyboardPickRequest'||m.type==='ribbonGridCommand'||m.type==='ribbonPositionCommit'||m.type==='ready'||m.type==='previewArtifactMissing'||m.type==='previewArtifactRejected'||m.type==='acceptedDisplay'||m.type==='candidate'||m.type==='navigation'||m.type==='revealApplied'||m.type==='inspectionResult'||m.type==='layerNavigation'||m.type==='referenceCopyChoice'||m.type==='referencePickChoice'||m.type==='referencePickVerified'||m.type==='referenceCopyVerified'||m.type==='referenceCopyCancelled'||m.type==='referencePickCancelled'||m.type==='numericStepUnavailable'||m.type==='numericDragStart'||m.type==='numericDragCommit'||m.type==='numericDragVerified'||m.type==='numericDragCancelled'||observe)postToHost(m)}
const canvas=document.querySelector<HTMLCanvasElement>('canvas')!
const pairedDragObserver=installPairedDragBrowserObserver(canvas)
const pairedDragLean=pairedDragObserver!==undefined&&document.documentElement.dataset.pairedNativeDragLean==='true'
let pairedDragAcceptedVersion:{generation:number;version:number}|undefined
const pairedDragSurface=()=>({cssWidthPx:size().width,cssHeightPx:size().height,backingWidthPx:canvas.width,backingHeightPx:canvas.height,devicePixelRatio:window.devicePixelRatio||1})
const pairedDragKey=(values:NumericDragValues)=>JSON.stringify([values.dx,values.dy])
const status=document.querySelector<HTMLElement>('[role=status]')!
const diagnostic=document.querySelector<HTMLElement>('[role=alert]')!
const viewportElement=document.querySelector<HTMLDivElement>('[data-preview-viewport]')!
const displayRoot=createRoot(document.querySelector<HTMLElement>('[data-display-root]')!)
const ribbonRoot=createRoot(document.querySelector<HTMLElement>('[data-ribbon-root]')!)
const modeChrome=document.createElement('div')
modeChrome.className='canvas-mode-chrome';modeChrome.dataset.canvasModeChrome='true';modeChrome.style.display='none'
viewportElement.append(modeChrome)
const modeRoot=createRoot(modeChrome)
const temporaryRevealLayer=document.createElement('div')
temporaryRevealLayer.dataset.typeScriptTemporaryReveal='true'
Object.assign(temporaryRevealLayer.style,{position:'absolute',inset:'0',pointerEvents:'none'})
viewportElement.append(temporaryRevealLayer)
const temporaryRevealRoot=createRoot(temporaryRevealLayer)
let temporaryReveal:TemporaryRevealPresentation|undefined
type ColdReveal={generation:number;request:number;intent:ColdProbeIntent;display:NonNullable<typeof lastDisplay>;phase:'preparing'|'running'|'verified'|'granted';computed?:ComputedReveal}
let coldReveal:ColdReveal|undefined
function retireColdReveal(notify=true){
  const prior=coldReveal;coldReveal=undefined
  if(!prior)return
  session.retireColdComputedProbe(prior.intent)
  if(notify)send({type:'coldProbeRetired',generation:prior.generation,request:prior.request,intent:prior.intent})
}
function retireTemporaryReveal(){retireColdReveal();pendingReveal=undefined;if(temporaryReveal){temporaryReveal=undefined;temporaryRevealRoot.render(null)}}
const canvasFocusRef={current:viewportElement}
const implementedRibbonCommands=new Set<VscodeCanvasRibbonCommandId>([
  'zoomInCanvas','zoomOutCanvas','resetCanvasView','fitDrawing','toggleCanvasGrid','toggleCanvasGridSnap','configureCanvasGrid',
  'toggleCanvasPoints','toggleCanvasPointNames','toggleCanvasGeometryNames','toggleCanvasDirectionArrows','toggleCanvasFills','toggleCanvasDraggableTargets'
])
const context=canvas.getContext('2d')
if(!context)throw Error('Canvas context unavailable')
// This panel has one extension-owned geometry artifact. A Pick uses
// the same bytes as its source preview, with a fresh isolated Worker.
const previewArtifacts=new PreviewArtifactReceiver(crypto.randomUUID())
let previewWasm:Uint8Array|undefined
let authority:ExecutionAuthority|undefined
let observedPreviewTransport:BrowserWorkerTransport|undefined
const observedPreviewTraffic=()=>observedPreviewTransport?.traffic
const paintCustody=new StylePaintCustody()
const session=new PatternSession(()=>authority??{projectId:'',revision:'',sourceFingerprint:'',entry:{file:'',exportName:''},dependencies:[],trusted:false},()=>{
  const transport=new BrowserWorkerTransport(document,nonce)
  if(observe){observedPreviewTransport=transport;send({type:'previewArtifactObserved',generation,phase:'workerStart'})}
  return transport
},5000,paintCustody,()=>new BrowserWorkerTransport(document,nonce))
let selection=canvasSelection()
let ranges:ReturnType<typeof createCanvasRanges>|undefined
type RangeChoices=NonNullable<ReturnType<typeof nextRange>>
let rangeRequest=0,pendingRange:{request:number;choices:RangeChoices}|undefined
function retireRange(){
  if(!selection.range)return
  selection=canvasSelection()
  pendingReveal=undefined
  status.textContent=initialEntry?.split(':').at(-1)??''
}
let generation=0,geometry:readonly CanvasGeometry[]=[],viewport:Viewport=DEFAULT_CANVAS_VIEWPORT,fitPending=false
let grid=DEFAULT_CANVAS_GRID_SETTINGS
const initialDisplay=decodeCanvasDisplayDefaults(document.documentElement.getAttribute(canvasDisplayDefaultsDataAttribute))
let display={...(initialDisplay??DEFAULT_CANVAS_DISPLAY)},displayInitialized=!!initialDisplay
let showDraggableTargets=false
let draggableRoster:ReadonlySet<string>|undefined,draggableRosterRequest=0
let bezierRoster:ReadonlySet<string>=new Set(),bezierRosterKey='',bezierRosterRequest=0,bezierAcceptedGeneration:number|undefined,bezierRosterGeneration:number|undefined
function requestDraggableRoster(){
  draggableRoster=undefined
  const request=++draggableRosterRequest
  if(showDraggableTargets&&navigationData){
    const motionSites=new Set(navigationData.sites.calls.filter(call=>(call.operation==='polar'||call.operation==='onLine'||call.operation==='between'||call.operation==='tangentOffset'&&!call.arguments.some(argument=>argument.role==='curveSide'))).map(call=>call.id))
    const inspections=motionSites.size?dragInspectionRows(navigationData.inspections,motionSites):undefined
    const current=lastDisplay?.generation===generation?lastDisplay.privateResult:undefined
    const directPaths=current?new Set([...session.selectivePolarRoster(current),...session.selectiveBetweenRoster(current)].map(path=>JSON.stringify(path))):undefined
    const outputs=directPaths?navigationData.outputs.filter(output=>!motionSites.has(output.site)||directPaths.has(JSON.stringify(output.path))):navigationData.outputs
    send({type:'draggableRosterRequest',generation,request,outputs,...(inspections?{polarInspections:encodePolarInspections(inspections)}:{})})
  }
  else if(!showDraggableTargets)send({type:'draggableRosterCancel',generation,request})
}
function toggleDraggableTargets(){
  if(activeDrag)return
  retireTemporaryReveal();clearPendingPointer();overlap.cancel()
  showDraggableTargets=!showDraggableTargets
  requestDraggableRoster()
  paint()
  reportInteraction()
}
let ribbonPositions:VscodeCanvasRibbonPositions={}
let ribbonPresentation:VscodeWebviewPresentation|undefined
let ribbonFrame:{viewport:Viewport;grid:CanvasGridSettings;display:CanvasDisplayDefaults;draggable:boolean;positions:VscodeCanvasRibbonPositions;presentation?:VscodeWebviewPresentation;size:ViewportSize}|undefined
function paintRibbon(s:ViewportSize){
  if(ribbonFrame&&ribbonFrame.viewport===viewport&&ribbonFrame.grid===grid&&ribbonFrame.display===display&&ribbonFrame.draggable===showDraggableTargets&&ribbonFrame.positions===ribbonPositions&&ribbonFrame.presentation===ribbonPresentation&&ribbonFrame.size.width===s.width&&ribbonFrame.size.height===s.height)return
  ribbonFrame={viewport,grid,display,draggable:showDraggableTargets,positions:ribbonPositions,presentation:ribbonPresentation,size:s}
  ribbonRoot.render(createElement(VSCodeCanvasRibbonOverlay,{
    canvasFocusRef,canvasModeChromeHeight:modeChrome.offsetHeight,canvasViewport:viewport,canvasRibbonPositions:ribbonPositions,viewportSize:s,
    presentation:webviewCanvasChromePresentationFor(ribbonPresentation),
    ribbonCommandContext:{
      ...display,showCanvasDraggableTargets:showDraggableTargets,
      canvasGridEnabled:grid.enabled,canvasGridSpacingMm:grid.spacingMm,canvasGridMajorEvery:grid.majorEvery,
      canvasGridSnapEnabled:grid.snapEnabled,canvasGridSnapAvailable:true,
      availableCommandIds:implementedRibbonCommands
    },
    onCommand:item=>{
      if(!item.available)return
      const command=item.commandId
      canvas.focus()
      if(command==='zoomInCanvas'||command==='zoomOutCanvas'||command==='fitDrawing'||command==='resetCanvasView')runViewportCommand(command)
      else if(command==='toggleCanvasPoints'||command==='toggleCanvasPointNames'||command==='toggleCanvasGeometryNames'||command==='toggleCanvasDirectionArrows'||command==='toggleCanvasFills')toggleDisplay(command)
      else if(command==='toggleCanvasDraggableTargets')toggleDraggableTargets()
      else if(command==='toggleCanvasGrid'||command==='toggleCanvasGridSnap'||command==='configureCanvasGrid')send({type:'ribbonGridCommand',generation,commandId:command})
    },
    onPositionCommit:(ribbonId,position)=>send({type:'ribbonPositionCommit',generation,ribbonId,x:position.x,y:position.y})
  }))
}
let initialEntry:string|undefined
let awaitingPaintSource=false
let acceptedPaintOnly:{generation:number;fingerprint:string}|undefined
let paintMotionSequence=0
let pendingPaintLayer:{sourceGeneration:number;fingerprint:string;intent:PaintLayerNavigationIntent}|undefined
function retirePaintLayer(){const prior=pendingPaintLayer;pendingPaintLayer=undefined;if(prior)send({type:'paintLayerNavigationRetired',generation,sourceGeneration:prior.sourceGeneration,intent:prior.intent})}
// Keep the private projections from the exact session that validated
// the result. They cannot be reconstructed from public source outputs.
function displayCandidate(owner:PatternSession,result:ExecutionResult,pattern:PreparedPattern,artifact:Uint8Array){
  return {result,artifact,entry:pattern.entry.file+':'+pattern.entry.exportName,entryFile:pattern.entry.file,name:pattern.entry.exportName,fingerprint:pattern.sourceFingerprint,paintOnly:!!pattern.selective?.sourceObservationSites&&result.status==='success'&&!!result.presentationReuse,
    sites:pattern.sourceSites,readOnly:pattern.selective?.sourceObservationSites?owner.selectiveReadContext(result):undefined,tree:owner.returnedParts(result),rangeMembership:owner.selectiveRangeMembership(result),styleProjection:owner.selectivePresentation(result),layerProjection:owner.selectiveLayerPresentation(result),layerOwners:owner.selectiveLayerOwners(result),computed:owner.computedReveals(result)}
}
let pending:ReturnType<typeof displayCandidate>|undefined
let stagedPreviewArtifact:{display:ReturnType<typeof displayCandidate>;artifact:ResolvedPreviewArtifact}|undefined
let navigation:ReturnType<typeof createCanvasNavigation>|undefined
let navigationData:{sites:SourceSites;outputs:readonly SourceOutput[];uses:readonly SourceUse[];inspections?:readonly SourceInspection[];bindingInspections?:readonly BindingInspection[];admittedKind?:ReturnType<typeof privateObservedReferenceKind>;centerPaths?:readonly PrivateCenterPath[]}|undefined
let computedReveals:readonly ComputedReveal[]|undefined
let provisionalDisplay=false,commitDisplay=false,commitDisplayRequest:number|undefined
// Deliberately only painter inputs. Never retain the prior SourceSites,
// navigation data, Worker/session, or execution authority in this lane.
type NativeSourceVisual=Readonly<{scope:NativeSourceDisplayScope;geometry:readonly CanvasGeometry[];presentation:TypeScriptDrawingPresentation|undefined;layer:TypeScriptLayerViewFrame|undefined}>
let sourcePendingVisual:NativeSourceVisual|undefined
let presentation:TypeScriptDrawingPresentation|undefined
let layerFrame:TypeScriptLayerViewFrame|undefined,lastAcceptedLayerFrame:TypeScriptLayerViewFrame|undefined
const layerPanelRoot=createRoot(document.createDocumentFragment())
let lastLayerPanel:{frame:TypeScriptLayerViewFrame;enabled:boolean;topInset:number}|undefined
function layerPanelCanOperate(){
  return !!layerFrame&&layerFrame.generation===generation&&!!authority&&!pending&&!activePick&&!activeDrag&&!activeCopy&&!drag&&!overlap.preview&&!provisionalDisplay&&!commitDisplay&&!pointCreation&&!pendingRange
}
function paintLayerPanel(){
  // Keep display chrome mounted while an exact new publication is pending;
  // retain only its layout/disclosure state, never display stale Layer rows.
  viewportElement.classList.toggle('ts-layer-panel-unavailable',!layerFrame)
  const frame=layerFrame??lastAcceptedLayerFrame,enabled=layerPanelCanOperate(),topInset=modeChrome.offsetHeight
  if(!frame){if(lastLayerPanel){lastLayerPanel=undefined;layerPanelRoot.render(null)}return}
  if(lastLayerPanel?.frame===frame&&lastLayerPanel.enabled===enabled&&lastLayerPanel.topInset===topInset)return
  lastLayerPanel={frame,enabled,topInset}
  const props=typeScriptLayerPanelProps(frame,topInset,{
    current:()=>layerFrame,canOperate:layerPanelCanOperate,
    change:(accepted,action)=>{
      if(layerFrame!==accepted||!layerPanelCanOperate())return
      retirePaintLayer()
      const next=changeTypeScriptLayerView(accepted,accepted.presentation,action)
      if(next===accepted)return
      retireTemporaryReveal();clearPendingPointer(false)
      layerFrame=lastAcceptedLayerFrame=next
      if(lastDisplay?.generation===generation)lastDisplay={...lastDisplay,layer:next}
      const shown=visiblePathKeys()
      if(selection.paths.some(path=>!shown.has(JSON.stringify(path))))selection=canvasSelection(selection.paths.filter(path=>shown.has(JSON.stringify(path))))
      const membership=next.tree??(lastDisplay?.generation===generation?lastDisplay.rangeMembership:undefined)
      ranges=membership?createCanvasRanges(membership,geometry,site=>next.sites?.calls.some(call=>call.id===site&&call.operation==='part')??false,shown):undefined
      // Drop outdated gesture/context witnesses before publishing the new view.
      // Model/geometry/Worker stay unchanged.
      blankContextEligible=false;clearContextLane=undefined;instanceAvailabilityCache=undefined
      pendingRange=undefined;confirmedBezier=undefined
      draggableRoster=undefined;draggableRosterRequest++;bezierRoster=new Set();bezierRosterKey='';bezierRosterRequest++
      bezierRosterGeneration=undefined
      paint();refreshBezierRoster()
      if(showDraggableTargets)requestDraggableRoster()
      reportInteraction()
    },
    navigate:(accepted,kind,targets)=>{
      if(layerFrame===accepted&&layerPanelCanOperate()&&accepted.sites)send({type:'layerNavigation',generation,sourceFingerprint:accepted.sites.identity.sourceFingerprint,kind,targets})
    },
    ...(acceptedPaintOnly?.generation===generation?{paintNavigate:(accepted:TypeScriptLayerViewFrame,intent:PaintLayerNavigationIntent)=>{
      if(layerFrame===accepted&&layerPanelCanOperate()&&acceptedPaintOnly?.generation===generation){
        retirePaintLayer();pendingPaintLayer={sourceGeneration:generation,fingerprint:acceptedPaintOnly.fingerprint,intent}
        send({type:'paintLayerNavigationRequest',generation,sourceFingerprint:acceptedPaintOnly.fingerprint,intent})
      }
    }}:{}),
    focusCanvas:()=>canvas.focus()
  })
  layerPanelRoot.render(createPortal(createElement(CanvasLayerPanel,props),viewportElement))
}
let visibilityFrame:{geometry:readonly CanvasGeometry[];presentation:TypeScriptDrawingPresentation|undefined;layer:TypeScriptLayerViewFrame|undefined;visible:readonly CanvasGeometry[]}|undefined
function visibleGeometry(){
  if(visibilityFrame?.geometry!==geometry||visibilityFrame.presentation!==presentation||visibilityFrame.layer!==layerFrame)
    visibilityFrame={geometry,presentation,layer:layerFrame,visible:styleVisibleGeometry(geometry,presentation,layerFrame?.presentation)}
  return visibilityFrame.visible
}
function visiblePathKeys(){
  return new Set(visibleGeometry().map(item=>JSON.stringify(item.path)))
}
let fillProjection:{presentation:TypeScriptDrawingPresentation;geometry:readonly CanvasGeometry[];fills:ReadonlyMap<string,CanvasFillPresentation>}|undefined
let ordinaryFillFrame:{current:()=>boolean;contains:(id:string,screen:CanvasPosition)=>boolean}|undefined
let lastDisplay:{generation:number;privateResult?:ExecutionResult;rangeMembership?:import('../../packages/pattern-runtime/src/returned-parts').CanvasRangeMembership;artifact:Uint8Array;geometry:readonly CanvasGeometry[];data:NonNullable<typeof navigationData>;viewport:Viewport;presentation:TypeScriptDrawingPresentation|undefined;layer:TypeScriptLayerViewFrame|undefined}|undefined
type RetainedPrivateDraft={scope:PrivateDraftScope;token:SelectiveDraftPredecessor;display:NonNullable<typeof lastDisplay>}
let retainedPrivateDraft:RetainedPrivateDraft|undefined
const retirePrivateDraft=()=>{
  if(retainedPrivateDraft){
    retireSelectiveDraftPredecessor(retainedPrivateDraft.token)
    if(lastDisplay===retainedPrivateDraft.display)lastDisplay=undefined
    retainedPrivateDraft=undefined
  }
}
type ActivePick={request:number;artifact?:Uint8Array;privateResult?:ExecutionResult;privateDraft?:RetainedPrivateDraft;chosen?:SourceOutput;
  verified?:{authority:ExecutionAuthority;display:ReturnType<typeof displayCandidate>}
  kind:'point'|'path';site:string;role:string;claimed:boolean;provisional:boolean;data:NonNullable<typeof navigationData>;
  previousCursor?:string;
  fitted?:{before:Viewport;during:Viewport};operation?:string;candidates?:Map<string,PickChoice[]>;staged?:PickChoice;cursor?:PickChoice;hover?:string;menu?:PickMenu;pendingClick?:()=>void;
  frame?:ViewportSize & {viewport:Viewport;geometry:readonly CanvasGeometry[];projection:ReturnType<typeof hitProjection>;shapes:PickShape[]};
  conversionBase?:true;priorSelection?:typeof selection;
  keyboard?:{roster:number;requested:readonly SourceOutput[];queue:KeyboardPickAction[];items?:readonly PreviewKeyboardPickCandidate[];index:number;option:number}}
let activePick:ActivePick|undefined
let keyboardRosterSequence=0
let proofSession:PatternSession|undefined
let activeCopy:{request:number;selection:string;claimed:boolean;privateRead?:{result:ExecutionResult;artifact:Uint8Array;data:NonNullable<typeof navigationData>;selected:SourceOutput}}|undefined
let numericEpoch=0,numericEnabled=false,numericCanvasState:NumericCanvasState|undefined,awaitingCanvasOwner=false,activationIntentSequence=0
// Passive ready-state benchmark observation. It is not an activation
// receipt, never changes the lane and records only actual accepted state.
function observePairedNumericState(){
  if(!pairedDragObserver)return
  const state=numericCanvasState,current=!!state&&state.epoch===numericEpoch&&state.enabled===numericEnabled&&actualAcceptedNumericScope(state.scope)
  pairedDragObserver.interaction({generation,epoch:numericEpoch,enabled:numericEnabled,active:!!current&&state?.active===true,awaitingOwner:awaitingCanvasOwner,scope:current?state?.scope:undefined})
}
type ActiveDrag={epoch:number;request:number;normal:NonNullable<typeof navigationData>;originalGeometry:readonly CanvasGeometry[];
  selected:SourceOutput;privateResult?:ExecutionResult;artifact:Uint8Array;selectiveRoles?:readonly SelectiveMotionRole[];start?:CanvasPosition;polarOperation:boolean;tangentOperation:boolean;tangent?:CertifiedTangentDragTarget;curveSide?:CertifiedCurveSideStepTarget;stationGesture?:RelativePathStationGesture;station?:CertifiedStationDragTarget;mixedGuideShown?:boolean;delta:CanvasPosition;rawDelta:CanvasPosition;feedback?:{origin:CanvasPosition;current:CanvasPosition;shiftKey:boolean};released:boolean;step?:{request:number;role:DragRole};runner?:TypeScriptNumericDrag|TypeScriptSelectiveCartesianDrag|TypeScriptSelectivePolarDrag|TypeScriptSelectiveBetweenDrag|TypeScriptPolarDrag|TypeScriptBezierDrag|TypeScriptStationDrag|TypeScriptTangentDrag|TypeScriptCurveSideStep;original?:NumericDragValues;writable?:readonly (keyof NumericDragValues)[];polar?:CertifiedPolarDragTarget;bezier?:CertifiedBezierDragTarget;handle?:BezierHandle;
  expressionStep?:true;directMotionSession?:PatternSession;final?:{values:DragMotionValues;geometry:readonly CanvasGeometry[]};proof?:PatternSession;verifiedPrivate?:{authority:ExecutionAuthority;display:ReturnType<typeof displayCandidate>;owner:PatternSession}}
let activeDrag:ActiveDrag|undefined,dragSequence=0
let conversionProof:{request:number;session:PatternSession}|undefined
const stopConversionProof=()=>{conversionProof?.session.stop();conversionProof=undefined}
let pointCreation:{run:number;proof?:PatternSession;privateFrame?:{request:number;generation:number;result:ExecutionResult;data:NonNullable<typeof navigationData>};verified?:{request:number;authority:ExecutionAuthority;display:ReturnType<typeof displayCandidate>;owner?:PatternSession};pointer?:{id:number;start:CanvasPosition}}|undefined
const pointCreationText=()=>webviewCanvasChromePresentationFor(ribbonPresentation).text('canvas.coordinatePointCreation.instruction','Click the Canvas to create coordinate points')
function renderPointCreationChrome(){
  modeChrome.style.display=pointCreation?'':'none'
  const presentation=webviewCanvasChromePresentationFor(ribbonPresentation)
  modeRoot.render(pointCreation?createElement(CanvasModeStatus,{model:{title:'COORDINATE POINTS',instruction:pointCreationText(),
    finishLabel:presentation.text('canvas.coordinatePointCreation.finish','Finish'),
    finishHint:presentation.text('canvas.coordinatePointCreation.finishHint','Press Enter to finish'),
    onFinish:()=>{endPointCreation(true);canvas.focus()}}}):null)
}
function endPointCreation(notify=false){
  const mode=pointCreation
  if(!mode)return
  pointCreation=undefined;mode.proof?.stop()
  if(mode.pointer&&canvas.hasPointerCapture(mode.pointer.id))canvas.releasePointerCapture(mode.pointer.id)
  viewportElement.classList.remove('is-coordinate-point-creation')
  renderPointCreationChrome();canvas.style.cursor=''
  if(notify)send({type:'pointCreationFinished',generation,run:mode.run})
  status.textContent=initialEntry?.split(':').at(-1)??''
  paint()
}
function startPointCreation(run:number){
  if(pointCreation||activeDrag||activePick||activeCopy||!navigationData||provisionalDisplay||commitDisplay){send({type:'pointCreationFinished',generation,run});return}
  clearPendingPointer();overlap.cancel();hover.clear();pendingReveal=undefined
  retireTemporaryReveal();pointCreation={run};viewportElement.classList.add('is-coordinate-point-creation');renderPointCreationChrome();canvas.style.cursor='crosshair';canvas.focus()
  status.textContent=pointCreationText();paint()
  send({type:'pointCreationStarted',generation,run})
}
function cancelCreationPointer(){
  const pointer=pointCreation?.pointer
  if(!pointer)return
  delete pointCreation!.pointer
  if(canvas.hasPointerCapture(pointer.id))canvas.releasePointerCapture(pointer.id)
}
function resetNumericDrag(restore:boolean,notify=false,diagnostic?:string,pairedCause?:Event){
  const drag=activeDrag
  if(!drag)return
  if(pairedDragObserver)pairedDragObserver.cancelled({producer:String(drag.request),notify,diagnostic,cause:pairedCause?.type,focus:pairedDragFocusEvidence(canvas,pairedCause)})
  clearDragCursor()
  activeDrag=undefined;drag.runner?.cancel();drag.proof?.stop();dragFeedbackRoot.render(null)
  if(restore){geometry=drag.originalGeometry;navigationData=drag.normal;navigation=undefined;selection=canvasSelection([drag.selected.path]);status.textContent=drag.selected.path.join('.');paint()}
  if(notify)send({type:'numericDragCancelled',generation,epoch:drag.epoch,request:drag.request,...(diagnostic?{diagnostic}:{})})
}
function beginNumericDrag(candidate:SourceOutput,stepRequest?:number,handle?:BezierHandle,expression=false){
  if(!numericEnabled||pointCreation||activeDrag||activePick||provisionalDisplay||!navigationData)return undefined
  const polarOperation=navigationData.sites.calls.some(call=>call.id===candidate.site&&call.operation==='polar')
  const betweenOperation=navigationData.sites.calls.some(call=>call.id===candidate.site&&call.operation==='between')
  const stationOperation=betweenOperation||navigationData.sites.calls.some(call=>call.id===candidate.site&&call.operation==='onLine')
  const tangentOperation=navigationData.sites.calls.some(call=>call.id===candidate.site&&call.operation==='tangentOffset')
  const selectedPoint=polarOperation||tangentOperation?geometry.find(item=>item.kind==='point'&&JSON.stringify(item.path)===JSON.stringify(candidate.path)):undefined
  const accepted=lastDisplay?.generation===generation&&lastDisplay.data===navigationData&&!commitDisplay?lastDisplay:undefined
  if(!accepted||accepted.privateResult&&!visibleGeometry().some(item=>item.kind==='point'&&JSON.stringify(item.path)===JSON.stringify(candidate.path))||accepted.privateResult&&polarOperation&&!session.selectivePolarEvidence(accepted.privateResult,candidate.path)||accepted.privateResult&&stationOperation&&(!betweenOperation||!session.selectiveBetweenEvidence(accepted.privateResult,candidate.path)))return undefined
  const nativePointer=pairedDragObserver&&stepRequest===undefined?pairedCurrentNativePointer():undefined
  const drag:ActiveDrag={epoch:numericEpoch,request:++dragSequence,normal:navigationData,originalGeometry:geometry,selected:candidate,privateResult:accepted.privateResult,artifact:accepted.artifact,polarOperation,tangentOperation,...(stationOperation?{stationGesture:new RelativePathStationGesture()}:{}),...(handle?{handle}:{}),...(selectedPoint?.kind==='point'?{start:selectedPoint.point}:{}),delta:{x:0,y:0},rawDelta:{x:0,y:0},released:false}
  if(nativePointer)pairedDragObserver?.admit({pointerId:nativePointer.id,targetPath:candidate.path.join('.')+(handle==='startLength'?'/start':handle?'/bezier-handle':''),producer:String(drag.request),ordinary:!accepted.privateResult&&!nativePointer.paintMotion&&!stepRequest})
  retireTemporaryReveal();activeDrag=drag;resetCopy(true);navigationData=undefined;navigation=undefined;pendingReveal=undefined;selection=canvasSelection([candidate.path])
  const stepFrame=expression&&stepRequest!==undefined&&(polarOperation||stationOperation||tangentOperation||handle!==undefined)?{
    uses:drag.normal.uses.filter(u=>u.target.site===candidate.site),outputs:drag.normal.outputs.filter(o=>o.site===candidate.site),
    geometry:geometry.filter(g=>JSON.stringify(g.path)===JSON.stringify(candidate.path))}:undefined
  const inspections=drag.polarOperation||drag.tangentOperation||stationOperation||handle!==undefined
    ?dragInspectionRows(drag.normal.inspections,new Set([candidate.site,...(stepFrame?.uses.flatMap(u=>u.input?[u.input.site]:[])??[])])):undefined
  status.textContent='Preparing drag…';paint();send({type:'numericDragStart',generation,epoch:drag.epoch,request:drag.request,selected:candidate,...(stepFrame?{stepFrame}:{}),...(inspections?{polarInspections:encodePolarInspections(inspections)}:{}),...(handle?{bezier:{handle,outputs:drag.normal.outputs.filter(o=>o.site===candidate.site||JSON.stringify(o.path)===JSON.stringify(candidate.path)),geometry:drag.originalGeometry.filter(item=>JSON.stringify(item.path)===JSON.stringify(candidate.path))}}:{}),...(stepRequest===undefined?{}:{stepRequest})})
  return drag
}
function polarConstraint(drag:ActiveDrag):MixedPolarDragConstraint|undefined{
  if(drag.tangent&&drag.start)return tangentMotionConstraint({origin:drag.tangent.base,start:drag.start,tangentAngleDeg:drag.tangent.tangentAngleDeg,
    original:drag.tangent.original,writable:drag.tangent.writable})
  const target=drag.polar
  if(!target||!drag.start||target.writable.length!==1)return
  const base={origin:target.from,start:drag.start}
  return target.writable[0]==='distance'
    ? {...base,fixed:'angle',angleDeg:target.original.angle,initialValue:target.original.distance}
    : {...base,fixed:'distance',distance:target.original.distance,initialValue:target.original.angle}
}
function updateNumericDrag(drag:ActiveDrag,delta:CanvasPosition,raw=delta){
  if(activeDrag!==drag)return
  drag.delta=delta;drag.rawDelta=raw
  if(drag.stationGesture){
    if(drag.step){
      if((drag.runner instanceof TypeScriptStationDrag||drag.runner instanceof TypeScriptSelectiveBetweenDrag)&&drag.station&&drag.step.role==='station'){
        const original=drag.station.original.station
        drag.runner.update({station:delta.x===0?original:original+delta.x})
      }
      return
    }
    if(!drag.stationGesture.record(raw)){resetNumericDrag(true,true,'Invalid path station sample');return}
    const value=drag.stationGesture.value
    if((drag.runner instanceof TypeScriptStationDrag||drag.runner instanceof TypeScriptSelectiveBetweenDrag)&&value!==undefined)drag.runner.update({station:value})
  }else if(drag.runner instanceof TypeScriptBezierDrag&&drag.bezier){
    const target=drag.bezier,original=target.original
    if(drag.step){
      const role=drag.step.role
      if((role==='angle'||role==='length')&&target.writable.includes(role))
        drag.runner.update({...original,[role]:delta.x===0?original[role]:original[role]+delta.x})
      return
    }
    if(!target.writable.includes('length'))return
    const projected=projectBezierHandleMotion({anchor:target.anchor,control:target.control,storedAngleDeg:original.angle,signedLength:original.length,
      storedAngleOffsetDeg:target.controlKey==='control2'?180:0},raw.x,raw.y,!!drag.feedback?.shiftKey||!target.writable.includes('angle'))
    const value={...original,...projected}
    drag.runner.update({angle:value.angle===original.angle?original.angle:value.angle,length:value.length===original.length?original.length:value.length})
  }else if(drag.runner instanceof TypeScriptCurveSideStep&&drag.curveSide){
    if(drag.step)drag.runner.update(steppedCurveSide(drag.curveSide.original,delta.x))
    return
  }else if(drag.runner instanceof TypeScriptTangentDrag&&drag.tangent){
    const target=drag.tangent,original=target.original
    if(drag.step){
      const role=drag.step.role
      if((role==='angle'||role==='distance')&&target.writable.includes(role))drag.runner.update({...original,[role]:delta.x===0?original[role]:original[role]+delta.x})
      return
    }
    if(!drag.start)return
    const motion={origin:target.base,start:drag.start,tangentAngleDeg:target.tangentAngleDeg,original,writable:target.writable}
    const displacement=target.writable.length===1?raw:delta
    const projected=projectTangentOffsetMotion(motion,displacement.x,displacement.y)
    if(projected)drag.runner.update(projected)
  }else if((drag.runner instanceof TypeScriptPolarDrag||drag.runner instanceof TypeScriptSelectivePolarDrag)&&drag.polar){
    const target=drag.polar,original=target.original
    if(drag.step){
      const role=drag.step.role
      if((role==='angle'||role==='distance')&&target.writable.includes(role)){
        drag.runner.update({...original,[role]:delta.x===0?original[role]:original[role]+delta.x})
      }
      return
    }
    if(!drag.start)return
    const constraint=polarConstraint(drag)
    if(constraint){
      const projected=projectMixedPolarDrag(constraint,raw.x,raw.y)
      drag.runner.update(projected?{...original,[constraint.fixed==='angle'?'distance':'angle']:projected.value}:original)
    }else{
      const projected=projectFreePolarDrag(target.from,drag.start,delta.x,delta.y)
      drag.runner.update(projected?{angle:projected.angleDeg===original.angle?original.angle:projected.angleDeg,distance:projected.distance===original.distance?original.distance:projected.distance}:original)
    }
  }else if((drag.runner instanceof TypeScriptNumericDrag||drag.runner instanceof TypeScriptSelectiveCartesianDrag)&&drag.original&&drag.writable){
    const value=(role:keyof NumericDragValues,delta:number)=>!drag.writable!.includes(role)||delta===0?drag.original![role]:drag.original![role]+delta
    const values={dx:value('dx',delta.x),dy:value('dy',delta.y)}
    if(pairedDragObserver&&!drag.step&&drag.runner instanceof TypeScriptNumericDrag)pairedDragObserver.input(String(drag.request),pairedDragKey(values))
    drag.runner.update(values)
  }
}
function releaseNumericDrag(drag:ActiveDrag){if(activeDrag===drag){drag.released=true;drag.runner?.release()}}

function resetCopy(notify=false,publish=true){
  const copy=activeCopy
  if(!copy)return
  activeCopy=undefined
  if(copy.claimed){proofSession?.stop();proofSession=undefined}
  if(notify)send({type:'referenceCopyCancelled',generation,request:copy.request})
  if(publish)publishCurrentContext()
}
const pickHeading=(pick:ActivePick)=>(pick.provisional?'Draft · previous Canvas · ':'')+'PICK MODE'
const pickUses=(pick:ActivePick,candidates:readonly SourceOutput[])=>
  referencePickUseRoster(pick.data.sites,pick.data.uses,pick.site,pick.role,candidates)
function claimPick(pick:ActivePick,output:SourceOutput,preferredExpression:string){
  if(activePick!==pick||pick.claimed||!preferredExpression)return
  pick.claimed=true;pick.chosen=output;pendingReveal=undefined
  selection=canvasSelection([output.path])
  status.textContent=output.path.join('.')
  paint()
  if(pick.conversionBase){
    send({type:'pointConversionBaseChoice',generation,request:pick.request,selected:output,preferredExpression});return
  }
  send({type:'referencePickChoice',generation,request:pick.request,selected:output,
    preferredExpression,uses:pickUses(pick,[output]),...(pick.data.centerPaths?.length?{centerPaths:pick.data.centerPaths}:{})})
}
function confirmReferencePick(pick:ActivePick){
  const staged=pick.staged,item=staged&&pick.keyboard?.items?.[staged.index]
  if(!staged||!item||pick.menu||pick.cursor||pick.claimed||activePick!==pick||item.expressions[staged.option]!==staged.expression)return
  canvas.focus()
  claimPick(pick,item.selected,staged.expression)
}
function cancelPick(pick:ActivePick){
  if(activePick!==pick)return
  clearSpacePan();clearPendingPointer();canvas.focus()
  resetPick();status.textContent=initialEntry?.split(':').at(-1)??'';paint()
  send({type:pick.conversionBase?'pointConversionBaseCancelled':'referencePickCancelled',generation,request:pick.request})
}
function stageReference(pick:ActivePick,choice:PickChoice){
  if(activePick!==pick||pick.claimed||!pick.keyboard?.items)return
  pick.menu=undefined;pick.hover=undefined;pick.cursor=undefined;pick.staged=choice
  pick.keyboard.index=choice.index;pick.keyboard.option=choice.option
  const output=pick.keyboard.items[choice.index]!.selected
  status.textContent=output.path.join('.')+' · '+choice.expression
  paint()
  send({type:'referencePickStatus',generation,request:pick.request,status:'staged',diagnostic:choice.expression})
}
function showReferenceHits(pick:ActivePick,anchor:CanvasPosition,ids:string[]){
  if(!pick.candidates){
    // Keep at most the last click, and only on its original viewport.
    const frame=viewport,bounds=size()
    pick.pendingClick=()=>{if(frame===viewport&&bounds.width===canvas.clientWidth&&bounds.height===canvas.clientHeight)showReferenceHits(pick,anchor,ids)}
    requestKeyboardPick('prime')
    return
  }
  const candidates=pick.candidates
  const choices=ids.flatMap(id=>candidates.get(id)??[])
  if(choices.length===1){stageReference(pick,choices[0]!);return}
  pick.hover=undefined
  pick.menu=choices.length?{choices,anchor,active:0,remainder:0}:undefined
  renderReferencePick(pick)
  send({type:'referencePickStatus',generation,request:pick.request,status:choices.length?'menu':'noHit',viewport,size:size()})
}
function cycleReferenceMenu(pick:ActivePick,delta:number){
  const menu=pick.menu
  if(!menu)return
  menu.active=pickCandidateIndex(menu.choices.length,menu.active,delta>0?1:-1)
  renderReferencePick(pick)
}
function updateReferenceHover(id?:string){
  const pick=activePick
  if(!pick||pick.claimed||pick.menu||pick.hover===id)return
  pick.hover=id;renderReferencePick(pick)
}
function setPickPointer(pick:ActivePick,selectable:boolean){
  if(selectable){
    pick.previousCursor??=canvas.style.cursor
    canvas.style.cursor='pointer'
  }else if(pick.previousCursor!==undefined){
    canvas.style.cursor=pick.previousCursor
    pick.previousCursor=undefined
  }
}
function renderReferencePick(pick:ActivePick){
  if(pick!==activePick)return
  const bounds=size()
  let frame=pick.frame
  if(!frame||frame.viewport!==viewport||frame.width!==bounds.width||frame.height!==bounds.height||frame.geometry!==geometry){
    const projection=hitProjection(data(),pick.kind)
    const shapes:PickShape[]=projection.points.map(({point,screen})=>({id:point.elementId,point:screen}))
    const add=(id:string,points:readonly CanvasPosition[])=>shapes.push({id,points:points.map(p=>p.x+','+p.y).join(' ')})
    for(const {line,start,end} of projection.lines)add(line.elementId,[start,end])
    for(const {curve,points} of projection.curves)add(curve.elementId,points)
    for(const {arc,points} of projection.arcs)add(arc.elementId,points)
    for(const {polyline,points} of projection.polylines)add(polyline.elementId,points)
    for(const {line,runs,points} of [...projection.offsetLines,...projection.joinedPaths])for(const run of runs??[points])add(line.elementId,run)
    if(frame){pick.menu=undefined;pick.hover=undefined}
    frame=pick.frame={viewport,geometry,...bounds,projection,shapes}
  }
  const menu=pick.menu
  setPickPointer(pick,!!pick.hover&&!menu&&!pick.claimed)
  const current=()=>activePick===pick&&pick.menu===menu&&!pick.claimed
  modeRoot.render(createElement(TypeScriptReferencePick,{
    target:pick.conversionBase?webviewCanvasChromePresentationFor(ribbonPresentation).text('canvas.referencePick.target.conversionBase','Conversion base point'):pick.operation+' / '+pick.role,kind:pick.kind,presentation:ribbonPresentation,
    viewport:viewportElement,visibleTopInset:modeChrome.offsetHeight,size:bounds,shapes:frame.shapes,candidates:pick.candidates,
    staged:pick.staged,cursor:pick.cursor,hover:pick.hover,menu,busy:pick.claimed,
    focus:()=>canvas.focus(),
    preview:index=>{if(current()&&menu&&menu.active!==index){menu.active=index;renderReferencePick(pick)}},
    stage:choice=>{if(current())stageReference(pick,choice)},
    confirm:()=>{if(current())confirmReferencePick(pick)},
    cancel:()=>cancelPick(pick)
  }))
}
function openReferencePick(pick:ActivePick){
  status.textContent=pickHeading(pick)
  canvas.focus()
  modeChrome.style.display=''
  // Measure the shared controls before fitting or publishing pointer coordinates.
  flushSync(()=>renderReferencePick(pick))
  fitBelowPickControls(pick)
  requestKeyboardPick('prime')
  paintViewport();send({type:'referencePickStatus',generation,request:pick.request,status:'ready',viewport,size:size()})
}
function requestKeyboardPick(action:KeyboardPickAction){
  const pick=activePick
  if(!pick||pick.claimed)return
  if(!pick.keyboard){
    const requested=referencePickOutputs(visibleGeometry(),pick.data.outputs,pick.kind)
    const roster=++keyboardRosterSequence
    pick.keyboard={roster,requested,queue:action==='prime'?[]:[action],index:-1,option:0}
    status.textContent=webviewCanvasChromePresentationFor(ribbonPresentation).text('canvas.referencePick.loading','Finding accessible references…')
    send({type:'keyboardPickRequest',generation,request:pick.request,roster,candidates:requested,uses:pickUses(pick,requested)})
    return
  }
  if(action==='prime')return
  pick.pendingClick=undefined
  const keyboard=pick.keyboard
  if(!keyboard.items){keyboard.queue.push(action);return}
  const items=keyboard.items
  if(!items.length)return
  if(action==='apply'&&!pick.cursor&&pick.hover){
    const hovered=pick.candidates?.get(pick.hover)?.[0]
    if(hovered)stageReference(pick,hovered)
    return
  }
  if(action==='next'||action==='previous'){
    keyboard.index=pickCandidateIndex(items.length,keyboard.index,action==='next'?1:-1)
    keyboard.option=Math.min(keyboard.option,items[keyboard.index]!.expressions.length-1)
  }else{
    if(keyboard.index<0)keyboard.index=0
    const item=items[keyboard.index]!
    if(action!=='apply')keyboard.option=pickOptionIndex(item.expressions.length,keyboard.option,action==='nextOption'?1:-1)
  }
  const chosen=items[keyboard.index]!
  const choice=pick.candidates?.get(JSON.stringify(chosen.selected.path))?.[keyboard.option]
  if(!choice)return
  if(action==='apply'){stageReference(pick,choice);return}
  pick.cursor=choice;pick.hover=undefined
  status.textContent=chosen.selected.path.join('.')+' · '+chosen.expressions[keyboard.option]
  paint()
}
function cancelQueuedKeyboardPick(){
  // A focus transition can abandon the request before the Host answers.
  // Retire the pending roster; a later gesture issues a fresh nonce.
  if(activePick?.keyboard&&!activePick.keyboard.items){
    activePick.keyboard=undefined;activePick.pendingClick=undefined
    status.textContent=pickHeading(activePick)
  }
}
function resetPick(publish=true){
  const wasActive=!!activePick
  if(activePick?.privateDraft)retirePrivateDraft()
  if(activePick){
    setPickPointer(activePick,false)
    modeChrome.style.display='none';modeRoot.render(null)
  }
  if(activePick?.fitted&&viewport===activePick.fitted.during)viewport=activePick.fitted.before
  if(activePick?.priorSelection)selection=activePick.priorSelection
  if(activePick?.provisional&&!navigationData){
    geometry=[];presentation=undefined;fillProjection=undefined;layerFrame=undefined;selection=canvasSelection();provisionalDisplay=false
  }
  activePick=undefined;proofSession?.stop();proofSession=undefined
  if(wasActive&&publish)publishCurrentContext()
}
const currentNavigation=()=>navigation??(navigationData?(navigation=createCanvasNavigation(navigationData.sites,navigationData.outputs,geometry.map(item=>item.path),navigationData.bindingInspections)):undefined)
let pendingReveal:{request:number;selection:CanvasNavigationSelection}|{request:number;computed:ComputedReveal}|undefined
let startedGeneration:number|undefined
const data=(items=visibleGeometry())=>{
  const points:ComputedPoint[]=[],lines:{elementId:string;name:string;start:CanvasPosition;end:CanvasPosition}[]=[],curves:{elementId:string;name:string;segments:readonly CanvasCubic[]}[]=[],arcs:ComputedArcLine[]=[],polylines:ComputedPolyline[]=[],joinedPaths:(ComputedJoinedPath & {preserveGaps?:boolean})[]=[],offsetLines:ComputedOffsetLine[]=[]
  const ids:string[]=[],paths=new Map<string,readonly string[]>()
  for(const item of items){
    const elementId=JSON.stringify(item.path),name=item.path.join('.')
    ids.push(elementId);paths.set(elementId,item.path)
    if(item.kind==='point')points.push({kind:'point',elementId,name,...item.point})
    else if(item.kind==='segment')lines.push({elementId,name,start:item.start,end:item.end})
    else if(item.kind==='arc'){
      const point=(p:CanvasPosition,role:string):ComputedPoint=>({kind:'point',elementId:elementId+':'+role,name:name+'.'+role,...p})
      arcs.push({kind:'arcLine',elementId,name,centerPointId:null,center:point(item.center,'center'),start:point(item.start,'start'),end:point(item.end,'end'),
        radius:item.radius,startAngleDeg:item.presentationStartAngleDeg,endAngleDeg:item.presentationStartAngleDeg+item.sweepAngleDeg,sweepAngleDeg:item.sweepAngleDeg,
        startTangentAngleDeg:item.startTangentAngleDeg,endTangentAngleDeg:item.endTangentAngleDeg,length:item.length})
    }else if(item.kind==='polyline'){
      const point=(p:CanvasPosition,role:string):ComputedPoint=>({kind:'point',elementId:elementId+':'+role,name:name+'.'+role,...p})
      polylines.push({kind:'polyline',elementId,name,start:point(item.start,'start'),end:point(item.end,'end'),length:item.length,closed:item.closed,
        startTangentAngleDeg:item.startTangentAngleDeg,endTangentAngleDeg:item.endTangentAngleDeg,
        segments:item.segments.map((s,i)=>({kind:'line',start:point(s.start,'segment'+i+'.start'),end:point(s.end,'segment'+i+'.end'),length:s.length}))})
    }else if(item.kind==='joinedPath'||item.kind==='offsetLine'){
      const point=(p:CanvasPosition,role:string):ComputedPoint=>({kind:'point',elementId:elementId+':'+role,name:name+'.'+role,...p})
      const path={elementId,name,start:point(item.start,'start'),end:point(item.end,'end'),length:item.length,closed:item.closed,
        startTangentAngleDeg:item.startTangentAngleDeg,endTangentAngleDeg:item.endTangentAngleDeg,
        segments:item.segments.map((s,i):ComputedOffsetLine['segments'][number]=>{
          const base={start:point(s.start,'segment'+i+'.start'),end:point(s.end,'segment'+i+'.end'),length:s.length}
          return s.kind==='arc'?{...base,kind:'arc',center:point(s.center,'segment'+i+'.center'),radius:s.radius,startAngleDeg:s.startAngleDeg,sweepAngleDeg:s.sweepAngleDeg}
            :s.kind==='bezier'?{...base,kind:'bezier',control1:s.control1,control2:s.control2}:{...base,kind:'line'}
        })}
      if(item.kind==='offsetLine')offsetLines.push({...path,kind:'offsetLine',baseLineIds:[]})
      else joinedPaths.push({...path,kind:'joinedPath',pathIds:[],preserveGaps:item.offsetDerived===true})
    }else curves.push({elementId,name,segments:item.segments})
  }
  return {points,lines,curves,arcs,polylines,joinedPaths,offsetLines,ids,paths}
}
const size=()=>({width:canvas.clientWidth,height:canvas.clientHeight})
let lastDrawingFit:Viewport|undefined
function fitBelowPickControls(pick:ActivePick,force=false){
  const bounds=drawingBounds(visibleGeometry(),{showPoints:display.showCanvasPoints||pick.kind==='point'})
  if(!bounds)return false
  const ribbons=viewportElement.querySelectorAll<HTMLElement>('[data-ribbon-root] .command-ribbon-layer > div')
  // Reserve the stack margins and one candidate row. Hovering or staging
  // must not move the drawing out from under the pointer.
  const rowHeight=modeChrome.querySelector('strong')?.offsetHeight??0
  const stack=Array.from(ribbons).reduce((sum,row,i)=>sum+row.offsetHeight+(i?VSCODE_CANVAS_RIBBON_GAP:FLOATING_RIBBON_MARGIN),0)
  const top=modeChrome.offsetHeight+rowHeight+stack
  const next=fitPickViewport(bounds,size(),viewport,top,force,lastDrawingFit)
  if(!next)return false
  if(!force)pick.fitted={before:viewport,during:next}
  viewport=next
  return true
}
const fitDrawing=(ids?:ReadonlySet<string>)=>{
  if(!ids&&activePick&&fitBelowPickControls(activePick,true))return
  const bounds=drawingBounds(visibleGeometry(),{showPoints:display.showCanvasPoints,ids})
  if(!bounds)return
  // Reveal caps magnification. Full Fit uses the shared padding without a cap.
  const next=fitCanvasViewportToBounds({bounds,size:size(),currentZoom:viewport.zoom,...(ids?{maxZoom:MAX_CANVAS_ZOOM}:{})})
  if(next){
    viewport=next
    if(!ids)lastDrawingFit=next
  }
}
function visibleClickMembers(mode:ReturnType<typeof rectangleUpdateMode>){
  if(mode==='replace')return undefined
  const shown=visibleGeometry()
  if(display.showCanvasPoints&&shown===geometry)return undefined
  const explicit=currentDraggablePointIds()
  return new Set(shown.filter(item=>display.showCanvasPoints||item.kind!=='point'||explicit?.has(JSON.stringify(item.path))).map(item=>JSON.stringify(item.path)))
}
function commitSelection(path:readonly string[]|null,mode:ReturnType<typeof rectangleUpdateMode>='replace'){
  retirePaintLayer();if(drag?.paintMotion)clearPendingPointer()
  selection=clickSelection(selection,path,mode,visibleClickMembers(mode))
  retireColdReveal();temporaryReveal=undefined;pendingReveal=undefined
  const single=selection.single?selection.paths[0]!:null
  status.textContent=single?single.join('.'):selection.paths.length?selection.paths.length+' selected':initialEntry?.split(':').at(-1)??''
  paint();send({type:'selection',generation,path:single,...(mode==='replace'?{}:{paths:selection.paths}),viewport})
}
let confirmedBezier:{id?:string;elementId:string;generation:number;geometry:readonly CanvasGeometry[];viewport:Viewport;selection:typeof selection;display:CanvasDisplayDefaults;roster:ReadonlySet<string>;bounds:ViewportSize}|undefined
const highlightedBezierHandle=()=>activeDrag?.handle&&selection.single?typeScriptBezierHandleId(activeDrag.selected.path,activeDrag.handle):
  overlap.previewChoice?.handleId??(confirmedBezier?.generation===generation&&confirmedBezier.geometry===geometry&&confirmedBezier.viewport===viewport&&confirmedBezier.selection===selection&&confirmedBezier.display===display&&confirmedBezier.roster===bezierRoster&&confirmedBezier.bounds.width===canvas.clientWidth&&confirmedBezier.bounds.height===canvas.clientHeight?confirmedBezier.id:undefined)
const overlap=createTypeScriptCanvasOverlap(canvas,viewportElement,paint,(output,mode,handleId)=>{
  commitSelection(output.path,mode)
  confirmedBezier={...(handleId?{id:handleId}:{}),elementId:JSON.stringify(output.path),generation,geometry,viewport,selection,display,roster:bezierRoster,bounds:size()}
  if(handleId)paint()
})
const previewSelection=()=>{
  const choice=overlap.previewChoice
  if(choice)return clickSelection(selection,choice.output.path,choice.mode,visibleClickMembers(choice.mode))
  const keyboard=activePick?.claimed?undefined:activePick?.keyboard
  const path=keyboard?.items&&keyboard.index>=0?keyboard.items[keyboard.index]?.selected.path:undefined
  return path?canvasSelection([path]):undefined
}
const committedInputs=()=>({generation,geometry,viewport,display,selection,authority,navigationData,presentation,layerFrame,showDraggableTargets,draggableRoster})
function isCommitted(frame:ReturnType<typeof committedInputs>,bounds:ViewportSize){
  return generation===frame.generation&&geometry===frame.geometry&&viewport===frame.viewport&&
    display===frame.display&&selection===frame.selection&&authority===frame.authority&&navigationData===frame.navigationData&&
    presentation===frame.presentation&&layerFrame===frame.layerFrame&&
    showDraggableTargets===frame.showDraggableTargets&&draggableRoster===frame.draggableRoster&&
    bounds.width===canvas.clientWidth&&bounds.height===canvas.clientHeight
}
let displayFrame:ReturnType<typeof createDisplayFrame>|undefined
let structuralNamesFrame:{geometry:readonly CanvasGeometry[];ids:ReadonlySet<string>}|undefined
function structuralPointNames(){
  // Use the complete accepted/retained geometry, not just visible Layers.
  // Cache by the existing immutable frame identity, including drag frames.
  if(structuralNamesFrame?.geometry!==geometry)structuralNamesFrame={geometry,ids:structuralPathPointIds(geometry)}
  return structuralNamesFrame.ids
}
function refreshBezierRoster(){
  if(pointCreation||activeDrag||bezierAcceptedGeneration!==generation)return
  if(!navigationData||activePick||activeCopy||provisionalDisplay||commitDisplay){
    if(bezierRosterKey){bezierRoster=new Set();bezierRosterKey='';bezierRosterGeneration=undefined;bezierRosterRequest++}
    return
  }
  const key=showDraggableTargets?'all:'+generation:selection.single?'selected:'+generation+':'+selection.single:''
  if(key===bezierRosterKey)return
  bezierRoster=new Set();bezierRosterGeneration=undefined;bezierRosterKey=key
  const request=++bezierRosterRequest
  if(!key)return
  const selected=!showDraggableTargets&&selection.single?navigationData.outputs.find(output=>JSON.stringify(output.path)===selection.single):undefined
  const sites=new Set(navigationData.sites.calls.filter(call=>call.operation==='bezier').map(call=>call.id))
  const curves=visibleGeometry().filter(item=>item.kind==='bezier'&&(showDraggableTargets||JSON.stringify(item.path)===selection.single))
  if(!curves.length||!sites.size)return
  const paths=new Set(curves.map(item=>JSON.stringify(item.path)))
  const outputs=navigationData.outputs.filter(output=>sites.has(output.site)||paths.has(JSON.stringify(output.path)))
  const inspections=navigationData.inspections?.filter(row=>sites.has(row.target.site))
  if(inspections)send({type:'bezierRosterRequest',generation,request,...(!showDraggableTargets&&selected?{selected}:{}),outputs,geometry:curves,polarInspections:encodePolarInspections(inspections)})
}
function paintDisplay(d:ReturnType<typeof data>,s:ViewportSize,theme:CanvasTheme,shown:typeof selection){
  refreshBezierRoster()
  const themeKey=JSON.stringify(theme)
  const draggable=showDraggableTargets&&navigationData&&!pointCreation&&!activePick&&!activeDrag&&!provisionalDisplay&&!commitDisplay&&(display.showCanvasPoints||!activeCopy)?draggableRoster:undefined
  if(displayFrame&&displayFrame.current()&&displayFrame.draggable===draggable&&displayFrame.selected===shown.primary&&displayFrame.previewing===overlap.preview&&displayFrame.picking===!!activePick&&displayFrame.bezierRoster===bezierRoster&&displayFrame.highlighted===highlightedBezierHandle()&&displayFrame.showHandles===showDraggableTargets&&displayFrame.creationActive===!!pointCreation&&displayFrame.referencePick===!!activePick&&displayFrame.themeKey===themeKey){
    displayFrame.labels(new Set())
    return
  }
  if(displayFrame?.themeKey!==themeKey){
    for(const [key,value] of Object.entries(canvasThemeCssVariables(theme)))viewportElement.style.setProperty(key,value)
  }
  displayFrame=createDisplayFrame(d,s,theme,themeKey,shown,draggable)
}
function createDisplayFrame(d:ReturnType<typeof data>,s:ViewportSize,theme:CanvasTheme,themeKey:string,shown:typeof selection,draggable:ReadonlySet<string>|undefined){
  const selected=shown.primary,selectionIds=activePick?undefined:shown.ids
  const frame=committedInputs()
  const visible=visibleGeometry()
  const samePointLayout=(bounds:ViewportSize)=>generation===frame.generation&&viewport===frame.viewport&&
    display.showCanvasPoints===frame.display.showCanvasPoints&&visible===visibleGeometry()&&
    bounds.width===s.width&&bounds.height===s.height
  const toScreen=(p:CanvasPosition)=>worldToScreen(p,s,frame.viewport)
  // Ordinary hits share the displayed samples, including disconnected runs.
  // With names and arrows off, defer the full projection until the first hit.
  const resolver=draggable&&navigationData?createNumericDragCandidates(d,s,navigationData,true):undefined
  const draggablePoints=resolver&&draggable?d.points.flatMap(p=>{
    if(!draggable.has(p.elementId))return []
    const screen=toScreen(p),candidate=resolver(screen)
    // Same actual center hit admission as ordinary drag, including any
    // coincident fixed/other point and selected alias. No new drag model.
    return candidate&&JSON.stringify(candidate.output.path)===p.elementId?[{id:p.elementId,name:p.name,screen}]:[]
  }):[]
  const draggablePointIds=showDraggableTargets?new Set(draggablePoints.map(p=>p.id)):undefined
  let projection:ReturnType<typeof hitProjection>|undefined
  const ordinary=()=>projection??=hitProjection(d,null,draggablePointIds)
  const allPaths=display.showCanvasGeometryNames||display.showCanvasDirectionArrows
  const pathIds=selectionIds??(selected?new Set([selected]):undefined)
  const paths=allPaths?displayPaths(ordinary()):pathIds?.size?displayPaths(screenPaths(d,toScreen,pathIds)):[]
  const referencePick=!!activePick
  const structural=referencePick||!display.showCanvasPointNames?undefined:structuralPointNames()
  const pointLabels=d.points.filter(p=>display.showCanvasPointNames||p.elementId===selected||selectionIds?.has(p.elementId))
    .map(p=>({id:p.elementId,name:p.name,screen:toScreen(p),persistentName:!structural?.has(p.elementId)}))
  const points=referencePick?pickPointLabels(pointLabels,selected):pointLabels
  const hiddenNames=display.showCanvasPointNames&&!referencePick
    ?new Set(points.filter(p=>!p.persistentName&&p.id!==selected).map(p=>p.id)):undefined
  const obscuredPointNames=(display.showCanvasPointNames&&selectionIds?.size
    ?obscuredNamesAtSelection(points.filter(p=>!hiddenNames?.has(p.id)),selectionIds,selected):undefined)??new Set<string>()
  // Hover menu needs to know which normally hidden point captions can be
  // shown transiently. Keep every hit/selection/measurement row unchanged.
  for(const id of hiddenNames??[])obscuredPointNames.add(id)
  const range=overlap.preview?undefined:selection.range
  const path=range?.path
  const rangeFrame=range&&path?{id:JSON.stringify(path),frame:{name:path.join('.'),...containerScreenFrame(range.bounds,s,viewport)}}:undefined
  const highlighted=highlightedBezierHandle()
  const bezierHandles=pointCreation?[]:typeScriptBezierHandles(visibleGeometry(),selection.primary?new Set([selection.primary]):new Set(),s,viewport,bezierRoster,highlighted,showDraggableTargets&&!activePick&&!activeDrag&&!provisionalDisplay&&!commitDisplay)
  const props={size:s,theme,display,paths,points,selected,selectionIds,obscuredPointNames,rangeFrame,draggablePoints,bezierHandles,testBezierRosterGeneration:observe?bezierRosterGeneration:undefined,testRosterGeneration:observe&&draggable!==undefined?generation:undefined}
  let byId:Map<string,TypeScriptDisplayPath|TypeScriptDisplayPoint>|undefined
  function transient(id:string){
    if(!byId){
      byId=new Map()
      if(!frame.display.showCanvasGeometryNames)for(const path of allPaths?paths:displayPaths(ordinary()))byId.set(path.id,path)
      if(!frame.display.showCanvasPointNames||hiddenNames?.size)for(const {point,screen} of ordinary().points)
        if(!frame.display.showCanvasPointNames||hiddenNames?.has(point.elementId))
          byId.set(point.elementId,{id:point.elementId,name:point.name,screen})
    }
    return byId.get(id)
  }
  let showingHover=false
  function labels(hovered:ReadonlySet<string>){
    if(!showingHover&&!hovered.size)return
    showingHover=hovered.size>0
    const id=hovered.size===1?hovered.values().next().value:undefined
    displayRoot.render(createElement(TypeScriptCanvasDisplayOverlay,{...props,hovered,transient:id&&id!==selected?transient(id):undefined}))
  }
  displayRoot.render(createElement(TypeScriptCanvasDisplayOverlay,props))
  return {current:()=>isCommitted(frame,s),selected,previewing:overlap.preview,picking:!!activePick,draggable,bezierRoster,highlighted,showHandles:showDraggableTargets,creationActive:!!pointCreation,referencePick,themeKey,labels,paths:d.paths,draggablePointIds,obscuredPointNames,
    samePointLayout,hits:(pointer:CanvasPosition,includeFills=true)=>hitTestAt(d,pointer,ordinary(),includeFills).all()}
}
const displayCommandSetting:Record<PreviewDisplayCommand,keyof CanvasDisplayDefaults>={
  toggleCanvasPoints:'showCanvasPoints',toggleCanvasPointNames:'showCanvasPointNames',
  toggleCanvasGeometryNames:'showCanvasGeometryNames',toggleCanvasDirectionArrows:'showCanvasDirectionArrows',toggleCanvasFills:'showCanvasFills'
}
function toggleDisplay(command:PreviewDisplayCommand){
  if(activeDrag)return
  retireTemporaryReveal();clearPendingPointer()
  const key=displayCommandSetting[command]
  if(key==='showCanvasPoints')retireRange()
  display={...display,[key]:!display[key]}
  paint()
  reportInteraction()
}
let blankContextEligible=false
let clearContextLane:'selection-blank'|'selection-element'|undefined
let lastSelectionAvailability:{selected:typeof selection;generation:number;available:boolean;instanceAvailable:boolean;rangeAvailable:boolean}|undefined
function paint(){
  if(drag?.activationIntent&&!activationFrameCurrent(drag.activationIntent))clearPendingPointer(false)
  const phases=observe&&activeDrag?.selectiveRoles?{} as Record<string,number>:undefined
  let previous=phases?performance.now():0
  const phase=phases?(name:string)=>{const now=performance.now();phases[name]=Math.round((now-previous)*100)/100;previous=now}:undefined
  ordinaryFillFrame=undefined
  const stationaryHits=pointCursorHits
  const pendingPointer=hover.clear(true)
  overlap.invalidate()
  publishCurrentContext();phase?.('context')
  const d=data(),s=size(),dpr=window.devicePixelRatio||1
  if(s.width<=0||s.height<=0)return
  if(fitPending){fitPending=false;fitDrawing()}
  const width=Math.ceil(s.width*dpr),height=Math.ceil(s.height*dpr)
  if(canvas.width!==width)canvas.width=width
  if(canvas.height!==height)canvas.height=height
  context!.setTransform(dpr,0,0,dpr,0,0)
  // A preview is an evaluated geometry presentation, not a synthetic legacy
  // document. Use exactly the existing Canvas painter and viewport mapping.
  const rankById=new Map(d.ids.map((id,index)=>[id,index]));phase?.('geometryData')
  const theme=resolveCanvasTheme(getComputedStyle(document.body)),shown=previewSelection()??selection;phase?.('theme')
  if(presentation&&(fillProjection?.presentation!==presentation||fillProjection.geometry!==geometry)){
    // Canonical fill evidence must not depend on whichever Layers were
    // visible when this generation first painted. A later view toggle uses
    // the exact same geometry and authored fill, without reevaluation.
    const all=visibleGeometry()===geometry?d:data(geometry.filter(item=>item.kind==='polyline'||item.kind==='joinedPath'||item.kind==='offsetLine'))
    const closed=new Map([...all.polylines,...all.joinedPaths,...all.offsetLines].map(item=>[item.elementId,item]))
    fillProjection={presentation,geometry,fills:projectResolvedCanvasFills(presentation.resolutions,id=>closed.get(id))}
  }
  const paintedFills=renderCanvasGeometry({ctx:context!,size:s,viewport,lines:d.lines,curves:d.curves,points:d.points,arcs:d.arcs,polylines:d.polylines,joinedPaths:d.joinedPaths,offsetLines:d.offsetLines,drawingOrder:{ids:d.ids,rankById},
    visibleElementIds:new Set(d.ids),selectedElementIdSet:shown.ids,selectedElementId:shown.primary,
    ...(presentation?{effectiveDrawingModifierStrokes:presentation.strokes,effectiveDrawingModifierResolutions:presentation.resolutions,canvasFills:fillProjection!.fills}:{}),
    canvasTheme:theme,canvasGridSettings:grid,showCanvasPoints:display.showCanvasPoints,showCanvasFills:display.showCanvasFills,isPointPickActive:false,isNumericReferencePickActive:false,isLinePickActive:false})
  phase?.('geometryPaint')
  // An ordinary interior hit is allowed only for an actually painted
  // contour in this accepted view. The shared Path2D helper caches precise
  // CSS-pixel paths; its paint/nonzero semantics stay the same as legacy.
  if(fillProjection&&display.showCanvasFills&&paintedFills?.size&&!commitDisplay&&!provisionalDisplay){
    const frame=committedInputs(),fills=fillProjection.fills
    const inside=canvasFillInteriorHitTest(fills,s,viewport,()=>context)
    ordinaryFillFrame={current:()=>isCommitted(frame,s),contains:(id,position)=>paintedFills.has(id)&&inside(id,position)}
  }
  // A keyboard choice or Escape can repaint without moving the mouse.
  // A move queued before this repaint supersedes the last displayed hits.
  // Reuse only the same point layout, with the new drag roster.
  const cursorHits=(pendingPointer||stationaryHits)&&ordinaryPointer()&&displayFrame?.samePointLayout(s)
    ? pendingPointer?displayFrame.hits(pendingPointer,false):stationaryHits
    : undefined
  paintDisplay(d,s,theme,shown);phase?.('overlay')
  if(cursorHits)updatePointCursor(display.showCanvasPoints?cursorHits:cursorHits.filter(hit=>hit.kind!=='point'||currentDraggablePointIds()?.has(hit.elementId)))
  temporaryRevealRoot.render(temporaryReveal?createElement(ImmutableGeometryRevealOverlay,{shape:temporaryReveal,size:s,viewport,theme,showPointNames:true,showGeometryNames:true}):null)
  paintRibbon(s);phase?.('ribbon')
  paintLayerPanel();phase?.('layer')
  if(activePick)renderReferencePick(activePick)
  if(observePaired)pairedPaintSequence++
  pairedDragObserver?.paintOccurred()
  if(pairedDragObserver)observePairedOrdinaryFormalPaint()
  return phases
}
// Capture-only current ordinary repaint, including the real Reset View
// command used to calibrate pointer input. No publication or Source authority.
let pairedDragNormalized:{visible:readonly CanvasGeometry[];normalized:ReturnType<typeof typescriptPairedDragPaintGeometry>}|undefined
function observePairedOrdinaryFormalPaint(){
  const accepted=pairedDragAcceptedVersion;
  if(!pairedDragObserver||accepted?.generation!==generation||lastDisplay?.generation!==generation||lastDisplay.geometry!==geometry||lastDisplay.data!==navigationData||!navigationData||lastDisplay.privateResult||provisionalDisplay||commitDisplay||activeDrag||activePick)return;
  const captured=lastDisplay,capturedGeometry=geometry,capturedViewport=viewport,capturedGeneration=generation,capturedSurface=pairedDragSurface(),visible=visibleGeometry();
  if(pairedDragNormalized?.visible!==visible)pairedDragNormalized={visible,normalized:typescriptPairedDragPaintGeometry(visible)};
  const normalized=pairedDragNormalized.normalized;if(!normalized){pairedDragObserver.noteFormalNormalizationRefusal();return;}
  pairedDragObserver.formalPaint({sourceVersion:accepted.version,geometry:normalized,surface:capturedSurface,zoom:viewport.zoom,viewport:{panX:viewport.panX,panY:viewport.panY},stillCurrent:()=>pairedDragAcceptedVersion===accepted&&lastDisplay===captured&&geometry===capturedGeometry&&viewport===capturedViewport&&generation===capturedGeneration&&JSON.stringify(pairedDragSurface())===JSON.stringify(capturedSurface)&&!provisionalDisplay&&!commitDisplay&&!activeDrag&&!activePick&&document.visibilityState==='visible'})
}
const refreshActiveDragFeedback=()=>{
  if(activeDrag?.mixedGuideShown&&!activeDrag.released){
    activeDrag.mixedGuideShown=false
    renderPointDragFeedback(activeDrag)
  }
}
const observer=new ResizeObserver(()=>{
  if(drag?.paintMotion&&(canvas.clientWidth!==drag.paintMotion.bounds.width||canvas.clientHeight!==drag.paintMotion.bounds.height))clearPendingPointer()
  if(drag?.rectangle&&!drag.rectangle.current())clearPendingPointer()
  paint();refreshActiveDragFeedback()
});observer.observe(canvas)
const chromeObserver=new ResizeObserver(()=>{
  ribbonFrame=undefined;paintRibbon(size())
  // Mode chrome is rendered asynchronously and can wrap in a narrow
  // Canvas. Reconcile the Layer panel from its measured height as well.
  paintLayerPanel()
  if(activePick?.menu)renderReferencePick(activePick)
})
chromeObserver.observe(modeChrome)
const themeObserver=new MutationObserver(()=>{paint();refreshActiveDragFeedback()});themeObserver.observe(document.body,{attributes:true,attributeFilter:['class','style']})
function clear(message='Updating Canvas…',retained?:readonly CanvasGeometry[],request?:number,preservePaint=false,keepPaintMotion=false,keepNativeSource=false){if(!keepNativeSource)sourcePendingVisual=undefined;retireColdReveal();acceptedPaintOnly=undefined;temporaryReveal=undefined;computedReveals=undefined;blankContextEligible=false;clearContextLane=undefined;instanceAvailabilityCache=undefined;pendingRange=undefined;ranges=undefined;draggableRoster=undefined;draggableRosterRequest++;bezierRoster=new Set();bezierRosterKey='';bezierRosterGeneration=undefined;bezierRosterRequest++;bezierAcceptedGeneration=undefined;confirmedBezier=undefined;if(!keepPaintMotion)clearPendingPointer(false);resetNumericDrag(false);resetCopy(false,false);resetPick(false);if(preservePaint){if(authority)session.retireForPresentationRevision()}else session.stop();authority=undefined;pending=undefined;stagedPreviewArtifact=undefined;provisionalDisplay=false;commitDisplay=retained!==undefined;commitDisplayRequest=retained?request:undefined;geometry=retained??[];if(!retained){presentation=undefined;fillProjection=undefined;layerFrame=undefined}if(!keepPaintMotion)selection=canvasSelection();navigation=undefined;navigationData=undefined;pendingReveal=undefined;diagnostic.textContent='';status.textContent=message;paint()}
function report(error:string){const sourceVisual=sourcePendingVisual;sourcePendingVisual=undefined;if(sourceVisual){presentation=undefined;fillProjection=undefined;layerFrame=undefined}retirePaintLayer();if(drag?.paintMotion)clearPendingPointer();send({type:'previewTerminalFailure',generation});if(pointCreation)endPointCreation(true);if(commitDisplay){geometry=[];commitDisplay=false;commitDisplayRequest=undefined;paint()}diagnostic.textContent=error;status.textContent='Canvas unavailable';send({type:'rendered',generation,paths:[],diagnostic:error})}
function actualAcceptedNumericScope(scope:NumericCanvasScope|undefined){
  return isCurrentNumericScope(scope,{session:previewArtifacts.documentId,generation,fingerprint:lastDisplay?.data.sites.identity.sourceFingerprint??'',
    ordinaryCurrent:lastDisplay?.generation===generation&&!lastDisplay.privateResult})
}
window.addEventListener('message',async event=>{
  const message=event.data as Partial<PreviewHostMessage>&{previewInstance?:string}
  if(previewInstance&&message?.previewInstance!==previewInstance)return
  if(message?.type==='pairedDragSource'){if(pairedDragObserver&&Number.isSafeInteger(message.version)&&typeof message.text==='string')pairedDragObserver.source(message.version!,message.text);return}
  if(!message||!Number.isSafeInteger(message.generation))return
  if(message.generation!<generation){
    // Test-only readback of the existing global generation refusal; old
    // owner replies never reach an operation handler or mutate live state.
    if(observe&&message.type==='numericActivationOwnerReceipt'&&typeof message.intent==='number'&&typeof message.epoch==='number')
      send({type:'numericActivationOwnerIgnored',generation,epoch:message.epoch,intent:message.intent})
    return
  }
  if(message.type==='resolvePaintLayerNavigation'){
    if(message.generation!==generation||!message.intent||!message.sourceFingerprint)return
    const prior=pendingPaintLayer;pendingPaintLayer=undefined
    const targets=prior&&prior.sourceGeneration+1===generation&&prior.fingerprint===message.sourceFingerprint&&JSON.stringify(prior.intent)===JSON.stringify(message.intent)&&
      layerFrame&&layerPanelCanOperate()&&layerFrame.sites?.identity.sourceFingerprint===message.sourceFingerprint?paintLayerNavigationTargets(layerFrame,message.intent):[]
    send({type:'paintLayerNavigationResolved',generation,sourceFingerprint:message.sourceFingerprint,intent:message.intent,targets})
    return
  }
  if(message.type==='paintMotionCancel'){
    if(drag?.paintMotion?.id===message.gesture)clearPendingPointer()
    return
  }
  if(message.type==='paintMotionGrant'){
    const pointer=drag,gesture=pointer?.paintMotion
    if(!pointer||!gesture||message.generation!==generation||gesture.id!==message.gesture||gesture.refreshGeneration!==generation||!paintMotionCurrent(pointer)||!gesture.candidate){if(gesture?.id===message.gesture)clearPendingPointer();return}
    // Qualification belongs to this same captured pointer, never to a
    // replacement DOM owner or an already released gesture. Discard all
    // displacement made during the observation; future motion starts here.
    const verified=numericDragCandidate(gesture.hit)
    if(!verified||!sameReferenceOccurrence(verified.output,gesture.candidate.output)||JSON.stringify(verified.output.path)!==JSON.stringify(gesture.path)){clearPendingPointer();return}
    pointer.candidate=verified;pointer.start=pointer.last;pointer.moved=false;pointer.paintQualified=true;delete pointer.paintMotion
    send({type:'paintMotionQualified',generation,gesture:gesture.id,pointerId:pointer.id});publishCurrentContext();return
  }
  if(message.type==='numericCanvasState'){
    const state=message.state
    if(message.generation!==generation||!state||!Number.isSafeInteger(state.epoch)||state.epoch<numericEpoch||state.epoch<(numericCanvasState?.epoch??numericEpoch)||typeof state.active!=='boolean'||typeof state.enabled!=='boolean'||state.scope&&!actualAcceptedNumericScope(state.scope))return
    numericCanvasState=state
    if(state.active)awaitingCanvasOwner=false
    // A newly accepted current ordinary state may overtake an older
    // interaction receipt (e.g. a revision while it was in flight). This
    // synchronizes/retire epochs, never grants a pending activation. Only a
    // later real activation transition can admit a fresh inactive down.
    if(canSynchronizeNumericEpoch(state,numericEpoch,{session:previewArtifacts.documentId,generation,fingerprint:navigationData?.sites.identity.sourceFingerprint??'',
      ordinaryCurrent:!!navigationData&&lastDisplay?.generation===generation&&lastDisplay.data===navigationData&&!lastDisplay.privateResult&&!provisionalDisplay&&!commitDisplay,
      visible:document.visibilityState==='visible',activeDrag:!!activeDrag})){
      numericEpoch=state.epoch;numericEnabled=state.enabled;awaitingCanvasOwner=!state.active
      if(drag?.activationIntent||drag?.candidate||drag?.paintMotion)clearPendingPointer()
      observePairedNumericState()
      return
    }
    const intent=drag?.activationIntent
    if(intent){
      if(!activationFrameCurrent(intent)||!intent.lane.observe(state))clearPendingPointer()
    }
    observePairedNumericState()
    return
  }
  if(message.type==='numericActivationOwnerReceipt'){
    const pointer=drag,held=pointer?.activationIntent
    // A correlated read-only current-owner answer is not an epoch change
    // and never replaces the current state or affects a newer intent.
    if(!pointer||!held?.probeSent||message.generation!==generation||typeof message.intent!=='number'||typeof message.epoch!=='number'||
      !matchesNumericOwnerReply(message.intent,held.id,message.epoch,numericEpoch)||numericCanvasState?.active!==true||!numericCanvasState.enabled||numericCanvasState.epoch!==numericEpoch||
      !activationFrameCurrent(held)||!held.lane.grantCurrent(message.state)){
      if(observe&&typeof message.intent==='number'&&typeof message.epoch==='number')send({type:'numericActivationOwnerIgnored',generation,epoch:message.epoch,intent:message.intent})
      return
    }
    noteActivationPointer(pointer,'owner-receipt');tryActivatePointer(pointer)
    return
  }
  if(message.type==='numericInteraction'){
    const nextEpoch=message.epoch
    if(typeof nextEpoch!=='number'||!Number.isSafeInteger(nextEpoch)||nextEpoch<=numericEpoch||typeof message.enabled!=='boolean')return
    if(message.canvasState&&(message.canvasState.epoch!==nextEpoch||message.canvasState.enabled!==message.enabled||message.canvasState.scope&&!actualAcceptedNumericScope(message.canvasState.scope)))return
    if(message.activationFrom?.scope&&!actualAcceptedNumericScope(message.activationFrom.scope))return
    const pointer=drag,intent=pointer?.activationIntent
    // A later authoritative state may overtake a held receipt (e.g. a
    // second deactivation or new accepted Source). Never overwrite it with
    // the obsolete activation state or treat it as a fresh offer.
    const laterState=numericCanvasState&&numericCanvasState.epoch>=nextEpoch?numericCanvasState:undefined
    const granted=!!(!laterState&&intent&&message.enabled&&message.generation===generation&&message.canvasState?.epoch===nextEpoch&&
      activationFrameCurrent(intent)&&intent.lane.grant(message.canvasState,message.activationFrom))
    numericEpoch=nextEpoch;numericEnabled=message.enabled
    numericCanvasState=laterState??(message.generation===generation?message.canvasState:message.canvasState?{epoch:nextEpoch,active:message.canvasState.active,enabled:message.canvasState.enabled}:undefined)
    awaitingCanvasOwner=numericCanvasState?.active===false
    observePairedNumericState()
    // A pending activation is not an old candidate or issued request. Only
    // the exact ordinary activation offer may mint a new current candidate.
    if(intent&&pointer&&granted&&drag===pointer){noteActivationPointer(pointer,'offer');tryActivatePointer(pointer)}
    else{
      if(drag?.activationIntent||drag?.candidate||drag?.paintMotion)clearPendingPointer(true,"numericInteraction")
      if(activeDrag&&activeDrag.request!==message.claimed)resetNumericDrag(true)
    }
    return
  }
  if((message.type==='startNumericStep'||message.type==='updateNumericStep'||message.type==='releaseNumericStep'
    ||message.type==='prepareNumericDrag'||message.type==='verifyNumericDrag')&&(!numericEnabled||message.epoch!==numericEpoch))return
  if(message.type==='rangeChoice'){
    if(message.generation===generation&&pendingRange&&message.request===pendingRange.request){
      const {choices}=pendingRange
      pendingRange=undefined
      if(message.index!==undefined&&choices===nextRange())commitRange(choices[message.index])
    }
    return
  }
  if(message.type==='keyboardPickRoster'){
    const pick=activePick,keyboard=pick?.keyboard
    if(message.generation!==generation||!pick||pick.claimed||message.request!==pick.request||!keyboard||keyboard.items||message.roster!==keyboard.roster||!Array.isArray(message.candidates))return
    if(message.retry===true){cancelQueuedKeyboardPick();return}
    const candidates=acceptedPickCandidates(keyboard.requested,message.candidates)
    keyboard.items=candidates
    pick.candidates=choicesByElement(candidates)
    status.textContent=pickHeading(pick)
    renderReferencePick(pick)
    const pendingClick=pick.pendingClick;pick.pendingClick=undefined
    if(document.activeElement===canvas)pendingClick?.()
    const actions=keyboard.queue;keyboard.queue=[]
    if(document.activeElement===canvas)for(const action of actions){if(activePick!==pick||pick.claimed)break;requestKeyboardPick(action)}
    return
  }
  if(message.type==='canvasRibbonPresentation'){
    if(message.generation!==generation||!message.presentation)return
    ribbonPositions=normalizeVscodeCanvasRibbonPositions(message.positions)
    hover.clear()
    ribbonPresentation=message.presentation
    if(pointCreation){renderPointCreationChrome();status.textContent=pointCreationText()}
    if(activePick)renderReferencePick(activePick)
    if(!displayInitialized&&message.display){
      if(display.showCanvasPoints!==message.display.showCanvasPoints)retireRange()
      display={...message.display};displayInitialized=true;paint()
    }
    else paintRibbon(size())
    return
  }
  if(message.type==='canvasGrid'){
    if(message.generation!==generation||!message.grid)return
    if(drag?.paintMotion&&JSON.stringify(grid)!==JSON.stringify(normalizeCanvasGridSettings(message.grid)))clearPendingPointer()
    grid=normalizeCanvasGridSettings(message.grid)
    paint()
    if(initialEntry)reportInteraction()
    return
  }
  if(message.type==='requestPointConversionFrame'){
    if(message.generation!==generation||typeof message.request!=='number'||!Number.isSafeInteger(message.request))return
    const data=navigationData
    send({type:'pointConversionFrame',generation,request:message.request,
      ...(data&&!pointCreation&&!activeDrag&&!activePick&&!activeCopy&&!provisionalDisplay&&!commitDisplay&&data.inspections?
        {sourceFingerprint:data.sites.identity.sourceFingerprint,outputs:data.outputs,uses:data.uses,geometry:encodePointConversionGeometry(geometry),inspections:encodePolarInspections(data.inspections),selected:selection.paths.flatMap(path=>{const matches=data.outputs.filter(o=>JSON.stringify(o.path)===JSON.stringify(path));return matches.length===1?matches:[]})}:{})})
    return
  }
  if(message.type==='startPointConversionBasePick'){
    if(message.generation!==generation||!Number.isSafeInteger(message.request))return
    if(!navigationData||pointCreation||activeDrag||activeCopy||activePick||commitDisplay||provisionalDisplay||!Array.isArray(message.candidates)){
      send({type:'pointConversionBaseCancelled',generation,request:message.request!});return
    }
    const data=navigationData
    const requested=referencePickOutputs(visibleGeometry(),data.outputs,'point')
    const candidates=acceptedPickCandidates(requested,message.candidates)
    if(!candidates.length){send({type:'pointConversionBaseCancelled',generation,request:message.request!});return}
    hover.clear();clearPendingPointer();retireRange();overlap.cancel()
    retireTemporaryReveal();activePick={request:message.request!,kind:'point',site:'',role:'',claimed:false,provisional:false,data,conversionBase:true,priorSelection:selection,
      candidates:choicesByElement(candidates),keyboard:{roster:++keyboardRosterSequence,requested,queue:[],items:candidates,index:-1,option:0}}
    openReferencePick(activePick);return
  }
  if(message.type==='verifyPointConversion'){
    const {request,pattern,authority,wasm}=message
    if(message.generation!==generation||typeof request!=='number'||!Number.isSafeInteger(request)||!pattern?.sourceSites||!authority||!Array.isArray(wasm))return
    stopConversionProof()
    const proof=new PatternSession(()=>authority,()=>new BrowserWorkerTransport(document,nonce),5000)
    const active={request,session:proof};conversionProof=active
    const result=await proof.run(pattern,Uint8Array.from(wasm),{})
    proof.stop()
    if(conversionProof!==active||message.generation!==generation)return
    conversionProof=undefined
    send({type:'pointConversionVerified',generation,request,sourceFingerprint:pattern.sourceFingerprint,
      ...(result.status==='success'&&result.sourceOutputs&&result.sourceUses&&result.canvasGeometry&&result.sourceInspections?
        {outputs:result.sourceOutputs,uses:result.sourceUses,geometry:encodePointConversionGeometry(result.canvasGeometry),inspections:encodePolarInspections(result.sourceInspections)}:{})})
    return
  }
  if(message.type==='finishPointConversion'){
    if(conversionProof?.request===message.request)stopConversionProof()
    if(activePick?.conversionBase&&activePick.request===message.request){resetPick();status.textContent=initialEntry?.split(':').at(-1)??'';paint()}
    return
  }
  if(message.type==='startPointCreation'){
    if(message.generation===generation&&typeof message.run==='number'&&Number.isSafeInteger(message.run))startPointCreation(message.run)
    return
  }
  if(message.type==='finishPointCreation'){
    if(message.generation===generation&&pointCreation?.run===message.run){
      endPointCreation();if(message.diagnostic)status.textContent=message.diagnostic
    }
    return
  }
  if(message.type==='requestPointCreationFrame'){
    if(message.generation===generation&&pointCreation&&pointCreation.run===message.run&&typeof message.request==='number'&&Number.isSafeInteger(message.request)&&navigationData&&!commitDisplay&&!provisionalDisplay){
      const mode=pointCreation,accepted=lastDisplay
      delete mode.privateFrame
      if(accepted?.privateResult){
        if(accepted.generation!==generation||accepted.data!==navigationData||!session.hasCurrentSelectiveRead(accepted.privateResult)){endPointCreation(true);return}
        mode.privateFrame={request:message.request,generation,result:accepted.privateResult,data:navigationData}
      }
      send({type:'pointCreationFrame',generation,run:mode.run,request:message.request,outputs:navigationData.outputs,uses:navigationData.uses,geometry,
        ...(mode.privateFrame?{privateRead:true as const,sourceFingerprint:navigationData.sites.identity.sourceFingerprint}:{})})
    }
    return
  }
  if(message.type==='verifyPointCreation'){
    const mode=pointCreation,pattern=message.pattern,proposalAuthority=message.authority
    if(message.generation!==generation||!mode||mode.run!==message.run||typeof message.request!=='number'||!Number.isSafeInteger(message.request)||mode.proof)return
    const artifact=acceptedPointCreationArtifact(message.generation,generation,navigationData,lastDisplay,commitDisplay||provisionalDisplay)
    const privateFrame=mode.privateFrame
    const privateCurrent=()=>!!privateFrame&&privateFrame.request===message.request&&privateFrame.generation===generation&&
      lastDisplay?.privateResult===privateFrame.result&&lastDisplay.data===privateFrame.data&&navigationData===privateFrame.data&&session.hasCurrentSelectiveRead(privateFrame.result)
    if(!proposalAuthority||!pattern||!artifact||(message.privateScope?!pattern.selective?.sourceObservationSites||!!pattern.sourceSites||!privateCurrent():!pattern.sourceSites||!!privateFrame)){
      send({type:'pointCreationVerified',generation,run:mode.run,request:message.request,sourceFingerprint:message.pattern?.sourceFingerprint??''})
      return
    }
    // The accepted Canvas already owns this exact packaged geometry artifact,
    // as for Reference Pick. Do not marshal its millions of bytes as a host
    // number array again; the proof still starts a fresh isolated Worker.
    const currentGeneration=generation,proof=new PatternSession(()=>proposalAuthority,()=>new BrowserWorkerTransport(document,nonce),5000)
    mode.proof=proof;delete mode.verified
    const result=await proof.run(pattern,artifact,{})
    if(pointCreation!==mode||generation!==currentGeneration){proof.stop();return}
    if(message.privateScope){
      const verified=privateCurrent()&&privateFrame&&session.verifySelectivePointCreation(privateFrame.result,proof,result,message.privateScope)
      const read=verified&&proof.selectiveReadContext(result)
      if(read&&result.status==='success'&&result.canvasGeometry&&result.demand){
        mode.verified={request:message.request,authority:proposalAuthority,display:displayCandidate(proof,result,pattern,artifact),owner:proof}
        send({type:'pointCreationVerified',generation,run:mode.run,request:message.request,sourceFingerprint:pattern.sourceFingerprint,
          privateVerified:true,selectiveNativeCalls:result.demand.counts.constructions,outputs:read.outputs,uses:read.uses,geometry:result.canvasGeometry})
        return
      }
    }else if(result.status==='success'&&result.canvasGeometry&&result.sourceOutputs&&result.sourceUses)
      mode.verified={request:message.request,authority:proposalAuthority,display:displayCandidate(proof,result,pattern,artifact)}
    proof.stop();delete mode.proof
    send({type:'pointCreationVerified',generation,run:mode.run,request:message.request,sourceFingerprint:pattern.sourceFingerprint,
      ...(!message.privateScope&&result.status==='success'&&result.canvasGeometry&&result.sourceOutputs&&result.sourceUses?{outputs:result.sourceOutputs,uses:result.sourceUses,geometry:result.canvasGeometry}:{})})
    return
  }
  if(message.type==='selectCreatedPoint'){
    const path=message.path
    if(message.generation===generation&&pointCreation?.run===message.run&&Array.isArray(path)&&visibleGeometry().some(item=>item.kind==='point'&&JSON.stringify(item.path)===JSON.stringify(path))){
      selection=canvasSelection([path]);status.textContent=pointCreationText();paint()
      send({type:'selection',generation,path:[...path],paths:selection.paths,viewport})
    }
    return
  }
  if(message.type==='bezierRoster'){
    if(message.generation===generation&&message.request===bezierRosterRequest&&navigationData&&Array.isArray(message.handles)){
      bezierRoster=new Set(message.handles.map(row=>typeScriptBezierHandleId(row.path,row.handle)));bezierRosterGeneration=generation;paint()
    }
    return
  }
  if(message.type==='draggableRoster'){
    if(message.generation===generation&&message.request===draggableRosterRequest&&showDraggableTargets&&navigationData&&Array.isArray(message.paths)){
      draggableRoster=new Set(message.paths.map(path=>JSON.stringify(path)))
      paint()
    }
    return
  }
  if(message.type==='canvasCommand'){
    if(message.generation===generation&&message.commandId){
      retirePaintLayer();if(drag?.paintMotion)clearPendingPointer()
      const command=message.commandId
      if(command==='toggleCanvasPoints'||command==='toggleCanvasPointNames'||command==='toggleCanvasGeometryNames'||command==='toggleCanvasDirectionArrows'||command==='toggleCanvasFills')toggleDisplay(command)
      else if(command==='toggleCanvasDraggableTargets')toggleDraggableTargets()
      else if(command==='clearCanvasSelection')clearSelection()
      else if(command==='selectParentGroup')selectBelongingRange()
      else if(command==='selectInstance')selectInstance()
      else runViewportCommand(command)
    }
    return
  }
  if(message.type==='testInput'){
    if(!observe||message.generation!==generation||!message.input)return
    const {x,y,action}=message.input
    if(!Number.isFinite(x)||!Number.isFinite(y))return
    if(action==='losePreviewArtifact'){
      // Test-only loss of byte custody. The ambient previewWasm copy remains
      // present to prove that reference messages cannot fall back to it.
      previewArtifacts.retire()
      send({type:'previewArtifactObserved',generation,phase:'lost'})
      return
    }
    const r=canvas.getBoundingClientRect(),cx=r.left+x,cy=r.top+y
    if(action==='cancel'||action==='confirmOverlap')canvas.dispatchEvent(new KeyboardEvent('keydown',{key:action==='cancel'?'Escape':'Enter',cancelable:true}))
    else if(action==='fit')runViewportCommand('fitDrawing')
    else if(action==='zoom')canvas.dispatchEvent(new WheelEvent('wheel',{clientX:cx,clientY:cy,deltaY:-100,cancelable:true}))
    else if(action==='dragStart'||action==='dragMove'||action==='dragEnd'){
      const type=action==='dragStart'?'pointerdown':action==='dragMove'?'pointermove':'pointerup'
      canvas.dispatchEvent(new PointerEvent(type,{pointerId:2,button:0,clientX:cx,clientY:cy}));send({type:'numericDragInputProcessed',generation,action})
    }else if(action==='click'||action==='pan'){
      canvas.dispatchEvent(new PointerEvent('pointerdown',{pointerId:1,button:action==='pan'?1:0,clientX:cx,clientY:cy}))
      if(action==='pan')canvas.dispatchEvent(new PointerEvent('pointermove',{pointerId:1,clientX:cx+20,clientY:cy+10}))
      canvas.dispatchEvent(new PointerEvent('pointerup',{pointerId:1,button:action==='pan'?1:0,clientX:cx+(action==='pan'?20:0),clientY:cy+(action==='pan'?10:0)}))
    }
    if(action==='zoom')reportInteraction()
    return
  }
  if(message.type==='retireNativeSourceDisplay'){
    if(message.generation!==generation||!sourcePendingVisual)return
    sourcePendingVisual=undefined;commitDisplay=false;commitDisplayRequest=undefined
    geometry=[];presentation=undefined;fillProjection=undefined;layerFrame=undefined
    paint();return
  }
  if(message.type==='showReferenceDraft'){
    const retained=lastDisplay
    if(message.generation!==generation||activePick||navigationData||!retained||retained.generation!==message.predecessor||
      retained.privateResult&&(retainedPrivateDraft?.display!==retained||retainedPrivateDraft.scope.generation!==generation))return
    if(sourcePendingVisual){sourcePendingVisual=undefined;commitDisplay=false;commitDisplayRequest=undefined}
    provisionalDisplay=true;geometry=retained.geometry;presentation=retained.presentation;layerFrame=retained.layer;viewport=retained.viewport;selection=canvasSelection()
    diagnostic.textContent='';status.textContent='Draft · previous Canvas · Option+Enter to pick';paint()
    send({type:'referenceDraftDisplay',generation,predecessor:retained.generation,geometry,viewport,size:size(),status:status.textContent});return
  }
  if(message.type==='inspectSource'){
    const data=navigationData
    if(message.generation!==generation||!Number.isSafeInteger(message.request)||!data)return
    if(typeof message.file!=='string'||typeof message.offset!=='number'||typeof message.selectionStart!=='number'||typeof message.selectionEnd!=='number')return
    const occurrence=selection.single?data.outputs.find(output=>JSON.stringify(output.path)===selection.single):undefined
    const query:InspectionQuery=overlap.preview||activeDrag||activePick||activeCopy||provisionalDisplay||commitDisplay?{status:"unavailable"}:inspectSourceEvaluation(data.sites,data.inspections,{file:message.file,offset:message.offset,start:message.selectionStart,end:message.selectionEnd},data.outputs,occurrence,data.bindingInspections,data.admittedKind)
    send({type:'inspectionResult',generation,request:message.request!,sourceFingerprint:data.sites.identity.sourceFingerprint,query})
    return
  }
  if(message.type==='startNumericStep'){
    if(message.generation!==generation||!Number.isSafeInteger(message.request))return
    const request=message.request!
    const choices=navigationData?.outputs.filter(output=>output.site===message.site&&output.projection==='result'
      &&visibleGeometry().some(item=>item.kind===(message.handle?'bezier':'point')&&JSON.stringify(item.path)===JSON.stringify(output.path)))??[]
    if(pointCreation||overlap.preview||choices.length!==1||activeDrag||activePick||provisionalDisplay||commitDisplay
      ||(message.role===undefined||!['dx','dy','angle','distance','length','station','curveSide'].includes(message.role))||(typeof message.delta!=='number'||!Number.isSafeInteger(message.delta)||message.delta===0)){
      send({type:'numericStepUnavailable',generation,epoch:numericEpoch,request});return
    }
    clearPendingPointer()
    const drag=beginNumericDrag(choices[0]!,request,message.handle,message.expression)
    if(!drag){send({type:'numericStepUnavailable',generation,epoch:numericEpoch,request});return}
    drag.step={request,role:message.role}
    updateNumericDrag(drag,{x:message.role==='dy'?0:message.delta,y:message.role==='dy'?message.delta:0})
    return
  }
  if(message.type==='updateNumericStep'||message.type==='releaseNumericStep'){
    const drag=activeDrag
    if(message.generation!==generation||!drag?.step||drag.step.request!==message.request||drag.released||typeof message.delta!=='number'||!Number.isSafeInteger(message.delta))return
    updateNumericDrag(drag,{x:drag.step.role==='dy'?0:message.delta,y:drag.step.role==='dy'?message.delta:0})
    if(message.type==='releaseNumericStep')releaseNumericDrag(drag)
    return
  }
  if(message.type==='prepareNumericDrag'){
    const drag=activeDrag
    if(message.generation!==generation||!drag||message.request!==drag.request||drag.runner||(!message.pattern?.dragTarget&&!message.pattern?.polarDragTarget&&!message.pattern?.bezierDragTarget&&!message.pattern?.stationDragTarget&&!message.pattern?.tangentDragTarget&&!message.pattern?.curveSideStepTarget&&!message.pattern?.selective?.motion)||!message.authority)return
    let prepared=message.pattern
    const dragAuthority=message.authority
    const target=prepared.dragTarget
    const motion=prepared.selective?.motion,privateTarget=message.selectiveCartesian
    // The current accepted drawing owns the exact independently resolved
    // packaged WASM bytes. Every numeric gesture uses these for its fresh
    // isolated proof Workers, without an ambient copy or a host retransmit.
    const artifact=drag.artifact
    if(motion?.between){
      const target=message.selectiveBetween&&restoreStationTarget(message.selectiveBetween,message.stationReceipt)
      const evidence=drag.privateResult&&session.selectiveBetweenEvidence(drag.privateResult,drag.selected.path),operand=motion.operands[0]
      if(!target||target.operation!=='between'||!evidence||!drag.stationGesture||target.site!==drag.selected.site||target.site!==motion.site||JSON.stringify(target.outputPath)!==JSON.stringify(drag.selected.path)||
        target.geometry.kind!=='segment'||target.origins.length!==evidence.origins.length||target.origins.some((origin,i)=>!sameReferenceOccurrence(origin,evidence.origins[i]!))||target.mode!==evidence.mode||!Object.is(target.length,evidence.length)||!Object.is(target.original.station,evidence.original.station)||target.from!=='start'||
        !Object.is(target.geometry.start.x,evidence.geometry.start.x)||!Object.is(target.geometry.start.y,evidence.geometry.start.y)||!Object.is(target.geometry.end.x,evidence.geometry.end.x)||!Object.is(target.geometry.end.y,evidence.geometry.end.y)||
        !operand||motion.operands.length!==1||operand.role!==evidence.mode||operand.range.start!==evidence.operand.range.start||operand.range.end!==evidence.operand.range.end||!Object.is(observedMotionNumber(operand.original),evidence.original.station)||
        drag.step&&drag.step.role!=='station'){resetNumericDrag(true,true,'Invalid selective between target');return}
      const traversal=drag.step?undefined:typeScriptStationTraversal(target.geometry,target.from,target.length)
      if(!drag.step&&(!traversal||!drag.stationGesture.admit(traversal,target.original.station,target.mode==='ratio'?target.length:1))){resetNumericDrag(true,true,'Path station traversal unavailable');return}
      drag.station=target;drag.selectiveRoles=[operand.role]
    }else if(motion?.polar){
      const polar=message.selectivePolar&&restoreTargetZeros(message.selectivePolar,message.polarZeros)
      const evidence=drag.privateResult&&session.selectivePolarEvidence(drag.privateResult,drag.selected.path)
      if(!polar||!evidence||!drag.polarOperation||polar.site!==drag.selected.site||polar.site!==motion.site||JSON.stringify(polar.outputPath)!==JSON.stringify(drag.selected.path)||
        !Object.is(polar.original.angle,evidence.original.angle)||!Object.is(polar.original.distance,evidence.original.distance)||!Object.is(polar.from.x,evidence.from.x)||!Object.is(polar.from.y,evidence.from.y)||
        motion.operands.length!==polar.writable.length||motion.operands.some((o,i)=>o.role!==polar.writable[i]||!evidence.operands.some(e=>e.role===o.role&&e.range.start===o.range.start&&e.range.end===o.range.end&&Object.is(e.value,observedMotionNumber(o.original))))||
        drag.step&&(motion.operands.length!==1||motion.operands[0]!.role!==drag.step.role)){resetNumericDrag(true,true,'Invalid selective polar target');return}
      drag.polar=polar;drag.selectiveRoles=motion.operands.map(o=>o.role)
    }else if(motion){
      if(motion.between||motion.operands.some(o=>o.role==='angle'||o.role==='distance'||o.role==='ratio')||!drag.privateResult||drag.step&&(motion.operands.length!==1||cartesianRole(motion.operands[0]!.role)!==drag.step.role)||!privateTarget||privateTarget.site!==drag.selected.site||privateTarget.site!==motion.site||privateTarget.writable.length!==motion.operands.length||JSON.stringify(privateTarget.outputPath)!==JSON.stringify(drag.selected.path)){resetNumericDrag(true,true,'Invalid selective Cartesian target');return}
      const roles=motion.operands.map(o=>o.role)
      if(roles.some((role,i)=>privateTarget.writable[i]!==cartesianRole(role))){resetNumericDrag(true,true,'Invalid selective Cartesian roles');return}
      drag.selectiveRoles=roles
      drag.original={...privateTarget.original,...Object.fromEntries(motion.operands.map(o=>[cartesianRole(o.role),observedMotionNumber(o.original)]))}
      drag.writable=privateTarget.writable
    }
    const expression=prepared.tangentDragTarget?.stepProof?.expressionStep??prepared.bezierDragTarget?.stepProof?.expressionStep??target?.expressionStep??prepared.polarDragTarget?.stepProof?.expressionStep??prepared.stationDragTarget?.stepProof?.expressionStep
    if(expression){
      const literal=expression.literal
      if(drag.step?.role!==literal.role){resetNumericDrag(true,true,'Invalid expression Step');return}
      drag.expressionStep=true
    }
    if(target){drag.original=target.original;drag.writable=target.writable}
    if(prepared.polarDragTarget){
      const polar=restoreTargetZeros(prepared.polarDragTarget,message.polarZeros)
      if(!polar){resetNumericDrag(true,true,'Polar construction values unavailable');return}
      prepared={...prepared,polarDragTarget:polar}
      drag.polar=polar
    }
    if(prepared.bezierDragTarget){
      const bezier=restoreBezierTargetZeros(prepared.bezierDragTarget,message.bezierZeros)
      if(!bezier||bezier.handle!==drag.handle){resetNumericDrag(true,true,'Bezier construction values unavailable');return}
      prepared={...prepared,bezierDragTarget:bezier};drag.bezier=bezier
    }
    if(prepared.curveSideStepTarget){
      const target=restoreCurveSideStepTarget(prepared.curveSideStepTarget,message.curveSideReceipt)
      if(!target||!drag.tangentOperation||drag.step?.role!==target.writable[0]){resetNumericDrag(true,true,'Curve-side Step values unavailable');return}
      prepared={...prepared,curveSideStepTarget:target};drag.curveSide=target
    }
    if(prepared.tangentDragTarget){
      const tangent=restoreTangentTarget(prepared.tangentDragTarget,message.tangentReceipt)
      if(!tangent||!drag.tangentOperation){resetNumericDrag(true,true,'Tangent construction values unavailable');return}
      prepared={...prepared,tangentDragTarget:tangent};drag.tangent=tangent
    }
    if(prepared.stationDragTarget){
      const target=restoreStationTarget(prepared.stationDragTarget,message.stationReceipt)
      if(!target){resetNumericDrag(true,true,'Path station values unavailable');return}
      prepared={...prepared,stationDragTarget:target};drag.station=target
      const traversal=drag.step?undefined:typeScriptStationTraversal(target.geometry,target.from,target.length)
      if(!drag.stationGesture||!drag.step&&(!traversal||!drag.stationGesture.admit(traversal,target.original.station,target.mode==='ratio'?target.length:1))){
        resetNumericDrag(true,true,'Path station traversal unavailable');return
      }
    }
    const pairedDragTransports:BrowserWorkerTransport[]|undefined=pairedDragObserver?[]:undefined
    const retained=new PatternSession(()=>dragAuthority,()=>{const transport=new BrowserWorkerTransport(document,nonce);pairedDragTransports?.push(transport);return transport},5000)
    const observePairedDragWorker=(phase:'motion-frame'|'release',trace:readonly PartTrace[])=>{
      if(!pairedDragObserver||!pairedDragTransports||drag.step||drag.selectiveRoles)return
      pairedDragObserver.worker({producer:String(drag.request),phase,partEvaluations:trace.filter(p=>p.status==='evaluated').length,partReuses:trace.filter(p=>p.status==='reused').length,workerStarts:pairedDragTransports.length,workerRequests:pairedDragTransports.reduce((n,t)=>n+t.traffic.requests,0),workerResponses:pairedDragTransports.reduce((n,t)=>n+t.traffic.responses,0)})
    }
    if(motion)pairedDragObserver?.refuseOrdinary(String(drag.request))
    const callbacks={
      frame:(frame:{values:DragMotionValues;geometry:readonly CanvasGeometry[];trace:readonly PartTrace[]})=>{if(activeDrag!==drag)return;observePairedDragWorker('motion-frame',frame.trace);geometry=frame.geometry;status.textContent='Dragging…';const paintPhases=paint();
        if(pairedDragObserver&&!drag.selectiveRoles&&!drag.step&&'dx' in frame.values&&'dy' in frame.values){const capturedGeometry=geometry,capturedViewport=viewport,capturedSurface=pairedDragSurface(),normalized=typescriptPairedDragPaintGeometry(visibleGeometry());if(normalized)pairedDragObserver.motionPaint({producer:String(drag.request),key:pairedDragKey(frame.values),kind:'preview',geometry:normalized,surface:capturedSurface,stillCurrent:()=>activeDrag===drag&&geometry===capturedGeometry&&viewport===capturedViewport&&JSON.stringify(pairedDragSurface())===JSON.stringify(capturedSurface)&&document.visibilityState==='visible'})}
        if(!pairedDragLean)send({type:'numericDragFrame',generation,request:drag.request,...frame,...(observe&&drag.selectiveRoles?{canvasPaintedAt:Date.now(),paintPhases,visibility:document.visibilityState,focused:document.hasFocus()}:{})})},
      complete:(frame:{consumed?:number;stepOperands?:readonly number[];values:DragMotionValues;geometry:readonly CanvasGeometry[];trace:readonly PartTrace[]})=>{if(activeDrag!==drag)return;observePairedDragWorker('release',frame.trace);drag.final={values:frame.values,geometry:frame.geometry};status.textContent='Verifying drag…';paint();if(!drag.step&&!drag.selectiveRoles)pairedDragObserver?.release(String(drag.request),drag.request);send({type:'numericDragCommit',generation,epoch:drag.epoch,request:drag.request,...drag.final,...(drag.selectiveRoles&&'dx' in frame.values?{selectiveValues:drag.selectiveRoles.map(role=>motionNumber((frame.values as NumericDragValues)[cartesianRole(role)]))}:drag.selectiveRoles&&drag.polar&&'angle' in frame.values&&'distance' in frame.values?{selectiveValues:drag.selectiveRoles.map(role=>motionNumber((frame.values as import('@nuinuicad/sdk/development').PolarDragValues)[role as 'angle'|'distance']))}:{}),...(frame.consumed===undefined?{}:{consumed:Object.is(frame.consumed,-0)?'-0' as const:frame.consumed,stepOperands:frame.stepOperands?.map(n=>Object.is(n,-0)?'-0' as const:n)}),...('length' in frame.values?{bezierZeros:bezierMotionZeros(frame.values)}:'angle' in frame.values?{polarZeros:motionZeros(frame.values)}:'station' in frame.values?{stationNegativeZero:Object.is(frame.values.station,-0)}:'distance' in frame.values?{curveSideNegativeZero:Object.is(frame.values.distance,-0)}:{})})},
      failed:(reason:string)=>{if(activeDrag===drag)resetNumericDrag(true,true,reason)}
    }
    const motionPresentation=presentation,motionLayer=layerFrame
    const visibleMotionTarget=(items:readonly CanvasGeometry[])=>styleVisibleGeometry(items,motionPresentation,motionLayer?.presentation)
      .some(item=>item.kind==='point'&&JSON.stringify(item.path)===JSON.stringify(drag.selected.path))
    const motionViewCurrent=()=>activeDrag===drag&&presentation===motionPresentation&&layerFrame===motionLayer
    const motionRunner=motion?.presentation||motion?.polar||motion?.between||motion?.wrapped?{run:async(pattern:PreparedPattern,wasm:Uint8Array,input:unknown):Promise<ExecutionResult>=>{
      if(!motionViewCurrent()||!visibleMotionTarget(geometry))return {status:'error',diagnostic:'Selective motion target is not current and visible'}
      const result=await retained.run(pattern,wasm,input,{motionPredecessor:{session,result:drag.privateResult!}})
      if(!motionViewCurrent())return {status:'cancelled'}
      if(result.status==='success'&&(!result.canvasGeometry||!visibleMotionTarget(result.canvasGeometry)))return {status:'error',diagnostic:'Selective motion target is not current and visible'}
      return result
    },stop:()=>retained.stop()}:retained
    if(motion?.polar||motion?.between||motion?.wrapped)drag.directMotionSession=retained
    drag.runner=motion?.between&&drag.station?new TypeScriptSelectiveBetweenDrag(motionRunner,prepared,artifact,drag.originalGeometry,drag.station.original,callbacks):motion?.polar&&drag.polar?new TypeScriptSelectivePolarDrag(motionRunner,prepared,artifact,drag.originalGeometry,drag.polar.original,callbacks):motion&&drag.original?new TypeScriptSelectiveCartesianDrag(motionRunner,prepared,artifact,drag.originalGeometry,drag.original,callbacks):drag.curveSide?new TypeScriptCurveSideStep(retained,prepared,artifact,drag.originalGeometry,callbacks):drag.tangent?new TypeScriptTangentDrag(retained,prepared,artifact,drag.originalGeometry,callbacks):prepared.stationDragTarget?new TypeScriptStationDrag(retained,prepared,artifact,drag.originalGeometry,callbacks):drag.bezier?new TypeScriptBezierDrag(retained,prepared,artifact,drag.originalGeometry,callbacks):drag.polar?new TypeScriptPolarDrag(retained,prepared,artifact,drag.originalGeometry,callbacks)
      :new TypeScriptNumericDrag(retained,prepared,artifact,drag.originalGeometry,callbacks)
    drag.runner.start();updateNumericDrag(drag,drag.delta,drag.rawDelta)
    if(drag.released)drag.runner.release()
    else if(drag.step===undefined)renderPointDragFeedback(drag)
    return
  }
  if(message.type==='verifyNumericDrag'){
    const drag=activeDrag
    if(message.generation!==generation||!drag||message.request!==drag.request||drag.proof||!drag.final||(!message.pattern?.sourceSites&&!message.pattern?.selective?.sourceObservationSites)||!message.authority)return
    const artifact=drag.artifact
    const proposalAuthority=message.authority,proof=new PatternSession(()=>proposalAuthority,()=>new BrowserWorkerTransport(document,nonce),5000),currentGeneration=generation
    drag.proof=proof
    const result=await proof.run(message.pattern,artifact,{})
    if(activeDrag!==drag||generation!==currentGeneration){proof.stop();return}
    const edit=message.selectiveEdit
    const directSession=drag.directMotionSession,directFrame=directSession?.result
    const privatePolarVerified=!!(edit&&directSession&&directFrame&&drag.privateResult&&drag.polar&&drag.selectiveRoles&&'angle' in drag.final.values&&'distance' in drag.final.values&&
      edit.operands.length===drag.selectiveRoles.length&&edit.operands.every((o,i)=>o.role===drag.selectiveRoles![i]&&(o.role==='angle'||o.role==='distance')&&Object.is(drag.polar!.original[o.role],observedMotionNumber(o.original))&&Object.is((drag.final!.values as import('@nuinuicad/sdk/development').PolarDragValues)[o.role],observedMotionNumber(o.value)))&&
      session.verifySelectivePolarEdit(drag.privateResult,directSession,directFrame,proof,result,edit.edits))
    const privateBetweenVerified=!!(edit&&directSession&&directFrame&&drag.privateResult&&drag.station&&drag.selectiveRoles&&'station' in drag.final.values&&edit.operands.length===1&&edit.operands[0]!.role===drag.selectiveRoles[0]&&
      Object.is(drag.station.original.station,observedMotionNumber(edit.operands[0]!.original))&&Object.is(drag.final.values.station,observedMotionNumber(edit.operands[0]!.value))&&
      session.verifySelectiveBetweenEdit(drag.privateResult,directSession,directFrame,proof,result,edit.edits))
    const privateWrappedVerified=!!(edit&&directSession&&directFrame&&drag.privateResult&&drag.original&&drag.selectiveRoles&&'dx' in drag.final.values&&edit.operands.length===drag.selectiveRoles.length&&
      edit.operands.every((o,i)=>o.role===drag.selectiveRoles![i]&&Object.is(drag.original![cartesianRole(o.role)],observedMotionNumber(o.original))&&Object.is((drag.final!.values as NumericDragValues)[cartesianRole(o.role)],observedMotionNumber(o.value)))&&
      session.verifySelectiveWrappedEdit(drag.privateResult,directSession,directFrame,proof,result,edit.edits,drag.selected,edit.operands.map(o=>({role:o.role,original:observedMotionNumber(o.original),value:observedMotionNumber(o.value)}))))
    const privateVerified=privatePolarVerified||privateBetweenVerified||privateWrappedVerified||!!(!directSession&&edit&&drag.selectiveRoles&&drag.privateResult&&drag.original&&'dx' in drag.final.values&&
      edit.operands.length===drag.selectiveRoles.length&&edit.operands.every((o,i)=>o.role===drag.selectiveRoles![i]&&
      Object.is(drag.original![cartesianRole(o.role)],observedMotionNumber(o.original))&&
      Object.is((drag.final!.values as NumericDragValues)[cartesianRole(o.role)],observedMotionNumber(o.value)))&&
      session.verifySelectiveCartesianEdit(drag.privateResult,proof,result,edit.edits,drag.selected,edit.operands.map(o=>({role:o.role,original:observedMotionNumber(o.original),value:observedMotionNumber(o.value)}))))
    const privateData=privateVerified?proof.selectiveReadContext(result):undefined
    if(directSession){directSession.stop();delete drag.directMotionSession}
    if(privateData&&result.status==='success'&&result.canvasGeometry&&sameCanvasGeometry(result.canvasGeometry,drag.final.geometry)){
      drag.verifiedPrivate={authority:proposalAuthority,display:displayCandidate(proof,result,message.pattern,artifact),owner:proof}
    }else{proof.stop();delete drag.proof}
    const matching=result.status==='success'&&(drag.expressionStep||drag.polar||drag.bezier||drag.stationGesture||drag.tangent||drag.curveSide)?result.sourceOutputs?.find(output=>JSON.stringify(output.path)===JSON.stringify(drag.selected.path)):undefined
    const uses=result.status==='success'&&matching&&drag.expressionStep?result.sourceUses?.filter(u=>u.target.site===matching.site):undefined
    const inspections=result.status==='success'&&matching?dragInspectionRows(result.sourceInspections,new Set([matching.site,...(uses?.flatMap(u=>u.input?[u.input.site]:[])??[])])):undefined
    send({type:'numericDragVerified',...(uses?{uses}:{}),generation,epoch:drag.epoch,request:drag.request,sourceFingerprint:message.pattern.sourceFingerprint,
      ...(result.status==='success'&&result.canvasGeometry&&sameCanvasGeometry(result.canvasGeometry,drag.final.geometry)?privateData?{selectiveVerified:true as const,outputs:privateData.outputs,geometry:result.canvasGeometry,...(privatePolarVerified||privateBetweenVerified?{polarInspections:encodePolarInspections(dragInspectionRows(privateData.inspections,new Set(privateData.outputs.filter(o=>JSON.stringify(o.path)===JSON.stringify(drag.selected.path)).map(o=>o.site)))??[])}:{})}:result.sourceOutputs?{outputs:result.sourceOutputs,geometry:result.canvasGeometry,...(inspections?{polarInspections:encodePolarInspections(inspections)}:{})}:{}:{})})
    return
  }
  if(message.type==='finishNumericDrag'){
    if(message.generation!==generation||!activeDrag||activeDrag.epoch!==message.epoch||activeDrag.request!==message.request)return
    if(message.committed){status.textContent='Applying drag…';return}
    resetNumericDrag(true);if(message.diagnostic)status.textContent=message.diagnostic;return
  }
  if(message.type==='requestReferenceCopy'){
    if(pointCreation)return
    if(message.generation!==generation||!Number.isSafeInteger(message.request)||activePick||activeDrag)return
    if(overlap.preview){
      overlap.cancel()
      send({type:'referenceCopyChoice',generation,request:message.request!,uses:[]})
      return
    }
    hover.clear();clearPendingPointer();resetCopy(true)
    const data=navigationData,accepted=lastDisplay?.generation===generation&&lastDisplay.data===data?lastDisplay:undefined
    const privateResult=accepted?.privateResult
    // A private Copy may only refer to the current real admitted display,
    // never a provisional/draft or a detached generic source table.
    const privateData=data?.admittedKind!==undefined
    if(privateData&&(!privateResult||!data||!session.selectiveReadContext(privateResult)||provisionalDisplay||commitDisplay)){
      send({type:'referenceCopyChoice',generation,request:message.request!,uses:[]});return
    }
    const selectedOutput=selection.single&&data?.outputs.find(o=>JSON.stringify(o.path)===selection.single)
    if(selectedOutput&&selection.single){
      retireTemporaryReveal()
      activeCopy={request:message.request!,selection:selection.single,claimed:false,
        ...(privateResult&&accepted&&data?{privateRead:{result:privateResult,artifact:accepted.artifact,data,selected:selectedOutput}}:{})}
    }
    publishCurrentContext()
    send({type:'referenceCopyChoice',generation,request:message.request!,selected:selectedOutput||undefined,uses:data?.uses??[],...(privateData&&data?.centerPaths?.length?{centerPaths:data.centerPaths}:{})})
    return
  }
  if(message.type==='startReferencePick'){
    if(pointCreation)return
    if(sourcePendingVisual){
      if(message.generation===generation&&Number.isSafeInteger(message.request))send({type:'referencePickCancelled',generation,request:message.request!})
      return
    }
    if(message.generation!==generation||!Number.isSafeInteger(message.request)
      ||(message.kind!=='point'&&message.kind!=='path')||typeof message.site!=='string'||typeof message.role!=='string')return
    if(activeDrag)return
    clearPendingPointer();resetCopy(true);resetPick()
    const provisional=message.provisionalGeneration!==undefined
    const retained=provisional&&lastDisplay?.generation===message.provisionalGeneration?lastDisplay:undefined
    const data=provisional?retained?.data:navigationData
    const accepted=provisional?retained:lastDisplay?.generation===generation&&lastDisplay.data===data?lastDisplay:undefined
    const privateDraft=retained?.privateResult?retainedPrivateDraft:undefined
    if(!data||accepted?.data!==data||retained?.privateResult&&(!privateDraft||privateDraft.display!==retained||
      privateDraft.scope.generation!==generation||privateDraft.scope.site!==message.site||privateDraft.scope.role!==message.role)){
      if(retained?.privateResult)retirePrivateDraft()
      send({type:'referencePickCancelled',generation,request:message.request!});return
    }
    if(retained){geometry=retained.geometry;presentation=retained.presentation;layerFrame=retained.layer;if(!provisionalDisplay)viewport=retained.viewport;provisionalDisplay=true;selection=canvasSelection()}
    retireRange()
    retireTemporaryReveal();activePick={request:message.request!,kind:message.kind,site:message.site,role:message.role,operation:message.operation,claimed:false,provisional,data,artifact:accepted.artifact,
      ...(privateDraft?{privateDraft}:{privateResult:accepted.privateResult}),priorSelection:selection}
    openReferencePick(activePick);return
  }
  if(message.type==='verifyReferencePick'||message.type==='verifyReferenceCopy'){
    const pick=activePick,copy=activeCopy,isCopy=message.type==='verifyReferenceCopy'
    if(message.generation!==generation||proofSession||!message.pattern||!message.authority)return
    if(isCopy){
      if(!copy||copy.claimed||copy.request!==message.request||copy.selection!==selection.single||pick)return
      if(!!copy.privateRead!==!!message.selective||copy.privateRead&&(copy.privateRead.data!==navigationData||
        lastDisplay?.generation!==generation||lastDisplay.privateResult!==copy.privateRead.result||!session.selectiveReadContext(copy.privateRead.result)))return
      copy.claimed=true
    }else if(!pick?.claimed||pick.request!==message.request)return
    // Provisional Pick has independent custody of the previous accepted
    // frame's exact artifact. An ordinary diagnostic retires preview
    // transfer bytes, not that independently certified predecessor.
    const artifact=message.type==='verifyReferencePick'?pick?.artifact:'selective' in message&&message.selective?copy?.privateRead?.artifact:
      'wasm' in message&&Array.isArray(message.wasm)?Uint8Array.from(message.wasm):undefined
    if(!artifact){
      send({type:isCopy?'referenceCopyVerified':'referencePickVerified',generation,request:message.request,sourceFingerprint:message.pattern.sourceFingerprint})
      return
    }
    const draftProof=message.type==='verifyReferencePick'?message.selectiveDraft:undefined
    if(pick?.privateDraft&&(!draftProof||retainedPrivateDraft!==pick.privateDraft||
      !claimSelectiveDraftPredecessor(pick.privateDraft.token,draftProof.scope,pick.request,message.authority))){
      send({type:'referencePickVerified',generation,request:message.request,sourceFingerprint:message.pattern.sourceFingerprint});return
    }
    const proofAuthority=message.authority,currentGeneration=generation
    const proof=new PatternSession(()=>proofAuthority,()=>new BrowserWorkerTransport(document,nonce),5000)
    proofSession=proof;status.textContent='Verifying reference…'
    const result=await proof.run(message.pattern,artifact,{})
    if(proofSession!==proof||currentGeneration!==generation||(isCopy?activeCopy!==copy||copy?.selection!==selection.single:activePick!==pick)){proof.stop();return}
    if(!isCopy&&pick&&!pick.provisional&&result.status==='success'&&message.pattern.sourceSites){
      pick.verified={authority:proofAuthority,display:displayCandidate(proof,result,message.pattern,artifact)}
    }
    const selectiveEdit=message.type==='verifyReferencePick'?message.selectiveEdit:undefined
    const target=pick?.data.sites.calls.find(call=>call.id===pick.site)
    const selectiveCopy=message.type==='verifyReferenceCopy'?message.selective:undefined
    const copyTarget=selectiveCopy&&copy?.privateRead?.data.sites.calls.find(call=>call.id===selectiveCopy.site)
    const selectiveVerified=!!(isCopy
      ?copy?.privateRead&&selectiveCopy&&copyTarget&&session.verifySelectivePick(copy.privateRead.result,proof,result,selectiveCopy.edit,copyTarget,selectiveCopy.role,copy.privateRead.selected)
      :pick?.privateDraft
        ?pick.chosen&&selectiveEdit&&draftProof&&pick.provisional&&retainedPrivateDraft===pick.privateDraft&&
          proof.verifySelectiveDraftPick(pick.privateDraft.token,draftProof.scope,pick.request,result,selectiveEdit,draftProof.write,pick.chosen)
        :!draftProof&&pick?.privateResult&&pick.chosen&&target&&selectiveEdit&&!pick.provisional&&session.verifySelectivePick(pick.privateResult,proof,result,selectiveEdit,target,pick.role,pick.chosen))
    const selectiveData=selectiveVerified?proof.selectiveReadContext(result):undefined
    proofSession=undefined;proof.stop()
    send({type:isCopy?'referenceCopyVerified':'referencePickVerified',generation,request:message.request!,sourceFingerprint:message.pattern.sourceFingerprint,
      ...(selectiveData?{selectiveVerified:true as const,outputs:selectiveData.outputs,uses:selectiveData.uses,centerPaths:selectiveData.centerPaths,
        ...(observe&&(isCopy||pick?.privateDraft)&&result.status==='success'&&result.demand?{selectiveNativeCalls:result.demand.counts.constructions}:{})}:result.status==='success'&&result.sourceOutputs&&result.sourceUses?{outputs:result.sourceOutputs,uses:result.sourceUses}:{}),
      ...(observe&&result.status==='error'?{diagnostic:result.diagnostic}:{})})
    return
  }
  if(message.type==='finishReferenceCopy'){
    if(message.generation!==generation||activeCopy?.request!==message.request)return
    resetCopy();status.textContent=selection.single?geometry.find(item=>JSON.stringify(item.path)===selection.single)?.path.join('.')??'':initialEntry?.split(':').at(-1)??'';paint();return
  }
  if(message.type==='finishReferencePick'){
    if(message.generation!==generation||activePick?.request!==message.request)return
    resetPick();status.textContent=initialEntry?.split(':').at(-1)??'';paint();return
  }
  if(message.type==='revealSource'||message.type==='definitionSource'){
    if(message.generation!==generation||!Number.isSafeInteger(message.request)||activePick||activeDrag)return
    if(overlap.preview){send({type:'navigation',generation,request:message.request!});return}
    hover.clear();clearPendingPointer();resetCopy(true);retireColdReveal();pendingReveal=undefined
    const index=currentNavigation()
    const prior=selection.navigation??(selection.single?index?.fromCanvas(selection.paths[0]!):undefined)
    const value=message.type==='revealSource'&&typeof message.file==='string'&&Number.isSafeInteger(message.offset)
      ?index?.fromSource(message.file,message.offset!,prior,Number.isSafeInteger(message.selectionStart)&&Number.isSafeInteger(message.selectionEnd)?{start:message.selectionStart!,end:message.selectionEnd!}:undefined):message.type==='definitionSource'?prior:undefined
    const computed=message.type==='revealSource'&&!value&&index&&navigationData&&!commitDisplay&&!provisionalDisplay
      &&typeof message.file==='string'&&Number.isSafeInteger(message.offset)
      ?computedRevealAt(navigationData.sites,computedReveals,message.file,message.offset!):undefined
    if(message.type==='revealSource'){
      const hadTemporary=!!temporaryReveal;temporaryReveal=undefined
      if(hadTemporary)paint()
      if(value)pendingReveal={request:message.request!,selection:value}
      else if(computed)pendingReveal={request:message.request!,computed}
      else if(observe&&index&&navigationData&&lastDisplay?.generation===generation&&lastDisplay.privateResult&&!commitDisplay&&!provisionalDisplay&&
        typeof message.file==='string'&&Number.isSafeInteger(message.offset)&&authority?.trusted){
        const intent=session.issueColdComputedProbe(lastDisplay.privateResult,message.file,message.offset!)
        if(intent){
          coldReveal={generation,request:message.request!,intent,display:lastDisplay,phase:'preparing'}
          send({type:'coldProbeRequest',generation,request:message.request!,intent,sourceFingerprint:authority.sourceFingerprint});return
        }
        selection=canvasSelection();status.textContent=initialEntry?.split(':').at(-1)??'';paint()
      }
      else {selection=canvasSelection();status.textContent=initialEntry?.split(':').at(-1)??'';paint()}
    }
    send({type:'navigation',generation,request:message.request!,target:value?.target??(computed?{kind:'call',site:computed.site}:undefined)})
    return
  }
  if(message.type==='coldProbePrepared'||message.type==='coldProbeGrant'||message.type==='cancelColdProbe'){
    const current=coldReveal
    if(!current||message.generation!==generation||message.request!==current.request||JSON.stringify(message.intent)!==JSON.stringify(current.intent))return
    if(message.type==='cancelColdProbe'){
      retireColdReveal(false);pendingReveal=undefined;temporaryReveal=undefined;status.textContent=selection.single?selection.paths[0]!.join('.'):initialEntry?.split(':').at(-1)??'';paint()
      if(message.failed)send({type:'navigation',generation,request:current.request})
      return
    }
    if(lastDisplay!==current.display||!current.display.privateResult||!authority?.trusted||commitDisplay||provisionalDisplay||activePick||activeDrag){retireColdReveal();return}
    if(message.type==='coldProbePrepared'){
      if(!message.prepared||current.phase!=='preparing')return
      current.phase='running'
      const result=await session.runColdComputedProbe(current.display.privateResult,message.prepared,current.display.artifact,current.intent.file,current.intent.offset)
      if(coldReveal!==current||lastDisplay!==current.display||generation!==current.generation)return
      current.computed=result?.computed;current.phase='verified'
      send({type:'coldProbeResult',generation,request:current.request,intent:current.intent,...(result?{reply:result.reply}:{})});return
    }
    if(message.type!=='coldProbeGrant'||current.phase!=='verified')return
    if(!current.computed||JSON.stringify(current.computed)!==JSON.stringify(message.computed)||!session.coldComputedProbe(current.display.privateResult)){retireColdReveal();return}
    current.phase='granted';pendingReveal={request:current.request,computed:current.computed}
    send({type:'navigation',generation,request:current.request,target:{kind:'call',site:current.computed.site}});return
  }
  if(message.type==='applyReveal'){
    if(message.generation!==generation||!pendingReveal||pendingReveal.request!==message.request)return
    clearPendingPointer()
    const request=pendingReveal;pendingReveal=undefined
    if('computed' in request){
      const computed=request.computed
      temporaryReveal=typeScriptRevealShape({...computed.geometry,path:[computed.name]})
      status.textContent=computed.name
      const bounds=drawingBounds([computed.geometry],{showPoints:true})
      const fitted=bounds&&fitCanvasViewportToBounds({bounds,size:size(),currentZoom:viewport.zoom,maxZoom:MAX_CANVAS_ZOOM})
      if(fitted)viewport=fitted
      paint()
      send({type:'revealApplied',generation,request:message.request!,paths:[],computedName:computed.name,selectedPaths:selection.paths})
      return
    }
    const selectedNavigation=request.selection
    const targetIds=new Set(selectedNavigation.paths.map(path=>JSON.stringify(path)))
    const normalIds=new Set(visibleGeometry().filter(item=>item.kind!=='point'||display.showCanvasPoints).map(item=>JSON.stringify(item.path)))
    const hidden=geometry.filter(item=>targetIds.has(JSON.stringify(item.path))&&!normalIds.has(JSON.stringify(item.path)))
    const visiblePaths=selectedNavigation.paths.filter(path=>normalIds.has(JSON.stringify(path)))
    temporaryReveal=hidden.length?{kind:'cohort',shapes:hidden.map(typeScriptRevealShape)}:undefined
    // Entire hidden roster: immutable overlay only. No ordinary selection,
    // no source write, no visibility toggle and no new hit-test region.
    if(visiblePaths.length)selection=canvasSelection({...selectedNavigation,paths:visiblePaths})
    status.textContent=selectedNavigation.paths.length===1?selectedNavigation.paths[0]!.join('.'):selectedNavigation.paths.length+' selected'
    const bounds=drawingBounds(geometry,{showPoints:true,ids:targetIds})
    const fitted=bounds&&fitCanvasViewportToBounds({bounds,size:size(),currentZoom:viewport.zoom,maxZoom:MAX_CANVAS_ZOOM})
    if(fitted)viewport=fitted
    paint()
    send({type:'revealApplied',generation,request:message.request!,paths:selectedNavigation.paths,...(hidden.length?{temporaryPaths:hidden.map(item=>item.path),selectedPaths:selection.paths}:{})})
    return
  }
  if(message.type==='invalidate'){
    if(pendingPaintLayer&&(!message.paintRefresh||message.generation!==pendingPaintLayer.sourceGeneration+1||message.diagnostic||message.retireArtifact))retirePaintLayer()
    // Retain only one exact existing-reference deletion explicitly proved
    // by the Host before invalidation. Detach its current admitted receipt
    // before the normal session is stopped; never keep a Worker alive.
    retirePrivateDraft()
    let nextDraft:RetainedPrivateDraft|undefined
    const scope=message.retainPrivateDraft,display=lastDisplay
    if(scope&&!message.diagnostic&&!message.retireArtifact&&scope.generation===message.generation&&scope.predecessor===generation&&
      display?.privateResult&&display.generation===generation&&navigationData===display.data){
      const token=session.retainSelectiveDraftPredecessor(display.privateResult,scope)
      if(token)nextDraft={scope,token,display}
    }
    if(lastDisplay?.privateResult&&!nextDraft)lastDisplay=undefined
    if(message.retireArtifact){
      previewArtifacts.retire();previewWasm=undefined;lastDisplay=undefined
    }else{
      previewArtifacts.invalidate()
      // Source/compiler failures do not change the confirmed runtime bytes.
      // A failed frame supplies no ordinary execution or navigation authority.
      if(message.diagnostic)previewWasm=undefined
    }
    stopConversionProof()
    const reuse=message.retainPick
    const verified=reuse&&message.generation===generation+1&&activePick?.claimed&&activePick.request===reuse.request
      ?activePick.verified:undefined
    const request=message.retainNumericDrag
    const privateReuse=message.reuseSelectiveDrag
    const privateVerified=privateReuse&&message.generation===generation+1&&activeDrag?.request===privateReuse.request&&
      activeDrag.verifiedPrivate?.display.readOnly?.sites.identity.revision===String(message.generation)&&
      activeDrag.verifiedPrivate.display.readOnly.sites.identity.sourceFingerprint===privateReuse.sourceFingerprint?activeDrag.verifiedPrivate:undefined
    // clear() retires the old generation and any other unclaimed proof.
    // Detach only the precisely named private final candidate, then consume it
    // once into the new session if its real authority still matches.
    if(privateVerified&&activeDrag?.proof===privateVerified.owner)delete activeDrag.proof
    const keepCreation=pointCreation&&message.retainPointCreation===pointCreation.run
    const creation=message.reusePointCreation
    const creationVerified=keepCreation&&creation&&creation.run===pointCreation?.run&&message.generation===generation+1
      &&pointCreation.verified?.request===creation.request?pointCreation.verified:undefined
    const creationOwner=creationVerified?.owner
    if(pointCreation){
      if(creationOwner&&pointCreation.proof===creationOwner)delete pointCreation.proof
      else if(pointCreation.proof){pointCreation.proof.stop();delete pointCreation.proof}
      delete pointCreation.verified;delete pointCreation.privateFrame
    }
    const held=drag?.paintMotion
    const keepPaintMotion=!!held&&message.paintRefresh===true&&message.paintMotion===held.id&&message.generation===generation+1&&held.requested&&!!drag&&paintMotionCurrent(drag)&&!message.diagnostic&&!message.retireArtifact&&!reuse&&!privateReuse&&!creation&&!keepCreation&&!nextDraft
    if(observe&&held&&drag)send({type:'paintMotionTrace',generation,gesture:held.id,stage:'invalidate:'+keepPaintMotion,capture:canvas.hasPointerCapture(drag.id),focused:document.activeElement===canvas&&document.hasFocus(),scope:paintMotionCurrent(drag)})
    if(keepPaintMotion&&held)held.refreshGeneration=message.generation!
    // Only an explicitly certified native Step or history edit may carry the last
    // accepted *visual* frame across the next generation. A new unrelated
    // invalidation (or any existing drag/Pick/creation lane) retires it.
    const sourceScope=message.retainNativeSource
    let sourceVisual:NativeSourceVisual|undefined
    if(sourceScope&&!message.diagnostic&&!message.retireArtifact&&!message.paintRefresh&&!reuse&&!privateReuse&&!creation&&!keepCreation&&!nextDraft&&request===undefined&&!keepPaintMotion&&
      !activeDrag&&!activePick&&!activeCopy&&!pointCreation&&message.generation===sourceScope.generation&&continuesNativeSourceDisplay(sourceScope,generation,sourcePendingVisual?.scope)){
      if(sourcePendingVisual)sourceVisual={...sourcePendingVisual,scope:sourceScope}
      else if(display?.generation===generation&&display.data===navigationData&&!display.privateResult&&!commitDisplay&&!provisionalDisplay&&
        display.data.sites.identity.sourceFingerprint===sourceScope.sourceFingerprint){
        sourceVisual={scope:sourceScope,geometry:display.geometry,presentation:display.presentation,layer:display.layer}
      }
    }
    sourcePendingVisual=sourceVisual
    if(sourceVisual){presentation=sourceVisual.presentation;layerFrame=sourceVisual.layer}
    const retained=sourceVisual?.geometry??(keepPaintMotion?geometry:request!==undefined?(activeDrag?.request===request?activeDrag.final?.geometry:commitDisplayRequest===request?geometry:undefined):keepCreation?geometry:undefined)
    if(pointCreation&&!keepCreation)endPointCreation()
    const sourceReactionPaint=pairedPaintSequence
    generation=message.generation!;awaitingPaintSource=message.paintRefresh===true;startedGeneration=undefined;clear(sourceVisual?'Updating Canvas…':keepCreation?pointCreationText():retained?'Applying drag…':undefined,retained,request,!message.diagnostic&&!message.retireArtifact&&!reuse&&!privateReuse&&!creation&&!keepCreation&&!retained&&!nextDraft,keepPaintMotion,!!sourceVisual)
    if(observePaired&&message.pairedSourceVersion!==undefined&&pairedPaintSequence>sourceReactionPaint&&document.visibilityState==='visible')
      send({type:'pairedSourceReaction',generation,documentId:previewArtifacts.documentId,sourceVersion:message.pairedSourceVersion})
    retainedPrivateDraft=nextDraft
    if(retained&&message.retainNumericDrag!==undefined)send({type:'numericDragCommitDisplay',generation,request:message.retainNumericDrag,geometry:retained})
    if(message.diagnostic){privateVerified?.owner.stop();creationOwner?.stop();report(message.diagnostic);return}
    if(privateReuse){
      if(privateVerified){
        authority=privateVerified.authority
        if(session.adoptSelectivePreview(privateVerified.owner,privateVerified.display.result)){
          pending=privateVerified.display;startedGeneration=generation
          send({type:'candidate',generation,sourceFingerprint:privateReuse.sourceFingerprint,privateDrag:privateReuse.request})
          return
        }
        privateVerified.owner.stop();authority=undefined
      }
      // No proof custody: cannot publish the transient motion result.
      // The host performs a fresh preview of the current exact source.
      send({type:'candidate',generation,sourceFingerprint:privateReuse.sourceFingerprint})
      return
    }
    if(creation){
      // As for exact Pick transactions, this is only a candidate.
      // The host still requires the native edit result and fresh source proof.
      const sites=creationVerified?.display.sites??creationVerified?.display.readOnly?.sites
      if(creationVerified&&sites&&sites.identity.revision===String(generation)&&sites.identity.sourceFingerprint===creation.sourceFingerprint&&
        (creationOwner?!!creationVerified.display.readOnly&&!creationVerified.display.sites:!!creationVerified.display.sites&&!creationVerified.display.readOnly)){
        authority=creationVerified.authority
        if(!creationOwner||session.adoptSelectivePreview(creationOwner,creationVerified.display.result)){
          pending=creationVerified.display;startedGeneration=generation
          send({type:'candidate',generation,sourceFingerprint:creation.sourceFingerprint,creation:creation.request})
          return
        }
        authority=undefined
      }
      creationOwner?.stop()
      send({type:'candidate',generation,sourceFingerprint:creation.sourceFingerprint})
      return
    }
    if(reuse){
      // No publication here. As with a fresh preview, the host must
      // re-read the live source graph before sending accept.
      const sites=verified?.display.sites
      if(verified&&sites&&sites.identity.revision===String(generation)&&sites.identity.sourceFingerprint===reuse.sourceFingerprint){
        pending=verified.display;startedGeneration=generation;authority=verified.authority
        send({type:'candidate',generation,sourceFingerprint:reuse.sourceFingerprint,pick:reuse.request})
      }else{
        // The staged result was lost (for example on cancellation). A
        // candidate without the matching request forces a normal rebuild.
        send({type:'candidate',generation,sourceFingerprint:reuse.sourceFingerprint})
      }
    }
    return
  }
  if(message.type==='accept'){
    if(message.generation!==generation||!pending)return
    retirePrivateDraft()
    const current=pending;pending=undefined;awaitingPaintSource=false
    const candidateArtifact=stagedPreviewArtifact?.display===current?stagedPreviewArtifact.artifact:undefined
    stagedPreviewArtifact=undefined
    if(current.result.status==='cancelled')return
    if(current.result.status==='error'){report(current.result.diagnostic);return}
    sourcePendingVisual=undefined;commitDisplay=false;commitDisplayRequest=undefined;geometry=current.result.canvasGeometry??[];navigationData=current.sites&&current.result.sourceOutputs?{sites:current.sites,outputs:current.result.sourceOutputs,uses:current.result.sourceUses??[],...(current.result.sourceInspections===undefined?{}:{inspections:current.result.sourceInspections}),...(current.result.bindingInspections===undefined?{}:{bindingInspections:current.result.bindingInspections})}:current.readOnly?{...current.readOnly,admittedKind:privateObservedReferenceKind(current.readOnly.sites,current.readOnly.outputs,current.readOnly.uses,current.readOnly.bindingInspections)}:undefined;fitPending=initialEntry!==current.entry;initialEntry=current.entry
    if(message.restorePaths?.length&&navigationData){
      const paths=new Set(navigationData.outputs.map(o=>JSON.stringify(o.path)))
      if(message.restorePaths.every(path=>paths.has(JSON.stringify(path))))selection=canvasSelection(message.restorePaths)
    }
    if(current.paintOnly)acceptedPaintOnly={generation,fingerprint:current.fingerprint}
    const {tree,sites}=current
    computedReveals=navigationData?current.computed:undefined
    try{presentation=tree?projectTypeScriptPresentation(tree,geometry):(current.readOnly||current.paintOnly)&&current.styleProjection?projectTypeScriptStyleProjection(current.styleProjection,geometry):undefined;fillProjection=undefined;layerFrame=tree?acceptTypeScriptLayerView(lastAcceptedLayerFrame,current.entry,generation,tree,sites):(current.readOnly||current.paintOnly)&&current.layerProjection&&current.layerOwners?acceptTypeScriptLayerProjectionView(lastAcceptedLayerFrame,current.entry,generation,current.layerProjection,current.layerOwners,current.readOnly?.sites,undefined,current.entryFile):undefined;lastAcceptedLayerFrame=layerFrame}
    catch(error){geometry=[];presentation=undefined;fillProjection=undefined;layerFrame=undefined;navigationData=undefined;navigation=undefined;ranges=undefined;paint();report(error instanceof Error?error.message:String(error));return}
    const shown=visibleGeometry()===geometry?undefined:visiblePathKeys()
    if(shown&&selection.paths.some(path=>!shown.has(JSON.stringify(path))))selection=canvasSelection(selection.paths.filter(path=>shown.has(JSON.stringify(path))))
    const membership=tree??current.rangeMembership
    ranges=membership?createCanvasRanges(membership,geometry,site=>(sites??current.readOnly?.sites)?.calls.some(call=>call.id===site&&call.operation==='part')??false,shown):undefined
    const pairedPaintBefore=pairedPaintSequence
    status.textContent=pointCreation?pointCreationText():current.name;diagnostic.textContent=current.result.offsetWarnings?.join('\n')??'';paint()
    const pairedDrawnAt=observePaired?performance.now():undefined
    if(navigationData||current.paintOnly){
      const artifactReceipt=candidateArtifact&&previewArtifacts.accept(candidateArtifact)
      if(candidateArtifact&&!artifactReceipt){
        // An unexpected mutation/loss of the ordinary artifact receipt
        // cannot become a future Pick predecessor, even if the completed
        // Worker result used its own validated snapshot.
        lastDisplay=undefined;previewWasm=undefined;previewArtifacts.retire()
      }else if(navigationData)lastDisplay={generation,...(current.readOnly?{privateResult:current.result}:{}),rangeMembership:current.rangeMembership,artifact:current.artifact,geometry,data:navigationData,viewport,presentation,layer:layerFrame}
      send({type:'acceptedDisplay',generation,sourceFingerprint:current.fingerprint,...(current.paintOnly?{paintOnly:true as const}:{}),...(artifactReceipt?{artifactReceipt}:{})})
      const pointer=drag,gesture=pointer?.paintMotion
      if(pointer&&gesture&&gesture.refreshGeneration===generation){
        if(current.paintOnly||current.fingerprint!==gesture.fingerprint||!current.readOnly||!paintMotionCurrent(pointer)||!sameCanvasGeometry(gesture.geometry,geometry)){clearPendingPointer()}
        else{
          const candidate=numericDragCandidate(gesture.hit)
          if(candidate&&JSON.stringify(candidate.output.path)===JSON.stringify(gesture.path)){
            gesture.candidate=candidate
            send({type:'paintMotionCandidate',generation,gesture:gesture.id,selected:candidate.output})
          }else clearPendingPointer()
        }
      }

      if(navigationData){bezierAcceptedGeneration=generation;refreshBezierRoster()
        if(showDraggableTargets)requestDraggableRoster()}
    }
    send({type:'rendered',generation,...(current.paintOnly?{paintOnly:true as const}:{}),...(observe&&current.result.demand?{selectiveNativeCalls:current.result.demand.counts.constructions,selectiveNativeDispatches:current.result.demand.counts.dispatches,selectiveParts:current.result.demand.counts.parts}:observe&&current.paintOnly?{selectiveNativeCalls:0,selectiveNativeDispatches:0,selectiveParts:0}:{}),selectedPaths:selection.paths,grid,viewName:current.name,paths:geometry.map(item=>[...item.path]),geometry,viewport,size:size(),...(current.result.offsetWarnings?{warnings:current.result.offsetWarnings}:{})})
    if(pairedDragObserver&&lastDisplay?.generation===generation&&navigationData&&current.sites&&!current.readOnly&&!current.paintOnly&&message.pairedDragSourceVersion!==undefined){pairedDragAcceptedVersion={generation,version:message.pairedDragSourceVersion};observePairedOrdinaryFormalPaint()}
    if(pairedDrawnAt!==undefined&&pairedPaintSequence>pairedPaintBefore&&lastDisplay?.generation===generation&&navigationData&&current.sites&&!current.readOnly){
      const displayed=lastDisplay,drawnAt=pairedDrawnAt,capturedGeneration=generation,capturedGeometry=geometry;
      const capturedSize=size(),capturedViewport=viewport,sourceFingerprint=navigationData.sites.identity.sourceFingerprint;
      requestAnimationFrame(()=>{
        // Test/capture witness only; never admits or publishes geometry.
        // A stale/provisional/hidden/replaced view cannot acknowledge a frame.
        if(lastDisplay!==displayed||generation!==capturedGeneration||geometry!==capturedGeometry||viewport!==capturedViewport||
          size().width!==capturedSize.width||size().height!==capturedSize.height||provisionalDisplay||commitDisplay||activePick||activeDrag||
          document.visibilityState!=='visible'||visibleGeometry().length!==capturedGeometry.length)return;
        const at=performance.now(),normalized=typescriptPairedCanvasGeometry(capturedGeometry);
        if(!normalized||capturedSize.width<=0||capturedSize.height<=0||at<drawnAt)return;
        const trace=current.result.status==='success'?current.result.trace:undefined,demand=current.result.status==='success'?current.result.demand:undefined;
        send({type:'pairedCurrentFrame',generation:capturedGeneration,documentId:previewArtifacts.documentId,sourceFingerprint,geometry:normalized,
          surface:{cssWidthPx:capturedSize.width,cssHeightPx:capturedSize.height,backingWidthPx:canvas.width,backingHeightPx:canvas.height,devicePixelRatio:window.devicePixelRatio||1},
          webviewUserAgent:navigator.userAgent,drawToRafMs:at-drawnAt,
          ...(trace?{partEvaluations:trace.filter(p=>p.status==='evaluated').length,partReuses:trace.filter(p=>p.status==='reused').length}:{}),
          ...(demand?{nativeConstructions:demand.counts.constructions}:{})});
      });
    }
    return
  }
  if(message.type!=='preview'||!message.pattern||!message.authority||message.artifact?.key?.documentId!==previewArtifacts.documentId||message.generation!==generation||startedGeneration===generation)return
  const current=generation,sourceFingerprint=message.pattern.sourceFingerprint
  const resolution=await previewArtifacts.resolve(message.artifact)
  if(current!==generation||startedGeneration===generation||resolution.kind==='obsolete')return
  if(pendingPaintLayer&&(!message.freshSource||sourceFingerprint!==pendingPaintLayer.fingerprint||generation!==pendingPaintLayer.sourceGeneration+1))retirePaintLayer()
  if(resolution.kind!=='resolved'){
    if(resolution.kind==='invalid'){
      previewArtifacts.retire();previewWasm=undefined;lastDisplay=undefined
      send({type:'previewArtifactRejected',generation,sourceFingerprint,key:message.artifact.key})
      report('Canvas geometry artifact could not be admitted: '+resolution.reason)
    }else send({type:'previewArtifactMissing',generation,sourceFingerprint,key:message.artifact.key})
    return
  }
  retirePrivateDraft()
  startedGeneration=generation
  const keepNativeSource=sourcePendingVisual?.scope.generation===generation&&commitDisplay&&commitDisplayRequest===undefined
  const retained=commitDisplay?geometry:undefined
  const held=drag?.paintMotion
  const keepPaintMotion=!!held&&!!drag&&held.refreshGeneration===generation&&held.fingerprint===sourceFingerprint&&message.freshSource===true&&paintMotionCurrent(drag)
  if(observe&&held&&drag)send({type:'paintMotionTrace',generation,gesture:held.id,stage:'preview:'+keepPaintMotion,capture:canvas.hasPointerCapture(drag.id),focused:document.activeElement===canvas&&document.hasFocus(),scope:paintMotionCurrent(drag)})
  clear(keepNativeSource?'Updating Canvas…':pointCreation?pointCreationText():retained?'Applying drag…':undefined,retained,commitDisplayRequest,!!message.pattern.selective?.styleRevision&&!retained&&!message.freshSource,keepPaintMotion,keepNativeSource);authority=message.authority
  previewWasm=resolution.artifact.bytes
  observedPreviewTransport=undefined
  const result=await session.run(message.pattern,previewWasm,{}, {freshSource:message.freshSource===true})
  if(current!==generation)return
  if(result.status==='cancelled'){
    // A terminal cancellation of this current execution cannot leave an
    // old native Source frame pending forever. A newer generation was
    // already excluded above, so its visual custody is never affected.
    if(sourcePendingVisual?.scope.generation===generation)report('Canvas preview was cancelled.')
    else send({type:'previewTerminalFailure',generation})
    return
  }
  if(observe&&observedPreviewTransport)send({type:'previewArtifactObserved',generation,phase:'worker',...observedPreviewTraffic()})
  pending=displayCandidate(session,result,message.pattern,resolution.artifact.bytes)
  stagedPreviewArtifact={display:pending,artifact:resolution.artifact}
  send({type:'candidate',generation,sourceFingerprint,...(pending.paintOnly?{paintOnly:true as const}:{}),artifactKey:resolution.artifact.key})
})
const screen=(event:MouseEvent)=>{const rect=canvas.getBoundingClientRect();return{x:event.clientX-rect.left,y:event.clientY-rect.top}}
function reportInteraction(){if(observe)send({type:'interaction',generation,viewport,grid,size:size(),display})}
// The bitmap updates immediately. Commit its SVG names and Pick marks in
// the same input event so a browser frame cannot present two viewports.
function paintViewport(){flushSync(paint)}
function runViewportCommand(command:PreviewViewportCommand,anchor?:CanvasPosition){
  retirePaintLayer();if(drag?.paintMotion)clearPendingPointer()
  if(activeDrag?.step)resetNumericDrag(true,true)
  if(activeDrag)return
  clearPendingPointer()
  if(command==='fitDrawing')fitDrawing()
  else if(command==='resetCanvasView')viewport=DEFAULT_CANVAS_VIEWPORT
  else if(command==='zoomInCanvas'||command==='zoomOutCanvas'){
    const {width,height}=size()
    viewport=zoomViewportAt(viewport,command==='zoomInCanvas'?VIEWPORT_ZOOM_STEP:1/VIEWPORT_ZOOM_STEP,
      {width,height,...(anchor??{x:width/2,y:height/2})},normalizeCanvasZoom)
  }else return
  paintViewport()
  if(!anchor)reportInteraction()
}
viewportElement.addEventListener('wheel',event=>{
  const pick=activePick,menu=pick?.menu
  if(!pick||!menu)return
  const popup=canvasCandidatePopupForWheel(event)
  if(popup&&canvasCandidatePopupCanScroll(popup,event))return
  event.preventDefault();event.stopPropagation()
  const delta=candidateWheelDeltaFor({remainder:menu.remainder,deltaY:event.deltaY,deltaMode:event.deltaMode,viewportHeight:canvas.clientHeight})
  menu.remainder=delta.remainder
  if(delta.cycles)cycleReferenceMenu(pick,delta.cycles)
},{capture:true,passive:false})
canvas.addEventListener('wheel',event=>{
  event.preventDefault()
  runViewportCommand(event.deltaY<0?'zoomInCanvas':'zoomOutCanvas',screen(event))
},{passive:false})
type PointCandidate={output:SourceOutput;origin:CanvasPosition;handle?:BezierHandle}
function numericDragCandidate(screenPoint:CanvasPosition):PointCandidate|undefined{
  const normal=navigationData
  if(!normal||activePick||activeDrag||provisionalDisplay||commitDisplay)return undefined
  const explicit=display.showCanvasPoints?undefined:currentDraggablePointIds()
  if(!display.showCanvasPoints&&!explicit?.size)return undefined
  const candidate=createNumericDragCandidates(data(),size(),normal)(screenPoint)
  return candidate&&(display.showCanvasPoints||explicit?.has(JSON.stringify(candidate.output.path)))?candidate:undefined
}
function createNumericDragCandidates(d:ReturnType<typeof data>,s:ViewportSize,normal:NonNullable<typeof navigationData>,batch=false){
  const rank=new Map(d.ids.map((id,index)=>[id,index]))
  const outputs=new Map(normal.outputs.map(output=>[JSON.stringify(output.path),output]))
  const pointOperations=new Set(normal.sites.calls.filter(call=>call.operation==='offset'||call.operation==='point'||(call.operation==='polar'||call.operation==='onLine'||call.operation==='between'||call.operation==='tangentOffset'&&!call.arguments.some(argument=>argument.role==='curveSide'))).map(call=>call.id))
  const editable=normal.outputs.filter(output=>output.projection==='result'&&pointOperations.has(output.site))
  const editableBySite=new Map<string,SourceOutput[]>(),usesBySite=new Map<string,SourceUse[]>()
  if(batch){
    for(const output of editable){const lane=editableBySite.get(output.site)??[];lane.push(output);editableBySite.set(output.site,lane)}
    for(const use of normal.uses){const lane=usesBySite.get(use.target.site)??[];lane.push(use);usesBySite.set(use.target.site,lane)}
  }
  const worldPoints=new Map(d.points.map(point=>[point.elementId,point]))
  const points=d.points.map(point=>({point,screen:worldToScreen(point,s,viewport)}))
  // Grid is only an index for the existing exact hit test, not a second
  // spatial authority. In batch mode avoid a scan of all points per ring.
  const buckets=new Map<string,typeof points>(),cell=(v:number)=>Math.floor(v/POINT_HIT_RADIUS_PX)
  if(batch)for(const item of points){
    const x=cell(item.screen.x),y=cell(item.screen.y)
    if(!Number.isSafeInteger(x)||!Number.isSafeInteger(y))continue
    const key=x+','+y,lane=buckets.get(key)??[];lane.push(item);buckets.set(key,lane)
  }
  const near=(screen:CanvasPosition)=>{
    if(!batch)return points
    const x=cell(screen.x),y=cell(screen.y),result:typeof points=[]
    if(!Number.isSafeInteger(x)||!Number.isSafeInteger(y))return result
    for(const dy of [-1,0,1])for(const dx of [-1,0,1])result.push(...(buckets.get((x+dx)+','+(y+dy))??[]))
    return result
  }
  const resolutions=new Map<string,SourceOutput|undefined>()

  // An endpoint may be an actual SDK input alias of the visible offset
  // point. Coincident coordinates alone are not enough: the current
  // ordinary use receipt must establish the exact input occurrence.
  const resolveOne=(id:string)=>{
    const output=outputs.get(id),point=worldPoints.get(id)
    if(!output||!point)return undefined
    if(output.projection==='result')return pointOperations.has(output.site)?output:undefined
    const input=(batch?usesBySite.get(output.site)??[]:normal.uses).filter(use=>use.role===output.projection
      &&sameReferenceOccurrence(use.target,{...output,projection:'result'}))
    if(input.length!==1||!input[0]!.input)return undefined
    const candidates=(batch?editableBySite.get(input[0]!.input!.site)??[]:editable).filter(candidate=>sameReferenceOccurrence(candidate,input[0]!.input!))
    return candidates.find(candidate=>{
      const original=worldPoints.get(JSON.stringify(candidate.path))
      return original!==undefined&&original.x===point.x&&original.y===point.y
    })
  }
  const resolve=(id:string)=>{
    if(!batch)return resolveOne(id)
    if(!resolutions.has(id))resolutions.set(id,resolveOne(id))
    return resolutions.get(id)
  }
  return (screenPoint:CanvasPosition):PointCandidate|undefined=>{
  const hits=hitTestCanvasGeometryAll({screen:screenPoint,lines:[],curves:[],points:near(screenPoint),paintRank:rank})
  // Resolve the complete visible hit set (not a prefiltered offset list).
  // Explicitly selected non-editable/ambiguous points never edit another.
  const chosen=selection.single&&hits.find(hit=>hit.elementId===selection.single)
  const capture=(output:SourceOutput|undefined)=>{
    const origin=output&&worldPoints.get(JSON.stringify(output.path))
    return output&&origin?{output,origin}:undefined
  }
  if(chosen)return capture(resolve(chosen.elementId))
  const candidates=hits.map(hit=>resolve(hit.elementId)),first=candidates[0]
  return first&&candidates.every(candidate=>candidate&&sameReferenceOccurrence(candidate,first))?capture(first):undefined
  }
}
const spaceInput=new CanvasSpaceInput<{pick:ActivePick;menu?:PickMenu}>()
const rectangleLayer=document.createElementNS('http://www.w3.org/2000/svg','svg')
rectangleLayer.setAttribute('class','drawing-overlay')
Object.assign(rectangleLayer.style,{position:'absolute',inset:'0',width:'100%',height:'100%',pointerEvents:'none'})
viewportElement.append(rectangleLayer)
const rectangleRoot=createRoot(rectangleLayer)
const dragFeedbackLayer=document.createElement('div')
viewportElement.append(dragFeedbackLayer)
const dragFeedbackRoot=createRoot(dragFeedbackLayer)
const rectangleAt=(start:CanvasPosition,end:CanvasPosition)=>({
  rectangle:screenSelectionRectangleBetween(start,end),
  mode:end.x>=start.x?'window' as const:'crossing' as const
})
type RectangleGesture={update:ReturnType<typeof rectangleUpdateMode>;current:()=>boolean;fillOrigin?:readonly string[]}
type ActivationPointer={id:number;probeSent?:true;lane:NumericActivationLane;target:SourceOutput;frame:ReturnType<typeof committedInputs>;bounds:ViewportSize;grid:CanvasGridSettings;buttons:number}
type PaintMotionPointer={id:number;sourceGeneration:number;fingerprint:string;path:readonly string[];hit:CanvasPosition;geometry:readonly CanvasGeometry[];viewport:Viewport;bounds:ViewportSize;selectionKey:string;display:CanvasDisplayDefaults;grid:CanvasGridSettings;numericEpoch:number;buttons:number;requested:boolean;refreshGeneration?:number;candidate?:PointCandidate}
const pairedCurrentNativePointer=()=>drag
let drag:{activationIntent?:ActivationPointer;paintMotion?:PaintMotionPointer;paintQualified?:true;rectangle?:RectangleGesture;dismissedOverlap:boolean;clickMode?:ReturnType<typeof rectangleUpdateMode>;id:number;start:CanvasPosition;last:CanvasPosition;moved:boolean;candidate?:PointCandidate;stationSamples?:CanvasPosition[];zoom:number;shiftKey:boolean;mode:'ordinary'|'space-primary'|'middle'}|undefined
function showMixedPolarFeedback(active:ActiveDrag){
  const constraint=polarConstraint(active)
  if(!constraint)return false
  if(active.mixedGuideShown)return true
  active.mixedGuideShown=true
  dragFeedbackRoot.render(createElement(MixedPolarDragGuide,{
    constraint,viewportSize:size(),viewport,canvasTheme:resolveCanvasTheme(getComputedStyle(document.body))
  }))
  return true
}
function renderPointDragFeedback(active:ActiveDrag){
  if(active.handle||active.stationGesture){dragFeedbackRoot.render(null);return}
  if(showMixedPolarFeedback(active))return
  if(!active.feedback||(!active.polar&&active.polarOperation)||(!active.tangent&&active.tangentOperation)){
    dragFeedbackRoot.render(null);return
  }
  dragFeedbackRoot.render(createElement(PointDragAxisLockFeedback,{
    feedback:active.feedback,viewportSize:size(),
    canvasTheme:resolveCanvasTheme(getComputedStyle(document.body)),presentation:webviewCanvasAxisLockPresentationFor(ribbonPresentation)
  }))
}
function movePoint(pointer:NonNullable<typeof drag>,position:CanvasPosition){
  if(!activeDrag||!pointer.candidate||activeDrag.selected!==pointer.candidate.output)return
  const active=activeDrag
  const raw={x:(position.x-pointer.start.x)/pointer.zoom,y:-(position.y-pointer.start.y)/pointer.zoom}
  if(active.stationGesture){updateNumericDrag(active,raw,raw);return}
  const {dx,dy}=pointDragDeltaForScreenDisplacement({
    originWorldPoint:pointer.candidate.origin,zoom:pointer.zoom,shiftKey:pointer.shiftKey,
    screenDx:position.x-pointer.start.x,screenDy:position.y-pointer.start.y,
    snapEnabled:grid.snapEnabled,spacingMm:grid.spacingMm
  })
  active.feedback={origin:pointer.start,current:position,shiftKey:pointer.shiftKey}
  updateNumericDrag(active,{x:dx,y:dy},raw)
  if(activeDrag===active)renderPointDragFeedback(active)
}
function clearDragCursor(){
  viewportElement.classList.remove('is-point-dragging','is-bezier-handle-dragging')
}
function paintMotionCurrent(pointer:NonNullable<typeof drag>){
  const held=pointer.paintMotion
  return drag===pointer&&!!held&&held.buttons===1&&canvas.hasPointerCapture(pointer.id)&&document.activeElement===canvas&&document.hasFocus()&&document.visibilityState==='visible'&&
    viewport===held.viewport&&canvas.clientWidth===held.bounds.width&&canvas.clientHeight===held.bounds.height&&display===held.display&&JSON.stringify(grid)===JSON.stringify(held.grid)&&numericEpoch===held.numericEpoch&&JSON.stringify(selection.paths)===held.selectionKey
}
function activationFrameCurrent(intent:ActivationPointer){
  return isCommitted(intent.frame,intent.bounds)&&grid===intent.grid&&!pointCreation&&!activePick&&!activeCopy&&!activeDrag&&!provisionalDisplay&&!commitDisplay&&!overlap.preview&&!spaceInput.held&&
    lastDisplay?.generation===generation&&lastDisplay.data===navigationData&&!lastDisplay.privateResult&&navigationData?.sites.identity.sourceFingerprint===intent.lane.scope.fingerprint&&
    intent.lane.scope.generation===generation&&intent.lane.scope.session===previewArtifacts.documentId
}
function noteActivationPointer(pointer:NonNullable<typeof drag>,stage:Extract<PreviewViewMessage,{type:'numericActivationTrace'}>['stage']){
  if(observe)send({type:'numericActivationTrace',generation,epoch:numericEpoch,pointerId:pointer.id,stage,at:performance.now(),wallAt:performance.timeOrigin+performance.now(),moved:pointer.moved,origin:pointer.start,latest:pointer.last,focus:document.hasFocus(),activeElement:document.activeElement===canvas,visible:document.visibilityState==='visible',captured:canvas.hasPointerCapture(pointer.id)})
}
function tryActivatePointer(pointer:NonNullable<typeof drag>){
  const held=pointer.activationIntent
  if(!held||drag!==pointer)return
  const decision=held.lane.consume(numericCanvasState,{context:activationFrameCurrent(held)&&numericEnabled,
    captured:canvas.hasPointerCapture(pointer.id),held:held.buttons===1,visible:document.visibilityState==='visible',
    focused:document.hasFocus()&&document.activeElement===canvas})
  if(decision==='refuse'){clearPendingPointer();return}
  if(decision==='wait'){
    // Local DOM focus may return while VS Code's active editor never
    // changed (terminal/notification). Ask only for current ownership,
    // not focus or execution; the same held intent must still consume it.
    if(!held.probeSent&&held.lane.canProbeCurrent&&pointer.moved&&numericCanvasState?.active===true&&numericCanvasState.epoch===numericEpoch&&
      document.hasFocus()&&document.activeElement===canvas){
      held.probeSent=true
      noteActivationPointer(pointer,'owner-probe')
      send({type:'numericActivationOwnerProbe',generation,epoch:numericEpoch,intent:held.id,scope:held.lane.scope})
    }
    return
  }
  const fresh=numericDragCandidate(pointer.start)
  if(!fresh||fresh.handle||!sameReferenceOccurrence(fresh.output,held.target)||JSON.stringify(fresh.output.path)!==JSON.stringify(held.target.path)){clearPendingPointer();return}
  noteActivationPointer(pointer,'consumed');awaitingCanvasOwner=false;observePairedNumericState();delete pointer.activationIntent
  pointer.candidate=fresh
  if(pointer.moved){
    if(beginNumericDrag(fresh.output)){viewportElement.classList.add('is-point-dragging');movePoint(pointer,pointer.last)}
    else clearPendingPointer()
  }
}
function clearPendingPointer(publish=true,pairedReason="other"){
  clearDragCursor()
  const pointer=drag
  if(pointer?.activationIntent){noteActivationPointer(pointer,'retired');pointer.activationIntent.lane.retire()}
  if(pointer&&pairedDragObserver)pairedDragObserver.pointerRetirement({generation,epoch:numericEpoch,pointerId:pointer.id,candidatePath:pointer.candidate?.output.path.join("."),moved:pointer.moved,reason:pairedReason})
  if(pointer?.rectangle)rectangleRoot.render(null)
  dragFeedbackRoot.render(null)
  drag=undefined
  if(pointer?.paintMotion?.requested){if(observe)send({type:'paintMotionTrace',generation,gesture:pointer.paintMotion.id,stage:'retire',capture:canvas.hasPointerCapture(pointer.id),focused:document.activeElement===canvas&&document.hasFocus(),scope:false});send({type:'paintMotionRetired',generation,gesture:pointer.paintMotion.id})}
  viewportElement.classList.remove('is-panning')
  if(pointer&&canvas.hasPointerCapture(pointer.id))canvas.releasePointerCapture(pointer.id)
  if(pointer&&publish){
    publishCurrentContext()
    // Native pointer retirement may not repaint geometry (for example,
    // cancel/focus loss). Reconcile the Layer controls' operation gate.
    paintLayerPanel()
  }
}

// The same geometry and paint-order hit test serves clicks and the actual
// blank context menu. Context probing never changes a selection or source.
function screenPaths(d:ReturnType<typeof data>,toScreen:(p:CanvasPosition)=>CanvasPosition,only?:ReadonlySet<string>|null){
  const included=<T extends {elementId:string}>(items:T[])=>only===null?[]:only===undefined?items:items.filter(p=>only.has(p.elementId))
  const lines=included(d.lines).map(line=>({line,start:toScreen(line.start),end:toScreen(line.end)}))
  const curves=included(d.curves).map(curve=>({curve,points:sampleBezierCurveScreenPoints(curve,toScreen)}))
  const arcs=included(d.arcs).map(arc=>({arc,points:sampleArcLineScreenPoints(arc,toScreen)}))
  const polylines=included(d.polylines).map(polyline=>({polyline,points:samplePolylineScreenPoints(polyline,toScreen)}))
  const joinedPaths=included(d.joinedPaths).map(line=>line.preserveGaps?
    {line,points:[],runs:sampleOffsetLineScreenRuns(line,toScreen)}:{line,points:sampleOffsetLineScreenPoints(line,toScreen)})
  const offsetLines=included(d.offsetLines).map(line=>({line,points:[],runs:sampleOffsetLineScreenRuns(line,toScreen)}))
  return {lines,curves,arcs,polylines,joinedPaths,offsetLines}
}
function displayPaths(samples:ReturnType<typeof screenPaths>){
  const paths:TypeScriptDisplayPath[]=[]
  const add=(path:{elementId:string;name:string},points:readonly CanvasPosition[],runs?:TypeScriptDisplayPath['runs'])=>
    paths.push({id:path.elementId,name:path.name,points,runs,width:presentation?.strokes.get(path.elementId)?.widthPx})
  for(const {line,start,end} of samples.lines)add(line,[start,end])
  for(const {arc,points} of samples.arcs)add(arc,points)
  for(const {curve,points} of samples.curves)add(curve,points)
  for(const {line,runs} of samples.offsetLines)add(line,representativeCanvasScreenRun(runs,runs[0]??[]),runs)
  for(const path of samples.joinedPaths)add(path.line,path.runs?representativeCanvasScreenRun(path.runs,path.runs[0]??[]):path.points,path.runs)
  for(const {polyline,points} of samples.polylines)add(polyline,points)
  return paths
}
// The same current exact roster that painted a ring owns the hidden-point
// hit. No proof exists for arbitrary suppressed points or retired frames.
function currentDraggablePointIds(){
  const frame=displayFrame
  return showDraggableTargets&&draggableRoster&&frame?.current()&&frame.draggable===draggableRoster&&!pointCreation&&!activePick&&!activeCopy&&!activeDrag&&!provisionalDisplay&&!commitDisplay?frame.draggablePointIds:undefined
}
function screenGeometry(d:ReturnType<typeof data>,pick:ActivePick['kind']|null|undefined=activePick?.kind,explicit=currentDraggablePointIds()){
  const bounds=size()
  const toScreen=(p:CanvasPosition)=>worldToScreen(p,bounds,viewport)
  const points=(pick==='path'?[]:display.showCanvasPoints||pick==='point'?d.points:d.points.filter(point=>explicit?.has(point.elementId))).map(point=>({point,screen:toScreen(point)}))
  return {...screenPaths(d,toScreen,pick==='point'?null:undefined),points}
}
function hitProjection(d:ReturnType<typeof data>,pick:ActivePick['kind']|null|undefined=activePick?.kind,explicit=currentDraggablePointIds()){
  const projection=screenGeometry(d,pick,explicit)
  return {...projection,paintRank:new Map(d.ids.map((id,index)=>[id,index]))}
}
function hitTestAt(d:ReturnType<typeof data>,position:CanvasPosition,projection=hitProjection(d),includeOrdinaryFill=false){
  const {lines,curves,arcs,polylines,joinedPaths,offsetLines,points,paintRank:rank}=projection
  const frame=ordinaryFillFrame
  const eligible=includeOrdinaryFill&&frame!==undefined&&frame.current()&&!pointCreation&&!activePick&&!activeCopy&&!activeDrag&&!commitDisplay&&!provisionalDisplay
  const input={screen:position,...projection,...(eligible?{isFilledInterior:frame.contains}:{})}
  const first=(exclude?:ReadonlySet<string>)=>exclude?hitTestCanvasGeometry({screen:position,
    lines:lines.filter(v=>!exclude.has(v.line.elementId)),curves:curves.filter(v=>!exclude.has(v.curve.elementId)),arcs:arcs.filter(v=>!exclude.has(v.arc.elementId)),polylines:polylines.filter(v=>!exclude.has(v.polyline.elementId)),
    joinedPaths:joinedPaths.filter(v=>!exclude.has(v.line.elementId)),offsetLines:offsetLines.filter(v=>!exclude.has(v.line.elementId)),points:points.filter(v=>!exclude.has(v.point.elementId)),paintRank:rank}):hitTestCanvasGeometry(input)
  return {first,all:()=>hitTestCanvasGeometryAll(input),frame:()=>hitTestCanvasGeometryFrame(input)}
}
const hoverRoot=createRoot(document.createDocumentFragment())
// Space and the overlap menu suspend hover names, not the point under the
// pointer. A real pan takes ownership at pointerdown and clears both.
const ordinaryPointer=()=>geometry.length>0&&!pointCreation&&!activePick&&!activeDrag&&!activeCopy&&!drag&&
  !commitDisplay&&!provisionalDisplay&&document.visibilityState!=='hidden'
let pointCursorHits:readonly CanvasGeometryHitCandidate[]|undefined
function updatePointCursor(hits:readonly CanvasGeometryHitCandidate[]){
  const next=pointCursor(hits,displayFrame?.draggablePointIds)
  pointCursorHits=next?hits:undefined
  if(canvas.dataset.pointCursor===next)return
  if(next)canvas.dataset.pointCursor=next
  else delete canvas.dataset.pointCursor
}
const hover=createCanvasHover(()=>{
  const frame=displayFrame
  return {
    current:()=>ordinaryPointer()&&frame===displayFrame&&!!frame?.current(),
    paths:frame?.paths??new Map(),display,primary:selection.primary,obscuredPointNames:frame?.obscuredPointNames,
    hits:pointer=>frame?.hits(pointer)??[]
  }
},(ids,repainting)=>{
  if(!repainting)displayFrame?.labels(ids)
},popup=>hoverRoot.render(popup?createPortal(createElement(CanvasHoverIdentityMenu,{
  popup,viewportSize:size(),presentation:webviewCanvasChromePresentationFor(ribbonPresentation)
}),viewportElement):null),updatePointCursor)

const hasContextSelection=()=>selection.paths.length>0
const canClearSelection=()=>!pointCreation&&!overlap.preview&&hasContextSelection()&&!activePick&&!activeDrag&&!activeCopy&&!drag&&!provisionalDisplay&&!commitDisplay
let instanceAvailabilityCache:{data:NonNullable<typeof navigationData>;selected:string;target:CanvasNavigationSelection['target']|undefined;available:boolean}|undefined
function canSelectCurrentInstance(){
  const data=navigationData,target=selection.navigation?.target
  if(!canClearSelection()||!selection.single||!data)return false
  // Capability projection needs only the selected actual output and its
  // owner frame. Cache one answer, never entire rosters for past selections.
  if(instanceAvailabilityCache?.data===data&&instanceAvailabilityCache.selected===selection.single&&instanceAvailabilityCache.target===target)return instanceAvailabilityCache.available
  const isPartSite=(site:string)=>data.sites.calls.some(call=>call.id===site&&call.operation==='part')
  const output=data.outputs.find(o=>JSON.stringify(o.path)===selection.single)
  const available=!(target&&isPartSite(target.site))&&!!nestedInstanceFrame(output,isPartSite)
  instanceAvailabilityCache={data,selected:selection.single,target,available}
  return available
}
function nextRange(){
  if(!canClearSelection()||!ranges||ranges.geometry!==geometry)return
  return ranges.next(selection,display.showCanvasPoints)
}
function selectBelongingRange(){
  const choices=nextRange()
  if(!choices)return
  if(choices.length===1){commitRange(choices[0]);return}
  pendingRange={request:++rangeRequest,choices}
  send({type:'chooseRange',generation,request:rangeRequest,
    labels:logicalRangeChoiceLabels(choices)})
}
function commitRange(next:RangeChoices[number]|undefined){
  if(!next||!ranges)return
  const selected=ranges.select(next)
  if(!selected)return
  selection=selected
  retireColdReveal();temporaryReveal=undefined;pendingReveal=undefined
  clearContextLane=undefined
  status.textContent=next.path.join('.')
  paint()
  const identity=next.range.group===undefined?{part:next.path}:{group:next.path}
  send({type:'rangeSelection',generation,...identity,paths:selection.paths})
}
function selectInstance(){
  const instance=canSelectCurrentInstance()&&selection.single?currentNavigation()?.owningInstance(selection.paths[0]!):undefined
  if(!instance)return false
  const shown=visiblePathKeys(),paths=instance.paths.filter(path=>shown.has(JSON.stringify(path)))
  if(!paths.length)return false
  retireColdReveal();temporaryReveal=undefined;pendingReveal=undefined;clearContextLane=undefined;selection=canvasSelection({...instance,paths})
  status.textContent=paths.length===1?paths[0]!.join('.'):paths.length+' selected'
  paint();send({type:'instanceSelection',generation,paths})
  return true
}
function clearSelection(){
  if(!canClearSelection())return false
  clearPendingPointer();retireColdReveal();temporaryReveal=undefined;pendingReveal=undefined;selection=canvasSelection()
  clearContextLane=undefined;blankContextEligible=false
  status.textContent=initialEntry?.split(':').at(-1)??''
  paint();send({type:'selection',generation,path:null,viewport})
  return true
}
// A blank right-click keeps the already committed selected output as the
// command target. Do not give a logical range or mere paint identity single
// reference authority, or reevaluate unrelated geometry on hover.
let contextSingleCache:{data:NonNullable<typeof navigationData>;selected:string;available:boolean}|undefined
function contextSingleTarget(){
  const selected=selection.single,current=navigationData
  if(!canClearSelection()||!selected||!current)return false
  if(contextSingleCache?.data===current&&contextSingleCache.selected===selected)return contextSingleCache.available
  const available=current.outputs.some(output=>JSON.stringify(output.path)===selected)
  contextSingleCache={data:current,selected,available}
  return available
}
function publishCurrentContext(){
  const available=canClearSelection(),instanceAvailable=canSelectCurrentInstance(),rangeAvailable=!!nextRange()
  const selected=activePick?.priorSelection??selection
  if(lastSelectionAvailability?.generation!==generation||lastSelectionAvailability.selected!==selected||lastSelectionAvailability.available!==available||lastSelectionAvailability.instanceAvailable!==instanceAvailable||lastSelectionAvailability.rangeAvailable!==rangeAvailable){
    const selectionChanged=lastSelectionAvailability?.selected!==selected
    lastSelectionAvailability={selected,generation,available,instanceAvailable,rangeAvailable}
    // A drag temporarily hides the navigation roster, but the selected
    // occurrence does not change when that roster is restored. Keep its
    // already admitted identity for selection reporting only. Commands
    // remain unavailable throughout the drag (canClearSelection above).
    const sites=selected.paths.length?new Map((navigationData??activeDrag?.normal)?.outputs.map(o=>[JSON.stringify(o.path),o.site])):undefined
    const targets=selected.paths.map(path=>({path,site:sites?.get(JSON.stringify(path))}))
    send({type:'selectionAvailability',generation,selectionChanged,targets,available,instanceAvailable,rangeAvailable})
  }
  if(!available)clearContextLane=undefined
  if(overlap.preview||activePick||activeDrag||activeCopy||drag||hasContextSelection()||commitDisplay||provisionalDisplay)blankContextEligible=false
  if(clearContextLane){
    canvas.dataset.vscodeContext=JSON.stringify({webviewSection:clearContextLane,'nuinuiCAD.tsCanvasCanSelectInstance':instanceAvailable,'nuinuiCAD.tsCanvasCanSelectBelongingRange':rangeAvailable,'nuinuiCAD.tsCanvasContextSingleTarget':contextSingleTarget()})
  }else if(blankContextEligible){
    canvas.dataset.vscodeContext=vscodeCanvasContextDataFor('blank',false,undefined,false,false,{
      showCanvasPoints:display.showCanvasPoints,showCanvasPointNames:display.showCanvasPointNames,
      showCanvasGeometryNames:display.showCanvasGeometryNames,showCanvasDirectionArrows:display.showCanvasDirectionArrows,showCanvasFills:display.showCanvasFills,showCanvasDraggableTargets:showDraggableTargets,
      canvasGridEnabled:grid.enabled,canvasGridSnapEnabled:grid.snapEnabled
    })
  }else{
    const element=!overlap.preview&&selection.single&&!activePick&&!activeDrag
    canvas.dataset.vscodeContext=JSON.stringify({webviewSection:element?'element':'canvas','nuinuiCAD.tsCanvasCanSelectInstance':instanceAvailable,'nuinuiCAD.tsCanvasCanSelectBelongingRange':rangeAvailable,
      ...(element?{'nuinuiCAD.showCanvasDraggableTargets':showDraggableTargets}:{})})
  }
}
function publishBlankContext(event:MouseEvent){
  // Existing blank viewport menus stay separate from the selected-context
  // clear action. Do not expose unimplemented selected-element menus.
  const ordinary=!pointCreation&&!overlap.preview&&!activePick&&!activeDrag&&!activeCopy&&!drag&&!commitDisplay&&!provisionalDisplay
  const frame=displayFrame
  const hit=ordinary?(frame?.current()?frame.hits(screen(event),false)[0]:hitTestAt(data(),screen(event)).first()):undefined
  blankContextEligible=ordinary&&!hasContextSelection()&&!hit
  clearContextLane=!canClearSelection()?undefined:!hit?'selection-blank':selection.single?undefined:'selection-element'
  publishCurrentContext()
}
canvas.addEventListener('contextmenu',event=>{if(drag?.activationIntent)clearPendingPointer();hover.clear();overlap.cancel();publishBlankContext(event)},{capture:true})
canvas.addEventListener('pointerleave',()=>{hover.clear();updateReferenceHover()})
canvas.addEventListener('pointercancel',()=>{hover.clear();updateReferenceHover()})
canvas.addEventListener('pointerdown',event=>{
  retirePaintLayer();hover.clear()
  const confirmed=confirmedBezier;confirmedBezier=undefined
  const dismissedOverlap=!!overlap.preview
  overlap.cancel()
  // A genuinely new pointer supersedes a tentative admission even when its
  // button does not enter the ordinary pointer route. A continuing pointer
  // is not a new gesture; its context-menu entry retires the intent separately.
  if(drag?.activationIntent&&event.isTrusted&&event.pointerId!==drag.id)clearPendingPointer()
  if(event.button===2){if(drag?.activationIntent&&event.isTrusted)clearPendingPointer();publishBlankContext(event);return}
  if(event.button!==0&&event.button!==1)return
  blankContextEligible=false;clearContextLane=undefined;publishCurrentContext()
  if(activeDrag?.step)resetNumericDrag(true,true)
  if(activeDrag)return
  clearPendingPointer()
  const mode=event.button===1?'middle':spaceInput.held?'space-primary':'ordinary'
  if(activePick){
    if(mode==='ordinary')canvas.focus()
    else updateReferenceHover()
    activePick.pendingClick=undefined
    if(activePick.keyboard&&!activePick.keyboard.items)activePick.keyboard.queue=[]
    if(activePick.menu){
      activePick.menu=undefined;renderReferencePick(activePick)
      // Consume the whole dismissing click. A Space or middle drag can
      // continue into pan, but never start a new reference hit underneath.
      if(mode==='ordinary'){event.preventDefault();return}
    }
  }
  if(mode!=='ordinary'){spaceInput.cancelTap();event.preventDefault()}
  const p=screen(event)
  if(pointCreation&&mode==='ordinary'){
    if(pointCreation.pointer)return
    canvas.focus();pointCreation.pointer={id:event.pointerId,start:p}
    if(event.isTrusted)canvas.setPointerCapture(event.pointerId)
    event.preventDefault();return
  }
  const clickMode=mode==='ordinary'&&!event.altKey?rectangleUpdateMode(event):undefined
  // Shift still adds a click/rectangle; only moving a hit point starts
  // the established point gesture and uses Shift as its axis modifier.
  let candidate=clickMode==='replace'||clickMode==='add'?numericDragCandidate(p):undefined
  if((clickMode==='replace'||clickMode==='add')&&navigationData&&!activePick&&!activeCopy&&!provisionalDisplay&&!commitDisplay){
    const d=data(),s=size()
    const selected=selection.primary?new Set([selection.primary]):new Set<string>()
    const handles=typeScriptBezierHandles(visibleGeometry(),selected,s,viewport,bezierRoster,undefined,showDraggableTargets)
    const visibleHandleHits=hitTestBezierHandles(p,handles,TS_BEZIER_HANDLE_HIT_RADIUS)
    const handleHits=visibleHandleHits.filter(h=>bezierRoster.has(h.id))
    const validChoice=confirmed&&confirmed.generation===generation&&confirmed.geometry===geometry&&confirmed.viewport===viewport&&confirmed.selection===selection&&confirmed.display===display&&confirmed.roster===bezierRoster&&confirmed.bounds.width===s.width&&confirmed.bounds.height===s.height?confirmed:undefined
    const geometryHits=handleHits.length||validChoice&&!validChoice.id?hitTestAt(d,p).all():[]
    const confirmedGeometry=validChoice&&!validChoice.id&&selection.single===validChoice.elementId?geometryHits.find(hit=>hit.elementId===validChoice.elementId):undefined
    // An explicitly chosen non-point body must not accidentally edit an
    // unrelated point hidden among the same screen hits. A chosen point
    // uses the existing selected-point resolver, including its proven alias.
    if(confirmedGeometry&&confirmedGeometry.kind!=='point')candidate=undefined
    if(handleHits.length){
      const owners=new Set(handleHits.map(h=>h.curveId))
      const other=geometryHits.filter(hit=>!owners.has(hit.elementId))
      const chosen=validChoice?.id?handleHits.find(h=>h.id===validChoice.id):undefined
      if(!confirmedGeometry&&!chosen&&handleHits.length+other.length>1){
        const frame={generation,geometry,viewport,selection,display,navigationData,bezierRoster}
        const hits=[...handleHits.map(h=>({elementId:h.curveId,kind:'bezierCurve' as const,name:h.path.join('.'),bezierHandle:h})),...other]
        if(overlap.open({hits,outputs:navigationData.outputs,anchor:p,size:s,presentation:webviewCanvasChromePresentationFor(ribbonPresentation),mode:clickMode,
          current:()=>generation===frame.generation&&geometry===frame.geometry&&viewport===frame.viewport&&selection===frame.selection&&display===frame.display&&navigationData===frame.navigationData&&bezierRoster===frame.bezierRoster&&!activeDrag&&!drag&&!activePick&&!activeCopy&&s.width===canvas.clientWidth&&s.height===canvas.clientHeight}))return
        // An incomplete or ambiguous receipt cannot choose a different target.
        return
      }
      if(!confirmedGeometry){
        const hit=chosen??handleHits[0]!
        const output=navigationData.outputs.find(o=>JSON.stringify(o.path)===hit.curveId)
        if(output)candidate={output,origin:screenToWorld(hit.control,s,viewport),handle:hit.handle}
      }
    }else if(visibleHandleHits.length&&!confirmedGeometry)return
  }
  let activationIntent:ActivationPointer|undefined
  const activationOperation=candidate&&navigationData?.sites.calls.find(call=>call.id===candidate!.output.site)?.operation
  if(candidate&&!candidate.handle&&(activationOperation==='point'||activationOperation==='offset')&&!lastDisplay?.privateResult&&numericCanvasState&&
    (!numericCanvasState.active||numericCanvasState.epoch!==numericEpoch||awaitingCanvasOwner||event.isTrusted&&!document.hasFocus())){
    // No candidate/request is retained under the predecessor epoch. A real
    // native primary down can retain only exact ordinary hit intent.
    const scope=numericCanvasState.scope
    if(!event.isTrusted||!event.isPrimary||event.button!==0||event.buttons!==1||!numericEnabled||!scope||scope.session!==previewArtifacts.documentId||
      scope.generation!==generation||scope.fingerprint!==navigationData?.sites.identity.sourceFingerprint||numericCanvasState.epoch!==numericEpoch)return
    activationIntent={id:++activationIntentSequence,lane:new NumericActivationLane({...numericCanvasState,scope}),target:candidate.output,frame:committedInputs(),bounds:size(),grid,buttons:1}
    candidate=undefined
  }
  let paintMotion:PaintMotionPointer|undefined
  if(mode==='ordinary'&&event.isTrusted&&event.button===0&&event.buttons===1&&event.isPrimary&&(clickMode==='replace'||clickMode==='add')&&acceptedPaintOnly?.generation===generation&&!navigationData&&!activePick&&!activeCopy&&!commitDisplay&&!provisionalDisplay&&display.showCanvasPoints){
    const bodies=canvasBodyKeys(geometry),bounds=size()
    const points=visibleGeometry().filter(item=>item.kind==='point'&&bodies.has(JSON.stringify(item.path))).filter(item=>{
      if(item.kind!=='point')return false
      const at=worldToScreen(item.point,bounds,viewport)
      return Math.hypot(at.x-p.x,at.y-p.y)<=POINT_HIT_RADIUS_PX
    })
    if(points.length===1)paintMotion={id:++paintMotionSequence,sourceGeneration:generation,fingerprint:acceptedPaintOnly.fingerprint,path:points[0]!.path,hit:p,geometry,viewport,bounds,selectionKey:JSON.stringify(selection.paths),display,grid,numericEpoch,buttons:1,requested:false}
  }
  let rectangle:RectangleGesture|undefined
  if(mode==='ordinary'&&!candidate&&!activationIntent&&!paintMotion&&!event.altKey&&!activePick&&!activeCopy&&!commitDisplay&&!provisionalDisplay&&geometry.length){
    // The shared collector already distinguishes an ordinary non-fill hit
    // from a painted interior. Use one projection/scan, not two walks of
    // the same paths on every blank pointerdown.
    const hits=hitTestAt(data(),p,undefined,true).frame()
    if(!hits.hasNonFillHit){
      const frame=committedInputs(),bounds=size()
      const fillOrigin=hits.hits.map(hit=>hit.elementId)
      rectangle={update:rectangleUpdateMode(event),current:()=>isCommitted(frame,bounds)&&
        !activePick&&!activeCopy&&!activeDrag&&!commitDisplay&&!provisionalDisplay,
        ...(fillOrigin.length?{fillOrigin}:{})}
    }
  }
  const stationCandidate=candidate&&navigationData?.sites.calls.some(call=>call.id===candidate!.output.site&&(call.operation==='between'||call.operation==='onLine'))
  drag={rectangle,dismissedOverlap,clickMode,id:event.pointerId,start:p,last:p,moved:mode!=='ordinary',zoom:viewport.zoom,shiftKey:event.shiftKey,mode,...(activationIntent?{activationIntent}:{}),...(paintMotion?{paintMotion}:{}),...(candidate?{candidate}:{}),...(stationCandidate?{stationSamples:[]}:{})}
  pairedDragObserver?.pointerPlan({generation,epoch:numericEpoch,enabled:numericEnabled,pointerId:event.pointerId,targetPath:candidate?.output.path.join("."),rectangle:!!rectangle})
  publishCurrentContext()
  if(mode!=='ordinary')viewportElement.classList.add('is-panning')
  if(event.isTrusted)canvas.setPointerCapture(event.pointerId)
  if(drag.activationIntent)noteActivationPointer(drag,'pending')
})
canvas.addEventListener('pointermove',event=>{
  if(!drag){
    const pick=activePick
    if(!event.buttons&&pick?.frame&&pick.candidates&&!pick.claimed&&!pick.menu&&!spaceInput.held){
      const hits=hitTestCanvasGeometryAll({screen:screen(event),...pick.frame.projection})
      updateReferenceHover(hits.find(h=>pick.candidates?.has(h.elementId))?.elementId)
    }
    if(!event.buttons&&ordinaryPointer())hover.move(screen(event),spaceInput.held||!!overlap.preview)
    else hover.clear()
    return
  }
  if(drag?.id!==event.pointerId)return
  const p=screen(event),delta={x:p.x-drag.start.x,y:p.y-drag.start.y}
  drag.shiftKey=event.shiftKey
  if(drag.activationIntent){
    const held=drag.activationIntent
    if(!event.isTrusted||event.buttons!==1||!canvas.hasPointerCapture(drag.id)||!activationFrameCurrent(held)){clearPendingPointer();return}
    held.buttons=event.buttons;drag.last=p
    if(!drag.moved&&Math.hypot(delta.x,delta.y)>3){drag.moved=true;noteActivationPointer(drag,'held-move')}
    tryActivatePointer(drag)
    return
  }
  if(drag.paintMotion){
    const held=drag.paintMotion
    held.buttons=event.buttons;drag.last=p
    if(!event.isTrusted||!paintMotionCurrent(drag)){clearPendingPointer();return}
    if(!held.requested&&Math.hypot(delta.x,delta.y)>3){
      held.requested=true
      send({type:'paintMotionRequest',generation,gesture:held.id,sourceFingerprint:held.fingerprint,path:held.path})
    }
    return
  }
  if(drag.rectangle){
    if(!drag.rectangle.current()){clearPendingPointer(true,"rectangle-current-refused");return}
    drag.moved ||= Math.hypot(delta.x,delta.y)>=RECTANGLE_DRAG_THRESHOLD_PX
    if(drag.moved)rectangleRoot.render(createElement(CanvasSelectionRectangle,rectangleAt(drag.start,p)))
    return
  }
  const samples=drag.stationSamples!==undefined||activeDrag?.stationGesture
    ?[...(event.getCoalescedEvents?.()??[]).map(sample=>screen(sample)),p]:[p]
  if(drag.stationSamples&&!drag.moved)drag.stationSamples.push(...samples)
  let replayedStation=false
  if(Math.hypot(delta.x,delta.y)>3&&!drag.moved){
    drag.moved=true
    if(drag.candidate&&beginNumericDrag(drag.candidate.output,undefined,drag.candidate.handle)){
      viewportElement.classList.add(drag.candidate.handle?'is-bezier-handle-dragging':'is-point-dragging')
    }
    if(activeDrag?.stationGesture&&drag.stationSamples){
      for(const sample of drag.stationSamples)movePoint(drag,sample)
      replayedStation=true
    }
    drag.stationSamples=undefined
  }
  if(drag.moved){
    if(activeDrag){
      // A station gesture consumes all pointer samples in order; repeated
      // final coordinates are no-ops in the station accumulator.
      if(activeDrag.stationGesture){if(!replayedStation)for(const sample of samples)movePoint(drag,sample)}
      else movePoint(drag,p)
    }
    else if(!drag.candidate){viewport=panViewportByScreenDelta(viewport,p.x-drag.last.x,p.y-drag.last.y);paintViewport()}
  }
  drag.last=p
})
const cancelPointer=(event:PointerEvent)=>{
  if(pointCreation?.pointer?.id===event.pointerId){cancelCreationPointer();return}
  if(drag?.id!==event.pointerId)return
  const mode=drag.mode
  clearPendingPointer()
  if(activeDrag&&!activeDrag.released)resetNumericDrag(true,true,undefined,event)
  spaceInput.cancelTap()
  if(mode!=='ordinary')reportInteraction()
}
canvas.addEventListener('pointercancel',cancelPointer)
canvas.addEventListener('lostpointercapture',cancelPointer)
canvas.addEventListener('pointerup',event=>{
  if(pointCreation?.pointer?.id===event.pointerId){
    const mode=pointCreation,start=pointCreation.pointer.start,p=screen(event)
    cancelCreationPointer()
    if(event.button===0&&Math.hypot(p.x-start.x,p.y-start.y)<RECTANGLE_DRAG_THRESHOLD_PX){
      const world=screenToWorld(start,size(),viewport),point=grid.snapEnabled?snapWorldPointToGrid(world,grid.spacingMm):world
      if(Number.isFinite(point.x)&&Number.isFinite(point.y))send({type:'pointCreationClick',generation,run:mode.run,point})
    }
    return
  }
  if(drag?.id!==event.pointerId)return
  if(drag.activationIntent){
    const held=drag.activationIntent,p=screen(event)
    if(!activationFrameCurrent(held)||drag.moved||Math.hypot(p.x-drag.start.x,p.y-drag.start.y)>3){clearPendingPointer();return}
    noteActivationPointer(drag,'retired');held.lane.retire();delete drag.activationIntent
  }
  if(drag.paintMotion?.requested||drag.paintQualified&&!drag.moved){clearPendingPointer();return}
  if(drag.paintMotion)delete drag.paintMotion
  const {moved,mode,clickMode,start,dismissedOverlap,rectangle,candidate}=drag
  if(rectangle){
    const end=screen(event),distance=Math.hypot(end.x-start.x,end.y-start.y)
    if(!rectangle.current()||event.button!==0){clearPendingPointer();return}
    if(moved||distance>=RECTANGLE_DRAG_THRESHOLD_PX){
      clearPendingPointer(false)
      const d=data(),samples=screenGeometry(d)
      const members=canvasRectangleMemberIds({...samples,...rectangleAt(start,end)})
      if(!display.showCanvasPoints){const explicit=currentDraggablePointIds();for(const point of d.points)if(!explicit?.has(point.elementId))d.paths.delete(point.elementId)}
      const bodyPaths=rectangleBodyPaths(geometry,d.paths)
      selection=rectangleSelection(selection,d.paths,members.filter(id=>bodyPaths.has(id)),rectangle.update)
      retireColdReveal();temporaryReveal=undefined;pendingReveal=undefined
      const paths=selection.paths,path=selection.single?paths[0]!:null
      status.textContent=path?path.join('.'):paths.length?paths.length+' selected':initialEntry?.split(':').at(-1)??''
      paint()
      if(observe)send({type:'selection',generation,path,paths,viewport})
      return
    }
    if(distance>3){clearPendingPointer();return}
  }
  if(mode!=='ordinary'){clearPendingPointer();reportInteraction();return}
  if(moved&&activeDrag){drag.shiftKey=event.shiftKey;if(activeDrag.stationGesture)for(const sample of event.getCoalescedEvents?.()??[])movePoint(drag,screen(sample));movePoint(drag,screen(event));if(activeDrag)releaseNumericDrag(activeDrag)}
  clearDragCursor()
  dragFeedbackRoot.render(null)
  drag=undefined
  // Ordinary moved/declined pointer-up has no geometry paint below.
  // The memoized panel gate must nevertheless follow released ownership.
  paintLayerPanel()
  if(moved||event.button!==0||commitDisplay||provisionalDisplay&&!activePick){publishCurrentContext();return}
  const anchor=screen(event)
  // A selected standalone control is not a blank Canvas body. On a genuine
  // short click retain/select its owning curve, as the legacy control does.
  if(candidate?.handle&&clickMode&&!activePick&&!activeDrag&&!event.altKey&&rectangleUpdateMode(event)===clickMode
    &&Math.hypot(anchor.x-start.x,anchor.y-start.y)<=3&&bezierRoster.has(typeScriptBezierHandleId(candidate.output.path,candidate.handle))){
    commitSelection(candidate.output.path,clickMode);return
  }
  const d=data(),hit=hitTestAt(d,anchor)
  resetCopy(true,false)
  let id:string|null
  if(clickMode&&!activePick&&!activeDrag){
    if(event.altKey||rectangleUpdateMode(event)!==clickMode||Math.hypot(anchor.x-start.x,anchor.y-start.y)>3){publishCurrentContext();return}
    const frame=committedInputs(),bounds=size()
    pendingReveal=undefined
    // Filling a blank interior does not turn it into a drag handle. The
    // existing rectangle transaction wins after its movement threshold;
    // only a current short release may commit the original painted hit.
    const origin=rectangle?.fillOrigin,menuAnchor=origin?start:anchor
    const hits=hitTestAt(d,menuAnchor,undefined,!rectangle||!!origin).all()
    if(origin&&JSON.stringify(hits.map(candidate=>candidate.elementId))!==JSON.stringify(origin)){publishCurrentContext();return}
    // Cursor classification follows the actual release point, not the
    // interior rectangle's original anchor or the added fill candidate.
    updatePointCursor(origin?hit.all():hits)
    if(navigationData&&overlap.open({hits,outputs:navigationData.outputs,anchor:menuAnchor,size:bounds,mode:clickMode,
      presentation:webviewCanvasChromePresentationFor(ribbonPresentation),
      current:()=>isCommitted(frame,bounds)&&!activeDrag&&!activePick&&!activeCopy&&!drag&&
        !commitDisplay&&!provisionalDisplay
    }))return
    // An incomplete/ambiguous accepted output ledger cannot authorize a
    // specific overlapping body. Keep the committed selection unchanged.
    if(hits.length>1||(!hits.length&&(dismissedOverlap||clickMode!=='replace'))){publishCurrentContext();return}
    id=hits[0]?.elementId??null
  }else if(activePick){
    if(!activePick.claimed)showReferenceHits(activePick,anchor,[...new Set(hit.all().map(h=>h.elementId))])
    return
  }else id=hit.first()
  const path=id?d.paths.get(id)??null:null
  commitSelection(path,clickMode)
})
const clearSpacePan=()=>{
  spaceInput.clear()
  if(drag?.mode==='space-primary'){clearPendingPointer();reportInteraction()}
}
const updatePointShift=(event:KeyboardEvent)=>{
  if(event.key==='Shift'&&drag?.activationIntent){drag.shiftKey=event.shiftKey;return}
  if(event.key!=='Shift'||!drag?.candidate||!drag.moved||!activeDrag)return
  if(drag.shiftKey!==event.shiftKey){drag.shiftKey=event.shiftKey;movePoint(drag,drag.last)}
}
// Native custom-editor Source history must not consume editable webview
// history. Stop propagation and invoke Chromium's own focused editor stack.
window.addEventListener('keydown',event=>{
  const focused=document.activeElement
  const operation=previewInstance&&nativeEditableHistoryShortcut(event,navigator.platform.startsWith('Mac'),focused)
  if(!operation)return
  event.preventDefault();event.stopImmediatePropagation()
  if(focused instanceof HTMLTextAreaElement&&!focused.readOnly&&!focused.disabled||focused instanceof HTMLInputElement&&!focused.readOnly&&!focused.disabled&&['text','search','url','tel','email','password','number'].includes(focused.type)||focused instanceof HTMLElement&&focused.isContentEditable)document.execCommand(operation)
},{capture:true})
// Cover the interval before the host's per-panel context reaches the workbench.
window.addEventListener('keydown',event=>{
  if(!activeDrag||activeDrag.step||!nativeDragShortcut(event,navigator.platform.startsWith('Mac'),document.activeElement))return
  event.preventDefault()
  event.stopImmediatePropagation()
  send({type:'numericDragBusy',generation,epoch:activeDrag.epoch,request:activeDrag.request})
},{capture:true})
window.addEventListener('keydown',updatePointShift,{capture:true})
window.addEventListener('keyup',event=>{
  updatePointShift(event)
  if(!isCanvasSpaceKey(event))return
  spaceInput.release()
  if(drag?.mode==='space-primary'){clearPendingPointer();reportInteraction()}
  const pending=spaceInput.takePending()
  if(!pending||activePick!==pending.pick||activePick.claimed||document.activeElement!==canvas||activePick.menu!==pending.menu)return
  if(pending.menu)stageReference(activePick,pending.menu.choices[pending.menu.active]!)
  else requestKeyboardPick('apply')
},{capture:true})
const cancelFocusedGesture=(event?:Event)=>{
  retirePaintLayer();cancelCreationPointer();hover.clear()
  overlap.cancel()
  const interrupted=activePick?.keyboard&&!activePick.keyboard.items?activePick:undefined
  clearSpacePan();cancelQueuedKeyboardPick()
  if(activePick){
    activePick.menu=undefined;activePick.hover=undefined;activePick.pendingClick=undefined
    renderReferencePick(activePick)
  }
  // Focus can leave the canvas while the panel is still visible. Drop
  // pending gestures and their roster, then restore only the highlights
  // with a new request after focusout/blur have settled.
  if(interrupted)requestAnimationFrame(()=>{
    if(activePick===interrupted&&!interrupted.claimed&&!interrupted.keyboard)requestKeyboardPick('prime')
  })
  if(drag){clearPendingPointer();if(activeDrag&&!activeDrag.released)resetNumericDrag(true,true,undefined,event)}
}
viewportElement.addEventListener('focusout',event=>{
  if(event.target!==canvas&&!(event.target instanceof Element&&event.target.closest('.canvas-overlap-candidate-menu--ordinary')))return
  if(event.relatedTarget instanceof Element&&(event.relatedTarget===canvas||event.relatedTarget.closest('.canvas-overlap-candidate-menu--ordinary')))return
  cancelFocusedGesture(event)
})
window.addEventListener('blur',event=>{awaitingCanvasOwner=true;observePairedNumericState();cancelFocusedGesture(event)})
document.addEventListener('visibilitychange',event=>{if(document.visibilityState==='hidden')cancelFocusedGesture(event);else{bezierRosterKey='';paint()}})
canvas.addEventListener('focus',()=>{
  if(drag?.activationIntent)tryActivatePointer(drag)
  if(activePick&&!activePick.keyboard)requestKeyboardPick('prime')
})
modeChrome.addEventListener('keydown',event=>{
  if(event.key==='Escape'&&activePick){event.preventDefault();event.stopPropagation();cancelPick(activePick)}
})
canvas.addEventListener('keydown',event=>{
  if(pointCreation&&document.activeElement===canvas&&(event.key==='Escape'||event.key==='Enter')&&!event.altKey&&!event.ctrlKey&&!event.metaKey&&!event.shiftKey){
    event.preventDefault();event.stopPropagation();cancelCreationPointer();endPointCreation(true);return
  }
  if(overlap.key(event))return
  const pick=activePick,menu=pick?.menu
  if(isCanvasSpaceKey(event)&&document.activeElement===canvas){
    event.preventDefault();event.stopPropagation()
    hover.hideNames()
    if(!spaceInput.held&&drag?.activationIntent)clearPendingPointer()
    spaceInput.press(event.repeat,!event.metaKey&&!event.ctrlKey&&!event.altKey&&!event.shiftKey,pick&&!pick.claimed?{pick,menu}:null)
    return
  }
  if(pick&&menu&&!event.metaKey&&!event.ctrlKey&&!event.altKey&&!event.shiftKey){
    if(event.key==='Escape'){pick.menu=undefined;renderReferencePick(pick)}
    else if(event.key==='ArrowUp'||event.key==='ArrowDown')cycleReferenceMenu(pick,event.key==='ArrowDown'?1:-1)
    else if(event.key==='Enter'){if(!event.repeat)stageReference(pick,menu.choices[menu.active]!)}
    else return
    event.preventDefault();event.stopPropagation();return
  }
  if(activePick&&!activePick.claimed&&document.activeElement===canvas&&!event.metaKey&&!event.ctrlKey&&!event.altKey&&!event.shiftKey){
    const action=event.key==='ArrowDown'?'next':event.key==='ArrowUp'?'previous':event.key==='ArrowRight'?'nextOption':event.key==='ArrowLeft'?'previousOption':undefined
    if(action){event.preventDefault();event.stopPropagation();requestKeyboardPick(action);return}
    if(event.key==='Enter'){event.preventDefault();event.stopPropagation();spaceInput.cancelTap();if(!event.repeat)confirmReferencePick(activePick);return}
  }
  if(event.key==='Escape'){clearSpacePan();cancelQueuedKeyboardPick();if(awaitingPaintSource){awaitingPaintSource=false;retirePaintLayer();if(drag?.paintMotion)clearPendingPointer();send({type:'paintSourceCancelled',generation});event.preventDefault();event.stopPropagation();return}}
  if(event.key==='Escape'&&activeDrag){clearPendingPointer();resetNumericDrag(true,true,undefined,event);event.preventDefault();return}
  if(event.key==='Escape'&&drag){
    clearPendingPointer()
    if(!activePick&&!activeCopy){event.preventDefault();return}
  }
  if(event.key==='Escape'&&activeCopy){resetCopy(true);status.textContent=initialEntry?.split(':').at(-1)??'';paint();event.preventDefault();return}
  if(event.key==='Escape'&&activePick){if(!event.repeat)cancelPick(activePick);event.preventDefault();return}
  if(event.key==='Escape'&&document.activeElement===canvas&&!event.metaKey&&!event.ctrlKey&&!event.altKey&&!event.shiftKey){
    if(temporaryReveal||pendingReveal||coldReveal){retireTemporaryReveal();status.textContent=selection.single?selection.paths[0]!.join('.'):selection.paths.length?selection.paths.length+' selected':initialEntry?.split(':').at(-1)??'';paint();event.preventDefault();event.stopPropagation();return}
    if(event.repeat){event.preventDefault();event.stopPropagation();return}
    if(showDraggableTargets&&!provisionalDisplay&&!commitDisplay){toggleDraggableTargets();event.preventDefault();event.stopPropagation();return}
    if(clearSelection()){event.preventDefault();event.stopPropagation()}
  }
})
window.addEventListener('pagehide',()=>{retireColdReveal();retirePrivateDraft();stopConversionProof();const mode=pointCreation;pointCreation=undefined;mode?.proof?.stop();if(mode?.pointer&&canvas.hasPointerCapture(mode.pointer.id))canvas.releasePointerCapture(mode.pointer.id);hover.clear(true);hoverRoot.unmount();clearSpacePan();resetNumericDrag(false);resetCopy();resetPick();modeRoot.unmount();temporaryRevealRoot.unmount();session.stop();observer.disconnect();chromeObserver.disconnect();themeObserver.disconnect();overlap.dispose();ribbonRoot.unmount();layerPanelRoot.unmount();rectangleRoot.unmount();dragFeedbackRoot.unmount();displayRoot.unmount()})
paint();send({type:'ready',documentId:previewArtifacts.documentId})
