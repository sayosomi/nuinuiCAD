import { relative, sep } from "node:path";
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

/** Include patterns are only used to prove that a file's final name
 * cannot match. This is intentionally a superset of the native resource
 * matcher: it covers relative/absolute fallback, case differences and
 * same-named files, without duplicating VS Code's private glob semantics.
 * Ambiguous patterns are refused. Exclusions grant permission only for a
 * strict match of a supported raw pattern in its canonical path domain. */
export const configuredCanvasReadonly = (
  filePath: string,
  relativeFilePath: string | undefined,
  include: ReadonlyGlobs,
  exclude: ReadonlyGlobs
): boolean => {
  if(!Object.values(include).some(Boolean))return false;
  // A backslash can be a literal filename character on POSIX, not a
  // separator. Do not infer a writable exclusion after normalizing it.
  const paths=[filePath,...(relativeFilePath===undefined?[]:[relativeFilePath])];
  if(paths.some(path=>/[\r\n\t]/.test(path)||(sep!=="\\"&&path.includes("\\"))))return true;
  const absolute = normalizedPath(filePath);
  const relative = relativeFilePath === undefined ? undefined : normalizedPath(relativeFilePath);
  const fileName = absolute.split("/").at(-1)!;
  const ambiguous = (pattern: string) => pattern.endsWith("/") ||
    pattern.split("/").some((segment, index, all) => segment === "**" && all[index+1] === "**");
  const includeMayMatch = (raw: string): boolean => {
    const pattern = raw.trim();
    if (ambiguous(pattern) || !simpleGlob(pattern, true)) return true;
    const terminal = pattern.split("/").at(-1)!;
    if (terminal === "**") return true;
    const matcher = simpleGlob(terminal, true);
    return !matcher || matcher.test(fileName);
  };
  const exclusionProven = (raw: string): boolean => {
    if (raw !== raw.trim() || ambiguous(raw) || raw.endsWith("/**")) return false;
    const matcher = simpleGlob(raw, false);
    const target = isAbsoluteGlob(raw) ? absolute : relative;
    return !!matcher && target !== undefined && matcher.test(target);
  };
  const readonly = Object.entries(include).some(([pattern, enabled]) =>
    Boolean(enabled) && (enabled !== true || includeMayMatch(pattern)));
  if (!readonly) return false;
  return !Object.entries(exclude).some(([pattern, enabled]) =>
    enabled === true && exclusionProven(pattern));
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
