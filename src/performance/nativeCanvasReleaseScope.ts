import { lstatSync, realpathSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative } from "node:path";

export const NATIVE_CANVAS_RELEASE_SANDBOX_PREFIX = "nuinuicad-native-release-";

export type NativeCanvasReleaseSandboxConfig = {
  fixturePath: string;
  resultPath: string;
};

export type NativeCanvasReleaseSandbox = {
  root: string;
  fixturePath: string;
};

/**
 * Validate the existing launcher-created development sandbox once, before any
 * release-capture commit is enabled. This is not document/version authority:
 * each commit still has to pass normal Host admission for the bound document.
 */
export const resolveNativeCanvasReleaseSandbox = (
  config: NativeCanvasReleaseSandboxConfig,
  tempDirectory: string,
  extensionGlobalStorage: string
): NativeCanvasReleaseSandbox | null => {
  if (!isAbsolute(config.fixturePath) || !isAbsolute(config.resultPath) || !isAbsolute(extensionGlobalStorage)) return null;
  try {
    const root = realpathSync(dirname(config.resultPath));
    const tempRoot = realpathSync(tempDirectory);
    if (dirname(root) !== tempRoot || !basename(root).startsWith(NATIVE_CANVAS_RELEASE_SANDBOX_PREFIX) ||
        !lstatSync(root).isDirectory() || dirname(config.fixturePath) !== dirname(config.resultPath) ||
        !/^[A-Za-z0-9-]+\.nui$/.test(basename(config.fixturePath)) ||
        !/^[A-Za-z0-9-]+\.json$/.test(basename(config.resultPath))) return null;

    const fixture = lstatSync(config.fixturePath);
    const fixturePath = realpathSync(config.fixturePath);
    if (!fixture.isFile() || fixture.nlink !== 1 || dirname(fixturePath) !== root) return null;

    const profile = realpathSync(join(root, "user-data"));
    if (profile !== join(root, "user-data") || !lstatSync(profile).isDirectory()) return null;
    // VS Code might not have created the extension's global storage yet.
    const parent = realpathSync(dirname(extensionGlobalStorage));
    const storageWithinProfile = relative(profile, parent);
    if (!storageWithinProfile || isAbsolute(storageWithinProfile) ||
        storageWithinProfile === ".." || /^\.\.[/\\]/.test(storageWithinProfile)) return null;
    return { root, fixturePath };
  } catch {
    return null;
  }
};
