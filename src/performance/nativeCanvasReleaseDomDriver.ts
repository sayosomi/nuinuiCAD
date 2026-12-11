import { recordNativeReleasePointerUp } from "./nativeCanvasReleaseWebviewTiming";
import { worldToScreen } from "../geometry/viewport";
import { useCadUiStore } from "../state/cadUiStore";
import { nativeReleaseGeometry, nativeReleaseSourceChangeIsIsolated, NATIVE_RELEASE_TARGETS } from "./nativeCanvasReleaseGeometry";
import type { NativeReleaseScenario } from "./nativeCanvasReleaseResult";
import type { NativeReleaseTrialDriver } from "./nativeCanvasReleaseRunner";
import type { NativeCanvasReleaseWebview } from "./nativeCanvasReleaseWebview";
import type { NativeReleasePointerTarget } from "./nativeCanvasReleaseTrace";

const FRAME_TIMEOUT_MS = 15_000;
class NativeReleaseTimeout extends Error {}

const poll = async <T>(value: () => T | null, label: string): Promise<T> => {
  const deadline = performance.now() + FRAME_TIMEOUT_MS;
  for (;;) {
    const result = value();
    if (result !== null) return result;
    if (performance.now() >= deadline) throw new NativeReleaseTimeout(label);
    await new Promise(resolve => window.setTimeout(resolve, 10));
  }
};

const afterFrame = () => new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
type ClientPoint = { x: number; y: number };

