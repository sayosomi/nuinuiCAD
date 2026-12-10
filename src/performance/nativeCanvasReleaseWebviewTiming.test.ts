import { expect, it } from "vitest";
import { measureNativeReleaseWork, recordNativeReleasePointerUp } from "./nativeCanvasReleaseWebviewTiming";

it("records nested release work without summing overlapping spans", () => {
  let now = 0;
  const spans = recordNativeReleasePointerUp(() => {
    now += 1;
    measureNativeReleaseWork("dispatch-mutation", () => {
      now += 2;
      expect(measureNativeReleaseWork("module-patch", () => { now += 3; return 7; })).toBe(7);
      measureNativeReleaseWork("canonical-compile", () => { now += 4; });
    });
    now += 1;
  }, () => now);
  expect(spans).toEqual([
    { phase: "module-patch", durationMs: 3 }, { phase: "canonical-compile", durationMs: 4 },
    { phase: "dispatch-mutation", durationMs: 9 }, { phase: "pointerup", durationMs: 11 }
  ]);
});

it("does not keep timing authority after an exception", () => {
  expect(() => recordNativeReleasePointerUp(() => { throw Error("test"); })).toThrow("test");
  const outside = measureNativeReleaseWork("canonical-compile", () => "unchanged");
  expect(outside).toBe("unchanged");
  expect(recordNativeReleasePointerUp(() => undefined, () => 0)).toEqual([{ phase: "pointerup", durationMs: 0 }]);
});
