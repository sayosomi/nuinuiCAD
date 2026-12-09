import { afterEach, describe, expect, it } from "vitest";
import { linkSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NATIVE_CANVAS_RELEASE_SANDBOX_PREFIX, resolveNativeCanvasReleaseSandbox } from "./nativeCanvasReleaseScope";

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
