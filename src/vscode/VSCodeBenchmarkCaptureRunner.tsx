import { useEffect, useRef } from "react";
import type { RefObject } from "react";
import {
  browserBenchmarkDefaultInstrumentation,
  runBrowserBenchmarkCapture,
  type BrowserBenchmarkCaptureConfig,
  type BrowserBenchmarkCaptureDependencies
} from "../performance/browserBenchmarkCapture";
import { createNativeCanvasReleaseDomDriver } from "../performance/nativeCanvasReleaseDomDriver";
import { assembleNativeReleaseResult } from "../performance/nativeCanvasReleaseResult";
import { runNativeReleaseTrials } from "../performance/nativeCanvasReleaseRunner";
import type { NativeCanvasReleaseWebview } from "../performance/nativeCanvasReleaseWebview";
import { waitForCurrentDrawAndFrame } from "../performance/benchmarkFrameObserver";
import { useCadDocumentStore } from "../state/cadDocumentStore";
import { useCadUiStore } from "../state/cadUiStore";
import type { EvaluationEngineState } from "../geometry/useEvaluationEngine";
import type { EvaluationResult } from "../types/geometry";
import type { VscodeBenchmarkConfig, VscodeWebviewApi } from "./protocol";

type VSCodeBenchmarkCaptureRunnerProps = {
  config: VscodeBenchmarkConfig | null;
  evaluation: EvaluationResult;
  evaluationState: EvaluationEngineState;
  compiledDocumentRevision: number;
  canvasFocusRef: RefObject<HTMLDivElement | null>;
  api: VscodeWebviewApi;
  getNativeReleaseCapture?: (runId: string) => NativeCanvasReleaseWebview | null;
  closeNativeReleaseCapture?: (runId: string) => void;
  resetNativeReleaseFixture?: (operationId: number, documentVersion: number) => boolean;
};

const sameRenderSurface = (
  left: ReturnType<BrowserBenchmarkCaptureDependencies["getRenderSurface"]>,
  right: ReturnType<BrowserBenchmarkCaptureDependencies["getRenderSurface"]>
) => JSON.stringify(left) === JSON.stringify(right);

const currentRenderSurface = (viewport: HTMLElement): ReturnType<BrowserBenchmarkCaptureDependencies["getRenderSurface"]> => {
  const canvas = viewport.querySelector<HTMLCanvasElement>("canvas");
  if (!canvas) throw new Error("VS Code benchmark canvas is unavailable");
  return {
    cssWidthPx: viewport.clientWidth,
    cssHeightPx: viewport.clientHeight,
    backingWidthPx: canvas.width,
    backingHeightPx: canvas.height,
    devicePixelRatio: window.devicePixelRatio || 1
  };
};

const claimedRuns = new Set<string>();

const errorMessageFor = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