export const createNativeCanvasReleaseDomDriver = ({
  capture, fixtureSource, viewportFor, resetFixture, diagnosticsEnabled = false
}: {
  capture: NativeCanvasReleaseWebview;
  fixtureSource: string;
  viewportFor: () => HTMLDivElement | null;
  resetFixture: (operationId: number, documentVersion: number) => boolean;
  diagnosticsEnabled?: boolean;
}): NativeReleaseTrialDriver => {
  let prepared: { scenario: NativeReleaseScenario; cancel: () => void; release: NativeReleaseTrialDriver["release"] } | null = null;
  let nextPointerId = 10_000;
  let nextResetId = 2_000_000_000;
  let nextTargetIdentity = 1;
  const targetIdentities = diagnosticsEnabled ? new WeakMap<Element, string>() : null;
  const matchesOriginal = (text: string) => text.replace(/\r\n/g, "\n") === fixtureSource.replace(/\r\n/g, "\n");

  return {
    async reset() {
      const settled = await poll(() => capture.settled(), "No authoritative Rust frame before reset");
      if (matchesOriginal(settled.document.text)) return;
      const operationId = nextResetId++;
      if (!resetFixture(operationId, settled.document.documentVersion)) throw new Error("Host reset not admitted");
      await poll(() => {
        const ack = capture.ackFor(operationId);
        const frame = capture.settled();
        if (ack && !ack.accepted) throw new Error("Host rejected fixture reset");
        return ack && frame && ack.version > settled.document.documentVersion &&
          ack.version === frame.document.documentVersion && matchesOriginal(frame.document.text) ? true : null;
      }, "Fixture reset did not settle at exact Source and Rust frame");
    },
    async prepare(scenario, phase, trialNumber) {
      if (diagnosticsEnabled) capture.clearDiagnosticTrial();
      const settled = capture.settled();
      const viewport = viewportFor();
      if (!settled || !matchesOriginal(settled.document.text) || !viewport) throw new Error("No settled fixture viewport");
      const geometry = nativeReleaseGeometry(settled.evaluation, scenario);
      if (!geometry) throw new Error(`No unique Rust target for ${scenario}`);
      const pointerId = nextPointerId++;
      const ui = useCadUiStore.getState();
      // Same authored geometry selection as the legacy DOM benchmark. The
      // production pointer handler still admits the drag and Source mutation.
      ui.setSelectedElementId(geometry.elementId);
      await afterFrame();
      const camera = useCadUiStore.getState().canvasViewport;
      const layout = { width: viewport.clientWidth, height: viewport.clientHeight };
      if (layout.width <= 0 || layout.height <= 0 || !Number.isFinite(camera.zoom) || camera.zoom <= 0) {
        throw new Error("Invalid native release viewport");
      }
      const screen = worldToScreen(geometry.position, layout, camera);
      const delta = NATIVE_RELEASE_TARGETS[scenario].pointerDeltaCssPx;
      if (screen.x < 0 || screen.y < 0 || screen.x >= layout.width || screen.y >= layout.height ||
          screen.x + delta.x < 0 || screen.y + delta.y < 0 ||
          screen.x + delta.x >= layout.width || screen.y + delta.y >= layout.height) {
        throw new Error("Native release target is outside the capture viewport");
      }
      const rect = viewport.getBoundingClientRect();
      const start = { x: rect.left + viewport.clientLeft + screen.x, y: rect.top + viewport.clientTop + screen.y };
      const end = { x: start.x + delta.x, y: start.y + delta.y };
      let target: NativeReleasePointerTarget | null = null;
      if (diagnosticsEnabled && targetIdentities) {
        let targetIdentity = targetIdentities.get(viewport);
        if (!targetIdentity) {
          targetIdentity = `native-release-target-${nextTargetIdentity++}`;
          targetIdentities.set(viewport, targetIdentity);
        }
        target = { identity: targetIdentity, tagName: viewport.tagName, id: viewport.id };
        capture.beginTrial({
          scenario, phase, trial: trialNumber, pointerId, target, start, end,
          initialDocument: settled.document, elementId: geometry.elementId
        });
      }
      const pointer = (type: string, point: ClientPoint, buttons: number) => {
        const event = new PointerEvent(type, {
          bubbles: true, cancelable: true, clientX: point.x, clientY: point.y, button: 0, buttons,
          pointerId, pointerType: "mouse", isPrimary: true
        });
        const dispatchReturned = viewport.dispatchEvent(event);
        if (diagnosticsEnabled && target && (type === "pointerdown" || type === "pointermove" || type === "pointerup")) {
          capture.observePointerDispatch({
            type, pointerId, target, clientX: point.x, clientY: point.y, buttons,
            dispatchReturned, defaultPrevented: event.defaultPrevented
          });
        }
      };
      const expected = { x: geometry.position.x + delta.x / camera.zoom, y: geometry.position.y - delta.y / camera.zoom };
      prepared = {
        scenario,
        cancel: () => pointer("pointercancel", end, 0),
        async release() {
          const trace = capture.arm({
            document: settled.document, originalSource: settled.document.text, elementId: geometry.elementId,
            expectedSource: source => nativeReleaseSourceChangeIsIsolated(settled.document.text, source, scenario),
            expectedGeometry: evaluation => {
              const actual = nativeReleaseGeometry(evaluation, scenario)?.position;
              return actual !== undefined && Math.hypot(actual.x - expected.x, actual.y - expected.y) <= 0.02;
            }
          });
          let pointerReleased = false;
          try {
            const synchronousWebview = recordNativeReleasePointerUp(() => pointer("pointerup", end, 0));
            pointerReleased = true;
            return await poll(() => {
              if (trace.failure) return { status: "failed", reason: trace.failure } as const;
              const timing = trace.complete();
              return timing ? {
                status: "complete",
                timing: {
                  ...timing, synchronousWebview,
                  host: capture.hostEvidenceFor(trace, timing.documentVersion, timing.graphRevision)
                }
              } as const : null;
            }, `No matching Source, acknowledgement, graph, Rust and formal draw for ${scenario}`);
          } catch (error) {
            if (error instanceof NativeReleaseTimeout) return { status: "timeout", reason: error.message };
            throw error;
          } finally {
            if (pointerReleased) prepared = null;
            capture.close(trace);
          }
        }
      };
      pointer("pointerdown", start, 1);
      pointer("pointermove", end, 1);
    },
    release: () => {
      if (!prepared) throw new Error("Native release pointer was not prepared");
      return prepared.release();
    },
    diagnosticSnapshot: () => diagnosticsEnabled ? capture.diagnosticSnapshot() : null,
    recordTerminalFailure: reason => { if (diagnosticsEnabled) capture.recordTerminalFailure(reason); },
    dispose: () => { prepared?.cancel(); prepared = null; }
  };
};
