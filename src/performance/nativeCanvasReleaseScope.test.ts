import { afterEach, describe, expect, it } from "vitest";
import { linkSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NATIVE_CANVAS_RELEASE_SANDBOX_PREFIX, isScopedNativeCanvasReleaseCommit, publishNativeCanvasReleaseResult, resolveNativeCanvasReleaseSandbox } from "./nativeCanvasReleaseScope";

const pathsToClean: string[] = [];
afterEach(() => {
  for (const path of pathsToClean.splice(0)) rmSync(path, { force: true, recursive: true });
});

const sandbox = () => {
  const root = mkdtempSync(join(tmpdir(), NATIVE_CANVAS_RELEASE_SANDBOX_PREFIX));
  pathsToClean.push(root);
  const fixturePath = join(root, "small.nui");
  const resultPath = join(root, "run.json");
  const storage = join(root, "user-data", "User", "globalStorage");
  mkdirSync(storage, { recursive: true });
  writeFileSync(fixturePath, "nui 1");
  return { config: { fixturePath, resultPath }, root, storage: join(storage, "nuinuicad") };
};

describe("native release capture's disposable document guard", () => {
  it("admits only the isolated profile and fixture, even before extension storage exists", () => {
    const setup = sandbox();
    expect(resolveNativeCanvasReleaseSandbox(setup.config, tmpdir(), setup.storage)?.fixturePath)
      .toBe(realpathSync(setup.config.fixturePath));
  });

  it("rejects a real profile and a fixture not in the capture's directory", () => {
    const current = sandbox();
    const other = sandbox();
    expect(resolveNativeCanvasReleaseSandbox(current.config, tmpdir(), other.storage)).toBeNull();
    expect(resolveNativeCanvasReleaseSandbox({
      ...current.config, fixturePath: other.config.fixturePath
    }, tmpdir(), current.storage)).toBeNull();
  });

  it.skipIf(process.platform === "win32")("cannot turn a linked file into the sandbox fixture", () => {
    const current = sandbox();
    const other = sandbox();
    rmSync(current.config.fixturePath);
    symlinkSync(other.config.fixturePath, current.config.fixturePath);
    expect(resolveNativeCanvasReleaseSandbox(current.config, tmpdir(), current.storage)).toBeNull();
    rmSync(current.config.fixturePath);
    linkSync(other.config.fixturePath, current.config.fixturePath);
    expect(resolveNativeCanvasReleaseSandbox(current.config, tmpdir(), current.storage)).toBeNull();
  });
});

it("admits only scoped mutation posts or an exact restoration", () => {
  const root = { runId: "capture-1", hostDocumentUri: "file:///tmp/isolated/point.nui", originalSource: "original" };
  const release = { operationId: -1, hostDocumentUri: root.hostDocumentUri, mutationKind: "model-patch" as const,
    sourceText: "edited", nativeReleaseCapture: { runId: root.runId, purpose: "release" as const } };
  const restore = { ...release, mutationKind: "reset" as const, sourceText: root.originalSource,
    nativeReleaseCapture: { runId: root.runId, purpose: "reset" as const } };
  expect(isScopedNativeCanvasReleaseCommit(release, root)).toBe(true);
  expect(isScopedNativeCanvasReleaseCommit(restore, root)).toBe(true);
  expect(isScopedNativeCanvasReleaseCommit({ ...release, hostDocumentUri: "file:///outside.nui" }, root)).toBe(false);
  expect(isScopedNativeCanvasReleaseCommit({ ...release, nativeReleaseCapture: undefined }, root)).toBe(false);
  expect(isScopedNativeCanvasReleaseCommit({ ...release, mutationKind: "reset" }, root)).toBe(false);
  expect(isScopedNativeCanvasReleaseCommit({ ...restore, sourceText: "another edit" }, root)).toBe(false);
  expect(isScopedNativeCanvasReleaseCommit({ ...restore, operationId: undefined }, root)).toBe(false);
});


it("publishes only a complete result and does not replace an existing output", () => {
  const { config } = sandbox();
  publishNativeCanvasReleaseResult(config.resultPath, '{"ok":true}');
  expect(readFileSync(config.resultPath, "utf8")).toBe('{"ok":true}');
  expect(() => publishNativeCanvasReleaseResult(config.resultPath, '{"ok":false}')).toThrow();
  expect(readFileSync(config.resultPath, "utf8")).toBe('{"ok":true}');
});