export const VSCodeBenchmarkCaptureRunner = ({
  config,
  evaluation,
  evaluationState,
  compiledDocumentRevision,
  canvasFocusRef,
  api, getNativeReleaseCapture, closeNativeReleaseCapture, resetNativeReleaseFixture
}: VSCodeBenchmarkCaptureRunnerProps) => {
  const latestEvaluation = useRef({ evaluation, evaluationState, compiledDocumentRevision });
  const evaluationWaiters = useRef(new Set<{
    revision: number;
    resolve: () => void;
    reject: (error: Error) => void;
  }>());

  const checkEvaluationWaiters = () => {
    for (const waiter of evaluationWaiters.current) {
      const snapshot = latestEvaluation.current;
      if (
        snapshot.compiledDocumentRevision !== waiter.revision ||
        snapshot.evaluationState.evaluationRevision !== waiter.revision ||
        snapshot.evaluationState.isStale
      ) continue;
      if (snapshot.evaluationState.status === "failed") {
        evaluationWaiters.current.delete(waiter);
        const detail = snapshot.evaluationState.error === null
          ? "unknown error"
          : errorMessageFor(snapshot.evaluationState.error);
        waiter.reject(new Error(`VS Code benchmark Rust evaluation failed: ${detail}`));
      } else if (snapshot.evaluationState.source === "reference" || snapshot.evaluationState.source === "fallback") {
        evaluationWaiters.current.delete(waiter);
        waiter.reject(new Error("VS Code benchmark requires Rust evaluation; reference/fallback is not allowed"));
      } else if (
        snapshot.evaluationState.status === "ready" &&
        snapshot.evaluationState.source === "rust" &&
        !snapshot.evaluationState.isStale &&
        snapshot.evaluationState.evaluationRevision === waiter.revision
      ) {
        evaluationWaiters.current.delete(waiter);
        waiter.resolve();
      }
    }
  };

  useEffect(() => {
    latestEvaluation.current = { evaluation, evaluationState, compiledDocumentRevision };
  }, [evaluation, evaluationState, compiledDocumentRevision]);

  useEffect(() => {
    checkEvaluationWaiters();
  }, [evaluation, evaluationState, compiledDocumentRevision]);

  useEffect(() => {
    if (!config || claimedRuns.has(config.runId)) return;
    claimedRuns.add(config.runId);

    const expectedSurface = config.expectedRenderSurface;
    const getRenderSurface = () => {
      const viewport = canvasFocusRef.current;
      if (!viewport) throw new Error("VS Code benchmark canvas viewport is unavailable");
      const surface = currentRenderSurface(viewport);
      if (expectedSurface && !sameRenderSurface(surface, expectedSurface)) {
        throw new Error(`VS Code render surface mismatch: expected ${JSON.stringify(expectedSurface)}, received ${JSON.stringify(surface)}`);
      }
      return surface;
    };
    if (config.nativeRelease) {
      const capture = getNativeReleaseCapture?.(config.runId);
      if (!capture || !resetNativeReleaseFixture) {
        api.postMessage({ type: "benchmarkError", error: "Native release Webview is not connected" });
        return;
      }
      const { smoke, fileSha256, rustBinarySha256 } = config.nativeRelease;
      const driver = createNativeCanvasReleaseDomDriver({
        capture, fixtureSource: config.fixtureSource,
        viewportFor: () => canvasFocusRef.current,
        resetFixture: resetNativeReleaseFixture,
        diagnosticsEnabled: smoke
      });
      const mode = smoke ? "smoke" : "measurement";
      void runNativeReleaseTrials(mode, driver).then(({ trials, resetFailure }) => {
        const view = canvasFocusRef.current;
        const renderSurface = view?.querySelector("canvas") ? getRenderSurface() : null;
        api.postMessage({
          type: "nativeReleaseBenchmarkResult", runId: config.runId,
          result: assembleNativeReleaseResult({
            runId: config.runId, mode, execution: "vscode-development-host",
            fixture: { id: config.fixtureId, hash: config.fixtureHash, fileSha256 },
            build: { gitCommit: config.build.gitCommit, appVersion: config.build.appVersion, rustBinarySha256 },
            environment: { machine: config.build.machine, webviewUserAgent: navigator.userAgent, renderSurface },
            trials, resetFailure
          })
        });
      }).catch(error => api.postMessage({ type: "benchmarkError", error: errorMessageFor(error) }))
        .finally(() => closeNativeReleaseCapture?.(config.runId));
      return;
    }

    const baseDependencies: BrowserBenchmarkCaptureDependencies = {
      instrumentation: browserBenchmarkDefaultInstrumentation(),
      frameObserver: { waitForCurrentDrawAndFrame },
      getDocumentSnapshot: () => {
        const state = useCadDocumentStore.getState();
        return {
          sourceText: state.sourceText,
          docText: state.docText,
          compiledDocumentRevision: state.compiledDocumentRevision,
          compiled:state.doc,
          elements: state.elements
        };
      },
      replaceTextDocument: (sourceText) => useCadDocumentStore.getState().replaceTextDocument(sourceText, {
        currentFilePath: null,
        dirtySinceSave: false
      }),
      commitText: (sourceText) => useCadDocumentStore.getState().commitText(sourceText, "editor", {
        cursorLineAtBurstStart: null
      }),
      clearPreview: () => useCadDocumentStore.getState().clearPreviewDocumentChange(),
      resetCanvasViewport: () => useCadUiStore.getState().resetCanvasViewport(),
      getUiSnapshot: () => {
        const state = useCadUiStore.getState();
        return { selectedElementId: state.selectedElementId, canvasViewport: state.canvasViewport };
      },
      setSelectedElementId: (elementId) => useCadUiStore.getState().setSelectedElementId(elementId),
      getCanvasViewport: () => canvasFocusRef.current,
      getEvaluationSnapshot: () => latestEvaluation.current,
      waitForRustEvaluation: (revision) => new Promise<void>((resolve, reject) => {
        const waiter = { revision, resolve, reject };
        evaluationWaiters.current.add(waiter);
        checkEvaluationWaiters();
      }),
      getRenderSurface,
      dispatchPointerEvent: (viewport, type, coordinates, options) => {
        viewport.dispatchEvent(new PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          clientX: coordinates.clientX,
          clientY: coordinates.clientY,
          pointerId: options.pointerId,
          pointerType: "mouse",
          isPrimary: true,
          button: options.button,
          buttons: options.buttons
        }));
      }
    };
    const browserConfig: BrowserBenchmarkCaptureConfig = {
      target: "vscode",
      fixtureId: config.fixtureId,
      fixtureHash: config.fixtureHash,
      fixtureSource: config.fixtureSource,
      fixture: config.fixture,
      build: {
        gitCommit: config.build.gitCommit,
        appVersion: config.build.appVersion,
        machine: config.build.machine
      },
      webviewUserAgent: navigator.userAgent
    };

    void runBrowserBenchmarkCapture({ config: browserConfig, dependencies: baseDependencies })
      .then((result) => api.postMessage({ type: "benchmarkResult", result }))
      .catch((error: unknown) => api.postMessage({
        type: "benchmarkError",
        error: error instanceof Error ? error.message : String(error)
      }));
  }, [api, canvasFocusRef, config, getNativeReleaseCapture, closeNativeReleaseCapture, resetNativeReleaseFixture]);

  return null;
};
