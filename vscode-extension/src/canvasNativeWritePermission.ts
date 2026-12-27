import { relative } from "node:path";
import * as vscode from "vscode";
import { isNativeCanvasFileWritable } from "./canvasNativeFileAccess";

type ReadonlyGlobs = Readonly<Record<string, unknown>>;
const normalizedPath = (path: string): string => path.replace(/\\/g, "/");
const isAbsoluteGlob = (pattern: string): boolean => /^(?:\/|[A-Za-z]:\/)/.test(pattern);

/**
 * Recognize the simple, path-based subset of VS Code readonly globs. A
 * configured include outside this subset is deliberately not treated as
 * writable. Do not substitute a filesystem-wide search or duplicate the
 * editor's private resource matcher/session overrides.
 */
const simpleGlob = (pattern: string, ignoreCase: boolean): RegExp | null => {
  if (!pattern || /[\\[\]{}!]/.test(pattern) || pattern.split("/").some(segment => segment.includes("**") && segment !== "**")) return null;
  let expression = "^";
  for (let i = 0; i < pattern.length; i++) {
    const char = pattern[i]!;
    if (char === "*" && pattern[i + 1] === "*") {
      i++;
      if (pattern[i + 1] === "/") {
        i++;
        expression += "(?:[^/]+/)*";
      } else expression += ".*";
    } else if (char === "*") expression += "[^/]*";
    else if (char === "?") expression += "[^/]";
    else expression += char.replace(/[.+^$()|]/g, "\\$&");
  }
  return new RegExp(expression + "$", ignoreCase ? "i" : "");
};

/** Includes are intentionally conservative; exclusions grant write only
 * when the relative/absolute path matches a known, case-exact pattern. */
export const configuredCanvasReadonly = (
  filePath: string,
  relativeFilePath: string | undefined,
  include: ReadonlyGlobs,
  exclude: ReadonlyGlobs
): boolean => {
  const absolute = normalizedPath(filePath);
  const relative = relativeFilePath === undefined ? undefined : normalizedPath(relativeFilePath);
  const matches = (pattern: string, isInclude: boolean): boolean | undefined => {
    const matcher = simpleGlob(pattern, isInclude);
    if (!matcher) return undefined;
    const target = isAbsoluteGlob(pattern) ? absolute : relative;
    if (target === undefined) return undefined;
    return matcher.test(target) || (isInclude && !pattern.includes("/") && matcher.test(absolute.split("/").at(-1)!));
  };
  let uncertain = false;
  let readonly = false;
  for (const [pattern, enabled] of Object.entries(include)) {
    if (!enabled) continue;
    if (enabled !== true) uncertain = true;
    else {
      const matched = matches(pattern, true);
      if (matched === undefined) uncertain = true;
      else readonly ||= matched;
    }
  }
  if (!uncertain && !readonly) return false;
  for (const [pattern, enabled] of Object.entries(exclude)) {
    if (enabled === true && matches(pattern, false) === true) return false;
  }
  return true;
};

/** Synchronous final guard for the local resource and current settings.
 * Do not introduce an async gap after the saved-graph authority check. */
export const nativeCanvasWritePermissionIsCurrent = (document: vscode.TextDocument): boolean => {
  if (document.uri.scheme !== "file" || vscode.workspace.fs.isWritableFileSystem(document.uri.scheme) === false) return false;
  try {
    // The local provider omits Locked from public FileStat.permissions.
    if (!isNativeCanvasFileWritable(document.uri.fsPath)) return false;
    const config = vscode.workspace.getConfiguration("files", document.uri);
    const include = config.get<ReadonlyGlobs>("readonlyInclude", {});
    if (!Object.values(include).some(Boolean)) return true;
    const exclude = config.get<ReadonlyGlobs>("readonlyExclude", {});
    const folder = vscode.workspace.getWorkspaceFolder(document.uri);
    const relativePath = folder ? relative(folder.uri.fsPath, document.uri.fsPath) : undefined;
    return !configuredCanvasReadonly(document.uri.fsPath, relativePath, include, exclude);
  } catch {
    return false;
  }
};

/** Provider flag is checked before the asynchronous graph proof; local file
 * and config state are checked once more at native edit dispatch. */
export const nativeCanvasWritePermission = async (document: vscode.TextDocument): Promise<boolean> => {
  if (!nativeCanvasWritePermissionIsCurrent(document)) return false;
  try {
    const stat = await vscode.workspace.fs.stat(document.uri);
    return (stat.permissions === undefined || (stat.permissions & vscode.FilePermission.Readonly) === 0) &&
      nativeCanvasWritePermissionIsCurrent(document);
  } catch {
    return false;
  }
};
