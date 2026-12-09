import { linkSync, lstatSync, realpathSync, unlinkSync, writeFileSync } from "node:fs";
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

type NativeCanvasReleaseScopedCommit = {
  operationId?: number;
  nativeReleaseCapture?: { runId: string; purpose: "release" | "reset" };
  hostDocumentUri?: string;
  mutationKind: "model-patch" | "text-insertion" | "reset";
  sourceText: string;
};

/** Route only the labelled release/reset for the already-bound disposable root. */
export const isScopedNativeCanvasReleaseCommit = (
  message: NativeCanvasReleaseScopedCommit,
  expected: { runId: string; hostDocumentUri: string; originalSource: string }
): boolean => {
  const capture = message.nativeReleaseCapture;
  if (!capture || capture.runId !== expected.runId || message.hostDocumentUri !== expected.hostDocumentUri ||
      message.operationId === undefined || !Number.isSafeInteger(message.operationId)) return false;
  if (capture.purpose === "reset") {
    return message.mutationKind === "reset" && message.sourceText === expected.originalSource;
  }
  return capture.purpose === "release" && message.mutationKind === "model-patch" &&
    message.sourceText !== expected.originalSource;
};


/** Make the completed payload visible at once, without ever replacing an entry. */
export const publishNativeCanvasReleaseResult = (path: string, payload: string): void => {
  const pending = `${path}.pending`;
  writeFileSync(pending, payload, { encoding: "utf8", flag: "wx" });
  try {
    linkSync(pending, path);
  } finally {
    unlinkSync(pending);
  }
};
